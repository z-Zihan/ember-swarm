/**
 * 仓库屏（v1.0.8）：两个标签页 —— 「存档」导出/导入 + 档案码；「成就」24 个成就的解锁进度。
 * 成就列表可滚动（手机竖屏一屏放不下 24 条），触屏拖动 / 鼠标滚轮。
 */
import { clamp, easeOutCubic } from '../game/math';
import { applyImport, downloadSave, loadRecords, pickAndImportSave, type ImportResult, type Records } from '../game/save';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUP_NAMES, type AchievementDef } from '../systems/Achievements';
import type { Input } from '../systems/Input';
import {
  backRectFor,
  drawActionButton,
  drawPageHeader,
  drawPanel,
  drawRule,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawText,
  fitTextStyle,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  TYPE,
  wrapText,
  type Rect,
} from './widgets';
import { ASSET, loadImage } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';

export type SaveAction = 'back';

const SIDE = PAGE_SIDE;
const PAD = 18;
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
  /** 存档快照缓存：仅在 open() 与导入成功时读一次 localStorage，消除 60Hz 同步读盘与 JSON.parse */
  private cachedRecords: Records | null = null;
  private cachedUnlockedCount = 0;
  /** 成就列表滚动 */
  private scroll = 0;
  private rows: Rect[] = [];
  private listTop = 0;
  private listH = 0;
  private contentH = 0;

  constructor(private readonly openTab: Tab = 'save') {}

  private refreshRecords(): Records {
    const rec = loadRecords();
    this.cachedRecords = rec;
    let count = 0;
    for (const a of ACHIEVEMENTS) if (rec.achievements[a.id]) count++;
    this.cachedUnlockedCount = count;
    return rec;
  }

  open(tab?: Tab): void {
    this.time = 0;
    this.tab = tab ?? this.openTab;
    this.pending = null;
    this.message = null;
    this.scroll = 0;
    this.refreshRecords();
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
        this.refreshRecords();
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
    const pw = Math.min(480, w - SIDE * 2);
    // 顶栏（返回 8..52，标题 74）下方起面板，避免贴死
    const top = 102;
    const ph = Math.max(280, h - top - 16);
    this.panel = { x: (w - pw) / 2, y: top, w: pw, h: ph };
    const p = this.panel;
    this.backRect = backRectFor(w);
    const bw = (pw - PAD * 2 - 12) / 2;
    // 导出 / 导入按钮：在「档案」行下方留足空隙，不盖住档案码与换机提示
    const btnY = p.y + 178;
    this.exportRect = { x: p.x + PAD, y: btnY, w: bw, h: 50 };
    this.importRect = { x: p.x + PAD + bw + 12, y: btnY, w: bw, h: 50 };
    const confirmY = Math.min(p.y + 306, p.y + p.h - 66);
    this.confirmRect = { x: p.x + PAD, y: confirmY, w: bw, h: 50 };
    this.cancelRect = { x: p.x + PAD + bw + 12, y: confirmY, w: bw, h: 50 };
    // 分段页签：高度 MIN_TOUCH(44)
    const tw = (pw - PAD * 2 - 10) / 2;
    this.tabRects = [
      { x: p.x + PAD, y: p.y + 14, w: tw, h: MIN_TOUCH },
      { x: p.x + PAD + tw + 10, y: p.y + 14, w: tw, h: MIN_TOUCH },
    ];
    // 成就列表区域
    this.listTop = p.y + 92;
    this.listH = Math.max(100, Math.min(p.h, h - p.y) - 92 - 16);
    const rowH = 66;
    this.contentH = ACHIEVEMENTS.length * rowH;
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.listH));
    this.rows = ACHIEVEMENTS.map((_, i) => ({ x: p.x + PAD - 6, y: this.listTop + i * rowH - this.scroll, w: pw - PAD * 2 + 12, h: rowH - 6 }));
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = easeOutCubic(clamp(this.time / 0.25, 0, 1));
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);
    const p = this.panel;
    // 主卡片面板（统一 0px 硬朗直角 + 顶 3px 信号条）
    drawPanel(ctx, p, TOKENS.signal, fade, 0.9);

    // 统一子页顶栏
    drawPageHeader(ctx, w, {
      title: this.tab === 'save' ? '仓库' : '成就',
      tag: { text: '档案终端', color: TOKENS.steel },
      eyebrow: '第七避难所',
      backRect: this.backRect ?? backRectFor(w),
      left: w < 640 ? SIDE : p.x,
      right: w < 640 ? w - SIDE : p.x + p.w,
      alpha: fade,
    });

    // 分段页签（读 open()/导入时缓存的存档快照，不再 60Hz 读盘解析 JSON）
    const rec = this.cachedRecords ?? this.refreshRecords();
    const unlockedCount = this.cachedUnlockedCount;
    drawSegmentedTabs(
      ctx,
      this.tabRects,
      [
        { label: '存档', sub: '导出 / 导入', active: this.tab === 'save', accent: TOKENS.signal },
        { label: '成就', sub: `${unlockedCount} / ${ACHIEVEMENTS.length}`, active: this.tab === 'achievements', accent: TOKENS.signal },
      ],
      fade,
      { textSize: 14, subSize: TYPE.note },
    );

    if (this.tab === 'achievements') this.drawAchievements(ctx, rec, fade);
    else this.drawSave(ctx, rec, fade);

    // 提示浮条
    if (this.message && this.time < this.message.until) {
      const a = Math.min(1, (this.message.until - this.time) / 0.4);
      const tw = measureText(ctx, this.message.text, { size: 13, weight: 600, spacing: 0.08 }) + 24;
      ctx.save();
      ctx.globalAlpha = a * 0.94;
      ctx.fillStyle = rgba(TOKENS.ink, 0.96);
      ctx.fillRect(p.x + (p.w - tw) / 2, p.y + p.h - 50, tw, 30);
      ctx.strokeStyle = rgba(this.message.color, 0.7);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(p.x + (p.w - tw) / 2) + 0.5, Math.round(p.y + p.h - 50) + 0.5, Math.round(tw) - 1, 29);
      ctx.restore();
      drawText(ctx, this.message.text, p.x + p.w / 2, p.y + p.h - 35, { size: 13, weight: 600, spacing: 0.08, align: 'center', color: this.message.color, alpha: a });
    }
  }

  private drawSave(ctx: CanvasRenderingContext2D, rec: Records, fade: number): void {
    const p = this.panel;
    let y = p.y + 76;
    drawText(ctx, '信用点', p.x + PAD, y, { size: TYPE.note, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, rec.credits.toLocaleString('en-US'), p.x + PAD, y + 34, { size: 32, weight: 900, mono: true, spacing: 0.02, align: 'left', color: TOKENS.signal, alpha: fade });
    drawText(ctx, `共 ${rec.runs} 局 · 撤离 ${rec.evacs} 次`, p.x + p.w - PAD, y + 22, { size: TYPE.note, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade });
    y += 58;
    drawRule(ctx, p.x + PAD, y, p.w - PAD * 2, rgba(TOKENS.bone, 0.16), fade);
    y += 18;
    const short = this.profileId ? this.profileId.slice(0, 8).toUpperCase() : '—';
    const idText = `档案 ${short}`;
    const hint = '换网址 / 换手机：旧站导出，新站导入';
    const idW = measureText(ctx, idText, { size: TYPE.note, mono: true, spacing: 0.08 });
    drawText(ctx, idText, p.x + PAD, y, { size: TYPE.note, mono: true, spacing: 0.08, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, hint, p.x + p.w - PAD, y, fitTextStyle(ctx, hint, p.w - PAD * 2 - idW - 12, { size: TYPE.note, align: 'right', color: TOKENS.boneDim, alpha: fade }, 10.5));

    const er = this.exportRect;
    const ir = this.importRect;
    if (er && ir && !this.pending) {
      drawActionButton(ctx, er, '导出存档 .json', 'primary', fade, { cut: 10, size: 14, spacing: 0.1 });
      drawActionButton(ctx, ir, '导入存档', 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
      const lines = wrapText(ctx, '存档保存在本机浏览器里，按网址隔离。换了网址或手机，信用点不会自动跟过来——先在旧网址导出，再到新网址导入。', p.w - PAD * 2, TYPE.body);
      lines.slice(0, 4).forEach((line, i) => drawText(ctx, line, p.x + PAD, er.y + er.h + 20 + i * 19, { size: TYPE.body, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }
    if (this.pending) {
      const r = this.pending;
      const boxTop = p.y + 136;
      const boxH = Math.max(220, (this.confirmRect ? this.confirmRect.y + this.confirmRect.h + 14 - boxTop : 240));
      drawPanel(ctx, { x: p.x + PAD - 6, y: boxTop, w: p.w - PAD * 2 + 12, h: boxH }, TOKENS.alarm, fade, 0.96);
      drawText(ctx, '确认覆盖本机存档？', p.x + PAD, boxTop + 28, { size: TYPE.cardTitle, weight: 800, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
      drawText(ctx, `本机 ${r.before.toLocaleString('en-US')}  →  来档 ${r.after.toLocaleString('en-US')}`, p.x + PAD, boxTop + 60, { size: 14, mono: true, align: 'left', color: TOKENS.signal, alpha: fade });
      const lines = wrapText(ctx, '将替换本机档案（不是相加）。导入前会自动备份当前档到「导入前备份」。', p.w - PAD * 2, 12);
      lines.slice(0, 3).forEach((line, i) => drawText(ctx, line, p.x + PAD, boxTop + 88 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
      const cr = this.confirmRect;
      const xr = this.cancelRect;
      if (cr && xr) {
        // 破坏性覆盖操作：使用警报红 danger 变体明确警示
        drawActionButton(ctx, cr, '替换并导入', 'danger', fade, { cut: 10, size: 14, spacing: 0.1 });
        drawActionButton(ctx, xr, '取消', 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
      }
    }
  }

  private drawAchievements(ctx: CanvasRenderingContext2D, rec: Records, fade: number): void {
    const p = this.panel;
    // 进度条
    const total = ACHIEVEMENTS.length;
    const done = this.cachedUnlockedCount;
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
    drawText(ctx, `已解锁 ${done} / ${total}`, p.x + PAD, barY - 10, { size: TYPE.note, weight: 600, spacing: 0.08, align: 'left', color: TOKENS.steel, alpha: fade });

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
      ctx.globalAlpha = fade * 0.4;
      ctx.fillStyle = TOKENS.bone;
      ctx.fillRect(p.x + p.w - 6, ty, 2, thumbH);
      ctx.restore();
    }
  }

  private drawAchievementRow(ctx: CanvasRenderingContext2D, a: AchievementDef, r: Rect, unlocked: boolean, fade: number): void {
    const y = r.y;
    // 底色 + 左侧 3px 色条（与全站卡片语言一致）
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = unlocked ? rgba(TOKENS.signal, 0.08) : rgba(TOKENS.ink2, 0.88);
    ctx.fillRect(r.x, y, r.w, r.h);
    ctx.strokeStyle = unlocked ? rgba(TOKENS.signal, 0.32) : rgba(TOKENS.bone, 0.14);
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
    ctx.fillStyle = unlocked ? TOKENS.signal : TOKENS.muted;
    ctx.fillRect(r.x, y, 3, r.h);
    ctx.restore();

    // 左侧徽标：v1.6.11 每个成就一枚生成的徽章（未解锁为灰色版）；图没就绪时退回原来的菱形
    const cx = r.x + 26;
    const cy = y + r.h / 2;
    const badge = loadImage(`ach/${a.id}${unlocked ? '' : '-off'}.webp`);
    ctx.save();
    ctx.globalAlpha = fade * (unlocked ? 1 : 0.7);
    if (badge) {
      const bs = Math.min(44, r.h - 12);
      ctx.drawImage(badge, cx - bs / 2, cy - bs / 2, bs, bs);
    } else {
      ctx.fillStyle = unlocked ? TOKENS.signal : 'transparent';
      ctx.strokeStyle = unlocked ? TOKENS.signal : TOKENS.muted;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      if (unlocked) ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // 先算右侧宽度，再限制左侧名称/描述宽度防撞
    const rewardText = `+${a.reward}`;
    const groupText = ACHIEVEMENT_GROUP_NAMES[a.group];
    const rewardStyle = { size: 12, weight: 700, mono: true, align: 'right' as const, color: unlocked ? TOKENS.steel : TOKENS.signal, alpha: fade };
    const groupStyle = { size: TYPE.note, spacing: 0.1, align: 'right' as const, color: unlocked ? TOKENS.steel : TOKENS.muted, alpha: fade };
    const rightW = Math.max(measureText(ctx, rewardText, rewardStyle), measureText(ctx, groupText, groupStyle));
    drawText(ctx, rewardText, r.x + r.w - 12, y + 22, rewardStyle);
    drawText(ctx, groupText, r.x + r.w - 12, y + 43, groupStyle);

    const tx = r.x + 48;
    const leftMaxW = Math.max(80, r.x + r.w - 12 - rightW - 14 - tx);
    drawText(ctx, a.name, tx, y + 22, fitTextStyle(ctx, a.name, leftMaxW, {
      size: 14,
      weight: 700,
      spacing: 0.06,
      align: 'left',
      color: unlocked ? TOKENS.bone : TOKENS.muted,
      alpha: fade,
    }, 11.5));
    drawText(ctx, a.desc, tx, y + 43, fitTextStyle(ctx, a.desc, leftMaxW, {
      size: 12,
      align: 'left',
      color: unlocked ? TOKENS.boneDim : TOKENS.muted,
      alpha: fade,
    }, 10.5));
  }
}
