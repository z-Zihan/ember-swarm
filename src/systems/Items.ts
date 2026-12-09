/**
 * 道具（v1.2，子涵 2026-12-09：「道具种类还是太少，来来回回就那么几个」）。
 *
 * - 400 件可重复获得的「装备类道具」：Codex 批 200 + CC 批 200，同一道具最多升到 max 级；
 * - 效果只用 ITEM_EFFECT_KEYS 里的 32 个键：倍率键按等级累乘、增量键按等级累加（见 itemBonuses）；
 * - 玩家身上记 items: Record<id, level>；道具以「道具」类升级卡出现（key = `item:<id>`，见 Upgrades.itemOption）；
 * - 玩家侧键在 Passives.computeModifiers 并入 PlayerModifiers；世界侧 8 个键由 World.refreshItemMods 并入 difficulty；
 *   其余战斗键在各自的结算点乘入（见各处「v1.2 道具」注释）。
 *
 * 本文件不 import 任何运行时模块（只引类型），避免和 Rewards / Combat / 注册表形成模块环。
 */
import type { BuildPref } from './BuildPrefs';

export type ItemEffectKey =
  | 'playerDamageMul' | 'playerSpeedMul' | 'playerCooldownMul' | 'playerPickupMul' | 'playerHpMul'
  | 'playerCritAdd' | 'playerLifestealAdd' | 'playerArmorAdd' | 'playerRegenAdd'
  | 'xpGainMul' | 'creditMul' | 'chestChanceMul' | 'healMul' | 'dodgeAdd'
  | 'summonDamageMul' | 'summonSpeedMul' | 'summonCountAdd' | 'turretDamageMul' | 'turretFireRateMul'
  | 'thornsMul' | 'meleeAreaMul' | 'knockMul' | 'projSpeedMul' | 'projSizeMul' | 'critDamageMul'
  | 'burnMul' | 'chillMul' | 'zoneAreaMul'
  | 'enemySpeedMul' | 'eliteChanceMul' | 'enemyKnockResistAdd' | 'hordeIntervalMul';

export type ItemEffects = Readonly<Partial<Record<ItemEffectKey, number>>>;

/** 全部效果键（32 个）；道具数据里出现其它键会在 tsc 阶段报错 */
export const ITEM_EFFECT_KEYS: readonly ItemEffectKey[] = [
  'playerDamageMul', 'playerSpeedMul', 'playerCooldownMul', 'playerPickupMul', 'playerHpMul',
  'playerCritAdd', 'playerLifestealAdd', 'playerArmorAdd', 'playerRegenAdd',
  'xpGainMul', 'creditMul', 'chestChanceMul', 'healMul', 'dodgeAdd',
  'summonDamageMul', 'summonSpeedMul', 'summonCountAdd', 'turretDamageMul', 'turretFireRateMul',
  'thornsMul', 'meleeAreaMul', 'knockMul', 'projSpeedMul', 'projSizeMul', 'critDamageMul',
  'burnMul', 'chillMul', 'zoneAreaMul',
  'enemySpeedMul', 'eliteChanceMul', 'enemyKnockResistAdd', 'hordeIntervalMul',
];

/** 增量键（按等级累加）；其余都是倍率键（按等级累乘） */
export const ITEM_ADD_KEYS: ReadonlySet<string> = new Set<ItemEffectKey>([
  'playerCritAdd', 'playerLifestealAdd', 'playerArmorAdd', 'playerRegenAdd', 'dodgeAdd', 'summonCountAdd', 'enemyKnockResistAdd',
]);

/** 世界侧键：由 World 并入 difficulty（刷怪 / 敌人 / 结算读取那里） */
export const ITEM_WORLD_KEYS: readonly ItemEffectKey[] = ['xpGainMul', 'creditMul', 'chestChanceMul', 'hordeIntervalMul', 'eliteChanceMul', 'enemySpeedMul', 'enemyKnockResistAdd'];

export type ItemRarity = 1 | 2 | 3 | 4 | 5;

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly rarity: ItemRarity;
  /** 流派归属：升级池里玩家选了该流派时，这张道具卡权重 ×2 */
  readonly pref: BuildPref;
  /** 最高等级 */
  readonly max: number;
  /** 每级效果 */
  readonly effects: ItemEffects;
  /** 卡面文案 */
  readonly desc: string;
  /** 卡面主色（按稀有度） */
  readonly color: string;
}

/** 道具主色（与 Rewards.RARITY_COLOR 同值；这里不 import Rewards 以免模块环） */
export const ITEM_RARITY_COLOR: Readonly<Record<ItemRarity, string>> = { 1: '#B9B5AC', 2: '#8BCAA1', 3: '#93BFFF', 4: '#C9A6F1', 5: '#FFD878' };

const I = (id: string, name: string, rarity: ItemRarity, pref: BuildPref, max: number, effects: ItemEffects, desc: string): ItemDef => ({
  id, name, rarity, pref, max, effects, desc, color: ITEM_RARITY_COLOR[rarity],
});

