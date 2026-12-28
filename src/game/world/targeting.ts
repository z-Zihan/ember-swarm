import type { Enemy } from '../../entities/Enemy';
import type { World } from '../World';
import { distSq } from '../math';
import { canHitEnemy } from '../../systems/Combat';
import {
  BOSS_FOCUS_HZ,
  BOSS_FOCUS_RANGE,
  BOSS_SELF_DEFEND_RANGE,
  FOCUS_PENALTY,
  LINEAR_QUERY_RADIUS,
  TOP_K_MAX,
} from './types';

export function inReach(e: Enemy, x: number, y: number, r: number): boolean {
  if (!canHitEnemy(e)) return false;
  const rr = r + e.radius;
  return distSq(x, y, e.x, e.y) <= rr * rr;
}

export function enemiesNear(world: World, x: number, y: number, r: number, out: Enemy[]): Enemy[] {
  if (r > LINEAR_QUERY_RADIUS) {
    out.length = 0;
    for (const e of world.enemyGrid.all) if (inReach(e, x, y, r)) out.push(e);
    return out;
  }
  world.enemyGrid.query(x, y, r, out);
  let w = 0;
  for (let i = 0; i < out.length; i++) {
    const e = out[i] as Enemy;
    if (inReach(e, x, y, r)) out[w++] = e;
  }
  out.length = w;
  return out;
}

export function nearestUnclaimed(world: World, x: number, y: number, range: number): Enemy | null {
  let best: Enemy | null = null;
  let bestD = Infinity;
  const rr = range * range;
  for (const e of world.enemies) {
    if (!inReach(e, x, y, range) || e.focus > 0) continue;
    const d = distSq(x, y, e.x, e.y);
    if (d < bestD && d <= rr) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function claimFocus(world: World, owner: object, e: Enemy): boolean {
  let m = world.focusOwners.get(e);
  if (!m) {
    m = new Set();
    world.focusOwners.set(e, m);
  }
  if (m.has(owner)) return false;
  m.add(owner);
  e.focus = m.size;
  return true;
}

export function releaseFocus(world: World, owner: object, e: Enemy): void {
  const m = world.focusOwners.get(e);
  if (!m || !m.delete(owner)) return;
  if (m.size === 0) world.focusOwners.delete(e);
  e.focus = m.size;
}

export function pruneFocusOwners(world: World): void {
  if (world.focusOwners.size === 0) return;
  for (const e of world.focusOwners.keys()) {
    if (e.dead) world.focusOwners.delete(e);
  }
}

export function bossFocus(world: World, x: number, y: number, range: number, exclude: ReadonlySet<Enemy> | undefined): Enemy | null {
  const b = world.boss;
  if (!b || b.dead || b.phased || exclude?.has(b)) return null;
  if (distSq(b.x, b.y, world.player.x, world.player.y) > BOSS_FOCUS_RANGE * BOSS_FOCUS_RANGE) return null;
  if (!inReach(b, x, y, range)) return null;
  const threat = enemiesNear(world, world.player.x, world.player.y, BOSS_SELF_DEFEND_RANGE, world.focusScratch);
  for (const e of threat) if (e !== b && !e.dead && !e.phased) return null;
  return Math.floor(world.time * BOSS_FOCUS_HZ) % 2 === 0 ? b : null;
}

export function nearestIn(
  world: World,
  cand: readonly Enemy[],
  x: number,
  y: number,
  range: number,
  exclude: ReadonlySet<Enemy> | undefined,
  checkReach: boolean,
  ignore?: Enemy,
): Enemy | null {
  if (!checkReach) {
    const b = bossFocus(world, x, y, range, exclude);
    if (b) return b;
  }
  let best: Enemy | null = null;
  let bestD = Infinity;
  for (const e of cand) {
    if (checkReach && !inReach(e, x, y, range)) continue;
    if (e === ignore || exclude?.has(e)) continue;
    const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function nearestEnemies(world: World, x: number, y: number, range: number, count: number, out: Enemy[]): Enemy[] {
  const cand = enemiesNear(world, x, y, range, world.nearScratch);
  out.length = 0;
  if (count <= 0) return out;
  const dist = world.nearDist;
  if (count > TOP_K_MAX) {
    for (const e of cand) out.push(e);
    out.sort((a, b) => distSq(x, y, a.x, a.y) + a.focus * FOCUS_PENALTY - (distSq(x, y, b.x, b.y) + b.focus * FOCUS_PENALTY));
    if (out.length > count) out.length = count;
    return out;
  }
  if (cand.length > 0) {
    const b = bossFocus(world, x, y, range, undefined);
    if (b) {
      out[0] = b;
      const limit = count - 1;
      let n = 0;
      if (limit > 0) {
        for (const e of cand) {
          if (e === b) continue;
          const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
          if (n === limit && d >= (dist[n - 1] as number)) continue;
          let i = n < limit ? n++ : n - 1;
          while (i > 0 && (dist[i - 1] as number) > d) {
            dist[i] = dist[i - 1] as number;
            out[i + 1] = out[i] as Enemy;
            i--;
          }
          dist[i] = d;
          out[i + 1] = e;
        }
      }
      out.length = 1 + n;
      return out;
    }
  }
  let n = 0;
  for (const e of cand) {
    const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
    if (n === count && d >= (dist[n - 1] as number)) continue;
    let i = n < count ? n++ : n - 1;
    while (i > 0 && (dist[i - 1] as number) > d) {
      dist[i] = dist[i - 1] as number;
      out[i] = out[i - 1] as Enemy;
      i--;
    }
    dist[i] = d;
    out[i] = e;
  }
  out.length = n;
  return out;
}

export function retargetPool(world: World): readonly Enemy[] {
  if (world.retargetStep !== world.stepIndex) {
    world.retargetStep = world.stepIndex;
    const pool = world.retargetCache;
    pool.length = 0;
    for (const e of world.enemyGrid.all) if (!e.dead && !e.phased) pool.push(e);
  }
  return world.retargetCache;
}
