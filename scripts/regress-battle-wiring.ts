// v1.8.0：在同一个战斗实例里对照判定、画笔和界面，不依赖截图取色。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG_MAP, HUD, ctx, killEnemy, paint, paths, renderer, run, spawn, stormGateSide, updateStormGates } from './lib/hud';
import type { GenericWeapon } from '../src/weapons/catalog/GenericWeapon';
import type { SpiritWolf } from '../src/weapons/SpiritWolf';

const dt = 1 / 60, still = { x: 0, y: 0 };
let seed = 43139;
Math.random = () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2 ** 32);
const r = renderer(0.55);
for (const [x,y,inner,outer] of [[315,-72,125,250],[-410,381,107,223]] as const) {
  for (const side of [0,1] as const) for (const d of [60,inner,outer,outer+1]) {
    const w = run(10), owner = spawn(w,0,x,y);
    w.bosses.update(dt,w);
    const gate = { owner, innerRadius:inner, outerRadius:outer, side, t:2.4, angle:0, width:1 };
    w.stormGate = gate;
    w.player.x = x + d;
    w.player.y = y;
    w.camera.snap(w.player.x,y);
    w.banner = null;
    const expected = d < inner ? 0 : d <= outer ? 1 : null;
    assert.equal(stormGateSide(gate,w.player),expected);
    const text = paint(new HUD(),w);
    assert.ok(text.includes(side ? '外圈' : '内圈'),text);
    if (expected===null) assert.match(text,/太远/);
    const ink: number[][] = [], lines: number[][] = [];
    let arcs: number[][] = [];
    const pen = new Proxy(ctx,{get(o,k) {
      if (k==='beginPath') return () => { arcs = []; };
      if (k==='arc') return (...a:number[]) => arcs.push(a);
      if (k==='fill') return () => ink.push(...arcs);
      if (k==='stroke') return () => lines.push(...arcs);
      return Reflect.get(o,k);
    }});
    const subject = Object.assign(renderer(0.55),{ctx:pen});
    subject['drawBossPropsGround'](w);
    const ring = (radius:number) => [x,y,radius,0,Math.PI*2];
    assert.deepEqual(lines,[ring(outer+6),ring(inner),ring(outer)]);
    assert.deepEqual(ink,side ? [ring(outer),[x,y,inner,Math.PI*2,0,true]] : [ring(inner)]);
    const hp=w.player.hp;
    w.player.invuln=0;
    updateStormGates(w,2.4);
    assert.equal(w.player.hp<hp,expected!==side);
  }
}
process.stdout.write('W1 两个圆心、两种半径、两侧指令与四处站位，16 组绘制及关门通过\n');

// v1.8.0：保留真实试射时长，刻意把最后一发的击杀放到炮台撤走之后。
// v1.8.0：二级试射既检查第 18 秒仍持有，也要把最后一发移到真正的第 24 秒。
for (const [f7,second] of [[1,18],[2,18],[2,24],[0,18]] as const) {
  const w = run(), id='g_turret_18';
  w.time=0;
  const pool = [...CATALOG_MAP.values()].filter(c=>c.rarity==='rare' && !w.ownsWeaponLine(c.id));
  const pick = pool.findIndex(c=>c.id===id);
  w.player.base={...w.player.base!,F7:f7,F9:f7?0:1};
  const random=Math.random;
  Math.random=()=>(pick+0.5)/pool.length;
  try { w['applyBaseOpening'](); } finally { Math.random=random; }
  w.spawner.update=()=>{};
  w.weapons[0]!.update=()=>{};
  if (!f7) {
    // v1.8.0：改用同一把炮台开局，确认换装时炮弹已经离膛。
    w.addWeapon(id);
    w.weapons.shift();
  }
  const turret=w.getWeapon(id) as GenericWeapon;
  const end=second*60;
  for (let i=0;i<end-13;i++) w.update(dt,still);
  const target=w.spawnEnemy(w.enemyDefOf('brute'),242,0,1,1);
  target.hp=1;
  for (let i=end-13;i<end-1;i++) w.update(dt,still);
  assert.ok(w.projectiles.length && !target.dead && w.weapons.includes(turret));
  if (f7) assert.equal(w.trialWeapon?.id,id);
  if (!f7) {
    w.player.x=w.chests.find(c=>c.armory)!.x;
    w['updatePickups'](dt);
    assert.ok(w.resolveArmory(w.armoryOffer!,true));
  }
  for (let i=end-1;i<end+20;i++) w.update(dt,still);
  assert.ok(target.dead && w.hasGroundZoneAt(target.x,target.y));
  const held=f7===2 && second===18;
  assert.equal(!!w.trialWeapon,held);
  assert.equal(w.weapons.includes(turret),held);
  assert.equal(w.inFlightWeapons().includes(turret),!held);
  if (!held) turret.draw=()=>assert.fail('不能画整把离场武器');
  const circles=()=>{
    paths.length=0;
    r.drawWorld(w);
    return paths.filter(p=>p.op==='arc' && p.args[0]===target.x && p.args[1]===target.y && p.args[2]===40).length;
  };
  assert.equal(circles(),1,'圈只画一次');
  for (let i=0;i<130;i++) w.update(dt,still);
  assert.ok(!w.hasGroundZoneAt(target.x,target.y));
  assert.equal(circles(),0);
  assert.ok(!w.inFlightWeapons().includes(turret));
}
process.stdout.write('W2 试射 18/24 秒和换装，离场和持有各画一圈，过期归零\n');

