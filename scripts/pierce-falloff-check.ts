import { createServer } from 'vite';

// 用项目自身的模块加载器解析界面资源路径，不启动网页服务（与 check-card.ts 相同的做法）。
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { Projectile } = await loader.ssrLoadModule('/src/entities/Projectile.ts').finally(() => loader.close());
const World = (await (async () => { const l = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } }); return l.ssrLoadModule('/src/game/World.ts').finally(() => l.close()); })()) as { World: typeof import('../src/game/World').World };
const worldProto = World.World.prototype as unknown as { updateProjectiles: (dt: number, apply: unknown) => void };

// v1.7.11：走实际命中循环，只替换伤害结算，分别检查结算入参和 onHit 的基础伤害。
function check(pierce: number, expected: number[], falloff = true): void {
  const applied: number[] = [], bases: number[] = [];
  const p = new Projectile({
    x: 0, y: 0, angle: 0, speed: 100, damage: 100, radius: 4, life: 1,
    pierce, pierceFalloff: falloff, turnRate: 0, color: '#fff', knockback: 0, target: null,
    onHit: (_world, _enemy, base, dealt) => {
      if (dealt !== applied[bases.length]) throw new Error(`pierce=${pierce}：回传实伤不符`);
      bases.push(base);
    },
  });
  p.dmgMul = 2;

  // 比预期多放一只，确保检查也能发现穿透只数被意外增加。
  const enemies = Array.from({ length: expected.length + 1 }, () => ({ x: 0, y: 0 }));
  const world = {
    projectiles: [p], eggs: [], enemiesNear: () => enemies,
    links: { fire: () => {} }, particles: { burst: () => {} },
  } as unknown as import('../src/game/World').World;
  worldProto.updateProjectiles.call(world, 0, (_world, _enemy, damage) => {
    applied.push(damage);
    return damage;
  });

  if (!p.dead || applied.length !== expected.length || bases.length !== expected.length) {
    throw new Error(`pierce=${pierce}：预期命中 ${expected.length} 只，实际结算 ${applied.length} 次，回调 ${bases.length} 次`);
  }
  expected.forEach((ratio, i) => {
    const base = 100 * ratio;
    if (!(Math.abs(bases[i] - base) < 1e-9 && Math.abs(applied[i] - base * 2) < 1e-9)) {
      throw new Error(`pierce=${pierce} 第 ${i + 1} 只：基础伤害 ${bases[i]}，结算入参 ${applied[i]}`);
    }
  });
}

// 现有 pierce 是剩余可命中数，不是首只之外的额外穿透数。
const four = [1, 0.85, 0.85 ** 2, 0.85 ** 3];
check(3, four.slice(0, 3));
check(4, four);
check(0, [1]);
check(9, [...four, 0.85 ** 4, 0.85 ** 5, 0.85 ** 6, 0.35, 0.35]);
// 回旋镖这类自带的穿透没有 pierceFalloff：打满一排也不递减。
check(6, [1, 1, 1, 1, 1, 1], false);
console.log('通过');
