/**
 * 存档管理屏（v1.0）：导出 .json / 导入 .json / 当前余额与档案码。
 * 跨域名（Netlify → GitHub Pages）或换手机时用：旧站导出，新站导入。
 */
import { clamp, easeOutCubic } from '../game/math';
import { applyImport, downloadSave, loadRecords, pickAndImportSave, type ImportResult } from '../game/save';
import type { Input } from '../systems/Input';
import { drawEmberButton, drawRule, drawText, measureText, wrapText, type Rect } from './widgets';
import { PALETTE, rgba, TOKENS } from '../render/color';

export type SaveAction = 'back';

const SIDE = 16;
const PAD = 20;

export class SaveScreen {
  private time = 0;
  private backRect: Rect | null = null;
  private exportRect: Rect | null = null;
  private importRect: Rect | null = null;
  /** 导入预览：等用户确认（只存 ok 的分支） */
  private pending: Extract<ImportResult, { ok: true }> | null = null;
  private confirmRect: Rect | null = null;
  private cancelRect: Rect | null = null;
  private message: { text: string; color: string; until: number } | null = null;
  private profileId = '';

  open(): void {
    this.time = 0;
    this.pending = null;
    this.message = null;
    try {
      this.profileId = localStorage.getItem('ember-swarm.profile') ?? '';
    } catch {
      this.profileId = '';
    }
    // 没有档案码就生成一个（导出时也会生成）
    if (!this.profileId) {
      this.profileId = crypto.randomUUID();
      try {
        localStorage.setItem('ember-swarm.profile', this.profileId);
      } catch {
        // 忽略
      }
    }
  }

  private say(text: string, color: string): void {
    this.message = { text, color, until: this.time + 4 };
  }

