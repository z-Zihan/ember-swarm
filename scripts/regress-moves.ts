// v1.8.0：首次提示跟随关主实体，重复周期不重播教学。实际机关、延时重击与弹幕都要能追到招式
import assert from 'node:assert/strict';
import { applyReward, dt, fresh, kill, props, REWARD_BY_ID, spawn, still } from './lib/combat-fixture';
import type { Enemy, EnemyKind } from '../src/entities/Enemy';
import type { World } from '../src/game/World';

for (const [stage, kind, hint] of [
  [3, 'broodmother', '踩掉脚边的卵'], [10, 'bonefort', '离开重击圈'],
  [10, 'louverbeetle', '站到板影里'], [11, 'keyduchess', '内外圈'],
  [12, 'weaverwidow', '白线头'], [16, 'scalearbiter', '踩税印清零'],
  [25, 'scalearbiter', '踩税印清零'], [25, 'jawemperor', '轴心'],
] as const) {
  const w = fresh(stage);
  let calls = 0;
  const announce = w.announce.bind(w);
  w.announce = (...a) => {
    announce(...a);
    if (w.banner?.warn?.includes(hint)) calls++;
  };
  const b = spawn(w, kind, 300);
  assert.ok(w.level.story.bossLine.includes(w.banner!.line.replace(/。$/, '')));
  assert.equal(calls, stage === 12 ? 0 : 1);
  w.player.invuln = 100;
  for (let i = 0; i < 1800; i++) {
    w['updateBanner'](dt);
    if (i === 800) b.hp *= 0.4;
    w.bosses.update(dt, w);
    if (stage === 12 && w.weftLines.length) {
      const l = w.weftLines[w.weftLines.length - 1]!;
      w.player.x = (l.x1 + l.x2) / 2;
      w.player.y = (l.y1 + l.y2) / 2;
    }
    props.updateBossProps(w, dt);
  }
  assert.equal(calls, 1, kind);
  if (stage === 12) {
    b.hp = 1;
    w.bosses.update(dt, w);
    assert.match(w.banner!.line, /时间更短/);
  }
}
// v1.8.0：后面再遇到寡妇时没有首招教学，仍须保留原有的阶段提醒
{
  const w = fresh(22);
  spawn(w, 'weaverwidow').hp = 1;
  w.bosses.update(dt, w);
  assert.match(w.banner!.line, /白线头/);
}
{
  const w = fresh(15);
  spawn(w, 'sealpriest');
  w.bosses.update(dt, w);
  assert.match(w.banner!.line, /封瓷祭主封宫/);
  assert.match(w.banner!.warn!, /踩印/);
  for (const glyph of w.sealPuzzle!.order) assert.ok(w.banner!.warn!.includes(['点', '杠', '叉'][glyph]!));
  const god = spawn(w, 'embergod');
  god.hp *= 0.5;
  w.bosses.update(dt, w);
  assert.match(w.banner!.line, /拉拽.*躲雨/);
}
for (const [stage, kind, text] of [[6, 'icegiant', /重击圈/], [4, 'bonefort', /援军/], [19, 'bloodlord', /自己回血/]] as const) {
  const w = fresh(stage);
  spawn(w, kind).hp *= 0.5;
  w.bosses.update(dt, w);
  assert.match(w.banner!.line, text);
  assert.doesNotMatch(w.level.story.bossLine, /按脚步/);
}

