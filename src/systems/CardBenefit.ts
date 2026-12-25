import { longestCooldown } from '../weapons/Weapon';
import type { World } from '../game/World';
import type { UpgradeOption } from './Upgrades';
import { ITEM_ADD_KEYS, ITEM_BY_ID, effectText, itemBonuses, type ItemEffectKey } from './Items';
import { benefitsFromSleeve, effectTargets, emitsProjectile, ITEM_EFFECT_NAME, NEEDS_BY_KEY, itemPrimaryKey, refundTargets, weaponArch } from './ItemBenefit';
import { computeModifiers, PASSIVE_IDS, type PassiveId } from './Passives';
import { CATALOG_MAP, EVOLUTIONS, weaponDefOf } from '../weapons/registry';

/** 发牌时的受益快照；缺对象才进备用池，不拿技能冷却或等候触发当作缺对象。 */
export interface CardBenefit {
  line: string;
  inactive: boolean;
  /** v1.7.10 卡面分开排「谁受益」和「改了什么」，不从 line 反拆角色名或数值。 */
  target?: string;
  changes?: string[];
}

export function cardBenefit(o: UpgradeOption, w: World): CardBenefit {
  const hero = w.character.name;
  const weaponName = (id: string) => w.weapons.some(x => x.id === id) ? weaponDefOf(id).name : id;
  // v1.7.10 只取确实在场的受益武器；角色名、技能名不是装备名。
  const weaponTarget = (ids: readonly string[]): string | undefined => {
    const weapons = w.weapons.filter(x => ids.includes(x.id));
    const first = weapons[0];
    if (first) return `${weaponName(first.id)}${weapons.length > 1 ? ` 等 ${weapons.length} 件` : ''}`;
    // v1.7.10 被动卡（移速、护甲、回血等）受益的是角色本人
    return ids.includes(hero) ? hero : undefined;
  };
  const yes = (names: string[], note?: string): CardBenefit => ({ inactive: false, target: weaponTarget(names), line: `当前受益：${weaponName(names[0] ?? hero)}${names.length > 1 ? ` 等 ${names.length} 件` : ''}${note ? `｜${note}` : ''}` });
  // v1.8.0：受益提示描述的是本局的装备。
  const no = (what: string): CardBenefit => ({ inactive: true, line: `尚无${what}｜本局暂不生效` });
  const forWeapons = (weapons: World['weapons'], what: string, note?: string) => weapons.length ? yes(weapons.map(x => x.id), note) : no(what);
  const item = ITEM_BY_ID.get(o.key.slice(5));
  if (o.key.startsWith('item:') && item) {
    const primary = itemPrimaryKey(item);
    const keys = [primary, ...(Object.keys(item.effects) as ItemEffectKey[]).filter(k => k !== primary)];
    const active = keys.map(key => ({key, targets: effectTargets(w, key)})).filter(group => group.targets.length);
    const first = active[0];
    if (!first) return no(NEEDS_BY_KEY[primary] ?? '可用武器');
    const bonuses = itemBonuses(w.player.items);
    // 每个生效的效果各写一段「谁：什么数值 前 → 后」，数值写法与卡片说明一致（点 / %）
    const segments = active.map(({ key, targets }) => {
      const add = ITEM_ADD_KEYS.has(key);
      const before = bonuses[key];
      const after = add ? before + item.effects[key]! : before * item.effects[key]!;
      // 还没有任何同类加成时只写结果（「+3 点」），已有加成才写「前 → 后」
      const neutral = add ? before === 0 : before === 1;
      const value = neutral ? effectText(key, after) : `${effectText(key, before)} → ${effectText(key, after)}`;
      const change = `${ITEM_EFFECT_NAME[key]} ${value}`;
      return { targets, change, text: `道具${change}` };
    });
    // 一组受益对象的名字：武器写名字（多把写「等 N 件」），其余是角色
    const namesOf = (ids: readonly string[]): string[] => {
      const weapons = ids.filter(id => w.weapons.some(x => x.id === id));
      const out = weapons.length ? [weaponName(weapons[0]!) + (weapons.length > 1 ? ` 等 ${weapons.length} 件` : '')] : [];
      return [...out, ...ids.filter(id => !weapons.includes(id)).map(id => weaponName(id))];
    };
    const named = new Set<string>();
    const groups: string[] = [];
    for (const { targets } of active) for (const n of namesOf(targets)) if (!named.has(n)) { named.add(n); groups.push(n); }
    const condition = o.needs?.includes('部分需要') ? `；${o.needs}` : '';
    // 受益对象相同（或只有一个效果）时写「对象｜数值；数值」；对象不同时每段各自标明对象
    const sameTargets = segments.every(seg => namesOf(seg.targets).join() === namesOf(segments[0]!.targets).join());
    const text = sameTargets
      ? segments.map(seg => seg.text).join('；')
      : segments.map(seg => `${namesOf(seg.targets).join('、')}｜${seg.text}`).join('；');
    return {
      inactive: false,
      line: sameTargets ? `当前受益：${groups.join('、')}｜${text}${condition}` : `当前受益：${text}${condition}`,
      target: groups.join('、'),
      changes: segments.map(seg => seg.change),
    };
  }
  if (o.key.startsWith('weapon:') || o.kind === 'evolve') {
    const from = w.getWeapon(o.icon)?.level ?? 0;
    if (o.kind === 'evolve') {
      const evo = EVOLUTIONS.find(e => e.to === o.icon);
      if (evo) return { ...yes([weaponDefOf(evo.from).name], `进化成${o.title}`), target: weaponDefOf(evo.from).name };
    }
    const benefit = yes([o.title], `等级 ${from} → ${from + (o.kind === 'boost' ? 2 : 1)}`);
    // v1.7.10 新武器取自己的一级参数，原简介（包括协同 / 联动提示）不动。
    if (o.tag === '新武器') { benefit.changes = [weaponDefOf(o.icon).describe(1)]; benefit.target = '本局新增的武器'; }
    else benefit.target = o.title;
    return benefit;
  }
  const shots = w.weapons.filter(emitsProjectile);
  const id = o.icon as PassiveId;
  if (o.key === `passive:${id}` && PASSIVE_IDS.includes(id)) {
    // 只比较该被动自己的加成，不把临时技能或异变乘区算成卡牌的功劳。
    const lv = w.player.passiveLevels;
    const before = computeModifiers(lv);
    const after = computeModifiers({ ...lv, [id]: lv[id] + (o.kind === 'boost' ? 2 : 1) });
    const [label, key] = ({ swiftboots: ['移速', 'speedMul'], magnet: ['拾取范围', 'pickupMul'], armor: ['接触承伤', 'contactDamageMul'], regen: ['每跳回血', 'regenPerTick'], cooldown: ['冷却', 'cooldownMul'], power: ['伤害', 'damageMul'], homing: ['转向', 'homingMul'] } as const)[id];
    const fmt = (n: number) => id === 'regen' ? `${n}` : `${+(n * 100).toFixed(1)}%`;
    const change = `${label} ${fmt(before[key])} → ${fmt(after[key])}`;
    const note = `${id === 'homing' ? '' : '被动'}${change}`;
    let benefit: CardBenefit;
    if (id === 'homing') {
      benefit = forWeapons(w.weapons.filter(x => weaponArch(x) === 'missile'), '追踪飞弹', note);
    } else if (id === 'cooldown' || id === 'power') {
      const targets = effectTargets(w, id === 'cooldown' ? 'playerCooldownMul' : 'playerDamageMul');
      benefit = targets.length ? yes(targets, note) : no('适用武器');
    } else {
      benefit = yes([hero], note);
    }
    return { ...benefit, changes: [change] };
  }
  switch (o.key) {
    // v1.8.0：显示本局受益的手写和目录武器
    case 'reward:P01': return forWeapons(refundTargets(w, o.key), '回程镖');
    case 'reward:P26': return forWeapons(refundTargets(w, o.key), '脉冲武器');
    case 'reward:P28': return forWeapons(w.weapons.filter(x => ['orbit','orbit_prime'].includes(x.id)), '护身环刃');
    case 'reward:P11': {
      const targets = [...new Set([...effectTargets(w, 'burnMul'), ...effectTargets(w, 'chillMul')])];
      return targets.length ? yes(targets) : no('灼烧或冰缓来源');
    }
    case 'reward:P08': return forWeapons(w.weapons.filter(x => weaponArch(x) === 'zone' || CATALOG_MAP.get(x.id)?.modifiers.includes('slowzone')), '地面场');
    case 'reward:P05': case 'reward:P14': {
      const burn = o.key === 'reward:P14';
      const targets = effectTargets(w, burn ? 'burnMul' : 'chillMul');
      return targets.length ? yes(targets) : no(burn ? '灼烧来源' : '冰缓来源');
    }
    case 'reward:P04': return forWeapons(w.ownedWeaponCount === 1 ? shots : [], '单持的射击武器');
    case 'reward:P16': return forWeapons(shots, '射击武器');
    // v1.8.0：回旋镖仍吃三脚底座的增伤，袖标只列能飞得更远的武器
    case 'reward:P17': return forWeapons(w.weapons.filter(benefitsFromSleeve), '可延长弹体寿命的武器');
    case 'reward:P13': case 'reward:U11': return forWeapons(shots.filter(x => x === w.weapons[0]), '能射击的主武器');
    case 'reward:P30': return forWeapons(shots.filter(x => x.level >= 5 && (!w.rewards.primeWeapon || w.rewards.primeWeapon === x.id)), '满级射击武器');
    case 'reward:P21': return w.character.skill.kind === 'summon' ? yes([w.character.skill.name]) : w.skill.passive.minions.length ? yes(['临时僚机']) : no('技能僚机');
    case 'reward:P10': case 'reward:P25': return yes([w.character.skill.name]);
    case 'reward:U01': return yes([hero], `重掷 ${w.rewards.rerolls} → ${w.rewards.rerolls + 2}`);
    // v1.8.0：卡上只标出本次真正重置的武器
    case 'reward:U07': {
      const best = longestCooldown(w.weapons);
      return best ? yes([best.id]) : no('可重置的武器');
    }
    default: return yes([hero]);
  }
}
