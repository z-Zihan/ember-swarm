import { fieldText } from './reviewCopy';
import { resultExit } from '../game/StateMachine';
import { clamp, easeOutCubic, formatTime } from '../game/math';
import { ACHIEVEMENT_BY_ID } from '../systems/Achievements';
import type { RunSubmitResult } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import type { Input } from '../systems/Input';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import { type MutationId, mutationDefOf } from '../systems/Mutations';
import { CHARACTER_BY_ID } from '../systems/Characters';
import { baseGoalStatus, baseNodePrice } from '../systems/BaseTree';
import { weaponDefOf } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';
import { drawCreditIcon } from './icons';
import { loadImage } from '../render/assets';
import {
  contains, dimScreen, drawActionButton, drawPanel, drawRule, drawText,
  ellipsize, fitTextStyle, isPressed, measureText, MIN_TOUCH, roundPath, type Rect, type TextStyle,
} from './widgets';

export type GameOverAction = 'retry' | 'menu' | 'base' | 'save';

/** 一局的结算数据 */
export interface RunSummary {
  time: number;
  kills: number;
  level: number;
  submit: RunSubmitResult;
  // v1.8.0：提交报告至少写成一份，但仓库未能读回这一局。
  unconfirmed?: boolean;
  /** 本局启用的异变 */
  mutations: readonly MutationId[];
  /** 本局结算信用点倍率 = 难度档 × 异变（Phase G 信用点系统读取；v1.3 起界面改用下面两项分开显示） */
  creditMul: number;
  /** 难度档的信用点倍率（结算页显示「难度 ×数值」） */
  difficultyMul?: number;
  /** 异变的信用点倍率（结算页显示「异变 ×数值」） */
  mutationMul?: number;
  // v1.8.0：阵亡、撤离和清关是三条独立记录，武器只带走结算时的名字索引和等级。
  dead?: boolean;
  weapons?: readonly { id: WeaponId; level: number; trial: boolean }[];
  evacuated?: boolean;
  /** 打掉本关全部关主即解锁 */
  levelCleared?: boolean;
  /** v1.7.12：本局是否首次通关这一关 */
  firstClear?: boolean;
  levelName?: string;
  /** v1.3：这一关「通了什么」（story.clearLine），通关时写在简报里 */
  clearLine?: string;
  /** 撤离信用点倍率（撤离成功为 2，否则 1） */
  evacMul?: number;
  /** 本局合约与达成状态（bonus 为已计入信用点的奖励） */
  contract?: { id: ContractId; done: boolean; bonus: number };
  /** 本局主角 */
  characterId?: string;
  /** S8 临终礼炮清除的敌人数（每只 +4 信用点已计入本局） */
  lastStandKills?: number;
  /** 本局难度档（0 普通 / 1 困难 / 2 噩梦） */
  difficultyTier?: number;
  /** 本局累计受到的伤害（无伤判定用） */
  damageTaken?: number;
  /** 本关关主总数（结算页写「关主 1/3」） */
  bossesTotal?: number;
  /** 本关是否是最后一关（通关时不写「下一关已解锁」） */
  lastLevel?: boolean;
  /** 最后一次有效受伤的来源（死亡时写死因） */
  lastHurt?: { kind: string; by: string } | null;
}

/** 结算评级（适配 3 分钟关卡：结合通关 / 难度 / 无伤 / 存活时长） */
function ratingOf(s: RunSummary): { name: string; sub: string } {
  // v1.8.0：只有撤离才交班，守圈时倒下也保留清关功劳。
  if (s.levelCleared && !s.evacuated) return { name: '坚守者', sub: '路给下一班打通了' };
  const tier = s.difficultyTier ?? 0;
  const noHit = s.damageTaken !== undefined && s.damageTaken === 0;
  if (s.evacuated && !s.dead) {
    if (tier >= 2 || noHit) return { name: '守夜班', sub: noHit ? '没挨一下就交了班' : '灯芯烧满才交班' };
    if (tier === 1) return { name: '老兵', sub: '虫群记住了你' };
    return { name: '坚守者', sub: '信号接通了' };
  }
  if (s.time >= 150) return { name: '坚守者', sub: '差一点就换班' };
  if (s.time >= 90) return { name: '初燃', sub: '火种未灭' };
  return { name: '余烬', sub: '下一班再回来' };
}