function fatal(kind: EnemyKind, move: string, apply: (w: World, owner: Enemy) => void): void {
  const w = fresh(25);
  const owner = spawn(w, kind);
  w.boss = spawn(w, 'embergod', 500);
  w.player.hp = 1;
  apply(w, owner);
  assert.ok(w.player.dead, move);
  assert.deepEqual(w.lastHurt, { kind: 'zone', by: owner.def.name + ' · ' + move });
}
fatal('foldbeast', '折墙', (w, owner) => {
  w.foldWalls.push({ owner, x1: -80, y1: 0, x2: 80, y2: 0, thickness: 8, t: 1.1, life: 2, state: 0 });
  props.updateFoldWalls(w, dt);
});
fatal('tracemoth', '烫脚印', (w, owner) => {
  w.tracePrints.push({ owner, x: 0, y: 0, t: 1.2, hot: true, hitCooldown: 0 });
  w.rewards.phaseLeft = 1;
  props.updateTracePrints(w, dt);
  assert.equal(w.lastHurt, null, '保留穿身原有保护');
  w.rewards.phaseLeft = 0;
  props.updateTracePrints(w, dt);
});
fatal('louverbeetle', '曝光', (w, owner) => {
  w.exposure = { owner, angle: 0, t: 1.5, tick: 0.75, left: 1 };
  props.updateExposure(w, dt);
});
fatal('keyduchess', '环门错侧', (w, owner) => {
  w.stormGate = { owner, innerRadius: 125, outerRadius: 250, side: 1, angle: 0, width: 1, t: dt };
  props.updateStormGates(w, dt);
});
fatal('weaverwidow', '线扣', (w, owner) => {
  w.weftLines.push({ owner, x1: -80, y1: 0, x2: 80, y2: 0, window: dt, life: 2, hooked: false, freeEnd: 0 });
  props.updateWeftLines(w, dt);
});
fatal('scalearbiter', '步税', (w, owner) => {
  w.duty = { owner, left: dt, walked: 221, allow: 220, lastX: 0, lastY: 0 };
  props.updateDuty(w, dt);
});
for (const wrong of [true, false]) fatal('sealpriest', wrong ? '踩错印' : '解印超时', (w, owner) => {
  w.sealPuzzle = { owner, order: [0], progress: 0, left: wrong ? 1 : dt };
  if (wrong) w.sealSpots.push({ owner, x: 0, y: 0, glyph: 1, on: false });
  props.updateSeals(w, dt);
});
fatal('jawemperor', '剪颚', (w, owner) => {
  w.jaws.push({ owner, cx: -40, cy: 0, len: 98, axis: 0, spread: 0, spread0: 1, t: 0.49, hit: false, state: 1 });
  props.updateJaws(w, dt);
});
for (const [kind, move, time] of [['broodmother', '弹环', 5], ['embergod', '连发弹环', 0.51], ['thorncrown', '扇射', 3]] as const) {
  const w = fresh();
  const b = spawn(w, kind);
  w.bosses.update(time, w);
  w.player.hp = 1;
  w['updateEnemyProjectiles'](dt);
  assert.equal(w.lastHurt?.by, b.def.name + ' · ' + move);
}
{
  const w = fresh(10);
  const b = spawn(w, 'bonefort');
  w.bosses.update(4, w);
  assert.equal(w.lastHurt?.by, b.def.name + ' · 重击');
  b.dashPhase = 'windup';
  b.dashTimer = dt;
  b.update(dt, 100, 0);
  assert.ok(!b.dashedThisStep);
  b.dashTimer = dt;
  b.update(dt, 100, 0);
  assert.equal(b.dashPhase, 'idle');
  w.player.invuln = 0;
  w['rebuildGrid']();
  w['updateContactDamage']();
  assert.equal(w.lastHurt?.by, b.def.name + ' · 冲锋');
}
// v1.8.0：开门和出场同帧时仍有操作提示，过门指令不被盖住
{
  const w = fresh(11);
  spawn(w, 'keyduchess', 80);
  const original = w.banner;
  w.bosses.update(dt, w);
  assert.ok(original && original === w.banner && original.who.includes(w.level.story.bossLine));
  assert.equal(w.banner?.stage, 'gate');
  assert.match(w.banner!.warn!, /内外圈/);
  assert.match(w.banner!.line, /回到内圈/);
  props.updateStormGates(w, 2.4);
  assert.equal(w.banner?.line, '落脚正确', '开门与教学合并后仍须按时播出关门结果');
}
for (const [kind, time, move] of [['thorncrown', dt, '电雨'], ['embergod', 3.5, '火雨']] as const) {
  const w = fresh();
  const b = spawn(w, kind);
  b.hp *= 0.5;
  Math.random = () => 0;
  w.bosses.update(time, w);
  if (time === dt) w.bosses.update(1, w);
  assert.equal(w.lastHurt?.by, b.def.name + ' · ' + move);
}

