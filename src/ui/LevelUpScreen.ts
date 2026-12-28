import { reducedMotion } from '../render/motion';
import { cardBenefit, combinationEffects } from '../systems/CardBenefit';
import { ACT_NAMES } from '../systems/Levels';
import { isSplitMissile, SPLIT_MISSILE_TEXT } from '../weapons/catalog/describe';
import { ORBIT_PRIME, ORBIT_STATS } from '../weapons/OrbitBlades';
import { RARITY_NAME, RARITY_COLOR, REWARD_BY_ID } from '../systems/Rewards';
import { clamp, easeOutCubic } from '../game/math';
import { ASSET } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input, PointerPoint } from '../systems/Input';
import type { UpgradeOption } from '../systems/Upgrades';
import { CATALOG_MAP, weaponOriginOf, weaponRarity } from '../weapons/registry';
import { drawItemArt, itemIcon, ITEM_BY_ID } from '../systems/Items';
import { ITEM_KEY_PREFIX, banishUpgrade, canPin, isItemCard, markedKey, togglePin } from '../systems/Upgrades';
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
  toggleQuickPick,
  tagSize,
  TAG_H,
  TYPE,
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
// v1.8.0：角标是矩形，整次手势的两个边界点都在框内，才算没有移开。
function stayedInside(rect: Rect, point: PointerPoint): boolean {
  const { bounds } = point;
  return bounds ? contains(rect, bounds.min) && contains(rect, bounds.max) : contains(rect, point);
}
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;
/** 协同提示在简介中的分隔标记（与 Upgrades.withSynergyHint 约定一致） */
const SYNERGY_MARK = '⚡ 协同 → ';

// v1.8.0：窄屏与普通页头都说明下一手的条件和退还规则。
const PIN_HINT = '钉卡下次可选才出，失效退还';
const PICK_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
  ['Digit4', 'Numpad4'],
];

/** 标题行右侧的操作提示 */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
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

/** 目录武器稀有度字符串 → 1～5 */
const RARITY_OF: Readonly<Record<string, 1 | 2 | 3 | 4 | 5>> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

/** 由升级项推导品质（纯展示用）：进化 / 强化金卡 > 新武器 > 武器强化 > 被动 > 恢复 */
function qualityOf(opt: UpgradeOption): Quality {
  switch (opt.kind) {
    case 'evolve':
      return { label: '武器进化', color: PALETTE.gold };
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
        if (origin) return lv ? { label: origin, color: RARITY_COLOR[lv], extra: opt.tag === '新武器' ? `新武器 · ${RARITY_NAME[lv]}` : RARITY_NAME[lv] } : { label: origin, color: TOKENS.signal, extra: opt.tag === '新武器' ? '新武器' : undefined };
        if (lv) return opt.tag === '新武器' ? { label: `新武器 · ${RARITY_NAME[lv]}`, color: RARITY_COLOR[lv] } : { label: RARITY_NAME[lv], color: RARITY_COLOR[lv] };
      }
      return opt.tag === '新武器' ? { label: '新武器', color: TOKENS.signal } : { label: '武器强化', color: TOKENS.bone };
    case 'passive':
      // v1.8.0：品质只有中文，升级前后等级另外排，避免和道具等级混淆。
      if (isItemCard(opt)) {
        return opt.rarity ? { label: `道具 · ${RARITY_NAME[opt.rarity]}`, color: RARITY_COLOR[opt.rarity] } : { label: '道具', color: opt.color };
      }
      return opt.rarity ? { label: `被动 · ${RARITY_NAME[opt.rarity]}`, color: RARITY_COLOR[opt.rarity] } : { label: '被动', color: '#7fd8f0' };
    case 'supply':
      return { label: '补给', color: opt.color };
    case 'pact':
      return { label: '挑战', color: PALETTE.hp };
  }
}

/** 联动提示前缀（Upgrades.withSynergyHint 追加在简介末尾） */
const LINK_MARK = '联动 → ';

/** 卡面上只取决于这张卡本身的文字：每手按卡缓存，不再每帧重拼 */
interface CardText {
  q: Quality;
  /** v1.7.10 标题下面先回答「拿了有什么不同」。 */
  headline: string;
  body: string;
  synergy: string | null;
  links: string | null;
  benefit: string;
  slots?: string;
  hints?: string[];
  shortHints?: string[];
  /** 选卡条件（部分需要、尚无适用武器以外的条件），卡面上单独成行 */
  need?: string;
  // v1.8.0：这些副行必须完整显示，包括写在次要属性里的生效条件。
  required: string[];
  flavor?: string;
}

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
  if (/片数|飞弹数|炮台数|随从数|圈数|投掷数|镖数|数量|弹数|弹丸数|投射物数|连发|齐射|连跳|弹射|分裂|(?:多打|额外).{0,4}[发枚个只]|[×x]\s*\d|\d+\s*[枚发]/.test(s)) return 3;
  if (/新增|解锁|获得|穿透|贯穿|追踪|爆炸|召唤|回旋|灼烧|冰缓/.test(s)) return 2;
  if (/冷却|间隔|每\s*[\d.]+\s*(?:秒|s)/i.test(s)) return 1;
  return 0;
}

function keyChange(parts: string[]): string {
  const score = (s: string) => (/→|[+＋−-]\s*\d|新增|解锁|额外|增加|减少/.test(s) ? 8 : 0) + mechanicRank(s);
  return parts.reduce((best, s) => !best || score(s) > score(best) ? s : best, '');
}

