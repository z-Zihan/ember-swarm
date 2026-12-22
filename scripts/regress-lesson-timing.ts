// v1.8.0：同一画面可能推进多个子步。只在整帧结束检查提示，不能把中间的横幅当成已经读到
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { combat, dt, fresh, kill, spawn, still } from './lib/combat-fixture';

// v1.8.0：首招与击破的另一入口是战斗子步里的灼烧，检验当步、接近教学结束及最终撤离
for (const stage of [10, 25]) for (const delay of [0, 190]) {
  const w = fresh(stage);
  w.time = w.level.bossTimes[1]! - dt / 2;
  w.spawner['bossIndex'] = 1;
  w.weapons.length = 0;
  w.player.invuln = 20;
  const old = spawn(w, stage === 10 ? 'bonefort' : 'scalearbiter', 300);
  for (let i = 0; i < delay; i++) w.update(dt, still);
  const age = w.banner?.time ?? 0;
  old.hp = 1;
  combat.applyBurn(old, 1e4, w);
  old.burnTick = dt;
  w.update(dt, still);
  assert.ok(old.dead && !w.evacuated);
  const lesson = w.banner!;
  assert.ok(lesson.warn?.includes(stage === 10 ? '板影' : '轴心'));
  assert.ok(lesson.time >= age, '击破不可重置正在展示的大字');
  assert.ok(lesson.line.includes(old.def.name + '已击破') && lesson.line.includes(w.level.story.bossLine.split('，')[1]!));
  w.announce('章节', '插播', '#fff', 2);
  for (let i = 0; i < 72; i++) w.update(dt, still);
  assert.equal(w.banner, lesson, '接近教学结束时也给击破结果留足时间');
  kill(w, w.boss!);
  assert.equal(w.banner?.stage, 'cleared');
  for (let i = 0; i < 130; i++) w.update(dt, still);
  assert.equal(w.banner?.stage, 'evac');
}

// v1.8.0：每帧最多三个子步。穿过线头、断线和超时若发生在首帧内部，下一次仍须教学
for (const span of [3 * dt, CONFIG.maxFrameTime]) for (const end of ['走动', '断线', '超时', '前帧透明']) {
  const w = fresh(12);
  w.weapons.length = 0;
  w.player.invuln = 20;
  w.lowPower = true;
  const owner = spawn(w, 'weaverwidow', 300);
  owner.stun = 5;
  const step = span / CONFIG.maxSubsteps;
  const add = (left: number) => {
    const line = { owner, x1: left, y1: 0, x2: 90, y2: 0, life: 3, window: 2.2, hooked: false, freeEnd: 0 as const };
    w.weftLines.push(line);
    return line;
  };
  const short = add(-15);
  const move = { x: -1, y: 0 };
  if (end === '前帧透明') {
    // 前一画面刚挂上，下一帧三个子步跑满时长也不能把解扣前的中间态算作可见
    w.update(dt, still);
    assert.ok(w.banner?.warn?.includes('白线头') && w.banner.time === 0);
  }
  w.update(step, still);
  w.update(step, still);
  assert.ok(w.banner?.warn?.includes('白线头') && w.banner.time > 0, '两子步之间尚未绘制');
  if (end === '断线') short.life = step;
  if (end === '超时') w.weftHook.left = step;
  w.update(step, end === '走动' || end === '前帧透明' ? move : still);
  assert.ok(!w.weftHook.line && !w.banner?.warn?.includes('白线头'));
  const long = add(-80);
  for (let f = 0; f < Math.ceil(0.7 / span); f++) {
    for (let s = 0; s < CONFIG.maxSubsteps; s++) w.update(step, still);
    assert.equal(w.weftHook.line, long);
    assert.match(w.banner?.warn ?? '', /白线头/, end);
  }
  assert.ok(w.banner!.time >= 0.5);
  long.life = step;
  w.update(step, still);
  const third = add(-80);
  for (let s = 0; s < CONFIG.maxSubsteps; s++) w.update(step, still);
  assert.equal(w.weftHook.line, third);
  assert.ok(!w.banner?.warn?.includes('白线头'), '上一次已跨帧展示，不应重复');
}
process.stdout.write('首招与击破同屏、跨子步线扣教学通过\n');
