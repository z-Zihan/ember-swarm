/**
 * 仓库屏（v1.0.8）：两个标签页 —— 「存档」导出/导入；「成就」24 个成就的解锁进度。
 * 成就列表可滚动（手机竖屏一屏放不下 24 条），触屏拖动 / 鼠标滚轮。
 */
import { clamp, easeOutCubic } from '../game/math';
import { applyImport, downloadSave, hasFutureSave, loadRecords, pickAndImportSave, type ImportResult, type Records } from '../game/save';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUP_NAMES, achievementProgressOf, type AchievementDef } from '../systems/Achievements';
import type { Input } from '../systems/Input';
import {
  MIN_TOUCH,
  PAGE_SIDE,
  TYPE,
  backRectFor,
  drawActionButton,
  drawPageHeader,
  drawPanel,
  drawRule,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawTag,
  drawText,
  fitTextStyle,
  measureText,
  roundPath,
  type Rect,
  wrapText,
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
  // v1.8.0：旧客户端只能导出本机新版存档原文。
  private futureLocal = false;
  /** 导入预览：等用户确认（只存 ok 的分支） */
  private pending: Extract<ImportResult, { ok: true }> | null = null;
  private confirmRect: Rect | null = null;
  private cancelRect: Rect | null = null;
  private message: { text: string; color: string; until: number } | null = null;
  /** 存档快照缓存：仅在 open() 与导入成功时读一次 localStorage，消除 60Hz 同步读盘与 JSON.parse */
  private cachedRecords: Records | null = null;
  private cachedUnlockedCount = 0;
  /** 成就列表滚动 */
  private scroll = 0;
  private rows: Rect[] = [];
  private listTop = 0;
  private nextCardH = 0;
  /** 导入确认框里的说明段这次是否画得下（layout 算，draw 用） */
  private noteShown = false;
  /** 未解锁里「离完成最近」的一项：有进度的优先（比例最高），其次按目录顺序 */
  private nextAchievement(rec: Records): { a: (typeof ACHIEVEMENTS)[number]; cur: number; max: number } | null {
    let best: { a: (typeof ACHIEVEMENTS)[number]; cur: number; max: number; ratio: number } | null = null;
    for (const a of ACHIEVEMENTS) {
      if (rec.achievements[a.id] !== undefined) continue;
      const p = achievementProgressOf(a.id, rec);
      if (!p) continue;
      const ratio = p.max > 0 ? p.cur / p.max : 0;
      if (!best || ratio > best.ratio) best = { a, cur: p.cur, max: p.max, ratio };
    }
    return best ? { a: best.a, cur: best.cur, max: best.max } : null;
  }
  /** 成就列表的排版项：分组标题行与成就行交替（rows[i] 仍是第 i 个成就的矩形） */
  private achItems: { y: number; h: number; label?: string; ach?: number }[] = [];
  private static readonly GROUP_ORDER = ['combat', 'survival', 'boss', 'arsenal', 'base', 'special'] as const;
  private static readonly GROUP_NAME: Readonly<Record<string, string>> = { combat: '战斗', survival: '生存', boss: 'Boss', arsenal: '武库', base: '基地', special: '特殊' };
  private listH = 0;
  private contentH = 0;

  constructor(private readonly openTab: Tab = 'save') {}

  private refreshRecords(): Records {
    const rec = loadRecords();
    this.cachedRecords = rec;
    this.futureLocal = hasFutureSave();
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
  }

  private say(text: string, color: string): void {
    this.message = { text, color, until: this.time + 4 };
  }

  // v1.8.0：只有导入前备份和新进度都通过读回核对，才显示成功。
  private confirmImport(): void {
    if (!this.pending || this.pending.future) return;
    const status = applyImport(this.pending);
    if (typeof status !== 'string') {
      this.pending = status;
      this.refreshRecords();
      this.say('本机进度有变化，请重新确认差额', PALETTE.hp);
    } else if (status === 'backup') {
      this.say('没能保留本机进度，请先导出备份', PALETTE.hp);
    } else {
      this.pending = null;
      const rec = this.refreshRecords();
      if (status === 'future') this.say('本机存档版本较新，请更新游戏', PALETTE.hp);
      else if (status === 'failed') this.say('未能核对导入结果，请重新检查进度', PALETTE.hp);
      else this.say(`已导入 · 可用 ${rec.credits}`, TOKENS.signal);
    }
  }

  update(dt: number, input: Input, w: number, h: number): SaveAction | null {
    this.time += dt;
    this.layout(w, h, this.cachedRecords ?? loadRecords());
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
      this.layout(w, h, this.cachedRecords ?? loadRecords());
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
        this.confirmImport();
      } else if (hit(this.cancelRect)) {
        this.pending = null;
        this.say('已取消', TOKENS.steel);
      }
      return null;
    }
    if (hit(this.exportRect)) {
      downloadSave().then(() => {
        try {
          localStorage.setItem('ember-swarm.backup.exported', '1');
        } catch {
          // v1.7.12：标记写入失败不影响已经成功的导出。
        }
        this.say('已导出备份文件，请妥善保存', TOKENS.signal);
      }).catch(() => this.say('导出失败', PALETTE.hp));
    } else if (!this.futureLocal && hit(this.importRect)) {
      this.message = null;
      pickAndImportSave((r) => {
        if (r.ok) {
          if (r.same) {
            this.say('来档与本机进度完全相同', TOKENS.steel);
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

  private layout(w: number, h: number, rec0: Records): void {
    const pw = Math.min(480, w - SIDE * 2);
    // 顶栏（返回 8..52，标题 74）下方起面板，避免贴死
    const top = 102;
    // 存档页的内容到换机提示就结束了：面板高度随内容（至少 330），不再空到屏幕底；成就页是长列表，仍占满
    const ph = this.tab === 'save' && !this.pending ? 340 : Math.max(280, h - top - 16);
    this.panel = { x: (w - pw) / 2, y: top, w: pw, h: ph };
    const p = this.panel;
    this.backRect = backRectFor(w);
    const bw = (pw - PAD * 2 - 12) / 2;
    const btnY = p.y + 158;
    this.exportRect = { x: p.x + PAD, y: btnY, w: bw, h: 50 };
    this.importRect = { x: p.x + PAD + bw + 12, y: btnY, w: bw, h: 50 };
    // v1.8.0：导入确认按钮排在差异行和说明之后，矮屏只排差异行。
    let confirmY = Math.min(p.y + 306, p.y + p.h - 66);
    this.noteShown = false;
    if (this.pending) {
      const noteTop = p.y + (h < 510 ? 68 : 136) + 56 + 72 + 14;
      const noteH = 54;
      this.noteShown = noteTop + noteH + 10 <= p.y + p.h - 66;
      confirmY = Math.min(noteTop + (this.noteShown ? noteH + 10 : 8), p.y + p.h - 66);
    }
    this.confirmRect = { x: p.x + PAD, y: confirmY, w: bw, h: 50 };
    this.cancelRect = { x: p.x + PAD + bw + 12, y: confirmY, w: bw, h: 50 };
    // 分段页签：高度 MIN_TOUCH(44)
    const tw = (pw - PAD * 2 - 10) / 2;
    this.tabRects = [
      { x: p.x + PAD, y: p.y + 14, w: tw, h: MIN_TOUCH },
      { x: p.x + PAD + tw + 10, y: p.y + 14, w: tw, h: MIN_TOUCH },
    ];
    // 成就列表区域
    // 顶部「下一个」卡：按进度挑一项未解锁且离完成最近的（只在成就页显示）
    const next = this.tab === 'achievements' ? this.nextAchievement(this.cachedRecords ?? rec0) : null;
    this.nextCardH = next ? 54 : 0;
    this.listTop = p.y + 92 + this.nextCardH;
    this.listH = Math.max(100, Math.min(p.h, h - p.y) - 92 - this.nextCardH - 16);
    const rowH = 66;
    // 按分组排序后逐行排版：每组前面一行组名（28px）。第一遍只算总高度，钳好滚动量后第二遍算实际位置
    const order = SaveScreen.GROUP_ORDER;
    const sorted = ACHIEVEMENTS.map((a, i) => ({ a, i })).sort((x, y) => order.indexOf(x.a.group) - order.indexOf(y.a.group));
    const place = (scroll: number): number => {
      this.rows = new Array(ACHIEVEMENTS.length);
      this.achItems = [];
      let cy = this.listTop;
      let lastGroup = '';
      for (const { a, i } of sorted) {
        if (a.group !== lastGroup) {
          lastGroup = a.group;
          this.achItems.push({ y: cy - scroll, h: 28, label: SaveScreen.GROUP_NAME[a.group] ?? a.group });
          cy += 28;
        }
        this.rows[i] = { x: p.x + PAD - 6, y: cy - scroll, w: pw - PAD * 2 + 12, h: rowH - 6 };
        this.achItems.push({ y: cy - scroll, h: rowH, ach: i });
        cy += rowH;
      }
      return cy - this.listTop;
    };
    if (this.tab === 'achievements') {
      this.contentH = place(this.scroll);
      this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.listH));
      place(this.scroll);
    } else this.contentH = 0;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const rec = this.cachedRecords ?? this.refreshRecords();
    this.layout(w, h, rec);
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

    // 分段页签（rec 来自上面 open()/导入时缓存的存档快照，不再 60Hz 读盘解析 JSON）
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
      const toastY = h < 510 ? p.y + 36 : this.pending ? Math.min(h - 38, p.y + p.h - 35) : Math.min(h - 38, p.y + p.h + 26);
      const tw = measureText(ctx, this.message.text, { size: 13, weight: 600, spacing: 0.08 }) + 24;
      ctx.save();
      ctx.globalAlpha = a * 0.94;
      roundPath(ctx, p.x + (p.w - tw) / 2, toastY - 15, tw, 30, 8);
      ctx.fillStyle = '#1a1f24';
      ctx.fill();
      ctx.strokeStyle = rgba(this.message.color, 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      drawText(ctx, this.message.text, p.x + p.w / 2, toastY, { size: 13, weight: 600, spacing: 0.08, align: 'center', color: this.message.color, alpha: a });
    }
  }

  private drawSave(ctx: CanvasRenderingContext2D, rec: Records, fade: number): void {
    const p = this.panel;
    const y = p.y + 76;
    // v1.8.0：横屏预览让出高度给差额和确认键。
    const compact = this.panel.h < 390 && !!this.pending;
    if (this.futureLocal && !this.pending) {
      drawText(ctx, '本机存档版本较新，请更新游戏', p.x + PAD, y + 30, { size: 16, weight: 700, align: 'left', color: PALETTE.hp, alpha: fade });
    } else if (!compact) {
      drawText(ctx, '信用点', p.x + PAD, y, { size: TYPE.note, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.steel, alpha: fade });
      // v1.8.0：局数放在标签行，钱包独占下一行。十二位余额带分隔符也要完整显示。
      const width = p.w - PAD * 2;
      const stats = `共 ${rec.runs} 局 · 撤离 ${rec.evacs} 次`;
      const balance = rec.credits.toLocaleString('en-US');
      drawText(ctx, stats, p.x + p.w - PAD, y, fitTextStyle(ctx, stats, width - 58,
        { size: TYPE.note, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade }, 10));
      drawText(ctx, balance, p.x + PAD, y + 34, fitTextStyle(ctx, balance, width,
        { size: 32, weight: 900, mono: true, spacing: 0.02, align: 'left', color: TOKENS.signal, alpha: fade }, 20));
      drawRule(ctx, p.x + PAD, y + 58, width, rgba(TOKENS.bone, 0.16), fade);
    }
    const er = this.exportRect;
    const ir = this.importRect;
    if (er && ir && !this.pending) {
      drawActionButton(ctx, er, this.futureLocal ? '导出存档原文' : '导出备份', 'primary', fade, { cut: 10, size: 14, spacing: 0.1 });
      drawActionButton(ctx, ir, this.futureLocal ? '请更新游戏' : '恢复备份', this.futureLocal ? 'disabled' : 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
      const lines = wrapText(ctx, this.futureLocal ? '本机存档版本较新，当前游戏无法读取和保存进度。请先更新游戏。' : '存档保存在本机浏览器里，按网址隔离。换了网址或手机，信用点不会自动跟过来——先在旧网址导出，再到新网址导入。', p.w - PAD * 2, TYPE.body);
      lines.slice(0, 4).forEach((line, i) => drawText(ctx, line, p.x + PAD, er.y + er.h + 20 + i * 19, { size: TYPE.body, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }
    if (this.pending) {
      const r = this.pending;
      const boxTop = p.y + (compact ? 68 : 136);
      const boxH = Math.max(200, (this.confirmRect ? this.confirmRect.y + this.confirmRect.h + 14 - boxTop : 240));
      drawPanel(ctx, { x: p.x + PAD - 6, y: boxTop, w: p.w - PAD * 2 + 12, h: boxH }, TOKENS.alarm, fade, 0.96);
      drawText(ctx, '本机 → 备份', p.x + p.w - PAD, boxTop + 28, { size: 11, weight: 600, spacing: 0.08, align: 'right', color: TOKENS.steel, alpha: fade });
      drawText(ctx, r.future ? '新版存档，仅供预览' : '确认覆盖本机存档？', p.x + PAD, boxTop + 28, { size: TYPE.cardTitle, weight: 800, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
      // 差异表：本机 → 来档，四项分开写，让玩家知道恢复后会失去什么
      const rows: [string, number, number][] = [
        ['通关关卡', r.diff.levels[0], r.diff.levels[1]],
        ['成就', r.diff.achievements[0], r.diff.achievements[1]],
        ['信用点', r.diff.credits[0], r.diff.credits[1]],
        ['总局数', r.diff.runs[0], r.diff.runs[1]],
      ];
      let ry = boxTop + 56;
      for (const [label, a, b] of rows) {
        const changed = a !== b;
        drawText(ctx, label, p.x + PAD, ry, { size: 12, align: 'left', color: TOKENS.steel, alpha: fade });
        // v1.8.0：导入双方的余额、局数都可能有十二位，差额也按剩余宽度排版。
        const diff = `${a.toLocaleString('en-US')}  →  ${b.toLocaleString('en-US')}`;
        drawText(ctx, diff, p.x + PAD + 60, ry, fitTextStyle(ctx, diff, p.w - PAD * 2 - 60,
          { size: 13, weight: 700, mono: true, align: 'left', color: changed ? (b < a ? PALETTE.hp : TOKENS.signal) : TOKENS.boneDim, alpha: fade }, 10.5));
        ry += 18;
      }
      const allEqual = rows.every(([, a, b]) => a === b);
      const sameNote = allEqual && !r.same ? '四项数量相同，但两份存档的内容并不完全一样。' : allEqual ? '四项数量都相同。' : '';
      drawText(ctx, sameNote, p.x + PAD, ry + 2, { size: TYPE.note, mono: false, align: 'left', color: TOKENS.signal, alpha: fade });
      if (this.noteShown && !r.future) {
        const lines = wrapText(ctx, '导入会替换本机进度。想留一份当前进度，请先取消，再点「导出备份」。', p.w - PAD * 2, 12);
        lines.slice(0, 3).forEach((line, i) => drawText(ctx, line, p.x + PAD, boxTop + 56 + 72 + 18 + 14 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
      }
      const cr = this.confirmRect;
      const xr = this.cancelRect;
      if (cr && xr) {
        // 破坏性覆盖操作：使用警报红 danger 变体明确警示
        drawActionButton(ctx, cr, r.future ? '请更新游戏' : '替换并导入', r.future ? 'disabled' : 'danger', fade, { cut: 10, size: 14, spacing: 0.1 });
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
    const barY = p.y + 87; // 固定在「下一个」卡上方；原来用 listTop-5，加了卡之后会穿进卡里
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

    // 「下一个」卡：把最近的目标置顶并写实际进度
    const next = this.nextAchievement(rec);
    if (next) {
      const n = next;
      const cx = p.x + PAD - 6;
      const cy = p.y + 92;
      const cw = p.w - PAD * 2 + 12;
      ctx.save();
      ctx.globalAlpha = fade;
      roundPath(ctx, cx, cy, cw, this.nextCardH, 10);
      ctx.fillStyle = rgba(TOKENS.signal, 0.08);
      ctx.fill();
      ctx.strokeStyle = rgba(TOKENS.signal, 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      const tw = drawTag(ctx, '下一个', cx + 10, cy + 12, { size: TYPE.note, bg: TOKENS.signal, variant: 'solid', h: 20, alpha: fade });
      drawText(ctx, n.a.name, cx + 10 + tw + 8, cy + 12, { size: 13, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: fade });
      const progText = `${n.cur.toLocaleString('en-US')} / ${n.max.toLocaleString('en-US')}`;
      drawText(ctx, progText, cx + cw - 10, cy + 12, { size: TYPE.note, mono: true, weight: 700, align: 'right', color: TOKENS.signal, alpha: fade });
      const barW = cw - 20;
      ctx.save();
      ctx.globalAlpha = fade * 0.25;
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(cx + 10, cy + 36, barW, 4);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(cx + 10, cy + 36, barW * Math.min(1, n.cur / Math.max(1, n.max)), 4);
      ctx.restore();
    }

    // 列表（裁剪）
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x + 4, this.listTop + 8, p.w - 8, this.listH - 8);
    ctx.clip();
    for (const it of this.achItems) {
      if (it.y + it.h < this.listTop || it.y > this.listTop + this.listH) continue;
      if (it.label !== undefined) {
        drawText(ctx, it.label, p.x + PAD, it.y + 18, { size: 13, weight: 700, spacing: 0.12, align: 'left', color: TOKENS.signal, alpha: fade });
        continue;
      }
      const a = ACHIEVEMENTS[it.ach ?? -1];
      const r = this.rows[it.ach ?? -1];
      if (!a || !r) continue;
      const unlocked = rec.achievements[a.id] !== undefined;
      const pr = !unlocked ? achievementProgressOf(a.id, rec) : null;
      this.drawAchievementRow(ctx, a, r, unlocked, fade, pr ? `${pr.cur.toLocaleString('en-US')} / ${pr.max.toLocaleString('en-US')}` : undefined);
    }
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

  /** progressText：未解锁的累计型成就显示实际进度，代替右下角的类别字（列表已有分组标题） */
  private drawAchievementRow(ctx: CanvasRenderingContext2D, a: AchievementDef, r: Rect, unlocked: boolean, fade: number, progressText?: string): void {
    const y = r.y;
    // 底色 + 左侧 3px 色条（与全站卡片语言一致）
    ctx.save();
    ctx.globalAlpha = fade;
      // 圆角卡片；已解锁为琥珀细描边
    roundPath(ctx, r.x, y, r.w, r.h, 10);
    ctx.fillStyle = unlocked ? rgba(TOKENS.signal, 0.07) : rgba('#ffffff', 0.035);
    ctx.fill();
    ctx.strokeStyle = unlocked ? rgba(TOKENS.signal, 0.32) : rgba('#ffffff', 0.07);
    ctx.lineWidth = 1;
    ctx.stroke();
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
    const groupText = progressText ?? ACHIEVEMENT_GROUP_NAMES[a.group];
    const rewardStyle = { size: 12, weight: 700, mono: true, align: 'right' as const, color: unlocked ? TOKENS.signal : TOKENS.steel, alpha: fade };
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