/** Codex 批 200 件：设计稿数据原样（i001 ~ i200） */
export const CODEX_ITEMS: readonly ItemDef[] = [
  I('i001', '灰窑长柄', 1, 'melee', 3, { meleeAreaMul: 1.06 }, '每级使近战范围扩大6%。'),
  I('i002', '盐壳护肘', 1, 'melee', 3, { thornsMul: 1.11 }, '每级使反伤提高11%。'),
  I('i003', '环城门槌头', 1, 'melee', 3, { knockMul: 1.12 }, '每级使击退力度提高12%。'),
  I('i004', '瓷片肩搭', 1, 'melee', 3, { thornsMul: 1.12 }, '每级使反伤提高12%。'),
  I('i005', '虫节接杆', 1, 'melee', 3, { meleeAreaMul: 1.07 }, '每级使近战范围扩大7%。'),
  I('i006', '锈铁秤砣', 1, 'melee', 3, { knockMul: 1.13 }, '每级使击退力度提高13%。'),
  I('i007', '灰驿甩绳', 1, 'melee', 3, { meleeAreaMul: 1.08 }, '每级使近战范围扩大8%。'),
  I('i008', '倒齿骨扣', 1, 'melee', 3, { thornsMul: 1.13 }, '每级使反伤提高13%。'),
  I('i009', '废钟撞木', 1, 'melee', 3, { knockMul: 1.14 }, '每级使击退力度提高14%。'),
  I('i010', '焦糖缠腕布', 1, 'melee', 3, { knockMul: 1.1, playerHpMul: 1.06 }, '每级使击退力度提高10%、生命上限提高6%。'),
  I('i011', '灰雀尾翎', 1, 'ranged', 3, { projSpeedMul: 1.08 }, '每级使投射物速度提高8%。'),
  I('i012', '盐花扩口圈', 1, 'ranged', 3, { projSizeMul: 1.06 }, '每级使投射物尺寸增大6%。'),
  I('i013', '虫眼刻度片', 1, 'ranged', 3, { critDamageMul: 1.1 }, '每级使暴击伤害提高10%。'),
  I('i014', '瓷燕导流片', 1, 'ranged', 3, { projSpeedMul: 1.09 }, '每级使投射物速度提高9%。'),
  I('i015', '灰港宽模', 1, 'ranged', 3, { projSizeMul: 1.07 }, '每级使投射物尺寸增大7%。'),
  I('i016', '税吏单眼镜', 1, 'ranged', 3, { critDamageMul: 1.11 }, '每级使暴击伤害提高11%。'),
  I('i017', '骨梭滑套', 1, 'ranged', 3, { projSpeedMul: 1.1 }, '每级使投射物速度提高10%。'),
  I('i018', '琥珀鼓珠', 1, 'ranged', 3, { projSizeMul: 1.08 }, '每级使投射物尺寸增大8%。'),
  I('i019', '环城缺角准星', 1, 'ranged', 3, { critDamageMul: 1.12 }, '每级使暴击伤害提高12%。'),
  I('i020', '霜邮风向带', 1, 'ranged', 3, { projSpeedMul: 1.08, playerSpeedMul: 1.04 }, '每级使投射物速度提高8%、移速提高4%。'),
  I('i021', '焦糖饲块', 1, 'summon', 3, { summonDamageMul: 1.08 }, '每级使召唤物伤害提高8%。'),
  I('i022', '灰蛾引路铃', 1, 'summon', 3, { summonSpeedMul: 1.05 }, '每级使召唤物移速提高5%。'),
  I('i023', '盐巢磨牙石', 1, 'summon', 3, { summonDamageMul: 1.09 }, '每级使召唤物伤害提高9%。'),
  I('i024', '虫童赶群哨', 1, 'summon', 3, { summonSpeedMul: 1.06 }, '每级使召唤物移速提高6%。'),
  I('i025', '破口育蛹盅', 1, 'summon', 3, { summonCountAdd: 0.34 }, '每级积攒0.34个召唤名额，满三级增加一只。'),
  I('i026', '骨粉食槽', 1, 'summon', 3, { summonDamageMul: 1.1 }, '每级使召唤物伤害提高10%。'),
  I('i027', '霜蚁脚环', 1, 'summon', 3, { summonSpeedMul: 1.07 }, '每级使召唤物移速提高7%。'),
  I('i028', '余烬舔砖', 1, 'summon', 3, { summonDamageMul: 1.11 }, '每级使召唤物伤害提高11%。'),
  I('i029', '旧巢行军旗', 1, 'summon', 3, { summonSpeedMul: 1.08 }, '每级使召唤物移速提高8%。'),
  I('i030', '护巢铁食盆', 1, 'summon', 3, { summonDamageMul: 1.08, playerArmorAdd: 0.03 }, '每级使召唤物伤害提高8%、护甲增加3个百分点。'),
  I('i031', '余火棉团', 1, 'element', 3, { burnMul: 1.1 }, '每级使灼烧效果增强10%。'),
  I('i032', '藏霜瓷瓶', 1, 'element', 3, { chillMul: 1.1 }, '每级使寒冷效果增强10%。'),
  I('i033', '漏灰筛盘', 1, 'element', 3, { zoneAreaMul: 1.08 }, '每级使持续区域扩大8%。'),
  I('i034', '焦糖灯芯', 1, 'element', 3, { burnMul: 1.11 }, '每级使灼烧效果增强11%。'),
  I('i035', '冰窖门钉', 1, 'element', 3, { chillMul: 1.11 }, '每级使寒冷效果增强11%。'),
  I('i036', '盐场扬斗', 1, 'element', 3, { zoneAreaMul: 1.09 }, '每级使持续区域扩大9%。'),
  I('i037', '烬窑封泥', 1, 'element', 3, { burnMul: 1.12 }, '每级使灼烧效果增强12%。'),
  I('i038', '霜纹汤匙', 1, 'element', 3, { chillMul: 1.12 }, '每级使寒冷效果增强12%。'),
  I('i039', '散雾骨扇', 1, 'element', 3, { zoneAreaMul: 1.1 }, '每级使持续区域扩大10%。'),
  I('i040', '暖灰手炉', 1, 'element', 3, { burnMul: 1.1, playerRegenAdd: 0.1 }, '每级使灼烧效果增强10%、生命再生增加0.1。'),
  I('i041', '锈塔齿座', 1, 'engineer', 3, { turretDamageMul: 1.1 }, '每级使炮塔伤害提高10%。'),
  I('i042', '钟铺短簧', 1, 'engineer', 3, { turretFireRateMul: 0.95 }, '每级使炮塔射击间隔缩短5%。'),
  I('i043', '灰渠分流板', 1, 'engineer', 3, { zoneAreaMul: 1.08 }, '每级使持续区域扩大8%。'),
  I('i044', '退税沙漏', 1, 'engineer', 3, { playerCooldownMul: 0.96 }, '每级使玩家冷却时间缩短4%。'),
  I('i045', '虫壳承力瓦', 1, 'engineer', 3, { turretDamageMul: 1.11 }, '每级使炮塔伤害提高11%。'),
  I('i046', '盐井棘轮', 1, 'engineer', 3, { turretFireRateMul: 0.94 }, '每级使炮塔射击间隔缩短6%。'),
  I('i047', '瓷釉铺料铲', 1, 'engineer', 3, { zoneAreaMul: 1.09 }, '每级使持续区域扩大9%。'),
  I('i048', '灰班打卡钟', 1, 'engineer', 3, { playerCooldownMul: 0.95 }, '每级使玩家冷却时间缩短5%。'),
  I('i049', '环城塔楔', 1, 'engineer', 3, { turretDamageMul: 1.12 }, '每级使炮塔伤害提高12%。'),
  I('i050', '拾荒工围裙', 1, 'engineer', 3, { zoneAreaMul: 1.08, playerPickupMul: 1.15 }, '每级使持续区域扩大8%、拾取范围扩大15%。'),
  I('i051', '盐渍绷带', 1, 'free', 3, { healMul: 1.1 }, '每级使治疗量提高10%。'),
  I('i052', '灰驿草鞋', 1, 'free', 3, { playerSpeedMul: 1.04 }, '每级使移速提高4%。'),
  I('i053', '税关零钱夹', 1, 'free', 3, { creditMul: 1.06 }, '每级使信用点收益提高6%。'),
  I('i054', '骨柄捞钩', 1, 'free', 3, { playerPickupMul: 1.16 }, '每级使拾取范围扩大16%。'),
  I('i055', '虫课残页', 1, 'free', 3, { xpGainMul: 1.06 }, '每级使经验收益提高6%。'),
  I('i056', '琥珀口粮', 1, 'free', 3, { playerHpMul: 1.07 }, '每级使生命上限提高7%。'),
  I('i057', '瓷瓦护心片', 1, 'free', 3, { playerArmorAdd: 0.03 }, '每级使护甲增加3个百分点。'),
  I('i058', '余烬苦茶', 1, 'free', 3, { playerRegenAdd: 0.12 }, '每级使生命再生增加0.12。'),
  I('i059', '灰仓钥匙胚', 1, 'free', 3, { chestChanceMul: 1.09 }, '每级使宝箱出现概率相对提高9%。'),
  I('i060', '骨巷滑底袜', 1, 'free', 3, { dodgeAdd: 0.02 }, '每级使闪避率增加2个百分点。'),
  I('i061', '盐关拒马钩', 2, 'melee', 3, { knockMul: 1.14, enemyKnockResistAdd: -0.1 }, '每级使击退力度提高14%、敌人击退抗性降低10个百分点。'),
  I('i062', '灰舞袖链', 2, 'melee', 3, { meleeAreaMul: 1.08, playerSpeedMul: 1.04 }, '每级使近战范围扩大8%、移速提高4%。'),
  I('i063', '刺瓷披领', 2, 'melee', 3, { thornsMul: 1.14, playerArmorAdd: 0.03 }, '每级使反伤提高14%、护甲增加3个百分点。'),
  I('i064', '旧钟摆球', 2, 'melee', 3, { knockMul: 1.16 }, '每级使击退力度提高16%。'),
  I('i065', '骨匠伸缩节', 2, 'melee', 3, { meleeAreaMul: 1.09 }, '每级使近战范围扩大9%。'),
  I('i066', '琥珀蒺皮', 2, 'melee', 3, { thornsMul: 1.16 }, '每级使反伤提高16%。'),
  I('i067', '霜门重靴', 2, 'melee', 3, { knockMul: 1.15, enemySpeedMul: 0.97 }, '每级使击退力度提高15%、敌人移速降低3%。'),
  I('i068', '虫螯转肩轴', 2, 'melee', 3, { meleeAreaMul: 1.07, knockMul: 1.13 }, '每级使近战范围扩大7%、击退力度提高13%。'),
  I('i069', '盐刺药贴', 2, 'melee', 3, { thornsMul: 1.13, healMul: 1.12 }, '每级使反伤提高13%、治疗量提高12%。'),
  I('i070', '环城巡夜杖箍', 2, 'melee', 3, { meleeAreaMul: 1.08, playerPickupMul: 1.18 }, '每级使近战范围扩大8%、拾取范围扩大18%。'),
  I('i071', '霜雀分尾夹', 2, 'ranged', 3, { projSpeedMul: 1.11, projSizeMul: 1.06 }, '每级使投射物速度提高11%、尺寸增大6%。'),
  I('i072', '琥珀测距珠', 2, 'ranged', 3, { critDamageMul: 1.13, playerCritAdd: 0.02 }, '每级使暴击伤害提高13%、暴击率增加2个百分点。'),
  I('i073', '盐泡定形碗', 2, 'ranged', 3, { projSizeMul: 1.09 }, '每级使投射物尺寸增大9%。'),
  I('i074', '骨燕顺风扣', 2, 'ranged', 3, { projSpeedMul: 1.12 }, '每级使投射物速度提高12%。'),
  I('i075', '瓷裂标靶', 2, 'ranged', 3, { critDamageMul: 1.15 }, '每级使暴击伤害提高15%。'),
  I('i076', '灰轨快递封', 2, 'ranged', 3, { projSpeedMul: 1.1, creditMul: 1.08 }, '每级使投射物速度提高10%、信用点收益提高8%。'),
  I('i077', '虫腹撑圈', 2, 'ranged', 3, { projSizeMul: 1.07, knockMul: 1.12 }, '每级使投射物尺寸增大7%、击退力度提高12%。'),
  I('i078', '钟楼观测簿', 2, 'ranged', 3, { critDamageMul: 1.12, xpGainMul: 1.07 }, '每级使暴击伤害提高12%、经验收益提高7%。'),
  I('i079', '环城滑索扣', 2, 'ranged', 3, { projSpeedMul: 1.11, dodgeAdd: 0.02 }, '每级使投射物速度提高11%、闪避率增加2个百分点。'),
  I('i080', '焦糖铸珠勺', 2, 'ranged', 3, { projSizeMul: 1.08, critDamageMul: 1.11 }, '每级使投射物尺寸增大8%、暴击伤害提高11%。'),
  I('i081', '盐牧双音笛', 2, 'summon', 3, { summonSpeedMul: 1.06, summonDamageMul: 1.09 }, '每级使召唤物移速提高6%、伤害提高9%。'),
  I('i082', '瓷胎育儿匣', 2, 'summon', 3, { summonCountAdd: 0.34, healMul: 1.1 }, '每级使治疗量提高10%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i083', '骨髓饵饼', 2, 'summon', 3, { summonDamageMul: 1.12 }, '每级使召唤物伤害提高12%。'),
  I('i084', '灰翅绑腿', 2, 'summon', 3, { summonSpeedMul: 1.09 }, '每级使召唤物移速提高9%。'),
  I('i085', '驯虫人账册', 2, 'summon', 3, { summonDamageMul: 1.1, creditMul: 1.08 }, '每级使召唤物伤害提高10%、信用点收益提高8%。'),
  I('i086', '环城领跑绶', 2, 'summon', 3, { summonSpeedMul: 1.07, playerSpeedMul: 1.04 }, '每级使召唤物移速提高7%、玩家移速提高4%。'),
  I('i087', '寄巢塔铃', 2, 'summon', 3, { turretDamageMul: 1.12, summonDamageMul: 1.08 }, '每级使炮塔伤害提高12%、召唤物伤害提高8%。'),
  I('i088', '霜蚕迁巢篮', 2, 'summon', 3, { summonCountAdd: 0.34, playerPickupMul: 1.16 }, '每级使拾取范围扩大16%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i089', '琥珀换牙盒', 2, 'summon', 3, { summonDamageMul: 1.11, xpGainMul: 1.06 }, '每级使召唤物伤害提高11%、经验收益提高6%。'),
  I('i090', '唤潮骨哨', 2, 'summon', 3, { summonSpeedMul: 1.06, hordeIntervalMul: 1.07 }, '每级使召唤物移速提高6%、虫潮间隔延长7%。'),
  I('i091', '盐灯双芯座', 2, 'element', 3, { burnMul: 1.13, zoneAreaMul: 1.08 }, '每级使灼烧效果增强13%、持续区域扩大8%。'),
  I('i092', '霜税封条', 2, 'element', 3, { chillMul: 1.13, enemySpeedMul: 0.97 }, '每级使寒冷效果增强13%、敌人移速降低3%。'),
  I('i093', '环城雾图', 2, 'element', 3, { zoneAreaMul: 1.11 }, '每级使持续区域扩大11%。'),
  I('i094', '焦糖长明盏', 2, 'element', 3, { burnMul: 1.15 }, '每级使灼烧效果增强15%。'),
  I('i095', '冰窖瓷枕', 2, 'element', 3, { chillMul: 1.15 }, '每级使寒冷效果增强15%。'),
  I('i096', '灰海潮汐盘', 2, 'element', 3, { zoneAreaMul: 1.09, hordeIntervalMul: 1.06 }, '每级使持续区域扩大9%、虫潮间隔延长6%。'),
  I('i097', '冻烬鸳鸯盅', 2, 'element', 3, { burnMul: 1.12, chillMul: 1.12 }, '每级使灼烧与寒冷效果各增强12%。'),
  I('i098', '霜盐播撒袋', 2, 'element', 3, { chillMul: 1.12, zoneAreaMul: 1.09 }, '每级使寒冷效果增强12%、持续区域扩大9%。'),
  I('i099', '余火行脚灯', 2, 'element', 3, { burnMul: 1.13, playerSpeedMul: 1.04 }, '每级使灼烧效果增强13%、移速提高4%。'),
  I('i100', '琥珀封雾瓶', 2, 'element', 3, { zoneAreaMul: 1.1, playerHpMul: 1.06 }, '每级使持续区域扩大10%、生命上限提高6%。'),
  I('i101', '钟塔连动杆', 2, 'engineer', 3, { turretFireRateMul: 0.94, turretDamageMul: 1.1 }, '每级使炮塔射击间隔缩短6%、炮塔伤害提高10%。'),
  I('i102', '盐井增压表', 2, 'engineer', 3, { turretDamageMul: 1.15 }, '每级使炮塔伤害提高15%。'),
  I('i103', '灰渠岔口闸', 2, 'engineer', 3, { zoneAreaMul: 1.1, enemySpeedMul: 0.97 }, '每级使持续区域扩大10%、敌人移速降低3%。'),
  I('i104', '倒走怀钟', 2, 'engineer', 3, { playerCooldownMul: 0.94 }, '每级使玩家冷却时间缩短6%。'),
  I('i105', '瓷轴快轮', 2, 'engineer', 3, { turretFireRateMul: 0.93 }, '每级使炮塔射击间隔缩短7%。'),
  I('i106', '税关修塔券', 2, 'engineer', 3, { turretDamageMul: 1.12, creditMul: 1.09 }, '每级使炮塔伤害提高12%、信用点收益提高9%。'),
  I('i107', '环城丈地绳', 2, 'engineer', 3, { zoneAreaMul: 1.11, playerPickupMul: 1.17 }, '每级使持续区域扩大11%、拾取范围扩大17%。'),
  I('i108', '灰班换岗牌', 2, 'engineer', 3, { playerCooldownMul: 0.96, hordeIntervalMul: 1.08 }, '每级使玩家冷却时间缩短4%、虫潮间隔延长8%。'),
  I('i109', '虫壳减振垫', 2, 'engineer', 3, { turretFireRateMul: 0.94, playerArmorAdd: 0.03 }, '每级使炮塔射击间隔缩短6%、护甲增加3个百分点。'),
  I('i110', '锈铁配重梁', 2, 'engineer', 3, { turretDamageMul: 1.13, knockMul: 1.12 }, '每级使炮塔伤害提高13%、击退力度提高12%。'),
  I('i111', '灰市夹层袋', 2, 'free', 3, { creditMul: 1.1, playerPickupMul: 1.16 }, '每级使信用点收益提高10%、拾取范围扩大16%。'),
  I('i112', '盐医针包', 2, 'free', 3, { healMul: 1.15, playerRegenAdd: 0.12 }, '每级使治疗量提高15%、生命再生增加0.12。'),
  I('i113', '虫猎悬赏单', 2, 'free', 3, { playerDamageMul: 1.05, creditMul: 1.08 }, '每级使玩家伤害提高5%、信用点收益提高8%。'),
  I('i114', '环城逃票夹', 2, 'free', 3, { dodgeAdd: 0.02, playerSpeedMul: 1.05 }, '每级使闪避率增加2个百分点、移速提高5%。'),
  I('i115', '焦糖补给砖', 2, 'free', 3, { playerHpMul: 1.08, healMul: 1.11 }, '每级使生命上限提高8%、治疗量提高11%。'),
  I('i116', '霜驿识途册', 2, 'free', 3, { xpGainMul: 1.08, playerSpeedMul: 1.04 }, '每级使经验收益提高8%、移速提高4%。'),
  I('i117', '琥珀寻宝坠', 2, 'free', 3, { chestChanceMul: 1.13, playerPickupMul: 1.18 }, '每级使宝箱出现概率相对提高13%、拾取范围扩大18%。'),
  I('i118', '骨牙吮血环', 2, 'free', 3, { playerLifestealAdd: 0.01 }, '每级使吸血率增加1个百分点。'),
  I('i119', '税官朱砂笔', 2, 'free', 3, { playerCritAdd: 0.03 }, '每级使暴击率增加3个百分点。'),
  I('i120', '瓷匠厚手套', 2, 'free', 3, { playerArmorAdd: 0.04, playerHpMul: 1.06 }, '每级使护甲增加4个百分点、生命上限提高6%。'),
  I('i121', '逆鳞虫背甲', 3, 'melee', 3, { thornsMul: 1.17, playerHpMul: 1.09 }, '每级使反伤提高17%、生命上限提高9%。'),
  I('i122', '巡城摆渡篙', 3, 'melee', 3, { meleeAreaMul: 1.1, knockMul: 1.17 }, '每级使近战范围扩大10%、击退力度提高17%。'),
  I('i123', '税门逐客印', 3, 'melee', 3, { knockMul: 1.19, eliteChanceMul: 0.88 }, '每级使击退力度提高19%、精英出现概率相对降低12%。'),
  I('i124', '血琥珀护肩', 3, 'melee', 3, { thornsMul: 1.16, playerLifestealAdd: 0.01 }, '每级使反伤提高16%、吸血率增加1个百分点。'),
  I('i125', '灰戏长臂套', 3, 'melee', 3, { meleeAreaMul: 1.1, dodgeAdd: 0.03 }, '每级使近战范围扩大10%、闪避率增加3个百分点。'),
  I('i126', '霜巨虫跗骨', 3, 'melee', 3, { knockMul: 1.18, chillMul: 1.15 }, '每级使击退力度提高18%、寒冷效果增强15%。'),
  I('i127', '瓷莲刺冠', 3, 'melee', 3, { thornsMul: 1.17, meleeAreaMul: 1.09 }, '每级使反伤提高17%、近战范围扩大9%。'),
  I('i128', '报丧钟绳', 3, 'melee', 3, { meleeAreaMul: 1.1, playerCritAdd: 0.03 }, '每级使近战范围扩大10%、暴击率增加3个百分点。'),
  I('i129', '灰隼竞速环', 3, 'ranged', 3, { projSpeedMul: 1.13, playerCooldownMul: 0.95 }, '每级使投射物速度提高13%、玩家冷却时间缩短5%。'),
  I('i130', '盐鲸口模', 3, 'ranged', 3, { projSizeMul: 1.1, knockMul: 1.17 }, '每级使投射物尺寸增大10%、击退力度提高17%。'),
  I('i131', '琥珀复眼镜', 3, 'ranged', 3, { critDamageMul: 1.16, playerCritAdd: 0.03 }, '每级使暴击伤害提高16%、暴击率增加3个百分点。'),
  I('i132', '霜轨时刻表', 3, 'ranged', 3, { projSpeedMul: 1.13, enemySpeedMul: 0.96 }, '每级使投射物速度提高13%、敌人移速降低4%。'),
  I('i133', '余烬满月规', 3, 'ranged', 3, { projSizeMul: 1.1, burnMul: 1.16 }, '每级使投射物尺寸增大10%、灼烧效果增强16%。'),
  I('i134', '税关追缴令', 3, 'ranged', 3, { critDamageMul: 1.17, creditMul: 1.12 }, '每级使暴击伤害提高17%、信用点收益提高12%。'),
  I('i135', '骨翼信使徽', 3, 'ranged', 3, { projSpeedMul: 1.13, playerSpeedMul: 1.06 }, '每级使投射物速度提高13%、移速提高6%。'),
  I('i136', '瓷坊双口范', 3, 'ranged', 3, { projSizeMul: 1.1, critDamageMul: 1.15 }, '每级使投射物尺寸增大10%、暴击伤害提高15%。'),
  I('i137', '灰后蜕牙', 3, 'summon', 3, { summonDamageMul: 1.13, summonSpeedMul: 1.08 }, '每级使召唤物伤害提高13%、移速提高8%。'),
  I('i138', '盐巢点卵册', 3, 'summon', 3, { summonCountAdd: 0.34, xpGainMul: 1.1 }, '每级使经验收益提高10%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i139', '霜翅领航针', 3, 'summon', 3, { summonSpeedMul: 1.09, chillMul: 1.16 }, '每级使召唤物移速提高9%、寒冷效果增强16%。'),
  I('i140', '烬蜜育王浆', 3, 'summon', 3, { summonDamageMul: 1.13, healMul: 1.18 }, '每级使召唤物伤害提高13%、治疗量提高18%。'),
  I('i141', '环城驮虫铃', 3, 'summon', 3, { summonSpeedMul: 1.09, playerPickupMul: 1.24 }, '每级使召唤物移速提高9%、拾取范围扩大24%。'),
  I('i142', '瓷巢塔龛', 3, 'summon', 3, { turretDamageMul: 1.16, summonCountAdd: 0.34 }, '每级使炮塔伤害提高16%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i143', '骨笛征巢令', 3, 'summon', 3, { summonDamageMul: 1.13, eliteChanceMul: 0.85 }, '每级使召唤物伤害提高13%、精英出现概率相对降低15%。'),
  I('i144', '琥珀护卵绸', 3, 'summon', 3, { summonCountAdd: 0.34, playerArmorAdd: 0.05 }, '每级使护甲增加5个百分点并积攒0.34个召唤名额，满三级增加一只。'),
  I('i145', '余烬赎罪灯', 3, 'element', 3, { burnMul: 1.17, playerLifestealAdd: 0.01 }, '每级使灼烧效果增强17%、吸血率增加1个百分点。'),
  I('i146', '冻钟舌簧', 3, 'element', 3, { chillMul: 1.17, hordeIntervalMul: 1.1 }, '每级使寒冷效果增强17%、虫潮间隔延长10%。'),
  I('i147', '盐海滩涂图', 3, 'element', 3, { zoneAreaMul: 1.12, enemySpeedMul: 0.96 }, '每级使持续区域扩大12%、敌人移速降低4%。'),
  I('i148', '灰窑测温锥', 3, 'element', 3, { burnMul: 1.16, playerCritAdd: 0.03 }, '每级使灼烧效果增强16%、暴击率增加3个百分点。'),
  I('i149', '瓷霜绘地笔', 3, 'element', 3, { chillMul: 1.16, zoneAreaMul: 1.12 }, '每级使寒冷效果增强16%、持续区域扩大12%。'),
  I('i150', '环城封火蜡', 3, 'element', 3, { zoneAreaMul: 1.12, eliteChanceMul: 0.86 }, '每级使持续区域扩大12%、精英出现概率相对降低14%。'),
  I('i151', '琥珀双季瓶', 3, 'element', 3, { burnMul: 1.16, chillMul: 1.16 }, '每级使灼烧与寒冷效果各增强16%。'),
  I('i152', '税塔总账芯', 3, 'engineer', 3, { turretDamageMul: 1.17, creditMul: 1.12 }, '每级使炮塔伤害提高17%、信用点收益提高12%。'),
  I('i153', '灰港潮轮', 3, 'engineer', 3, { turretFireRateMul: 0.92, hordeIntervalMul: 1.1 }, '每级使炮塔射击间隔缩短8%、虫潮间隔延长10%。'),
  I('i154', '盐井阵列尺', 3, 'engineer', 3, { zoneAreaMul: 1.12, turretDamageMul: 1.15 }, '每级使持续区域扩大12%、炮塔伤害提高15%。'),
  I('i155', '钟匠校时叉', 3, 'engineer', 3, { playerCooldownMul: 0.94, turretFireRateMul: 0.93 }, '每级使玩家冷却时间缩短6%、炮塔射击间隔缩短7%。'),
  I('i156', '骨架巡修箱', 3, 'engineer', 3, { turretDamageMul: 1.16, playerRegenAdd: 0.22 }, '每级使炮塔伤害提高16%、生命再生增加0.22。'),
  I('i157', '霜渠铺轨规', 3, 'engineer', 3, { zoneAreaMul: 1.12, chillMul: 1.16 }, '每级使持续区域扩大12%、寒冷效果增强16%。'),
  I('i158', '环城调度簿', 3, 'engineer', 3, { playerCooldownMul: 0.94, xpGainMul: 1.1 }, '每级使玩家冷却时间缩短6%、经验收益提高10%。'),
  I('i159', '遗税豁免章', 3, 'free', 3, { creditMul: 1.12, chestChanceMul: 1.15 }, '每级使信用点收益提高12%、宝箱出现概率相对提高15%。'),
  I('i160', '灰医换血囊', 3, 'free', 3, { playerLifestealAdd: 0.01, healMul: 1.19 }, '每级使吸血率增加1个百分点、治疗量提高19%。'),
  I('i161', '盐城夜行证', 3, 'free', 3, { dodgeAdd: 0.03, playerPickupMul: 1.24 }, '每级使闪避率增加3个百分点、拾取范围扩大24%。'),
  I('i162', '琥珀教习牌', 3, 'free', 3, { xpGainMul: 1.1, playerCritAdd: 0.03 }, '每级使经验收益提高10%、暴击率增加3个百分点。'),
  I('i163', '虫壳急救板', 3, 'free', 3, { playerArmorAdd: 0.05, playerRegenAdd: 0.22 }, '每级使护甲增加5个百分点、生命再生增加0.22。'),
  I('i164', '焦糖提神丸', 3, 'free', 3, { playerSpeedMul: 1.06, playerDamageMul: 1.07 }, '每级使移速提高6%、玩家伤害提高7%。'),
  I('i165', '骨巷决斗筹', 3, 'free', 3, { playerCritAdd: 0.04, playerHpMul: 1.09 }, '每级使暴击率增加4个百分点、生命上限提高9%。'),
  I('i166', '环城末班钟摆', 4, 'melee', 3, { knockMul: 1.23, hordeIntervalMul: 1.13 }, '每级使击退力度提高23%、虫潮间隔延长13%。'),
  I('i167', '琥珀荆棘袍', 4, 'melee', 3, { thornsMul: 1.19, playerRegenAdd: 0.28 }, '每级使反伤提高19%、生命再生增加0.28。'),
  I('i168', '灰王拖地袖', 4, 'melee', 3, { meleeAreaMul: 1.11, playerDamageMul: 1.09 }, '每级使近战范围扩大11%、玩家伤害提高9%。'),
  I('i169', '盐潮翻舟骨', 4, 'melee', 3, { knockMul: 1.22, enemyKnockResistAdd: -0.1 }, '每级使击退力度提高22%、敌人击退抗性降低10个百分点。'),
  I('i170', '追日灰隼翼', 4, 'ranged', 3, { projSpeedMul: 1.14, critDamageMul: 1.18 }, '每级使投射物速度提高14%、暴击伤害提高18%。'),
  I('i171', '满月瓷母范', 4, 'ranged', 3, { projSizeMul: 1.11, playerDamageMul: 1.09 }, '每级使投射物尺寸增大11%、玩家伤害提高9%。'),
  I('i172', '钟楼遗眼', 4, 'ranged', 3, { critDamageMul: 1.19, playerCritAdd: 0.04 }, '每级使暴击伤害提高19%、暴击率增加4个百分点。'),
  I('i173', '霜邮无回封', 4, 'ranged', 3, { projSpeedMul: 1.14, playerCooldownMul: 0.93 }, '每级使投射物速度提高14%、玩家冷却时间缩短7%。'),
  I('i174', '虫后分房契', 4, 'summon', 3, { summonCountAdd: 0.34, summonSpeedMul: 1.09 }, '每级使召唤物移速提高9%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i175', '烬巢战祭鼓皮', 4, 'summon', 3, { summonDamageMul: 1.14, turretDamageMul: 1.18 }, '每级使召唤物伤害提高14%、炮塔伤害提高18%。'),
  I('i176', '霜野牧群冠', 4, 'summon', 3, { summonSpeedMul: 1.1, enemySpeedMul: 0.95 }, '每级使召唤物移速提高10%、敌人移速降低5%。'),
  I('i177', '琥珀王虫乳齿', 4, 'summon', 3, { summonDamageMul: 1.14, playerLifestealAdd: 0.02 }, '每级使召唤物伤害提高14%、吸血率增加2个百分点。'),
  I('i178', '永燃税册', 4, 'element', 3, { burnMul: 1.19, creditMul: 1.14 }, '每级使灼烧效果增强19%、信用点收益提高14%。'),
  I('i179', '停潮霜玺', 4, 'element', 3, { chillMul: 1.19, enemySpeedMul: 0.95 }, '每级使寒冷效果增强19%、敌人移速降低5%。'),
  I('i180', '盐海倒影盘', 4, 'element', 3, { zoneAreaMul: 1.14, playerCooldownMul: 0.93 }, '每级使持续区域扩大14%、玩家冷却时间缩短7%。'),
  I('i181', '焦糖地脉灯', 4, 'element', 3, { burnMul: 1.18, zoneAreaMul: 1.14 }, '每级使灼烧效果增强18%、持续区域扩大14%。'),
  I('i182', '白霜缄城书', 4, 'element', 3, { chillMul: 1.18, eliteChanceMul: 0.8 }, '每级使寒冷效果增强18%、精英出现概率相对降低20%。'),
  I('i183', '万齿钟楼芯', 4, 'engineer', 3, { turretFireRateMul: 0.91, playerCooldownMul: 0.93 }, '每级使炮塔射击间隔缩短9%、玩家冷却时间缩短7%。'),
  I('i184', '环城母塔铭牌', 4, 'engineer', 3, { turretDamageMul: 1.19, zoneAreaMul: 1.13 }, '每级使炮塔伤害提高19%、持续区域扩大13%。'),
  I('i185', '灰港禁航浮标', 4, 'engineer', 3, { zoneAreaMul: 1.14, hordeIntervalMul: 1.13 }, '每级使持续区域扩大14%、虫潮间隔延长13%。'),
  I('i186', '锈铁督工金哨', 4, 'engineer', 3, { playerCooldownMul: 0.93, playerSpeedMul: 1.07 }, '每级使玩家冷却时间缩短7%、移速提高7%。'),
  I('i187', '税库遗嘱', 4, 'free', 3, { creditMul: 1.14, xpGainMul: 1.11 }, '每级使信用点收益提高14%、经验收益提高11%。'),
  I('i188', '琥珀续命蜡', 4, 'free', 3, { playerRegenAdd: 0.28, playerHpMul: 1.11 }, '每级使生命再生增加0.28、生命上限提高11%。'),
  I('i189', '灰市千门钥', 4, 'free', 3, { chestChanceMul: 1.18, playerPickupMul: 1.28 }, '每级使宝箱出现概率相对提高18%、拾取范围扩大28%。'),
  I('i190', '无声骨舞鞋', 4, 'free', 3, { dodgeAdd: 0.04, playerSpeedMul: 1.07 }, '每级使闪避率增加4个百分点、移速提高7%。'),
  I('i191', '环城第一撞钟木', 5, 'melee', 3, { knockMul: 1.25, meleeAreaMul: 1.12 }, '每级使击退力度提高25%、近战范围扩大12%。'),
  I('i192', '万刺盐圣衣', 5, 'melee', 3, { thornsMul: 1.2, playerArmorAdd: 0.06 }, '每级使反伤提高20%、护甲增加6个百分点。'),
  I('i193', '灰日蚀星镜', 5, 'ranged', 3, { critDamageMul: 1.2, playerCritAdd: 0.05 }, '每级使暴击伤害提高20%、暴击率增加5个百分点。'),
  I('i194', '末代天邮翼印', 5, 'ranged', 3, { projSpeedMul: 1.15, projSizeMul: 1.12 }, '每级使投射物速度提高15%、尺寸增大12%。'),
  I('i195', '初巢琥珀卵', 5, 'summon', 3, { summonDamageMul: 1.15, summonCountAdd: 0.34 }, '每级使召唤物伤害提高15%并积攒0.34个召唤名额，满三级增加一只。'),
  I('i196', '冬烬两仪瓷', 5, 'element', 3, { burnMul: 1.2, chillMul: 1.2 }, '每级使灼烧与寒冷效果各增强20%。'),
  I('i197', '不眠母塔心轴', 5, 'engineer', 3, { turretDamageMul: 1.2, turretFireRateMul: 0.9 }, '每级使炮塔伤害提高20%、炮塔射击间隔缩短10%。'),
  I('i198', '封城第十三响', 5, 'engineer', 3, { playerCooldownMul: 0.92, hordeIntervalMul: 1.15 }, '每级使玩家冷却时间缩短8%、虫潮间隔延长15%。'),
  I('i199', '余烬先民心珀', 5, 'free', 3, { playerLifestealAdd: 0.02, playerDamageMul: 1.1 }, '每级使吸血率增加2个百分点、玩家伤害提高10%。'),
  I('i200', '环城无主金库契', 5, 'free', 3, { creditMul: 1.15, chestChanceMul: 1.2 }, '每级使信用点收益提高15%、宝箱出现概率相对提高20%。'),
];