// v1.8.0：先在自然停顿处折，再按实测宽度续行。数字、百分数尽量完整，长句不丢尾巴。
export function breakHeadline(s: string, ctx: CanvasRenderingContext2D, style: TextStyle, width: number, natural = true): string[] {
  const fits = (part: string) => measureText(ctx, part, style) <= width;
  if (fits(s)) return [s];
  const tokens = s.match(/(?:经验石|经验|下一轮|纪念币|张卡|[+−×-]?\d+(?:\.\d+)?(?:%|s)?|.)[，、；。！？：）]*/gu) ?? [];
  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    if (line && !fits(line + token)) {
      const cut = Math.max(...[...'，、；。／/'].map(c => line.lastIndexOf(c))) + 1;
      if (natural && cut >= line.length / 2 && fits(line.slice(cut) + token)) {
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      } else {
        lines.push(line);
        line = '';
      }
    }
    if (fits(token)) line += token;
    else for (const ch of token) {
      if (line && !fits(line + ch)) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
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

// v1.8.0：补给也先讲能拿到什么。时长和门槛取奖励表，票根等沿用发牌时的完整说明。
function supplyText(opt: UpgradeOption, description: string) {
  const reward = REWARD_BY_ID.get(opt.key.slice('reward:'.length));
  const args = reward?.args;
  if (reward?.op === 'tempSummon' && args) return { headline: `帮手助战 ${args[0]} 秒`, body: '不占武器格' };
  if (reward?.op === 'healOnLow' && args) {
    const body = `生命首次低于 ${(args[1] ?? 0) * 100}% 时触发`;
    return { headline: `${args[0]} 秒内低血回 ${args[2]}`, body, required: [body] };
  }
  if (reward?.op === 'banishOne') return { headline: '下次升级可封 1 张卡', body: '点「封」再确认，本局不再抽到它' };
  return { headline: description, body: '' };
}

// v1.8.0：手写武器本来就按属性比较，只统一环刃的叫法，并补齐不变的片数。
function weaponParts(opt: UpgradeOption, description: string): string[] {
  const parts = statParts(description);
  if (opt.kind === 'evolve' && opt.icon === 'orbit_prime') {
    const count = ORBIT_STATS.count.at(-1)!;
    const rest = parts.filter(s => !s.includes('刃数'));
    return [`片数 ${count} → ${count + ORBIT_PRIME.extraCount}`, `单片伤害 ${ORBIT_STATS.damage.at(-1)}`, ...rest];
  }
  if (opt.icon !== 'orbit') return parts;
  if (opt.fromLevel && !parts.some(s => s.startsWith('刃数 '))) {
    parts.unshift(`片数 ${ORBIT_STATS.count[opt.fromLevel - 1]}`);
  }
  return parts.map(s => s.replace(/^刃数 /, '片数 ').replace(/^伤害 /, '单片伤害 '));
}

export function cardTextOf(opt: UpgradeOption, world: World | null): CardText {
  // v1.8.0：禁疗时仅存的甘露可以选，但不能再标主角当前受益。
  const snapshot = world && !opt.healBlocked ? cardBenefit(opt, world) : null;
  const t: CardText = {
    q: qualityOf(opt), ...splitSynergy(opt.description), headline: '', required: [],
    need: snapshot?.inactive ? snapshot.line.split('｜')[0] : opt.needs,
    benefit: snapshot?.target ? `当前受益：${snapshot.target}` : '',
  };
  const facts = (snapshot?.changes ?? []).flatMap(statParts);
  if (opt.kind === 'pact') {
    t.headline = pactLine(t.body);
    t.body = '';
  } else if (opt.kind === 'supply' || opt.kind === 'heal') {
    Object.assign(t, supplyText(opt, t.body));
  } else if (opt.tag === '新武器') {
    t.slots = snapshot?.slots;
    Object.assign(t, combinationEffects(opt.icon, t.synergy, t.links, world?.player.healBlocked));
    // v1.8.0：新环刃也展示一圈几片、每片多少伤害，保留原有出手方式和半径。
    const spec = CATALOG_MAP.get(opt.icon);
    const orbit = opt.icon === 'orbit' ? ORBIT_STATS : spec?.archetype === 'orbit' ? spec.stats : null;
    if (orbit) {
      t.headline = `片数 ${orbit.count[0]}，单片伤害 ${Math.round(orbit.damage[0]!)}`;
      t.body = t.body.replace(/每圈 \d+ 片 · /, '');
      // v1.8.0：两条轨道的区别和特殊追击机制都要给窄卡预留整句。
      if (opt.icon === 'g_orbit_01') t.required.push(t.body);
    } else {
      t.headline = newWeaponLine(t.body, facts);
      if (t.headline && t.body.startsWith(t.headline)) t.body = t.body.slice(t.headline.length).replace(/^[\s。．.，,·、；;]+/, '');
    }
  } else if (isItemCard(opt)) {
    const def = ITEM_BY_ID.get(opt.key.slice(ITEM_KEY_PREFIX.length));
    if (def) {
      // v1.8.0：先完整列出现在生效的属性，再逐条给出条件，风味句让位。
      const waiting = snapshot?.waiting ?? [];
      const changes = [...facts, ...waiting];
      t.headline = changes.shift() ?? def.desc;
      // v1.8.0：已有选后快照时只显示它的条件，不能再把抽牌时缺的暴击来源补回去。
      if (snapshot) t.need = undefined;
      if (waiting.length) {
        if (facts.length) t.headline = '现在' + t.headline;
        t.benefit = '';
      }
      t.required.push(...changes);
      t.body = [...changes, waiting.length ? '' : def.fieldUse].filter(Boolean).join(' · ');
      t.q.label += ` · ${actName(def.homeAct) || '通用'}`;
      t.flavor = def.flavor;
    }
  } else {
    const parts = weaponParts(opt, t.body);
    const main = keyChange(facts.length ? facts : parts);
    t.headline = main.replace(/\s*→\s*/g, ' → ');
    const details = [...new Set([...facts, ...parts])].filter(s => s !== main);
    t.required.push(...details.filter(s => /^(片数|单片伤害|外圈半径) /.test(s)));
    t.body = details.join(' · ');
  }
  // v1.8.0：禁疗用玩家实际的治疗开关。即时药贴沿用奖励判定，限时急救钟不承诺解约后必回。
  if (world?.player.healBlocked && opt.key === 'reward:U04') {
    // v1.8.0：空投按落地时的禁疗状态回血，经验和盾照常结算。
    const [hp, xp, shield] = REWARD_BY_ID.get('U04')!.args;
    const when = world.base('E2') ? '脚下落箱' : opt.description.split('：')[0];
    t.headline = `${when}，得 ${xp} 经验、临时盾 ${shield}`;
    t.need = `落箱时没禁疗才回 ${hp} 生命`;
    t.benefit = '';
  }
  if (world?.player.healBlocked && ['passive:regen','reward:P22','reward:U13','reward:U06'].includes(opt.key)) {
    t.benefit = '';
    t.need = opt.key === 'reward:U13' ? '禁疗中不触发' : opt.key === 'reward:U06' ? '禁疗中，不能用' : '禁疗结束后生效';
  }
  if (isSplitMissile(opt.icon)) t.required.push(SPLIT_MISSILE_TEXT);
  if (t.need) t.required.unshift(t.need);
  if (t.need && !t.body.includes(t.need)) t.body = [t.need, t.body].filter(Boolean).join(' · ');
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

// v1.8.0：用主行和必须读完整的属性段反算高度。菜单字号固定，每张卡只缓存最近一套尺寸。
const CARD_LAYOUT = new WeakMap<CardText, ReturnType<typeof measureCard>>();

function measureCard(ctx: CanvasRenderingContext2D, text: CardText, title: string, cw: number, ch: number, corner: boolean) {
  const compact = cw < CARD_W - 40 || ch < CARD_H - 40;
  const wideCard = cw >= 265 && ch < 210;
  const padding = cw < 180 ? (text.slots ? 5 : 8) : compact ? 12 : 16;
  const normalTop = wideCard && ch < 145 ? 42 : corner ? 58 : compact ? 45 : 56;
  const normalGap = compact ? 21 : 28;
  const secondary = text.body.split(' · ').filter(s => s && !text.required.includes(s));
  // v1.8.0：角键、标题、主行、条件、内轨和裂弹、组合效果、格数必须完整。圆盘、角标、简介只用余量。
  const column = (radius: number, mode: 'normal' | 'tight' | 'beside' | 'packed' = 'normal', size = compact ? 16 : 17, pad = padding) => {
    const tight = mode !== 'normal';
    const packed = mode === 'packed';
    // v1.8.0：最矮的四选一遇到长说明和组合时，标题下最多要排八行。
    const snug = packed && !!text.hints?.length;
    const beside = mode === 'beside' || packed;
    const inset = radius ? radius * 2 + 22 : 0;
    const tw = cw - 2 * pad - inset;
    const cornerBottom = corner ? MIN_TOUCH + 4 : 0;
    const sideW = tw - (corner ? MIN_TOUCH + 8 - pad : 0);
    const titleTop = snug ? 8 : packed ? 9 : beside ? 12 : tight ? (corner ? 26 : 21) : normalTop;
    const titleW = titleTop < cornerBottom ? sideW : tw;
    let titleStyle = fitTextStyle(ctx, title, titleW, {
      size: packed && text.slots ? 12 : cw < 180 ? 16 : TYPE.cardTitle, weight: 800, spacing: 0.05, align: 'left', color: TOKENS.bone, shadow: true,
    }, tight ? 12 : 10.5);
    // v1.8.0：紧凑标题先收字距，再缩半号试排。仍需换行时，正文从末行投影下方开始。
    if (tight && measureText(ctx, title, titleStyle) > titleW) {
      titleStyle = fitTextStyle(ctx, title, titleW, { ...titleStyle, spacing: 0 }, 11);
    }
    const titles = breakHeadline(title, ctx, titleStyle, titleW);
    const titleLineH = titleStyle.size + 2;
    const titleBottom = titleTop + (titles.length - 1) * titleLineH + titleStyle.size / 2 + 1;
    const style = fitTextStyle(ctx, text.headline, tw, {
      size, weight: 800, align: 'left', color: TOKENS.signal,
    }, Math.min(size, TYPE.body));
    const dense = packed || (tight && ch < 108);
    const tightTop = !corner ? 42 : dense ? 55 : 57;
    // v1.8.0：六行效果下仍要留出格数行，紧排时收掉标题下方多余间隔。
    const preferred = packed && text.slots ? 22 : beside ? 28 : tight ? tightTop : titleTop + normalGap;
    const mainTop = Math.max(preferred, Math.ceil(titleBottom + 1 + style.size / 2));
    // v1.8.0：按每段实际起点计算有几行挨着角键。越过角键下沿后，正文和条件都能用整行。
    const wrapAt = (s: string, font: TextStyle, top: number, step: number) => {
      const count = Math.ceil((cornerBottom + font.size / 2 - top) / step);
      if (count <= 0) return breakHeadline(s, ctx, font, tw, !tight);
      const rows = breakHeadline(s, ctx, font, sideW, !tight);
      if (rows.length > count) {
        const rest = rows.splice(count).join('');
        rows.push(...breakHeadline(rest, ctx, font, tw, !tight));
      }
      return rows;
    };
    const packedStep = snug ? 10.5 : 12;
    const lineH = packed ? packedStep : beside ? 13 : style.size * (tight ? 1.12 : 1.22);
    const lines = wrapAt(text.headline, style, mainTop, lineH);
    const bodySize = snug ? 10.5 : dense ? 11 : compact ? TYPE.note : TYPE.body;
    const wrap = (s: string) => breakHeadline(s, ctx, { size: bodySize }, tw, !tight);
    const lh = packed ? packedStep : dense ? 12.5 : tight ? 14 : compact ? 15 : 19;
    const bodyGap = packed ? packedStep : dense ? 13 : tight ? 16 : compact ? 20 : 30;
    const lastY = mainTop + (lines.length - 1) * lineH;
    const required: string[] = [];
    for (const s of text.required) required.push(...wrapAt(s, { size: bodySize }, lastY + bodyGap + required.length * lh, lh));
    const tail = required.length ? bodyGap + (required.length - 1) * lh : 0;
    const bottom = ch - (snug ? 6 : packed ? 7 : tight ? 9 : 12);
    // v1.8.0：角键下方先排完整触发句，再合行、合并同类效果。不能按剩余行数跳过整组联动。
    const fullTop = Math.max(lastY + bodyGap + required.length * lh, cornerBottom + bodySize / 2);
    const groups = text.hints ?? [];
    let hints = groups.flatMap(wrap);
    let inlineSlots = false;
    if (beside && text.slots && groups.length && fullTop + hints.length * lh > bottom) {
      const variants = [groups.join(' · ')];
      if (snug && text.shortHints) {
        const short = text.shortHints.join(' · ');
        variants.push(short);
        if (pad < padding) {
          variants.push(short.replaceAll('、', ' '));
          // 协同叠加多联动在极矮卡仍溢出一行时，省去前置“配武器名 · ”，保留全部数值与联动效果
          const concise = short.replace(/配[^·]+·\s*/g, '');
          if (concise !== short) variants.push(concise.replaceAll('、', ' '));
        }
      }
      for (const phrase of variants) {
        hints = breakHeadline(phrase, ctx, { size: bodySize }, tw);
        if (fullTop + hints.length * lh <= bottom) break;
        // 仅差一行时，末句与右对齐的格数共用底行。按实际字重测宽，两者间留出空隙。
        if (pad < padding && fullTop + (hints.length - 1) * lh <= bottom &&
          measureText(ctx, hints.at(-1)!, { size: bodySize }) + 8 +
          measureText(ctx, text.slots, { size: bodySize, weight: 600 }) <= tw) {
          inlineSlots = true;
          break;
        }
      }
    }
    const reserve = text.slots ? hints.length + Number(!inlineSlots) : Number(!!text.benefit);
    const foot = text.slots ? fullTop - lastY + (reserve - 1) * lh : tail;
    const free = bottom - lastY - foot;
    return { pad, inset, tw, style, lines, required, hints, inlineSlots, reserve, fullTop, wrap, bodySize, lh, lineH, bodyGap, titleTop, titleW, titleStyle, titles,
      titleLineH, mainTop, bottom, free, tight };
  };

  let pr = wideCard ? ch < 135 ? 23 : 33 : 0;
  let col = column(pr);
  if (pr && col.free < 0) {
    pr = 0;
    col = column(0);
  }
  // 放不下先收回圆盘和上下留白，再把标题移到角标旁。最后才缩小主行字号，保留整句。
  if (col.free < 0) {
    for (let size = TYPE.body; size >= 11; size -= 0.5) {
      col = column(0, 'tight', size);
      if (col.free >= 0) break;
    }
  }
  if (col.free < 0) col = column(0, 'beside', 11);
  // v1.8.0：双行标题仍挤不下时再收紧上下留白和行距，保留字号及完整的 44 像素触区。
  if (col.free < 0) col = column(0, 'packed', text.slots ? 10.5 : 11);
  // v1.8.0：最窄的多联动卡再收两侧留白，主行和效果一起重排，角键保持原尺寸。
  if (col.free < 0 && text.slots && col.hints.length) col = column(0, 'packed', 10.5, cw < 180 ? 3 : 8);
  // v1.9：双词条高叠加道具在极矮屏兜底微调底距，保证「当前受益：…」不被挤掉
  if (col.free < 0 && !!text.benefit && !text.slots) col = { ...col, bottom: Math.min(ch - 2, col.bottom + 5) };
  let shift = 0;
  if (!wideCard && !col.tight) {
    const room = col.free - (compact ? 64 : 88);
    if (room >= 50) {
      pr = Math.min(compact ? 32 : 50, Math.floor((room - 18) / 2));
      shift = pr * 2 + (compact ? 18 : 42);
    }
  }
  const { wrap, ...metrics } = col;
  const details = secondary.map(wrap);
  return { cw, ch, corner, compact, wideCard, pr, shift, details, ...metrics };
}

/**
 * 升级选卡界面（v0.7.1 重做）：AI 概念图底 + 大卡片（图标辉光圆盘 / 品质色描边 / 选中取景框）、
 * 1/2/3/4、←→ + Enter 或点击选择。
 */
export class LevelUpScreen {
  private options: UpgradeOption[] = [];
  // v1.8.0：条件和格数取本手快照。连升或重掷复用同一卡对象也重新读取。
  private readonly cardTexts = new Map<UpgradeOption, CardText>();
  private rects: Rect[] = [];
  private time = 0;
  /** 触屏设备：不画数字键帽（手机上没有 1/2/3/4 键） */
  private touch = false;

  // v1.8.0：触摸、鼠标和外接键盘共享同一张预选卡。桌面初始聚焦第一张，触屏初始无焦点。
  private tapped: UpgradeOption | null = null;
  private get selected(): number {
    return this.tapped ? this.options.indexOf(this.tapped) : this.touch ? -1 : 0;
  }
  /** 底部确认键（触屏） */
  private confirmRect: Rect | null = null;
  /** 当前世界（重掷次数 / 钉卡 / 封条都读它的 rewards） */
  private world: World | null = null;
  /** 重掷回调：返回新一轮选项（main.ts 设置为 rollUpgrades(world)） */
  onReroll: (() => UpgradeOption[]) | null = null;
  private rerollRect: Rect | null = null;
  /** 每张卡右上角的小按钮：钉（灰烬书签 P24）或 封（封条 U02） */
  private cornerRects: (Rect | null)[] = [];

  // v1.8.0：教程和快速选卡是两项独立状态。存储被禁时，同一页面仍只提示一次。
  private first = false;
  private seen = false;
  private previewRect: Rect | null = null;
  private sealing: UpgradeOption | null = null;
  private cancelledSealTap = false;

  private firstVisit(): boolean {
    if (this.seen) return false;
    try { return localStorage.getItem('ember.levelUpSeen') !== '1'; }
    catch { return true; }
  }

  private rememberVisit(): void {
    this.seen = true;
    try { localStorage.setItem('ember.levelUpSeen', '1'); }
    catch { /* 仅记在当前页面，刷新后可再看提示。 */ }
  }

  open(options: UpgradeOption[], world?: World | null): void {
    this.first = this.firstVisit();
    if (world !== undefined) this.world = world;
    this.replaceHand(options);
  }

  // v1.8.0：重掷和失效重发仍是同一次决策，保留首次提示和开关，只重置这手牌的交互。
  replaceHand(options: UpgradeOption[], keepReady = false): void {
    this.cancelledSealTap = false;
    this.sealing = null;
    this.cardTexts.clear();
    this.options = options;
    // 重掷后不重新触发 600ms 首次弹窗触控防误触锁死，保留灵敏键盘与触控响应
    this.time = keepReady ? Math.max(this.time, INPUT_DELAY) : 0;
    this.tapped = null;
  }

  // v1.8.0：退出选卡时释放本局的回调、世界和卡对象。保留本页已看过提示的记录。
  reset(): void {
    this.onReroll = null;
    this.world = null;
    this.replaceHand([]);
    this.rects = [];
    this.cornerRects = [];
    this.confirmRect = this.rerollRect = null;
    this.previewRect = null;
    this.first = false;
  }

  /** 当前是「钉卡」还是「放逐」模式（两者互斥） */
  private cornerMode(): 'pin' | 'banish' | null {
    const w = this.world;
    if (!w) return null;
    if (w.banishPending && this.options.length > 1) return 'banish';
    if (canPin(w)) return 'pin';
    return null;
  }
  private canReroll(): boolean {
    return !!this.world && this.world.rewards.rerolls > 0 && !!this.onReroll;
  }

  update(dt: number, input: Input, w: number, h: number): UpgradeOption | null {
    this.time += dt;
    // v1.8.0：外接键盘的提示计时不能让触屏上的确认键突然消失。
    this.touch = input.isTouch || !input.showKeyHints;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      // 物理键盘操作不受触屏抬手防误触窗影响；触控/鼠标点击仍拦截防误触
      if (!input.isTouch && input.showKeyHints) {
        const nKeys = this.options.length;
        if (nKeys > 0) {
          for (let i = 0; i < nKeys; i++) {
            const keys = PICK_KEYS[i];
            if (keys && input.pressedAny(...keys)) return this.options[i] ?? null;
          }
        }
      } else {
        input.consumeClick();
      }
      return null;
    }
    const n = this.options.length;
    if (n === 0) return null;

    if (this.first && !this.seen) this.rememberVisit();
    // v1.8.0：封条只认本手、同一张卡的第二次点击。滑出、失焦、切换操作或重新发牌都撤销。
    const armed = this.sealing && this.cornerRects[this.options.indexOf(this.sealing)];
    const down = input.pointerDown;
    const pointer = down ?? (input.mouseMoved ? input.mouse : null);
    if (input.pointerCancelled) this.cancelledSealTap = false;
    if (!armed || this.cornerMode() !== 'banish' || input.pointerCancelled
      || input.pressedAny('ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyR', 'Escape')) {
      this.sealing = null;
    } else if (pointer && !stayedInside(armed, pointer)) {
      this.sealing = null;
      // 触屏在抬手时才派发点击，取消和点击可能在不同帧。
      this.cancelledSealTap = this.touch && !!down;
    }

    if (input.mouseMoved && !this.touch) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.tapped = this.options[i]!;
    }
    const move = Number(input.pressedAny('ArrowRight', 'KeyD')) - Number(input.pressedAny('ArrowLeft', 'KeyA'));
    if (move) this.tapped = this.options[(Math.max(0, this.selected) + move + n) % n]!;

    for (let i = 0; i < n; i++) {
      const keys = PICK_KEYS[i];
      if (keys && input.pressedAny(...keys)) return this.options[i] ?? null;
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) {
      if (this.selected >= 0) return this.options[this.selected]!;
      this.tapped = this.options[0]!;
      return null;
    }
    if (input.pressedAny('KeyR') && this.canReroll()) {
      this.doReroll();
      return null;
    }
    const click = input.consumeClick();
    if (click) {
      const pending = this.sealing;
      const cancelPick = pending || this.cancelledSealTap;
      this.cancelledSealTap = false;
      this.sealing = null;
      if (this.previewRect && contains(this.previewRect, click)) {
        toggleQuickPick();
        this.tapped = null;
        return null;
      }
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
          // v1.8.0：跨帧时提示可能已撤销，仍要核对出队的整次手势，不能把滑回当成第一次点封。
          const hit = this.cornerRects[ci];
          if (mode === 'banish' && input.isTouch && hit && !stayedInside(hit, click.bounds ? click : input.mouse ?? click)) return null;
          const opt = this.options[ci];
          if (mode === 'banish' && opt && pending !== opt) this.sealing = opt;
          else this.toggleCorner(mode, ci);
          return null;
        }
      }
      // v1.8.0：确认封条时点旁边只取消，不把这次点击穿透成快速选卡。
      if (cancelPick) return null;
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
        // v1.7.8 快速选卡直接提交；默认只预选，由底部按钮确认。
        if (quickPickEnabled()) return opt;
        this.tapped = opt;
        return null;
      }
      return opt;
    }
    return null;
  }

  // v1.8.0：拿到新候选才扣重掷次数，失败时保留原手牌和预选。
  private doReroll(): void {
    const w = this.world;
    if (!w || w.ended || w.rewards.rerolls <= 0 || !this.onReroll) return;
    const options = this.onReroll();
    if (!options.length) return;
    w.rewards.rerolls--;
    w.rewards.rerollsUsed++;
    this.replaceHand(options, true);
  }

  // v1.8.0：角标只暂选书签，确认别的卡时才占用机会。放逐同步撤销书签。
  private toggleCorner(mode: 'pin' | 'banish', i: number): void {
    const w = this.world;
    const opt = this.options[i];
    if (!w || !opt || this.cornerMode() !== mode) return;
    if (mode === 'pin') {
      togglePin(w, opt.key);
      return;
    }
    if (!banishUpgrade(w, opt.key)) return;
    // E4 旧物置换：每局第一次放逐返信用点（不吃倍率）
    w.banishCount++;
    const e4 = w.base('E4');
    if (w.banishCount === 1 && e4 > 0) {
      w.baseBonus += 15 * e4;
      w.texts.add(w.player.x, w.player.y - 44, `旧物置换 +${15 * e4} 信用点`, '#ffd878', 13);
    }
    const index = this.selected;
    this.options.splice(i, 1);
    this.tapped = this.touch ? null : this.options[Math.min(index, this.options.length - 1)] ?? null;
  }

  // v1.8.0：首次把暂停原因和点击后果一起写清楚，预览模式只提示确认，不承诺点卡立即生效。
  private drawHeader(ctx: CanvasRenderingContext2D, w: number, h: number, level: number, fade: number): void {
    const short = w > h && h < 520;
    const left = short ? PAGE_SIDE : this.rects[0]?.x ?? PAGE_SIDE;
    const right = w - left;
    const top = this.rects[0]?.y ?? 110;
    // v1.8.0：窄而矮的窗口把首选提示合成两行，先给确认键和卡片留位。
    if (w < 520 && h < 420) {
      const width = (this.previewRect?.x ?? right) - left - 6;
      const title = this.first ? '经验满了 · 已暂停 · 选 1 张' : `${this.world?.character?.name ?? '主角'}升级 · 选择强化`;
      const mode = this.cornerMode();
      const line = mode === 'banish' ? this.sealing ? `确认封掉 ${this.sealing.title}` : '封掉后本局不再抽到它'
        : mode === 'pin' ? PIN_HINT : this.touch ? quickPickEnabled() ? '点卡立即选' : '先点选 · 再确认' : '按数字键选择';
      const style: TextStyle = { size: 15, weight: 700, align: 'left', color: TOKENS.bone, alpha: fade };
      drawText(ctx, title, left, top - 40, fitTextStyle(ctx, title, width, style, 11));
      drawText(ctx, line, left, top - 19, fitTextStyle(ctx, line, width, { ...style, size: 13, color: TOKENS.signal }, 11));
      if (this.previewRect) this.drawPreview(ctx, this.previewRect, fade);
      return;
    }
    const tagY = top - (short ? 38 : 92);
    const titleY = top - (short ? 38 : 60);
    const tagW = drawTag(ctx, `LV ${level}`, left, tagY, { size: TYPE.note, variant: 'outline', h: TAG_H, alpha: fade });
    const titleX = left + (short ? tagW + 10 : 0);
    drawText(ctx, '选择强化', titleX, titleY, {
      size: short ? 22 : 26, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade, shadow: true,
    });
    const labelX = short ? titleX + 110 : left + tagW + 10;
    const subtitle = this.first ? '经验满了 · 已暂停 · 选 1 张' : `${this.world?.character?.name ?? '主角'}升级`;
    drawText(ctx, subtitle, labelX, short ? top - 50 : tagY, {
      size: 13, weight: 600, align: 'left', color: TOKENS.boneDim, alpha: fade,
    });
    const mode = this.cornerMode();
    const prompt = mode === 'pin' ? PIN_HINT : mode === 'banish'
      ? this.sealing ? `确认封掉 ${this.sealing.title}` : '封掉后本局不再抽到它' : '';
    const hint = this.previewRect ? quickPickEnabled() ? '已暂停 · 点卡立即选' : '先点选 · 再确认' : '';
    const infoX = short ? labelX : left;
    const infoRight = short && this.previewRect ? this.previewRect.x - 10 : right;
    const infoY = top - 24;
    const style: TextStyle = { size: 13, weight: 700, align: 'left', color: TOKENS.signal, alpha: fade };
    if (hint) drawText(ctx, hint, infoX, infoY, style);
    if (prompt) {
      const space = infoRight - infoX - (hint ? measureText(ctx, hint, style) + 8 : 0);
      const fit = fitTextStyle(ctx, prompt, space, style, 11);
      drawText(ctx, prompt, hint ? infoRight : infoX, infoY, {
        ...fit, align: hint ? 'right' : 'left', color: mode === 'banish' ? TOKENS.alarm : TOKENS.signal,
      });
    }
    if (this.previewRect) this.drawPreview(ctx, this.previewRect, fade);
    if (!this.touch && !short && right - left > 530) {
      drawKeyRow(ctx, [[this.options.map((_, i) => String(i + 1)), '直接选择'], ...KEY_HINTS], right, titleY, { size: TYPE.note, weight: 600, align: 'right', color: TOKENS.steel, alpha: fade });
    }
    drawRule(ctx, left, top - 10, right - left, rgba(TOKENS.bone, 0.22), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, top - 11, 80, 3);
    ctx.restore();
  }

  private drawPreview(ctx: CanvasRenderingContext2D, rect: Rect, fade: number): void {
    drawActionButton(ctx, rect, quickPickEnabled() ? '先预览 · 关' : '先预览 · 开', quickPickEnabled() ? 'secondary' : 'primary', fade, { size: 14, spacing: 0 });
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, level: number): void {
    this.layout(w, h);
    const t = this.time;
    const fade = clamp(t / 0.3, 0, 1);

    // 底图：统一极暗底图 + 暗角
    drawScreenBackdrop(ctx, w, h, fade, ASSET.levelup);

    this.drawHeader(ctx, w, h, level, fade);

    this.options.forEach((opt, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, opt, r, i);
    });
    // v1.8.0：按真实触区画外框，不再让按钮外的透明边缘吃掉点选。
    const mode = this.time >= INPUT_DELAY ? this.cornerMode() : null;
    if (mode) {
      const pinnedKey = this.world && markedKey(this.world);
      this.options.forEach((opt, i) => {
        const hit = this.cornerRects[i];
        if (!hit) return;
        const on = mode === 'pin' && pinnedKey === opt.key;
        const pressed = isPressed(hit);
        const variant = mode === 'banish' ? 'danger' : on ? 'primary' : 'secondary';
        drawEmberButton(ctx, hit, variant, fade, { cut: 4, pressed });
        drawText(ctx, mode === 'banish' ? this.sealing === opt ? '确认' : '封' : '钉', hit.x + hit.w / 2, hit.y + hit.h / 2 + 1 + (pressed ? 1 : 0), {
          size: 13,
          weight: 800,
          align: 'center',
          color: mode === 'banish' ? TOKENS.alarm : on ? TOKENS.ink : TOKENS.signal,
          alpha: fade,
        });
      });
    }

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
  }

  private drawCard(ctx: CanvasRenderingContext2D, opt: UpgradeOption, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.selected && this.time >= INPUT_DELAY;
    let text = this.cardTexts.get(opt);
    if (!text) {
      text = cardTextOf(opt, this.world);
      this.cardTexts.set(opt, text);
    }
    const q = text.q;
    const evolve = opt.kind === 'evolve';
    // 进化卡与强化金卡共用金色描边视觉，靠角标文字（进化 / 强化）区分
    const golden = evolve || opt.kind === 'boost';
    // v1.8.0：入场位移不超过卡间距，选中后保持画面与触区对齐。
    const x = Math.round(r.x);
    const y = Math.round(r.y + (1 - k) * 6);
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);
    const corner = !!this.cornerMode();
    let col = CARD_LAYOUT.get(text);
    if (!col || col.cw !== cw || col.ch !== ch || col.corner !== corner) {
      col = measureCard(ctx, text, opt.title, cw, ch, corner);
      CARD_LAYOUT.set(text, col);
    }
    const { compact, pad } = col;

    // ── 底板：锻造黑曜石玻璃渐变 + 顶边玻璃高光 + 选中时四角取景框（进化/金卡用圆角金环，不再画生硬直角框） ──
    ctx.save();
    ctx.globalAlpha = alpha;
    // 底部轻微落影增加质感厚度
    roundPath(ctx, x, y + 3, cw, ch, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, golden ? '#2a2620' : '#212432');
    grad.addColorStop(0.52, golden ? '#1b1916' : '#161923');
    grad.addColorStop(1, '#0f1118');
    ctx.fillStyle = grad;
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.fill();
    ctx.save();
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.clip();
    // 左侧品质色光柱
    const beam = ctx.createLinearGradient(x, 0, x + Math.min(115, cw * 0.36), 0);
    beam.addColorStop(0, rgba(q.color, active ? 0.26 : golden ? 0.18 : 0.12));
    beam.addColorStop(1, rgba(q.color, 0));
    ctx.fillStyle = beam;
    ctx.fillRect(x, y, Math.min(115, cw * 0.36), ch);
    // 顶部 1.2px 温暖玻璃高光
    ctx.fillStyle = rgba('#ffedd4', active || golden ? 0.24 : 0.14);
    ctx.fillRect(x, y, cw, 1.2);
    // 底部内收暗边
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, y + ch - 1.5, cw, 1.5);
    ctx.restore();
    // 右侧几颗静止小火星
    ctx.fillStyle = rgba(q.color, active ? 0.5 : 0.28);
    for (const [ex, ey, er] of [[0.82, 0.28, 1.8], [0.9, 0.6, 1.3], [0.74, 0.78, 1.1]] as const) {
      ctx.beginPath();
      ctx.arc(x + cw * ex, y + ch * ey, er, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = active || golden ? rgba(q.color, active ? 0.92 : 0.7) : rgba('#ffe0b8', 0.14);
    ctx.lineWidth = active ? 1.6 : 1;
    roundPath(ctx, x, y, cw, ch, 12, 0.5);
    ctx.stroke();
    if (golden) {
      // 进化卡 / 强化金卡：柔和圆角金色外环（取代原版生硬直角方框）
      ctx.globalAlpha = alpha * (reducedMotion ? 0.42 : 0.42 + 0.3 * Math.sin(this.time * 4));
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 1.8;
      roundPath(ctx, x - 3, y - 3, cw + 6, ch + 6, 15);
      ctx.stroke();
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
    // v1.8.0：格数和长联动同时出现时，顶边装饰给上移的武器名让位。
    ctx.fillRect(x, y, cw, text.slots && col.titleTop < 10 ? 1 : 4);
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
    // v1.8.0：角标先给操作键和等级让位。先省出处，保留新武器、道具和品质。
    const tagY = y + (col.tight ? col.titleTop : compact ? 20 : 26);
    const tagX = x + pad + (col.tight ? measureText(ctx, opt.title, col.titleStyle) + 10 : 0);
    const tagRight = x + cw - (corner ? 54 : pad) - (this.touch ? 0 : 26);
    const tagSpace = tagRight - tagX;
    const tag = { size: cw < 180 ? 11 : TYPE.note, bg: q.color, h: compact ? 19 : TAG_H, alpha };
    const tagWidth = (label: string) => tagSize(ctx, label, tag).w;
    const change = /Lv (.+)/.exec(opt.tag);
    const level = change ? `${change[1]} 级` : ['新道具', '新武器', '被动'].includes(opt.tag) ? '1 级' : '';
    const lvStyle: TextStyle = { size: TYPE.note, mono: true, align: 'right', color: q.color, alpha };
    const levelW = level ? measureText(ctx, level, lvStyle) + 6 : 0;
    let label = q.label;
    let extra = q.extra;
    if (extra && tagWidth(label) + 6 + tagWidth(extra) + levelW > tagSpace) {
      label = extra;
      extra = undefined;
    }
    if (isItemCard(opt) && tagWidth(label) + levelW > tagSpace) label = label.split(' · ').slice(0, 2).join(' · ');
    if (tagWidth(label) > tagSpace) label = label.split(' · ')[0]!;
    const tagW = col.tight && tagWidth(label) + levelW > tagSpace ? 0
      : drawTag(ctx, label, tagX, tagY, { ...tag, variant: solidTag ? 'solid' : 'outline' });
    if (tagW && extra) drawTag(ctx, extra, tagX + tagW + 6, tagY, { ...tag, variant: 'outline' });
    if (tagW && !this.touch && tagSpace >= tagW) drawKey(ctx, String(i + 1), tagRight + 26, tagY, { align: 'right', alpha, size: TYPE.note });
    const levelOnTop = tagW && level && tagW + levelW + (extra ? tagWidth(extra) + 6 : 0) <= tagSpace;
    if (levelOnTop) drawText(ctx, level, tagRight, tagY, lvStyle);

    const { tw, titleTop, lineH, bodyGap, lh, bodySize, pr, wideCard, shift } = col;
    const tx = x + pad + col.inset;
    const titleY = y + titleTop + shift;
    const cx = wideCard ? x + pad + pr + 7 : x + cw / 2;
    const iy = wideCard ? y + ch / 2 + 11 : y + titleTop + pr;
    if (pr) this.drawDisc(ctx, opt, cx, iy, pr, active, golden, alpha);

    // v1.8.0：所有标题都用预留的行位，避免换行后侵入正文。
    const { titleW, titleStyle, titles, titleLineH } = col;
    titles.forEach((line, i) => drawText(ctx, line, tx, titleY + i * titleLineH, { ...titleStyle, alpha }));
    if (!levelOnTop && (!col.tight || !tagW) && level && titles.length === 1 && measureText(ctx, opt.title, titleStyle) + levelW <= titleW) {
      drawText(ctx, level, tx + titleW, titleY, lvStyle);
    }
    const mainY = y + col.mainTop + shift;
    const style = { ...col.style, alpha };
    col.lines.forEach((line, i) => drawText(ctx, line, tx, mainY + i * lineH, style));
    const lastY = mainY + (col.lines.length - 1) * lineH;
    const ruleY = lastY + (compact ? 10 : 14);
    if (!col.tight && ruleY < y + ch - 5) drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);

    // v1.8.0：先完整画出已预留的条件与数值。其余简介按整段取舍，不能从半个条件处截断。
    let nextY = lastY + bodyGap;
    const bottom = y + col.bottom;
    const bodyLine = (line: string) => {
      drawText(ctx, line, tx, nextY, { size: bodySize, align: 'left', color: TOKENS.boneDim, alpha });
      nextY += lh;
    };
    col.required.forEach(bodyLine);
    if (text.slots) nextY = y + shift + col.fullTop;
    // v1.8.0：测量和绘制共用整份排版，次要简介只能使用预留完全部效果后的空间。
    const { hints, inlineSlots, reserve } = col;
    const detailReserve = text.slots ? reserve : (text.benefit ? 1 : 0) + (active && text.flavor ? 1 : 0);
    for (const group of col.details) {
      const important = !text.slots && (opt.kind === 'supply' || opt.kind === 'evolve' || group.some(s => s.includes('→')));
      if (nextY + (group.length - 1 + (important ? detailReserve : reserve)) * lh <= bottom) group.forEach(bodyLine);
    }
    let footY = bottom;
    const foot = (s: string | undefined, color: string) => {
      if (!s || footY < nextY) return;
      const style = fitTextStyle(ctx, s, tw, { size: TYPE.note, weight: 600, align: 'left', color, alpha }, 11);
      drawText(ctx, ellipsize(ctx, s, tw, style), tx, footY, style);
      footY -= lh;
    };
    if (text.slots) {
      const top = bottom - (reserve - 1) * lh;
      hints.forEach((s, i) => drawText(ctx, s, tx, top + i * lh, { size: bodySize, align: 'left', color: TOKENS.steel, alpha }));
      drawText(ctx, text.slots, inlineSlots ? tx + tw : tx, bottom, { size: bodySize, weight: 600,
        align: inlineSlots ? 'right' : 'left', color: TOKENS.boneDim, alpha });
      footY -= reserve * lh;
    } else foot(text.benefit, TOKENS.boneDim);
    if (active) foot(text.flavor, TOKENS.steel);
  }

  private drawDisc(ctx: CanvasRenderingContext2D, opt: UpgradeOption, cx: number, iy: number,
    pr: number, active: boolean, golden: boolean, alpha: number): void {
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
      ctx.strokeStyle = rgba(PALETTE.gold, reducedMotion ? 0.28 : 0.28 + 0.22 * Math.sin(this.time * 4));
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
    } else if (!drawIconArt(ctx, opt.icon, cx, iy, pr * 1.7)) drawUpgradeIcon(ctx, opt.icon, cx, iy, Math.min(pr, 30), opt.color);
    ctx.restore();
  }

  // v1.8.0：先固定底栏，再把剩余高度分给标题和卡片。矮横屏用一排，窄手机四张改用两列。
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.options.length);
    const small = w < 520 && h < 420;
    const wide = !small && (w >= 640 || w > h);
    const short = wide && h < 520;
    // v1.8.0：先看一排每张卡能分到多宽。平板留两列，矮横屏优先保留正文高度。
    const perCard = (w - 80 - CARD_GAP * (n - 1)) / n;
    const grid = !short && n > 2 && (small || (wide ? perCard < 232 : n === 4 && (w <= 340 || h < 690)));
    const cols = grid ? 2 : wide ? n : 1;
    const rows = Math.ceil(n / cols);
    const side = wide && !short ? 40 : PAGE_SIDE;
    // v1.8.0：先保留封条、确认与重掷触区，四行正文放不下时收紧卡间距和页边。
    const dense = small && grid && h < 360;
    const gap = dense ? 6 : wide && !short ? CARD_GAP : 12;
    const cw = Math.floor(Math.min(cols === 1 && !wide ? w : CARD_W, (w - 2 * side - gap * (cols - 1)) / cols));
    const left = Math.floor((w - cw * cols - gap * (cols - 1)) / 2);
    const right = w - left;
    const confirm = this.touch && !quickPickEnabled();
    const reroll = this.canReroll();
    // v1.8.0：浏览器工具栏压低竖屏时也用横屏底栏高度，保留完整的触区。
    const lowBar = h < 520;
    const barH = lowBar ? MIN_TOUCH : 50;
    const barY = h - barH - (dense ? 6 : lowBar ? 10 : 14);
    const rw = wide ? 128 : 96;
    const bw = Math.min(wide ? 260 : w, right - left - (reroll ? rw + 8 : 0));
    this.confirmRect = confirm ? { x: right - bw, y: barY, w: bw, h: barH } : null;
    this.rerollRect = reroll ? { x: wide ? right - rw - (confirm ? bw + 8 : 0) : left, y: barY, w: rw, h: barH } : null;

    const top = dense ? 54 : small ? 58 : short ? 70 : 110;
    const bottom = (confirm || reroll ? barY : h - (small || short ? 4 : wide || grid ? 16 : 54)) - (dense ? 6 : 12);
    const maxCard = wide || grid ? CARD_H : 164;
    const ch = Math.max(60, Math.min(maxCard, Math.floor((bottom - top - gap * (rows - 1)) / rows)));
    const y = top + Math.floor((bottom - top - ch * rows - gap * (rows - 1)) / 2);
    this.rects = this.options.map((_, i) => ({
      x: left + (i % cols) * (cw + gap), y: y + Math.floor(i / cols) * (ch + gap), w: cw, h: ch,
    }));
    this.previewRect = this.touch && this.first ? { x: (short ? w - PAGE_SIDE : right) - 108, y: y - (small ? 52 : short ? 59 : 82), w: 108, h: MIN_TOUCH } : null;
    this.cornerRects = this.rects.map(r => ({ x: r.x + r.w - MIN_TOUCH - 4, y: r.y + 4, w: MIN_TOUCH, h: MIN_TOUCH }));
  }
}
