// v1.8.0：实际时间轴进入下一阶段。横幅可排队和跨顿帧，实画操作只能跟随本轮出招。
import assert from 'node:assert/strict';
import { HUD, killEnemy, paint, run, spawn } from './lib/hud';
let seed=812;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
function scene(level:number) {
  const w=run(level-1), hud=new HUD();
  w.time=125; w.player.invuln=300;
  w.spawner.update=()=>{};
  w.weapons[0]!.update=()=>{};
  w.onBattleResult=result=>hud.results.receive(result);
  const step=(n=1)=>{for(let i=0;i<n;i++) w.update(1/60,{x:0,y:0});};
  const draw=()=>paint(hud,w).replaceAll('|','');
  return {w,step,draw};
}
let ended=0;
for(const queued of [true,false]) {
  const {w,step,draw}=scene(15);
  const priest=spawn(w,0,480), god=spawn(w,1,580);
  step(260);
  god.hp=god.maxHp*0.45;
  step(238);
  if(queued) killEnemy(w,priest);
  god.x=w.player.x; god.y=w.player.y;
  god.hp=god.maxHp*0.21;
  const phase='小心连发弹环和冲锋';
  let dash=false,preview=false,waiting=false,after=0,live=0;
  for(let f=0;f<344;f++) {
    // 保持贴身，让连发弹环通过正常碰撞消失。
    if(f<125) {god.x=w.player.x;god.y=w.player.y;}
    step();
    const text=draw();
    if(w.banner?.next?.line===phase) waiting=true;
    const queue=w.bosses['runtimes'].get(god)!.stormQueue;
    if(god.dashPhase!=='idle') {
      dash=true;
      assert.match(text,/往两侧躲开冲锋/);
      live++;
    } else if(!dash) {
      if(text.includes('冲锋')) preview=true;
    } else if(!queue.length && !w.enemyProjectiles.length && !w.bosses.pendingRain().length) {
      if(w.banner?.line===phase) after++;
      assert.doesNotMatch(text,/连发弹环|冲锋/,f+' '+text);
      ended++;
    }
  }
  assert.ok(dash && live>30);
  if(queued) assert.ok(waiting && after>60 && preview,JSON.stringify({waiting,after,preview}));
}
// 急速跳阶段和前一阶段已冲锋两条入口，前一轮施放不能吞掉本阶段的预告。
for(const delay of [1,440]) {
  const {w,step,draw}=scene(15);
  const b=spawn(w,1,400);
  step(delay);
  b.hp=b.maxHp*0.2;
  step(115);
  assert.equal(b.dashPhase,'idle');
  assert.match(draw(),/冲锋/);
  step(98);
  assert.equal(b.dashPhase,'idle');
  assert.doesNotMatch(draw(),/冲锋/);
}
for(const level of [11,21]) {
  const {w,step,draw}=scene(level);
  const b=spawn(w,0,360);
  for(const hp of [0.5,0.2]) {
    b.hp=b.maxHp*hp; step();
    assert.equal(w.stormGate,null);
    assert.ok(!w.bosses.hasCast(b,'gate'));
    for(let i=0;i<230;i++) {
      b.x=w.player.x+320; b.y=w.player.y;
      assert.doesNotMatch(draw(),/门开了|换边|女爵[内外]圈/);
      step();
    }
  }
}
// 未来火雨、登场故事和说明性阶段变化不能与过期命令一起被丢掉。
{
  const {w,step,draw}=scene(15);
  const b=spawn(w,1,480);
  step(190);
  assert.match(draw(),/烬神趴在水线上/);
  b.hp=b.maxHp*0.45;
  step(96);
  assert.match(draw(),/走出落点圈躲雨/);
  step(122);
  assert.match(draw(),/红圈/);
  step(130);
  assert.equal(w.bosses.pendingRain().length,0);
  assert.doesNotMatch(draw(),/红圈|落点圈/);
}
{
  const {w,step,draw}=scene(3);
  spawn(w,0,480); step(126);
  assert.match(draw(),/冲锋是掩护！烬之母在下卵/);
  assert.doesNotMatch(draw(),/先打卵|踩掉脚边/);
}
{
  const {w,step,draw}=scene(23);
  const b=spawn(w,0,480); step(190);
  b.hp=b.maxHp*0.46; step(100);
  assert.match(draw(),/召唤变多/);
}
// v1.8.0：上阶段已经冲锋，当前阶段第一环打完，下一环仍在排队。顿帧不能消耗未来预告。
{
  const {w,step,draw}=scene(15);
  const b=spawn(w,1,580);
  step(440);
  assert.ok(w.bosses.hasCast(b,'dash'));
  b.hp=b.maxHp*0.21;
  for(let i=0;i<70;i++) {b.x=w.player.x;b.y=w.player.y;step();}
  assert.ok(w.bosses['runtimes'].get(b)!.stormQueue.length);
  assert.equal(w.enemyProjectiles.length,0);
  w.hitstop=0.1;
  for(let i=0;i<5;i++) {step();assert.match(draw(),/小心连发弹环和冲锋/);}
  step(54);
  assert.equal(w.bosses['runtimes'].get(b)!.stormQueue.length,0);
  const remaining=draw();
  assert.match(remaining,/小心冲锋/);
  assert.doesNotMatch(remaining,/小心连发弹环/);
  killEnemy(w,b);
  assert.doesNotMatch(draw(),/小心连发弹环|冲锋/);
}
process.stdout.write('即时和排队转阶段、远距离跳过开门、故事与未来预告通过，结束后实画 '+ended+' 帧无过期操作\n');