/** CC 批 200 件：独立设计（i201 ~ i400）；每级数值随稀有度放大，倍率键累乘、增量键累加 */
export const CC_ITEMS: readonly ItemDef[] = [
  I('i201', '黄铜护腕', 1, 'melee', 3, { meleeAreaMul: 1.04 }, '每级使近战范围扩大4%。'),
  I('i202', '蜂蜡护肩', 2, 'melee', 3, { thornsMul: 1.055, enemyKnockResistAdd: -0.024 }, '每级使荆棘伤害提高5%、敌人击退抗性降低2个百分点。'),
  I('i203', '铆钉臂甲', 3, 'melee', 3, { knockMul: 1.078 }, '每级使击退力度提高8%。'),
  I('i204', '蛾翅拳套', 1, 'melee', 3, { enemyKnockResistAdd: -0.03 }, '每级使敌人击退抗性降低3个百分点。'),
  I('i205', '硝石指虎', 2, 'melee', 3, { playerArmorAdd: 0.014, thornsMul: 1.048 }, '每级使护甲增加1个百分点、荆棘伤害提高5%。'),
  I('i206', '油纸护膝', 3, 'melee', 3, { meleeAreaMul: 1.042, knockMul: 1.055 }, '每级使近战范围扩大4%、击退力度提高5%。'),
  I('i207', '焦木胫甲', 1, 'melee', 3, { thornsMul: 1.06 }, '每级使荆棘伤害提高6%。'),
  I('i208', '发条腰带', 2, 'melee', 3, { knockMul: 1.055, playerArmorAdd: 0.012 }, '每级使击退力度提高5%、护甲增加1个百分点。'),
  I('i209', '白蜡披风', 4, 'melee', 3, { enemyKnockResistAdd: -0.036, meleeAreaMul: 1.042 }, '每级使敌人击退抗性降低4个百分点、近战范围扩大4%。'),
  I('i210', '铅皮肩垫', 1, 'melee', 3, { playerArmorAdd: 0.015 }, '每级使护甲增加2个百分点。'),
  I('i211', '陨铁护手', 2, 'melee', 3, { meleeAreaMul: 1.046 }, '每级使近战范围扩大5%。'),
  I('i212', '麻绳倒刺', 4, 'melee', 3, { thornsMul: 1.072, enemyKnockResistAdd: -0.032 }, '每级使荆棘伤害提高7%、敌人击退抗性降低3个百分点。'),
  I('i213', '硫磺撞角', 1, 'melee', 3, { knockMul: 1.06 }, '每级使击退力度提高6%。'),
  I('i214', '磁石门闩', 2, 'melee', 3, { enemyKnockResistAdd: -0.028, meleeAreaMul: 1.032 }, '每级使敌人击退抗性降低3个百分点、近战范围扩大3%。'),
  I('i215', '兽筋肩甲', 4, 'melee', 3, { playerArmorAdd: 0.022 }, '每级使护甲增加2个百分点。'),
  I('i216', '铜绿领扣', 1, 'melee', 3, { meleeAreaMul: 1.04 }, '每级使近战范围扩大4%。'),
  I('i217', '朱漆甲片', 3, 'melee', 3, { thornsMul: 1.062, enemyKnockResistAdd: -0.027 }, '每级使荆棘伤害提高6%、敌人击退抗性降低3个百分点。'),
  I('i218', '黑铁绑腿', 5, 'melee', 3, { knockMul: 1.084, playerArmorAdd: 0.018 }, '每级使击退力度提高8%、护甲增加2个百分点。'),
  I('i219', '灯芯护颈', 2, 'melee', 3, { enemyKnockResistAdd: -0.034 }, '每级使敌人击退抗性降低3个百分点。'),
  I('i220', '蒸汽面甲', 3, 'melee', 3, { playerArmorAdd: 0.016, thornsMul: 1.055 }, '每级使护甲增加2个百分点、荆棘伤害提高5%。'),
  I('i221', '蛛丝拳刺', 1, 'melee', 3, { meleeAreaMul: 1.04 }, '每级使近战范围扩大4%。'),
  I('i222', '云母袖扣', 2, 'melee', 3, { thornsMul: 1.055, enemyKnockResistAdd: -0.024 }, '每级使荆棘伤害提高5%、敌人击退抗性降低2个百分点。'),
  I('i223', '帆布护腰', 3, 'melee', 3, { knockMul: 1.078 }, '每级使击退力度提高8%。'),
  I('i224', '沥青腰扣', 1, 'melee', 3, { enemyKnockResistAdd: -0.03 }, '每级使敌人击退抗性降低3个百分点。'),
  I('i225', '铜线肘甲', 2, 'melee', 3, { playerArmorAdd: 0.014, thornsMul: 1.048 }, '每级使护甲增加1个百分点、荆棘伤害提高5%。'),
  I('i226', '松脂背甲', 3, 'melee', 3, { meleeAreaMul: 1.042, knockMul: 1.055 }, '每级使近战范围扩大4%、击退力度提高5%。'),
  I('i227', '铜绿准星', 1, 'ranged', 3, { projSizeMul: 1.04 }, '每级使弹体增大4%。'),
  I('i228', '朱漆枪管', 2, 'ranged', 3, { critDamageMul: 1.055, playerDamageMul: 1.032 }, '每级使暴击伤害提高5%、伤害提高3%。'),
  I('i229', '黑铁簧片', 4, 'ranged', 3, { playerCritAdd: 0.022 }, '每级使暴击率增加2个百分点。'),
  I('i230', '灯芯扳机', 1, 'ranged', 3, { playerDamageMul: 1.04 }, '每级使伤害提高4%。'),
  I('i231', '蒸汽瞄具', 2, 'ranged', 3, { projSpeedMul: 1.037, critDamageMul: 1.048 }, '每级使弹速提高4%、暴击伤害提高5%。'),
  I('i232', '蛛丝透镜', 4, 'ranged', 3, { projSizeMul: 1.048, playerCritAdd: 0.016 }, '每级使弹体增大5%、暴击率增加2个百分点。'),
  I('i233', '云母棱镜', 1, 'ranged', 3, { critDamageMul: 1.06 }, '每级使暴击伤害提高6%。'),
  I('i234', '帆布弩机', 3, 'ranged', 3, { playerCritAdd: 0.016, projSpeedMul: 1.036 }, '每级使暴击率增加2个百分点、弹速提高4%。'),
  I('i235', '沥青弓弦', 5, 'ranged', 3, { playerDamageMul: 1.056, projSizeMul: 1.049 }, '每级使伤害提高6%、弹体增大5%。'),
  I('i236', '铜线箭羽', 2, 'ranged', 3, { projSpeedMul: 1.037, critDamageMul: 1.048 }, '每级使弹速提高4%、暴击伤害提高5%。'),
  I('i237', '松脂枪托', 3, 'ranged', 3, { projSizeMul: 1.052 }, '每级使弹体增大5%。'),
  I('i238', '锡箔弹头', 1, 'ranged', 3, { critDamageMul: 1.06 }, '每级使暴击伤害提高6%。'),
  I('i239', '寒铁火门', 2, 'ranged', 3, { playerCritAdd: 0.014, projSpeedMul: 1.032 }, '每级使暴击率增加1个百分点、弹速提高3%。'),
  I('i240', '黄铜枪膛', 3, 'ranged', 3, { playerDamageMul: 1.042, projSizeMul: 1.036 }, '每级使伤害提高4%、弹体增大4%。'),
  I('i241', '蜂蜡稳定架', 1, 'ranged', 3, { projSpeedMul: 1.04 }, '每级使弹速提高4%。'),
  I('i242', '铆钉测距仪', 2, 'ranged', 3, { projSizeMul: 1.037, playerCritAdd: 0.012 }, '每级使弹体增大4%、暴击率增加1个百分点。'),
  I('i243', '蛾翅标尺', 3, 'ranged', 3, { critDamageMul: 1.062, playerDamageMul: 1.036 }, '每级使暴击伤害提高6%、伤害提高4%。'),
  I('i244', '硝石击锤', 1, 'ranged', 3, { playerCritAdd: 0.015 }, '每级使暴击率增加2个百分点。'),
  I('i245', '油纸顶针', 2, 'ranged', 3, { playerDamageMul: 1.046 }, '每级使伤害提高5%。'),
  I('i246', '焦木尾翼', 4, 'ranged', 3, { projSpeedMul: 1.048, critDamageMul: 1.063 }, '每级使弹速提高5%、暴击伤害提高6%。'),
  I('i247', '发条铅弹', 1, 'ranged', 3, { projSizeMul: 1.04 }, '每级使弹体增大4%。'),
  I('i248', '白蜡弹带', 2, 'ranged', 3, { critDamageMul: 1.055, playerDamageMul: 1.032 }, '每级使暴击伤害提高5%、伤害提高3%。'),
  I('i249', '铅皮枪带', 4, 'ranged', 3, { playerCritAdd: 0.022 }, '每级使暴击率增加2个百分点。'),
  I('i250', '陨铁枪口', 1, 'ranged', 3, { playerDamageMul: 1.04 }, '每级使伤害提高4%。'),
  I('i251', '麻绳护目镜', 2, 'ranged', 3, { projSpeedMul: 1.037, critDamageMul: 1.048 }, '每级使弹速提高4%、暴击伤害提高5%。'),
  I('i252', '硫磺拉杆', 4, 'ranged', 3, { projSizeMul: 1.048, playerCritAdd: 0.016 }, '每级使弹体增大5%、暴击率增加2个百分点。'),
  I('i253', '铆钉哨子', 2, 'summon', 3, { summonCountAdd: 0.34, turretFireRateMul: 0.968 }, '每级使召唤物数量每级累积0.34点（满 3 级 +1 只）、炮台射击间隔缩短3%。'),
  I('i254', '蛾翅铃铛', 3, 'summon', 3, { turretDamageMul: 1.062, zoneAreaMul: 1.046 }, '每级使炮台伤害提高6%、区域范围扩大5%。'),
  I('i255', '硝石缰绳', 1, 'summon', 3, { turretFireRateMul: 0.96 }, '每级使炮台射击间隔缩短4%。'),
  I('i256', '油纸哨笛', 2, 'summon', 3, { zoneAreaMul: 1.046, summonSpeedMul: 1.024 }, '每级使区域范围扩大5%、召唤物移速提高2%。'),
  I('i257', '焦木工牌', 3, 'summon', 3, { summonDamageMul: 1.052, summonCountAdd: 0.34 }, '每级使召唤物伤害提高5%、召唤物数量每级累积0.34点（满 3 级 +1 只）。'),
  I('i258', '发条值班表', 1, 'summon', 3, { summonSpeedMul: 1.03 }, '每级使召唤物移速提高3%。'),
  I('i259', '白蜡齿轮组', 2, 'summon', 3, { summonCountAdd: 0.39 }, '每级使召唤物数量每级累积0.39点（满 3 级 +1 只）。'),
  I('i260', '铅皮传动带', 3, 'summon', 3, { turretDamageMul: 1.062, zoneAreaMul: 1.046 }, '每级使炮台伤害提高6%、区域范围扩大5%。'),
  I('i261', '陨铁蒸汽阀', 1, 'summon', 3, { turretFireRateMul: 0.96 }, '每级使炮台射击间隔缩短4%。'),
  I('i262', '麻绳铆枪', 2, 'summon', 3, { zoneAreaMul: 1.046, summonSpeedMul: 1.024 }, '每级使区域范围扩大5%、召唤物移速提高2%。'),
  I('i263', '硫磺支架', 4, 'summon', 3, { summonDamageMul: 1.075 }, '每级使召唤物伤害提高7%。'),
  I('i264', '磁石底座', 1, 'summon', 3, { summonSpeedMul: 1.03 }, '每级使召唤物移速提高3%。'),
  I('i265', '兽筋炮闩', 2, 'summon', 3, { summonCountAdd: 0.34, turretFireRateMul: 0.968 }, '每级使召唤物数量每级累积0.34点（满 3 级 +1 只）、炮台射击间隔缩短3%。'),
  I('i266', '铜绿输弹轨', 4, 'summon', 3, { turretDamageMul: 1.072, zoneAreaMul: 1.052 }, '每级使炮台伤害提高7%、区域范围扩大5%。'),
  I('i267', '朱漆润滑油', 1, 'summon', 3, { turretFireRateMul: 0.96 }, '每级使炮台射击间隔缩短4%。'),
  I('i268', '黑铁发条盒', 2, 'summon', 3, { zoneAreaMul: 1.046, summonSpeedMul: 1.024 }, '每级使区域范围扩大5%、召唤物移速提高2%。'),
  I('i269', '灯芯保险栓', 4, 'summon', 3, { summonDamageMul: 1.06, summonCountAdd: 0.36 }, '每级使召唤物伤害提高6%、召唤物数量每级累积0.36点（满 3 级 +1 只）。'),
  I('i270', '蒸汽皮缰', 1, 'summon', 3, { summonSpeedMul: 1.03 }, '每级使召唤物移速提高3%。'),
  I('i271', '蛛丝名牌', 3, 'summon', 3, { summonCountAdd: 0.44 }, '每级使召唤物数量每级累积0.44点（满 3 级 +1 只）。'),
  I('i272', '云母联动杆', 5, 'summon', 3, { turretDamageMul: 1.084, zoneAreaMul: 1.061 }, '每级使炮台伤害提高8%、区域范围扩大6%。'),
  I('i273', '帆布曲轴', 2, 'summon', 3, { turretFireRateMul: 0.963, summonDamageMul: 1.04 }, '每级使炮台射击间隔缩短4%、召唤物伤害提高4%。'),
  I('i274', '沥青飞轮', 3, 'summon', 3, { zoneAreaMul: 1.052, summonSpeedMul: 1.027 }, '每级使区域范围扩大5%、召唤物移速提高3%。'),
  I('i275', '铜线棘轮', 1, 'summon', 3, { summonDamageMul: 1.05 }, '每级使召唤物伤害提高5%。'),
  I('i276', '松脂轴瓦', 2, 'summon', 3, { summonSpeedMul: 1.028, turretDamageMul: 1.048 }, '每级使召唤物移速提高3%、炮台伤害提高5%。'),
  I('i277', '锡箔减速器', 3, 'summon', 3, { summonCountAdd: 0.35, turretFireRateMul: 0.964 }, '每级使召唤物数量每级累积0.35点（满 3 级 +1 只）、炮台射击间隔缩短4%。'),
  I('i278', '寒铁排气管', 1, 'summon', 3, { turretDamageMul: 1.06 }, '每级使炮台伤害提高6%。'),
  I('i279', '黑铁灯罩', 2, 'element', 3, { playerCooldownMul: 0.972, chillMul: 1.048 }, '每级使冷却缩短3%、冰缓效果增强5%。'),
  I('i280', '灯芯火镰', 4, 'element', 3, { burnMul: 1.072, zoneAreaMul: 1.052 }, '每级使灼烧效果增强7%、区域范围扩大5%。'),
  I('i281', '蒸汽火绒', 1, 'element', 3, { chillMul: 1.06 }, '每级使冰缓效果增强6%。'),
  I('i282', '蛛丝引信', 2, 'element', 3, { zoneAreaMul: 1.046, burnMul: 1.048 }, '每级使区域范围扩大5%、灼烧效果增强5%。'),
  I('i283', '云母火漆', 4, 'element', 3, { playerCooldownMul: 0.964, chillMul: 1.063 }, '每级使冷却缩短4%、冰缓效果增强6%。'),
  I('i284', '帆布灯油', 1, 'element', 3, { burnMul: 1.06 }, '每级使灼烧效果增强6%。'),
  I('i285', '沥青火炭', 2, 'element', 3, { chillMul: 1.069 }, '每级使冰缓效果增强7%。'),
  I('i286', '铜线火盆', 4, 'element', 3, { zoneAreaMul: 1.06, burnMul: 1.063 }, '每级使区域范围扩大6%、灼烧效果增强6%。'),
  I('i287', '松脂香炉', 1, 'element', 3, { playerCooldownMul: 0.97 }, '每级使冷却缩短3%。'),
  I('i288', '锡箔冷凝管', 3, 'element', 3, { burnMul: 1.062, zoneAreaMul: 1.046 }, '每级使灼烧效果增强6%、区域范围扩大5%。'),
  I('i289', '寒铁冰盘', 5, 'element', 3, { chillMul: 1.084, playerCooldownMul: 0.963 }, '每级使冰缓效果增强8%、冷却缩短4%。'),
  I('i290', '黄铜霜花', 2, 'element', 3, { zoneAreaMul: 1.046, burnMul: 1.048 }, '每级使区域范围扩大5%、灼烧效果增强5%。'),
  I('i291', '蜂蜡风管', 3, 'element', 3, { playerCooldownMul: 0.969, chillMul: 1.055 }, '每级使冷却缩短3%、冰缓效果增强5%。'),
  I('i292', '铆钉喷嘴', 1, 'element', 3, { burnMul: 1.06 }, '每级使灼烧效果增强6%。'),
  I('i293', '蛾翅灯纱', 2, 'element', 3, { chillMul: 1.069 }, '每级使冰缓效果增强7%。'),
  I('i294', '硝石灯座', 3, 'element', 3, { zoneAreaMul: 1.052, burnMul: 1.055 }, '每级使区域范围扩大5%、灼烧效果增强5%。'),
  I('i295', '油纸集火镜', 1, 'element', 3, { playerCooldownMul: 0.97 }, '每级使冷却缩短3%。'),
  I('i296', '焦木蓄冰罐', 2, 'element', 3, { burnMul: 1.055, zoneAreaMul: 1.04 }, '每级使灼烧效果增强5%、区域范围扩大4%。'),
  I('i297', '发条蓄火罐', 3, 'element', 3, { chillMul: 1.078 }, '每级使冰缓效果增强8%。'),
  I('i298', '白蜡导焰管', 1, 'element', 3, { zoneAreaMul: 1.05 }, '每级使区域范围扩大5%。'),
  I('i299', '铅皮炭匣', 2, 'element', 3, { playerCooldownMul: 0.972, chillMul: 1.048 }, '每级使冷却缩短3%、冰缓效果增强5%。'),
  I('i300', '陨铁冰匣', 4, 'element', 3, { burnMul: 1.072, zoneAreaMul: 1.052 }, '每级使灼烧效果增强7%、区域范围扩大5%。'),
  I('i301', '麻绳火折', 1, 'element', 3, { chillMul: 1.06 }, '每级使冰缓效果增强6%。'),
  I('i302', '硫磺引火绳', 2, 'element', 3, { zoneAreaMul: 1.046, burnMul: 1.048 }, '每级使区域范围扩大5%、灼烧效果增强5%。'),
  I('i303', '磁石烛台', 4, 'element', 3, { playerCooldownMul: 0.964, chillMul: 1.063 }, '每级使冷却缩短4%、冰缓效果增强6%。'),
  I('i304', '兽筋冰盐包', 1, 'element', 3, { burnMul: 1.06 }, '每级使灼烧效果增强6%。'),
  I('i305', '硝石药囊', 3, 'melee', 3, { dodgeAdd: 0.012, playerHpMul: 1.036 }, '每级使闪避率增加1个百分点、最大生命提高4%。'),
  I('i306', '油纸绷带', 5, 'summon', 3, { playerLifestealAdd: 0.008, playerArmorAdd: 0.018 }, '每级使吸血增加1个百分点、护甲增加2个百分点。'),
  I('i307', '焦木药贴', 2, 'melee', 3, { playerHpMul: 1.046 }, '每级使最大生命提高5%。'),
  I('i308', '发条护心镜', 3, 'summon', 3, { playerArmorAdd: 0.016, healMul: 1.046 }, '每级使护甲增加2个百分点、治疗效果提高5%。'),
  I('i309', '白蜡胸甲', 1, 'melee', 3, { playerRegenAdd: 0.08 }, '每级使每秒回复0.08生命。'),
  I('i310', '铅皮内衬', 2, 'summon', 3, { healMul: 1.046, playerLifestealAdd: 0.005 }, '每级使治疗效果提高5%、吸血增加0个百分点。'),
  I('i311', '陨铁垫肩', 3, 'melee', 3, { dodgeAdd: 0.016 }, '每级使闪避率增加2个百分点。'),
  I('i312', '麻绳汗衫', 1, 'summon', 3, { playerLifestealAdd: 0.006 }, '每级使吸血增加1个百分点。'),
  I('i313', '硫磺围巾', 2, 'melee', 3, { playerHpMul: 1.037, playerRegenAdd: 0.064 }, '每级使最大生命提高4%、每秒回复0.06生命。'),
  I('i314', '磁石靴底', 3, 'summon', 3, { playerArmorAdd: 0.016, healMul: 1.046 }, '每级使护甲增加2个百分点、治疗效果提高5%。'),
  I('i315', '兽筋鞋钉', 1, 'melee', 3, { playerRegenAdd: 0.08 }, '每级使每秒回复0.08生命。'),
  I('i316', '铜绿软垫', 2, 'summon', 3, { healMul: 1.046, playerLifestealAdd: 0.005 }, '每级使治疗效果提高5%、吸血增加0个百分点。'),
  I('i317', '朱漆急救包', 4, 'melee', 3, { dodgeAdd: 0.014, playerHpMul: 1.042 }, '每级使闪避率增加1个百分点、最大生命提高4%。'),
  I('i318', '黑铁药罐', 1, 'summon', 3, { playerLifestealAdd: 0.006 }, '每级使吸血增加1个百分点。'),
  I('i319', '灯芯绒布', 2, 'free', 3, { playerHpMul: 1.046 }, '每级使最大生命提高5%。'),
  I('i320', '蒸汽皮甲', 4, 'free', 3, { playerArmorAdd: 0.018, healMul: 1.052 }, '每级使护甲增加2个百分点、治疗效果提高5%。'),
  I('i321', '蛛丝鳞甲', 1, 'free', 3, { playerRegenAdd: 0.08 }, '每级使每秒回复0.08生命。'),
  I('i322', '云母补丁', 2, 'free', 3, { healMul: 1.046, playerLifestealAdd: 0.005 }, '每级使治疗效果提高5%、吸血增加0个百分点。'),
  I('i323', '帆布缝线', 4, 'free', 3, { dodgeAdd: 0.018 }, '每级使闪避率增加2个百分点。'),
  I('i324', '沥青纱布', 1, 'free', 3, { playerLifestealAdd: 0.006 }, '每级使吸血增加1个百分点。'),
  I('i325', '铜线夹板', 3, 'free', 3, { playerHpMul: 1.042, playerRegenAdd: 0.073 }, '每级使最大生命提高4%、每秒回复0.07生命。'),
  I('i326', '松脂药棉', 5, 'free', 3, { playerArmorAdd: 0.021, healMul: 1.061 }, '每级使护甲增加2个百分点、治疗效果提高6%。'),
  I('i327', '锡箔护踝', 2, 'free', 3, { playerRegenAdd: 0.092 }, '每级使每秒回复0.09生命。'),
  I('i328', '寒铁护指', 3, 'free', 3, { healMul: 1.052, playerLifestealAdd: 0.005 }, '每级使治疗效果提高5%、吸血增加0个百分点。'),
  I('i329', '黑铁账本', 1, 'engineer', 3, { creditMul: 1.05 }, '每级使信用点收益提高5%。'),
  I('i330', '灯芯算盘', 2, 'engineer', 3, { chestChanceMul: 1.055, xpGainMul: 1.032 }, '每级使宝箱掉率提高5%、经验获取提高3%。'),
  I('i331', '蒸汽秤盘', 3, 'ranged', 3, { playerPickupMul: 1.156 }, '每级使拾取范围扩大16%。'),
  I('i332', '蛛丝钱袋', 1, 'engineer', 3, { xpGainMul: 1.04 }, '每级使经验获取提高4%。'),
  I('i333', '云母钱夹', 2, 'ranged', 3, { creditMul: 1.046, playerPickupMul: 1.097 }, '每级使信用点收益提高5%、拾取范围扩大10%。'),
  I('i334', '帆布印章', 4, 'engineer', 3, { chestChanceMul: 1.072, xpGainMul: 1.042 }, '每级使宝箱掉率提高7%、经验获取提高4%。'),
  I('i335', '沥青钥匙', 1, 'ranged', 3, { playerPickupMul: 1.12 }, '每级使拾取范围扩大12%。'),
  I('i336', '铜线票根', 2, 'engineer', 3, { xpGainMul: 1.037, chestChanceMul: 1.048 }, '每级使经验获取提高4%、宝箱掉率提高5%。'),
  I('i337', '松脂放大镜', 4, 'ranged', 3, { creditMul: 1.06, playerPickupMul: 1.126 }, '每级使信用点收益提高6%、拾取范围扩大13%。'),
  I('i338', '锡箔罗盘', 1, 'engineer', 3, { chestChanceMul: 1.06 }, '每级使宝箱掉率提高6%。'),
  I('i339', '寒铁地图', 2, 'ranged', 3, { playerPickupMul: 1.138 }, '每级使拾取范围扩大14%。'),
  I('i340', '黄铜铁钩', 4, 'engineer', 3, { xpGainMul: 1.048, chestChanceMul: 1.063 }, '每级使经验获取提高5%、宝箱掉率提高6%。'),
  I('i341', '蜂蜡磁环', 1, 'ranged', 3, { creditMul: 1.05 }, '每级使信用点收益提高5%。'),
  I('i342', '铆钉皮带扣', 3, 'engineer', 3, { chestChanceMul: 1.062, xpGainMul: 1.036 }, '每级使宝箱掉率提高6%、经验获取提高4%。'),
  I('i343', '蛾翅小刀', 5, 'ranged', 3, { playerPickupMul: 1.168, creditMul: 1.061 }, '每级使拾取范围扩大17%、信用点收益提高6%。'),
  I('i344', '硝石量杯', 2, 'engineer', 3, { xpGainMul: 1.037, chestChanceMul: 1.048 }, '每级使经验获取提高4%、宝箱掉率提高5%。'),
  I('i345', '油纸天平', 3, 'free', 3, { creditMul: 1.052, playerPickupMul: 1.109 }, '每级使信用点收益提高5%、拾取范围扩大11%。'),
  I('i346', '焦木钱绳', 1, 'free', 3, { chestChanceMul: 1.06 }, '每级使宝箱掉率提高6%。'),
  I('i347', '发条钱箱', 2, 'free', 3, { playerPickupMul: 1.138 }, '每级使拾取范围扩大14%。'),
  I('i348', '白蜡算筹', 3, 'free', 3, { xpGainMul: 1.042, chestChanceMul: 1.055 }, '每级使经验获取提高4%、宝箱掉率提高5%。'),
  I('i349', '铅皮账夹', 1, 'free', 3, { creditMul: 1.05 }, '每级使信用点收益提高5%。'),
  I('i350', '陨铁夹袋', 2, 'free', 3, { chestChanceMul: 1.055, xpGainMul: 1.032 }, '每级使宝箱掉率提高5%、经验获取提高3%。'),
  I('i351', '黄铜驱虫铃', 4, 'engineer', 3, { hordeIntervalMul: 1.06, enemySpeedMul: 0.968 }, '每级使虫潮间隔延长6%、敌人移速降低3%。'),
  I('i352', '蜂蜡驱蛾灯', 1, 'engineer', 3, { enemyKnockResistAdd: -0.03 }, '每级使敌人击退抗性降低3个百分点。'),
  I('i353', '铆钉烟饼', 2, 'engineer', 3, { enemySpeedMul: 0.966 }, '每级使敌人移速降低3%。'),
  I('i354', '蛾翅威慑牌', 4, 'engineer', 3, { eliteChanceMul: 0.928, enemyKnockResistAdd: -0.032 }, '每级使精英出现率降低7%、敌人击退抗性降低3个百分点。'),
  I('i355', '硝石恐吓面具', 1, 'engineer', 3, { hordeIntervalMul: 1.05 }, '每级使虫潮间隔延长5%。'),
  I('i356', '油纸信号旗', 2, 'engineer', 3, { enemyKnockResistAdd: -0.028, eliteChanceMul: 0.952 }, '每级使敌人击退抗性降低3个百分点、精英出现率降低5%。'),
  I('i357', '焦木号角', 4, 'engineer', 3, { enemySpeedMul: 0.955 }, '每级使敌人移速降低5%。'),
  I('i358', '发条铜锣', 1, 'engineer', 3, { eliteChanceMul: 0.94 }, '每级使精英出现率降低6%。'),
  I('i359', '白蜡警笛', 3, 'engineer', 3, { hordeIntervalMul: 1.052, enemySpeedMul: 0.973 }, '每级使虫潮间隔延长5%、敌人移速降低3%。'),
  I('i360', '铅皮路障', 5, 'engineer', 3, { enemyKnockResistAdd: -0.042, eliteChanceMul: 0.926 }, '每级使敌人击退抗性降低4个百分点、精英出现率降低7%。'),
  I('i361', '朱漆铁丝网', 2, 'engineer', 3, { enemySpeedMul: 0.966 }, '每级使敌人移速降低3%。'),
  I('i362', '麻绳拒马', 3, 'engineer', 3, { eliteChanceMul: 0.938, enemyKnockResistAdd: -0.027 }, '每级使精英出现率降低6%、敌人击退抗性降低3个百分点。'),
  I('i363', '硫磺惊鸟铃', 1, 'engineer', 3, { hordeIntervalMul: 1.05 }, '每级使虫潮间隔延长5%。'),
  I('i364', '磁石稻草人', 2, 'engineer', 3, { enemyKnockResistAdd: -0.028, eliteChanceMul: 0.952 }, '每级使敌人击退抗性降低3个百分点、精英出现率降低5%。'),
  I('i365', '兽筋风铃', 3, 'engineer', 3, { enemySpeedMul: 0.961 }, '每级使敌人移速降低4%。'),
  I('i366', '铜绿烟熏罐', 1, 'engineer', 3, { eliteChanceMul: 0.94 }, '每级使精英出现率降低6%。'),
  I('i367', '朱漆驱虫粉', 2, 'engineer', 3, { hordeIntervalMul: 1.046, enemySpeedMul: 0.976 }, '每级使虫潮间隔延长5%、敌人移速降低2%。'),
  I('i368', '黑铁艾束', 3, 'engineer', 3, { enemyKnockResistAdd: -0.031, eliteChanceMul: 0.945 }, '每级使敌人击退抗性降低3个百分点、精英出现率降低6%。'),
  I('i369', '灯芯蚊香', 1, 'engineer', 3, { enemySpeedMul: 0.97 }, '每级使敌人移速降低3%。'),
  I('i370', '蒸汽警钟', 2, 'engineer', 3, { eliteChanceMul: 0.945, enemyKnockResistAdd: -0.024 }, '每级使精英出现率降低6%、敌人击退抗性降低2个百分点。'),
  I('i371', '蛛丝号旗', 4, 'engineer', 3, { hordeIntervalMul: 1.06, enemySpeedMul: 0.968 }, '每级使虫潮间隔延长6%、敌人移速降低3%。'),
  I('i372', '云母狼烟罐', 1, 'engineer', 3, { enemyKnockResistAdd: -0.03 }, '每级使敌人击退抗性降低3个百分点。'),
  I('i373', '帆布铁蒺藜', 2, 'engineer', 3, { enemySpeedMul: 0.966 }, '每级使敌人移速降低3%。'),
  I('i374', '沥青绊线', 4, 'engineer', 3, { eliteChanceMul: 0.928, enemyKnockResistAdd: -0.032 }, '每级使精英出现率降低7%、敌人击退抗性降低3个百分点。'),
  I('i375', '磁石长靴', 1, 'element', 3, { knockMul: 1.06 }, '每级使击退力度提高6%。'),
  I('i376', '兽筋轴承', 3, 'element', 3, { playerSpeedMul: 1.031, playerDamageMul: 1.036 }, '每级使移速提高3%、伤害提高4%。'),
  I('i377', '铜绿润滑脂', 5, 'element', 3, { playerCooldownMul: 0.958, knockMul: 1.074 }, '每级使冷却缩短4%、击退力度提高7%。'),
  I('i378', '朱漆弹簧', 2, 'element', 3, { playerDamageMul: 1.037, playerSpeedMul: 1.024 }, '每级使伤害提高4%、移速提高2%。'),
  I('i379', '黑铁发条', 3, 'element', 3, { knockMul: 1.062, playerCooldownMul: 0.973 }, '每级使击退力度提高6%、冷却缩短3%。'),
  I('i380', '灯芯齿轮', 1, 'element', 3, { playerSpeedMul: 1.03 }, '每级使移速提高3%。'),
  I('i381', '蒸汽皮带轮', 2, 'element', 3, { playerCooldownMul: 0.966 }, '每级使冷却缩短3%。'),
  I('i382', '蛛丝游丝', 3, 'element', 3, { playerDamageMul: 1.042, playerSpeedMul: 1.027 }, '每级使伤害提高4%、移速提高3%。'),
  I('i383', '云母摆轮', 1, 'free', 3, { knockMul: 1.06 }, '每级使击退力度提高6%。'),
  I('i384', '帆布快门', 2, 'free', 3, { playerSpeedMul: 1.028, playerDamageMul: 1.032 }, '每级使移速提高3%、伤害提高3%。'),
  I('i385', '沥青风门', 3, 'free', 3, { playerCooldownMul: 0.961 }, '每级使冷却缩短4%。'),
  I('i386', '铜线鞋带', 1, 'free', 3, { playerDamageMul: 1.04 }, '每级使伤害提高4%。'),
  I('i387', '松脂靴扣', 2, 'free', 3, { knockMul: 1.055, playerCooldownMul: 0.976 }, '每级使击退力度提高5%、冷却缩短2%。'),
  I('i388', '锡箔踏板', 4, 'free', 3, { playerSpeedMul: 1.036, playerDamageMul: 1.042 }, '每级使移速提高4%、伤害提高4%。'),
  I('i389', '寒铁滚轮', 1, 'free', 3, { playerCooldownMul: 0.97 }, '每级使冷却缩短3%。'),
  I('i390', '黄铜滚珠', 2, 'free', 3, { playerDamageMul: 1.037, playerSpeedMul: 1.024 }, '每级使伤害提高4%、移速提高2%。'),
  I('i391', '蜂蜡轴芯', 4, 'free', 3, { knockMul: 1.072, playerCooldownMul: 0.968 }, '每级使击退力度提高7%、冷却缩短3%。'),
  I('i392', '铆钉表芯', 1, 'free', 3, { playerSpeedMul: 1.03 }, '每级使移速提高3%。'),
  I('i393', '蛾翅钟芯', 2, 'free', 3, { playerCooldownMul: 0.966 }, '每级使冷却缩短3%。'),
  I('i394', '硝石棘爪', 4, 'free', 3, { playerDamageMul: 1.048, playerSpeedMul: 1.032 }, '每级使伤害提高5%、移速提高3%。'),
  I('i395', '油纸连杆', 1, 'free', 3, { knockMul: 1.06 }, '每级使击退力度提高6%。'),
  I('i396', '焦木曲柄', 3, 'free', 3, { playerSpeedMul: 1.031, playerDamageMul: 1.036 }, '每级使移速提高3%、伤害提高4%。'),
  I('i397', '发条踏扣', 5, 'free', 3, { playerCooldownMul: 0.958, knockMul: 1.074 }, '每级使冷却缩短4%、击退力度提高7%。'),
  I('i398', '白蜡绑带', 2, 'free', 3, { playerDamageMul: 1.037, playerSpeedMul: 1.024 }, '每级使伤害提高4%、移速提高2%。'),
  I('i399', '铅皮鞋垫', 3, 'free', 3, { knockMul: 1.062, playerCooldownMul: 0.973 }, '每级使击退力度提高6%、冷却缩短3%。'),
  I('i400', '陨铁气门', 1, 'free', 3, { playerSpeedMul: 1.03 }, '每级使移速提高3%。'),
];

