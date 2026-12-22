import { cardBenefit } from '../systems/CardBenefit';
import { ACT_NAMES } from '../systems/Levels';
import { ITEM_BY_ID } from '../systems/Items';
import { RARITY_NAME, RARITY_COLOR } from '../systems/Rewards';
import { clamp, easeOutCubic } from '../game/math';
import { ASSET } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import type { UpgradeOption } from '../systems/Upgrades';
import { weaponOriginOf, weaponRarity } from '../weapons/registry';
import { drawItemArt, itemIcon } from '../systems/Items';
import { ITEM_KEY_PREFIX, isItemCard } from '../systems/Upgrades';
import type { World } from '../game/World';
import { drawUpgradeIcon } from './icons';
import { drawIconArt } from './iconArt';
import {
  contains,
  drawActionButton,
  drawEmberButton,
  drawKey,
  drawKeyRow,
  drawRule,
  drawScreenBackdrop,
  drawTag,
  drawText,
  ellipsize,
  fitTextStyle,
  isPressed,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  quickPickEnabled,
  TAG_H,
  TYPE,
  wrapText,
  type Rect,
  type TextStyle,
  roundPath,
} from './widgets';

/** 卡片基准尺寸（1280×800 下）；窄屏按可用宽度缩窄，矮屏按高度压缩 */
const CARD_W = 300;
const CARD_H = 396;
const CARD_GAP = 24;
/** 打开后短暂屏蔽输入：覆盖卡片入场动画（~0.5s），手指从摇杆上抬起时不至于点到卡片 */
const INPUT_DELAY = 0.6;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;
/** 协同提示在简介中的分隔标记（与 Upgrades.withSynergyHint 约定一致） */
const SYNERGY_MARK = '⚡ 协同 → ';

const PICK_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示 */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '直接选择'],
  [['←', '→'], '切换'],
  [['Enter'], '确认'],
];

/** 卡片品质：决定角标文字与描边颜色 */
interface Quality {
  label: string;
  color: string;
  /** 角标右侧再补的一枚小标（如新武器的「新武器」） */
  extra?: string;
}

/**
 * v1.3 武器卡的出处角标：「幕名 · 出处」（哪一幕的班组打的，见 describe.ts 的 origin）。
 * 只有武器卡（kind = weapon）且查得到出处时返回，稀有度仍由角标颜色表示。
 */
/** 幕名；通用件 / 查不到出处（-1）返回 '' */
function actName(act: number): string {
  return act >= 0 ? ACT_NAMES[act] ?? '' : '';
}

function weaponOriginLabel(opt: UpgradeOption): string {
  if (opt.kind !== 'weapon' || typeof opt.icon !== 'string') return '';
  const o = weaponOriginOf(opt.icon as never);
  const act = actName(o.act);
  return act && o.maker ? `${act} · ${o.maker}` : '';
}

/** 稀有度 I～V（与 RARITY_NAME 一起显示） */
const ROMAN: Readonly<Record<number, string>> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };
/** 目录武器稀有度字符串 → 1～5 */
const RARITY_OF: Readonly<Record<string, 1 | 2 | 3 | 4 | 5>> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

/** 由升级项推导品质（纯展示用）：进化 / 强化金卡 > 新武器 > 武器强化 > 被动 > 恢复 */
function qualityOf(opt: UpgradeOption): Quality {
  switch (opt.kind) {
    case 'evolve':
      return { label: '进化', color: PALETTE.gold };
    case 'boost':
      return { label: '强化', color: PALETTE.gold };
    case 'heal':
      return { label: '恢复', color: PALETTE.heal };
    case 'weapon':
      // v1.0.9（子涵：看不出物品级别）：武器卡角标带稀有度，颜色用稀有度色
      if (opt.kind === 'weapon' && opt.icon) {
        const r = weaponRarity(opt.icon as never);
        const lv = RARITY_OF[r];
        // v1.3：角标改写「幕名 · 出处」；新武器另补一枚描边小标
        const origin = weaponOriginLabel(opt);
        // 两枚角标：出处（幕名 · 哪儿打的）+ 稀有度（光看颜色认不出品级）
        if (origin) return lv ? { label: origin, color: RARITY_COLOR[lv], extra: opt.tag === '新武器' ? `新武器 · ${RARITY_NAME[lv]}` : `${RARITY_NAME[lv]} ${ROMAN[lv]}` } : { label: origin, color: TOKENS.signal, extra: opt.tag === '新武器' ? '新武器' : undefined };
        if (lv) return opt.tag === '新武器' ? { label: `新武器 · ${RARITY_NAME[lv]}`, color: RARITY_COLOR[lv] } : { label: `${RARITY_NAME[lv]} ${ROMAN[lv]}`, color: RARITY_COLOR[lv] };
      }
      return opt.tag === '新武器' ? { label: '新武器', color: TOKENS.signal } : { label: '武器强化', color: TOKENS.bone };
    case 'passive':
      // v1.2 道具：角标 = 道具 · 稀有度 + 当前等级（新道具没有等级）
      if (isItemCard(opt)) {
        // 升级后的等级：新道具 = I，道具 Lv n → n+1 =罗马数字 n+1
        const next = opt.tag === '新道具' ? 1 : Number(/Lv (\d+)/.exec(opt.tag)?.[1] ?? 0) + 1;
        return opt.rarity ? { label: `道具 · ${RARITY_NAME[opt.rarity]} ${ROMAN[next] ?? ''}`, color: RARITY_COLOR[opt.rarity] } : { label: '道具', color: opt.color };
      }
      // v1.0.6（Codex）：稀有标签带 I～V 缺口印章数字
      return opt.rarity ? { label: `${RARITY_NAME[opt.rarity]} ${ROMAN[opt.rarity]}`, color: RARITY_COLOR[opt.rarity] } : { label: '被动', color: '#7fd8f0' };
    case 'supply':
      return { label: '补给', color: opt.color };
    case 'pact':
      return { label: '挑战', color: PALETTE.hp };
  }
}