// v1.8.0：敌弹入口清单。时间轴弹环、连发弹环、扇射见上，实体弹环与普通射击走完整战斗子步
for (const retired of [false, true]) {
  const w = fresh(3);
  const b = spawn(w, 'broodmother', -100);
  Math.random = () => 0;
  w.weapons.length = 0;
  b.nextHatch = false;
  b.skillTimer = dt;
  w.player.hp = 1;
  w.update(dt, still);
  assert.equal(w.enemyProjectiles.length, 12);
  if (retired) kill(w, b);
  for (let f = 0; f < 60 && !w.ended; f++) w.update(dt, still);
  assert.ok(w.player.dead);
  assert.deepEqual(w.lastHurt, { kind: 'bullet', by: '烬之母 · 弹环' });
}
for (const kind of ['spitter', 'sentry'] as const) {
  const w = fresh(3);
  w.weapons.length = 0;
  spawn(w, kind, -100).fireTimer = dt;
  w.player.hp = 1;
  for (let f = 0; f < 60 && !w.ended; f++) w.update(dt, still);
  assert.deepEqual(w.lastHurt, { kind: 'bullet', by: '' });
}

// v1.8.0：检查完成整个子步后交给画面的内容，覆盖出场、挑战结算、波次、旧关主转阶段
function arrival(stage: number, second = false) {
  const w = fresh(stage);
  w.player.invuln = 1e6;
  w.weapons.length = 0;
  w.time = w.level.bossTimes[second ? 1 : 0]! - dt / 2;
  if (second) {
    w.spawner['bossIndex'] = 1;
    const prev = spawn(w, stage === 10 ? 'bonefort' : 'scalearbiter', 300);
    prev.hp = prev.maxHp / 2;
  } else {
    applyReward(REWARD_BY_ID.get('Q4')!, w);
    w.rewards.pact!.left = dt;
  }
  w.update(dt, still);
  assert.ok(!w.rewards.pact);
  return w;
}
for (const [stage, second, hint] of [
  [3, false, '踩掉脚边的卵'], [10, false, '重击圈'], [11, false, '内外圈'],
  [15, false, '踩印顺序'], [16, false, '踩税印清零'], [25, false, '踩税印清零'],
  [10, true, '板影里'], [25, true, '轴心'],
] as const) {
  const w = arrival(stage, second);
  const intro = w.banner!;
  assert.ok(intro.warn?.includes(hint), `第 ${stage} 关首招丢失`);
  assert.ok(w.level.story.bossLine.includes(intro.line.replace(/。$/, '')));
  if (second) assert.equal(w.bosses.phaseOf.get(w.bossesAlive()[0]!), 1);
  if (stage === 15) assert.equal(intro.warn, '踩印顺序 ' + w.sealPuzzle!.order.map(g => ['点', '杠', '叉'][g]).join(' → '));
  let delivered = false;
  for (let i = 1; i <= 900; i++) {
    w.update(dt, still);
    if (i < 200) {
      assert.equal(w.banner, intro, `第 ${stage} 关第 ${i} 步教学被盖掉`);
      assert.ok(intro.warn?.includes(hint) && Math.abs(intro.time - i * dt) < 1e-6);
    }
    if (w.banner !== intro) {
      assert.ok(!w.banner?.warn?.includes(hint), '后续周期不重复首招');
      if (second ? w.banner?.warn === 'Boss 变化' : w.banner?.line === '无灯走廊 结束') delivered = true;
    }
  }
  assert.ok(delivered, '教学结束后仍需播报挑战结果或转阶段');
}
{
  const w = arrival(3);
  const lesson = w.banner;
  for (let i = 0; i < 18; i++) w.update(dt, still);
  w.spawner.wave = -1;
  w.update(dt, still);
  w.announce('章节', '插播', '#fff', 1);
  assert.equal(w.banner, lesson);
  kill(w, w.boss!);
  assert.equal(w.banner?.stage, 'cleared');
  for (let i = 0; i < 130; i++) w.update(dt, still);
  assert.equal(w.banner?.stage, 'evac');
}
{
  const w = arrival(10, true);
  // 旧关主死时同屏报告击破，保留圣甲教学，不能补播过时的骸甲转阶段
  kill(w, w.bossesAlive()[0]!);
  assert.match(w.banner!.line, /骸甲已击破/);
  assert.match(w.banner!.line, /百叶圣甲守着灯/);
  assert.match(w.banner!.warn!, /板影/);
  let shown = 0;
  for (let f = 0; f < 600; f++) {
    w.update(dt, still);
    if (w.banner?.warn?.includes('板影')) shown++;
    assert.notEqual(w.banner?.warn, 'Boss 变化');
  }
  assert.ok(shown >= 200);
}

