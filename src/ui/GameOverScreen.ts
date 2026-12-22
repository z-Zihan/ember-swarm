import { resultExit } from '../game/StateMachine';
import { clamp, easeOutCubic, formatTime } from '../game/math';
import { ACHIEVEMENT_BY_ID } from '../systems/Achievements';
import { downloadSave, retrySave, type RunSubmitResult } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import type { Input } from '../systems/Input';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import { type MutationId, mutationDefOf } from '../systems/Mutations';
import { CHARACTER_BY_ID } from '../systems/Characters';
import { baseGoalStatus, baseNodePrice } from '../systems/BaseTree';
import { drawCreditIcon } from './icons';
import { loadImage } from '../render/assets';
import {
  dimScreen,
  drawRule,
  drawTag,
  drawText,
  ellipsize,
  fitTextStyle,
  measureText,
  MenuList,
  type MenuItem,
  shortScale,
  TAG_H,
  TYPE,
  type TextStyle,
  roundPath,
} from './widgets';

type RecoveryAction = 'save' | 'export' | 'leave';
export type GameOverAction = 'retry' | 'menu' | 'base';

/** 一局的结算数据 */
export interface RunSummary {
  time: number;
  kills: number;
  level: number;
  submit: RunSubmitResult;
  /** 本局启用的异变 */
  mutations: readonly MutationId[];
  /** 本局结算信用点倍率 = 难度档 × 异变（Phase G 信用点系统读取；v1.3 起界面改用下面两项分开显示） */
  creditMul: number;
  /** 难度档的信用点倍率（结算页显示「难度 ×数值」） */
  difficultyMul?: number;
  /** 异变的信用点倍率（结算页显示「异变 ×数值」） */
  mutationMul?: number;
  /** 本局是否撤离成功（胜利结算）；缺省视为死亡结算 */
  evacuated?: boolean;
  /** v1.1.0 通关：打掉本关 3 个 Boss（第 15 分钟的通关 Boss 倒地即通关） */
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

const PAD = 20;
const MENU_GAP = 10;
/** 竖屏卡片宽度上限 */
const CARD_W = 430;
/** v1.7.8：信用点卡固定三行，计高与绘制共用 */
const CREDIT_ROW_H = 80;
/** v1.7.12：首通备份提醒的行高，计高与绘制共用 */
const BACKUP_NOTE_H = 20;

/** 结算评级（适配 3 分钟关卡：结合通关 / 难度 / 无伤 / 存活时长） */
function ratingOf(s: RunSummary): { name: string; sub: string } {
  const won = Boolean(s.levelCleared || s.evacuated);
  const tier = s.difficultyTier ?? 0;
  const noHit = s.damageTaken !== undefined && s.damageTaken === 0;
  if (won) {
    if (tier >= 2 || noHit) return { name: '守夜班', sub: noHit ? '片尘未沾交了班' : '灯芯烧满才交班' };
    if (tier === 1) return { name: '老兵', sub: '虫群记住了你' };
    return { name: '坚守者', sub: '信号接通了' };
  }
  if (s.time >= 150) return { name: '坚守者', sub: '差一点就换班' };
  if (s.time >= 90) return { name: '初燃', sub: '火种未灭' };
  return { name: '余烬', sub: '下一班再回来' };
}

/** v1.7.8：直接列出结算时的实付金额；行宽由 drawCreditLine 适配，不合并来源。 */
function creditSources(sub: RunSubmitResult): string {
  const parts: string[] = [];
  const add = (name: string, amount: number): void => {
    if (amount > 0) parts.push(`${name} ${amount.toLocaleString('en-US')}`);
  };
  add('对局', sub.credits);
  add('关主奖励', sub.bossBonus);
  add('每日', sub.daily);
  add('保底', sub.guarantee);
  add('成就', sub.achievementCredits);
  return parts.join(' + ') || '本局无入账';
}

/** v1.7.8：账目保持单行；到最小字号仍放不下才横向压紧，不截掉金额 */
function drawCreditLine(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, style: TextStyle): void {
  if (width <= 0) return;
  const fitted = fitTextStyle(ctx, text, width, style, 10.5);
  const tw = measureText(ctx, text, fitted);
  ctx.save();
  ctx.translate(x, y);
  if (tw > width) ctx.scale(width / tw, 1);
  drawText(ctx, text, 0, 0, fitted);
  ctx.restore();
}

/** 结算界面（v0.9.3 重做）：评级为主视觉 + 三块数据卡 + 信用点入账 + 异变/合约标签 + 按钮 */
export class GameOverScreen {
  // v1.8.0：根据能否安全重试、是否已算出可导出的结果决定操作，触摸和键盘共用。
  private recovery = new MenuList<RecoveryAction>([]);
  private recoveryExtra = false;
  get records(): RunSubmitResult['records'] | undefined { return this.summary?.submit.records; }

