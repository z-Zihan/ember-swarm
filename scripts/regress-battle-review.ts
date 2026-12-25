// v1.8.0：在同一个战斗实例里逐帧对照未结算的攻击、有效指令和玩家实际看到的内容。
import assert from 'node:assert/strict';
import type { Input } from '../src/systems/Input';
import type { GenericWeapon } from '../src/weapons/catalog/GenericWeapon';
import { activeSkillTutorial, CATALOG_MAP, HUD, ctx, killEnemy, labels, paint, paths, renderer, run, saved, spawn, widgets } from './lib/hud';
import { collisions, recordHud } from './lib/hudInk';

const dt = 1 / 60, still = { x: 0, y: 0 };
let seed = 444;
Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
const r = renderer(0.55);

// v1.8.0：试射两档都等到真实到期。军械柜先查工匠初武，再用同一把散花弹换装。
for (const mode of [1, 2, '工匠', '散花弹', '待爆时阵亡', '分裂时阵亡'] as const) {
  const trial = typeof mode === 'number';
  const w = run(0, trial ? 'survivor' : 'engineer');
  w.time = 0;
  w.spawner.update = () => {};
  const id = mode === '工匠' ? 'g_lob_05' : 'g_lob_35';
  w.player.base = { ...w.player.base!, F7: trial ? mode : 0, F9: trial ? 0 : 1 };
  const pool = [...CATALOG_MAP.values()].filter(c => c.rarity === 'rare' && !w.ownsWeaponLine(c.id));
  const random = Math.random;
  if (trial) Math.random = () => (pool.findIndex(c => c.id === id) + 0.5) / pool.length;
  try { w['applyBaseOpening'](); } finally { Math.random = random; }
  if (trial) {
    w.weapons[0]!.update = () => {};
    assert.equal(w.trialWeapon?.left, mode === 1 ? 18 : 24);
  } else if (mode !== '工匠') {
    w.addWeapon(id);
    w.weapons.shift();
  }
  const old = w.getWeapon(id) as GenericWeapon;
  const end = (w.trialWeapon?.left ?? 18) * 60;
  for (let i = 0; i < end - 9; i++) w.update(dt, still);
  const target = w.spawnEnemy(w.enemyDefOf('brute'),150,0,1,1);
  target.hp = 1;
  let rings = 0, shards = 0;
  const check = (dead: boolean) => {
    paths.length = 0;
    r.drawWorld(w);
    const blasts = old['pendingBlast'], pieces = old['splinters'];
    const arcs = paths.filter(p => p.op === 'arc' && blasts.some(b =>
      p.args[0] === b.x && p.args[1] === b.y && p.args[2] === b.r * (1 - b.t / 0.35)));
    const rects = paths.filter(p => p.op === 'fillRect' && p.args[2] === 4 && p.args[3] === 4 &&
      pieces.some(s => p.args[0] === s.x - 2 && p.args[1] === s.y - 2));
    assert.deepEqual(arcs.map(p => p.args.slice(0,3)), dead ? [] : blasts.map(b => [b.x,b.y,b.r * (1 - b.t / 0.35)]), mode + ' 待爆');
    assert.deepEqual(rects.map(p => p.args.slice(0,2)), dead ? [] : pieces.map(s => [s.x - 2,s.y - 2]), mode + ' 分裂弹');
    if (!dead && !w.weapons.includes(old)) {
      rings += arcs.length;
      shards = Math.max(shards, rects.length);
    }
  };
  for (let i = 1; i <= 65; i++) {
    w.update(dt, still);
    if (!trial && i === 9) {
      w.player.x = w.chests.find(c => c.armory)!.x;
      w['updatePickups'](dt);
      assert.ok(w.resolveArmory(w.armoryOffer!, true));
      w.weapons[0]!.update = () => {};
    }
    if (!w.weapons.includes(old)) old.draw = () => assert.fail('离场不画整把武器');
    check(false);
    if ((mode === '待爆时阵亡' && rings) || (mode === '分裂时阵亡' && shards)) {
      // v1.8.0：致命伤当帧起停画，顿帧期间队列还在，演出结束前必须清空。
      w.burnPlayer(10000);
      assert.ok(w.player.dead && w.hitstop > 0 && w.inFlightWeapons().includes(old));
      for (let frame = 0; frame < 60; frame++) {
        check(true);
        w.update(dt,still);
      }
      break;
    }
  }
  assert.equal(w.player.dead,mode === '待爆时阵亡' || mode === '分裂时阵亡');
  assert.ok(rings > 0);
  assert.equal(target.dead,mode !== '待爆时阵亡');
  if (id === 'g_lob_35' && target.dead) assert.equal(shards, 4);
  assert.ok(!old.hasInFlight && !w.inFlightWeapons().includes(old));
  old.drawInFlight = () => assert.fail('过期还在绘制');
  check(false);
}
process.stdout.write('试射 18/24 秒、两组换装，待爆和碎片逐帧各画一次，过期和阵亡停画\n');