/** 联动提示前缀（Upgrades.withSynergyHint 追加在简介末尾） */
const LINK_MARK = '联动 → ';

/** 卡面上只取决于这张卡本身的文字：发牌后算一次并缓存（WeakMap 以卡为键），不再每帧重拼 */
interface CardText {
  q: Quality;
  /** v1.7.10 标题下面先回答「拿了有什么不同」。 */
  headline: string;
  body: string;
  synergy: string | null;
  links: string | null;
  benefit: string;
  /** 选卡条件（部分需要、尚无适用武器以外的条件），卡面上单独成行 */
  need?: string;
  flavor?: string;
}
const CARD_TEXT = new WeakMap<UpgradeOption, CardText>();

export function benefitLayout(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const style: TextStyle = fitTextStyle(ctx, text, width, { size: 13, weight: 700, align: 'left', color: TOKENS.signal }, 10.5);
  if (measureText(ctx, text, style) <= width) return { style, lines: [text] };
  const [main, condition] = text.split('；');
  const [objects, detail] = main!.split('｜');
  const fits = (s: string) => measureText(ctx, s, style) <= width;
  // 先在语义分隔处断行；必要时再挪动断点，以免白白丢掉数值。
  const pair = (left: string, right?: string) => right && fits(left) && fits(right) ? [left, right] : undefined;
  const natural = pair(main!, condition) ?? pair(objects!, detail && (condition ? `${detail}；${condition}` : detail));
  if (natural) return {style, lines: natural};
  const halves = (s: string) => {
    for (let i = s.length - 1; i > 0; i--) {
      const lines = pair(s.slice(0,i), s.slice(i));
      if (lines) return lines;
    }
    return undefined;
  };
  const full = halves(text);
  if (full) return {style, lines: full};
  if (condition) {
    const short = pair(objects!, condition) ?? halves(`${objects}；${condition}`);
    return {style, lines: short ?? [ellipsize(ctx, objects!, width, style), condition]};
  }
  return {style, lines: halves(objects!) ?? [ellipsize(ctx, objects!, width, style)]};
}

// v1.7.10 以完整属性段为单位提升，不按逗号切开触发条件，也不从等级差猜弹数。
function statParts(s: string): string[] {
  return s.split('·').map(part => part.trim()).filter(Boolean);
}

function mechanicRank(s: string): number {
  if (/数量|弹数|弹丸数|投射物数|连发|齐射|连跳|弹射|分裂|(?:多打|额外).{0,4}[发枚个只]|[×x]\s*\d|\d+\s*[枚发]/.test(s)) return 3;
  if (/新增|解锁|获得|穿透|贯穿|追踪|爆炸|召唤|回旋|灼烧|冰缓/.test(s)) return 2;
  if (/冷却|间隔|每\s*[\d.]+\s*(?:秒|s)/i.test(s)) return 1;
  return 0;
}

function keyChange(parts: string[]): string {
  const score = (s: string) => (/→|[+＋−-]\s*\d|新增|解锁|额外|增加|减少/.test(s) ? 8 : 0) + mechanicRank(s);
  return parts.reduce((best, s) => !best || score(s) > score(best) ? s : best, '');
}

// 在最接近中点的标点处把一行字分成两行，两行都要放得下；分不开时原样返回（由字号收缩兜底）
export function breakHeadline(s: string, ctx: CanvasRenderingContext2D, style: TextStyle, width: number): string[] {
  if (measureText(ctx, s, style) <= width) return [s];
  const cuts = [...s.matchAll(/[，、；;／/]/g)].map(m => m.index! + 1);
  let best: string[] | undefined;
  let bestGap = Infinity;
  for (const c of cuts) {
    const head = s.slice(0, c), tail = s.slice(c).trim();
    if (!tail) continue;
    const gap = Math.abs(head.length - tail.length);
    if (gap < bestGap && measureText(ctx, head, style) <= width && measureText(ctx, tail, style) <= width) {
      best = [head, tail]; bestGap = gap;
    }
  }
  if (best) return best;
  // 没有可用标点：在最靠近中点的任意两个字之间切开，两行都要放得下
  const chars = [...s];
  for (let off = 0; off < chars.length; off++) {
    for (const cut of [Math.floor(chars.length / 2) + off, Math.floor(chars.length / 2) - off]) {
      if (cut <= 0 || cut >= chars.length) continue;
      const head = chars.slice(0, cut).join(''), tail = chars.slice(cut).join('');
      if (measureText(ctx, head, style) <= width && measureText(ctx, tail, style) <= width) return [head, tail];
    }
  }
  // 两行也放不下：切成三行，每行取尽量多的字（都放不下时原样返回，交给截图和检查脚本发现）
  const out: string[] = [];
  let rest = chars.join('');
  while (rest && out.length < 3) {
    let n = chars.length;
    while (n > 1 && measureText(ctx, [...rest].slice(0, n).join(''), style) > width) n--;
    if (n <= 0) break;
    out.push([...rest].slice(0, n).join('')); rest = [...rest].slice(n).join('');
  }
  return out.length > 1 ? out : [s];
}

