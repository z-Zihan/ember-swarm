/**
 * Boss 目录：16 个有阶段机制的 Boss（8 位原避难所前哨关主 + 8 位外环远征关主）。
 * 每个 Boss = 基础属性 + 3 个阶段（按血量切换），每阶段一条技能时间轴。
 * 技能原语覆盖 dash/summon/ring/eggs/scream/aimed/slam/heal/phase/storm/pull/rain 及 8 套场景机关。
 *
 * 谱系（v1.3，世界圣经）：每个 Boss 归一个派系（faction），登场横幅写「烬王 · 热窝 · 虫群的第一位王」；
 * 召唤的小怪取本关已到场的敌人（BossSystem.bossSummonKinds），虫群沿旧线搬家，召来的就是这条街上的虫。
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
  | { kind: 'rain'; count: number; radius: number; damage: number; delay: number }
  // v1.0 外环远征场景机制
  | { kind: 'fold'; count: number; thickness: number; life: number }
  | { kind: 'trace'; count: number; interval: number; life: number }
  | { kind: 'cover'; count: number; hp: number }
  | { kind: 'light'; angle: number; duration: number }
  | { kind: 'gate'; centerAngle: number; width: number; side: 0 | 1 }
  | { kind: 'weft'; count: number; life: number; window: number }
  | { kind: 'mint'; count: number }
  | { kind: 'duty'; seconds: number; allow: number }
  | { kind: 'seal'; length: number; seconds: number }
  | { kind: 'jaw'; spread: number; len: number; axis: number };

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

/** Boss 派系 */
export type BossFaction = '热窝' | '铁甲' | '瓷霜' | '炉税' | '环闸';

/** v1.9 五幕生态脉络：将每幕虫群生态、副关主与终局关主连成一条完整避难所故事线 */
export const FACTION_ECOLOGY: Readonly<Record<BossFaction, { readonly act: number; readonly swarmRole: string; readonly bossLink: string }>> = {
  热窝: { act: 0, swarmRole: '焰蛹与裂角兽啃食余烬管道，替王族清开产卵地', bossLink: '烬之母在热窝产卵，烬王率熔壳卫队护巢并沿旧线突入外环' },
  铁甲: { act: 1, swarmRole: '哨戒晶与护盾虫背负盐铁甲片，为百叶圣甲筑起遮光墙', bossLink: '百叶圣甲借探照灯与掩体统治盐铁车场，失去灯光便失去防线' },
  瓷霜: { act: 2, swarmRole: '冰蛞蝓留下寒泥，再生蛹藏在瓷渠深处供养母巢', bossLink: '经纬寡妇以瓷渠丝网圈养寒脉，维系避难所干涸的水闸' },
  炉税: { act: 3, swarmRole: '自爆蛹充当炉火燃料，巡检虫沿泵站清点每一具尸骸', bossLink: '秤腹仲裁者用步税与炉账衡量活口价值，逼幸存者交出余烬' },
  环闸: { act: 4, swarmRole: '钥卫与封瓷印虫封锁外环总闸，拦截一切逃离者', bossLink: '环钥女爵、封瓷祭主与铰冠帝蠊分层把守总闸，是第七避难所最后的锁' },
};

export interface BossSpec {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly title: string;
  /** 谱系（v1.3）：登场横幅「名字 · 派系 · 头衔」 */
  readonly faction: BossFaction;
  readonly def: EnemyDef;
  readonly phases: readonly BossPhase[];
  /** 登场兜底台词：本关没有 story.bossLine 时才播（v1.3 起横幅正文用 bossLine，见 BossSystem） */
  readonly intro: string;
  /** 阶段切换台词 */
  readonly phaseLines: readonly string[];
}

