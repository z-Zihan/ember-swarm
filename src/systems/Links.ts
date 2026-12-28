/**
 * 武器联动（v1.0，Codex 设计）：两把**不同武器谱系**各带一个标签凑对时激活一条特效。
 * 与 Synergies 互补：联动是"事件触发型"的小彩蛋——命中/拾取/护盾破时发生一次特效。
 * 每局最多激活 3 条（按发现顺序），每条有内置 CD；直接走 damageEnemy/applyBurn，不经 GenericWeapon.hit 递归。
 */
import type { World } from '../game/World';
import type { Enemy } from '../entities/Enemy';
import { canHitEnemy, damageEnemy, applyBurn } from './Combat';
import { baseWeaponOf, CATALOG_MAP, WEAPON_DEFS, weaponDefOf } from '../weapons/registry';
import { pactLinkCdMul } from './Rewards';
import type { WeaponId } from '../weapons/Weapon';

/** 联动标签：从武器的修饰 + 原型推导 */
export type LinkTag = 'burn' | 'chill' | 'pierce' | 'knock' | 'lifesteal' | 'execute' | 'slowzone' | 'web' | 'boomerang' | 'beam' | 'summon' | 'zone' | 'orbit' | 'burst' | 'nova' | 'chain' | 'lob' | 'shield' | 'pickup';

const VALID_TAGS: ReadonlySet<string> = new Set<string>(['burn', 'chill', 'pierce', 'knock', 'lifesteal', 'execute', 'slowzone', 'web', 'boomerang', 'beam', 'summon', 'zone', 'orbit', 'burst', 'nova', 'chain', 'lob', 'shield', 'pickup']);

/** 一把武器的标签集合（修饰 + 原型各一；进化形态自动继承基础武器标签） */
export function tagsOf(id: WeaponId): LinkTag[] {
  const out: LinkTag[] = [];
  const base = baseWeaponOf(id);
  const c = CATALOG_MAP.get(base);
  if (c) {
    for (const m of c.modifiers) if (VALID_TAGS.has(m)) out.push(m as LinkTag);
    if (VALID_TAGS.has(c.archetype)) out.push(c.archetype as LinkTag);
    // 光环 = 拾取类（虹吸/热浪等），让 pickup 标签的联动可达
    if (c.archetype === 'aura') out.push('pickup');
    return out;
  }
  // 手写 10 把及进化形态
  const hand: Partial<Record<string, LinkTag[]>> = {
    missile: ['pierce'],
    orbit: ['orbit'],
    nova: ['nova'],
    arc: ['chain'],
    flamethrower: ['burn', 'beam'],
    grenade: ['lob', 'knock'],
    boomerang: ['boomerang'],
    frost: ['chill'],
    wolf: ['summon'],
    thorns: ['zone', 'shield'],
  };
  return hand[base] ?? [];
}

export interface LinkDef {
  readonly id: string;
  readonly name: string;
  readonly a: LinkTag;
  readonly b: LinkTag;
  /** 触发时机 */
  readonly on: 'hitStatus' | 'pierceSecond' | 'lastHit' | 'returnHit' | 'pushedIntoZone' | 'shieldAbsorb' | 'beamFocus' | 'summonFifth' | 'bladeChill' | 'poisonCharge' | 'killWhileChilled' | 'shieldBreak' | 'pickupNearStatus';
  /** 内置 CD（秒） */
  readonly cd: number;
  readonly toast: string;
  /** 贴在单只虫身上的效果需要实体，其余按原范围在坐标处查找。 */
  readonly direct?: boolean;
  /** 效果（H = 两武器 Lv1 单次预算伤害均值） */
  // v1.8.0：无合法敌人返回空，有目标但状态未改变返回假，两者都不记生效。
  readonly run: (w: World, e: Enemy | null, H: number, x: number, y: number) => boolean | null;
}

/** 一把武器 Lv1 的单次预算伤害（目录武器取 damage[0]，手写取 10） */
function hitBudget(id: WeaponId): number {
  const base = id.startsWith('evo:') ? id.slice(4) : id;
  const c = CATALOG_MAP.get(base);
  if (c) return c.stats.damage[0] ?? 10;
  return 10;
}

/** 范围伤害（联动专用：origin 标记由 run 内部处理，这里只做范围） */
function aoe(w: World, x: number, y: number, r: number, dmg: number, burn = false): boolean | null {
  let hit = false;
  const targets = w.enemiesNear(x, y, r, []);
  if (!targets.length) return null;
  for (const e of targets) {
    if (damageEnemy(w, e, dmg, e.x - x, e.y - y, 60) > 0) hit = true;
    if (burn) applyBurn(e, dmg * 0.3, w);
  }
  w.particles.ring(x, y, '#ffd878', r, 0.4, 4, true);
  return hit;
}