function newWeaponLine(body: string, stats: string[]): string {
  const summary = statParts(body);
  const parts = [...stats, ...summary];
  const core = parts.reduce((best, s) => mechanicRank(s) > mechanicRank(best) ? s : best, '');
  if (!core) return summary[0] ?? stats[0] ?? '';
  // 两个短参数可以合读，如「连跳 4 次，穿透」「飞弹数 3，间隔 1.1s」。
  const extra = parts.find(s => mechanicRank(s) > 0 && mechanicRank(s) !== mechanicRank(core) &&
    !core.includes(s) && !s.includes(core) && core.length + s.length <= 20);
  return extra ? `${core}，${extra}` : core;
}

function pactLine(body: string): string {
  const sep = /[\s，,。；;·/／]+$/;
  const clean = (s: string) => s.trim().replace(sep, '');
  const reward = /^(.*?)\s*(?:换来|换取|回报[：:]|奖励[：:])\s*[：:]?\s*(.+)$/.exec(body);
  if (reward && clean(reward[1]!)) {
    return `代价 ${clean(reward[1]!).replace(/^代价\s*[：:]?\s*/, '')} / 换来 ${clean(reward[2]!)}`;
  }
  const cost = /^(.+?)[\s，,。；;·/／]+(?:代价是|代价为|代价[：:])\s*(.+)$/.exec(body);
  if (cost) return `代价 ${clean(cost[2]!)} / 换来 ${clean(cost[1]!).replace(/^(?:回报|奖励)\s*[：:]\s*/, '')}`;
  // 没标方向的挑战保留完整交易，不把后半句当次要说明，更不猜哪一项是奖励。
  return body;
}

function cardTextOf(opt: UpgradeOption, world: World | null): CardText {
  const hit = CARD_TEXT.get(opt);
  if (hit) return hit;
  const snapshot = world ? cardBenefit(opt, world) : null;
  const t: CardText = {
    q: qualityOf(opt), ...splitSynergy(opt.description), headline: '',
    benefit: snapshot?.target ? `当前受益：${snapshot.target}` : '',
  };
  const facts = (snapshot?.changes ?? []).flatMap(statParts);
  if (opt.kind === 'pact') {
    t.headline = pactLine(t.body);
    t.body = '';
  } else if (opt.tag === '新武器') {
    t.headline = newWeaponLine(t.body, facts);
    // 新武器卡：主行保留，正文开头重复的那一句去掉
    if (t.headline && t.body.startsWith(t.headline)) t.body = t.body.slice(t.headline.length).replace(/^[\s。．.，,·、；;]+/, '');
  } else if (opt.kind === 'weapon' || opt.kind === 'boost' || opt.kind === 'evolve' || opt.kind === 'passive') {
    const parts = statParts(t.body);
    const main = keyChange(facts.length ? facts : parts);
    t.headline = main.replace(/\s*→\s*/g, ' → ');
    const details = [...new Set([...facts, ...parts])].filter(s => s !== main);
    t.body = details.join(' · ');
  }
  if (isItemCard(opt)) {
    const def = ITEM_BY_ID.get(opt.key.slice(ITEM_KEY_PREFIX.length));
    if (def) {
      t.q.label += ` · ${actName(def.homeAct) || '通用'}`;
      if (def.fieldUse) t.body = `${def.fieldUse}${t.body}`;
      t.flavor = def.flavor;
    }
  }
  // v1.7.10 「尚无适用武器」是选卡条件，不伪装成受益对象，也不被道具风味文案挤走。
  const need = snapshot?.inactive ? snapshot.line : opt.needs;
  if (need && !t.body.includes(need)) t.body = [need, t.body].filter(Boolean).join(' · ');
  if (need) t.need = need;
  CARD_TEXT.set(opt, t);
  return t;
}

/** 把简介拆成「正文」「协同提示」「联动提示」（若有）；多条联动去掉重复前缀，用「 / 」连接 */
function splitSynergy(description: string): { body: string; synergy: string | null; links: string | null } {
  const li = description.indexOf(LINK_MARK);
  const head = li >= 0 ? description.slice(0, li) : description;
  const links = li >= 0 ? description.slice(li).split(' / ').map((s) => s.replace(LINK_MARK, '').trim()).join(' / ') : null;
  const i = head.indexOf(SYNERGY_MARK);
  if (i < 0) return { body: head.trim(), synergy: null, links };
  return { body: head.slice(0, i).trim(), synergy: head.slice(i + SYNERGY_MARK.length).trim(), links };
}