// v1.8.0：每帧读画笔全文，不能用横幅存在、包围框或首句片段替代可读时间。
widgets.setKeyHintsDeviceTouch(true);
const views = [[320,320],[375,667],[390,844]] as const;
for (const [width,height] of views) {
  saved.clear();
  const w = run(8), hud = new HUD();
  w.time = 120;
  w.player.invuln = 300;
  w.spawner.update = w.chapters.update = w.events.update = () => {};
  w.weapons.length = 0;
  w['homeLineDelay'] = null;
  const boss = spawn(w,0,165);
  const order = '别走回头路，脚印会烧起来';
  const story = w.level.story.bossLine;
  let full = 0, consecutive = 0, longest = 0, orders = 0;
  for (let i = 0; i < 390; i++) {
    w.update(dt,still);
    const text = paint(hud,w,width,height).replaceAll('|','');
    if (w.tracePrints.length || w.traceQueue.length) {
      assert.ok(text.includes(order), text);
      orders++;
    }
    if (text.includes(story)) {
      assert.ok(w.banner?.cue === 'arrival');
      full++;
      longest = Math.max(longest, ++consecutive);
    } else consecutive = 0;
  }
  assert.ok(orders >= 380 && longest >= 120, width + ' 连续可读帧 ' + longest);
  killEnemy(w,boss);
  const after = paint(hud,w,width,height).replaceAll('|','');
  assert.ok(!after.includes(order) && !after.includes(story));
  process.stdout.write(width + '×' + height + ' 390 帧中故事全文 ' + full + '，脚印指令 ' + orders + '\n');

  // v1.8.0：教学、即时指令、双冠、出圈和门牌优先。强制整段故事排不下，再查所有必须项。
  for (const [id, hint] of [['saint','挡伤回血，别出圈'],['frostwitch','减慢虫群']] as const) {
    const v = run(8,id), screen = new HUD();
    v.time = 120;
    activeSkillTutorial(screen,v);
    v.player.x = 1750;
    v.storm.update(0.4,v);
    spawn(v,0,1050);
    v.bosses.update(dt,v);
    v.skill.state.cooldownLeft = 0;
    v.viewZoom = 0.55;
    v.camera.snap(v.player.x,0);
    v.camera.clearShake();
    const input = {isTouch:true,joystick:{ox:120,oy:94,x:120,y:94}} as Input;
    const frame = () => {
      labels.length = paths.length = 0;
      const ink = recordHud(screen,ctx,v,width,height,dt,false,input);
      assert.deepEqual(collisions(ink,width,height),[]);
      const text = ink.filter(i => i.mark.startsWith('字')).map(i => i.mark.slice(1)).join('');
      for (const part of [order,'立即撤入安全区','距安全区','按右下圆钮',hint,'可用','100%']) assert.ok(text.includes(part),text);
      assert.ok(ink.some(i => i.group.endsWith('暂停')));
      return text;
    };
    const original = screen['drawRadio'];
    let rejected = 0;
    screen['drawRadio'] = function (...args) {
      if (args[1].instructions?.includes(story)) { rejected++; return null; }
      return original.apply(this,args);
    };
    assert.ok(!frame().includes(story) && rejected > 0);
    // v1.8.0：强制长气泡让位，实际画出两行教学，技能短句中的逗号仍要保留。
    const hints = screen['skillHints'];
    screen['skillHints'] = function (...args) { return hints.apply(this,args).filter(t => t?.lines); };
    assert.ok(!frame().includes(story));
    assert.ok(labels.some(l => l.text === hint + ' ↓'));
    screen['skillHints'] = hints;
    screen['drawRadio'] = original;
    const second = v.spawnEnemy(v.enemyDefOf('emberbrood'),2490,0,1,1);
    second.age = 10;
    v.deployEvac(0,0);
    v.evac!.age = 7;
    const crowded = frame();
    for (const part of ['撤离进度','还剩 2 位','70m','74m','175m']) assert.ok(crowded.includes(part),crowded);
  }
}

// v1.8.0：首招教学和二段提示分别核对未召、已召和满员。先让教学结束，避免二段提示排队。
for (const level of [4,10]) for (const full of [false,true]) {
  const w = run(level-1), hud = new HUD();
  w.time = 120;
  const b = spawn(w,0,165);
  if (full) while (!w.enemiesFull) w.spawnEnemy(w.enemyDefOf('brute'),400,0,1,1);
  const start = w.enemies.length;
  for (let i = 1; i <= 75; i++) {
    w.bosses.update(dt,w);
    w['updateBanner'](dt);
    const text = paint(hud,w).replaceAll('|','');
    assert.doesNotMatch(text,/援军到/);
    if (level === 10) assert.match(text,/当心援军，离开重击圈/);
    if (i === 1 || i === 75) assert.equal(w.enemies.length-start, i === 1 || full ? 0 : 4);
  }
  w['updateBanner'](6);
  const before = w.enemies.length;
  b.hp = b.maxHp * 0.51;
  for (let i = 1; i <= 48; i++) {
    w.bosses.update(dt,w);
    w['updateBanner'](dt);
    const text = paint(hud,w).replaceAll('|','');
    assert.doesNotMatch(text,/援军到/);
    if (i === 48) assert.match(text,/留意援军和重击圈/);
    if (i === 1 || i === 36) {
      assert.equal(w.banner?.line,'留意援军和重击圈');
      assert.equal(w.enemies.length-before, i === 1 || full ? 0 : 6);
    }
  }
}
process.stdout.write('骸甲两关满员和正常召唤、极寒与圣盾教学及故事让位通过\n');