// v1.8.0：提交失败和回读不符都要提示，解锁文案、去向和首通入口一同收起。
function saveWarning(s: RunSummary): string {
  if (!s.submit.saved) return '未保存 · 勿清除数据';
  return s.unconfirmed ? '存档未确认，勿清除数据' : '';
}

// v1.8.0：解锁看清关，撤离加成看撤离。上次受伤可能已经过去很久，只有未撤离且阵亡才是死因。
function outcome(s: RunSummary) {
  const dead = s.dead ?? !s.evacuated;
  const title = !s.levelCleared ? '关主未清' : saveWarning(s) ? '关主已清'
    : s.lastLevel ? '关主已清 · 已是最后一关' : '关主已清 · 下一关已解锁';
  const subtitle = s.evacuated ? '撤离成功' : !dead ? '未撤离 · 未获撤离加成'
    : s.levelCleared ? '撤离途中倒下 · 未获撤离加成' : '中途倒下 · 未能撤离';
  const fatal = dead && !s.evacuated ? s.lastHurt : null;
  const by = fatal?.by.trim();
  let cause = '', advice = '';
  if (fatal) {
    switch (fatal.kind) {
      case 'storm': cause = by || '烬环外灼烧'; advice = '看到警报就往安全区里走'; break;
      case 'zone': cause = by || '地面灼伤'; advice = '离开伤你的地面，绕到空地上再打'; break;
      case 'blast': cause = by || '爆炸波及'; advice = '看到地上的红圈，先走出去'; break;
      case 'bullet': cause = by || '被虫群的弹丸击中'; advice = '迎面有弹丸，往两边躲'; break;
      // v1.8.0：招式也可能走接触入口，不能给所有招式都加上「咬伤」。
      case 'contact': cause = by === '余烬虫' ? '余烬虫贴身咬伤' : by || '近身受伤'; advice = '拖着走，别让虫贴上来'; break;
      default: cause = by || '受伤倒下';
    }
  }
  return { title, subtitle, cause, advice, accent: s.levelCleared ? TOKENS.signal : TOKENS.alarm,
    status: s.evacuated ? PALETTE.xp : dead ? TOKENS.alarm : TOKENS.boneDim };
}

function creditSources(sub: RunSubmitResult): string[] {
  const parts: string[] = [];
  const add = (name: string, amount: number): void => {
    if (amount > 0) parts.push(`${name} ${amount.toLocaleString('en-US')}`);
  };
  add('对局', sub.credits);
  add('关主奖励', sub.bossBonus);
  add('每日', sub.daily);
  add('保底', sub.guarantee);
  add('成就', sub.achievementCredits);
  return parts.length ? parts : ['本局无入账'];
}

// v1.8.0：每列按实际可用宽度排字，长账目分行，不做整卡缩放。
function line(ctx: CanvasRenderingContext2D, r: Rect, y: number, text: string, size: number,
  color: string, alpha: number, weight = 600, align: CanvasTextAlign = 'left'): void {
  const style: TextStyle = fitTextStyle(ctx, text, r.w, { size, weight, color, align, alpha }, 11);
  const x = align === 'right' ? r.x + r.w : align === 'center' ? r.x + r.w / 2 : r.x;
  drawText(ctx, ellipsize(ctx, text, r.w, style), x, r.y + y, style);
}

export class GameOverScreen {
  private summary: RunSummary | null = null;
  private time = 0;
  private selected = 0;
  private showHints = false;
  private showBackupNote = false;
  private openFailed = false;
  private keepCardHeight = false;
  private sources: string[] = [];
  private creditProgress = { full: '', parts: [] as string[] };
  private accountLines?: { width: number; sources: string[]; progress: string[] };
  private mutationLine = '';
  private badges: RunSubmitResult['newAchievements'] = [];
  private badgeNames = '';
  private weapons: string[] = [];