/**
 * 简介「按 · 分段、每段一行」（土豆兄弟式的属性行），避免逐字换行把 0.55s→0.50s 这类数值切开；
 * 单段仍超宽时才退回逐字换行。
 */
function wrapSegments(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number): string[] {
  const out: string[] = [];
  for (const seg of text.split(' · ')) {
    const s = seg.trim();
    if (!s) continue;
    if (measureText(ctx, s, { size }) <= maxWidth) out.push(s);
    else out.push(...wrapText(ctx, s, maxWidth, size));
  }
  return out;
}

/**
 * 升级选卡界面（v0.7.1 重做）：AI 概念图底 + 大卡片（图标辉光圆盘 / 品质色描边 / 选中取景框）、
 * 1/2/3、←→ + Enter 或点击选择。
 */
export class LevelUpScreen {
  private options: UpgradeOption[] = [];
  private rects: Rect[] = [];
  private selected = 0;
  private time = 0;
  /** 触屏设备：不画数字键帽（手机上没有 1/2/3 键） */
  private touch = false;

  /** 触屏：点卡片只预选（高亮），底部具名确认键提交（Codex：避免"同一目标点一次不执行"的困惑） */
  private tapped: UpgradeOption | null = null;
  /** 底部确认键（触屏） */
  private confirmRect: Rect | null = null;
  /** 当前世界（重掷次数 / 钉卡 / 封条都读它的 rewards） */
  private world: World | null = null;
  /** 重掷回调：返回新一轮选项（main.ts 设置为 rollUpgrades(world)） */
  onReroll: (() => UpgradeOption[]) | null = null;
  private rerollRect: Rect | null = null;
  /** 每张卡右上角的小按钮：钉（灰烬书签 P24）或 封（封条 U02） */
  private cornerRects: (Rect | null)[] = [];

  // v1.8.0：退出选卡时释放本局的回调、世界和卡对象。
  reset(): void {
    this.onReroll = null;
    this.world = null;
    this.options = [];
    this.tapped = null;
    this.rects = [];
    this.cornerRects = [];
    this.confirmRect = this.rerollRect = null;
    this.selected = this.time = 0;
  }

  open(options: UpgradeOption[], world?: World | null): void {
    this.options = options;
    if (world !== undefined) this.world = world;
    this.selected = 0;
    this.time = 0;
    this.tapped = null;
  }

  /** 当前是「钉卡」还是「放逐」模式（两者互斥） */
  private cornerMode(): 'pin' | 'banish' | null {
    const w = this.world;
    if (!w) return null;
    if (w.banishPending && this.options.length > 1) return 'banish';
    if (w.rewards.owned.has('P24') && w.boss && (w.rewards.pinnedFrom !== w.boss || w.rewards.pinned)) return 'pin';
    return null;
  }
  private canReroll(): boolean {
    return !!this.world && this.world.rewards.rerolls > 0 && !!this.onReroll;
  }

  update(dt: number, input: Input, w: number, h: number): UpgradeOption | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    const n = this.options.length;
    if (n === 0) return null;

    if (input.mouseMoved && !this.touch) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.selected = (this.selected - 1 + n) % n;
    if (input.pressedAny('ArrowRight', 'KeyD')) this.selected = (this.selected + 1) % n;

