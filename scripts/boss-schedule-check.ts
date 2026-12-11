/**
 * v1.7.8：npx tsx scripts/boss-schedule-check.ts
 * 无画布验证 25 关的预告、实际出生和信标坚守计时。Levels.ts 约定每关 3 分钟，没有逐关 duration 字段。
 * 未覆盖：最后一只关主死亡 → 创建 world.evac 的实际时刻（包括是否同一子步部署、是否误在副将死亡时部署）。
 * 所给 Spawner 只负责出生，EvacBeacon 从部署后才开始计时；缺少 World 的死亡处理，不能把坚守时长当成部署延迟。
 * 全局表禁读检查只针对模块加载和关卡模式，不针对明确使用旧表的无关卡模式。
 * v1.7.8：强制满员只屏蔽常规出生，不屏蔽密度计算对 enemies.length 的读取。
 * 出生种类与 Spawner.update 一样取 spec.def.kind；离圈暂停比较离圈前后的进度，不假定进度以秒表示。
 */
import assert from 'node:assert/strict';
import type { EnemyDef } from '../src/entities/Enemy';
import { CONFIG } from '../src/game/config';
import type { World } from '../src/game/World';

const LEVEL_SECONDS = 3 * 60;

async function check(): Promise<void> {
  // 先设陷阱再加载调度器；只在 new Spawner() 之后设陷阱会漏掉模块顶层的读取。
  const waves = CONFIG.waves;
  const old = Object.getOwnPropertyDescriptor(waves, 'bossTimes');
  Object.defineProperty(waves, 'bossTimes', {
    configurable: true,
    get() { return assert.fail('关卡模式不应读取全局 waves.bossTimes'); },
  });
  try {
    const { Spawner } = await import('../src/systems/Spawner');
    const { BOSSES } = await import('../src/systems/Bosses');
    const { LEVELS, LEVEL_EVAC_HOLD } = await import('../src/systems/Levels');
    const { EvacBeacon } = await import('../src/systems/Evac');

    assert.equal(LEVELS.length, 25, '关卡数');
    assert.equal(new Set(LEVELS.map(l => l.id)).size, 25, '关卡 id 不应重复');
    for (const level of LEVELS) {
      const { id, bosses, bossTimes } = level;
      assert.ok(bosses.length > 0, `${id} 没有关主`);
      assert.equal(bossTimes.length, bosses.length, `${id} 的时间与关主未一一对应`);
      const expected = bosses.map((index, i) => {
        const spec = BOSSES[index];
        assert.ok(spec, `${id} 第 ${i + 1} 个关主下标无效：${index}`);
        const time = bossTimes[i]!;
        assert.ok(Number.isFinite(time) && time >= 0 && time < LEVEL_SECONDS, `${id} 到场时间越界：${time}`);
        if (i > 0) assert.ok(time > bossTimes[i - 1]!, `${id} 到场时间未严格递增`);
        return { time, kind: spec.def.kind };
      });

      const s = new Spawner();
      s.level = level;
      const actual: { time: number; kind: string }[] = [];
      const world = {
        time: 0, level, difficulty: {}, viewW: 390, viewH: 844,
        player: { x: 0, y: 0, moving: false, facing: { x: 1, y: 0 } },
        events: { spawnRateMul: 0 }, evacSpawnMul: 1, enemies: [], enemiesFull: true, rewards: {},
        storm: { clampInside: (p: unknown) => p }, camera: { shake() {} },
        audio: { play() {} }, bosses: { register() {} }, announce() {},
        // 满员屏蔽零散怪、冲锋与精英，但不能吞掉关主；这里记录的是实际出生调用。
        spawnEnemy(def: EnemyDef) { actual.push({ time: world.time, kind: def.kind }); return { def }; },
      };
      function tick(time: number): void {
        const dt = time - world.time;
        world.time = time;
        s.update(dt, world as unknown as World);
      }
      function advance(to: number): void {
        while (world.time + 1 / 60 < to) tick(world.time + 1 / 60);
        tick(to);
      }
      for (const [i, boss] of expected.entries()) {
        assert.deepEqual(s.nextBoss, { time: boss.time, name: BOSSES[bosses[i]!]!.def.name }, `${id} 预告错误`);
        if (boss.time > world.time) advance(Math.max(world.time, boss.time - 1 / 1024));
        assert.equal(actual.length, i, `${id} 第 ${i + 1} 个关主提前到场`);
        tick(boss.time);
        assert.equal(actual.length, i + 1, `${id} 第 ${i + 1} 个关主没有准时单独到场`);
      }
      advance(LEVEL_SECONDS);
      assert.deepEqual(actual, expected, `${id} 实际到场时间、种类或数量不符`);
      assert.equal(s.nextBoss, null, `${id} 表尾仍有关主预告`);
    }
    console.log('关主：25 关的预告、到场时刻、种类和数量均与各自关卡表一致。');

    assert.equal(LEVEL_EVAC_HOLD, 10, '关卡模式坚守秒数');
    for (const beacon of [new EvacBeacon(0, 0), new EvacBeacon(0, 0, LEVEL_EVAC_HOLD)]) {
      const player = { x: 0, y: 0, dead: false };
      const world = { player } as World;
      const hold = beacon.holdTime;
      const step = 1 / 64;
      assert.equal(beacon.progress, 0, '刚部署不应自带坚守进度');
      beacon.update(hold - step, world);
      assert.equal(beacon.complete, false, '不能提前撤离');
      const beforeExit = beacon.progress;
      assert.ok(beforeExit > 0, '离圈前应已有坚守进度');
      player.x = beacon.radius + 1;
      beacon.update(2, world);
      assert.equal(beacon.progress, beforeExit, '离圈暂停，不累计也不清零');
      player.x = 0;
      beacon.update(step, world);
      assert.equal(beacon.complete, true, '满坚守时长应立即完成');
    }
    assert.equal(new EvacBeacon(0, 0).holdTime, CONFIG.evac.holdTime, '默认坚守时长');
    console.log('撤离：默认及关卡信标的坚守边界吻合；未覆盖死亡到部署的调用链。');
  } finally {
    if (old) Object.defineProperty(waves, 'bossTimes', old);
    else Reflect.deleteProperty(waves, 'bossTimes');
  }
}

check().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