  open(summary: RunSummary): void {
    this.summary = summary;
    this.selected = this.time = 0;
    this.sources = creditSources(summary.submit);
    // v1.8.0：一局的名称只在打开时拼好，账目行只在可用宽度改变时重排。
    this.creditProgress = this.creditProgressLine(summary.submit);
    this.accountLines = undefined;
    this.mutationLine = '异变 · ' + (summary.mutations.map(id => fieldText(mutationDefOf(id).name)).join(' · ') || '无');
    this.badges = summary.submit.newAchievements.slice(0, 3);
    this.badgeNames = this.badges.map(id => ACHIEVEMENT_BY_ID.get(id)?.name ?? id).join(' · ');
    this.weapons = (summary.weapons ?? []).map(w =>
      `${weaponDefOf(w.id).name} ${w.level} 级${w.trial ? ' 试用' : ''}`);
    this.showBackupNote = false;
    this.openFailed = false;
    this.keepCardHeight = false;
    // v1.8.0：仓库导出的是已保存的数据。提交失败时不引导玩家去备份旧进度。
    if (summary.levelCleared && summary.firstClear && !saveWarning(summary)) {
      try {
        this.showBackupNote = localStorage.getItem('ember-swarm.backup.exported') !== '1';
      } catch {
        this.showBackupNote = true;
      }
    }
  }

  // v1.8.0：读回不符就收起入口，初始化失败则保留原触区供重试。两条路径都不重新提交。
  saveChanged(): void {
    if (this.summary) this.summary.unconfirmed = true;
    // 跨页变化可能发生在按下与松手之间，不能把重开按钮移到原备份入口下面。
    if (this.showBackupNote) this.keepCardHeight = true;
    this.showBackupNote = false;
    if (this.selected === 2) this.selected = -1;
  }

  warehouseFailed(): void {
    this.openFailed = true;
  }

  // v1.8.0：余额只在两笔之间断行，改装目标按名字与状态断行，绝不省略数字或目标名。
  private creditProgressLine(sub: RunSubmitResult) {
    const pair = (first: string, second: string, join = ' ') => ({ full: first + join + second, parts: [first, second] });
    const rec = sub.records;
    const g = baseGoalStatus(rec);
    if (g) {
      const price = baseNodePrice(g.id, rec.base[g.id] ?? 0);
      if (price !== null) {
        const diff = price - rec.credits;
        if (diff > 0) return pair(`距离 ${g.name}`, `还差 ${diff.toLocaleString('en-US')}`);
        return g.ready ? pair('信用点已够', `回基地升级 ${g.name}`, '，') : pair(g.name, '还需先满足前置');
      }
    }
    return pair(`入场 ${sub.balanceBefore.toLocaleString('en-US')}`, `可用 ${rec.credits.toLocaleString('en-US')}`, '  →  ');
  }

  private accountText(ctx: CanvasRenderingContext2D, width: number) {
    if (this.accountLines?.width === width) return this.accountLines;
    const fits = (text: string, size: number) => measureText(ctx, text, { size, weight: 600 }) <= width;
    const { full, parts } = this.creditProgress;
    const progress = fits(full, 12) ? [full] : parts;
    const sources: string[] = [];
    // 先缩掉分隔留白，再按完整项目折行。
    let group: string[] = [];
    const compact = (items: string[]) => items.join('+').replace('关主奖励', '关主');
    const flush = () => {
      const spaced = group.join(' + ');
      sources.push(fits(spaced, 12) ? spaced : compact(group));
    };
    for (const part of this.sources) {
      if (group.length && (group.length === 3 || !fits(compact([...group, part]), 11))) {
        flush();
        group = [];
      }
      group.push(part);
    }
    flush();
    this.accountLines = { width, sources, progress };
    return this.accountLines;
  }

