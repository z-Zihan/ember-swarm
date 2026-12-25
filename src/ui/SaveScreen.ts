/**
 * 仓库屏（v1.0.8）：两个标签页 —— 「存档」导出/导入；「成就」26 个成就的解锁进度。
 * 成就列表可滚动（手机竖屏一屏放不下 26 条），触屏拖动 / 鼠标滚轮。
 */
import { clamp, easeOutCubic } from '../game/math';
import { applyImport, exportSave, sameRecord, readWarehouse, pickAndImportSave, type ExportFile, type ImportResult, type Records } from '../game/save';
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
type Warehouse = ReturnType<typeof readWarehouse>;
type Verified = Exclude<Warehouse, { kind: 'unavailable' }>;
const RESELECT = '本机进度有变化，请重新选择文件';
const UNAVAILABLE = '读不到存档，请重新打开仓库';

export class SaveScreen {
  // v1.8.0：进入、退出或确认替换时让旧文件任务失效，档案内容另按完整记录核对。
  private transferId = 0;
  // v1.8.0：连续选档只接受最后一次选择，打开选择器不应取消正在准备的导出。
  private pickerId = 0;
  private time = 0;
  private tab: Tab = 'save';
  private backRect: Rect | null = null;
  private tabRects: Rect[] = [];
  private exportRect: Rect | null = null;
  private importRect: Rect | null = null;
  // v1.8.0：旧客户端只能导出本机新版存档原文。
  private futureLocal = false;
  private unavailable = true;
  /** 导入预览：等用户确认（只存 ok 的分支） */
  private pending: Extract<ImportResult, { ok: true }> | null = null;
  private confirmRect: Rect | null = null;
  private cancelRect: Rect | null = null;
  private message: { text: string; color: string; until: number } | null = null;
  /** 进仓库、导入和跨页通知时刷新快照，不逐帧读盘。 */
  private cachedRecords: Records | null = null;
  private cachedUnlockedCount = 0;
  /** 成就列表滚动 */
  private scroll = 0;
  private rows: Rect[] = [];
  private compactHeader = false;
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
  private listH = 0;
  private contentH = 0;

  constructor(private readonly openTab: Tab = 'save') {}

  // v1.8.0：核实失败只锁住操作，保留上次的余额、成就或新版保护；首次失败没有可显示的进度。
  private refreshRecords(state: Warehouse): void {
    this.unavailable = state.kind === 'unavailable';
    if (state.kind === 'unavailable') return;
    this.futureLocal = state.kind === 'future';
    this.cachedRecords = state.kind === 'ordinary' ? state.records : null;
    this.cachedUnlockedCount = 0;
    if (this.cachedRecords) {
      for (const a of ACHIEVEMENTS) if (this.cachedRecords.achievements[a.id] !== undefined) this.cachedUnlockedCount++;
    }
  }

  // v1.8.0：通知和操作中发现失效都撤销旧任务，不重置页签或滚动。主备连续通知保留重选提示。
  storageChanged(state = readWarehouse()): Warehouse {
    this.transferId++;
    if (this.pending) this.say(RESELECT, PALETTE.hp);
    else if (this.message?.text !== RESELECT || this.time >= this.message.until) this.message = null;
    this.pending = null;
    this.refreshRecords(state);
    return state;
  }

  // v1.8.0：标题可以进入只读的仓库。结算备份须先核实本次进度，失败时保留结算页。
  open(tab?: Tab, expected?: Records): 'ready' | 'changed' | 'unavailable' {
    this.time = 0;
    this.tab = tab ?? this.openTab;
    this.pending = null;
    this.message = null;
    this.scroll = 0;
    this.transferId++;
    try {
      const current = readWarehouse();
      this.refreshRecords(current);
      if (expected) {
        if (current.kind === 'unavailable') return 'unavailable';
        if (current.kind === 'future' || !sameRecord(expected, current.records)) return 'changed';
      }
      return 'ready';
    } catch {
      return 'unavailable';
    }
  }