export const ITEM_DEFS: readonly ItemDef[] = [...CODEX_ITEMS, ...CC_ITEMS];
export const ITEM_BY_ID: ReadonlyMap<string, ItemDef> = new Map(ITEM_DEFS.map((d) => [d.id, d]));
export const ITEM_IDS: readonly string[] = ITEM_DEFS.map((d) => d.id);
export const ITEM_MAX_LEVEL = 3;

/** 玩家身上的道具等级表（id → 等级，0 / 缺省 = 未持有） */
export type ItemLevels = Record<string, number>;

export function emptyItems(): ItemLevels {
  return {};
}

/** 全部效果键的中性值：倍率 1、增量 0 */
export type ItemBonuses = { readonly [K in ItemEffectKey]: number };

function neutralBonuses(): ItemBonuses {
  const out = {} as Record<string, number>;
  for (const k of ITEM_EFFECT_KEYS) out[k] = ITEM_ADD_KEYS.has(k) ? 0 : 1;
  return out as ItemBonuses;
}

/** 没有道具时的中性乘区（Player 字段初始化用） */
export const NO_ITEM_BONUSES: ItemBonuses = neutralBonuses();

/** 把道具等级表汇总成一组乘区：倍率键 = Π v^level，增量键 = Σ v×level */
export function itemBonuses(items: Readonly<ItemLevels>): ItemBonuses {
  const out = neutralBonuses() as unknown as Record<string, number>;
  for (const [id, lv] of Object.entries(items)) {
    const def = ITEM_BY_ID.get(id);
    if (!def || lv <= 0) continue;
    for (const [k, v] of Object.entries(def.effects)) {
      if (v === undefined) continue;
      out[k] = ITEM_ADD_KEYS.has(k) ? (out[k] ?? 0) + v * lv : (out[k] ?? 1) * Math.pow(v, lv);
    }
  }
  return out as ItemBonuses;
}

