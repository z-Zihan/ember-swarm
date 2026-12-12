import { createServer } from 'vite';

// 用项目自身的模块加载器解析界面资源路径，不启动网页服务（与 check-card.ts 相同的做法）。
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { Projectile } = await loader.ssrLoadModule('/src/entities/Projectile.ts').finally(() => loader.close());
const World = (await (async () => { const l = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } }); return l.ssrLoadModule('/src/game/World.ts').finally(() => l.close()); })()) as { World: typeof import('../src/game/World').World };
const worldProto = World.World.prototype as unknown as { updateProjectiles: (dt: number, apply: unknown) => void };

// v1.7.13：串灯（pierceSecond）只在子弹打到第二个不同的敌人时触发；临时通电（lastHit）保持原样，由不穿透的子弹触发。
function events(pierce: number, hits: number): { pierceSecond: number; lastHit: number; targets: number[] } {
  const fired = { pierceSecond: 0, lastHit: 0, targets: [] as number[] };
  const p = new Projectile({
    x: 0, y: 0, angle: 0, speed: 100, damage: 100, radius: 4, life: 1,
    pierce, pierceFalloff: true, turnRate: 0, color: '#fff', knockback: 0, target: null,
  });
  const enemies = Array.from({ length: hits }, (_, i) => ({ x: 0, y: 0, i }));
  const world = {
    projectiles: [p], eggs: [], enemiesNear: () => enemies,
    links: { fire: (on: string, e: { i: number } | null) => { if (on in fired) fired[on as keyof typeof fired]++; if (on === 'pierceSecond' && e) fired.targets.push(e.i); } }, particles: { burst: () => {} },
  } as unknown as import('../src/game/World').World;
  worldProto.updateProjectiles.call(world, 0, (_w, _e, damage: number) => damage);
  return fired;
}
const three = events(3, 5);
// 穿透 3 = 一共打 3 只：第 2 只触发串灯；lastHit 只属于不穿透的子弹，这里不触发。
if (three.pierceSecond !== 1 || three.lastHit !== 0) throw new Error(`穿透 3：pierceSecond ${three.pierceSecond} 次、lastHit ${three.lastHit} 次（应为 1 次和 0 次）`);
const one = events(0, 5);
if (one.pierceSecond !== 0 || one.lastHit !== 1) throw new Error(`不穿透：pierceSecond ${one.pierceSecond} 次、lastHit ${one.lastHit} 次（应为 0 次和 1 次）`);
// 恰好打到两只：必须触发一次，而且触发时传的就是第二只（下标 1），不能是第一只或第三只。
const two = events(3, 2);
if (two.pierceSecond !== 1 || two.targets.join() !== '1') throw new Error(`恰好打到两只：pierceSecond ${two.pierceSecond} 次，触发时的目标是第 ${two.targets.join()} 只（应为 1 次、第 1 只）`);
const lone = events(3, 1);
if (lone.pierceSecond !== 0 || lone.lastHit !== 0) throw new Error(`穿透 3 但只打到 1 只：不应触发任何联动`);
console.log('通过');