  // v1.8.0：必须项先分区。底部操作、首通入口、结果和死因、本局战绩、武器与入账不互借空间。
  // 评级、故事、历史及成就详情只用余量。极窄时标题跨栏，左列战绩与武器，右列入账与备份。
  private layout(w: number, h: number) {
    const split = w > h || h < 600 || w <= 340;
    const slim = split && w < 600;
    const tight = Math.min(w,h) <= 360;
    const margin = tight ? 6 : 12;
    const pad = tight ? 8 : 15;
    const gap = tight ? 6 : 10;
    const cw = Math.min(w - margin * 2, split ? 820 : 430);
    // v1.8.0：撤回备份入口后，单栏和分栏都保留原卡片高度，避免松手时误触底部按钮。
    const reserveBackup = this.showBackupNote || this.keepCardHeight;
    const shortReport = !reserveBackup && this.weapons.length <= 2;
    const maxH = split ? (slim ? 506 : shortReport ? 380 : 412) : reserveBackup ? 716 : shortReport ? 604 : 650;
    const ch = Math.min(h - margin * 2, maxH);
    const card = { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
    const x = card.x + pad, y = card.y + pad, iw = cw - pad * 2;
    const bottom = card.y + ch - pad;
    const stacked = !split && h >= 660;
    const bh = h < 400 ? MIN_TOUCH : 48;
    const bw = stacked ? iw : (iw - gap) / 2;
    const retry = { x, y: bottom - (stacked ? bh * 2 + gap : bh), w: bw, h: bh };
    const exit = { x: x + iw - bw, y: bottom - bh, w: bw, h: bh };
    const col = split ? (iw - gap * 2) / 2 : iw;
    const end = retry.y - gap;
    const backup = this.showBackupNote ? { x: x + iw - col, y: end - MIN_TOUCH, w: col, h: MIN_TOUCH } : null;
    const accountEnd = backup ? backup.y - gap : end;
    const available = (split ? end : accountEnd) - y;
    const rows = Math.ceil(this.weapons.length / (slim ? 1 : 2));
    const weaponH = (rows + 1) * (available < 280 ? 17 : available < 450 ? 20 : 23) + 4;
    const statH = slim ? Math.min(93, Math.floor(available * 0.24)) : available < 280 ? 48 : 64;
    const headMax = this.summary?.evacuated ? 142 : this.summary?.levelCleared ? 176 : 152;
    const headH = slim ? Math.min(headMax, Math.floor(available * 0.31))
      : Math.min(headMax, available - statH - weaponH - gap - (split ? 0 : 156));
    const head = { x, y, w: slim ? iw : col, h: headH };
    const stats = { x, y: y + headH, w: col, h: statH };
    const weapons = { x, y: stats.y + statH, w: col, h: weaponH };
    const accountY = split ? (slim ? stats.y : y) : weapons.y + weaponH + gap;
    const account = { x: x + iw - col, y: accountY, w: col, h: accountEnd - accountY };
    return { card, head, stats, weapons, account, backup, retry, exit, slim };
  }

  update(dt: number, input: Input, w: number, h: number): GameOverAction | null {
    this.time += dt;
    this.showHints = input.showKeyHints;
    if (this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    // v1.8.0：旋转后按新触区判定，键盘和点击走相同的出口。默认回车仍重试。
    const { retry, exit, backup } = this.layout(w,h);
    const buttons = backup ? [retry, exit, backup] : [retry, exit];
    if (input.mouseMoved) {
      const i = buttons.findIndex(r => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    const n = buttons.length;
    if (input.pressedAny('ArrowUp', 'KeyW', 'ArrowLeft', 'KeyA')) this.selected = (this.selected + n - 1) % n;
    if (input.pressedAny('ArrowDown', 'KeyS', 'ArrowRight', 'KeyD')) this.selected = (this.selected + 1) % n;
    const click = input.consumeClick();
    const i = click ? buttons.findIndex(r => contains(r, click)) : input.pressedAny('Enter','Space','NumpadEnter') ? this.selected : -1;
    if (i === 0) return 'retry';
    if (i === 1) return resultExit(this.summary?.levelCleared).action;
    return i === 2 && backup ? 'save' : null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.35, 0, 1);
    dimScreen(ctx, w, h, 0.72 * fade);
    const { card, head, stats, weapons, account, backup, retry, exit, slim } = this.layout(w,h);
    const result = outcome(s);
    drawPanel(ctx, card, null, fade, 0.98);
    drawRule(ctx, head.x, card.y + 3, card.w - 2 * (head.x - card.x), result.accent, fade);
    this.drawResult(ctx, s, head, result, fade);
    this.drawStats(ctx, s, stats, slim, fade);
    this.drawWeapons(ctx, weapons, slim, fade);
    this.drawAccount(ctx, s, account, fade);
    if (backup) this.drawBackup(ctx, backup, fade);
    const hints = this.showHints;
    drawActionButton(ctx, retry, retry.w < 170 ? '再来 · 重抽合约' : '再来一局 · 重抽合约', 'primary', fade, {
      hovered: hints && this.selected === 0, arrow: retry.w > 220, spacing: 0.04,
      hint: 'Enter', showHint: hints && this.selected === 0 && retry.w > 265,
    });
    drawActionButton(ctx, exit, resultExit(s.levelCleared).label, 'secondary', fade, {
      hovered: hints && this.selected === 1, arrow: hints && this.selected === 1,
    });
  }

  private drawResult(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, result: ReturnType<typeof outcome>, a: number): void {
    const { title, subtitle, cause, advice, accent, status } = result;
    const rating = ratingOf(s);
    const ch = CHARACTER_BY_ID.get(s.characterId ?? 'survivor');
    const compact = r.h < 120;
    const big = r.h >= 148;
    const band = compact ? 17 : 23;
    const dual = s.bossesTotal === 2;
    const level = s.levelName ?? '本关';
    const heading = dual && r.w < 310 ? level : `避难所简报 · ${level}`;
    line(ctx, { ...r, w: r.w - (dual ? 128 : 82) }, band / 2, heading, compact ? 12 : 13, TOKENS.boneDim, a);
    line(ctx, r, band / 2, `关主 ${s.submit.bossesKilled}/${s.bossesTotal ?? s.submit.bossesKilled}${dual ? '（含副将）' : ''}`, 13, accent, a, 700, 'right');
    const titleH = compact ? 22 : 34;
    line(ctx, r, band + titleH / 2, title, compact ? 18 : 26, accent, a, 900);
    let y = band + titleH + (compact ? 9 : 13);
    line(ctx, r, y, subtitle, compact ? 14 : 17, status, a, 800);
    y += compact ? 17 : 23;
    if (cause) {
      line(ctx, r, y, '死因 · ' + cause, compact ? 13 : 15, TOKENS.bone, a, 700);
      y += compact ? 17 : 20;
      if (advice && y + 10 < r.h) {
        line(ctx, r, y, '下一局 · ' + advice, 13, TOKENS.boneDim, a);
        y += 20;
      }
    }
    if (s.levelCleared && s.clearLine && y + 10 < r.h) {
      line(ctx, r, y, s.clearLine, 13, TOKENS.bone, a);
      y += 21;
    }
    if (ch && y + 13 < r.h) {
      const sprite = heroSpriteReady(ch.id);
      if (sprite) drawHeroSprite(ctx, ch.id, r.x + 10, r.y + y, 22, HERO_PORTRAIT_FRAME, 0);
      const offset = sprite ? 24 : 0;
      line(ctx, { ...r, x: r.x + offset, w: r.w - offset }, y,
        `${ch.name} · ${rating.name}　${rating.sub}`, big ? 13 : 12, TOKENS.signalHot, a);
    }
  }

  private drawStats(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, slim: boolean, a: number): void {
    const stats = [
      { name: '存活时间', value: formatTime(s.time), best: s.submit.newBestTime },
      { name: '击杀', value: s.kills.toLocaleString('en-US'), best: s.submit.newBestKills },
      { name: '等级', value: String(s.level), best: false },
    ];
    stats.forEach(({name,value,best},i) => {
      if (slim) {
        const y = (i + 0.5) * r.h / 3;
        line(ctx, r, y, name, 12, TOKENS.boneDim, a);
        line(ctx, r, y, value, 14, best ? TOKENS.signal : TOKENS.bone, a, 800, 'right');
        return;
      }
      const width = (r.w - 12) / 3;
      const cell = { x: r.x + i * (width + 6), y: r.y, w: width, h: r.h - 6 };
      drawPanel(ctx, cell, null, a, 0.9);
      line(ctx, cell, cell.h * 0.28, name + (best && width > 92 ? ' · 新纪录' : ''), 12, best ? TOKENS.signal : TOKENS.boneDim, a, 600, 'center');
      line(ctx, cell, cell.h * 0.71, value, r.h < 55 ? 17 : 21, TOKENS.bone, a, 800, 'center');
    });
  }

  private drawWeapons(ctx: CanvasRenderingContext2D, r: Rect, slim: boolean, a: number): void {
    const cols = slim ? 1 : 2;
    const step = (r.h - 4) / (1 + Math.ceil(this.weapons.length / cols));
    line(ctx, r, step / 2, '本局武器', 12, TOKENS.signal, a, 700);
    this.weapons.forEach((name, i) => {
      const width = r.w / cols;
      const cell = { ...r, x: r.x + i % cols * width, w: width - 3 };
      line(ctx, cell, step * (1.5 + Math.floor(i / cols)), name, 14, TOKENS.bone, a);
    });
  }

  // v1.8.0：备份入口独立占位，与仓库的存档页签同名，提醒本身也可点。
  private drawBackup(ctx: CanvasRenderingContext2D, r: Rect, a: number): void {
    const active = isPressed(r) || (this.showHints && this.selected === 2);
    ctx.save();
    ctx.globalAlpha = a;
    roundPath(ctx,r.x,r.y,r.w,r.h,9,0.5);
    ctx.strokeStyle = rgba(TOKENS.signal, active ? 1 : 0.6);
    ctx.fillStyle = rgba(TOKENS.signal, active ? 0.18 : 0.05);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    const small = r.w < 280;
    const inner = { ...r, x: r.x + 10, w: r.w - 20 };
    const note = this.openFailed ? '仓库未打开，点此重试' : small ? '首通 · 建议导出备份' : '第一次通关 · 建议导出备份';
    line(ctx, inner, small ? 12 : 22, note, 13, this.openFailed ? TOKENS.alarm : TOKENS.bone, a, 500, small ? 'center' : 'left');
    line(ctx, inner, small ? 30 : 22, '仓库 → 存档', 14, TOKENS.signal, a, 800, small ? 'center' : 'right');
  }

  // v1.8.0：先排实付分项、余额与保存警告，再按剩余高度放合约、去向与可折叠的详情。
  private drawAccount(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, a: number): void {
    const sub = s.submit;
    const warning = saveWarning(s);
    const narrow = r.w < 260;
    const inset = narrow ? 4 : 12;
    const row = { ...r, x: r.x + inset, w: r.w - 2 * inset };
    const { sources, progress } = this.accountText(ctx, row.w);
    const short = r.h < 155;
    const count = sources.length + progress.length + (warning ? 1 : 0);
    const top = short ? 22 : narrow ? 26 : 37;
    const step = Math.min(short ? 14 : narrow ? 16 : 19, Math.floor((r.h - top - (warning ? 5 : 22)) / count));
    const creditH = top + count * step + 5;
    ctx.save();
    ctx.globalAlpha = a;
    roundPath(ctx, r.x, r.y, r.w, creditH, 10);
    ctx.fillStyle = rgba(TOKENS.signal, 0.08);
    ctx.fill();
    ctx.strokeStyle = rgba(TOKENS.signal, 0.36);
    ctx.stroke();
    ctx.restore();
    const total = sub.creditsGained + sub.achievementCredits;
    const amount = Math.round(total * easeOutCubic(clamp(this.time / 0.9,0,1)));
    if (!narrow) drawCreditIcon(ctx, row.x + 10, row.y + top / 2, 10, TOKENS.signal, a);
    const offset = narrow ? 0 : 28;
    line(ctx, { ...row, x: row.x + offset }, top / 2, '本局信用点', narrow ? 12 : 15, TOKENS.bone, a);
    const numberW = row.w - (narrow ? 63 : 112);
    line(ctx, { ...row, x: row.x + row.w - numberW, w: numberW }, top / 2, amount.toLocaleString('en-US'), narrow || short ? 16 : 25, TOKENS.signal, a, 900, 'right');
    let y = top + step / 2;
    for (const source of sources) {
      line(ctx, row, y, source, narrow ? 12 : 13, TOKENS.signalHot, a);
      y += step;
    }
    for (const part of progress) {
      const style = fitTextStyle(ctx, part, row.w, { size: 13, weight: 600, color: TOKENS.bone, alpha: a, align: 'left' }, 11);
      drawText(ctx, part, row.x, row.y + y, style);
      y += step;
    }
    if (warning) line(ctx, row, y, warning, 13, TOKENS.alarm, a, 800);

    const c = s.contract;
    const name = c ? CONTRACT_DEFS[c.id].name : '无';
    const note = c?.done ? `已计入对局 · 基础 +${c.bonus}` : '未达成';
    const route = !s.levelCleared ? '标题 → 关卡 → 改装基地'
      : s.lastLevel ? '标题 → 关卡 → 换个难度' : '标题 → 关卡 → 选下一关';
    const room = r.h - creditH;
    const lh = Math.min(25, Math.max(15, Math.floor((room - 6) / 4)));
    const next = (text: string, color: string): boolean => {
      if (y + lh > r.h) return false;
      line(ctx, r, y + lh / 2, text, 13, color, a);
      y += lh;
      return true;
    };
    y = creditH + (room >= 95 ? 6 : 2);
    if (narrow) {
      if (!warning) next(route,TOKENS.bone);
      if (y + 2 * lh <= r.h) {
        next(`本局合约 · ${name}`,TOKENS.boneDim);
        next(note,c?.done ? TOKENS.signal : TOKENS.boneDim);
      } else next(`合约 · ${name} ${c?.done ? '达成' : '未达成'}`, TOKENS.boneDim);
    } else {
      next(`本局合约 · ${name}　${note}`,c?.done ? TOKENS.signal : TOKENS.bone);
      if (!warning) next(route,TOKENS.bone);
    }
    next(this.mutationLine,TOKENS.boneDim);
    const ids = sub.newAchievements;
    if (ids.length && y + lh <= r.h) {
      if (narrow || lh < 21 || (!s.evacuated && ids.includes('firstEvac'))) next(`新成就 · ${ids.length} 项`, TOKENS.signal);
      else {
        const badges = this.badges;
        let left = 0;
        for (const id of badges) {
          const image = loadImage(`ach/${id}.webp`);
          if (!image) break;
          ctx.save();
          ctx.globalAlpha = a;
          ctx.drawImage(image,r.x + left,r.y + y + lh / 2 - 10,20,20);
          ctx.restore();
          left += 23;
        }
        const more = ids.length > badges.length ? ` 等 ${ids.length} 项` : '';
        line(ctx, { ...r, x: r.x + left, w: r.w - left }, y + lh / 2, (left ? '' : '成就 · ') + this.badgeNames + more, 12, TOKENS.signal, a);
        y += lh;
      }
    }
    const rec = sub.records;
    if (!narrow) next(`历史最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`, TOKENS.steel);
  }
}
