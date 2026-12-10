import { clamp, easeOutCubic, formatTime } from '../game/math';
import { ACHIEVEMENT_BY_ID } from '../systems/Achievements';
import type { RunSubmitResult } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import { type MutationId, mutationDefOf } from '../systems/Mutations';
import { CHARACTER_BY_ID } from '../systems/Characters';
import { drawCreditIcon } from './icons';
import { dimScreen, drawRule, drawTag, drawText, fitTextStyle, measureText, MenuList, shortScale, TAG_H, TYPE, type TextStyle } from './widgets';

export type GameOverAction = 'retry' | 'menu';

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
}

const PAD = 20;
const MENU_GAP = 10;
/** 竖屏卡片宽度上限 */
const CARD_W = 430;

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

/** 结算界面（v0.9.3 重做）：评级为主视觉 + 三块数据卡 + 信用点入账 + 异变/合约标签 + 按钮 */
export class GameOverScreen {
  private readonly menu = new MenuList<GameOverAction>([
    { label: '再来一局', action: 'retry', hint: 'Enter' },
    { label: '返回标题', action: 'menu' },
  ]);
  private summary: RunSummary | null = null;
  private time = 0;
  /** 卡片高度（按内容算，窄/宽不同） */
  private cardH = 600;
  private k = 1;
  private narrow = false;
  /** 信用点数字滚动到的当前值 */
  private creditsShown = 0;

  open(summary: RunSummary): void {
    this.summary = summary;
    this.menu.selected = 0;
    this.time = 0;
    this.creditsShown = 0;
  }

  private get menuH(): number {
    return this.narrow ? 52 : 48;
  }

  update(dt: number, input: Input, w: number, h: number): GameOverAction | null {
    this.time += dt;
    this.menu.showHints = input.showKeyHints;
    const k = shortScale(w, h, this.computeCardH(w, 600) + 32);
    this.k = k;
    const { ix, iw, menuY } = this.layout(w / k, h / k);
    this.menu.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    // 淡入期间不响应，避免死亡瞬间的按键直接触发重开
    if (this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    if (k === 1) return this.menu.update(input);
    return this.menu.updateScaled(input, k);
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.5, 0, 1);
    dimScreen(ctx, w, h, 0.72 * fade);
    this.k = shortScale(w, h, this.computeCardH(w, h) + 32);
    if (this.k < 1) {
      ctx.save();
      ctx.scale(this.k, this.k);
      this.drawCard(ctx, w / this.k, h / this.k, fade);
      ctx.restore();
      return;
    }
    this.drawCard(ctx, w, h, fade);
  }

  /** 卡片高度：按布局分支算（update / draw / shortScale 共用） */
  private computeCardH(w: number, h: number): number {
    this.narrow = w < 640 || h < 520;
    const portrait = w < 640;
    // 竖屏：标题区 150 + 数据卡 86 + 信用点 80 + 合约/异变 2 行 56 + 注脚 20 + 按钮 2×52+10 + 边距
    if (portrait) return PAD + 116 + 86 + 14 + 76 + 14 + 60 + 8 + 18 + 14 + (52 * 2 + MENU_GAP) + PAD;
    // 横屏 / 桌面：标题区 130 + 数据卡 80 + 信用点 64 + 合约/异变 50 + 注脚 18 + 按钮 2×48+10 + 边距
    return PAD + 106 + 80 + 12 + 64 + 12 + 50 + 8 + 18 + 14 + (48 * 2 + MENU_GAP) + PAD;
  }