export const BOSSES: readonly BossSpec[] = [
  // ───── 1. 烬王（5:00）：基础冲锋 + 召小怪 + 三阶段弹环 ─────
  {
    kind: 'boss',
name: '烬王',
    faction: '热窝',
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
    faction: '热窝',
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
    faction: '热窝',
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
    faction: '瓷霜',
    title: '冻住的巨人',
    def: ENEMY_DEFS.icegiant,
    intro: '温度骤降——冰骸苏醒',
    // v1.8.0：命中才减速，脚下不会留下冰区
    phaseLines: ['先离开重击圈，挨砸会走慢', '冰骸：碎冰'],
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
    faction: '炉税',
    title: '饮血的贵族',
    def: ENEMY_DEFS.bloodlord,
    intro: '血腥味——血侯在找你',
    // v1.8.0：回血按时间触发
    phaseLines: ['血侯会自己回血，拉开再集火', '血侯：血宴'],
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
    faction: '铁甲',
    title: '走动的堡垒',
    def: ENEMY_DEFS.bonefort,
    intro: '沉重的脚步——骸甲来了',
    // v1.8.0：二段刚开始时还没有召援，满员时也可能召不出来
    phaseLines: ['留意援军和重击圈', '骸甲：碎甲暴怒'],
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
    faction: '热窝',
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
    faction: '热窝',
    title: '虫群的意志',
    def: ENEMY_DEFS.embergod,
    intro: '灯快亮了——烬神趴在主线上',
    // v1.8.0：进入第二阶段才有拉拽和火雨
    phaseLines: ['拉拽后走出落点圈躲雨', '小心连发弹环和冲锋'],
    phases: [
      { hpAbove: 0.66, cycle: 8, timeline: [{ at: 0.5, move: { kind: 'storm', rings: 3, interval: 0.6, count: 16, speed: 170, damage: 16 } }, { at: 4, move: { kind: 'summon', count: 8, kinds: ['brute', 'shieldbearer'], spread: 160 } }, { at: 6, move: { kind: 'dash', windup: 0.5, duration: 0.5, speedMul: 4 } }] },
      { hpAbove: 0.33, cycle: 7, timeline: [{ at: 0, move: { kind: 'pull', radius: 320, strength: 0.6 } }, { at: 1.5, move: { kind: 'ring', count: 20, speed: 200, damage: 18 } }, { at: 3.5, move: { kind: 'rain', count: 14, radius: 360, damage: 20, delay: 0.7 } }, { at: 5.5, move: { kind: 'heal', ratio: 0.02 } }] },
      { hpAbove: 0, cycle: 6, speedMul: 1.3, timeline: [{ at: 0, move: { kind: 'storm', rings: 5, interval: 0.4, count: 18, speed: 200, damage: 18 } }, { at: 2.5, move: { kind: 'dash', windup: 0.3, duration: 0.65, speedMul: 5 } }, { at: 4, move: { kind: 'summon', count: 10, kinds: ['bomber', 'splitter'], spread: 200 } }] },
    ],
  },
  // ───────────────────────── v1.0 外环远征（Codex 设计） ─────────────────────────
  {
    kind: 'foldbeast', name: '折脊兽', faction: '铁甲', title: '活地籍', def: ENEMY_DEFS.foldbeast,
    intro: '地面在动——它把地图折起来',
    // v1.8.0：墙线随机摆放，不一定围住玩家
    phaseLines: ['墙要升起来了，先离开墙线', '三面墙要升起来了'],
    phases: [
      { hpAbove: 0.65, cycle: 10, timeline: [{ at: 0, move: { kind: 'fold', count: 2, thickness: 24, life: 3 } }, { at: 5, move: { kind: 'fold', count: 2, thickness: 24, life: 3 } }] },
      { hpAbove: 0.3, cycle: 10, timeline: [{ at: 0, move: { kind: 'fold', count: 2, thickness: 28, life: 3 } }, { at: 5, move: { kind: 'fold', count: 3, thickness: 20, life: 3 } }] },
      { hpAbove: 0, cycle: 9, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'fold', count: 3, thickness: 24, life: 3 } }, { at: 4.5, move: { kind: 'fold', count: 2, thickness: 32, life: 3 } }] },
    ],
  },
  {
    kind: 'tracemoth', name: '拾迹螟', faction: '铁甲', title: '昨日的脚印', def: ENEMY_DEFS.tracemoth,
    intro: '它在收集你走过的路',
    phaseLines: ['拾迹螟：脚印更密了', '拾迹螟：别回头'],
    phases: [
      { hpAbove: 0.65, cycle: 11, timeline: [{ at: 0, move: { kind: 'trace', count: 4, interval: 0.65, life: 1 } }, { at: 6, move: { kind: 'trace', count: 3, interval: 0.55, life: 1 } }] },
      { hpAbove: 0.3, cycle: 10, timeline: [{ at: 0, move: { kind: 'trace', count: 5, interval: 0.5, life: 1.2 } }, { at: 5, move: { kind: 'trace', count: 4, interval: 0.5, life: 1.2 } }] },
      { hpAbove: 0, cycle: 9, speedMul: 1.15, timeline: [{ at: 0, move: { kind: 'trace', count: 5, interval: 0.42, life: 1.3 } }, { at: 4.5, move: { kind: 'trace', count: 5, interval: 0.42, life: 1.3 } }] },
    ],
  },
  {
    kind: 'louverbeetle', name: '百叶圣甲', faction: '铁甲', title: '日蚀看守', def: ENEMY_DEFS.louverbeetle,
    intro: '灯亮了——站到影子里',
    phaseLines: ['百叶圣甲：光更亮了', '百叶圣甲：最后一盏'],
    phases: [
      { hpAbove: 0.65, cycle: 12, timeline: [{ at: 0, move: { kind: 'cover', count: 3, hp: 3 } }, { at: 3, move: { kind: 'light', angle: 0, duration: 1.5 } }, { at: 8, move: { kind: 'light', angle: 0, duration: 1 } }] },
      { hpAbove: 0.3, cycle: 12, timeline: [{ at: 0, move: { kind: 'cover', count: 4, hp: 2 } }, { at: 3, move: { kind: 'light', angle: 0, duration: 1.4 } }, { at: 8, move: { kind: 'light', angle: 180, duration: 1.4 } }] },
      { hpAbove: 0, cycle: 12, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'cover', count: 4, hp: 2 } }, { at: 3, move: { kind: 'light', angle: 0, duration: 1.5 } }, { at: 7, move: { kind: 'light', angle: 90, duration: 1.5 } }] },
    ],
  },
  {
    kind: 'keyduchess', name: '环钥女爵', faction: '瓷霜', title: '灰界司阀', def: ENEMY_DEFS.keyduchess,
    // v1.8.0：站位只看女爵脚下的金圈。
    intro: '看她脚下的金圈，站到亮处',
    phaseLines: ['环钥女爵：门开了', '环钥女爵：换边'],
    phases: [
      { hpAbove: 0.65, cycle: 12, timeline: [{ at: 0, move: { kind: 'gate', centerAngle: 0, width: 1.5, side: 0 } }, { at: 6, move: { kind: 'gate', centerAngle: 90, width: 1.5, side: 1 } }] },
      { hpAbove: 0.3, cycle: 11, timeline: [{ at: 0, move: { kind: 'gate', centerAngle: 45, width: 1.3, side: 1 } }, { at: 5.5, move: { kind: 'gate', centerAngle: 135, width: 1.3, side: 0 } }] },
      { hpAbove: 0, cycle: 10, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'gate', centerAngle: 90, width: 1.1, side: 0 } }, { at: 5, move: { kind: 'gate', centerAngle: 180, width: 1.1, side: 1 } }] },
    ],
  },
  {
    kind: 'weaverwidow', name: '经纬寡妇', faction: '瓷霜', title: '缝城人', def: ENEMY_DEFS.weaverwidow,
    intro: '她在布线——别碰',
    phaseLines: ['经纬寡妇：线多了', '经纬寡妇：找白线头'],
    phases: [
      { hpAbove: 0.65, cycle: 12, timeline: [{ at: 0, move: { kind: 'weft', count: 1, life: 4, window: 2.2 } }, { at: 6, move: { kind: 'weft', count: 1, life: 4, window: 2.2 } }] },
      { hpAbove: 0.3, cycle: 12, timeline: [{ at: 0, move: { kind: 'weft', count: 2, life: 4, window: 2 } }, { at: 6, move: { kind: 'weft', count: 1, life: 4, window: 2 } }] },
      { hpAbove: 0, cycle: 11, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'weft', count: 2, life: 3.8, window: 1.8 } }, { at: 5.5, move: { kind: 'weft', count: 2, life: 3.8, window: 1.8 } }] },
    ],
  },
  {
    kind: 'scalearbiter', name: '秤腹仲裁者', faction: '炉税', title: '步税官', def: ENEMY_DEFS.scalearbiter,
    intro: '它在数你的脚步',
    phaseLines: ['仲裁者：税更重了', '仲裁者：停一步'],
    phases: [
      { hpAbove: 0.65, cycle: 12, timeline: [{ at: 0, move: { kind: 'mint', count: 2 } }, { at: 1, move: { kind: 'duty', seconds: 4, allow: 220 } }, { at: 7, move: { kind: 'duty', seconds: 3, allow: 180 } }] },
      { hpAbove: 0.3, cycle: 12, timeline: [{ at: 0, move: { kind: 'mint', count: 2 } }, { at: 1, move: { kind: 'duty', seconds: 4, allow: 190 } }, { at: 7, move: { kind: 'duty', seconds: 3, allow: 150 } }] },
      { hpAbove: 0, cycle: 11, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'mint', count: 2 } }, { at: 1, move: { kind: 'duty', seconds: 3.5, allow: 155 } }, { at: 6, move: { kind: 'duty', seconds: 3.5, allow: 155 } }] },
    ],
  },
  {
    kind: 'sealpriest', name: '封瓷祭主', faction: '瓷霜', title: '三印之壳', def: ENEMY_DEFS.sealpriest,
    intro: '壳上有三道印',
    phaseLines: ['祭主：顺序变了', '祭主：最后一把'],
    phases: [
      { hpAbove: 0.65, cycle: 14, timeline: [{ at: 0, move: { kind: 'seal', length: 2, seconds: 7 } }, { at: 10, move: { kind: 'seal', length: 1, seconds: 3 } }] },
      { hpAbove: 0.3, cycle: 14, timeline: [{ at: 0, move: { kind: 'seal', length: 3, seconds: 8 } }, { at: 10, move: { kind: 'seal', length: 1, seconds: 3 } }] },
      { hpAbove: 0, cycle: 13, speedMul: 1.1, timeline: [{ at: 0, move: { kind: 'seal', length: 3, seconds: 7 } }, { at: 9, move: { kind: 'seal', length: 2, seconds: 3.5 } }] },
    ],
  },
  {
    kind: 'jawemperor', name: '铰冠帝蠊', faction: '环闸', title: '落幕剪', def: ENEMY_DEFS.jawemperor,
    intro: '剪颚张开了',
    // v1.8.0：缩短的是间隔，闭合速度不变
    phaseLines: ['帝蠊收颚的间隔短了', '帝蠊：三连剪'],
    phases: [
      { hpAbove: 0.65, cycle: 10, timeline: [{ at: 0, move: { kind: 'jaw', spread: 70, len: 98, axis: 0 } }, { at: 5, move: { kind: 'jaw', spread: 70, len: 98, axis: 90 } }] },
      { hpAbove: 0.3, cycle: 9, timeline: [{ at: 0, move: { kind: 'jaw', spread: 85, len: 106, axis: 45 } }, { at: 4.5, move: { kind: 'jaw', spread: 70, len: 110, axis: 135 } }] },
      { hpAbove: 0, cycle: 9, speedMul: 1.15, timeline: [{ at: 0, move: { kind: 'jaw', spread: 90, len: 112, axis: 0 } }, { at: 3, move: { kind: 'jaw', spread: 65, len: 100, axis: 90 } }, { at: 6, move: { kind: 'jaw', spread: 75, len: 108, axis: 180 } }] },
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