/** 道具升到 toLevel 时的卡面文案：每级效果 + 累计结果 */
export function itemLevelDesc(def: ItemDef, toLevel: number): string {
  if (toLevel <= 1) return def.desc;
  const total = itemBonuses({ [def.id]: toLevel });
  const parts: string[] = [];
  for (const [k, v] of Object.entries(def.effects)) {
    if (v === undefined) continue;
    parts.push(`${ITEM_EFFECT_NAME[k as ItemEffectKey] ?? k} ${effectText(k as ItemEffectKey, v)} → ${effectText(k as ItemEffectKey, total[k as ItemEffectKey])}`);
  }
  return `每级：${parts.join('，')}。`;
}

const ITEM_EFFECT_NAME: Readonly<Record<ItemEffectKey, string>> = {
  playerDamageMul: '伤害', playerSpeedMul: '移速', playerCooldownMul: '冷却', playerPickupMul: '拾取范围', playerHpMul: '最大生命',
  playerCritAdd: '暴击率', playerLifestealAdd: '吸血', playerArmorAdd: '护甲', playerRegenAdd: '每秒回复',
  xpGainMul: '经验获取', creditMul: '信用点收益', chestChanceMul: '宝箱掉率', healMul: '治疗效果', dodgeAdd: '闪避率',
  summonDamageMul: '召唤物伤害', summonSpeedMul: '召唤物移速', summonCountAdd: '召唤数量', turretDamageMul: '炮台伤害', turretFireRateMul: '炮台射击间隔',
  thornsMul: '荆棘伤害', meleeAreaMul: '近战范围', knockMul: '击退力度', projSpeedMul: '弹速', projSizeMul: '弹体大小', critDamageMul: '暴击伤害',
  burnMul: '灼烧', chillMul: '冰缓', zoneAreaMul: '区域范围',
  enemySpeedMul: '敌人移速', eliteChanceMul: '精英出现率', enemyKnockResistAdd: '敌人击退抗性', hordeIntervalMul: '虫潮间隔',
};