  // v1.8.0：主备任一份拒读就中止，不能用可读的另一份自证。下载落地后也要核对才写成功标记。
  private checkDownload(source: Verified): boolean {
    const current = readWarehouse();
    if (source.kind === 'ordinary' && current.kind === 'ordinary'
      && sameRecord(source.records, current.records) && sameRecord(source.exportRecords, current.exportRecords)) return true;
    if (source.kind === 'future' && current.kind === 'future'
      && JSON.stringify(source.raw) === JSON.stringify(current.raw)) return true;
    this.storageChanged(current);
    if (!this.message) this.say('存档已变，未导出备份', PALETTE.hp);
    return false;
  }

  private async downloadBackup(transferId: number): Promise<Verified | null> {
    const current = readWarehouse();
    const expected = this.cachedRecords;
    if (current.kind === 'unavailable' || (current.kind === 'future') !== this.futureLocal
      || (current.kind === 'ordinary' && !expected)) {
      this.storageChanged(current);
      return null;
    }
    // v1.8.0：原文从同一次读取直接下载。普通档在等待摘要前后都核对，兼容旧档导出时的规整。
    let file: ExportFile | Record<string, string>;
    if (current.kind === 'future') {
      file = current.raw;
    } else {
      file = await exportSave(current.exportRecords);
      if (transferId !== this.transferId) return null;
      let matches = expected && sameRecord(expected, current.records);
      if (expected && matches && !sameRecord({ ...expected, version: file.records.version }, file.records)) {
        matches = sameRecord(file.records, (await exportSave(expected)).records);
      }
      if (transferId !== this.transferId || !this.checkDownload(current)) return null;
      if (!matches) {
        this.storageChanged(current);
        if (!this.message) this.say('存档已变，未导出备份', PALETTE.hp);
        return null;
      }
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `embersave-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return current;
  }

  private say(text: string, color: string): void {
    this.message = { text, color, until: this.time + 4 };
  }

  // v1.8.0：选文件、收到预览和确认（含备份失败后的重试）都只能基于可核实的普通档。
  private importAllowed(preview?: Records): boolean {
    const current = readWarehouse();
    if (current.kind !== 'ordinary' || this.futureLocal || this.unavailable) {
      this.storageChanged(current);
      return false;
    }
    if (preview && !sameRecord(preview, current.records)) {
      this.storageChanged(current);
      this.say(RESELECT, PALETTE.hp);
      return false;
    }
    this.refreshRecords(current);
    return true;
  }

  private confirmImport(): void {
    const pending = this.pending;
    if (!pending || pending.future || !this.importAllowed()) return;
    this.transferId++;
    const status = applyImport(pending);
    const current = readWarehouse();
    if (current.kind !== 'ordinary') {
      // v1.8.0：存档层已确认导入时，仓库再读失败也不能把已完成的预览当成失效文件。
      if (status === 'confirmed') this.pending = null;
      this.storageChanged(current);
      if (status === 'failed') this.say('未能核对导入结果，请重新检查进度', PALETTE.hp);
      return;
    }
    this.refreshRecords(current);
    if (typeof status !== 'string') {
      if (!sameRecord(status.current, current.records)) {
        this.storageChanged(current);
        return;
      }
      this.pending = status;
      this.say('本机进度有变化，请重新确认差额', PALETTE.hp);
    } else if (status === 'backup') {
      this.say('没能保留本机进度，请先导出备份', PALETTE.hp);
    } else {
      this.pending = null;
      if (status === 'future') this.say('本机存档版本较新，请更新游戏', PALETTE.hp);
      else if (status === 'failed' || !sameRecord(current.records, pending.records)) this.say('未能核对导入结果，请重新检查进度', PALETTE.hp);
      else this.say(`已导入 · 可用 ${current.records.credits}`, TOKENS.signal);
    }
  }

  update(dt: number, input: Input, w: number, h: number): SaveAction | null {
    this.time += dt;
    this.layout(w, h, this.cachedRecords);
    if (this.time < 0.2) {
      input.consumeClick();
      return null;
    }
    // v1.8.0：触屏和键盘离开都取消仍在准备的文件和回执。
    const back = () => { this.transferId++; return 'back' as const; };
    if (input.pressedAny('Escape', 'Backspace')) return back();
    // 成就页滚动
    if (this.tab === 'achievements') {
      const maxScroll = Math.max(0, this.contentH - this.listH);
      if (input.wheelY !== 0) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
      if (input.dragDY !== 0) this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
      this.layout(w, h, this.cachedRecords);
    }
    const click = input.consumeClick();
    if (!click) return null;
    const hit = (r: Rect | null) => r !== null && click.x >= r.x && click.x <= r.x + r.w && click.y >= r.y && click.y <= r.y + r.h;
    if (hit(this.backRect)) return back();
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
    const transferId = this.transferId;
    // v1.8.0：上次读不到时，这一按只重新核对。恢复后按新显示的操作再点，不直接下载。
    if (this.unavailable) {
      if (hit(this.exportRect)) this.storageChanged();
      return null;
    }
    if (hit(this.exportRect)) {
      this.downloadBackup(transferId).then(sent => {
        if (!sent || transferId !== this.transferId || !this.checkDownload(sent)) return;
        try {
          localStorage.setItem('ember-swarm.backup.exported', '1');
        } catch {
          // v1.7.12：标记写入失败不影响已经成功的导出。
        }
        this.say('已导出备份文件，请妥善保存', TOKENS.signal);
      }).catch(() => {
        if (transferId === this.transferId) this.say('导出失败', PALETTE.hp);
      });
    } else if (!this.futureLocal && hit(this.importRect) && this.importAllowed()) {
      this.message = null;
      const pickerId = ++this.pickerId;
      pickAndImportSave((r) => {
        if (transferId !== this.transferId) return;
        if (pickerId !== this.pickerId || !this.importAllowed(r.ok ? r.current : undefined)) return;
        if (r.ok) {
          if (r.same) {
            this.say('来档与本机进度完全相同', TOKENS.steel);
            return;
          }
          this.pending = r;
        } else if (r.reason === 'read_failed') {
          // v1.8.0：文件未读到，保留本机进度并让玩家重新选择。
          this.say('文件读不出来，请重新选择', PALETTE.hp);
        } else {
          const why: Record<string, string> = { too_large: '文件过大', bad_json: '不是有效的 JSON', bad_format: '不是余烬虫群存档', bad_digest: '文件已损坏（摘要不符）', bad_values: '数值非法' };
          this.say(`导入失败：${why[r.reason] ?? r.reason}`, PALETTE.hp);
        }
      });
    }
    return null;
  }

  private panel: Rect = { x: 0, y: 0, w: 0, h: 0 };

  private layout(w: number, h: number, rec0: Records | null): void {
    const pw = Math.min(480, w - SIDE * 2);
    // 顶栏（返回 8..52，标题 74）下方起面板，避免贴死
    // v1.8.0：返回、页签、目标和一整行成就优先。矮屏合并标题行，省去装饰标签。
    const compact = this.tab === 'achievements' ? h < 368 : h < 398;
    this.compactHeader = compact;
    const top = compact ? 56 : 102;
    // v1.8.0：页面先保留页签、四项差额和两枚确认键。普通存档页按按钮下方的说明留白。
    const room = h - top - (compact ? 8 : 16);
    const ph = this.tab === 'achievements' || this.pending ? room : Math.min(room, 158 + 50 + 16 + 76 + PAD);
    this.panel = { x: (w - pw) / 2, y: top, w: pw, h: ph };
    const p = this.panel;
    this.backRect = backRectFor(w);
    const bw = (pw - PAD * 2 - 12) / 2;
    const btnY = p.y + 158;
    this.exportRect = { x: p.x + PAD, y: btnY, w: bw, h: 50 };
    this.importRect = { x: p.x + PAD + bw + 12, y: btnY, w: bw, h: 50 };
    // v1.8.0：导入确认按钮排在差异行和说明之后，矮屏只排差异行。
    let confirmY = p.y + p.h - (h < 340 ? 54 : 66);
    this.noteShown = false;
    if (this.pending) {
      const noteTop = p.y + (h < 510 ? 68 : 136) + 56 + 72 + 14;
      const noteH = 54;
      this.noteShown = noteTop + noteH + 10 <= p.y + p.h - 66;
      confirmY = Math.min(noteTop + (this.noteShown ? noteH + 10 : 8), confirmY);
    }
    const confirmW = Math.max(bw, 154);
    this.confirmRect = { x: p.x + PAD, y: confirmY, w: confirmW, h: 50 };
    this.cancelRect = { x: p.x + PAD + confirmW + 12, y: confirmY, w: bw * 2 - confirmW, h: 50 };
    // 分段页签：高度 MIN_TOUCH(44)
    const tw = (pw - PAD * 2 - 10) / 2;
    this.tabRects = [
      { x: p.x + PAD, y: p.y + 14, w: tw, h: MIN_TOUCH },
      { x: p.x + PAD + tw + 10, y: p.y + 14, w: tw, h: MIN_TOUCH },
    ];
    // 成就列表区域
    // 顶部「下一个」卡：按进度挑一项未解锁且离完成最近的（只在成就页显示）
    const next = this.tab === 'achievements' && rec0 ? this.nextAchievement(rec0) : null;
    this.nextCardH = next ? 68 : 0;
    // v1.8.0：裁剪、滚动上限和滚动条使用同一个可见区，留白不计入列表。
    this.listTop = p.y + (compact ? 66 : 92) + this.nextCardH + 8;
    this.listH = Math.max(0, p.y + p.h - this.listTop - (compact ? 8 : 16));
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
          this.achItems.push({ y: cy - scroll, h: 28, label: ACHIEVEMENT_GROUP_NAMES[a.group] });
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
    const rec = this.cachedRecords;
    this.layout(w, h, rec);
    const fade = easeOutCubic(clamp(this.time / 0.25, 0, 1));
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);
    const p = this.panel;
    // 主卡片面板（统一 0px 硬朗直角 + 顶 3px 信号条）
    drawPanel(ctx, p, TOKENS.signal, fade, 0.9);

    // 统一子页顶栏
    const compact = this.compactHeader;
    const back = this.backRect ?? backRectFor(w);
    const { titleEnd, titleY } = drawPageHeader(ctx, w, {
      title: this.tab === 'save' ? '仓库' : '成就',
      ...(compact ? { titleY: 30 } : { tag: { text: '档案终端', color: TOKENS.steel }, eyebrow: '第七避难所' }),
      backRect: back,
      left: compact ? back.x + back.w + 16 : w < 640 ? SIDE : p.x,
      right: w < 640 ? w - SIDE : p.x + p.w,
      alpha: fade,
    });

    // 分段页签（rec 来自上面 open()/导入时缓存的存档快照，不再 60Hz 读盘解析 JSON）
    // v1.8.0：更矮的横屏把总数收进成就页签，连同进度条给列表腾出一行。
    const count = rec ? `${this.cachedUnlockedCount} / ${ACHIEVEMENTS.length}` : '暂不可用';
    const progress = compact ? `已解锁 ${count}` : '累计进度';
    drawSegmentedTabs(
      ctx,
      this.tabRects,
      [
        { label: '存档', sub: this.unavailable ? '暂时读不到存档' : '导出 / 导入', active: this.tab === 'save', accent: TOKENS.signal },
        { label: '成就', sub: this.tab === 'achievements' && rec ? progress : count, active: this.tab === 'achievements', accent: TOKENS.signal },
      ],
      fade,
      { textSize: 14, subSize: TYPE.note },
    );

    if (this.tab === 'save') this.drawSave(ctx, rec, fade);
    else if (rec) this.drawAchievements(ctx, rec, fade);
    else this.drawUnknown(ctx, fade);

    // v1.8.0：页签和上次核实的进度必须可见。重选提示先显示，读取失败持续到恢复，普通回执让位。
    const active = this.message && this.time < this.message.until ? this.message : null;
    const notice = this.unavailable && active?.text !== RESELECT
      ? { text: UNAVAILABLE, color: PALETTE.hp, until: Infinity } : active;
    if (notice) {
      const a = Math.min(1, (notice.until - this.time) / 0.4);
      // v1.8.0：返回、页签和成就列表优先。下方没有空位时，提示在标题右侧折行。
      if (this.tab === 'achievements' || h < 510) {
        const right = w < 640 ? w - SIDE : p.x + p.w;
        const lines = wrapText(ctx, notice.text, right - titleEnd - 20, 12, 600);
        for (const [i, line] of lines.entries()) {
          drawText(ctx, line, right, titleY + (i - (lines.length - 1) / 2) * 15,
            { size: 12, weight: 600, align: 'right', color: notice.color, alpha: a });
        }
        return;
      }
      const toastY = this.pending ? Math.min(h - 38, p.y + p.h - 35) : Math.min(h - 38, p.y + p.h + 26);
      const tw = measureText(ctx, notice.text, { size: 13, weight: 600, spacing: 0.08 }) + 24;
      ctx.save();
      ctx.globalAlpha = a * 0.94;
      roundPath(ctx, p.x + (p.w - tw) / 2, toastY - 15, tw, 30, 8);
      ctx.fillStyle = '#1a1f24';
      ctx.fill();
      ctx.strokeStyle = rgba(notice.color, 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      drawText(ctx, notice.text, p.x + p.w / 2, toastY, { size: 13, weight: 600, spacing: 0.08, align: 'center', color: notice.color, alpha: a });
    }
  }

  // v1.8.0：没有普通档快照时，两个页签都不展示虚构的零余额或成就进度。
  private drawUnknown(ctx: CanvasRenderingContext2D, fade: number): void {
    const text = this.futureLocal ? '本机存档版本较新，请更新游戏' : '本机进度暂时无法核实';
    drawText(ctx, text, this.panel.x + PAD, this.panel.y + 106, { size: 16, weight: 700, align: 'left', color: PALETTE.hp, alpha: fade });
  }

  private drawSave(ctx: CanvasRenderingContext2D, rec: Records | null, fade: number): void {
    const p = this.panel;
    const y = p.y + 76;
    // v1.8.0：横屏预览让出高度给差额和确认键。
    const compact = p.h < 392 && !!this.pending;
    if (!rec) {
      this.drawUnknown(ctx, fade);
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
      const exportLabel = this.unavailable ? '重新核对' : this.futureLocal ? '导出存档原文' : '导出备份';
      drawActionButton(ctx, er, exportLabel, 'primary', fade, { cut: 10, size: 14, spacing: 0.1 });
      // v1.8.0：普通档的按钮和迁移说明统一称作备份，新版只读时保留更新提示。
      const importLabel = this.unavailable ? '暂不可用' : this.futureLocal ? '请更新游戏' : '导入备份';
      drawActionButton(ctx, ir, importLabel, this.unavailable || this.futureLocal ? 'disabled' : 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
      const note = this.unavailable ? '进度还没核实，暂时不能导出或导入备份。' : this.futureLocal
        ? '本机存档版本较新，当前游戏无法读取和保存进度。请先更新游戏。'
        : '进度存在本机浏览器里。换网址或手机前，先在旧网址导出备份，再到新网址导入备份。';
      const noteSize = p.h < 278 ? 11 : TYPE.body;
      const lines = wrapText(ctx, note, p.w - PAD * 2, noteSize);
      const step = Math.min(19, (p.h - 212) / lines.length);
      lines.forEach((line, i) => drawText(ctx, line, p.x + PAD, er.y + er.h + 4 + (i + 0.5) * step, { size: noteSize, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }
    if (this.pending) {
      const r = this.pending;
      const boxTop = p.y + (compact ? 68 : 136);
      const boxH = Math.min(p.y + p.h - boxTop, this.confirmRect ? this.confirmRect.y + this.confirmRect.h + 14 - boxTop : 240);
      drawPanel(ctx, { x: p.x + PAD - 6, y: boxTop, w: p.w - PAD * 2 + 12, h: boxH }, TOKENS.alarm, fade, 0.96);
      drawText(ctx, '本机 → 备份', p.x + p.w - PAD, boxTop + 28, { size: 11, weight: 600, spacing: 0.08, align: 'right', color: TOKENS.steel, alpha: fade });
      drawText(ctx, r.future ? '新版存档，仅供预览' : '用文件替换本机存档？', p.x + PAD, boxTop + 28, { size: p.w < 330 ? 15 : TYPE.cardTitle, weight: 800, spacing: 0, align: 'left', color: TOKENS.bone, alpha: fade });
      // 差异表：本机 → 来档，四项分开写，让玩家知道恢复后会失去什么
      const rows: [string, number, number][] = [
        ['通关关卡', r.diff.levels[0], r.diff.levels[1]],
        ['成就', r.diff.achievements[0], r.diff.achievements[1]],
        ['信用点', r.diff.credits[0], r.diff.credits[1]],
        ['总局数', r.diff.runs[0], r.diff.runs[1]],
      ];
      let ry = boxTop + (compact ? 50 : 56);
      for (const [label, a, b] of rows) {
        const changed = a !== b;
        drawText(ctx, label, p.x + PAD, ry, { size: 12, align: 'left', color: TOKENS.steel, alpha: fade });
        // v1.8.0：导入双方的余额、局数都可能有十二位，差额也按剩余宽度排版。
        const offset = label.length * 12 + 10;
        const arrow = p.w < 330 ? '→' : '  →  ';
        const diff = `${a.toLocaleString('en-US')}${arrow}${b.toLocaleString('en-US')}`;
        drawText(ctx, diff, p.x + PAD + offset, ry, fitTextStyle(ctx, diff, p.w - PAD * 2 - offset,
          { size: 13, weight: 700, mono: true, align: 'left', color: changed ? (b < a ? PALETTE.hp : TOKENS.signal) : TOKENS.boneDim, alpha: fade }, 10.5));
        ry += 18;
      }
      const allEqual = rows.every(([, a, b]) => a === b);
      const sameNote = allEqual && !r.same ? '四项数量相同，但两份存档的内容并不完全一样。' : allEqual ? '四项数量都相同。' : '';
      if (sameNote) drawText(ctx, sameNote, p.x + PAD, ry + 2, fitTextStyle(ctx, sameNote, p.w - PAD * 2,
        { size: TYPE.note, mono: false, align: 'left', color: TOKENS.signal, alpha: fade }, 10));
      if (this.noteShown && !r.future) {
        const lines = wrapText(ctx, '文件里的进度会盖掉本机进度。想留住这一份，先取消，再导出备份。', p.w - PAD * 2, 12);
        lines.slice(0, 3).forEach((line, i) => drawText(ctx, line, p.x + PAD, boxTop + 56 + 72 + 18 + 14 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
      }
      const cr = this.confirmRect;
      const xr = this.cancelRect;
      if (cr && xr) {
        // 破坏性覆盖操作：使用警报红 danger 变体明确警示
        // v1.8.0：替换对象写在按钮上，给窄屏确认键多留几个字。
        drawActionButton(ctx, cr, r.future ? '请更新游戏' : '用文件替换本机存档', r.future ? 'disabled' : 'danger', fade, { cut: 10, size: 14, spacing: 0 });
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
    const nextTop = this.listTop - this.nextCardH - 8;
    const barY = nextTop - 5;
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
    if (!this.compactHeader) drawText(ctx, `已解锁 ${done} / ${total}`, p.x + PAD, barY - 10, { size: TYPE.note, weight: 600, spacing: 0.08, align: 'left', color: TOKENS.steel, alpha: fade });

    // 「下一个」卡：把最近的目标置顶并写实际进度
    const next = this.nextAchievement(rec);
    if (next) {
      const n = next;
      const cx = p.x + PAD - 6;
      const cy = nextTop;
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
      const tw = drawTag(ctx, '下一个', cx + 10, cy + 16, { size: TYPE.note, bg: TOKENS.signal, variant: 'solid', h: 20, alpha: fade });
      drawText(ctx, n.a.name, cx + 10 + tw + 8, cy + 16, { size: 13, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: fade });
      // v1.8.0：用剩余量和对应单位，不能把局数、信用点或基地等级说成虫子。
      const left = Math.max(0, n.max - n.cur).toLocaleString('en-US');
      const id = n.a.id;
      const goal = n.cur >= n.max ? '已达目标，等待结算'
        : id.startsWith('kills') ? `再打倒 ${left} 只`
        : id.startsWith('bosses') ? `再打倒 ${left} 位关主`
        : id.startsWith('runs') ? `再完成 ${left} 局`
        : id.startsWith('credits') ? `再赚 ${left} 信用点` : `基地再升 ${left} 级`;
      drawText(ctx, goal + ' · 累计', cx + 10, cy + 37, { size: 13, weight: 700, align: 'left', color: TOKENS.signal, alpha: fade });
      const barW = cw - 20;
      ctx.save();
      ctx.globalAlpha = fade * 0.25;
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(cx + 10, cy + 54, barW, 4);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(cx + 10, cy + 54, barW * Math.min(1, n.cur / Math.max(1, n.max)), 4);
      ctx.restore();
    }

    // 列表（裁剪）
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x + 4, this.listTop, p.w - 8, this.listH);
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
      const trackY = this.listTop;
      const trackH = this.listH;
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
    const groupText = unlocked ? '已入账' : progressText ?? ACHIEVEMENT_GROUP_NAMES[a.group];
    const rewardStyle = { size: 12, weight: 700, mono: true, align: 'right' as const, color: unlocked ? TOKENS.signal : TOKENS.steel, alpha: fade };
    // v1.8.0：长条件独占第二行，窄屏进度落在第三行；已入账的短标签仍在金额下面。
    const groupStyle = { size: TYPE.note, align: 'right' as const, color: TOKENS.boneDim, alpha: fade };
    const right = r.x + r.w - 12;
    const tx = r.x + 54;
    const rewardW = measureText(ctx, rewardText, rewardStyle);
    const groupW = measureText(ctx, groupText, groupStyle);
    const stack = !progressText || r.w >= 340;
    const leftMaxW = right - tx - rewardW - 8;
    drawText(ctx, rewardText, right, y + 20, rewardStyle);
    drawText(ctx, groupText, right, y + (stack ? 44 : 51), groupStyle);

    drawText(ctx, a.name, tx, y + (stack ? 22 : 18), fitTextStyle(ctx, a.name, leftMaxW, {
      size: 14,
      weight: 700,
      spacing: 0.06,
      align: 'left',
      color: unlocked ? TOKENS.bone : TOKENS.muted,
      alpha: fade,
    }, 11.5));
    const descWidth = right - tx - (stack ? groupW + 6 : 0);
    drawText(ctx, a.desc, tx, y + (stack ? 44 : 35), fitTextStyle(ctx, a.desc, descWidth, {
      size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade,
    }, 10.5));
  }
}