  private busy = false;
  private notice = '';
  private discardUntil = 0;
  private readonly menu = new MenuList<GameOverAction>([
    { label: '再来一局 · 重抽合约', action: 'retry', hint: 'Enter', variant: 'primary' },
    { label: '返回标题', action: 'menu', variant: 'secondary' },
  ]);
  private summary: RunSummary | null = null;
  private time = 0;
  /** 卡片高度（按内容算，窄/宽不同） */
  private cardH = 600;
  private k = 1;
  private narrow = false;
  /** 信用点数字滚动到的当前值 */
  private creditsShown = 0;
  /** v1.7.8：打开结算页时取一次目标，滚数期间不逐帧读本机存储 */
  private creditProgress = '';
  /** v1.7.8：分项在打开结算页时排好，不随总额滚数重复格式化。 */
  private creditSourceLine = '';
  /** v1.7.12：打开结算页时确定是否显示备份提醒，不逐帧读取本机存储 */
  private showBackupNote = false;

  open(summary: RunSummary): void {
    this.summary = summary;
    this.notice = '';
    this.discardUntil = 0;
    this.menu.setLabel('menu', resultExit(summary.levelCleared).label);
    this.menu.selected = 0;
    this.time = 0;
    this.creditsShown = 0;
    this.refreshResult(summary.submit);
  }

  private refreshResult(sub: RunSubmitResult): void {
    const items: MenuItem<RecoveryAction>[] = [];
    if (sub.status !== 'uncertain') items.push({ label: '重试保存', action: 'save', variant: 'primary' });
    if (sub.status !== 'unreadable') items.push({ label: '导出本局', action: 'export', variant: items.length ? 'secondary' : 'primary' });
    items.push({ label: '放弃保存并返回标题', action: 'leave', variant: 'danger' });
    this.recovery = new MenuList(items);
    this.recoveryExtra = !sub.saved && items.length === 3;
    this.creditProgress = this.creditProgressLine(sub);
    this.creditSourceLine = sub.status === 'unreadable' ? '读不到存档，暂时无法结算' : creditSources(sub);
    this.showBackupNote = false;
    if (this.summary) this.summary.firstClear = sub.firstClear;
    if (sub.firstClear) {
      try {
        this.showBackupNote = localStorage.getItem('ember-swarm.backup.exported') !== '1';
      } catch {
        this.showBackupNote = true;
      }
    }
  }

  private get menuH(): number {
    return this.narrow ? 50 : 48;
  }