/** 一个效果键的数值文案：倍率 → ±x%，增量 → ±x 点（召唤数量换算成只数） */
function effectText(k: ItemEffectKey, v: number): string {
  if (k === 'summonCountAdd') return `+${Math.floor(v + 1e-9)}`;
  if (ITEM_ADD_KEYS.has(k)) return `${v >= 0 ? '+' : ''}${+v.toFixed(3)}`;
  const pct = Math.round((v - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

/** 世界侧乘区（交给 Mutations.applyDifficultyTier 叠到 difficulty 上） */
export function itemWorldEffects(b: ItemBonuses): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of ITEM_WORLD_KEYS) {
    const neutral = ITEM_ADD_KEYS.has(k) ? 0 : 1;
    if (b[k] !== neutral) out[k] = b[k];
  }
  return out;
}

// ───────────────────────── 图标 ─────────────────────────

/** FNV-1a：用 id 选形状，保证同一道具每次画出来都一样、不同道具大概率不同 */
export function itemHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * 道具类别图（v1.2.0，子涵：「有个道具就是一个绿色的光圈 / 方框，很 low」）。
 * 400 件道具不可能每件出一张图：按 effects 的首键归到 23 类，每类一张物件图 public/items/<key>.webp
 * （暗色圆底、物件本身不带稀有度色）。同类道具靠「类别图 + 稀有度角标 + 名字」区分。
 */
const ITEM_CATEGORY_BY_KEY: Readonly<Record<ItemEffectKey, string>> = {
  thornsMul: 'thorns',
  playerSpeedMul: 'speed', dodgeAdd: 'speed',
  playerCooldownMul: 'cooldown',
  playerPickupMul: 'pickup',
  playerHpMul: 'hp',
  playerCritAdd: 'crit', critDamageMul: 'crit',
  playerLifestealAdd: 'lifesteal',
  playerArmorAdd: 'armor',
  playerRegenAdd: 'heal', healMul: 'heal',
  xpGainMul: 'xp',
  creditMul: 'credit',
  chestChanceMul: 'chest',
  summonDamageMul: 'summonAtk',
  summonCountAdd: 'summonCount', summonSpeedMul: 'summonCount',
  turretDamageMul: 'turret', turretFireRateMul: 'turret',
  meleeAreaMul: 'melee',
  knockMul: 'knock', enemyKnockResistAdd: 'knock',
  projSpeedMul: 'proj', projSizeMul: 'proj',
  burnMul: 'burn',
  chillMul: 'chill',
  zoneAreaMul: 'zone',
  hordeIntervalMul: 'horde', enemySpeedMul: 'horde', eliteChanceMul: 'horde',
  playerDamageMul: 'damage',
};

/** 道具 → 类别图的 key（按 effects 首键；没有效果时归到 damage） */
export function itemCategory(def: ItemDef): string {
  const first = Object.keys(def.effects)[0] as ItemEffectKey | undefined;
  return (first && ITEM_CATEGORY_BY_KEY[first]) || 'damage';
}

/** 全部类别图的 key（public/items/<key>.webp） */
export const ITEM_CATEGORIES: readonly string[] = [...new Set(Object.values(ITEM_CATEGORY_BY_KEY))];

const artCache = new Map<string, HTMLImageElement>();

/** 类别图缓存（与 summonSprites 同一套做法：按需建 img，没解码完返回 null）。无 DOM 的测试环境直接返回 null */
function itemArt(key: string): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  let el = artCache.get(key);
  if (!el) {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    el = document.createElement('img');
    el.decoding = 'async';
    el.src = `${base}items/${key}.webp`;
    artCache.set(key, el);
  }
  return el.complete && el.naturalWidth > 0 ? el : null;
}

