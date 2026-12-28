/**
 * 仓库屏（v1.0.8）：两个标签页 —— 「存档」导出/导入；「成就」26 个成就的解锁进度。
 * 成就列表可滚动（手机竖屏一屏放不下 26 条），触屏拖动 / 鼠标滚轮。
 */
import { clamp, easeOutCubic } from '../game/math';
import {
  applyImport, ARCHIVE_ONLY, downloadText, exportSave, prepareBackup, prepareRecovery, resolveDamage,
  BACKUP_ERRORS, confirmBackupFound, downloadReceipt, type DownloadReceipt,
  sameRecord, readWarehouse, pickAndImportSave, type ImportResult, type Records,
} from '../game/save';
import { BASE_NODE_DEFS, BASE_NODE_IDS } from '../systems/BaseTree';
import { CHARACTER_BY_ID } from '../systems/Characters';
import { DIFFICULTIES, LEVELS } from '../systems/Levels';
import { weaponDefOf } from '../weapons/registry';
import { ACHIEVEMENT_BY_ID, ACHIEVEMENTS, ACHIEVEMENT_GROUP_NAMES, achievementProgressOf, type AchievementDef } from '../systems/Achievements';
import type { Input } from '../systems/Input';
import {
  MIN_TOUCH,
  PAGE_SIDE,
  TYPE,
  backRectFor,
  contains,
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
type Ordinary = Extract<Warehouse, { kind: 'ordinary' }>;
type Verified = Exclude<Warehouse, { kind: 'unavailable' }>;
const RESELECT = '本机进度有变化，请重新选择文件';
const UNAVAILABLE = '读不到存档，请重新打开仓库';

// v1.8.0：以将放弃的副本为起点，逐项对照两种选择的落盘结果。局数和余额不能用来排序。
function choiceChanges(from: Records, to: Records): string[] {
  const rows: string[] = [];
  const change = (name: string, a: string | number, b: string | number) => {
    if (a === b) return;
    // 旧档可能保留很长的小数，不能把两个显示相同的舍入值当成差额。
    if (typeof a === 'number' && typeof b === 'number' && String(a).length + String(b).length > 24) {
      rows.push(name + (a > b ? '将降低' : '将提高'));
    } else rows.push(`${name}  ${a} → ${b}`);
  };
  change('信用点', from.credits, to.credits);
  const tier = (n = 0) => DIFFICULTIES[n - 1]?.name ?? '未通关';
  for (const [i, level] of LEVELS.entries()) {
    change(`第 ${i + 1} 关`, tier(from.levelProgress[level.id]), tier(to.levelProgress[level.id]));
  }
  for (const id of BASE_NODE_IDS) {
    change('基地 · ' + BASE_NODE_DEFS[id].name, from.base[id] + ' 级', to.base[id] + ' 级');
  }
  change('局数', from.runs, to.runs);
  change('撤离次数', from.evacs, to.evacs);
  change('最长存活（秒）', from.bestTime, to.bestTime);
  change('最高击杀', from.bestKills, to.bestKills);
  change('累计击杀', from.totalKills, to.totalKills);
  change('累计击破关主', from.totalBosses, to.totalBosses);
  change('累计信用点', from.totalCredits, to.totalCredits);
  for (const id of new Set([...from.evolutions, ...to.evolutions])) {
    change('进化 · ' + weaponDefOf(id).name, from.evolutions.includes(id) ? '有' : '无', to.evolutions.includes(id) ? '有' : '无');
  }
  // 旧存档的陌生键也逐键比较，只合并显示变化数，避免把内部编号当角色或关卡名。
  for (const field of ['levelProgress', 'achievements', 'charRuns'] as const) {
    const a = from[field], b = to[field];
    let historical = 0;
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[id] === b[id]) continue;
      if (field === 'levelProgress') {
        if (!LEVELS.some(level => level.id === id)) historical++;
      } else if (field === 'achievements') {
        const name = ACHIEVEMENT_BY_ID.get(id)?.name;
        if (!name) historical++;
        else if (a[id] && b[id]) rows.push(`成就 · ${name} 的解锁时间不同`);
        else change('成就 · ' + name, a[id] ? '有' : '无', b[id] ? '有' : '无');
      } else {
        const name = CHARACTER_BY_ID.get(id)?.name;
        const award = /^tier_(.+)_([12])$/.exec(id);
        const index = award ? LEVELS.findIndex(level => level.id === award[1]) : -1;
        if (name) change(name + '出场', a[id] ?? 0, b[id] ?? 0);
        else if (award && index >= 0) {
          const state = (n?: number) => n === 2 ? '已领' : n === 1 ? '待领' : '无记录';
          change(`第 ${index + 1} 关${tier(Number(award[2]) + 1)}奖`, state(a[id]), state(b[id]));
        } else historical++;
      }
    }
    const label = field === 'levelProgress' ? '关卡' : field === 'achievements' ? '成就' : '角色';
    if (historical) rows.push(`旧${label}记录有 ${historical} 项不同`);
  }
  if (from.daily !== to.daily) rows.push('每日首场领奖日期不同');
  return rows.length ? rows : ['两种选择可保存的进度相同'];
}