// v1.8.0：技能可能先于子步击破前一位，波次、第二位出场与挑战结束仍须保留击破和首招
for (const stage of [10, 25]) {
  const w = fresh(stage);
  w.player.invuln = 1e6;
  w.weapons.length = 0;
  w.time = w.level.bossTimes[1]! - dt / 2;
  w.spawner['bossIndex'] = 1;
  applyReward(REWARD_BY_ID.get('Q4')!, w);
  w.rewards.pact!.left = dt;
  kill(w, spawn(w, stage === 10 ? 'bonefort' : 'scalearbiter', 300));
  const report = w.banner!.line;
  assert.match(report, /已击破/);
  let challenge = false;
  let shown = 0;
  for (let f = 0; f < 360; f++) {
    w.update(dt, still);
    if (f < 80) assert.ok(w.banner?.line.includes(report), '击破回报应与首招同屏');
    if (w.banner?.line === '无灯走廊 结束') challenge = true;
    if (w.banner?.warn?.includes(stage === 10 ? '板影' : '轴心')) shown++;
  }
  assert.ok(shown >= 200 && challenge);
}

const { HUD, paint } = await import('./lib/hud');
// v1.8.0：技能在登场前或后一子步触发，首剪前必须已有充足的可读时间
for (const hp of [10, 100]) for (const early of [true, false]) {
  const w = fresh(25);
  w.time = w.level.bossTimes[1]! - dt / 2;
  w.spawner['bossIndex'] = 1;
  const old = spawn(w, 'scalearbiter', -130);
  old.hp = 1;
  w['rebuildGrid']();
  w.skill.state.cooldownLeft = 0;
  w.player.hp = hp;
  w.player.invuln = 0;
  // v1.8.0：以首剪伤害前真正画出的安全位置为准，同时检查登场动作句和副将回报。
  const hud = new HUD();
  let painted = 0, readable = 0, actions = 0;
  for (let f = 0; f < 120 && w.player.hp === hp; f++) {
    if (f === (early ? 0 : 1)) assert.ok(w.skill.cast(w) && old.dead);
    w.update(dt, w.time < 120.3 ? { x: 0.5, y: Math.sqrt(0.75) } : still);
    if (w.player.hp !== hp) break;
    const b = w.banner;
    const text = paint(hud, w);
    if (text.includes('快离开剪颚合拢的地方')) actions++;
    // 警报淡入和闪烁结束后才算可读，受伤的当步不计
    if (b?.warn?.includes('轴心') && b.time >= 0.5 && b.time < 2.7) {
      assert.match(b.line, /秤腹仲裁者已击破/);
      assert.match(b.line, /铰冠帝蠊咬着闸/);
      readable++;
      if (text.includes(b.warn) && text.includes('秤腹仲裁者已击破')) painted++;
    }
  }
  assert.deepEqual(w.lastHurt, { kind: 'zone', by: '铰冠帝蠊 · 剪颚' });
  assert.equal(w.player.dead, hp === 10);
  assert.ok(readable >= 30, '首剪伤害前至少有半秒稳定可读的教学');
  assert.ok(painted >= 30 && painted === readable, '安全位置和副将击破必须同屏，实际帧数 ' + painted);
  assert.ok(actions > 0, '剪颚的即时动作句不能丢失');
}

