/**
 * 武器目录（v0.9）：150 把数据驱动武器，由 12 个行为原型 × 手感曲线 × 稀有度生成。
 * 伤害由 balance.statsFromBudget 按 DPS 预算反推，保证同稀有度下数值自动平衡；
 * 这里只负责「名字 / 颜色 / 手感曲线 / 修饰」。
 *
 * 命名规则：余烬世界观的材质/意象 + 行为动词，颜色按原型偏色相。
 */
import { statsFromBudget, type Rarity } from './balance';
import type { BuildPref } from '../../systems/BuildPrefs';
import type { Archetype, WeaponModifier, WeaponSpec } from './GenericWeapon';
import { describeWeapon, originByName } from './describe';

/** 一行目录数据（weapons.ts 与 weapons-v12.ts 共用） */
export interface CatalogRow {
  readonly name: string;
  readonly archetype: Archetype;
  readonly rarity: Rarity;
  /** 流派归属（v1.2）：选了该流派时新武器权重 ×2；缺省 / 'free' = 只按原型标签加权 */
  readonly pref?: BuildPref;
  readonly mods: readonly WeaponModifier[];
  /** 冷却曲线（5 级） */
  readonly cd: readonly number[];
  /** 数量曲线（5 级） */
  readonly cnt: readonly number[];
  /** 范围/半径曲线（5 级） */
  readonly size: readonly number[];
  readonly speed?: number;
  readonly radius?: number;
  readonly knock?: number;
  readonly turnRate?: number;
  readonly spread?: number;
  readonly tick?: number;
  readonly duration?: readonly number[];
  readonly burnMul?: number;
  readonly chillMul?: number;
  readonly chainFall?: number;
  readonly lifesteal?: number;
  readonly executeAt?: number;
  readonly splinter?: number;
  readonly summonSpeed?: number;
}

/** 常数曲线（5 级同值） */
export const C = (_cd: number, _cnt: number, _size: number): readonly number[] => [1, 1, 1, 1, 1];
/** 线性插值（5 级），用于冷却/范围等连续量 */
export const LIN = (a: number, b: number): readonly number[] => [a, a + (b - a) * 0.25, a + (b - a) * 0.5, a + (b - a) * 0.75, b];
/** 数量曲线：线性插值后取整，保证每级都是整数（否则 DPS 按小数算、实际多发） */
export const CNT = (a: number, b: number): readonly number[] => LIN(a, b).map((v) => Math.round(v));
export const CD_DOWN = (a: number, b: number): readonly number[] => LIN(a, b);
export const CNT_UP = (n: number, extra = 0): readonly number[] => (extra ? [n, n, n + (extra > 1 ? 1 : 0), n + (extra > 1 ? 1 : 0), n + extra] : [n, n, n, n, n]);

// ───────────────────────── bolt（直线弹）13 ─────────────────────────
const bolt: CatalogRow[] = [
  { name: '锈钉枪', archetype: 'bolt', rarity: 'common', mods: [], cd: CD_DOWN(0.65, 0.44), cnt: CNT_UP(2), size: LIN(320, 400), speed: 640 },
  { name: '燧石短铳', archetype: 'bolt', rarity: 'common', mods: [], cd: CD_DOWN(1.1, 0.8), cnt: CNT(1, 3), size: LIN(240, 300), speed: 480, spread: 0.35 },
  { name: '骨片喷射', archetype: 'bolt', rarity: 'common', mods: [], cd: CD_DOWN(0.7, 0.45), cnt: CNT(1, 2), size: LIN(260, 320), speed: 620, radius: 3 },
  { name: '焰芯卡宾', archetype: 'bolt', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(0.8, 0.5), cnt: CNT(1, 3), size: LIN(320, 400), speed: 600, burnMul: 0.25 },
  { name: '寒露连弩', archetype: 'bolt', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(0.75, 0.5), cnt: CNT(2, 4), size: LIN(300, 360), speed: 540, chillMul: 0.65 },
  { name: '磁轨长针', archetype: 'bolt', rarity: 'uncommon', mods: ['pierce'], cd: CD_DOWN(1.0, 0.7), cnt: CNT(1, 2), size: LIN(420, 520), speed: 760, radius: 3 },
  { name: '余烬排枪', archetype: 'bolt', rarity: 'rare', mods: ['knock'], cd: CD_DOWN(1.2, 0.85), cnt: CNT(3, 6), size: LIN(260, 320), speed: 520, spread: 0.5, knock: 140 },
  { name: '腐蚀蜂刺', archetype: 'bolt', rarity: 'rare', mods: ['burn'], cd: CD_DOWN(0.6, 0.4), cnt: CNT(2, 4), size: LIN(280, 340), speed: 500, burnMul: 0.4 },
  { name: '雷管速射', archetype: 'bolt', rarity: 'rare', mods: ['pierce'], cd: CD_DOWN(0.45, 0.3), cnt: CNT(1, 3), size: LIN(300, 360), speed: 640 },
  { name: '裂甲重弹', archetype: 'bolt', rarity: 'epic', mods: ['knock', 'pierce'], cd: CD_DOWN(1.4, 1.0), cnt: CNT(1, 3), size: LIN(380, 460), speed: 680, knock: 220, radius: 6 },
  { name: '三连燧发', archetype: 'bolt', rarity: 'epic', mods: ['burn'], cd: CD_DOWN(0.9, 0.55), cnt: CNT(3, 6), size: LIN(320, 380), speed: 580, spread: 0.3, burnMul: 0.3 },
  { name: '霜火交替', archetype: 'bolt', rarity: 'epic', mods: ['burn', 'chill', 'pierce'], cd: CD_DOWN(0.7, 0.45), cnt: CNT(2, 4), size: LIN(300, 360), speed: 560, burnMul: 0.25, chillMul: 0.7 }, // v1.7.9 加强：霜火弹加穿透，让前后排都能吃到灼烧和冰缓，不提高单次状态强度。
  { name: '烬王狙击', archetype: 'bolt', rarity: 'legendary', mods: ['pierce', 'execute'], cd: CD_DOWN(2.0, 1.4), cnt: CNT_UP(1), size: LIN(560, 680), speed: 900, radius: 5, executeAt: 0.2 },
];