  update(dt: number, input: Input, w: number, h: number): GameOverAction | null {
    this.time += dt;
    this.recovery.showHints = this.menu.showHints = input.showKeyHints;
    const k = this.scaleFor(w, h);
    this.k = k;
    const { ix, iw, menuY } = this.layout(w / k, h / k);
    this.menu.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    // 淡入期间不响应，避免死亡瞬间的按键直接触发重开
    if (this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    const sub = this.summary?.submit;
    if (sub && !sub.saved) {
      this.recovery.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
      this.recovery.setLabel('leave', this.time < this.discardUntil ? '确认放弃本局进度' : '放弃保存并返回标题');
      if (this.busy) { input.consumeClick(); return null; }
      const choice = this.recovery.updateScaled(input, k);
      if (choice === 'leave') {
        if (this.time < this.discardUntil) return 'menu';
        this.discardUntil = this.time + 3;
      } else if (choice) {
        this.discardUntil = 0;
        this.notice = '';
        if (choice === 'save') {
          // v1.8.0：重算后余额、奖励来源、首通提醒和可用操作都可能改变。
          retrySave(sub);
          this.refreshResult(sub);
          if (sub.status === 'failed') this.notice = '仍未保存，请先导出本局';
        } else {
          this.busy = true;
          void downloadSave(sub.records).then(() => {
            this.notice = '已请求下载，请检查备份文件';
          }).catch(() => { this.notice = '导出失败，请重试'; }).finally(() => { this.busy = false; });
        }
      }
      return null;
    }
    const action = k === 1 ? this.menu.update(input) : this.menu.updateScaled(input, k);
    return action === 'menu' ? resultExit(this.summary?.levelCleared).action : action;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.5, 0, 1);
    dimScreen(ctx, w, h, 0.72 * fade);
    this.k = this.scaleFor(w, h);
    if (this.k < 1) {
      ctx.save();
      ctx.scale(this.k, this.k);
      this.drawCard(ctx, w / this.k, h / this.k, fade);
      ctx.restore();
      return;
    }
    this.drawCard(ctx, w, h, fade);
  }

  /** v1.7.8：用入账后的余额对照目标下一级价格；没有有效目标就保留余额对照 */
  private creditProgressLine(sub: RunSubmitResult): string {
    const rec = sub.records;
    // v1.8.0：读回未确认时，内存余额还不能在基地消费。
    if (sub.status === 'unreadable') return '本局统计已保留，请重试保存';
    if (!sub.saved) return `本局备份余额 ${rec.credits.toLocaleString('en-US')}`;
    const g = baseGoalStatus(rec);
    if (g) {
      const price = baseNodePrice(g.id, rec.base[g.id] ?? 0);
      if (price !== null) {
        const diff = price - rec.credits;
        if (diff > 0) return `距离 ${g.name} 还差 ${diff.toLocaleString('en-US')}`;
        return `信用点已够，回基地升级 ${g.name}${g.ready ? '' : '（需先满足前置）'}`;
      }
    }
    return `入场 ${sub.balanceBefore.toLocaleString('en-US')}  →  可用 ${rec.credits.toLocaleString('en-US')}`;
  }

  private scaleFor(w: number, h: number): number {
    const needed = this.computeCardH(w, h) + 24;
    if (w < 640) return Math.max(44 / 50, Math.min(1, h / needed));
    return shortScale(w, h, needed + 8);
  }

  /** 卡片高度：按布局分支与新解锁成就动态算（update / draw / shortScale 共用），彻底消除底部挤压 */
  private computeCardH(w: number, h: number): number {
    this.narrow = w < 640 || h < 520;
    const portrait = w < 640;
    const achH = (this.summary?.submit.newAchievements.length ?? 0) > 0 ? 26 : 0;
    // 竖屏：标题区 + 数据卡 + 信用点 + 新成就 + 合约/异变 + 注脚 + 按钮 2×50+10 + 边距
    const cause = this.summary && this.summary.lastHurt && !(this.summary.evacuated || this.summary.levelCleared) ? 44 : 0;
    const extra = (this.summary?.submit.tierBonus || this.summary?.submit.tierDeferred ? 20 : 0) + (this.summary?.submit.saved ? 0 : 20) + (this.recoveryExtra ? this.menuH + MENU_GAP : 0);
    const backupH = (this.showBackupNote ? BACKUP_NOTE_H : 0) + extra;
    if (portrait) return PAD + 130 + backupH + 24 + 88 + CREDIT_ROW_H + 14 + achH + 64 + 18 + cause + 14 + (50 * 2 + MENU_GAP) + PAD;
    // 横屏 / 桌面
    return PAD + 122 + backupH + 24 + 82 + CREDIT_ROW_H + 14 + achH + 54 + 18 + cause + 14 + (48 * 2 + MENU_GAP) + PAD;
  }

