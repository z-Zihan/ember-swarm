// v1.8.0：回归检查共用真实战斗模块，屏蔽音效，固定出身礼物、走位和敌人初始方向
import { createServer } from 'vite';
import { SoundFx } from '../../src/systems/Audio';
import type { World } from '../../src/game/World';
import type { Enemy, EnemyKind } from '../../src/entities/Enemy';
import type { BaseLevels } from '../../src/systems/BaseTree';

const loader = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const modules = await Promise.all([
  '/src/game/World.ts', '/src/systems/Combat.ts', '/src/systems/BossProps.ts',
  '/src/entities/EnemyBullet.ts', '/src/weapons/registry.ts', '/src/systems/BaseTree.ts', '/src/systems/Rewards.ts',
].map(path => loader.ssrLoadModule(path))).finally(() => loader.close());
const game = modules[0] as typeof import('../../src/game/World');
export const combat = modules[1] as typeof import('../../src/systems/Combat');
export const props = modules[2] as typeof import('../../src/systems/BossProps');
export const { EnemyBullet } = modules[3] as typeof import('../../src/entities/EnemyBullet');
export const { EVOLUTIONS, CATALOG_MAP } = modules[4] as typeof import('../../src/weapons/registry');
const { emptyBaseLevels } = modules[5] as typeof import('../../src/systems/BaseTree');
export const { applyReward, REWARD_BY_ID } = modules[6] as typeof import('../../src/systems/Rewards');
const audio = new SoundFx();
export const dt = 1 / 60;
export const still = { x: 0, y: 0 };

export function fresh(stage = 1, character = 'survivor', base: Partial<BaseLevels> = {}, contract: 'eliteHunter' | 'ringKeeper' = 'eliteHunter'): World {
  let seed = 1;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return new game.World(audio, [], { ...emptyBaseLevels(), ...base }, contract, character, { levelIndex: stage - 1 });
}

export function spawn(w: World, kind: EnemyKind, x = 0, y = 0): Enemy {
  const e = w.spawnEnemy(w.enemyDefOf(kind), x, y, 1, 1);
  if (e.isBoss) w.bosses.register(e, w);
  return e;
}

export function kill(w: World, e: Enemy): void {
  combat.damageEnemy(w, e, 1e6, 0, 0, 0);
}