// ───────────────────────── missile（追踪弹）13 ─────────────────────────
const missile: CatalogRow[] = [
  { name: '火星飞镖', archetype: 'missile', rarity: 'common', mods: [], cd: CD_DOWN(1.0, 0.7), cnt: CNT(1, 2), size: LIN(320, 400), speed: 360, turnRate: 6 },
  { name: '灰蛾弹', archetype: 'missile', rarity: 'common', mods: [], cd: CD_DOWN(0.8, 0.55), cnt: CNT_UP(1), size: LIN(300, 360), speed: 300, turnRate: 9 },
  { name: '碎骨哨箭', archetype: 'missile', rarity: 'common', mods: [], cd: CD_DOWN(1.2, 0.9), cnt: CNT(2, 3), size: LIN(280, 340), speed: 420, turnRate: 5 },
  { name: '硫磺追击', archetype: 'missile', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(1.1, 0.75), cnt: CNT(1, 3), size: LIN(340, 420), speed: 380, turnRate: 6, burnMul: 0.3 },
  { name: '冰棱导引', archetype: 'missile', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(0.76, 0.54), cnt: CNT(2, 3), size: LIN(330, 420), speed: 360, turnRate: 7.5, chillMul: 0.55 },
  { name: '蜂群针刺', archetype: 'missile', rarity: 'uncommon', mods: ['pierce'], cd: CD_DOWN(1.3, 0.9), cnt: CNT(3, 5), size: LIN(300, 360), speed: 320, turnRate: 10, radius: 3 },
  { name: '熔渣火箭', archetype: 'missile', rarity: 'rare', mods: ['knock', 'burn'], cd: CD_DOWN(1.5, 1.0), cnt: CNT(1, 2), size: LIN(380, 460), speed: 400, turnRate: 5, knock: 160, burnMul: 0.35 },
  { name: '噬血飞蝇', archetype: 'missile', rarity: 'rare', mods: ['lifesteal'], cd: CD_DOWN(1.0, 0.7), cnt: CNT(2, 4), size: LIN(320, 380), speed: 360, turnRate: 8, lifesteal: 0.08 },
  { name: '双子流星', archetype: 'missile', rarity: 'rare', mods: ['pierce'], cd: CD_DOWN(0.88, 0.62), cnt: CNT(2, 4), size: LIN(360, 440), speed: 440, turnRate: 6.5 },
  { name: '狱火豪雨', archetype: 'missile', rarity: 'epic', mods: ['burn', 'knock'], cd: CD_DOWN(1.6, 1.1), cnt: CNT(4, 8), size: LIN(360, 440), speed: 380, turnRate: 7, burnMul: 0.3, knock: 100 },
  { name: '霜牙群袭', archetype: 'missile', rarity: 'epic', mods: ['chill', 'pierce'], cd: CD_DOWN(1.0, 0.7), cnt: CNT(3, 6), size: LIN(340, 420), speed: 360, turnRate: 9, chillMul: 0.55 },
  { name: '陨星锤', archetype: 'missile', rarity: 'legendary', mods: ['knock', 'execute'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(2, 4), size: LIN(480, 600), speed: 440, turnRate: 4, knock: 260, executeAt: 0.15, radius: 8 },
  { name: '烬核风暴', archetype: 'missile', rarity: 'legendary', mods: ['burn', 'pierce', 'lifesteal'], cd: CD_DOWN(1.2, 0.8), cnt: CNT(4, 7), size: LIN(380, 460), speed: 400, turnRate: 8, burnMul: 0.35, lifesteal: 0.05 },
];

// ───────────────────────── orbit（环绕）12 ─────────────────────────
const orbit: CatalogRow[] = [
  { name: '石片环', archetype: 'orbit', rarity: 'common', mods: [], cd: C(1, 1, 0), cnt: CNT(2, 3), size: LIN(58, 68), speed: 2.4, radius: 8.5 },
  { name: '铁屑轮', archetype: 'orbit', rarity: 'common', mods: [], cd: C(1, 1, 0), cnt: CNT(3, 4), size: LIN(52, 60), speed: 3.2, radius: 6 },
  { name: '燧石齿', archetype: 'orbit', rarity: 'common', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(2), size: LIN(70, 84), speed: 2.0, radius: 9 },
  { name: '火环齿', archetype: 'orbit', rarity: 'uncommon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT(3, 4), size: LIN(60, 72), speed: 2.8, radius: 8, burnMul: 0.25 },
  { name: '冰棱环', archetype: 'orbit', rarity: 'uncommon', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT(2, 4), size: LIN(64, 76), speed: 2.2, radius: 8, chillMul: 0.65 },
  { name: '齿锯盘', archetype: 'orbit', rarity: 'uncommon', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT(3, 5), size: LIN(56, 66), speed: 3.6, radius: 7, knock: 120 },
  { name: '熔岩浮石', archetype: 'orbit', rarity: 'rare', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT(4, 5), size: LIN(66, 80), speed: 2.6, radius: 9, burnMul: 0.35 },
  { name: '骨刺环', archetype: 'orbit', rarity: 'rare', mods: ['pierce'], cd: C(1, 1, 0), cnt: CNT(4, 6), size: LIN(72, 88), speed: 3.0, radius: 8 },
  { name: '飓风叶', archetype: 'orbit', rarity: 'rare', mods: ['knock', 'chill'], cd: C(1, 1, 0), cnt: CNT(3, 5), size: LIN(78, 94), speed: 4.0, radius: 7, knock: 90, chillMul: 0.75 },
  { name: '血月环刃', archetype: 'orbit', rarity: 'epic', mods: ['lifesteal'], cd: C(1, 1, 0), cnt: CNT(4, 6), size: LIN(70, 84), speed: 3.2, radius: 9, lifesteal: 0.06 },
  { name: '雷齿双环', archetype: 'orbit', rarity: 'epic', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT(6, 8), size: LIN(84, 100), speed: 3.8, radius: 7, knock: 140 },
  { name: '烬王之环', archetype: 'orbit', rarity: 'legendary', mods: ['burn', 'execute'], cd: C(1, 1, 0), cnt: CNT(5, 7), size: LIN(76, 92), speed: 3.4, radius: 10, burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── nova（脉冲）13 ─────────────────────────
const nova: CatalogRow[] = [
  { name: '尘爆', archetype: 'nova', rarity: 'common', mods: [], cd: CD_DOWN(2.2, 1.6), cnt: CNT_UP(1), size: LIN(90, 120) },
  { name: '气浪锤', archetype: 'nova', rarity: 'common', mods: ['knock'], cd: CD_DOWN(2.6, 1.9), cnt: CNT_UP(1), size: LIN(100, 130), knock: 160 },
  { name: '碎石脉冲', archetype: 'nova', rarity: 'common', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT_UP(1), size: LIN(80, 104) },
  { name: '蒸汽喷发', archetype: 'nova', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(2.4, 1.7), cnt: CNT_UP(1), size: LIN(110, 140), burnMul: 0.3 },
  { name: '霜爆', archetype: 'nova', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(2.0, 1.5), cnt: CNT_UP(1), size: LIN(104, 134), chillMul: 0.55 },
  { name: '共鸣鼓', archetype: 'nova', rarity: 'uncommon', mods: ['knock'], cd: CD_DOWN(1.9, 1.4), cnt: CNT_UP(1), size: LIN(120, 150), knock: 180 },
  { name: '裂地波', archetype: 'nova', rarity: 'rare', mods: ['knock', 'burn'], cd: CD_DOWN(2.8, 2.0), cnt: CNT_UP(1), size: LIN(130, 164), knock: 200, burnMul: 0.25 },
  { name: '震荡核心', archetype: 'nova', rarity: 'rare', mods: ['chill'], cd: CD_DOWN(1.7, 1.2), cnt: CNT_UP(1), size: LIN(112, 142), chillMul: 0.6 },
  { name: '斥力井', archetype: 'nova', rarity: 'rare', mods: ['knock'], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(140, 176), knock: 260 },
  { name: '烬环爆发', archetype: 'nova', rarity: 'epic', mods: ['burn', 'knock'], cd: CD_DOWN(2.2, 1.5), cnt: CNT_UP(1), size: LIN(124, 156), burnMul: 0.35, knock: 150 },
  { name: '冰火冲击', archetype: 'nova', rarity: 'epic', mods: ['burn', 'chill'], cd: CD_DOWN(2.4, 1.7), cnt: CNT_UP(1), size: LIN(118, 148), burnMul: 0.3, chillMul: 0.6 },
  { name: '引力坍缩', archetype: 'nova', rarity: 'epic', mods: ['knock', 'execute'], cd: CD_DOWN(3.2, 2.4), cnt: CNT_UP(1), size: LIN(150, 190), knock: 200, executeAt: 0.1 },
  { name: '烬王心跳', archetype: 'nova', rarity: 'legendary', mods: ['burn', 'knock', 'lifesteal'], cd: CD_DOWN(2.0, 1.4), cnt: CNT_UP(1), size: LIN(140, 180), burnMul: 0.4, knock: 160, lifesteal: 0.04 },
];

// ───────────────────────── chain（链式）12 ─────────────────────────
const chain: CatalogRow[] = [
  { name: '静电火花', archetype: 'chain', rarity: 'common', mods: [], cd: CD_DOWN(1.22, 0.85), cnt: CNT(2, 3), size: LIN(200, 250), chainFall: 0.84 },
  { name: '裂骨电弧', archetype: 'chain', rarity: 'common', mods: [], cd: CD_DOWN(2.0, 1.4), cnt: CNT(3, 4), size: LIN(160, 200), chainFall: 0.75 },
  { name: '铜线跳弹', archetype: 'chain', rarity: 'common', mods: ['pierce'], cd: CD_DOWN(1.4, 1.0), cnt: CNT(2, 3), size: LIN(200, 240), chainFall: 0.85 },
  { name: '熔盐电束', archetype: 'chain', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(1.8, 1.2), cnt: CNT(3, 5), size: LIN(190, 230), chainFall: 0.8, burnMul: 0.3 },
  { name: '冰链电弧', archetype: 'chain', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(1.7, 1.15), cnt: CNT(3, 4), size: LIN(180, 220), chainFall: 0.78, chillMul: 0.65 },
  { name: '锯齿闪电', archetype: 'chain', rarity: 'uncommon', mods: ['knock'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(3, 5), size: LIN(200, 240), chainFall: 0.82, knock: 90 },
  { name: '赤雷', archetype: 'chain', rarity: 'rare', mods: ['burn', 'pierce'], cd: CD_DOWN(1.5, 1.0), cnt: CNT(4, 6), size: LIN(210, 250), chainFall: 0.8, burnMul: 0.25 },
  { name: '蛛网电索', archetype: 'chain', rarity: 'rare', mods: ['web'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(3, 5), size: LIN(190, 230), chainFall: 0.85 },
  { name: '雷池', archetype: 'chain', rarity: 'rare', mods: ['chill', 'knock'], cd: CD_DOWN(2.4, 1.7), cnt: CNT(4, 6), size: LIN(200, 240), chainFall: 0.78, chillMul: 0.7, knock: 80 },
  { name: '紫电穿心', archetype: 'chain', rarity: 'epic', mods: ['pierce', 'execute'], cd: CD_DOWN(1.9, 1.3), cnt: CNT(4, 7), size: LIN(220, 260), chainFall: 0.82, executeAt: 0.12 },
  { name: '血雷', archetype: 'chain', rarity: 'epic', mods: ['lifesteal', 'burn'], cd: CD_DOWN(1.6, 1.1), cnt: CNT(4, 6), size: LIN(210, 250), chainFall: 0.8, lifesteal: 0.06, burnMul: 0.25 },
  { name: '天罚连锁', archetype: 'chain', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(2.1, 1.4), cnt: CNT(6, 10), size: LIN(240, 300), chainFall: 0.85, burnMul: 0.3, knock: 100, executeAt: 0.1 },
];

// ───────────────────────── beam（锥形持续）13 ─────────────────────────
const beam: CatalogRow[] = [
  { name: '火把喷口', archetype: 'beam', rarity: 'common', mods: ['burn'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(185, 205), spread: 0.66, tick: 0.11, burnMul: 0.75, knock: 18 },
  { name: '蒸汽喷枪', archetype: 'beam', rarity: 'common', mods: [], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(170, 210), spread: 0.5, tick: 0.12 },
  { name: '腐蚀喷洒', archetype: 'beam', rarity: 'common', mods: ['burn'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(140, 180), spread: 0.7, tick: 0.16, burnMul: 0.45 },
  { name: '冷雾喷嘴', archetype: 'beam', rarity: 'uncommon', mods: ['chill'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(160, 200), spread: 0.6, tick: 0.13, chillMul: 0.6 },
  { name: '熔渣喷射', archetype: 'beam', rarity: 'uncommon', mods: ['burn', 'knock'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(180, 220), spread: 0.5, tick: 0.12, burnMul: 0.4, knock: 40 },
  { name: '盐水虹吸', archetype: 'beam', rarity: 'uncommon', mods: ['lifesteal'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(150, 190), spread: 0.55, tick: 0.14, lifesteal: 0.05 },
  { name: '焚风喷管', archetype: 'beam', rarity: 'rare', mods: ['burn'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(200, 250), spread: 0.65, tick: 0.11, burnMul: 0.55 },
  { name: '极光喷射', archetype: 'beam', rarity: 'rare', mods: ['chill', 'knock'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(190, 240), spread: 0.6, tick: 0.12, chillMul: 0.5, knock: 50 },
  { name: '裂解光束', archetype: 'beam', rarity: 'rare', mods: ['pierce'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(240, 300), spread: 0.3, tick: 0.1 },
  { name: '炼狱喷灯', archetype: 'beam', rarity: 'epic', mods: ['burn', 'knock'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(220, 280), spread: 0.7, tick: 0.1, burnMul: 0.6, knock: 60 },
  { name: '霜火双喷', archetype: 'beam', rarity: 'epic', mods: ['burn', 'chill'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(210, 260), spread: 0.65, tick: 0.11, burnMul: 0.45, chillMul: 0.55 },
  { name: '噬魂虹吸', archetype: 'beam', rarity: 'epic', mods: ['lifesteal', 'burn'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(200, 250), spread: 0.5, tick: 0.11, lifesteal: 0.08, burnMul: 0.4 },
  { name: '烬王吐息', archetype: 'beam', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: C(0.1, 1, 0), cnt: CNT_UP(1), size: LIN(260, 330), spread: 0.8, tick: 0.09, burnMul: 0.7, knock: 80, executeAt: 0.1 },
];

// ───────────────────────── zone（区域）13 ─────────────────────────
const zone: CatalogRow[] = [
  { name: '焦油桶', archetype: 'zone', rarity: 'common', mods: [], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(60, 76), duration: LIN(2.5, 3.5) },
  { name: '油污陷阱', archetype: 'zone', rarity: 'common', mods: ['slowzone'], cd: CD_DOWN(3.2, 2.4), cnt: CNT_UP(1), size: LIN(64, 80), duration: LIN(2.5, 3.5) },
  { name: '铁蒺藜', archetype: 'zone', rarity: 'common', mods: ['knock'], cd: CD_DOWN(2.8, 2.0), cnt: CNT_UP(1), size: LIN(56, 72), duration: LIN(2.0, 3.0) },
  { name: '燃焰池', archetype: 'zone', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(2.1, 1.45), cnt: CNT_UP(1), size: LIN(72, 92), duration: LIN(3.2, 4.2), burnMul: 0.4 },
  { name: '冻雨云', archetype: 'zone', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(70, 88), duration: LIN(3, 4), chillMul: 0.55 },
  { name: '虫巢诱饵', archetype: 'zone', rarity: 'uncommon', mods: ['web'], cd: CD_DOWN(3.6, 2.6), cnt: CNT_UP(1), size: LIN(72, 90), duration: LIN(3, 4) },
  { name: '熔渣田', archetype: 'zone', rarity: 'rare', mods: ['burn', 'knock'], cd: CD_DOWN(3.2, 2.3), cnt: CNT(1, 2), size: LIN(70, 88), duration: LIN(3, 4), burnMul: 0.35, knock: 40 },
  { name: '酸雨', archetype: 'zone', rarity: 'rare', mods: ['burn'], cd: CD_DOWN(2.8, 2.0), cnt: CNT(1, 2), size: LIN(76, 96), duration: LIN(3, 4.5), burnMul: 0.4 },
  { name: '雷云', archetype: 'zone', rarity: 'rare', mods: ['chill', 'knock'], cd: CD_DOWN(3.4, 2.4), cnt: CNT(1, 2), size: LIN(80, 100), duration: LIN(3, 4), chillMul: 0.6, knock: 60 },
  // v1.8.0：卡名、受益行和结算都叫虫潮，原型与序号不变。
  { name: '虫潮毒沼', archetype: 'zone', rarity: 'epic', mods: ['burn', 'slowzone'], cd: CD_DOWN(3.0, 2.1), cnt: CNT(1, 3), size: LIN(80, 100), duration: LIN(3.5, 5), burnMul: 0.35 },
  { name: '寒霜裂隙', archetype: 'zone', rarity: 'epic', mods: ['chill', 'web'], cd: CD_DOWN(3.2, 2.3), cnt: CNT(1, 3), size: LIN(84, 104), duration: LIN(3.5, 5), chillMul: 0.5 },
  { name: '炼狱火海', archetype: 'zone', rarity: 'epic', mods: ['burn'], cd: CD_DOWN(2.9, 2.0), cnt: CNT(1, 3), size: LIN(90, 110), duration: LIN(4, 5.5), burnMul: 0.45 },
  { name: '烬王领域', archetype: 'zone', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(3.0, 2.1), cnt: CNT(2, 4), size: LIN(96, 120), duration: LIN(4, 6), burnMul: 0.5, knock: 80, executeAt: 0.1 },
];

// ───────────────────────── lob（抛掷）12 ─────────────────────────
const lob: CatalogRow[] = [
  { name: '石块', archetype: 'lob', rarity: 'common', mods: [], cd: CD_DOWN(2.4, 1.8), cnt: CNT_UP(1), size: LIN(70, 90) },
  { name: '燃烧瓶', archetype: 'lob', rarity: 'common', mods: ['burn'], cd: CD_DOWN(2.6, 1.9), cnt: CNT_UP(1), size: LIN(76, 96), burnMul: 0.3 },
  { name: '臭气弹', archetype: 'lob', rarity: 'common', mods: ['slowzone'], cd: CD_DOWN(2.8, 2.0), cnt: CNT_UP(1), size: LIN(72, 92), duration: LIN(2, 3) },
  { name: '冰瓶', archetype: 'lob', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(2.5, 1.8), cnt: CNT(1, 2), size: LIN(80, 100), chillMul: 0.55 },
  { name: '雷管', archetype: 'lob', rarity: 'uncommon', mods: ['knock'], cd: CD_DOWN(1.75, 1.25), cnt: CNT(1, 2), size: LIN(88, 110), knock: 180 },
  { name: '蜂巢弹', archetype: 'lob', rarity: 'uncommon', mods: [], cd: CD_DOWN(3.0, 2.2), cnt: CNT(1, 3), size: LIN(70, 88), splinter: 4 },
  { name: '熔渣罐', archetype: 'lob', rarity: 'rare', mods: ['burn', 'slowzone'], cd: CD_DOWN(3.2, 2.3), cnt: CNT(1, 2), size: LIN(86, 106), duration: LIN(2.5, 3.5), burnMul: 0.35 },
  { name: '粘性炸弹', archetype: 'lob', rarity: 'rare', mods: ['knock'], cd: CD_DOWN(2.9, 2.1), cnt: CNT(1, 3), size: LIN(90, 110), knock: 220 },
  { name: '酸液球', archetype: 'lob', rarity: 'rare', mods: ['burn'], cd: CD_DOWN(2.6, 1.9), cnt: CNT(2, 3), size: LIN(78, 96), burnMul: 0.4 },
  { name: '集束雷', archetype: 'lob', rarity: 'epic', mods: ['knock'], cd: CD_DOWN(3.4, 2.4), cnt: CNT(2, 4), size: LIN(88, 108), splinter: 6, knock: 160 },
  { name: '霜火雹', archetype: 'lob', rarity: 'epic', mods: ['burn', 'chill'], cd: CD_DOWN(3.0, 2.1), cnt: CNT(2, 4), size: LIN(84, 104), burnMul: 0.3, chillMul: 0.6 },
  { name: '烬王陨石', archetype: 'lob', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(3.6, 2.5), cnt: CNT(2, 4), size: LIN(110, 140), burnMul: 0.5, knock: 240, executeAt: 0.12 },
];

// ───────────────────────── boomerang（折返）12 ─────────────────────────
const boomerang: CatalogRow[] = [
  { name: '木回旋镖', archetype: 'boomerang', rarity: 'common', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT_UP(1), size: LIN(200, 250), speed: 420, radius: 8 },
  { name: '铁镰', archetype: 'boomerang', rarity: 'common', mods: ['knock'], cd: CD_DOWN(2.0, 1.4), cnt: CNT_UP(1), size: LIN(220, 270), speed: 440, radius: 9, knock: 100 },
  { name: '骨刃回旋', archetype: 'boomerang', rarity: 'common', mods: [], cd: CD_DOWN(1.18, 0.85), cnt: CNT(1, 2), size: LIN(200, 260), speed: 500, radius: 7 },
  { name: '火焰弯刀', archetype: 'boomerang', rarity: 'uncommon', mods: ['burn'], cd: CD_DOWN(1.9, 1.3), cnt: CNT(1, 2), size: LIN(210, 260), speed: 440, radius: 9, burnMul: 0.3 },
  { name: '冰环回旋', archetype: 'boomerang', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(1, 3), size: LIN(200, 250), speed: 460, radius: 8, chillMul: 0.6 },
  { name: '双生飞斧', archetype: 'boomerang', rarity: 'uncommon', mods: ['pierce'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(2, 3), size: LIN(230, 280), speed: 420, radius: 10 },
  { name: '燧石锯轮', archetype: 'boomerang', rarity: 'rare', mods: ['knock'], cd: CD_DOWN(1.8, 1.25), cnt: CNT(2, 4), size: LIN(240, 290), speed: 480, radius: 9, knock: 120 },
  { name: '血刃回旋', archetype: 'boomerang', rarity: 'rare', mods: ['lifesteal'], cd: CD_DOWN(1.9, 1.3), cnt: CNT(2, 3), size: LIN(220, 270), speed: 440, radius: 9, lifesteal: 0.06 },
  { name: '雷光飞盘', archetype: 'boomerang', rarity: 'rare', mods: ['burn', 'knock'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(2, 4), size: LIN(250, 300), speed: 500, radius: 9, burnMul: 0.3, knock: 110 },
  { name: '裂空双镰', archetype: 'boomerang', rarity: 'epic', mods: ['pierce', 'knock'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(3, 5), size: LIN(260, 320), speed: 520, radius: 10, knock: 140 },
  { name: '霜火飞轮', archetype: 'boomerang', rarity: 'epic', mods: ['burn', 'chill'], cd: CD_DOWN(1.28, 0.88), cnt: CNT(2, 4), size: LIN(240, 300), speed: 500, radius: 10, burnMul: 0.35, chillMul: 0.6 },
  { name: '烬王飞刃', archetype: 'boomerang', rarity: 'legendary', mods: ['burn', 'execute'], cd: CD_DOWN(1.8, 1.2), cnt: CNT(3, 6), size: LIN(280, 340), speed: 540, radius: 12, burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── summon（召唤）12 ─────────────────────────
const summon: CatalogRow[] = [
  { name: '猎犬哨', archetype: 'summon', rarity: 'common', mods: [], cd: CD_DOWN(6, 4.5), cnt: CNT_UP(1), size: LIN(0, 0), duration: LIN(6, 7), summonSpeed: 240 },
  { name: '食腐鸦', archetype: 'summon', rarity: 'common', mods: [], cd: CD_DOWN(5, 4), cnt: CNT(1, 2), size: LIN(0, 0), duration: LIN(4, 5), summonSpeed: 240 },
  { name: '火蜥蜴', archetype: 'summon', rarity: 'common', mods: ['burn'], cd: CD_DOWN(6.5, 5), cnt: CNT_UP(1), size: LIN(0, 0), duration: LIN(5, 6), summonSpeed: 180, burnMul: 0.3 },
  { name: '碎石傀儡', archetype: 'summon', rarity: 'uncommon', mods: ['knock'], cd: CD_DOWN(3.8, 2.8), cnt: CNT(2, 3), size: LIN(0, 0), duration: LIN(6.5, 7.5), summonSpeed: 215, knock: 130 },
  { name: '冰狐', archetype: 'summon', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(5.5, 4.2), cnt: CNT(1, 2), size: LIN(0, 0), duration: LIN(5, 6), summonSpeed: 230, chillMul: 0.6 },
  { name: '蜂群', archetype: 'summon', rarity: 'uncommon', mods: [], cd: CD_DOWN(5, 3.8), cnt: CNT(2, 3), size: LIN(0, 0), duration: LIN(4, 5), summonSpeed: 260 },
  { name: '熔岩犬', archetype: 'summon', rarity: 'rare', mods: ['burn'], cd: CD_DOWN(6.5, 5), cnt: CNT(1, 2), size: LIN(0, 0), duration: LIN(6, 7), summonSpeed: 200, burnMul: 0.35 },
  { name: '雷隼', archetype: 'summon', rarity: 'rare', mods: ['knock'], cd: CD_DOWN(5.5, 4.2), cnt: CNT(2, 3), size: LIN(0, 0), duration: LIN(5, 6), summonSpeed: 280, knock: 100 },
  { name: '血蝠', archetype: 'summon', rarity: 'rare', mods: ['lifesteal'], cd: CD_DOWN(5, 3.8), cnt: CNT(2, 4), size: LIN(0, 0), duration: LIN(4, 5), summonSpeed: 240, lifesteal: 0.06 },
  { name: '盾卫傀儡', archetype: 'summon', rarity: 'epic', mods: ['knock', 'burn'], cd: CD_DOWN(7.5, 6), cnt: CNT(1, 3), size: LIN(0, 0), duration: LIN(7, 8), summonSpeed: 150, knock: 160, burnMul: 0.3 },
  { name: '霜狼群', archetype: 'summon', rarity: 'epic', mods: ['chill', 'knock'], cd: CD_DOWN(6, 4.5), cnt: CNT(2, 4), size: LIN(0, 0), duration: LIN(6, 7), summonSpeed: 220, chillMul: 0.55, knock: 90 },
  { name: '烬王亲卫', archetype: 'summon', rarity: 'legendary', mods: ['burn', 'execute'], cd: CD_DOWN(7, 5.5), cnt: CNT(2, 4), size: LIN(0, 0), duration: LIN(8, 9), summonSpeed: 210, burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── turret（炮台）6 ─────────────────────────
// v1.0.8：定点炮台——落在玩家前方，生存期内自动射击最近敌人（不跟随）
const turret: CatalogRow[] = [
  { name: '哨戒铆钉枪', archetype: 'turret', rarity: 'common', mods: [], cd: LIN(3.2, 3.2), cnt: CNT_UP(1), size: LIN(280, 300), speed: 520, radius: 4, duration: LIN(6, 7), summonSpeed: 0 },
  { name: '余烬哨塔', archetype: 'turret', rarity: 'uncommon', mods: ['burn'], cd: LIN(3.4, 3.4), cnt: CNT_UP(1), size: LIN(290, 310), speed: 520, radius: 4, duration: LIN(6.5, 7.5), burnMul: 0.3, summonSpeed: 0 },
  { name: '霜钉炮台', archetype: 'turret', rarity: 'uncommon', mods: ['chill'], cd: LIN(3.0, 3.0), cnt: CNT_UP(1), size: LIN(280, 300), speed: 540, radius: 4, duration: LIN(6, 7), chillMul: 0.6, summonSpeed: 0 },
  { name: '双管哨戒', archetype: 'turret', rarity: 'rare', mods: [], cd: LIN(3.6, 3.6), cnt: CNT(1, 2), size: LIN(300, 320), speed: 540, radius: 4, duration: LIN(7, 8), summonSpeed: 0 },
  { name: '雷矛炮台', archetype: 'turret', rarity: 'epic', mods: ['knock', 'pierce'], cd: LIN(3.4, 3.4), cnt: CNT(1, 2), size: LIN(320, 340), speed: 560, radius: 5, duration: LIN(7, 8), knock: 110, summonSpeed: 0 },
  { name: '烬王堡垒', archetype: 'turret', rarity: 'legendary', mods: ['burn', 'execute'], cd: LIN(3.8, 3.8), cnt: CNT(1, 3), size: LIN(340, 360), speed: 560, radius: 5, duration: LIN(8, 9), burnMul: 0.4, executeAt: 0.12, summonSpeed: 0 },
];

// ───────────────────────── aura（光环）12 ─────────────────────────
const aura: CatalogRow[] = [
  { name: '热浪', archetype: 'aura', rarity: 'common', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(70, 90), tick: 0.5, burnMul: 0.3 },
  { name: '寒气', archetype: 'aura', rarity: 'common', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(66, 84), tick: 0.5, chillMul: 0.65 },
  { name: '静电场', archetype: 'aura', rarity: 'common', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(60, 76), tick: 0.45 },
  { name: '灼热光环', archetype: 'aura', rarity: 'uncommon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(80, 100), tick: 0.4, burnMul: 0.35 },
  { name: '斥力场', archetype: 'aura', rarity: 'uncommon', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(74, 94), tick: 0.5, knock: 110 },
  { name: '腐化云', archetype: 'aura', rarity: 'uncommon', mods: ['burn', 'slowzone'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(76, 96), tick: 0.5, burnMul: 0.3 },
  { name: '冰霜领域', archetype: 'aura', rarity: 'rare', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(86, 108), tick: 0.4, chillMul: 0.55 },
  { name: '熔炉', archetype: 'aura', rarity: 'rare', mods: ['burn', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(82, 104), tick: 0.45, burnMul: 0.4, knock: 50 },
  { name: '虹吸光环', archetype: 'aura', rarity: 'rare', mods: ['lifesteal'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(70, 90), tick: 0.4, lifesteal: 0.05 },
  { name: '雷暴领域', archetype: 'aura', rarity: 'epic', mods: ['knock', 'burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(92, 116), tick: 0.38, knock: 90, burnMul: 0.35 },
  { name: '永冻', archetype: 'aura', rarity: 'epic', mods: ['chill', 'web'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(90, 112), tick: 0.4, chillMul: 0.45 },
  { name: '烬王威压', archetype: 'aura', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(100, 126), tick: 0.35, burnMul: 0.45, knock: 120, executeAt: 0.1 },
];

// ───────────────────────── burst（环形弹幕）13 ─────────────────────────
const burst: CatalogRow[] = [
  { name: '碎石散射', archetype: 'burst', rarity: 'common', mods: [], cd: CD_DOWN(1.1, 0.78), cnt: CNT(6, 8), size: LIN(220, 270), speed: 480 },
  { name: '火花环', archetype: 'burst', rarity: 'common', mods: ['burn'], cd: CD_DOWN(2.2, 1.6), cnt: CNT(4, 6), size: LIN(190, 230), speed: 400, burnMul: 0.25 },
  { name: '铁珠喷泉', archetype: 'burst', rarity: 'common', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT(6, 8), size: LIN(180, 220), speed: 460, radius: 3 },
  { name: '冰屑轮', archetype: 'burst', rarity: 'uncommon', mods: ['chill'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(6, 8), size: LIN(200, 240), speed: 420, chillMul: 0.6 },
  { name: '骨针环', archetype: 'burst', rarity: 'uncommon', mods: ['pierce'], cd: CD_DOWN(1.12, 0.78), cnt: CNT(6, 9), size: LIN(220, 270), speed: 480 },
  { name: '爆裂珠', archetype: 'burst', rarity: 'uncommon', mods: ['knock'], cd: CD_DOWN(2.4, 1.7), cnt: CNT(4, 6), size: LIN(190, 230), speed: 380, knock: 120 },
  { name: '烈焰轮', archetype: 'burst', rarity: 'rare', mods: ['burn'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(8, 12), size: LIN(220, 260), speed: 400, burnMul: 0.3 },
  { name: '雷球环', archetype: 'burst', rarity: 'rare', mods: ['knock', 'burn'], cd: CD_DOWN(2.3, 1.6), cnt: CNT(6, 10), size: LIN(210, 250), speed: 420, knock: 100, burnMul: 0.25 },
  { name: '霜火轮', archetype: 'burst', rarity: 'rare', mods: ['burn', 'chill'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(6, 10), size: LIN(220, 260), speed: 410, burnMul: 0.25, chillMul: 0.6 },
  { name: '流星雨', archetype: 'burst', rarity: 'epic', mods: ['burn'], cd: CD_DOWN(1.9, 1.3), cnt: CNT(10, 16), size: LIN(240, 290), speed: 440, burnMul: 0.3 },
  { name: '虚空环', archetype: 'burst', rarity: 'epic', mods: ['pierce', 'knock'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(8, 12), size: LIN(250, 300), speed: 460, knock: 130 },
  { name: '血月轮', archetype: 'burst', rarity: 'epic', mods: ['lifesteal', 'burn'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(8, 14), size: LIN(230, 280), speed: 420, lifesteal: 0.05, burnMul: 0.25 },
  { name: '烬王弹幕', archetype: 'burst', rarity: 'legendary', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(1.8, 1.2), cnt: CNT(12, 18), size: LIN(260, 320), speed: 460, burnMul: 0.3, knock: 110, executeAt: 0.1 },
];

// ───────────────────────── 汇总 ─────────────────────────
const ALL: readonly CatalogRow[] = [...bolt, ...missile, ...orbit, ...nova, ...chain, ...beam, ...zone, ...lob, ...boomerang, ...summon, ...turret, ...aura, ...burst];

/** 按原型偏色相，同原型内按顺序微移，保证图标/HUD 上区分度 */
export const ARCH_HUE: Readonly<Record<Archetype, number>> = {
  bolt: 22,
  missile: 38,
  orbit: 190,
  nova: 0,
  chain: 268,
  beam: 12,
  zone: 95,
  lob: 48,
  boomerang: 160,
  summon: 300,
  turret: 90,
  aura: 215,
  burst: 330,
};
export const RARITY_SAT: Readonly<Record<Rarity, number>> = { common: 55, uncommon: 62, rare: 70, epic: 78, legendary: 88 };
export const RARITY_LIGHT: Readonly<Record<Rarity, number>> = { common: 56, uncommon: 58, rare: 60, epic: 60, legendary: 62 };

/**
 * HSL → #rrggbb。
 * v1.0.8：原来返回 `hsl(h s% l%)` 字符串，但项目的 rgba()/mix()/drawGlow() 只认 #rrggbb，
 * 目录武器的子弹外观解析时会算出错误颜色。统一输出 hex，图标/HUD/子弹共用同一套颜色工具。
 */
export function hsl(h: number, s: number, l: number): string {
  const hh = (((h % 360) + 360) % 360) / 360;
  const ss = Math.max(0, Math.min(1, s / 100));
  const ll = Math.max(0, Math.min(1, l / 100));
  const f = (n: number): number => {
    const k = (n + hh * 12) % 12;
    const a = ss * Math.min(ll, 1 - ll);
    return ll - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  const to = (v: number): string => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

function slugify(_name: string, archetype: Archetype, i: number): string {
  return `g_${archetype}_${String(i).padStart(2, '0')}`;
}

export interface CatalogWeapon extends WeaponSpec {
  readonly rarity: Rarity;
}

/**
 * 由行数据生成目录武器（v1.2 起导出：weapons-v12.ts 的 400 把复用同一套曲线整形 / 预算 / 配色）。
 * firstIndexByArch：各原型 id 的起始序号（1 起），用于让后续批次接着已有编号往后排、不与已有 id 冲突。
 */
export function buildCatalog(rows: readonly CatalogRow[], firstIndexByArch: ReadonlyMap<Archetype, number> = new Map()): CatalogWeapon[] {
  const out: CatalogWeapon[] = [];
  const perArch = new Map<Archetype, number>();
  for (const row of rows) {
    const i = (perArch.get(row.archetype) ?? (firstIndexByArch.get(row.archetype) ?? 1) - 1) + 1;
    perArch.set(row.archetype, i);
    // v1.0 五级曲线统一（Codex）：II 加数量 → III 射速 ×0.76 → IV 射程 ×1.4 → V 再加数量
    // 以设计稿的 Lv1 为锚：count/cd/size 从各自曲线改写为统一形状，再由预算反推伤害（DPS 曲线不变）
    const n1 = Math.max(1, Math.round(row.cnt[0] ?? 1));
    const k = Math.max(1, Math.ceil(n1 / 2));
    const cnt = [n1, n1 + k, n1 + k, n1 + k, n1 + 2 * k];
    const cd1 = row.cd[0] ?? 1;
    // 炮台的冷却决定「同时在场最多几座」（dur/cd），不随等级加速
    const cd = row.archetype === 'turret' ? [cd1, cd1, cd1, cd1, cd1] : [cd1, cd1, cd1 * 0.76, cd1 * 0.76, cd1 * 0.76];
    // 近身型（orbit/aura/nova）与喷火（beam）Lv1 基础范围适度放宽（orbit ≥118、aura ≥126），避免手机风筝时边缘完全打不到怪
    let sz1 = row.size[0] ?? 100;
    if (row.archetype === 'orbit') sz1 = Math.max(118, Math.round(sz1 * 1.35));
    else if (row.archetype === 'aura') sz1 = Math.max(126, Math.round(sz1 * 1.35));
    else if (row.archetype === 'nova') sz1 = Math.round(sz1 * 1.45);
    else if (row.archetype === 'beam') sz1 = Math.round(sz1 * 1.18);
    const size = [sz1, sz1, sz1, sz1 * 1.4, sz1 * 1.4];
    const id = slugify(row.name, row.archetype, i);
    const stats = statsFromBudget({
      id,
      archetype: row.archetype,
      rarity: row.rarity,
      cooldown: cd,
      count: cnt,
      size,
      tick: row.tick,
      speed: row.speed,
      duration: row.duration,
      modifiers: row.mods,
    });
    const hue = ARCH_HUE[row.archetype] + (i - 1) * 6;
    const color = hsl(hue, RARITY_SAT[row.rarity], RARITY_LIGHT[row.rarity]);
    // v1.3：简介由 describeWeapon 生成（出手句 + 修饰短句 + 一级实际数值）；出处先按名字关键词归幕，registry.ts 再统一补齐
    const base = {
      id,
      name: row.name,
      color,
      archetype: row.archetype,
      stats,
      modifiers: row.mods,
      pref: row.pref,
      speed: row.speed,
      radius: row.radius,
      knock: row.knock,
      turnRate: row.turnRate,
      // Codex 批目录行中 spread 使用了角度值（10~88），统一转换为引擎消费的弧度制（≤3 视为已为弧度）
      spread: row.spread !== undefined && row.spread > 3 ? (row.spread * Math.PI) / 180 : row.spread,
      tick: row.tick,
      burnMul: row.burnMul,
      chillMul: row.chillMul,
      chainFall: row.chainFall,
      lifesteal: row.lifesteal,
      executeAt: row.executeAt,
      splinter: row.splinter,
      summonSpeed: row.summonSpeed,
      rarity: row.rarity,
      origin: originByName(row.name),
    };
    out.push({ ...base, summary: describeWeapon(base, 1), rarity: row.rarity });
  }
  return out;
}

/**
 * v1.9 精选构筑池：从原本 156 把核心目录武器中保留每原型最具手感辨识度的代表武器，
 * 剔除重复倍率克隆，使升级池更紧凑、每把武器皆有明确打法定位，同时完整保留角色初武与经典编号。
 */
const CURATED_CORE_WEAPON_IDS: ReadonlySet<string> = new Set([
  'g_bolt_01','g_bolt_04','g_bolt_05','g_bolt_06','g_bolt_07','g_bolt_08','g_bolt_09','g_bolt_10','g_bolt_12','g_bolt_13',
  'g_missile_01','g_missile_02','g_missile_04','g_missile_05','g_missile_06','g_missile_07','g_missile_08','g_missile_09','g_missile_11','g_missile_12','g_missile_13',
  'g_orbit_01','g_orbit_02','g_orbit_04','g_orbit_05','g_orbit_06','g_orbit_08','g_orbit_09','g_orbit_10','g_orbit_12',
  'g_nova_01','g_nova_02','g_nova_04','g_nova_05','g_nova_07','g_nova_11','g_nova_12','g_nova_13',
  'g_chain_01','g_chain_03','g_chain_04','g_chain_05','g_chain_06','g_chain_07','g_chain_08','g_chain_09','g_chain_10','g_chain_11','g_chain_12',
  'g_beam_01','g_beam_02','g_beam_04','g_beam_05','g_beam_06','g_beam_08','g_beam_09','g_beam_11','g_beam_12','g_beam_13',
  'g_zone_01','g_zone_02','g_zone_03','g_zone_04','g_zone_05','g_zone_06','g_zone_07','g_zone_09','g_zone_10','g_zone_11','g_zone_13',
  'g_lob_01','g_lob_02','g_lob_03','g_lob_04','g_lob_05','g_lob_07','g_lob_08','g_lob_09','g_lob_11','g_lob_12',
  'g_boomerang_01','g_boomerang_02','g_boomerang_03','g_boomerang_04','g_boomerang_05','g_boomerang_06','g_boomerang_07','g_boomerang_08','g_boomerang_10','g_boomerang_11','g_boomerang_12',
  'g_summon_01','g_summon_03','g_summon_04','g_summon_05','g_summon_09','g_summon_10','g_summon_11','g_summon_12',
  'g_turret_01','g_turret_02','g_turret_03','g_turret_04','g_turret_05','g_turret_06',
  'g_aura_01','g_aura_02','g_aura_03','g_aura_05','g_aura_06','g_aura_08','g_aura_09','g_aura_11','g_aura_12',
  'g_burst_01','g_burst_02','g_burst_04','g_burst_05','g_burst_06','g_burst_08','g_burst_09','g_burst_11','g_burst_12','g_burst_13',
]);

export const CATALOG_WEAPONS: readonly CatalogWeapon[] = buildCatalog(ALL).filter((w) => CURATED_CORE_WEAPON_IDS.has(w.id));
export const CATALOG_BY_ID: ReadonlyMap<string, CatalogWeapon> = new Map(CATALOG_WEAPONS.map((w) => [w.id, w]));