// v1.8.0：一轮打中多只也只记一次，不能因为已有命中而短路后面的伤害。
function strike(w: World, targets: Enemy[], x: number, y: number, dmg: number, knock: number): boolean | null {
  if (!targets.length) return null;
  let hit = false;
  for (const t of targets) if (damageEnemy(w, t, dmg, t.x - x, t.y - y, knock) > 0) hit = true;
  return hit;
}

function chill(e: Enemy | null, mul: number): boolean {
  if (!e) return false;
  const changed = e.chillTime < 2 || e.chillMul > mul;
  e.chillTime = Math.max(e.chillTime, 2);
  e.chillMul = Math.min(e.chillMul, mul);
  return changed;
}

export const LINKS: readonly LinkDef[] = [
  { id: 'steam', name: '白汽开锅', a: 'burn', b: 'chill', on: 'hitStatus', cd: 3, toast: '冰壳里有一团火。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 42, 1.2 * H, true) },
  { id: 'stringLights', name: '串灯', a: 'chain', b: 'pierce', on: 'pierceSecond', cd: 2, toast: '整条街都亮了。',
    run: (w, _e, H, x, y) => strike(w, w.nearestEnemies(x, y, 60, 1, []), x, y, 0.8 * H, 30) },
  { id: 'receipt', name: '回执', a: 'boomerang', b: 'execute', on: 'returnHit', cd: 3, toast: '投递成功。',
    // v1.8.0：事件下一步才处理，回程已击杀目标时仍在命中位置留下经验
    run: (w, e, _H, x, y) => { w.dropXp(e?.x ?? x, e?.y ?? y, 2); w.links.witness('receipt', '回程镖碰上处决，额外打出了经验'); return true; } },
  { id: 'stepHere', name: '请踩这里', a: 'zone', b: 'knock', on: 'pushedIntoZone', cd: 3, toast: '退一步，正合适。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 64, H) },
  { id: 'satellite', name: '护星', a: 'orbit', b: 'shield', on: 'shieldAbsorb', cd: 5, toast: '盾外还有一圈天。',
    run: (w) => { const before = w.player.invuln; w.player.invuln = Math.max(before, 0.6); return before < 0.6; } },
  { id: 'neon', name: '旧城霓虹', a: 'beam', b: 'pierce', on: 'beamFocus', cd: 3, toast: '光拐进了小巷。',
    run: (w, _e, H, x, y) => { const t = w.nearestEnemies(x + 50, y, 50, 1, [])[0]; return t ? damageEnemy(w, t, H, 1, 0, 40) > 0 : null; } },
  // v1.8.0：随队机修和以毒换药也遵守单挑契禁疗
  { id: 'mech', name: '随队机修', a: 'summon', b: 'lifesteal', on: 'summonFifth', cd: 8, toast: '零件趁热用。',
    run: (w) => w.player.heal(3, true) > 0 },
  { id: 'frostSign', direct: true, name: '冰上签名', a: 'boomerang', b: 'chill', on: 'bladeChill', cd: 3, toast: '别擦我的刀痕。',
    run: (_w, e) => chill(e, 0.7) },
  { id: 'badNews', name: '坏消息', a: 'burn', b: 'zone', on: 'killWhileChilled', cd: 4, toast: '一份变三份。',
    // v1.8.0：击杀冰缓者时原目标已经倒下，以死亡坐标向最近两只活虫传火。
    run: (w, _e, H, x, y) => {
      const targets = w.nearestEnemies(x, y, 120, 2, []);
      if (!targets.length) return null;
      let changed = false;
      for (const t of targets) {
        const { burnDps, burnTime } = t;
        applyBurn(t, 0.5 * H, w);
        if (t.burnDps !== burnDps || t.burnTime !== burnTime) changed = true;
      }
      return changed;
    } },
  { id: 'echo', name: '双心跳', a: 'nova', b: 'burst', on: 'hitStatus', cd: 5, toast: '还有一下。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 50, 0.8 * H) },
  { id: 'liveWire', name: '临时通电', a: 'chain', b: 'zone', on: 'lastHit', cd: 4, toast: '两端勿碰。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 70, 0.8 * H) },
  { id: 'bullseye', direct: true, name: '红心验章', a: 'burst', b: 'execute', on: 'returnHit', cd: 3, toast: '三孔算一个章。',
    run: (w, e, H) => !!e && damageEnemy(w, e, 0.4 * H, 0, 0, 0) > 0 },
  { id: 'sweeper', name: '扫街卫星', a: 'orbit', b: 'pickup', on: 'pickupNearStatus', cd: 2, toast: '一粒也不浪费。',
    run: (w, _e, _H, x, y) => {
      let moved = false;
      for (const g of w.gems) {
        if (Math.hypot(g.x - x, g.y - y) < 32) {
          if (!g.dead && (g.x !== x || g.y !== y)) moved = true;
          g.x = x; g.y = y;
        }
      }
      return moved;
    } },
  { id: 'lastStop', direct: true, name: '末站检票', a: 'beam', b: 'pierce', on: 'beamFocus', cd: 4, toast: '请在黄线后停留。',
    run: (_w, e) => chill(e, 0.55) },
  { id: 'shieldGift', name: '碎盾礼', a: 'boomerang', b: 'shield', on: 'shieldBreak', cd: 8, toast: '退场也有礼数。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 80, 1.5 * H) },
  { id: 'poisonMed', name: '以毒换药', a: 'burn', b: 'pickup', on: 'pickupNearStatus', cd: 6, toast: '这滴归避难所。',
    run: (w) => w.player.heal(2, true) > 0 },
  { id: 'frostTrail', direct: true, name: '霜路留痕', a: 'chill', b: 'zone', on: 'bladeChill', cd: 3, toast: '脚下结霜，别踩线。',
    run: (_w, e) => {
      if (!e) return false;
      const changed = e.snareTime < 2 || e.snareMul > 0.7;
      e.snareTime = Math.max(e.snareTime, 2);
      e.snareMul = Math.min(e.snareMul, 0.7);
      return changed;
    } },
  { id: 'staticApron', name: '静电围裙', a: 'chain', b: 'pickup', on: 'pickupNearStatus', cd: 6, toast: '围裙上有电。',
    run: (w, _e, H, x, y) => strike(w, w.nearestEnemies(x, y, 90, 3, []), x, y, 0.5 * H, 20) },
  { id: 'screwLoose', name: '拆线', a: 'pierce', b: 'boomerang', on: 'returnHit', cd: 3, toast: '一拉就开。',
    run: (w, _e, H, x, y) => strike(w, w.nearestEnemies(x, y, 60, 2, []), x, y, 0.45 * H, 30) },
  { id: 'grounded', name: '糖壳焦了', a: 'burn', b: 'slowzone', on: 'pushedIntoZone', cd: 4, toast: '别闻，快走。',
    run: (w, _e, H, x, y) => aoe(w, x, y, 60, 0.5 * H, true) },
];

export interface ActiveLink {
  readonly def: LinkDef;
  readonly weapons: readonly [WeaponId, WeaponId];
  readonly H: number;
  cdLeft: number;
}

/** 每局最多激活的联动数 */
export const MAX_LINKS = 3;

/** 从当前武器栏计算激活的联动（保持发现顺序与冷却；武器原位进化不重置冷却；超出上限的忽略） */
export function computeLinks(weaponIds: readonly WeaponId[], prev: readonly ActiveLink[] = []): ActiveLink[] {
  const out: ActiveLink[] = [];
  const seen = new Set<string>();
  const baseSet = new Set(weaponIds.map((id) => baseWeaponOf(id)));
  // 先保留之前已激活的（按基础武器谱系匹配，进化形态保留已有冷却）
  for (const p of prev) {
    if (seen.has(p.def.id)) continue;
    const b0 = baseWeaponOf(p.weapons[0]);
    const b1 = baseWeaponOf(p.weapons[1]);
    if (!baseSet.has(b0) || !baseSet.has(b1)) continue;
    // 精确匹配或同谱系进化替换：保留原冷却，同步最新武器与倍率
    const w0 = weaponIds.includes(p.weapons[0]) ? p.weapons[0] : weaponIds.find((id) => baseWeaponOf(id) === b0)!;
    const w1 = weaponIds.includes(p.weapons[1]) ? p.weapons[1] : weaponIds.find((id) => baseWeaponOf(id) === b1)!;
    if (w0 !== w1) {
      out.push({ def: p.def, weapons: [w0, w1], H: (hitBudget(w0) + hitBudget(w1)) / 2, cdLeft: p.cdLeft });
      seen.add(p.def.id);
    }
  }
  if (out.length >= MAX_LINKS) return out.slice(0, MAX_LINKS);
  for (const def of LINKS) {
    if (seen.has(def.id)) continue;
    let wa: WeaponId | null = null;
    let wb: WeaponId | null = null;
    for (const id of weaponIds) {
      const t = tagsOf(id);
      if (!wa && t.includes(def.a)) wa = id;
      if (!wb && t.includes(def.b) && (wa === null || baseWeaponOf(id) !== baseWeaponOf(wa))) wb = id;
    }
    if (wa && wb) {
      out.push({ def, weapons: [wa, wb], H: (hitBudget(wa) + hitBudget(wb)) / 2, cdLeft: 0 });
      seen.add(def.id);
      if (out.length >= MAX_LINKS) break;
    }
  }
  return out;
}

/** 联动系统：持有激活列表，按事件分发 */
export class LinkSystem {
  private witnessed = new Set<string>();
  private notices: string[] = [];
  private noticeLeft = 2.4;

  /** 真正落地的效果才入队。两件武器的组合与追踪仪各记一次。 */
  witness(id: string, message: string): void {
    if (this.witnessed.has(id)) return;
    this.witnessed.add(id);
    this.notices.push(message);
  }

  homingTurn(id: WeaponId | undefined): void {
    if (!id || this.witnessed.has('homing')) return;
    if (id === 'missile' || id === 'missile_prime' || CATALOG_MAP.get(id)?.archetype === 'missile') this.witness('homing', `追踪仪让${weaponDefOf(id).name}拐弯了`);
  }

  /** 被警报或菜单挡住时连计时也暂停，等空下来再读完。 */
  notice(dt: number, blocked: boolean): string | undefined {
    if (blocked || !this.notices.length) return undefined;
    const line = this.notices[0];
    this.noticeLeft -= dt;
    if (this.noticeLeft <= 0) { this.notices.shift(); this.noticeLeft = 2.4; }
    return line;
  }

  // v1.8.0：按本局联动编号累计，换装和进化重建激活列表也不会清零。
  private readonly counts = new Map<string, number>();
  get hasEffect(): boolean { return this.counts.size > 0; }
  effectCount(id: string): number { return this.counts.get(id) ?? 0; }

  active: ActiveLink[] = [];
  private queue: { on: LinkDef['on']; e: Enemy | null; x: number; y: number }[] = [];

  refresh(weaponIds: readonly WeaponId[]): ActiveLink[] {
    const before = new Set(this.active.map((l) => l.def.id));
    this.active = computeLinks(weaponIds, this.active);
    return this.active.filter((l) => !before.has(l.def.id));
  }

  /** 武器/战斗代码在关键时刻调用；实际执行延后到 update（避免在遍历中改状态） */
  fire(on: LinkDef['on'], e: Enemy | null, x: number, y: number): void {
    if (this.active.length === 0) return;
    this.queue.push({ on, e, x, y });
  }

  update(dt: number, world: World): { def: LinkDef } | null {
    for (const l of this.active) l.cdLeft = Math.max(0, l.cdLeft - dt);
    let fired: { def: LinkDef } | null = null;
    for (const q of this.queue) {
      for (const l of this.active) {
        if (l.def.on !== q.on || l.cdLeft > 0) continue;
        try {
          // v1.8.0：活目标沿用当前位置。丢失目标后范围效果仍从命中点找敌，
          // 单体效果只接给与原命中范围相交的邻敌。空发不占冷却、飘字和同事件的下一条。
          let target = q.e && canHitEnemy(q.e) ? q.e : null;
          if (!target && l.def.direct) {
            target = world.nearestEnemies(q.x, q.y, q.e?.radius ?? 0, 1, [])[0] ?? null;
            if (!target) continue;
          }
          const changed = l.def.run(world, target, l.H, target?.x ?? q.x, target?.y ?? q.y);
          if (changed === null) continue;
          l.cdLeft = l.def.cd * pactLinkCdMul(world);
          if (changed) {
            this.counts.set(l.def.id, this.effectCount(l.def.id) + 1);
          }
          fired = { def: l.def };
        } catch {
          // 联动特效不得影响主流程
        }
        break;
      }
    }
    this.queue.length = 0;
    return fired;
  }
}

/** 升级卡提示：拿到这把武器可拼出哪些联动（已持有一半的） */
export function linkHintFor(id: WeaponId, owned: readonly WeaponId[]): string[] {
  const t = tagsOf(id);
  const hints: string[] = [];
  for (const def of LINKS) {
    const hasA = owned.some((o) => o !== id && tagsOf(o).includes(def.a));
    const hasB = owned.some((o) => o !== id && tagsOf(o).includes(def.b));
    const meA = t.includes(def.a);
    const meB = t.includes(def.b);
    if ((meA && hasB) || (meB && hasA)) hints.push(`联动 → ${def.name}`);
  }
  return hints;
}

void WEAPON_DEFS;
void weaponDefOf;
