/**
 * 武器的一句话描述 + 出处（v1.3，plan-final 第 1 节「武器描述 + origin」）。
 *
 * - describeWeapon(spec, lv)：13 个原型各 3 种出手句式（按 id 哈希选一种），修饰各接一个短句，
 *   末尾是这一级的实际数值（「每 0.9 秒打 1 枚」「一轮 4 枚」「留 4 秒」）；
 * - describeWeaponUpgrade(spec, to, from)：升级卡用，按字段列出升级前后的实际数值，再附出手句；
 * - origin：每把武器的出处幕（0~4）与打它的班组。按名字关键词归幕，归不进的按序号补到人最少的幕，
 *   保证每幕每个原型至少 3 把（assignOrigins 在 registry.ts 里对全部目录武器统一跑一次）。
 *
 * 本文件只引类型与 Items.itemHash，不参与武器类的模块环。
 */
import { itemHash } from '../../systems/Items';
import type { Archetype, WeaponModifier, WeaponSpec } from './GenericWeapon';

/** 生成描述要读的字段（buildCatalog 在 summary 生成前还没有 summary，所以不要求完整的 WeaponSpec） */
export type DescribableSpec = Pick<WeaponSpec, 'id' | 'archetype' | 'modifiers' | 'stats' | 'summonLife'>;

/** 出处幕：0~4 = 那一幕的班组打的，-1 = 还没归幕（只在分配途中出现；查不到出处的武器也是 -1） */
export type WeaponAct = 0 | 1 | 2 | 3 | 4 | -1;

/** 武器出处：哪一幕的班组打的 */
export interface WeaponOrigin {
  /** 出处幕（0~4；-1 = 查不到） */
  readonly act: WeaponAct;
  /** 打这把武器的班组（卡面角标「盐与铁 · 车场班组打的」） */
  readonly maker: string;
}

/** 每幕打武器的班组 */
export const ACT_MAKER: readonly string[] = ['哨站班组打的', '车场班组打的', '渠务班组打的', '泵站班组打的', '税关班组打的'];

/** 名字关键词 → 出处幕（按幕的顺序找，先找到的算） */
const ACT_KEYWORDS: readonly (readonly string[])[] = [
  ['烬', '焰', '火', '燃', '焦', '炭', '煤', '硫', '蛾', '巢', '哨'],
  ['盐', '铁', '钢', '铜', '铅', '锡', '铆', '钉', '锈', '轴', '簧', '发条', '骨'],
  ['霜', '冰', '瓷', '陶', '寒', '冻', '雪', '釉', '玻璃', '水银'],
  ['炉', '泵', '汽', '阀', '管', '渣', '糖', '蜡', '钟'],
  ['税', '环城', '闸', '印', '关', '城', '巡', '夜', '曜'],
];

// v1.8.0：分火和关主优先都会改变目标，余烬飞弹与目录飞弹共用出手说明。
export const MISSILE_AIM = '通常朝近处的虫发射飞弹';

/** 每个原型的 3 种出手句式（按 id 哈希选一种） */
const ACTION: Readonly<Record<Archetype, readonly [string, string, string]>> = {
  bolt: ['朝最近的虫直着打钉', '照着最近那只虫直打', '抬手就是一发直弹'],
  missile: ['朝虫群放出飞弹', '把飞弹撂进虫堆', MISSILE_AIM],
  orbit: ['放出护身刃贴身转', '几片刃围着你打转', '身侧一圈刃自己转'],
  nova: ['从脚边震开一圈', '跺一下脚，震开一圈', '脚底下炸出一圈气浪'],
  chain: ['电弧先咬最近的一只', '一道电弧窜出去咬虫', '电弧从手边跳出去'],
  beam: ['朝最近的虫持续喷', '对着最近的虫一直喷', '锁定最近的虫持续喷'],
  zone: ['在虫脚下留一块地', '把一块烫地丢在虫脚下', '虫脚下铺开一块地'],
  lob: ['往虫堆里扔', '把手里的家伙撂进虫堆', '朝虫多的地方抛一个'],
  boomerang: ['甩出去再飞回来', '扔出去，转一圈回来', '丢出去又绕回手里'],
  summon: ['叫帮手跟着你', '吹一声，帮手就跟上来', '放几个帮手替你咬'],
  turret: ['在前方支一挺枪', '往前面地上一墩，支起枪', '在前头架起一挺枪'],
  aura: ['身周常带一圈', '身边一直罩着一圈', '靠近你的一圈都算数'],
  burst: ['朝四面八方同时撒', '绕着一圈一起打出去', '四面一起撒弹'],
};