  private layout(w: number, h: number): { cx: number; cy: number; cw: number; ix: number; iw: number; menuY: number } {
    const cardH = this.computeCardH(w, h);
    this.cardH = cardH;
    const cw = Math.min(CARD_W, w - 24);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(12, (h - cardH) / 2));
    const mh = this.narrow ? 52 : 48;
    return { cx, cy, cw, ix: cx + PAD, iw: cw - PAD * 2, menuY: cy + cardH - PAD - (mh * 2 + MENU_GAP) };
  }

  private drawCard(ctx: CanvasRenderingContext2D, w: number, h: number, fade: number): void {
    const s = this.summary;
    if (!s) return;
    const { cx, cy, cw, ix, iw, menuY } = this.layout(w, h);
    const won = s.evacuated === true || s.levelCleared === true;
    const portrait = w < 640;
    const accent = won ? PALETTE.gold : PALETTE.boss;
    const t = this.time;
    const ch = CHARACTER_BY_ID.get(s.characterId ?? 'survivor');

    // ── 背景卡：整块面板 + 顶部色条 + 底图概念（撤离金 / 死亡红）──
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = rgba(PALETTE.panel, 0.96);
    ctx.fillRect(cx, cy, cw, this.cardH);
    // 顶部一条粗色条 + 右侧渐隐
    const bar = ctx.createLinearGradient(cx, 0, cx + cw, 0);
    bar.addColorStop(0, accent);
    bar.addColorStop(0.6, rgba(accent, 0.6));
    bar.addColorStop(1, rgba(accent, 0.05));
    ctx.fillStyle = bar;
    ctx.fillRect(cx, cy, cw, 4);
    ctx.strokeStyle = rgba(TOKENS.bone, 0.18);
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, this.cardH - 1);
    // 背景右侧淡淡的余烬点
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
      spacing: 0.28,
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
    // 评级副标题（小字，右对齐）
    drawText(ctx, rating.sub, ix + iw, y + 22, { size: 10, weight: 500, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: ra });
    // 主角：左下角小头像 + 名字
    if (ch) {
      const ay = y + 26;
      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = ch.color;
      ctx.beginPath();
      ctx.arc(ix + 7, ay - 4, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ch.coreColor;
      ctx.beginPath();
      ctx.arc(ix + 7, ay - 4, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawText(ctx, `${ch.name} · ${ch.title}`, ix + 20, ay, { size: 10, weight: 500, spacing: 0.12, align: 'left', color: ch.color, alpha: fade });
    }
    // v1.3：通关简报写这一关通了什么（撤离广播播的是同一句）
    if (s.levelCleared && s.clearLine) {
      drawText(ctx, s.clearLine, ix, y + 52, { size: TYPE.body, weight: 600, spacing: 0.04, align: 'left', color: accent, alpha: fade * clamp((t - 0.1) / 0.3, 0, 1) });
    }
    y += portrait ? 86 : 80;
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
      // 底 + 左竖条（主色）
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = rgba(TOKENS.ink, 0.7);
      ctx.fillRect(x, y, statW, statH);
      ctx.fillStyle = accent;
      ctx.fillRect(x, y, 3, statH);
      ctx.strokeStyle = st.best ? rgba(TOKENS.signal, 0.7) : rgba(TOKENS.bone, 0.16);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, statW - 1, statH - 1);
      ctx.restore();
      drawText(ctx, st.label, x + 12, y + 18, { size: 10, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.steel, alpha: a });
      const bigSize = portrait ? (st.value.length > 5 ? 18 : 22) : 22;
      drawText(ctx, st.value, x + 12, y + statH - 18, { size: bigSize, weight: 800, mono: true, spacing: 0.02, align: 'left', color: st.color, alpha: a });
      // 「新纪录」角标压在数据卡右上角的边框上：原先与左侧的「存活时间」同一行，360 宽下会盖住「间」字
      if (st.best) drawTag(ctx, '新纪录', x + statW - 4, y - 1, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, align: 'right', alpha: a });
    });
    y += statH + 14;

    // ── 信用点入账：大字 + 数字滚动 ──
    {
      const a = fade * clamp((t - 0.55) / 0.3, 0, 1);
      const target = s.submit.creditsGained;
      const roll = clamp((t - 0.6) / 0.9, 0, 1);
      this.creditsShown = Math.round(target * easeOutCubic(roll));
      // 竖屏：倍率行单独占底部一行（异变 ×1.5 + 信用点 ×2.2 等叠加后文字变长，会和左侧标签撞）
      const rowH = portrait ? 80 : 54;
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = rgba(TOKENS.signal, 0.08);
      ctx.fillRect(ix, y, iw, rowH);
      ctx.strokeStyle = rgba(TOKENS.signal, 0.35);
      ctx.lineWidth = 1;
      ctx.strokeRect(ix + 0.5, y + 0.5, iw - 1, rowH - 1);
      ctx.restore();
      drawCreditIcon(ctx, ix + 20, y + rowH / 2, 11, TOKENS.signal, a);
      drawText(ctx, '信用点入账', ix + 40, y + 20, { size: 10, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.steel, alpha: a });
      // 大数字：竖屏 24px、中线在 y+47，下缘（y+59）与底部倍率行（y+66 起）留 7px
      const numText = `+${this.creditsShown.toLocaleString('en-US')}`;
      const numStyle: TextStyle = { size: portrait ? 24 : 28, weight: 900, mono: true, align: 'left', color: TOKENS.signal, alpha: a };
      drawText(ctx, numText, ix + 40, portrait ? y + 47 : y + rowH - 18, numStyle);
      // v1.0：右侧三行（入场 / 本局 / 可用），倍率与保底拆解放小字
      const sub = s.submit;
      // 右侧「入场 → 可用」：与左侧大数字之间至少留 12px，余额位数多时缩小字号，不压到数字上
      const balText = `入场 ${sub.balanceBefore.toLocaleString('en-US')}  →  可用 ${sub.records.credits.toLocaleString('en-US')}`;
      const balStyle = { size: 13, mono: true, align: 'right', color: TOKENS.bone, alpha: a } as const;
      drawText(ctx, balText, ix + iw - 14, portrait ? y + 44 : y + rowH - 18, fitTextStyle(ctx, balText, iw - 14 - 40 - measureText(ctx, numText, numStyle) - 12, balStyle, 10));
      const parts: string[] = [];
      if (sub.bossesKilled > 0) parts.push(`Boss ${sub.bossesKilled}×${'70'}`);
      // 倍率拆成两项各写「种类 ×数值」（与关卡页「难度 ×」、异变页「异变 ×」同一种写法）；旧调用方没传拆分值时用合值
      const diffMul = s.difficultyMul ?? 1;
      if (diffMul !== 1) parts.push(`难度 ×${diffMul.toFixed(2)}`);
      if (s.mutations.length) parts.push(`异变 ×${(s.mutationMul ?? s.creditMul / diffMul).toFixed(2)}`);
      if (s.contract?.done) parts.push(`合约 +${s.contract.bonus}`);
      if (s.lastStandKills) parts.push(`临终礼炮 ${s.lastStandKills} 只 +${s.lastStandKills * 4}`);
      if (sub.achievementCredits > 0) parts.push(`成就 +${sub.achievementCredits}`);
      if (won && (s.evacMul ?? 1) > 1) parts.push(`撤离 ×${s.evacMul}`);
      // 保底补足并入倍率行（原来单独一行画在大数字上，会叠字）：让玩家知道"失败也有收入"
      if (sub.guarantee > 0) parts.push(`保底 +${sub.guarantee}`);
      // 竖屏：左侧「信用点入账」+ 大数字占满左边，倍率行在框内底部一行（左对齐、单行自适应宽度），不压住数字
      if (parts.length) {
        const partsText = parts.join(' · ');
        drawText(ctx, partsText, portrait ? ix + 40 : ix + iw - 14, portrait ? y + 71 : y + 20, fitTextStyle(ctx, partsText, portrait ? iw - 52 : iw, { size: TYPE.note, weight: 500, spacing: 0.08, align: portrait ? 'left' : 'right', color: TOKENS.signal, alpha: a * 0.9 }, 8));
      }
      // 写盘失败：常驻红标，不放成功光效
      if (!sub.saved) drawTag(ctx, '未保存 · 勿清除数据', ix + iw - 14, y - 12, { size: TYPE.note, bg: PALETTE.hp, color: TOKENS.ink, h: TAG_H, align: 'right', alpha: 1 });
      y += rowH + 14;
      // v1.0.8：本局新解锁的成就（最多显示 3 个，多的写「等 N 项」）
      if (sub.newAchievements.length > 0) {
        const names = sub.newAchievements.slice(0, 3).map((id) => ACHIEVEMENT_BY_ID.get(id)?.name ?? id);
        const more = sub.newAchievements.length > 3 ? ` 等 ${sub.newAchievements.length} 项` : '';
        drawTag(ctx, '成就', ix, y + 10, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha: a });
        drawText(ctx, `${names.join(' · ')}${more}`, ix + 38, y + 10, { size: 12, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.signal, alpha: a });
        y += 24;
      }
    }

    // ── 合约 + 异变：两行小字，各带彩色标签 ──
    {
      const a = fade * clamp((t - 0.75) / 0.3, 0, 1);
      const c = s.contract;
      const rowH = 20;
      // 合约
      drawTag(ctx, '合约', ix, y + 10, { size: TYPE.note, bg: c?.done ? PALETTE.gold : TOKENS.steel, variant: 'outline', h: TAG_H, alpha: a });
      const cname = c ? CONTRACT_DEFS[c.id].name : '无';
      drawText(ctx, cname, ix + 44, y + 10, { size: 12, weight: 600, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: a });
      const status = c?.done ? `达成 +${c.bonus}` : '未达成';
      drawText(ctx, status, ix + iw, y + 10, { size: 11, weight: 600, mono: true, align: 'right', color: c?.done ? PALETTE.gold : TOKENS.steel, alpha: a });
      y += rowH + 4;
      // 异变标签（最多显示 3 个，超出 +N）
      drawTag(ctx, '异变', ix, y + 10, { size: TYPE.note, bg: s.mutations.length ? TOKENS.signal : TOKENS.steel, variant: 'outline', h: TAG_H, alpha: a });
      let mx = ix + 44;
      const show = s.mutations.slice(0, 3);
      for (const id of show) {
        const def = mutationDefOf(id);
        const tw = measureText(ctx, def.name, { size: TYPE.note, weight: 800, spacing: 0.06 }) + Math.round(TYPE.note * 0.5) * 2;
        if (mx + tw > ix + iw - 40) break;
        drawTag(ctx, def.name, mx, y + 10, { size: TYPE.note, bg: def.color, variant: 'outline', h: TAG_H, alpha: a });
        mx += tw + 6;
      }
      if (s.mutations.length > show.length) drawText(ctx, `+${s.mutations.length - show.length}`, mx, y + 10, { size: 10, mono: true, align: 'left', color: TOKENS.steel, alpha: a });
      if (s.mutations.length === 0) drawText(ctx, '无', mx, y + 10, { size: 11, align: 'left', color: TOKENS.steel, alpha: a });
      // 注脚「历史最佳」与上方异变行之间留 12px（原 8px，两行小字贴在一起）
      y += rowH + (portrait ? 12 : 8);
    }

    // ── 注脚：历史最佳 ──
    const rec = s.submit.records;
    drawText(ctx, `历史最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`, ix, y, {
      size: 10,
      mono: true,
      spacing: 0.04,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade * 0.9,
    });
    y += 14;

    // ── 按钮 ──
    this.menu.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    this.menu.draw(ctx, this.time, fade);
  }
}
