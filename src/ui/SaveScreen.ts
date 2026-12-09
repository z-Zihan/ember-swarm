/**
 * 仓库屏（v1.0.8）：两个标签页 —— 「存档」导出/导入 + 档案码；「成就」24 个成就的解锁进度。
 * 成就列表可滚动（手机竖屏一屏放不下 24 条），触屏拖动 / 鼠标滚轮。
 */
import { clamp, easeOutCubic } from '../game/math';
import { applyImport, downloadSave, loadRecords, pickAndImportSave, type ImportResult, type Records } from '../game/save';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUP_NAMES, type AchievementDef } from '../systems/Achievements';
import type { Input } from '../systems/Input';
import { drawEmberButton, drawRule, drawText, fitTextStyle, measureText, wrapText, type Rect } from './widgets';
import { PALETTE, rgba, TOKENS } from '../render/color';

export type SaveAction = 'back';

const SIDE = 16;
const PAD = 20;
type Tab = 'save' | 'achievements';

export class SaveScreen {
  private time = 0;
  private tab: Tab = 'save';
  private backRect: Rect | null = null;
  private tabRects: Rect[] = [];
  private exportRect: Rect | null = null;
  private importRect: Rect | null = null;
  /** 导入预览：等用户确认（只存 ok 的分支） */
  private pending: Extract<ImportResult, { ok: true }> | null = null;
  private confirmRect: Rect | null = null;
  private cancelRect: Rect | null = null;
  private message: { text: string; color: string; until: number } | null = null;
  private profileId = '';
  /** 成就列表滚动 */
  private scroll = 0;
  private rows: Rect[] = [];
  private listTop = 0;
  private listH = 0;
  private contentH = 0;

  constructor(private readonly openTab: Tab = 'save') {}

