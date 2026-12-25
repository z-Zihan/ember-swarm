/** 在无画布环境下核对选角、出怪、破卵、登场词和交班路线。 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CINDER_SHELL_KINDS, type EnemyDef } from '../src/entities/Enemy';
import { GAME_TRANSITIONS, resultExit } from '../src/game/StateMachine';
import type { World } from '../src/game/World';
import { bossStoryLine, bossSummonKinds } from '../src/systems/BossSystem';
import { BOSSES } from '../src/systems/Bosses';
import { CHARACTERS, shiftRoute, shiftAdvice } from '../src/systems/Characters';
import { DIFFICULTIES, hitsSlopeEgg, LEVELS, type LevelDef } from '../src/systems/Levels';
import { Spawner } from '../src/systems/Spawner';

const slope = LEVELS.find(l => l.id === 'l03')!;
const outer = LEVELS.find(l => l.id === 'l23')!;
for (const l of LEVELS) {
  const boss = BOSSES[l.bosses.at(-1)!]!;
  for (const c of CHARACTERS) {
    const route = shiftRoute(c, l);
    const advice = shiftAdvice(c, l, boss.name);
    assert.ok(route.includes(l.name));
    assert.equal(route.includes('回老家'), c.homeAct === l.act);
    assert.ok(advice.trim() && !/undefined|null|本轮|评审/.test(advice));
    assert.ok(advice.includes(l === slope ? '卵' : boss.name));
  }
}
assert.equal(new Set(CHARACTERS.map(c => shiftAdvice(c, slope, '烬之母'))).size, 3);
process.stdout.write(`选角：${LEVELS.length} 关 × ${CHARACTERS.length} 人，裂角坡有 2 条专句。\n`);

// 关掉随机零散怪，仅记录真实调度器送到出生点的怪物种类和帧号。
function waves(level: LevelDef, tier: number, pace: number, full = false) {
  const s = new Spawner();
  s.level = level;
  const log: { frame: number; kind: string }[] = [];
  let frame = 0;
  const world = {
    time: 0, difficulty: { ...DIFFICULTIES[tier]!.mods, hordeIntervalMul: pace },
    player: { x: 0, y: 0 }, viewW: 390, viewH: 844, events: { spawnRateMul: 0 },
    evacSpawnMul: 1, enemiesFull: full, rewards: {}, storm: { clampInside: (p: unknown) => p },
    camera: { shake() {} }, audio: { play() {} }, bosses: { register() {} }, announce() {},
    spawnEnemy(def: EnemyDef) { log.push({ frame, kind: def.kind }); return { def }; },
  };
  for (frame = 0; frame <= 120 * 60; frame++) {
    world.time = frame / 60;
    s.update(1 / 60, world as unknown as World);
  }
  return log;
}
for (const d of DIFFICULTIES) for (const pace of [1, 0.7]) {
  const before = waves({ ...slope, id: '对照坡' }, d.tier, pace);
  const after = waves(slope, d.tier, pace);
  assert.deepEqual(after.map(e => e.frame), before.map(e => e.frame));
  const changed = after.filter((e, i) => before[i]!.kind !== e.kind);
  assert.equal(changed.length, 2);
  const bossFrame = after.find(e => e.kind === 'broodmother')!.frame;
  const lastGroup = before.filter(e => e.kind === 'swarmer' && e.frame < bossFrame).at(-1)!;
  assert.ok(changed.every(e => e.kind === 'charger' && e.frame === lastGroup.frame));
}
assert.equal(waves(slope, 2, 1, true).filter(e => e.kind === 'charger').length, 0);
const egg = { x: 0, y: 0 };
const body = { x: 18, y: 0, radius: 10, dead: false };
assert.ok(hitsSlopeEgg(slope, body, egg));
assert.ok(!hitsSlopeEgg(slope, { ...body, x: 19 }, egg));
assert.ok(!hitsSlopeEgg(slope, { ...body, dead: true }, egg));
assert.ok(!hitsSlopeEgg(outer, body, egg));
process.stdout.write('冲锋：6 组时序逐帧等量，最后一批各换 2 只；满员不补刷。破卵边界：4 项通过。\n');

const mother = BOSSES[slope.bosses[0]!]!;
assert.ok(mother.phases.some(p => p.timeline.some(t => t.move.kind === 'eggs')));
assert.match(bossStoryLine(mother, slope), /冲锋是掩护.*先打卵/);
const king = BOSSES[outer.bosses[0]!]!;
assert.equal(king.kind, 'boss');
assert.match(bossStoryLine(king, outer), /巢穴.*外环.*又见面/);
assert.doesNotMatch(bossStoryLine(king, outer), /熔壳兽/);
// 用外环登场时的实际召唤池核对，而不是只看烬王时间轴里的备用池。
const outerWorld = { level: outer, time: outer.bossTimes[0]! } as World;
for (const phase of king.phases) for (const { move } of phase.timeline) {
  if (move.kind === 'summon') assert.ok(!bossSummonKinds(outerWorld, move.kinds).includes('brute'));
}
assert.notEqual(bossStoryLine(king, outer), bossStoryLine(king, LEVELS[4]!));
assert.ok(GAME_TRANSITIONS.level.includes('character') && GAME_TRANSITIONS.character.includes('mutation'));
assert.ok(GAME_TRANSITIONS.gameover.includes('base') && GAME_TRANSITIONS.base.includes('menu'));
assert.deepEqual(resultExit(true), { label: '回基地交班', action: 'base' });
assert.deepEqual(resultExit(false), { label: '返回标题', action: 'menu' });
assert.deepEqual(resultExit(), resultExit(false));
process.stdout.write('结算：通关、未通关、缺省标记 3 种出口均吻合。\n');
assert.equal(CINDER_SHELL_KINDS.size, 7);
// v1.8.0：内层已检查两处资源目录，每个敌种只需核对一次。
for (const k of CINDER_SHELL_KINDS) {
  // v1.6.3：她要求「不要纯色的代码图形」——7 种甲壳敌种必须都有生成图（sprites）或建模（bosses）
  assert.ok(['sprites', 'bosses'].some((dir) => existsSync(new URL(`../public/${dir}/${k}.webp`, import.meta.url))), `${k} 缺生成图`);
}
process.stdout.write('登场：2 场关主吻合；选角与交班迁移合法；7 种甲壳敌种均有生成图或建模。\n');