/** 修饰短句 */
const MOD_PHRASE: Readonly<Record<WeaponModifier, string>> = {
  burn: '挨到的虫接着烧',
  chill: '挨到的虫走慢',
  knock: '撞得远',
  pierce: '穿过前排继续走，越往后越轻',
  lifesteal: '打中回血',
  execute: '残血的直接带走',
  slowzone: '留一段走不快的地',
  // v1.8.0：说明命中效果和时长，光束沿用升级卡的射程单位。
  web: '命中减速 0.6 秒',
};

/** 按名字关键词归幕；归不进返回 -1 */
export function actByName(name: string): WeaponAct {
  for (let act = 0; act < ACT_KEYWORDS.length; act++) {
    if ((ACT_KEYWORDS[act] ?? []).some((k) => name.includes(k))) return act as 0 | 1 | 2 | 3 | 4;
  }
  return -1;
}

/** 关键词归幕的出处（归不进的先记 -1，由 assignOrigins 补） */
export function originByName(name: string): WeaponOrigin {
  return { act: actByName(name), maker: '' };
}

// v1.8.0：判定、绘制和说明共用内圈半径与裂弹名单。
export const STONE_INNER_RADIUS = 55;
export const SPLIT_MISSILE_TEXT = '每轮首次命中后裂出两枚半伤追击弹';
export function isSplitMissile(id: string): boolean {
  return id === 'g_missile_12' || id === 'g_missile_41';
}

const FIELD_ACTION: Readonly<Record<string, string>> = {
  g_missile_01: '想先打远处的虫，飞镖飞得快、锁得远',
  g_missile_02: '灰蛾弹出手勤，配追踪仪拐弯更灵',
  g_orbit_01: `1 片守内圈（半径 ${STONE_INNER_RADIUS}），其余扫外沿`,
  g_orbit_02: '铁屑片多转得快，适合贴身扫虫',
};

function actionOf(spec: DescribableSpec): string {
  const special = FIELD_ACTION[spec.id];
  if (special) return special;
  const a = ACTION[spec.archetype] ?? ACTION.bolt;
  return a[itemHash(spec.id) % a.length] ?? a[0] ?? '';
}

function at(arr: readonly number[] | undefined, lv: number): number {
  if (!arr || arr.length === 0) return 0;
  return arr[Math.min(Math.max(1, lv), arr.length) - 1] ?? 0;
}

/** 数值去掉多余的 0：0.90 → 0.9，6.00 → 6 */
function num(v: number): string {
  return String(+v.toFixed(2));
}

/** 新武器的一级数值说明 */
function statLine(spec: DescribableSpec, lv: number): string {
  const st = spec.stats;
  const cd = num(at(st.cooldown, lv));
  const cnt = Math.round(at(st.count, lv));
  const range = Math.round(at(st.range, lv));
  const area = Math.round(at(st.area, lv));
  const dur = num(at(st.duration, lv));
  let s: string;
  switch (spec.archetype) {
    case 'bolt': s = `每 ${cd} 秒打 ${cnt} 枚`; break;
    case 'missile': s = `一轮 ${cnt} 枚`; break;
    // 环刃升级常常是「片数变多、单片伤害略降」，只写伤害会看成越升越弱
    case 'orbit': s = `每圈 ${cnt} 片 · ${spec.id === 'g_orbit_01' ? '外圈半径' : '半径'} ${area}`; break;
    case 'nova': s = `每 ${cd} 秒震一次，波及半径 ${area}`; break;
    case 'chain': s = `连跳 ${cnt} 次`; break;
    case 'beam': s = `射程 ${range}`; break;
    case 'zone': s = `留 ${dur} 秒`; break;
    case 'lob': s = `炸开半径 ${area}`; break;
    case 'boomerang': s = `每 ${cd} 秒一轮`; break;
    case 'summon': s = cnt > 1 ? `${cnt} 只，会引怪，阵亡 5 秒后归队` : '会引怪，阵亡 5 秒后归队'; break;
    case 'turret': s = `同时 ${cnt} 座，固定阵地`; break;
    case 'aura': s = `半径 ${area}`; break;
    case 'burst': s = `一圈 ${cnt} 发`; break;
    default: s = `每 ${cd} 秒 ${cnt} 个`;
  }
  return s;
}