/**
 * 画「类别物件图 + 稀有度角标」，圆心 (cx, cy)、直径 size。返回 false = 图还没加载好，调用方回退到几何图标。
 * 角标 = 稀有度色细环 + 右上角小方牌（牌内点数 = 稀有度），颜色不烘进图里。
 */
export function drawItemArt(ctx: CanvasRenderingContext2D, key: string, cx: number, cy: number, size: number, color: string, rarity: number): boolean {
  const img = itemArt(key);
  if (!img) return false;
  ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
  drawRarityBadge(ctx, cx, cy, size / 2, color, rarity);
  return true;
}

/** 稀有度角标：以 (cx, cy) 为圆心、r 为图标半径 */
export function drawRarityBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, rarity: number): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = Math.max(1.2, r * 0.05);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.95, 0, Math.PI * 2);
  ctx.stroke();
  // 右上角（-45°）小方牌
  const a = -Math.PI / 4;
  const side = r * 0.5;
  ctx.globalAlpha = 1;
  ctx.translate(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
  ctx.rotate(a + Math.PI / 4);
  const h = side / 2;
  const k = side * 0.22;
  ctx.beginPath();
  ctx.moveTo(-h + k, -h);
  ctx.lineTo(h - k, -h);
  ctx.quadraticCurveTo(h, -h, h, -h + k);
  ctx.lineTo(h, h - k);
  ctx.quadraticCurveTo(h, h, h - k, h);
  ctx.lineTo(-h + k, h);
  ctx.quadraticCurveTo(-h, h, -h, h - k);
  ctx.lineTo(-h, -h + k);
  ctx.quadraticCurveTo(-h, -h, -h + k, -h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // 牌内点数 = 稀有度（1~5）
  const dots = Math.max(1, Math.min(5, Math.round(rarity)));
  const pr = Math.max(0.9, side * 0.075);
  const pitch = side * 0.17;
  ctx.fillStyle = 'rgba(20,17,14,0.9)';
  for (let i = 0; i < dots; i++) {
    const row = i < 3 ? 0 : 1;
    const col = i < 3 ? i : i - 3;
    const n = row === 0 ? Math.min(3, dots) : dots - 3;
    ctx.beginPath();
    ctx.arc((col - (n - 1) / 2) * pitch, (row - (dots > 3 ? 0.5 : 0)) * pitch, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 道具图标：以 (0, 0) 为中心、外接直径约 size（调用方负责 translate 到卡片中心）。
 * v1.2.0：优先画类别物件图（public/items/<类别>.webp）并叠稀有度角标；图没加载好时回退到原来的几何图标
 * （底形 + 内纹由 id 哈希决定，颜色按稀有度），保证卡片上永远不会是空的。
 */
export function itemIcon(ctx: CanvasRenderingContext2D, id: string, size: number): void {
  const def = ITEM_BY_ID.get(id);
  const color = def?.color ?? ITEM_RARITY_COLOR[1];
  const rarity = def?.rarity ?? 1;
  if (def && drawItemArt(ctx, itemCategory(def), 0, 0, size, color, rarity)) return;
  const h = itemHash(id);
  const s = size * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, s * 0.16);
  // 底：深色圆盘 + 稀有度描边（史诗 / 传说再加一圈细环）
  ctx.fillStyle = 'rgba(22,19,16,0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  if ((def?.rarity ?? 1) >= 4) {
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.84, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1.5, s * 0.14);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  const r = s * 0.58;
  // 底形（8 种）：由 id 哈希选
  const shape = h % 8;
  ctx.beginPath();
  if (shape === 0) polygon(ctx, r, 6, Math.PI / 6);            // 六边形
  else if (shape === 1) polygon(ctx, r, 3, -Math.PI / 2);      // 三角
  else if (shape === 2) polygon(ctx, r, 4, 0);                 // 菱形
  else if (shape === 3) ctx.rect(-r * 0.85, -r * 0.7, r * 1.7, r * 1.4); // 方牌
  else if (shape === 4) ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2); // 圆环
  else if (shape === 5) star(ctx, r, r * 0.45, 5, -Math.PI / 2); // 五角星
  else if (shape === 6) {                                      // 盾形
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.8, -r * 0.55);
    ctx.lineTo(r * 0.7, r * 0.35);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.7, r * 0.35);
    ctx.lineTo(-r * 0.8, -r * 0.55);
    ctx.closePath();
  } else {                                                     // 齿轮：八齿
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.72;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
  }
  ctx.globalAlpha = 0.22;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();
  // 内纹（6 种）：由 id 哈希的另一段选
  const mark = Math.floor(h / 8) % 6;
  const q = r * 0.5;
  ctx.beginPath();
  if (mark === 0) ctx.arc(0, 0, q * 0.42, 0, Math.PI * 2);        // 圆点
  else if (mark === 1) { ctx.moveTo(-q, -q); ctx.lineTo(q, q); }   // 斜杠
  else if (mark === 2) { ctx.moveTo(0, -q); ctx.lineTo(0, q); ctx.moveTo(-q, 0); ctx.lineTo(q, 0); } // 十字
  else if (mark === 3) { ctx.moveTo(-q, q); ctx.lineTo(0, -q); ctx.lineTo(q, q); ctx.closePath(); } // 上箭头
  else if (mark === 4) { ctx.moveTo(-q * 0.9, q * 0.5); ctx.lineTo(0, -q * 0.6); ctx.lineTo(q * 0.9, q * 0.5); } // 山形
  else { ctx.moveTo(-q, 0); ctx.lineTo(0, -q * 0.8); ctx.lineTo(q, 0); ctx.lineTo(0, q * 0.8); ctx.closePath(); } // 小菱形
  if (mark === 0 || mark === 3 || mark === 5) ctx.fill();
  else ctx.stroke();
  // 传说：四角小星点
  if ((def?.rarity ?? 1) === 5) {
    ctx.fillStyle = '#fff3cf';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      ctx.beginPath();
      ctx.arc(sx * s * 0.72, sy * s * 0.72, Math.max(1.2, s * 0.08), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function polygon(ctx: CanvasRenderingContext2D, r: number, n: number, rot: number): void {
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, outer: number, inner: number, n: number, rot: number): void {
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? outer : inner;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}