  open(tab?: Tab): void {
    this.time = 0;
    this.tab = tab ?? this.openTab;
    this.pending = null;
    this.message = null;
    this.scroll = 0;
    try {
      this.profileId = localStorage.getItem('ember-swarm.profile') ?? '';
    } catch {
      this.profileId = '';
    }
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
    // 成就页滚动
    if (this.tab === 'achievements') {
      const maxScroll = Math.max(0, this.contentH - this.listH);
      if (input.wheelY !== 0) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
      if (input.dragDY !== 0) this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
      this.layout(w, h);
    }
    const click = input.consumeClick();
    if (!click) return null;
    const hit = (r: Rect | null) => r !== null && click.x >= r.x && click.x <= r.x + r.w && click.y >= r.y && click.y <= r.y + r.h;
    if (hit(this.backRect)) return 'back';
    if (hit(this.tabRects[0] ?? null)) { this.tab = 'save'; return null; }
    if (hit(this.tabRects[1] ?? null)) { this.tab = 'achievements'; this.scroll = 0; return null; }
    if (this.tab === 'achievements') return null;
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
    // 成就页需要更高：面板从标题下方一直到屏幕底部
    const top = 92;
    // 面板不超出屏幕底边（Codex：矮屏下 listH 若按屏外底边算，末项永远滚不进来）
    const ph = Math.max(280, h - top - 16);
    this.panel = { x: (w - pw) / 2, y: top, w: pw, h: ph };
    const p = this.panel;
    this.backRect = { x: w - SIDE - 50, y: 14, w: 50, h: 40 };
    const bw = (pw - PAD * 2 - 12) / 2;
    // 导出 / 导入按钮：在「档案」行（p.y+148，字高 11）下方 14px 起，不盖住档案码与换机提示
    const btnY = p.y + 174;
    this.exportRect = { x: p.x + PAD, y: btnY, w: bw, h: 52 };
    this.importRect = { x: p.x + PAD + bw + 12, y: btnY, w: bw, h: 52 };
    this.confirmRect = { x: p.x + PAD, y: p.y + 300, w: bw, h: 52 };
    this.cancelRect = { x: p.x + PAD + bw + 12, y: p.y + 300, w: bw, h: 52 };
    // 标签页
    const tw = (pw - PAD * 2 - 10) / 2;
    this.tabRects = [
      { x: p.x + PAD, y: p.y + 14, w: tw, h: 40 },
      { x: p.x + PAD + tw + 10, y: p.y + 14, w: tw, h: 40 },
    ];
    // 成就列表区域：标签按钮占 p.y+14~54，「已解锁」进度行在 68~82，列表从 88 起（原 70 起，进度行贴着标签按钮）
    this.listTop = p.y + 88;
    this.listH = Math.min(p.h, h - p.y) - 88 - 16;
    const rowH = 64;
    this.contentH = ACHIEVEMENTS.length * rowH;
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.listH));
    this.rows = ACHIEVEMENTS.map((_, i) => ({ x: p.x + PAD - 6, y: this.listTop + i * rowH - this.scroll, w: pw - PAD * 2 + 12, h: rowH - 6 }));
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
    drawText(ctx, this.tab === 'save' ? '仓库' : '成就', SIDE - 1, 56, { size: 30, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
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
    // 标签
    const rec = loadRecords();
    const unlockedCount = ACHIEVEMENTS.filter((a) => rec.achievements[a.id]).length;
    const labels: readonly [string, string][] = [['存档', '导出 / 导入'], ['成就', `${unlockedCount} / ${ACHIEVEMENTS.length}`]];
    this.tabRects.forEach((r, i) => {
      const lab = labels[i] ?? ['存档', ''];
      const on = (i === 0 && this.tab === 'save') || (i === 1 && this.tab === 'achievements');
      drawEmberButton(ctx, r, on, fade, { cut: 8 });
      drawText(ctx, lab[0], r.x + r.w / 2, r.y + r.h / 2 - 7, { size: 14, weight: 700, spacing: 0.14, align: 'center', color: on ? TOKENS.ink : TOKENS.bone, alpha: fade });
      drawText(ctx, lab[1], r.x + r.w / 2, r.y + r.h / 2 + 10, { size: 10, mono: true, spacing: 0.06, align: 'center', color: on ? rgba(TOKENS.ink, 0.75) : TOKENS.steel, alpha: fade });
    });

    if (this.tab === 'achievements') this.drawAchievements(ctx, rec, fade);
    else this.drawSave(ctx, rec, fade);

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

  private drawSave(ctx: CanvasRenderingContext2D, rec: Records, fade: number): void {
    const p = this.panel;
    let y = p.y + 72;
    drawText(ctx, '信用点', p.x + PAD, y, { size: 11, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, rec.credits.toLocaleString('en-US'), p.x + PAD, y + 34, { size: 34, weight: 900, mono: true, spacing: 0.02, align: 'left', color: TOKENS.signal, alpha: fade });
    drawText(ctx, `共 ${rec.runs} 局 · 撤离 ${rec.evacs} 次`, p.x + p.w - PAD, y + 22, { size: 11, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade });
    y += 58;
    drawRule(ctx, p.x + PAD, y, p.w - PAD * 2, rgba(TOKENS.bone, 0.16), fade);
    y += 18;
    const short = this.profileId ? this.profileId.slice(0, 8).toUpperCase() : '—';
    // 「档案码」与「换机提示」同排各靠一边：提示单行不换行，360 宽放不下时缩小字号，两段之间至少留 12px
    const idText = `档案 ${short}`;
    const hint = '换网址 / 换手机：旧站导出，新站导入';
    const idW = measureText(ctx, idText, { size: 11, mono: true, spacing: 0.1 });
    drawText(ctx, idText, p.x + PAD, y, { size: 11, mono: true, spacing: 0.1, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, hint, p.x + p.w - PAD, y, fitTextStyle(ctx, hint, p.w - PAD * 2 - idW - 12, { size: 11, align: 'right', color: TOKENS.boneDim, alpha: fade }, 9.5));

    const er = this.exportRect;
    const ir = this.importRect;
    if (er && ir && !this.pending) {
      drawEmberButton(ctx, er, true, fade, { cut: 10 });
      drawText(ctx, '导出存档 .json', er.x + er.w / 2, er.y + er.h / 2 + 1, { size: 14, weight: 700, spacing: 0.14, align: 'center', color: TOKENS.ink, alpha: fade });
      drawEmberButton(ctx, ir, false, fade, { cut: 10 });
      drawText(ctx, '导入存档', ir.x + ir.w / 2, ir.y + ir.h / 2 + 1, { size: 14, weight: 700, spacing: 0.14, align: 'center', color: TOKENS.bone, alpha: fade });
      // 说明文字从按钮下方 18px 起（按钮高 52）
      const lines = wrapText(ctx, '存档保存在本机浏览器里，按网址隔离。换了网址或手机，信用点不会自动跟过来——先在旧网址导出，再到新网址导入。', p.w - PAD * 2, 12);
      lines.slice(0, 4).forEach((line, i) => drawText(ctx, line, p.x + PAD, er.y + er.h + 18 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }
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
  }

  private drawAchievements(ctx: CanvasRenderingContext2D, rec: Records, fade: number): void {
    const p = this.panel;
    // 进度条
    const total = ACHIEVEMENTS.length;
    const done = ACHIEVEMENTS.filter((a) => rec.achievements[a.id]).length;
    const barX = p.x + PAD;
    const barW = p.w - PAD * 2;
    const barY = this.listTop - 5;
    ctx.save();
    ctx.globalAlpha = fade * 0.25;
    ctx.fillStyle = TOKENS.bone;
    ctx.fillRect(barX, barY, barW, 4);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(barX, barY, barW * (done / total), 4);
    ctx.restore();
    drawText(ctx, `已解锁 ${done} / ${total}`, p.x + PAD, barY - 8, { size: 11, weight: 600, spacing: 0.08, align: 'left', color: TOKENS.steel, alpha: fade });

    // 列表（裁剪）
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x + 4, this.listTop + 8, p.w - 8, this.listH - 8);
    ctx.clip();
    ACHIEVEMENTS.forEach((a, i) => {
      const r = this.rows[i];
      if (!r || r.y + r.h < this.listTop || r.y > this.listTop + this.listH) return;
      const unlocked = rec.achievements[a.id] !== undefined;
      this.drawAchievementRow(ctx, a, r, unlocked, fade);
    });
    ctx.restore();
    // 滚动条
    if (this.contentH > this.listH) {
      const trackY = this.listTop + 8;
      const trackH = this.listH - 8;
      const thumbH = Math.max(30, trackH * (this.listH / this.contentH));
      const ty = trackY + (this.scroll / (this.contentH - this.listH)) * (trackH - thumbH);
      ctx.save();
      ctx.globalAlpha = fade * 0.35;
      ctx.fillStyle = TOKENS.bone;
      ctx.fillRect(p.x + p.w - 6, ty, 2, thumbH);
      ctx.restore();
    }
  }

  private drawAchievementRow(ctx: CanvasRenderingContext2D, a: AchievementDef, r: Rect, unlocked: boolean, fade: number): void {
    const y = r.y;
    // 底色
    ctx.save();
    ctx.globalAlpha = fade * (unlocked ? 1 : 0.55);
    ctx.fillStyle = unlocked ? rgba(TOKENS.signal, 0.08) : rgba(TOKENS.ink2, 0.9);
    ctx.fillRect(r.x, y, r.w, r.h);
    ctx.restore();
    // 左侧徽标：已解锁 = 琥珀实心菱形；未解锁 = 空心
    const cx = r.x + 26;
    const cy = y + r.h / 2;
    ctx.save();
    ctx.globalAlpha = fade * (unlocked ? 1 : 0.4);
    ctx.fillStyle = unlocked ? TOKENS.signal : 'transparent';
    ctx.strokeStyle = unlocked ? TOKENS.signal : TOKENS.steel;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx + 12, cy);
    ctx.lineTo(cx, cy + 12);
    ctx.lineTo(cx - 12, cy);
    ctx.closePath();
    if (unlocked) ctx.fill();
    ctx.stroke();
    ctx.restore();
    // 文字
    const tx = r.x + 52;
    drawText(ctx, a.name, tx, y + 24, { size: 14, weight: 700, spacing: 0.08, align: 'left', color: unlocked ? TOKENS.bone : TOKENS.boneDim, alpha: fade });
    drawText(ctx, a.desc, tx, y + 44, { size: 11, align: 'left', color: TOKENS.steel, alpha: fade });
    // 右侧：奖励 / 分组
    drawText(ctx, `+${a.reward}`, r.x + r.w - 12, y + 24, { size: 12, weight: 700, mono: true, align: 'right', color: unlocked ? TOKENS.steel : TOKENS.signal, alpha: fade });
    drawText(ctx, ACHIEVEMENT_GROUP_NAMES[a.group], r.x + r.w - 12, y + 44, { size: 10, spacing: 0.12, align: 'right', color: TOKENS.steel, alpha: fade * 0.8 });
  }
}