/** 武器一句话：出手句（3 选 1）+ 修饰短句 + 这一级的实际数值 */
export function describeWeapon(spec: DescribableSpec, lv = 1): string {
  const mods = spec.modifiers.map((m) => MOD_PHRASE[m]).filter(Boolean);
  const head = mods.length ? `${actionOf(spec)}，${mods.join('，')}` : actionOf(spec);
  const split = isSplitMissile(spec.id) ? ` · ${SPLIT_MISSILE_TEXT}` : '';
  return `${head}。${statLine(spec, lv)}${split}`;
}

// v1.8.0：只比较出手真正用到的字段。光束和光环按固定节拍结算，环刃也不读表里的冷却。
const COUNTS: Partial<Record<Archetype, string>> = {
  bolt: '弹数', missile: '飞弹数', orbit: '片数', chain: '连跳', zone: '圈数', lob: '投掷数',
  boomerang: '镖数', summon: '随从数', turret: '炮台数', burst: '弹数',
};

export function describeWeaponUpgrade(spec: DescribableSpec, toLevel: number, fromLevel?: number): string {
  if (toLevel <= 1) return describeWeapon(spec, 1);
  const from = Math.max(1, fromLevel ?? toLevel - 1);
  const arch = spec.archetype;
  const parts: string[] = [];
  const compare = (key: keyof WeaponSpec['stats'], label: string, unit = '') => {
    const values = spec.stats[key];
    const a = at(values, from), b = at(values, toLevel);
    // 环刃即使片数不变也要和单片伤害放在一起。伤害取整会抹掉差值时保留小数。
    const paired = arch === 'orbit' && (key === 'count' || key === 'damage');
    if (a === b && !paired) return;
    const format = key === 'damage' && Math.round(a) !== Math.round(b) ? Math.round : num;
    const before = format(a), after = format(b);
    parts.push(before === after ? `${label} ${after}${unit}` : `${label} ${before}${unit} → ${after}${unit}`);
  };
  const count = COUNTS[arch];
  if (count) compare('count', count);
  compare('damage', arch === 'orbit' ? '单片伤害' : '伤害');
  // v1.8.0：随从攻击、阵亡归队各有计时，这一项只表示多久检查一次补位。
  if (arch !== 'orbit' && arch !== 'beam' && arch !== 'aura') compare('cooldown', arch === 'summon' ? '补位检查' : '冷却', 's');
  if (arch === 'zone') compare('duration', '持续', 's');
  if (['orbit','nova','zone','lob','aura'].includes(arch)) compare('area', spec.id === 'g_orbit_01' ? '外圈半径' : '半径');
  else if (arch !== 'summon') compare('range', '射程');
  if (isSplitMissile(spec.id)) parts.push(SPLIT_MISSILE_TEXT);
  return [...parts, actionOf(spec)].join(' · ');
}

/**
 * 补齐出处：归不进幕的（origin.act < 0）按序号补到该原型里把数最少的幕，保证每幕每原型都有够数的武器。
 * 直接写在传入对象的 origin 上（只在注册表汇总时对各批目录武器跑一次）。
 */
export function assignOrigins(specs: readonly WeaponSpec[]): void {
  const byArch = new Map<string, WeaponSpec[]>();
  for (const s of specs) byArch.set(s.archetype, [...(byArch.get(s.archetype) ?? []), s]);
  for (const [, list] of byArch) {
    const counts = [0, 0, 0, 0, 0];
    for (const s of list) {
      const act = s.origin?.act ?? -1;
      if (act >= 0) counts[act] = (counts[act] ?? 0) + 1;
    }
    let rotate = 0;
    for (const s of list) {
      if ((s.origin?.act ?? -1) >= 0) continue;
      let act: 0 | 1 | 2 | 3 | 4 = 0;
      for (let a = 1; a < counts.length; a++) if ((counts[a] ?? 0) < (counts[act] ?? 0)) act = a as 0 | 1 | 2 | 3 | 4;
      if ((counts[act] ?? 0) >= 3) act = (rotate++ % ACT_MAKER.length) as 0 | 1 | 2 | 3 | 4; // 各幕都够数了，剩下的轮流分
      counts[act] = (counts[act] ?? 0) + 1;
      (s as { origin?: WeaponOrigin }).origin = { act, maker: ACT_MAKER[act] ?? '' };
    }
    for (const s of list) {
      const act = s.origin?.act ?? -1;
      if (act >= 0 && !s.origin?.maker) (s as { origin?: WeaponOrigin }).origin = { act, maker: ACT_MAKER[act] ?? '' };
    }
  }
}