// v1.8.0：让调度器从零跑到演出结束，控制击杀次序，逐帧比对身份及出场顺序。
let frames=0;
for (const level of [1,5,11,15,20,25]) for (const reverse of level%5===0?[false,true]:[false]) {
  const w=run(level-1), hud=new HUD();
  w.time=0;
  w.weapons.length=0;
  w.player.invuln=999;
  let second=0;
  for (let f=0;f<60*155 && !w.isOver;f++) {
    w.update(dt,still);
    const live=w.bossesAlive();
    const old=w.enemies.filter(e=>e.def.isBoss && !e.dead && e.hp>0);
    assert.ok(live.length===old.length && old.every((e,i)=>live[i]===e));
    frames++;
    if (w.time>122 && live.length && w.time>=second) {
      const victim=live[reverse?live.length-1:0]!;
      killEnemy(w,victim);
      second=w.time+2;
      const last=!live.length;
      assert.equal(!!w.evac,last);
      assert.equal(!!w.banner?.stage,last);
      const screen=paint(hud,w);
      assert.equal(screen.includes('进绿圈'),last,screen);
      assert.equal(screen.includes('撤离进度'),last,screen);
      if (last) {
        assert.match(screen,/关主已清/);
        w.player.x=w.evac!.x;
        w.player.y=w.evac!.y;
      }
    }
    if (w.evac && w.evac.age>3 && w.evac.age<4) assert.equal(w.banner?.stage,'evac');
  }
  assert.ok(w.evacuated && w.isOver && w.bossesKilled===w.level.bosses.length);
}
{
  const w=run(24);
  spawn(w,0,1200,0);
  spawn(w,1,0,1200);
  const actual=w.bossesAlive();
  w.bossesAlive=()=>actual.slice(0,1);
  assert.match(paint(new HUD(),w),/还剩 1 位/);
  w.bossesAlive=()=>actual;
  w.player.takeTrueDamage(10000);
  while (!w.isOver) {
    w.update(dt,still);
    assert.deepEqual(w.bossesAlive(),w.enemies.filter(e=>e.isBoss && !e.dead && e.hp>0));
  }
}
process.stdout.write('W3 / W7 10 局 '+frames+' 帧、阵亡演出、末关正倒序信标和两段播报通过\n');

// v1.8.0：两只远处友军共用一次当帧查询，模拟步之后新增和移动的敌人也不能漏。
{
  assert.doesNotMatch(readFileSync('src/render/Renderer.ts','utf8'),/\[['"](?:wolves|minions)['"]\]/);
  const w=run();
  w.addWeapon('wolf');
  w.addWeapon('g_summon_13');
  const wolf=w.getWeapon('wolf') as SpiritWolf, pet=w.getWeapon('g_summon_13') as GenericWeapon;
  for (let i=0;i<90;i++) { wolf.update(dt,w); pet.update(dt,w); }
  const a=wolf.wolvesForRender()[0]!, b=pet.minionsForRender()[0]!;
  Object.assign(a,{x:300,y:0});
  Object.assign(b,{x:-300,y:0});
  const e=w.spawnEnemy(w.enemyDefOf('brute'),300,0,1,1);
  let scans=0;
  const enemies=w.enemies;
  Object.defineProperty(w,'enemies',{get(){scans++;return enemies;}});
  for (const x of [300,-300,0]) {
    e.x=x;
    paths.length=scans=0;
    r['drawAllyBases'](w);
    assert.ok(scans<=1);
    assert.deepEqual(paths.filter(p=>p.op==='translate').map(p=>p.args[0]),x?[x]:[]);
  }
}
process.stdout.write('W5 狼与随从只读来源、当帧敌人至多一次全扫通过\n');