// v1.8.0：线扣入口与退出清单。端点自动解扣、超时、断线、主动解扣、退场都走真实战斗更新
function weft() {
  const w = fresh(12);
  w.player.invuln = 1e6;
  w.weapons.length = 0;
  const owner = spawn(w, 'weaverwidow', 300);
  owner.stun = 2;
  const add = (x1: number, x2: number, life = 3, window = 2.2) => {
    const l = { owner, x1, y1: 0, x2, y2: 0, life, window, hooked: false, freeEnd: 0 as const };
    w.weftLines.push(l);
    w.update(dt, still);
    return l;
  };
  return { w, owner, add };
}
for (const first of ['左端', '右端', '到期', '超时']) {
  const { w, add } = weft();
  add(first === '左端' ? -13 : -80, first === '右端' ? 13 : 90, first === '到期' ? dt : 3, first === '超时' ? dt : 2);
  assert.ok(!w.weftHook.line && !w.banner?.warn?.includes('白线头'), first);
  const active = add(-14, 90);
  assert.equal(w.weftHook.line, active);
  assert.match(w.banner!.warn!, /白线头/);
  assert.equal(w.banner!.line, w.level.story.bossLine);
}
for (const end of ['解扣', '断线', '超时', '退场', '其他播报']) {
  const { w, owner, add } = weft();
  const l = add(-90, 65);
  assert.equal(l.freeEnd, 1);
  const notice = w.banner!;
  assert.match(notice.warn!, /白线头/);
  w.announce('挑战', '插播', '#fff', 2);
  for (let i = 0; i < 36; i++) w.update(dt, still);
  assert.ok(w.banner === notice && notice.time >= 0.5, '确认已进入稳定可读阶段');
  if (end === '退场') {
    kill(w, owner);
    assert.equal(w.banner?.stage, 'cleared');
  } else {
    if (end === '断线') l.life = dt;
    else if (end === '超时') w.weftHook.left = dt;
    else w.player.x = 65;
    if (end === '其他播报') w.banner = { who: '测试', line: '其他消息', color: '#fff', time: 0, duration: 3 };
    w.update(dt, still);
    assert.equal(w.banner?.line, end === '其他播报' ? '其他消息' : w.level.story.bossLine);
  }
  assert.equal(w.weftHook.line, null);
  assert.ok(!w.banner?.warn?.includes('白线头'));
  if (!owner.dead) {
    w.player.x = 0;
    assert.equal(add(-90, 65), w.weftHook.line);
    assert.ok(!w.banner?.warn?.includes('白线头'), '有效挂扣教过一次后不再重复');
    if (end !== '其他播报') {
      assert.equal(w.banner?.line, w.level.story.bossLine, '恢复的故事不能在下一步被插播顶掉');
      for (let i = 0; i < 180; i++) w.update(dt, still);
      assert.equal(w.banner?.line, '插播');
    }
  }
}
// v1.8.0：顿帧中只推进横幅。恢复战斗即解扣，也要认出已经展示过的指令
{
  const { w, add } = weft();
  add(-15, 90);
  w.hitstop = 0.4;
  while (w.hitstop > 0) w.update(dt, still);
  assert.ok(w.banner?.warn?.includes('白线头') && w.banner.time >= 0.4);
  w.update(dt, { x: -1, y: 0 });
  assert.equal(w.weftHook.line, null);
  assert.equal(add(-70, 85), w.weftHook.line);
  assert.ok(!w.banner?.warn?.includes('白线头'), '顿帧期间的可见教学不应重播');
}
{
  const { w, add } = weft();
  w.banner = null;
  add(-50, 80);
  assert.match(w.banner!.warn!, /白线头/);
  w.player.x = -50;
  w.update(dt, still);
  assert.equal(w.banner, null, '故事已结束时解扣应收掉整条指令');
}
// v1.8.0：首步距离 15，次步正常走入 14 以内。透明时解扣、断线、超时均应把教学留给下次
for (const end of ['左端', '右端', '断线', '超时', '其他播报']) {
  const { w, add } = weft();
  const line = add(end === '左端' ? -15 : -80, end === '右端' ? 15 : 90);
  assert.equal(w.weftHook.line, line);
  assert.ok(w.banner?.warn?.includes('白线头') && w.banner.time === 0);
  if (end === '断线') line.life = dt;
  if (end === '超时') w.weftHook.left = dt;
  if (end === '其他播报') {
    line.life = dt;
    w.banner = { who: '测试', line: '别的消息', color: '#fff', time: 0, duration: 3 };
  }
  w.update(dt, { x: end === '左端' ? -1 : 1, y: 0 });
  assert.equal(w.weftHook.line, null);
  assert.ok(!w.banner?.warn?.includes('白线头'));
  assert.equal(w.banner?.line, end === '其他播报' ? '别的消息' : w.level.story.bossLine);
  const second = add(-70, 85);
  for (let f = 0; f < 36; f++) w.update(dt, still);
  assert.equal(w.weftHook.line, second);
  assert.ok(w.banner?.warn?.includes('白线头') && w.banner.time >= 0.5, end + '应补教');
  second.life = dt;
  w.update(dt, still);
  assert.equal(add(-70, 85), w.weftHook.line);
  assert.ok(!w.banner?.warn?.includes('白线头'), '读过一次后不再教');
}
process.stdout.write('K3-6 首招冲突、线扣生命周期与所有敌弹来源通过\n');