    for (let i = 0; i < n; i++) {
      const keys = PICK_KEYS[i];
      if (keys && input.pressedAny(...keys)) return this.options[i] ?? null;
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.options[this.selected] ?? null;
    if (input.pressedAny('KeyR') && this.canReroll()) return this.doReroll() ? null : this.options[this.selected] ?? null;
    const click = input.consumeClick();
    if (click) {
      // 重掷（重签券 / 双栏账本）
      if (this.rerollRect && this.canReroll() && contains(this.rerollRect, click)) {
        this.doReroll();
        return null;
      }
      // 卡角小按钮：钉住 / 放逐
      const mode = this.cornerMode();
      if (mode) {
        const ci = this.cornerRects.findIndex((r) => r && contains(r, click));
        if (ci >= 0) {
          this.toggleCorner(mode, ci);
          return null;
        }
      }
      // 触屏：底部确认键提交
      if (this.touch && this.confirmRect && contains(this.confirmRect, click)) {
        if (this.tapped) return this.tapped;
        return null;
      }
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i < 0) return null;
      const opt = this.options[i] ?? null;
      if (!opt) return null;
      if (this.touch) {
        this.selected = i;
        // v1.7.8 快速选卡直接提交；默认只预选，由底部按钮确认。
        if (quickPickEnabled()) return opt;
        this.tapped = opt;
        return null;
      }
      return opt;
    }
    return null;
  }

  /** 重掷：消耗 1 次，换一轮选项；返回是否成功 */
  private doReroll(): boolean {
    const w = this.world;
    if (!w || w.rewards.rerolls <= 0 || !this.onReroll) return false;
    w.rewards.rerolls--;
    w.rewards.rerollsUsed++;
    this.open(this.onReroll(), w);
    return true;
  }

  /** 卡角按钮：钉住（下次必出）/ 放逐（本局不再出，并从本轮移除） */
  private toggleCorner(mode: 'pin' | 'banish', i: number): void {
    const w = this.world;
    const opt = this.options[i];
    if (!w || !opt) return;
    if (mode === 'pin') {
      if (w.rewards.pinned?.key === opt.key) {
        w.rewards.pinned = null;
        w.rewards.pinnedFrom = null;
        return;
      }
      w.rewards.pinned = opt;
      w.rewards.pinnedFrom = w.boss;
      return;
    }
    w.banished.add(opt.key);
    w.banishPending = false;
    // E4 旧物置换：每局第一次放逐返信用点（不吃倍率）
    w.banishCount++;
    const e4 = w.base('E4');
    if (w.banishCount === 1 && e4 > 0) {
      w.baseBonus += 15 * e4;
      w.texts.add(w.player.x, w.player.y - 44, `旧物置换 +${15 * e4} 信用点`, '#ffd878', 13);
    }
    this.options.splice(i, 1);
    this.selected = Math.max(0, Math.min(this.selected, this.options.length - 1));
    this.tapped = null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, level: number): void {
    this.layout(w, h);
    const t = this.time;
    const fade = clamp(t / 0.3, 0, 1);

    // 底图：统一极暗底图 + 暗角
    drawScreenBackdrop(ctx, w, h, fade, ASSET.levelup);

    // 标题区：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    const tagY = Math.max(24, top - 94);
    const titleY = Math.max(66, top - 52);
    const ruleY = Math.max(92, top - 22);
    const tw = drawTag(ctx, `LV ${level}`, left, tagY, { size: TYPE.note, variant: 'outline', h: TAG_H, alpha: fade });
    drawText(ctx, '幸存者等级提升', left + tw + 12, tagY, {
      size: TYPE.note,
      weight: 600,
      spacing: 0.24,
      align: 'left',
      color: TOKENS.boneDim,
      alpha: fade,
    });
    drawText(ctx, '选择强化', left - 2, titleY, {
      size: TYPE.title,
      weight: 900,
      spacing: 0.14,
      align: 'left',
      color: TOKENS.bone,
      alpha: fade,
      shadow: true,
      glow: 'rgba(0,0,0,0.5)',
      glowBlur: 18,
    });
    drawRule(ctx, left, ruleY, right - left, rgba(TOKENS.bone, 0.22), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, ruleY - 1, 80, 3);
    ctx.restore();

    this.options.forEach((opt, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, opt, r, i);
    });
    // 卡角按钮：钉 / 封（统一 4px 斜切方牌 + drawText，热区保持 44×44）
    const mode = this.time > INPUT_DELAY ? this.cornerMode() : null;
    if (mode) {
      const pinnedKey = this.world?.rewards.pinned?.key ?? null;
      this.options.forEach((opt, i) => {
        const hit = this.cornerRects[i];
        if (!hit) return;
        const on = mode === 'pin' && pinnedKey === opt.key;
        const pressed = isPressed(hit);
        const vis: Rect = { x: hit.x + (hit.w - 30) / 2, y: hit.y + (hit.h - 30) / 2, w: 30, h: 30 };
        const variant = mode === 'banish' ? 'danger' : on ? 'primary' : 'secondary';
        drawEmberButton(ctx, vis, variant, fade, { cut: 4, pressed });
        drawText(ctx, mode === 'banish' ? '封' : '钉', vis.x + vis.w / 2, vis.y + vis.h / 2 + 1 + (pressed ? 1 : 0), {
          size: 13,
          weight: 800,
          align: 'center',
          color: mode === 'banish' ? TOKENS.alarm : on ? TOKENS.ink : TOKENS.signal,
          alpha: fade,
        });
      });
    }

    drawKeyRow(ctx, w >= 640 && !this.touch ? KEY_HINTS : [], right, top - 54, { size: TYPE.note, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });
    // 触屏：底部具名确认键（未选卡为 disabled 哑光禁用态无亮条；选卡后切 primary 琥珀实底）
    if (this.touch && this.confirmRect) {
      const c = this.confirmRect;
      const ready = this.tapped !== null;
      const label = ready ? `强化：${this.tapped?.title ?? ''}` : '先点选一张卡';
      // 没选卡时不画一个灰色禁用按钮（像坏了），改成一行提示文字
      if (!ready) {
        drawText(ctx, label, c.x + c.w / 2, c.y + c.h / 2 + 1, { size: 14, weight: 600, spacing: 0.08, align: 'center', color: TOKENS.steel, alpha: fade });
      } else drawActionButton(ctx, c, label, ready ? 'primary' : 'disabled', fade, {
        cut: ready ? 12 : 10,
        arrow: ready,
        size: 15,
        spacing: 0.14,
      });
    }
    // 重掷按钮
    if (this.rerollRect && this.canReroll()) {
      const r = this.rerollRect;
      const n = this.world?.rewards.rerolls ?? 0;
      drawActionButton(ctx, r, `↻ 重掷 ${n}`, 'secondary', fade, { cut: 8, size: 14, spacing: 0.08 });
    }
    // 封条提示
    if (this.cornerMode() === 'banish') {
      drawText(ctx, '封条：点一张卡右上角的「封」放逐它（这班不再出现）', w / 2, (this.rects[0]?.y ?? h / 2) - 8, { size: 12, weight: 600, spacing: 0.08, align: 'center', color: PALETTE.hp, alpha: fade });
    }
  }

  private drawCard(ctx: CanvasRenderingContext2D, opt: UpgradeOption, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.selected && this.time >= INPUT_DELAY && !(this.touch && this.tapped === null);
    const text = cardTextOf(opt, this.world);
    const q = text.q;
    const evolve = opt.kind === 'evolve';
    // 进化卡与强化金卡共用金色描边视觉，靠角标文字（进化 / 强化）区分
    const golden = evolve || opt.kind === 'boost';
    // 自下而上滑入；选中项再抬起一点
    const x = Math.round(r.x);
    const y = Math.round(r.y + (1 - k) * 28 - (active ? 8 : 0));
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);
    const narrow = cw < CARD_W - 40 || ch < CARD_H - 40;
    const { body, synergy, links } = text;

    // ── 底板：竖向渐变 + 选中时克制外发光（进化/金卡保留高一档爽感） ──
    ctx.save();
    ctx.globalAlpha = alpha;
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.97));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.97));
    ctx.fillStyle = grad;
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.fill();
    // 左侧品质色光柱（横版卡：从图标方向渐隐），让卡片有余烬"能量"感而不是素色块
    const beam = ctx.createLinearGradient(x, 0, x + Math.min(110, cw * 0.35), 0);
    beam.addColorStop(0, rgba(q.color, active ? 0.22 : 0.12));
    beam.addColorStop(1, rgba(q.color, 0));
    ctx.save();
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.clip();
    ctx.fillStyle = beam;
    ctx.fillRect(x, y, Math.min(110, cw * 0.35), ch);
    ctx.restore();
    // 右侧几颗静止小火星
    ctx.fillStyle = rgba(q.color, active ? 0.45 : 0.25);
    for (const [ex, ey, er] of [[0.82, 0.28, 1.8], [0.9, 0.6, 1.3], [0.74, 0.78, 1.1]] as const) {
      ctx.beginPath();
      ctx.arc(x + cw * ex, y + ch * ey, er, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = active || golden ? q.color : rgba('#ffffff', 0.1);
    ctx.lineWidth = active ? 1.5 : 1;
    roundPath(ctx, x, y, cw, ch, 12, 0.5);
    ctx.stroke();
    if (golden) {
      // 进化卡 / 强化金卡：常驻金色双描边，外圈呼吸闪烁
      ctx.globalAlpha = alpha * (0.45 + 0.35 * Math.sin(this.time * 4));
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 3, y - 3, cw + 6, ch + 6);
      ctx.globalAlpha = alpha;
    }
    // 顶部品质色条
    const barGrad = ctx.createLinearGradient(x, 0, x + cw, 0);
    barGrad.addColorStop(0, q.color);
    barGrad.addColorStop(1, rgba(q.color, 0.15));
    // 顶部品质色条：用圆角内的横向渐变条代替直角通栏
    ctx.save();
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.clip();
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, cw, 4);
    ctx.restore();
    // 选中时四角加取景框
    if (active) {
      const L = 14;
      const o = -7;
      ctx.fillStyle = q.color;
      for (const [cx, cy, sx, sy] of [
        [x + o, y + o, 1, 1],
        [x + cw - o, y + o, -1, 1],
        [x + o, y + ch - o, 1, -1],
        [x + cw - o, y + ch - o, -1, -1],
      ] as const) {
        ctx.fillRect(sx > 0 ? cx : cx - L, sy > 0 ? cy : cy - 2, L, 2);
        ctx.fillRect(sx > 0 ? cx : cx - 2, sy > 0 ? cy : cy - L, 2, L);
      }
    }
    ctx.restore();

    // ── 角标：按 opt.kind 严格判定实底（修复「补给」误变实底）；恢复、补给、挑战、普通被动一律描边 ──
    const solidTag =
      golden ||
      evolve ||
      opt.kind === 'weapon' ||
      (opt.kind === 'passive' && opt.rarity !== undefined);
    const tagW = drawTag(ctx, q.label, x + 16, y + 26, { size: TYPE.note, bg: q.color, variant: solidTag ? 'solid' : 'outline', h: TAG_H, alpha });
    // 武器卡：出处角标后补一枚「新武器」小标（描边，不占实底）
    if (q.extra) drawTag(ctx, q.extra, x + 16 + tagW + 6, y + 26, { size: TYPE.note, bg: q.color, variant: 'outline', h: TAG_H, alpha });
    if (!this.touch) drawKey(ctx, String(i + 1), x + cw - 16, y + 26, { align: 'right', alpha, size: TYPE.note });


    // ── 图标圆盘：品质色径向辉光 + 深色圆盘 + 细环 + 放大的几何图标 ──
    // 横版卡片（手机竖排）时图标放左侧、文字放右侧；竖版卡片时图标在上方居中
    const verticalCard = r.w > r.h * 1.25;
    // v1.7.10 矮卡先给标题和主行留位置，不再由底部受益行数决定图标大小。
    const portraitTitle = Math.min(narrow ? 178 : 204, ch - 58);
    const pr = verticalCard ? (ch < 135 ? 24 : ch < 190 ? 36 : 44) : Math.min(narrow ? 40 : 50, Math.max(16, (portraitTitle - 78) / 2));
    const iy = verticalCard ? y + ch / 2 : y + Math.min(narrow ? 104 : 122, portraitTitle - pr - 29);
    const cx = verticalCard ? x + 18 + pr : x + cw / 2;
    const tx = verticalCard ? x + 18 + pr * 2 + 14 : x + 18; // 文字区左边界
    const tw = verticalCard ? x + cw - 18 - tx : cw - 36; // 文字区宽度
    ctx.save();
    ctx.globalAlpha = alpha;
    const glowGrad = ctx.createRadialGradient(cx, iy, 4, cx, iy, pr * 2.2);
    const gA = active ? 0.75 : 0.4;
    glowGrad.addColorStop(0, rgba(opt.color, gA));
    glowGrad.addColorStop(0.45, rgba(opt.color, gA * 0.35));
    glowGrad.addColorStop(1, rgba(opt.color, 0));
    ctx.fillStyle = glowGrad;
    ctx.fillRect(cx - pr * 2.2, iy - pr * 2.2, pr * 4.4, pr * 4.4);
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(opt.color, active ? 0.9 : 0.5);
    ctx.lineWidth = active ? 2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.stroke();
    // 外圈：静止仪表刻度环（12 刻度点 + 细圆环，契合值班台终端；进化/金卡叠柔和脉冲外环保爽感）
    const ringR = pr + 6;
    ctx.strokeStyle = rgba(opt.color, active || golden ? 0.65 : 0.3);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, iy, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = rgba(opt.color, active || golden ? 0.85 : 0.42);
    for (let v = 0; v < 12; v++) {
      const a0 = (v / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a0) * ringR, iy + Math.sin(a0) * ringR, v % 3 === 0 ? 1.7 : 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (golden) {
      ctx.strokeStyle = rgba(q.color, 0.28 + 0.22 * Math.sin(this.time * 4));
      ctx.beginPath();
      ctx.arc(cx, iy, pr + 11, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (isItemCard(opt)) {
      // v1.2 道具图标：统一走 itemIcon（优先类别物件图 + 稀有度角标，图没加载好时回退几何图标）
      ctx.save();
      ctx.translate(cx, iy);
      itemIcon(ctx, opt.icon.slice(ITEM_KEY_PREFIX.length), pr * 1.7);
      ctx.restore();
    } else if (opt.art && drawItemArt(ctx, opt.art, cx, iy, pr * 1.7, opt.color, opt.rarity ?? 1)) {
      // v1.2.0 奖励卡（消耗品 / 挑战卡 / 被动道具）：物件图 + 稀有度角标；没加载好时落到下面的线框
    } else if (!drawIconArt(ctx, opt.icon, cx, iy, pr * 1.7)) drawUpgradeIcon(ctx, opt.icon, cx, iy, narrow ? 24 : 30, opt.color);
    ctx.restore();

    // ── 标题 + 等级 / 形态标签 ──
    // v1.3 武器卡的出处角标（「烬土 · 哨站班组打的」）比原来的「稀有 II」宽，右缘伸进标题区时，标题及其下各行整体下移 10px，不让角标压住名字
    const tagRight = x + 16 + tagW + (q.extra ? measureText(ctx, q.extra, { size: 11, weight: 800, spacing: 0.06, mono: false, align: 'left' }) + 11 + 6 : 0);
    const wideTag = verticalCard && tagRight > tx - 4;
    const titleY = y + (verticalCard ? (ch < 190 ? 44 : 54) : portraitTitle) + (wideTag ? 10 : 0);
    drawText(ctx, opt.title, tx, titleY, {
      size: TYPE.cardTitle,
      weight: 800,
      spacing: 0.1,
      align: 'left',
      color: TOKENS.bone,
      alpha,
      shadow: true,
    });
    if (opt.tag.startsWith('Lv')) {
      drawText(ctx, opt.tag.toUpperCase(), x + cw - 18, titleY + 1, { size: TYPE.note, mono: true, align: 'right', color: q.color, alpha });
      if (!evolve && golden) {
        drawText(ctx, '★ 双倍强化 ★', verticalCard ? x + cw - 18 : x + cw / 2, verticalCard ? titleY - 18 : titleY - 20, { size: TYPE.note, weight: 700, spacing: 0.24, color: q.color, alpha, align: verticalCard ? 'right' : 'center' });
      }
    } else if (evolve) {
      drawText(ctx, '超形态', x + cw - 18, titleY + 1, { size: TYPE.note, weight: 700, spacing: 0.2, align: 'right', color: q.color, alpha });
      drawText(ctx, '★ 武器觉醒 ★', verticalCard ? x + cw - 18 : x + cw / 2, verticalCard ? titleY - 20 : titleY - 20, { size: TYPE.note, weight: 700, spacing: 0.24, color: q.color, alpha, align: verticalCard ? 'right' : 'center' });
    }
    // v1.7.10 主行紧跟名字；宽度不足先收字号，长挑战保留两端的数值，不加省略号。
    const compact = verticalCard && ch < 190;
    const mainY = titleY + (compact ? 22 : 28);
    let headlineExtra = 0;
    if (text.headline) {
      const style = fitTextStyle(ctx, text.headline, tw, { size: compact ? 16 : 17, weight: 800, align: 'left', color: TOKENS.signal, alpha }, TYPE.body);
      const mw = measureText(ctx, text.headline, style);
      // 放不下就在标点处折成两行，不横向压扁、不截断
      const lines = mw > tw ? breakHeadline(text.headline, ctx, style, tw) : [text.headline];
      ctx.save();
      ctx.translate(tx, mainY);
      lines.forEach((line, i) => drawText(ctx, line, 0, i * style.size * 1.3, style));
      ctx.restore();
      headlineExtra = (lines.length - 1) * style.size * 1.3;
    }
    const ruleY = (text.headline ? mainY + (compact ? 10 : 14) : titleY + 22) + headlineExtra;
    drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);

    // 副文案共用剩余高度：先列其余变化，再放提示、受益对象和风味。空底行不占位。
    const bodySize = compact ? TYPE.note : TYPE.body;
    const lh = compact ? 15 : 19;
    const firstLineY = ruleY + (compact ? 10 : 16);
    const bottom = y + ch - 12;
    const rows = Math.max(0, Math.floor((bottom - firstLineY) / lh) + 1);
    // v1.7.10 底部的受益对象和协同提示必须留出位置，正文最多占到它们上面一行；风味文字优先级最低，可以被挤掉
    const reserveFoot = Math.min(rows, Number(!!text.benefit) + Number(!![synergy && `协同`, links && `联动`].filter(Boolean).length));
    // 选卡条件（如「部分需要…」）排在正文最前，不会被说明文字挤掉；其余正文用剩下的行数
    const needText = text.need ?? '';
    const bodyRest = needText && body.startsWith(needText) ? body.slice(needText.length).replace(/^\s*·\s*/, '') : body;
    const needLines = needText ? wrapSegments(ctx, needText, tw, bodySize).slice(0, rows > 0 ? Math.min(2, Math.max(1, rows - reserveFoot)) : 0) : [];
    const lines = [
      ...needLines,
      ...(bodyRest ? wrapSegments(ctx, bodyRest, tw, bodySize).slice(0, Math.max(0, Math.min(5, rows - reserveFoot) - needLines.length)) : []),
    ];
    lines.forEach((line, li) => {
      drawText(ctx, line, tx, firstLineY + li * lh, { size: bodySize, align: 'left', color: TOKENS.boneDim, alpha });
    });
    const nextY = firstLineY + lines.length * lh;
    let footY = bottom;
    const foot = (s: string | undefined, color: string) => {
      if (!s || footY < nextY) return;
      const style = fitTextStyle(ctx, s, tw, { size: TYPE.note, weight: 600, align: 'left', color, alpha }, 11);
      drawText(ctx, ellipsize(ctx, s, tw, style), tx, footY, style);
      footY -= lh;
    };
    const hint = [synergy && `协同 → ${synergy}`, links && `联动 → ${links}`].filter(Boolean).join(' · ');
    // v1.7.10 受益对象比协同提示重要，先占最下面一行
    foot(text.benefit, TOKENS.boneDim);
    foot(hint, TOKENS.steel);
    if (active) foot(text.flavor, TOKENS.steel);
  }

  /**
   * 卡片排列：宽屏横向居中；手机竖屏（w < 640）竖排全宽卡片（左右 PAGE_SIDE=14 与全站齐平）。
   */
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.options.length);
    // v1.7.8 快速模式不生成确认键，绘制与命中都由 confirmRect 控制。
    const needsConfirm = this.touch && !quickPickEnabled();
    if (w < 640) {
      const gap = 10;
      const side = PAGE_SIDE;
      const cw = w - side * 2;
      const barY = h - 50 - 14;
      const topMin = 114;
      const ch = Math.max(108, Math.min(160, Math.floor((barY - topMin - 16 - gap * (n - 1)) / n)));
      const total = ch * n + gap * (n - 1);
      const y0 = Math.max(topMin, Math.round(topMin + (barY - 16 - topMin - total) / 2));
      this.rects = this.options.map((_, i) => ({ x: side, y: y0 + i * (ch + gap), w: cw, h: ch }));
      const hasReroll = this.canReroll();
      this.confirmRect = needsConfirm ? { x: side + (hasReroll ? 104 : 0), y: barY, w: hasReroll ? cw - 104 : cw, h: 50 } : null;
      this.rerollRect = hasReroll ? { x: side, y: barY, w: 96, h: 50 } : null;
      this.cornerRects = this.rects.map((r) => ({ x: r.x + r.w - 48, y: r.y + 2, w: MIN_TOUCH, h: MIN_TOUCH }));
      return;
    }
    const sidePad = 40;
    const cw = Math.min(CARD_W, (w - sidePad * 2 - CARD_GAP * (n - 1)) / n);
    const ch = Math.min(CARD_H, Math.max(260, h - 130 - 36));
    const total = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - total) / 2;
    const y = Math.max(124, (h - ch) / 2 + 26);
    this.rects = this.options.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: ch }));
    this.confirmRect = needsConfirm ? { x: w - 280, y: h - 70, w: 260, h: 50 } : null;
    this.rerollRect = this.canReroll() ? { x: w - 280, y: h - 132, w: 128, h: 50 } : null;
    this.cornerRects = this.rects.map((r) => ({ x: r.x + r.w - 48, y: r.y + 4, w: MIN_TOUCH, h: MIN_TOUCH }));
  }
}