  private layout(w: number, h: number): { cx: number; cy: number; cw: number; ix: number; iw: number; menuY: number } {
    const cardH = this.computeCardH(w, h);
    this.cardH = cardH;
    const cw = Math.min(CARD_W, w - 28);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(12, (h - cardH) / 2));
    const mh = this.menuH;
    return { cx, cy, cw, ix: cx + PAD, iw: cw - PAD * 2, menuY: cy + cardH - PAD - (mh * 2 + MENU_GAP) - (this.recoveryExtra ? mh + MENU_GAP : 0) };
  }

  private drawCard(ctx: CanvasRenderingContext2D, w: number, h: number, fade: number): void {
    const s = this.summary;
    if (!s) return;
    const { cx, cy, cw, ix, iw, menuY } = this.layout(w, h);
    const won = s.evacuated === true || s.levelCleared === true;
    const portrait = w < 640;
    const accent = won ? TOKENS.signal : TOKENS.alarm;
    const t = this.time;
    const ch = CHARACTER_BY_ID.get(s.characterId ?? 'survivor');

    // ── 背景卡：0px 硬朗直角面板 + 顶 3px 强调条 ──
    ctx.save();
    ctx.globalAlpha = fade;
    roundPath(ctx, cx, cy, cw, this.cardH, 16);
    ctx.fillStyle = rgba(PALETTE.panel, 0.96);
    ctx.fill();
    const bar = ctx.createLinearGradient(cx, 0, cx + cw, 0);
    bar.addColorStop(0, accent);
    bar.addColorStop(0.65, rgba(accent, 0.65));
    bar.addColorStop(1, rgba(accent, 0.08));
    ctx.save();
    roundPath(ctx, cx, cy, cw, this.cardH, 16);
    ctx.clip();
    ctx.fillStyle = bar;
    ctx.fillRect(cx, cy, cw, 3);
    ctx.restore();
    roundPath(ctx, cx, cy, cw, this.cardH, 16, 0.5);
    ctx.strokeStyle = rgba('#ffffff', 0.1);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = rgba(accent, 0.08);
    for (const [ex, ey, er] of [[0.86, 0.12, 2.2], [0.92, 0.3, 1.4], [0.8, 0.22, 1.1], [0.9, 0.5, 1.6]] as const) {
      ctx.beginPath();
      ctx.arc(cx + cw * ex, cy + this.cardH * ey, er, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    let y = cy + PAD;

    // ── 标题区：小标签 + 大标题 ──
    drawText(ctx, s.levelCleared ? `避难所简报 · ${s.levelName ?? '本关'}已通关` : won ? '避难所简报 · 幸存者已撤离' : '避难所简报 · 幸存者信号丢失', ix, y + 4, {
      size: TYPE.note,
      weight: 600,
      spacing: 0.24,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade,
    });
    y += portrait ? 30 : 28;
    drawText(ctx, s.levelCleared ? '通关' : won ? '撤离成功' : '余烬熄灭', ix - 1, y, {
      size: TYPE.title,
      weight: 900,
      spacing: 0.08,
      align: 'left',
      color: accent,
      alpha: fade,
    });
    // 评级：大字，右侧，带副标题
    const rating = ratingOf(s);
    const ra = fade * clamp((t - 0.15) / 0.35, 0, 1);
    const pop = 1 + (1 - easeOutCubic(clamp((t - 0.15) / 0.4, 0, 1))) * 0.25;
    drawText(ctx, rating.name, ix + iw, y - 2, {
      size: Math.round((portrait ? 30 : 34) * pop),
      weight: 900,
      spacing: 0.1,
      align: 'right',
      color: TOKENS.signal,
      alpha: ra,
    });
    const ratingStyle: TextStyle = { size: TYPE.note, weight: 500, spacing: 0.16, align: 'right', color: TOKENS.steel, alpha: ra };
    drawText(ctx, rating.sub, ix + iw, y + 23, ratingStyle);
    // 主角：优先 3D 立绘小头像，未就绪时回退圆点
    if (ch) {
      const ay = y + 27;
      if (heroSpriteReady(ch.id)) {
        ctx.save();
        ctx.globalAlpha = fade * 0.95;
        ctx.fillStyle = rgba(ch.color, 0.18);
        ctx.beginPath();
        ctx.arc(ix + 10, ay - 2, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawHeroSprite(ctx, ch.id, ix + 10, ay, 24, HERO_PORTRAIT_FRAME, 0);
      } else {
        ctx.save();
        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = ch.color;
        ctx.beginPath();
        ctx.arc(ix + 8, ay - 2, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ch.coreColor;
        ctx.beginPath();
        ctx.arc(ix + 8, ay - 2, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const nameStyle: TextStyle = { size: TYPE.note, weight: 600, spacing: 0.08, align: 'left', color: ch.color, alpha: fade };
      drawText(ctx, ellipsize(ctx, `${ch.name} · ${ch.title}`, iw - 32 - measureText(ctx, rating.sub, ratingStyle), nameStyle), ix + 24, ay, nameStyle);
    }
    // ── 本局结果：三件事分开写，不把撤离包装成通关 ──
    {
      const a = fade * clamp((t - 0.25) / 0.3, 0, 1);
      const cy2 = y + 68;
      let x = ix;
      const chip = (text: string, on: boolean) => { x += drawTag(ctx, text, x, cy2, { size: TYPE.note, bg: on ? TOKENS.signal : TOKENS.steel, variant: 'outline', h: TAG_H, alpha: a }) + 6; };
      const back = s.evacuated === true || s.levelCleared === true;
      chip(back ? (s.evacuated && !s.levelCleared ? '✓ 撤离成功' : '✓ 活着回来') : '✗ 本班失守', back);
      chip(`关主 ${s.submit.bossesKilled}/${s.bossesTotal ?? s.submit.bossesKilled}`, s.submit.bossesKilled > 0);
      // v1.8.0：读回未确认时不提前承诺解锁。
      const nextChip = s.levelCleared && !s.submit.saved ? '通关待确认' : s.levelCleared ? (s.lastLevel ? '已是最后一关' : '下一关已解锁') : '本关未通关';
      chip(nextChip, !!s.levelCleared);
    }
    if (s.levelCleared && s.clearLine) {
      drawText(ctx, s.clearLine, ix, y + 54, fitTextStyle(ctx, s.clearLine, iw, { size: TYPE.body, weight: 600, spacing: 0.04, align: 'left', color: accent, alpha: fade * clamp((t - 0.1) / 0.3, 0, 1) }, 11));
    }
    y += portrait ? 110 : 104;
    if (this.showBackupNote) {
      // v1.7.12：复用单行适配，缩小字号后仍放不下就横向压紧，保留完整路径。
      drawCreditLine(ctx, '第一次通关 · 建议到「仓库 → 存档」导出一份备份', ix, y, iw, {
        size: TYPE.note, weight: 500, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: fade * 0.92,
      });
      y += BACKUP_NOTE_H;
    }
    drawRule(ctx, ix, y, iw, rgba(TOKENS.bone, 0.16), fade);
    y += 14;

    // ── 三块数据卡：存活时间 / 击杀 / 等级 ──
    const statW = (iw - 12) / 3;
    const statH = portrait ? 74 : 68;
    const stats: { label: string; value: string; best: boolean; color: string }[] = [
      { label: '存活时间', value: formatTime(s.time), best: s.submit.newBestTime, color: TOKENS.bone },
      { label: '击杀', value: s.kills.toLocaleString('en-US'), best: s.submit.newBestKills, color: TOKENS.bone },
      { label: '等级', value: `LV ${s.level}`, best: false, color: TOKENS.bone },
    ];
    stats.forEach((st, i) => {
      const a = fade * clamp((t - 0.3 - i * 0.1) / 0.3, 0, 1);
      const x = ix + i * (statW + 6);
      ctx.save();
      ctx.globalAlpha = a;
      roundPath(ctx, x, y, statW, statH, 9);
      ctx.fillStyle = rgba('#ffffff', 0.04);
      ctx.fill();
      ctx.strokeStyle = st.best ? rgba(TOKENS.signal, 0.7) : rgba('#ffffff', 0.08);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      drawText(ctx, st.label, x + 12, y + 19, { size: TYPE.note, weight: 600, spacing: 0.16, align: 'left', color: TOKENS.steel, alpha: a });
      const bigSize = portrait ? (st.value.length > 5 ? 18 : 22) : 22;
      drawText(ctx, st.value, x + 12, y + statH - 18, { size: bigSize, weight: 800, mono: true, spacing: 0.02, align: 'left', color: st.color, alpha: a });
      // 「新纪录」描边角标现用不透明深混色底，骑框线彻底不再被横线切穿
      if (st.best) drawTag(ctx, '新纪录', x + statW - 4, y - 1, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, align: 'right', alpha: a });
    });
    y += statH + 14;

    // ── 信用点入账：大字 + 数字滚动 ──
    {
      const a = fade * clamp((t - 0.55) / 0.3, 0, 1);
      const target = s.submit.creditsGained + s.submit.achievementCredits;
      const roll = clamp((t - 0.6) / 0.9, 0, 1);
      this.creditsShown = Math.round(target * easeOutCubic(roll));
      // v1.8.0：高难度首次击破奖励独占一行，按实际发放金额显示。
      const extra = s.submit.tierBonus || s.submit.tierDeferred ? 20 : 0;
      const rowH = CREDIT_ROW_H + extra;
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      roundPath(ctx, ix, y, iw, rowH, 10);
      ctx.fillStyle = rgba(TOKENS.signal, 0.08);
      ctx.fill();
      ctx.strokeStyle = rgba(TOKENS.signal, 0.35);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      // v1.7.8：总额滚数，来源与目标始终显示最终结算值。
      drawCreditIcon(ctx, ix + 20, y + 21, 11, TOKENS.signal, a);
      const labelStyle: TextStyle = { size: TYPE.body, weight: 600, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: a };
      drawText(ctx, '本局共得', ix + 40, y + 21, labelStyle);
      const numX = ix + 40 + measureText(ctx, '本局共得', labelStyle) + 8;
      const numStyle: TextStyle = { size: portrait ? 24 : 28, weight: 900, mono: true, align: 'left', color: TOKENS.signal, alpha: a };
      drawCreditLine(ctx, s.submit.status === 'unreadable' ? '待结算' : this.creditsShown.toLocaleString('en-US'), numX, y + 21, ix + iw - 16 - numX, numStyle);

      const sub = s.submit;
      const lineW = iw - 30;
      const sourceStyle: TextStyle = { size: TYPE.note, weight: 500, spacing: 0.06, align: 'left', color: TOKENS.signal, alpha: a * 0.92 };
      drawCreditLine(ctx, this.creditSourceLine, ix + 14, y + 46, lineW, sourceStyle);
      if (sub.tierBonus) drawCreditLine(ctx, `${s.difficultyTier === 2 ? '噩梦' : '困难'}首次击破全部关主 +${sub.tierBonus}`, ix + 14, y + 66, lineW, sourceStyle);
      // v1.8.0：未能一次装下的难度奖仍可领取，不列入本局实收。
      if (sub.tierDeferred) drawCreditLine(ctx, '钱包放不下难度奖，腾出空位再过本档可领', ix + 14, y + 66, lineW, sourceStyle);
      drawCreditLine(ctx, this.creditProgress, ix + 14, y + 66 + extra, lineW, { size: 13, weight: 600, align: 'left', color: TOKENS.bone, alpha: a });

      y += rowH + 14;
      if (sub.newAchievements.length > 0) {
        const names = sub.newAchievements.slice(0, 3).map((id) => ACHIEVEMENT_BY_ID.get(id)?.name ?? id);
        const more = sub.newAchievements.length > 3 ? ` 等 ${sub.newAchievements.length} 项` : '';
        // v1.6.12：新解锁的成就直接亮出徽章（最多 3 枚）；徽章图没就绪时退回「成就」文字标签
        const badgeIds = sub.newAchievements.slice(0, 3);
        const badges = badgeIds.map((id) => loadImage(`ach/${id}.webp`));
        let tw: number;
        if (badges.every((b) => !!b)) {
          tw = badges.length * 24;
          badges.forEach((b, i) => {
            ctx.save();
            ctx.globalAlpha = a;
            ctx.drawImage(b!, ix + i * 24, y + 10 - 11, 22, 22);
            ctx.restore();
          });
        } else {
          tw = drawTag(ctx, '成就', ix, y + 10, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha: a });
        }
        const achStr = `${names.join(' · ')}${more}`;
        drawText(ctx, achStr, ix + tw + 8, y + 10, fitTextStyle(ctx, achStr, iw - tw - 8, { size: 12, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.signal, alpha: a }, 10.5));
        y += 26;
      }
    }

    // ── 合约 + 异变：两行小字，各带彩色标签 ──
    {
      const a = fade * clamp((t - 0.75) / 0.3, 0, 1);
      const c = s.contract;
      const rowH = 22;
      const ctw = drawTag(ctx, '合约', ix, y + 10, { size: TYPE.note, bg: c?.done ? TOKENS.signal : TOKENS.steel, variant: 'outline', h: TAG_H, alpha: a });
      const cname = c ? CONTRACT_DEFS[c.id].name : '无';
      const status = c?.done ? `达成 +${c.bonus}` : '未达成';
      const statusStyle: TextStyle = { size: TYPE.note, weight: 600, mono: true, align: 'right', color: c?.done ? TOKENS.signal : TOKENS.steel, alpha: a };
      const nameStyle: TextStyle = { size: 12, weight: 600, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: a };
      drawText(ctx, ellipsize(ctx, cname, iw - ctw - 16 - measureText(ctx, status, statusStyle), nameStyle), ix + ctw + 8, y + 10, nameStyle);
      drawText(ctx, status, ix + iw, y + 10, statusStyle);
      y += rowH + 4;
      const mtw = drawTag(ctx, '异变', ix, y + 10, { size: TYPE.note, bg: s.mutations.length ? TOKENS.signal : TOKENS.steel, variant: 'outline', h: TAG_H, alpha: a });
      let mx = ix + mtw + 8;
      const show = s.mutations.slice(0, 3);
      for (const id of show) {
        const def = mutationDefOf(id);
        const tw = measureText(ctx, def.name, { size: TYPE.note, weight: 800, spacing: 0.06 }) + Math.round(TYPE.note * 0.5) * 2;
        if (mx + tw > ix + iw - 40) break;
        drawTag(ctx, def.name, mx, y + 10, { size: TYPE.note, bg: def.color, variant: 'outline', h: TAG_H, alpha: a });
        mx += tw + 6;
      }
      if (s.mutations.length > show.length) drawText(ctx, `+${s.mutations.length - show.length}`, mx, y + 10, { size: TYPE.note, mono: true, align: 'left', color: TOKENS.steel, alpha: a });
      if (s.mutations.length === 0) drawText(ctx, '无', mx, y + 10, { size: TYPE.note, align: 'left', color: TOKENS.steel, alpha: a });
      y += rowH + (portrait ? 12 : 8);
    }

    // ── 注脚：历史最佳 ──
    const rec = s.submit.records;
    // v1.8.0：内存中的结果刷新后会丢，导出或重试后的反馈也不能遮住这条提醒。
    const warning = s.submit.status === 'uncertain' ? '保存未确认，建议先导出本局'
      : s.submit.status === 'future' ? '存档版本较新，本局未保存，请更新游戏'
      : s.submit.status === 'regressed' ? '存档与开局时不一致，本局结果已保留' : '本局未保存，结果暂时留在本页';
    const bestText = !s.submit.saved ? this.notice || warning : `历史最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`;
    const bestStyle = fitTextStyle(ctx, bestText, iw, {
      size: TYPE.note,
      mono: true,
      spacing: 0.04,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade * 0.92,
    }, 10.5);
    drawText(ctx, ellipsize(ctx, bestText, iw, bestStyle), ix, y, s.submit.saved ? bestStyle : { ...bestStyle, color: PALETTE.hp });
    y += 20;
    if (!s.submit.saved) {
      const reminder = s.submit.status === 'uncertain' ? '请重新打开游戏查看存档'
        : s.submit.status === 'unreadable' ? '刷新会丢失本局，请先重试，不要刷新页面'
        : '刷新会丢失本局，请先重试或导出，不要刷新页面';
      drawText(ctx, reminder, ix, y, fitTextStyle(ctx, reminder, iw, { ...bestStyle, color: PALETTE.hp }, 10.5));
      y += 20;
    }

    // ── 死因 + 下一局能执行的一条建议（只陈述已记录的事实，不猜；没有来源记录时整块不画，与计高一致） ──
    if (!won && s.lastHurt) {
      const a = fade * 0.92;
      const h = s.lastHurt;
      const byName = (h?.by ?? '').trim();
      const cause = !h ? '' : h.kind === 'storm' ? '烬环烧尽的' : h.kind === 'bullet' ? `被${byName || '远程虫'}的弹丸打穿的` : h.kind === 'blast' ? '被爆炸波及的' : h.kind === 'zone' ? '被地面伤害区域耗尽的' : `被${byName || '虫群'}贴身撕开的`;
      const advice = !h ? '' : h.kind === 'storm' ? '下一局：看到边界警示就往圈内走，别在圈边捡材料' : h.kind === 'bullet' ? '下一局：先打掉会远程喷吐的虫，再清近身的' : h.kind === 'blast' ? '下一局：地面出现红色警示圈时先离开再输出' : h.kind === 'zone' ? '下一局：别站在发光的地面上打，绕开再输出' : '下一局：多走位拉开距离，让武器在虫贴上来之前打掉它们';
      if (cause) {
        const tw = drawTag(ctx, '死因', ix, y + 10, { size: TYPE.note, bg: TOKENS.alarm, variant: 'outline', h: TAG_H, alpha: a });
        drawText(ctx, cause, ix + tw + 8, y + 10, { size: TYPE.body, weight: 600, spacing: 0.04, align: 'left', color: TOKENS.bone, alpha: a });
        drawText(ctx, advice, ix, y + 34, fitTextStyle(ctx, advice, iw, { size: TYPE.note, weight: 500, spacing: 0.04, align: 'left', color: TOKENS.boneDim, alpha: a }, 11));
      }
      y += 44;
    }

    // ── 按钮 ──
    const buttons = s.submit.saved ? this.menu : this.recovery;
    buttons.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    buttons.draw(ctx, this.time, fade, this.k);
  }
}
