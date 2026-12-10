import type { World } from '../game/World';
import type { UpgradeOption } from './Upgrades';
import { ITEM_ADD_KEYS, ITEM_BY_ID, effectText, itemBonuses, type ItemEffectKey } from './Items';
import { effectTargets, emitsProjectile, ITEM_EFFECT_NAME, NEEDS_BY_KEY, itemPrimaryKey, weaponArch } from './ItemBenefit';
import { computeModifiers, PASSIVE_IDS, type PassiveId } from './Passives';
import { CATALOG_MAP, EVOLUTIONS, weaponDefOf } from '../weapons/registry';

/** 发牌时的受益快照；缺对象才进备用池，不拿技能冷却或等候触发当作缺对象。 */
export interface CardBenefit { line: string; inactive: boolean }

export function cardBenefit(o: UpgradeOption, w: World): CardBenefit {
  const hero = w.character.name;
  const weaponName = (id: string) => w.weapons.some(x => x.id === id) ? weaponDefOf(id).name : id;
  const yes = (names: string[], note?: string): CardBenefit => ({ inactive: false, line: `当前受益：${weaponName(names[0] ?? hero)}${names.length > 1 ? ` 等 ${names.length} 件` : ''}${note ? `｜${note}` : ''}` });
  const no = (what: string): CardBenefit => ({ inactive: true, line: `尚无${what}｜本班暂不生效` });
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
      return { targets, text: `道具${ITEM_EFFECT_NAME[key]} ${value}` };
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
    return sameTargets
      ? yes([groups.join('、')], `${text}${condition}`)
      : { inactive: false, line: `当前受益：${text}${condition}` };
  }
  if (o.key.startsWith('weapon:') || o.kind === 'evolve') {
    const from = w.getWeapon(o.icon)?.level ?? 0;
    if (o.kind === 'evolve') {
      const evo = EVOLUTIONS.find(e => e.to === o.icon);
      if (evo) return yes([weaponDefOf(evo.from).name], `进化成${o.title}`);
    }
    return yes([o.title], `等级 ${from} → ${from + (o.kind === 'boost' ? 2 : 1)}`);
  }
  const shots = w.weapons.filter(emitsProjectile);
  const matches = (id: string) => w.weapons.filter(x => x.id === id);
  const id = o.icon as PassiveId;
  if (o.key === `passive:${id}` && PASSIVE_IDS.includes(id)) {
    // 只比较该被动自己的加成，不把临时技能或异变乘区算成卡牌的功劳。
    const lv = w.player.passiveLevels;
    const before = computeModifiers(lv);
    const after = computeModifiers({ ...lv, [id]: lv[id] + (o.kind === 'boost' ? 2 : 1) });
    const [label, key] = ({ swiftboots: ['移速', 'speedMul'], magnet: ['拾取范围', 'pickupMul'], armor: ['接触承伤', 'contactDamageMul'], regen: ['每跳回血', 'regenPerTick'], cooldown: ['冷却', 'cooldownMul'], power: ['伤害', 'damageMul'], homing: ['转向', 'homingMul'] } as const)[id];
    const fmt = (n: number) => id === 'regen' ? `${n}` : `${+(n * 100).toFixed(1)}%`;
    const note = `${id === 'homing' ? '' : '被动'}${label} ${fmt(before[key])} → ${fmt(after[key])}`;
    if (id === 'homing') return forWeapons(w.weapons.filter(x => weaponArch(x) === 'missile'), '追踪飞弹', note);
    if (id === 'cooldown' || id === 'power') {
      const targets = effectTargets(w, id === 'cooldown' ? 'playerCooldownMul' : 'playerDamageMul');
      return targets.length ? yes(targets, note) : no('适用武器');
    }
    return yes([hero], note);
  }
  switch (o.key) {
    case 'reward:P01': return forWeapons(matches('boomerang'), '回程镖');
    case 'reward:P26': return forWeapons(matches('nova'), '脉冲武器');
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
    case 'reward:P16': case 'reward:P17': return forWeapons(shots, '射击武器');
    case 'reward:P13': case 'reward:U11': return forWeapons(shots.filter(x => x === w.weapons[0]), '能射击的主武器');
    case 'reward:P30': return forWeapons(shots.filter(x => x.level >= 5 && (!w.rewards.primeWeapon || w.rewards.primeWeapon === x.id)), '满级射击武器');
    case 'reward:P21': return w.character.skill.kind === 'summon' ? yes([w.character.skill.name]) : w.skill.passive.minions.length ? yes(['临时僚机']) : no('技能僚机');
    case 'reward:P10': case 'reward:P25': return yes([w.character.skill.name]);
    case 'reward:U01': return yes([hero], `重掷 ${w.rewards.rerolls} → ${w.rewards.rerolls + 2}`);
    case 'reward:U07': return forWeapons(w.weapons.filter(x => 'resetCooldown' in x), '可重置的武器');
    default: return yes([hero]);
  }
}
