/**
 * Boss 目录（v0.9）：8 个有阶段机制的 Boss。
 * 每个 Boss = 基础属性 + 2~3 个阶段（按血量切换），每阶段一条技能时间轴。
 * 技能原语复用 Enemy 既有机制：dash（冲锋）/ summon（召小怪）/ ring（环形弹）/ eggs（产卵）/ scream（尖啸召潮）
 * / barrage（瞄准弹）/ slam（落地冲击波）/ heal（回血）/ phase（虚化）。
 * 世界侧由 BossSystem 按时间轴驱动；Enemy 原有 dash/summonInterval 置 0，避免双触发。
 */
import { ENEMY_DEFS, type EnemyDef, type EnemyKind } from '../entities/Enemy';

export type BossMove =
  | { kind: 'summon'; count: number; kinds: readonly EnemyKind[]; spread: number }
  | { kind: 'ring'; count: number; speed: number; damage: number; offset?: number }
  | { kind: 'aimed'; count: number; speed: number; damage: number; spread: number }
  | { kind: 'dash'; windup: number; duration: number; speedMul: number }
  | { kind: 'eggs'; count: number; hatch: number }
  | { kind: 'scream'; count: number; kinds: readonly EnemyKind[] }
  | { kind: 'slam'; radius: number; damage: number; slow?: number }
  | { kind: 'heal'; ratio: number }
  | { kind: 'phase'; duration: number }
  | { kind: 'storm'; rings: number; interval: number; count: number; speed: number; damage: number }
  | { kind: 'pull'; radius: number; strength: number }
  | { kind: 'rain'; count: number; radius: number; damage: number; delay: number };

export interface BossPhase {
  /** 进入该阶段的血量阈值（占比，1 = 开局） */
  readonly hpAbove: number;
  /** 技能时间轴：循环执行 */
  readonly timeline: readonly { at: number; move: BossMove }[];
  /** 时间轴周期长度（秒） */
  readonly cycle: number;
  /** 该阶段的移速倍率 */
  readonly speedMul?: number;
}

export interface BossSpec {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly title: string;
  readonly def: EnemyDef;
  readonly phases: readonly BossPhase[];
  /** 登场台词（HUD 横幅） */
  readonly intro: string;
  /** 阶段切换台词 */
  readonly phaseLines: readonly string[];
}