export class SaveScreen {
  // v1.8.0：进入、退出或确认替换时让旧文件任务失效，档案内容另按完整记录核对。
  private transferId = 0;
  // v1.8.0：连续选档只接受最后一次选择，打开选择器不应取消正在准备的导出。
  private pickerId = 0;
  // v1.8.0：在仓库里保留下载说明，方便切出去找文件。换档、离开或重新下载时旧确认作废。
  private downloadId = 0;
  private receipt: (DownloadReceipt & { source: Ordinary }) | null = null;
  private foundRect: Rect | null = null;
  private cancelTransfers(): void {
    this.transferId++;
    this.downloadId++;
    this.receipt = null;
  }
  private time = 0;
  private tab: Tab = 'save';
  private backRect: Rect | null = null;
  private tabRects: Rect[] = [];
  private exportRect: Rect | null = null;
  private importRect: Rect | null = null;
  // v1.8.0：旧客户端只能导出本机新版存档原文。
  private futureLocal = false;
  private unavailable = true;
  // v1.8.0：四态不变。半损时比较两份进度，双损时只允许单独的恢复流程。
  private conflict: Ordinary | null = null;
  private choice: 'main' | 'bak' | null = null;
  private damaged: Ordinary['raw'] | null = null;
  private recoverRect: Rect | null = null;
  private lastWidth = 0;
  private lastHeight = 0;
  private previewId = 0;
  // v1.8.0：选择与确认共用位置。每次进入新一页都要求过保护期后重新按下。
  private confirmAfter = 0;
  private changes: string[] = [];
  private changePage = 0;
  private keyHints = false;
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
    this.conflict = state.kind === 'ordinary' && state.choice ? state : null;
    this.choice = null;
    this.changes = [];
    this.damaged = state.kind === 'unavailable' ? state.damaged : null;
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
    this.cancelTransfers();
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
    this.lastWidth = this.lastHeight = 0;
    this.pending = null;
    this.message = null;
    this.scroll = 0;
    this.cancelTransfers();
    try {
      const current = readWarehouse();
      this.refreshRecords(current);
      if (expected) {
        if (current.kind === 'unavailable') return 'unavailable';
        if (current.kind === 'future' || current.choice || !sameRecord(expected, current.records)) return 'changed';
      }
      return 'ready';
    } catch {
      return 'unavailable';
    }
  }

  // v1.8.0：主备任一份拒读就中止，不能用可读的另一份自证。下载落地后也要核对才写成功标记。
  private checkDownload(source: Verified, confirming = false): boolean {
    const current = readWarehouse();
    if (source.kind === 'ordinary' && current.kind === 'ordinary'
      && !current.choice && source.raw.main === current.raw.main && source.raw.bak === current.raw.bak
      && sameRecord(source.records, current.records) && sameRecord(source.exportRecords, current.exportRecords)) return true;
    if (source.kind === 'future' && current.kind === 'future'
      && JSON.stringify(source.raw) === JSON.stringify(current.raw)) return true;
    this.storageChanged(current);
    if (!this.message) this.say(confirming ? '存档已变，请重新导出' : '存档已变，未导出备份', PALETTE.hp);
    return false;
  }

  private async downloadBackup(id: number): Promise<void> {
    const current = readWarehouse();
    const expected = this.cachedRecords;
    if (current.kind === 'unavailable' || (current.kind === 'future') !== this.futureLocal
      || (current.kind === 'ordinary' && (!expected || current.choice))) {
      this.storageChanged(current);
      return;
    }
    // v1.8.0：原文从同一次读取直接下载。普通档在等待摘要前后都核对，兼容旧档导出时的规整。
    let text: string;
    let usable = false;
    if (current.kind === 'future') {
      text = JSON.stringify(current.raw, null, 2);
    } else {
      const file = await prepareBackup(current.exportRecords, current.raw);
      text = file.text;
      usable = file.usable;
      if (id !== this.downloadId) return;
      let matches = expected && sameRecord(expected, current.records);
      if (usable && expected && matches && !sameRecord({ ...expected, version: file.records.version }, file.records)) {
        matches = sameRecord(file.records, (await exportSave(expected)).records);
      }
      if (id !== this.downloadId || !this.checkDownload(current)) return;
      if (!matches) {
        this.storageChanged(current);
        if (!this.message) this.say('存档已变，未导出备份', PALETTE.hp);
        return;
      }
    }
    const filename = downloadText(text, usable);
    if (id !== this.downloadId || !this.checkDownload(current)) return;
    if (!usable || current.kind === 'future') {
      this.say(ARCHIVE_ONLY + '，请保留旧设备', PALETTE.hp);
      return;
    }
    this.receipt = { ...downloadReceipt(filename, current.exportRecords), source: current };
  }

  private say(text: string, color: string): void {
    this.message = { text, color, until: this.time + 4 };
  }

  // v1.8.0：选文件、收到预览和确认（含备份失败后的重试）都只能基于可核实的普通档。
  private importAllowed(preview?: Records): boolean {
    const current = readWarehouse();
    if (current.kind !== 'ordinary' || current.choice || this.futureLocal || this.unavailable) {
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
    this.cancelTransfers();
    const status = applyImport(pending);
    const current = readWarehouse();
    if (current.kind !== 'ordinary' || current.choice) {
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

  // v1.8.0：文件读取和摘要核验结束后才留存。取消、换页或第二次选择均不能沿用旧回调。
  private recoverFile(): void {
    const raw = this.damaged;
    if (!raw) return;
    const state = readWarehouse();
    if (state.kind !== 'unavailable' || state.damaged?.main !== raw.main || state.damaged.bak !== raw.bak) {
      this.storageChanged(state);
      return;
    }
    const picker = ++this.pickerId;
    const transfer = this.transferId;
    this.message = null;
    pickAndImportSave(result => {
      if (transfer !== this.transferId || picker !== this.pickerId) return;
      if (!result.ok || result.future) {
        this.storageChanged();
        this.say(result.ok ? '文件版本较新，请更新游戏' : '不能恢复，请另选一份好备份', PALETTE.hp);
        return;
      }
      if (!prepareRecovery(raw)) {
        this.storageChanged();
        this.say('未能核对或留存原文，已停止恢复', PALETTE.hp);
        return;
      }
      this.previewId++;
      this.pending = result;
    });
  }

  private confirmDamage(): void {
    const raw = this.conflict?.raw ?? this.damaged;
    const selected = this.choice ?? this.pending;
    if (!raw || !selected) return;
    const done = resolveDamage(raw, selected);
    this.pending = null;
    const current = this.storageChanged();
    if (done && current.kind === 'ordinary' && !current.choice) {
      this.say(`已恢复 · 可用 ${current.records.credits} 信用点`, TOKENS.signal);
    } else this.say('未能确认保存，请重新核对存档', PALETTE.hp);
  }

  private cancelPreview(): void {
    this.choice = null;
    this.pending = null;
    this.say('已取消', TOKENS.steel);
  }

  private get waitingForConfirmation(): boolean {
    return !!this.choice && this.time < this.confirmAfter;
  }

  private armConfirmation(): void {
    this.previewId++;
    this.confirmAfter = this.time + 0.28;
  }

  // v1.8.0：先留页签、两行覆盖后果和确认、取消键。变化太多就分页，逐页看完才能覆盖。
  private get pageSize(): number {
    return Math.max(1, Math.floor((this.panel.h - 148) / 18) - 1);
  }

  private moreChanges(): boolean {
    return (this.changePage + 1) * this.pageSize < this.changes.length;
  }

  // v1.8.0：输入队列在按下和消费点击时各取一次标识。即使金额和位置相同，换预览也要重新按。
  private readonly pressTarget = (point: { x: number; y: number }): string => {
    const confirming = this.tab === 'save' && (this.pending || this.choice);
    let button = '其他';
    if (confirming && this.confirmRect && contains(this.confirmRect, point)) {
      button = this.waitingForConfirmation ? '等待' : '确认';
    } else if (this.receipt && this.foundRect && contains(this.foundRect, point)) button = '已找到' + this.downloadId;
    return [this.transferId, this.previewId, this.tab, this.choice, button].join('/');
  };

  update(dt: number, input: Input, w: number, h: number): SaveAction | null {
    input.tapTarget = this.pressTarget;
    this.keyHints = input.showKeyHints;
    if (this.lastWidth && (this.lastWidth !== w || this.lastHeight !== h)) {
      input.cancelPendingTouch();
      // v1.8.0：转屏会改变一页能容纳的行数，重新展示首屏，不跳过任何变化。
      if (this.choice) { this.changePage = 0; this.armConfirmation(); }
    }
    this.lastWidth = w;
    this.lastHeight = h;
    // v1.8.0：帧间已松开的键仍会留到帧末。先看转屏处理后的确认状态，不能用本帧经过的时间放行早按的键。
    const keyboardReady = !this.waitingForConfirmation;
    this.time += dt;
    this.layout(w, h, this.cachedRecords);
    if (this.time < 0.2) {
      input.consumeClick();
      return null;
    }
    // v1.8.0：触屏和键盘离开都取消仍在准备的文件和回执。
    const back = () => { this.cancelTransfers(); return 'back' as const; };
    if (input.pressedAny('Escape', 'Backspace')) {
      if (this.tab !== 'save' || !this.choice) return back();
      input.consumeClick();
      this.cancelPreview();
      return null;
    }
    // 成就页滚动
    if (this.tab === 'achievements') {
      const maxScroll = Math.max(0, this.contentH - this.listH);
      if (input.wheelY !== 0) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
      if (input.dragDY !== 0) this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
      this.layout(w, h, this.cachedRecords);
    }
    const click = input.consumeClick();
    const hit = (r: Rect | null) => !!click && r !== null && contains(r, click);
    if (hit(this.backRect)) return back();
    if (hit(this.tabRects[0] ?? null)) { this.tab = 'save'; return null; }
    if (hit(this.tabRects[1] ?? null)) { this.tab = 'achievements'; this.scroll = 0; return null; }
    if (this.tab === 'achievements') return null;
    if (this.pending || this.choice) {
      const rect = this.confirmRect;
      const keyboard = this.choice && keyboardReady && !click && input.pressedAny('Enter','NumpadEnter','Space');
      const tapped = click && rect && hit(rect)
        && (!click.bounds || (contains(rect, click.bounds.min) && contains(rect, click.bounds.max)));
      if (hit(this.cancelRect)) this.cancelPreview();
      else if (keyboard || tapped) {
        if (this.waitingForConfirmation) return null;
        if (this.choice && this.moreChanges()) {
          this.changePage++;
          this.armConfirmation();
        } else if (this.choice || this.damaged) this.confirmDamage();
        else this.confirmImport();
      }
      return null;
    }
    if (this.conflict?.options) {
      const main = hit(this.exportRect) || (!click && input.pressedAny('Digit1','Numpad1','ArrowLeft'));
      const bak = hit(this.importRect) || (!click && input.pressedAny('Digit2','Numpad2','ArrowRight'));
      if (main || bak) {
        this.choice = main ? 'main' : 'bak';
        const options = this.conflict.options;
        this.changes = choiceChanges(options[main ? 'bak' : 'main'], options[this.choice]);
        this.changePage = 0;
        this.armConfirmation();
        this.message = null;
      }
      return null;
    }
    if (!click) return null;
    const transferId = this.transferId;
    // v1.8.0：上次读不到时，这一按只重新核对。恢复后按新显示的操作再点，不直接下载。
    if (this.unavailable) {
      if (hit(this.exportRect)) this.storageChanged();
      else if (hit(this.recoverRect)) this.recoverFile();
      return null;
    }
    // v1.8.0：玩家找文件期间可能在另一页换了档，确认前再核对两份原文。
    if (this.receipt && this.foundRect && hit(this.foundRect)) {
      if (click.bounds && (!contains(this.foundRect, click.bounds.min) || !contains(this.foundRect, click.bounds.max))) return null;
      if (!this.checkDownload(this.receipt.source, true)) return null;
      // v1.8.0：标记已写但未读到时，保留按钮并告知玩家可以再核实。
      const status = confirmBackupFound();
      if (status === 'confirmed') {
        this.receipt = null;
        this.say('已关闭首通备份提醒', TOKENS.signal);
      } else this.say(BACKUP_ERRORS[status], PALETTE.hp);
    } else if (hit(this.exportRect)) {
      const id = ++this.downloadId;
      this.receipt = null;
      this.message = null;
      this.downloadBackup(id).catch(() => {
        if (id === this.downloadId) this.say('导出失败', PALETTE.hp);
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
          this.previewId++;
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
    const deciding = !!this.conflict || (this.damaged && this.pending);
    // v1.8.0：页签、导出导入、文件名、缺关说明和可选确认优先。矮屏压缩余额，预览期间让出整个说明区。
    const receipt = this.tab === 'save' && this.receipt && !this.pending;
    const ph = deciding && this.tab === 'save' ? Math.min(room, 394)
      : this.tab === 'achievements' || this.pending ? room : receipt ? Math.min(room, 420) : Math.min(room, 158 + 50 + 16 + 76 + PAD);
    this.panel = { x: (w - pw) / 2, y: top, w: pw, h: ph };
    const p = this.panel;
    this.backRect = backRectFor(w);
    const bw = (pw - PAD * 2 - 12) / 2;
    // v1.8.0：先留页签、两份进度、覆盖后果和按钮。小屏只压行距，提示移到标题旁。
    const short = receipt && p.h < 392;
    const btnY = deciding ? p.y + p.h - 58 : p.y + (short ? 90 : 158);
    this.foundRect = receipt ? { x: p.x + PAD, y: p.y + p.h - (short ? 50 : 62), w: pw - PAD * 2, h: MIN_TOUCH } : null;
    this.recoverRect = this.damaged && !this.pending ? { x: p.x + PAD, y: p.y + 98, w: pw - PAD * 2, h: 48 } : null;
    this.exportRect = { x: p.x + PAD, y: btnY, w: bw, h: short ? MIN_TOUCH : 50 };
    this.importRect = { x: p.x + PAD + bw + 12, y: btnY, w: bw, h: short ? MIN_TOUCH : 50 };
    // v1.8.0：导入确认按钮排在差异行和说明之后，矮屏只排差异行。
    let confirmY = p.y + p.h - (h < 340 ? 54 : 66);
    this.noteShown = false;
    if (this.pending) {
      const noteTop = p.y + (h < 510 ? 68 : 136) + 56 + 72 + 14 + this.pending.gaps.length * 17;
      const noteH = 54;
      this.noteShown = noteTop + noteH + 10 <= p.y + p.h - 66;
      confirmY = Math.min(noteTop + (this.noteShown ? noteH + 10 : 8), confirmY);
    }
    if (deciding) confirmY = btnY;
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
        { label: '存档', sub: this.conflict ? '请选择存档' : this.damaged ? '存档损坏' : this.unavailable ? '暂时读不到存档' : '导出 / 导入', active: this.tab === 'save', accent: TOKENS.signal },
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
    const notice = this.unavailable && !this.damaged && active?.text !== RESELECT
      ? { text: UNAVAILABLE, color: PALETTE.hp, until: Infinity } : active;
    if (notice) {
      const a = Math.min(1, (notice.until - this.time) / 0.4);
      // v1.8.0：返回、页签和成就列表优先。下方没有空位时，提示在标题右侧折行。
      if (this.tab === 'achievements' || h < 510 || this.conflict || this.damaged || this.receipt) {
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

  // v1.8.0：两种选择分别说明会保留什么。双损坏时只显示已验证的来档，不把本机当成零进度。
  private drawDecision(ctx: CanvasRenderingContext2D, fade: number): void {
    const p = this.panel;
    const width = p.w - PAD * 2;
    const step = (p.h - 148) / 6;
    const line = (row: number, text: string, color: string = TOKENS.bone, size = 14) => {
      drawText(ctx, text, p.x + PAD, p.y + 74 + step * row, fitTextStyle(ctx, text, width,
        { size, weight: 600, align: 'left', color, alpha: fade }, 10));
    };
    const stats = (r: Records) => {
      const levels = Object.values(r.levelProgress).filter(n => n > 0).length;
      const full = `${r.runs} 局 · ${r.credits} 信用点 · 通过 ${levels} 关`;
      return measureText(ctx, full, { size: 10, weight: 600 }) <= width ? full
        : `${r.runs}局 ${r.credits}信用点 过${levels}关`;
    };
    const conflict = this.conflict;
    if (conflict?.choice) {
      if (!this.choice) {
        line(0, '主档有一部分读不出来，请选一份', TOKENS.alarm, 16);
        line(1.3, '受损的主档 · 能读出的进度', TOKENS.steel, 12);
        line(2.3, stats(conflict.choice));
        line(3.6, '正在使用的备份', TOKENS.steel, 12);
        line(4.6, stats(conflict.records));
        line(6, '选好前可以继续玩，进度不会保存', PALETTE.hp, 13);
      } else {
        const main = this.choice === 'main';
        const start = this.changePage * this.pageSize;
        const page = this.changes.slice(start, start + this.pageSize);
        const spacing = Math.min(32, (p.h - 148) / (page.length + 1)) / step;
        line(0, main ? '放弃备份 → 选用受损的主档' : '放弃主档 → 选用正在使用的备份', TOKENS.alarm, 16);
        line(spacing, main ? '覆盖两份存档，读不出的部分会清空' : '用备份覆盖两份存档，主档进度不再使用', PALETTE.hp, 13);
        page.forEach((text, i) => line((i + 2) * spacing, text));
      }
    } else if (this.pending) {
      line(0, '用这份备份恢复进度？', TOKENS.alarm, 16);
      if (this.pending.gaps.length) {
        line(1, stats(this.pending.records), TOKENS.signal);
        this.pending.gaps.forEach((text, i) => line(2 + i, text, TOKENS.alarm, 13));
      } else {
        line(1.5, '文件里的进度', TOKENS.steel, 12);
        line(2.5, stats(this.pending.records), TOKENS.signal);
      }
      line(4, '本机两份坏档的原文都已留存。');
      line(5.5, '确认后，文件会覆盖本机两份存档。', PALETTE.hp, 13);
    }
    if (this.choice || this.pending) {
      const next = this.choice && this.moreChanges();
      const label = next ? `下一页 ${this.changePage + 1}/${Math.ceil(this.changes.length / this.pageSize)}`
        : this.choice === 'main' ? '确认用主档' : this.choice === 'bak' ? '确认用备份' : '确认覆盖并恢复';
      const keys = this.choice && this.keyHints;
      const style = this.waitingForConfirmation ? 'disabled' : next ? 'primary' : 'danger';
      drawActionButton(ctx, this.confirmRect!, keys ? 'Enter ' + label : label, style, fade, { size: 14, spacing: 0 });
      drawActionButton(ctx, this.cancelRect!, keys ? 'Esc 取消' : '取消', 'secondary', fade, { size: 14, spacing: 0 });
    } else {
      drawActionButton(ctx, this.exportRect!, this.keyHints ? '1 选用主档' : '选用主档', 'secondary', fade, { size: 14, spacing: 0 });
      drawActionButton(ctx, this.importRect!, this.keyHints ? '2 选用备份' : '选用备份', 'secondary', fade, { size: 14, spacing: 0 });
    }
  }

  private drawSave(ctx: CanvasRenderingContext2D, rec: Records | null, fade: number): void {
    if (this.conflict || (this.damaged && this.pending)) return this.drawDecision(ctx, fade);
    const p = this.panel;
    const y = p.y + 76;
    // v1.8.0：横屏预览让出高度给差额和确认键。
    const compact = p.h < 392 && !!this.pending;
    if (this.recoverRect) {
      const text = '两份存档都损坏了' + (rec ? ` · 上次核对 ${rec.credits.toLocaleString('en-US')}` : '');
      drawText(ctx, text, p.x + PAD, y, fitTextStyle(ctx, text, p.w - PAD * 2,
        { size: 15, weight: 700, align: 'left', color: PALETTE.hp, alpha: fade }, 10));
      drawActionButton(ctx, this.recoverRect, '从文件恢复', 'primary', fade, { size: 15 });
    } else if (!rec) {
      this.drawUnknown(ctx, fade);
    } else if (this.foundRect && p.h < 392) {
      drawText(ctx, `${rec.credits.toLocaleString('en-US')} 信用点`, p.x + PAD, y, { size: 13, weight: 700, align: 'left', color: TOKENS.signal, alpha: fade });
    } else if (!compact) {
      const width = p.w - PAD * 2;
      // 锻造黑曜资源金库盒（包住余额与战绩，与下方导出/导入按钮形成清晰块级节奏）
      ctx.save();
      ctx.globalAlpha = fade;
      roundPath(ctx, p.x + PAD, y - 14, width, 64, 10);
      const vGrad = ctx.createLinearGradient(0, y - 14, 0, y + 50);
      vGrad.addColorStop(0, '#1e212e');
      vGrad.addColorStop(1, '#12141c');
      ctx.fillStyle = vGrad;
      ctx.fill();
      ctx.strokeStyle = rgba(TOKENS.signal, 0.28);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      drawText(ctx, '信用点', p.x + PAD + 10, y, { size: TYPE.note, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.steel, alpha: fade });
      // v1.8.0：局数放在标签行，钱包独占下一行。十二位余额带分隔符也要完整显示。
      const stats = `共 ${rec.runs} 局 · 撤离 ${rec.evacs} 次`;
      const balance = rec.credits.toLocaleString('en-US');
      drawText(ctx, stats, p.x + p.w - PAD - 10, y, fitTextStyle(ctx, stats, width - 64,
        { size: TYPE.note, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade }, 9.5));
      drawText(ctx, balance, p.x + PAD + 10, y + 31, fitTextStyle(ctx, balance, width - 20,
        { size: 30, weight: 900, mono: true, spacing: 0.02, align: 'left', color: TOKENS.signalHot, alpha: fade }, 20));
      drawRule(ctx, p.x + PAD, y + 58, width, rgba('#ffe2ba', 0.14), fade);
    }
    const er = this.exportRect;
    const ir = this.importRect;
    if (er && ir && !this.pending) {
      const exportLabel = this.unavailable ? '重新核对' : this.futureLocal ? '导出存档原文' : '导出备份';
      drawActionButton(ctx, er, exportLabel, this.damaged ? 'secondary' : 'primary', fade, { cut: 10, size: 14, spacing: 0.1 });
      // v1.8.0：普通档的按钮和迁移说明统一称作备份，新版只读时保留更新提示。
      const importLabel = this.unavailable ? '暂不可用' : this.futureLocal ? '请更新游戏' : '导入备份';
      drawActionButton(ctx, ir, importLabel, this.unavailable || this.futureLocal ? 'disabled' : 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
      if (this.receipt && this.foundRect) {
        const { lines, gaps, hint } = this.receipt;
        const top = er.y + er.h;
        const rows = [...lines, ...gaps];
        if (this.foundRect.y - top >= (rows.length + 1) * 16) rows.push(hint);
        const step = Math.min(24, (this.foundRect.y - top) / rows.length);
        const first = (this.foundRect.y + top - (rows.length - 1) * step) / 2;
        rows.forEach((text, i) => {
          drawText(ctx, text, p.x + p.w / 2, first + i * step, fitTextStyle(ctx, text, p.w - PAD * 2,
            { size: step < 17 ? 12 : 14, weight: 600, align: 'center', mono: i === 1,
              color: text === hint ? TOKENS.steel : i >= lines.length ? TOKENS.alarm : i === 1 ? TOKENS.signal : TOKENS.bone, alpha: fade }, 10));
        });
        drawActionButton(ctx, this.foundRect, '我已找到文件', 'secondary', fade, { size: 14 });
        return;
      }
      const note = this.damaged ? '本机进度无法核实，普通导入已停用。点「从文件恢复」，选一份完好的备份。' : this.unavailable ? '进度还没核实，暂时不能导出或导入备份。' : this.futureLocal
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
      // v1.8.0：先保证四项差额、同数量提示和缺关列表同时可见，再用余高排覆盖说明。
      const tight = compact && r.gaps.length > 0;
      const titleY = boxTop + (tight ? 14 : 28);
      drawText(ctx, '本机 → 备份', p.x + p.w - PAD, titleY, { size: 11, weight: 600, spacing: 0.08, align: 'right', color: TOKENS.steel, alpha: fade });
      drawText(ctx, r.future ? '新版存档，仅供预览' : '用文件替换本机存档？', p.x + PAD, titleY, { size: p.w < 330 ? 15 : TYPE.cardTitle, weight: 800, spacing: 0, align: 'left', color: TOKENS.bone, alpha: fade });
      // 差异表：本机 → 来档，四项分开写，让玩家知道恢复后会失去什么
      const rows: [string, number, number][] = [
        ['通关关卡', r.diff.levels[0], r.diff.levels[1]],
        ['成就', r.diff.achievements[0], r.diff.achievements[1]],
        ['信用点', r.diff.credits[0], r.diff.credits[1]],
        ['总局数', r.diff.runs[0], r.diff.runs[1]],
      ];
      let ry = boxTop + (tight ? 33 : compact ? 50 : 56);
      for (const [label, a, b] of rows) {
        const changed = a !== b;
        drawText(ctx, label, p.x + PAD, ry, { size: 12, align: 'left', color: TOKENS.steel, alpha: fade });
        // v1.8.0：导入双方的余额、局数都可能有十二位，差额也按剩余宽度排版。
        const offset = label.length * 12 + 10;
        const arrow = p.w < 330 ? '→' : '  →  ';
        const diff = `${a.toLocaleString('en-US')}${arrow}${b.toLocaleString('en-US')}`;
        drawText(ctx, diff, p.x + PAD + offset, ry, fitTextStyle(ctx, diff, p.w - PAD * 2 - offset,
          { size: 13, weight: 700, mono: true, align: 'left', color: changed ? (b < a ? PALETTE.hp : TOKENS.signal) : TOKENS.boneDim, alpha: fade }, 10.5));
        ry += tight ? 15 : 18;
      }
      const allEqual = rows.every(([, a, b]) => a === b);
      const sameNote = allEqual && !r.same ? '四项数量相同，但两份存档的内容并不完全一样。' : allEqual ? '四项数量都相同。' : '';
      if (sameNote) drawText(ctx, sameNote, p.x + PAD, ry + 2, fitTextStyle(ctx, sameNote, p.w - PAD * 2,
        { size: TYPE.note, mono: false, align: 'left', color: TOKENS.signal, alpha: fade }, 10));
      r.gaps.forEach((text, i) => {
        const offset = (sameNote ? 1 : 0) + i;
        drawText(ctx, text, p.x + PAD, ry + 2 + offset * (tight ? 15 : 17), fitTextStyle(ctx, text, p.w - PAD * 2,
          { size: tight ? 12 : 13, weight: 600, align: 'left', color: TOKENS.alarm, alpha: fade }, 10));
      });
      if (this.noteShown && !r.future) {
        const lines = wrapText(ctx, '文件里的进度会盖掉本机进度。想留住这一份，先取消，再导出备份。', p.w - PAD * 2, 12);
        lines.slice(0, 3).forEach((line, i) => drawText(ctx, line, p.x + PAD, boxTop + 56 + 72 + 18 + 14 + r.gaps.length * 17 + i * 18, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }));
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
    const badge = loadImage(`${import.meta.env.BASE_URL}ach/${a.id}${unlocked ? '' : '-off'}.webp`);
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