  update(dt: number, input: Input, w: number, h: number): SaveAction | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < 0.2) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return 'back';
    const click = input.consumeClick();
    if (!click) return null;
    const hit = (r: Rect | null) => r !== null && click.x >= r.x && click.x <= r.x + r.w && click.y >= r.y && click.y <= r.y + r.h;
    if (hit(this.backRect)) return 'back';
    if (this.pending) {
      if (hit(this.confirmRect)) {
        applyImport(this.pending.records);
        this.say(`已导入 · 可用 ${this.pending.records.credits}`, TOKENS.signal);
        this.pending = null;
      } else if (hit(this.cancelRect)) {
        this.pending = null;
        this.say('已取消', TOKENS.steel);
      }
      return null;
    }
    if (hit(this.exportRect)) {
      downloadSave().then(() => this.say('已导出 .json，请妥善保存', TOKENS.signal)).catch(() => this.say('导出失败', PALETTE.hp));
    } else if (hit(this.importRect)) {
      pickAndImportSave((r) => {
        if (r.ok) {
          if (r.after === r.before) {
            this.say('来档与本机余额相同', TOKENS.steel);
            return;
          }
          this.pending = r;
        } else {
          const why: Record<string, string> = { too_large: '文件过大', bad_json: '不是有效的 JSON', bad_format: '不是余烬虫群存档', bad_digest: '文件已损坏（摘要不符）', bad_values: '数值非法' };
          this.say(`导入失败：${why[r.reason] ?? r.reason}`, PALETTE.hp);
        }
      });
    }
    return null;
  }

  private panel: Rect = { x: 0, y: 0, w: 0, h: 0 };

  private layout(w: number, h: number): void {
    const pw = Math.min(440, w - SIDE * 2);
    const ph = 420;
    this.panel = { x: (w - pw) / 2, y: Math.max(90, (h - ph) / 2), w: pw, h: ph };
    const p = this.panel;
    this.backRect = { x: w - SIDE - 50, y: 14, w: 50, h: 40 };
    const bw = (pw - PAD * 2 - 12) / 2;
    this.exportRect = { x: p.x + PAD, y: p.y + 150, w: bw, h: 52 };
    this.importRect = { x: p.x + PAD + bw + 12, y: p.y + 150, w: bw, h: 52 };
    this.confirmRect = { x: p.x + PAD, y: p.y + 300, w: bw, h: 52 };
    this.cancelRect = { x: p.x + PAD + bw + 12, y: p.y + 300, w: bw, h: 52 };
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const fade = easeOutCubic(clamp(this.time / 0.25, 0, 1));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    const p = this.panel;
    // 面板
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeStyle = rgba(TOKENS.signal, 0.5);
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(p.x, p.y, p.w, 3);
    ctx.restore();

    drawText(ctx, '第七避难所 · 档案', SIDE, 22, { size: 10, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, '存档管理', SIDE - 1, 56, { size: 30, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    // 返回
    const b = this.backRect;
    if (b) {
      ctx.save();
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = rgba(TOKENS.bone, 0.3);
      ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
      ctx.strokeStyle = TOKENS.bone;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const ax = b.x + 14;
      const ay = b.y + b.h / 2;
      ctx.beginPath();
      ctx.moveTo(ax + 4, ay - 6);
      ctx.lineTo(ax - 3, ay);
      ctx.lineTo(ax + 4, ay + 6);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, '返回', b.x + 24, b.y + b.h / 2 + 1, { size: 12, weight: 700, spacing: 0.12, align: 'left', color: TOKENS.bone, alpha: fade });
    }

    // 余额 + 档案码
    const rec = loadRecords();
    let y = p.y + PAD + 8;
    drawText(ctx, '信用点', p.x + PAD, y, { size: 11, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, rec.credits.toLocaleString('en-US'), p.x + PAD, y + 34, { size: 34, weight: 900, mono: true, spacing: 0.02, align: 'left', color: TOKENS.signal, alpha: fade });
    drawText(ctx, `共 ${rec.runs} 局 · 撤离 ${rec.evacs} 次`, p.x + p.w - PAD, y + 22, { size: 11, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade });
    y += 58;
    drawRule(ctx, p.x + PAD, y, p.w - PAD * 2, rgba(TOKENS.bone, 0.16), fade);
    y += 18;
    // 档案码（短）
    const short = this.profileId ? this.profileId.slice(0, 8).toUpperCase() : '—';
    drawText(ctx, `档案 ${short}`, p.x + PAD, y, { size: 11, mono: true, spacing: 0.1, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, '换网址 / 换手机：旧站导出，新站导入', p.x + p.w - PAD, y, { size: 11, align: 'right', color: TOKENS.boneDim, alpha: fade });

    // 按钮
    const er = this.exportRect;
    const ir = this.importRect;
    if (er && ir && !this.pending) {
      drawEmberButton(ctx, er, true, fade, { cut: 10 });
      drawText(ctx, '导出存档 .json', er.x + er.w / 2, er.y + er.h / 2 + 1, { size: 14, weight: 700, spacing: 0.14, align: 'center', color: TOKENS.ink, alpha: fade });
      drawEmberButton(ctx, ir, false, fade, { cut: 10 });
      drawText(ctx, '导入存档', ir.x + ir.w / 2, ir.y + ir.h / 2 + 1, { size: 14, weight: 700, spacing: 0.14, align: 'center', color: TOKENS.bone, alpha: fade });
      // 说明
      const lines = wrapText(ctx, '存档保存在本机浏览器里，按网址隔离。换了网址或手机，信用点不会自动跟过来——先在旧网址导出，再到新网址导入。', p.w - PAD * 2, 12);
      lines.slice(0, 4).forEach((line, i) => drawText(ctx, line, p.x + PAD, p.y + 230 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }
    // 导入确认
    if (this.pending) {
      const r = this.pending;
      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = rgba(TOKENS.signal, 0.08);
      ctx.fillRect(p.x + PAD - 6, p.y + 130, p.w - PAD * 2 + 12, 240);
      ctx.restore();
      drawText(ctx, '导入这份存档？', p.x + PAD, p.y + 160, { size: 18, weight: 800, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha: fade });
      drawText(ctx, `本机 ${r.before.toLocaleString('en-US')}  →  来档 ${r.after.toLocaleString('en-US')}`, p.x + PAD, p.y + 192, { size: 14, mono: true, align: 'left', color: TOKENS.signal, alpha: fade });
      const lines = wrapText(ctx, '将替换本机档案（不是相加）。导入前会自动备份当前档到「导入前备份」。', p.w - PAD * 2, 12);
      lines.slice(0, 3).forEach((line, i) => drawText(ctx, line, p.x + PAD, p.y + 222 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
      const cr = this.confirmRect;
      const xr = this.cancelRect;
      if (cr && xr) {
        drawEmberButton(ctx, cr, true, fade, { cut: 10 });
        drawText(ctx, '替换并导入', cr.x + cr.w / 2, cr.y + cr.h / 2 + 1, { size: 14, weight: 700, spacing: 0.12, align: 'center', color: TOKENS.ink, alpha: fade });
        drawEmberButton(ctx, xr, false, fade, { cut: 10 });
        drawText(ctx, '取消', xr.x + xr.w / 2, xr.y + xr.h / 2 + 1, { size: 14, weight: 700, spacing: 0.12, align: 'center', color: TOKENS.bone, alpha: fade });
      }
    }
    // 提示
    if (this.message && this.time < this.message.until) {
      const a = Math.min(1, (this.message.until - this.time) / 0.4);
      const tw = measureText(ctx, this.message.text, { size: 13, weight: 600, spacing: 0.08 }) + 24;
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = rgba(TOKENS.ink, 0.9);
      ctx.fillRect(p.x + (p.w - tw) / 2, p.y + p.h - 50, tw, 30);
      ctx.restore();
      drawText(ctx, this.message.text, p.x + p.w / 2, p.y + p.h - 35, { size: 13, weight: 600, spacing: 0.08, align: 'center', color: this.message.color, alpha: a });
    }
  }
}