export const BOSSES: readonly BossSpec[] = [
  // ───── 1. 烬王（5:00）：基础冲锋 + 召小怪 + 三阶段弹环 ─────
  {
    kind: 'boss',
    name: '烬王',
    title: '虫群的第一位王',
    def: ENEMY_DEFS.boss,
    intro: '地面在震——烬王来了',
    phaseLines: ['烬王怒了：召唤变多', '烬王狂暴：弹环 + 冲锋'],
    phases: [
      { hpAbove: 0.6, cycle: 7, timeline: [{ at: 1, move: { kind: 'dash', windup: 0.6, duration: 0.45, speedMul: 3.4 } }, { at: 4, move: { kind: 'summon', count: 6, kinds: ['swarmer'], spread: 120 } }] },
      { hpAbove: 0.3, cycle: 6, timeline: [{ at: 0.5, move: { kind: 'summon', count: 8, kinds: ['swarmer', 'brute'], spread: 140 } }, { at: 3, move: { kind: 'ring', count: 14, speed: 160, damage: 12 } }, { at: 5, move: { kind: 'dash', windup: 0.5, duration: 0.5, speedMul: 3.8 } }] },
      { hpAbove: 0, cycle: 5, speedMul: 1.2, timeline: [{ at: 0, move: { kind: 'ring', count: 18, speed: 180, damage: 12, offset: 0.2 } }, { at: 2, move: { kind: 'dash', windup: 0.4, duration: 0.55, speedMul: 4.2 } }, { at: 3.5, move: { kind: 'summon', count: 6, kinds: ['swarmer', 'bomber'], spread: 160 } }] },
    ],
  },
  // ───── 2. 烬之母（10:00）：产卵 + 环弹，三阶段孵化加速 ─────
  {
    kind: 'broodmother',
    name: '烬之母',
    title: '万卵之源',
    def: ENEMY_DEFS.broodmother,
    intro: '她在产卵——别让卵孵化',
    phaseLines: ['烬之母：孵化更快了', '烬之母：卵海'],
    phases: [
      { hpAbove: 0.65, cycle: 8, timeline: [{ at: 1, move: { kind: 'eggs', count: 5, hatch: 0.9 } }, { at: 5, move: { kind: 'ring', count: 12, speed: 150, damage: 12 } }] },
      { hpAbove: 0.35, cycle: 7, timeline: [{ at: 0.5, move: { kind: 'eggs', count: 7, hatch: 0.7 } }, { at: 3, move: { kind: 'summon', count: 6, kinds: ['splitter'], spread: 120 } }, { at: 5, move: { kind: 'ring', count: 16, speed: 170, damage: 12, offset: 0.3 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.15, timeline: [{ at: 0, move: { kind: 'eggs', count: 10, hatch: 0.55 } }, { at: 2.5, move: { kind: 'ring', count: 14, speed: 180, damage: 14, offset: 0.15 } }, { at: 4, move: { kind: 'ring', count: 14, speed: 180, damage: 14, offset: 0.5 } }] },
    ],
  },
  // ───── 3. 雷冠（新增）：弹幕 + 冲锋 + 雨点 ─────
  {
    kind: 'thorncrown',
    name: '雷冠',
    title: '带电的王',
    def: ENEMY_DEFS.thorncrown,
    intro: '空气在嗡鸣——雷冠降临',
    phaseLines: ['雷冠：电雨', '雷冠：过载'],
    phases: [
      { hpAbove: 0.6, cycle: 7, timeline: [{ at: 0.5, move: { kind: 'aimed', count: 5, speed: 260, damage: 14, spread: 0.35 } }, { at: 3.5, move: { kind: 'dash', windup: 0.45, duration: 0.5, speedMul: 4 } }] },
      { hpAbove: 0.3, cycle: 7, timeline: [{ at: 0, move: { kind: 'rain', count: 10, radius: 300, damage: 16, delay: 0.9 } }, { at: 3, move: { kind: 'aimed', count: 7, speed: 280, damage: 14, spread: 0.5 } }, { at: 5, move: { kind: 'dash', windup: 0.4, duration: 0.55, speedMul: 4.4 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.2, timeline: [{ at: 0, move: { kind: 'storm', rings: 4, interval: 0.5, count: 16, speed: 170, damage: 14 } }, { at: 3.5, move: { kind: 'rain', count: 14, radius: 340, damage: 18, delay: 0.8 } }] },
    ],
  },
  // ───── 4. 冰骸（新增）：减速 + 冲击波 + 冰环 ─────
  {
    kind: 'icegiant',
    name: '冰骸',
    title: '冻住的巨人',
    def: ENEMY_DEFS.icegiant,
    intro: '温度骤降——冰骸苏醒',
    phaseLines: ['冰骸：地面结冰', '冰骸：碎冰'],
    phases: [
      { hpAbove: 0.6, cycle: 8, timeline: [{ at: 1, move: { kind: 'slam', radius: 200, damage: 24, slow: 0.6 } }, { at: 4.5, move: { kind: 'ring', count: 12, speed: 140, damage: 14, offset: 0.25 } }] },
      { hpAbove: 0.3, cycle: 7, timeline: [{ at: 0.5, move: { kind: 'slam', radius: 240, damage: 26, slow: 0.5 } }, { at: 3, move: { kind: 'summon', count: 6, kinds: ['slime'], spread: 140 } }, { at: 5, move: { kind: 'ring', count: 18, speed: 160, damage: 14, offset: 0.1 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'ring', count: 20, speed: 170, damage: 16 } }, { at: 2, move: { kind: 'slam', radius: 280, damage: 30, slow: 0.4 } }, { at: 4, move: { kind: 'ring', count: 20, speed: 170, damage: 16, offset: 0.5 } }] },
    ],
  },
  // ───── 5. 血侯（新增）：吸血 + 拉拽 + 回血 ─────
  {
    kind: 'bloodlord',
    name: '血侯',
    title: '饮血的贵族',
    def: ENEMY_DEFS.bloodlord,
    intro: '血腥味——血侯在找你',
    phaseLines: ['血侯：渴了', '血侯：血宴'],
    phases: [
      { hpAbove: 0.6, cycle: 8, timeline: [{ at: 1, move: { kind: 'pull', radius: 260, strength: 0.5 } }, { at: 3, move: { kind: 'aimed', count: 6, speed: 240, damage: 16, spread: 0.3 } }, { at: 6, move: { kind: 'heal', ratio: 0.02 } }] },
      { hpAbove: 0.3, cycle: 7, timeline: [{ at: 0.5, move: { kind: 'pull', radius: 300, strength: 0.6 } }, { at: 2.5, move: { kind: 'dash', windup: 0.4, duration: 0.5, speedMul: 4.2 } }, { at: 5, move: { kind: 'heal', ratio: 0.025 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.25, timeline: [{ at: 0, move: { kind: 'pull', radius: 340, strength: 0.7 } }, { at: 1.5, move: { kind: 'ring', count: 18, speed: 200, damage: 16 } }, { at: 4, move: { kind: 'dash', windup: 0.35, duration: 0.6, speedMul: 4.6 } }, { at: 5.5, move: { kind: 'heal', ratio: 0.03 } }] },
    ],
  },
  // ───── 6. 骸甲（新增）：护盾 + 召唤盾兵 + 冲击 ─────
  {
    kind: 'bonefort',
    name: '骸甲',
    title: '走动的堡垒',
    def: ENEMY_DEFS.bonefort,
    intro: '沉重的脚步——骸甲来了',
    phaseLines: ['骸甲：盾兵列阵', '骸甲：碎甲暴怒'],
    phases: [
      { hpAbove: 0.6, cycle: 9, timeline: [{ at: 1, move: { kind: 'summon', count: 4, kinds: ['shieldbearer'], spread: 100 } }, { at: 4, move: { kind: 'slam', radius: 220, damage: 28 } }] },
      { hpAbove: 0.3, cycle: 8, timeline: [{ at: 0.5, move: { kind: 'summon', count: 6, kinds: ['shieldbearer', 'brute'], spread: 140 } }, { at: 3, move: { kind: 'dash', windup: 0.7, duration: 0.6, speedMul: 3.6 } }, { at: 6, move: { kind: 'slam', radius: 260, damage: 30 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.2, timeline: [{ at: 0, move: { kind: 'ring', count: 20, speed: 170, damage: 18 } }, { at: 2, move: { kind: 'summon', count: 8, kinds: ['shieldbearer'], spread: 180 } }, { at: 4, move: { kind: 'slam', radius: 300, damage: 34 } }] },
    ],
  },
  // ───── 7. 焰蛹（新增）：尖啸召潮 + 产卵 + 火雨 ─────
  {
    kind: 'emberbrood',
    name: '焰蛹',
    title: '燃烧的巢',
    def: ENEMY_DEFS.emberbrood,
    intro: '巢在烧——焰蛹醒了',
    phaseLines: ['焰蛹：尖叫', '焰蛹：火雨'],
    phases: [
      { hpAbove: 0.6, cycle: 8, timeline: [{ at: 1, move: { kind: 'eggs', count: 6, hatch: 0.8 } }, { at: 4, move: { kind: 'scream', count: 10, kinds: ['swarmer'] } }] },
      { hpAbove: 0.3, cycle: 7, timeline: [{ at: 0.5, move: { kind: 'scream', count: 12, kinds: ['swarmer', 'bomber'] } }, { at: 3, move: { kind: 'rain', count: 12, radius: 320, damage: 18, delay: 0.8 } }, { at: 5, move: { kind: 'eggs', count: 8, hatch: 0.6 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.15, timeline: [{ at: 0, move: { kind: 'rain', count: 16, radius: 360, damage: 20, delay: 0.7 } }, { at: 2, move: { kind: 'scream', count: 14, kinds: ['swarmer', 'splitter'] } }, { at: 4, move: { kind: 'ring', count: 16, speed: 190, damage: 16 } }] },
    ],
  },
  // ───── 8. 烬神（最终）：全部招式 ─────
  {
    kind: 'embergod',
    name: '烬神',
    title: '虫群的意志',
    def: ENEMY_DEFS.embergod,
    intro: '天亮了——但烬神挡在路上',
    phaseLines: ['烬神：第一阶段', '烬神：终焉'],
    phases: [
      { hpAbove: 0.66, cycle: 8, timeline: [{ at: 0.5, move: { kind: 'storm', rings: 3, interval: 0.6, count: 16, speed: 170, damage: 16 } }, { at: 4, move: { kind: 'summon', count: 8, kinds: ['brute', 'shieldbearer'], spread: 160 } }, { at: 6, move: { kind: 'dash', windup: 0.5, duration: 0.5, speedMul: 4 } }] },
      { hpAbove: 0.33, cycle: 7, timeline: [{ at: 0, move: { kind: 'pull', radius: 320, strength: 0.6 } }, { at: 1.5, move: { kind: 'ring', count: 20, speed: 200, damage: 18 } }, { at: 3.5, move: { kind: 'rain', count: 14, radius: 360, damage: 20, delay: 0.7 } }, { at: 5.5, move: { kind: 'heal', ratio: 0.02 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.3, timeline: [{ at: 0, move: { kind: 'storm', rings: 5, interval: 0.4, count: 18, speed: 200, damage: 18 } }, { at: 2.5, move: { kind: 'dash', windup: 0.3, duration: 0.65, speedMul: 5 } }, { at: 4, move: { kind: 'summon', count: 10, kinds: ['bomber', 'splitter'], spread: 200 } }] },
    ],
  },
];

export const BOSS_BY_KIND = new Map<BossSpec['kind'], BossSpec[]>();
for (const b of BOSSES) {
  const arr = BOSS_BY_KIND.get(b.kind) ?? [];
  arr.push(b);
  BOSS_BY_KIND.set(b.kind, arr);
}

/** 登场顺序（与 CONFIG.waves.bossTimes 对齐；超出时循环最后一个） */
export const BOSS_ORDER: readonly BossSpec[] = BOSSES;
