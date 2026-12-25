// v1.8.0：实际绘制战场、简报与异变卡，检查文字和整块底板，不能只查广播槽。
import assert from 'node:assert/strict';
import type { Input } from '../src/systems/Input';
import type { MutationScreen } from '../src/ui/MutationScreen';
import { HUD, LEVELS, activeSkillTutorial, battleRadio, coversGround, groundWarnings, updateJaws, updateFoldWalls, ctx, labels, paths, run, saved, spawn, storage, toggleJoystickRight, widgets } from './lib/hud';
import { collisions, recordHud } from './lib/hudInk';
import { game, inputAt, results } from './lib/shell';

let seed = 42;
Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
const views = [[375,667],[844,390],[390,844],[320,320]] as const;
const dt = 1/60;
let frames = 0;
widgets.setKeyHintsDeviceTouch(true);

function scene(width: number, height: number, level = 14) {
  saved.delete('ember.skillTut');
  const world = run(level), hud = new HUD();
  world.time = 20;
  world.viewZoom = 0.55;
  world.skill.state.cooldownLeft = 0;
  const boss = spawn(world,level === 14 ? 1 : 0,850);
  boss.age = world.banner!.time = 4.5;
  world.camera.snap(0,0);
  world.camera.clearShake();
  const input = { isTouch:true, joystickStarted:true, joystick:null } as Input;
  function paint() {
    labels.length = paths.length = 0;
    const ink = recordHud(hud,ctx,world,width,height,dt,false,input);
    const text = ink.filter(i => i.mark.startsWith('字')).map(i => i.mark.slice(1)).join('');
    assert.deepEqual(collisions(ink,width,height),[],text);
    assert.ok(text.includes('可用') || world.skill.lastCastAt >= 0,text);
    assert.ok(text.includes('100%') && ink.some(i => i.group.endsWith('暂停')),text);
    frames++;
    return { ink, text };
  }
  return { world, boss, hud, paint };
}

// v1.8.0：左右手下，尖叫者挡住技能侧，另一侧正好是必须踩的印。逐帧读画布而非候选列表。
for (const mirror of [false,true]) {
  if (mirror) toggleJoystickRight();
  for (const stage of [13,24]) for (const [w,h] of [[320,320],[320,568],[375,667]] as const) {
    const { world, boss, hud, paint } = scene(w,h,stage-1);
    world.bosses.update(dt,world);
    const puzzle = world.sealPuzzle!;
    const place = (x:number,y:number) => ({
      x: ((mirror ? w-x : x)-Math.round(w/2))/world.viewZoom, y: (y-Math.round(h/2))/world.viewZoom,
    });
    const sx = h === 320 ? 55 : 48, sy = h-120;
    const marks = world.sealSpots;
    const first = marks.find(m => m.glyph === puzzle.order[0])!;
    Object.assign(first,place(sx,sy));
    for (const [i,m] of marks.filter(m => m !== first).entries()) Object.assign(m,place(i ? sx-5 : sx+52,sy-(i ? 58 : 29)));
    const cx = w === 375 ? 299 : 275, cy = h === 667 ? 421 : h/2+55;
    const p = place(cx,cy);
    const e = world.spawnEnemy(world.enemyDefOf('screamer'),p.x,p.y,1,1);
    e.screamPhase = 'channel';
    for (let i=0;i<66;i++) {
      e.screamTimer = 1.5-i*dt;
      world.time += dt;
      const { ink, text } = paint();
      const tag = [stage,w,h,mirror,i,text].join('/');
      assert.equal(puzzle.owner,boss);
      assert.ok(text.includes('踩印顺序：'+puzzle.order.map(n=>'点杠叉'[n]).join(' → ')),tag);
      for (const r of ink.filter(i => i.group.endsWith('教学') || i.group.startsWith('drawRadio'))) {
        for (const m of marks) {
          const x = Math.round(w/2)+m.x*world.viewZoom, y = Math.round(h/2)+m.y*world.viewZoom;
          assert.ok(Math.hypot(Math.max(0,r.x-x,x-r.x-r.w),Math.max(0,r.y-y,y-r.y-r.h))>22*world.viewZoom,tag+' 盖印 '+r.mark);
        }
      }
      assert.doesNotMatch(text,/圆钮/,tag);
      assert.equal(hud['tutUntil'],0);
    }
    e.screamPhase = 'idle';
    assert.match(paint().text,mirror ? /左下圆钮/ : /右下圆钮/);
    assert.equal(hud['tutUntil'],world.time+10);
  }
}
toggleJoystickRight();

// v1.8.0：检验每类地面目标的边缘，不能被屏外物件或同场另一种占位碰巧保护。
type Field = ReturnType<typeof run>;
type Owner = ReturnType<typeof spawn>;
const targets: [string,number,number,(w:Field,owner:Owner)=>void][] = [
  ['尖叫',220,0,w=>{const e=w.spawnEnemy(w.enemyDefOf('screamer'),0,0,1,1); e.screamPhase='channel'; e.screamTimer=1.5;}],
  ['自爆',70,0,w=>{w.spawnEnemy(w.enemyDefOf('bomber'),0,0,1,1).fuse=0.58;}],
  ['冲锋',-60,80,w=>{const e=w.spawnEnemy(w.enemyDefOf('charger'),0,0,1,1); e.dashPhase='windup'; e.dashDirX=-0.6; e.dashDirY=0.8;}],
  ['遗爆',80,0,w=>w.armBlast(0,0,80,10,1,'#ff0000')],
  ['火雨及重击',95,0,w=>{w.bosses.pendingRain=()=>[{x:0,y:0,t:0.7,r:95}];}],
  ['脚印',17,0,(w,owner)=>w.tracePrints.push({owner,x:0,y:0,t:0.1,hot:false,hitCooldown:0})],
  ['水洼及蛛网',36,0,w=>w.puddles.push({x:0,y:0,radius:36,web:true,slowMul:0.5,life:1,maxLife:1})],
  ['解印',22,0,(w,owner)=>w.sealSpots.push({owner,x:0,y:0,glyph:1,on:true})],
  ['未用税印',20,0,(w,owner)=>w.mintSeals.push({owner,x:0,y:0,used:false})],
  ['折墙',0,35,(w,owner)=>w.foldWalls.push({owner,x1:-80,y1:0,x2:80,y2:0,thickness:24,t:1.095,life:4,state:0})],
  ['剪颚',95,0,(w,owner)=>w.jaws.push({owner,axis:0,cx:0,cy:0,len:98,spread:70*Math.PI/180,spread0:70*Math.PI/180,state:0,t:0,hit:false})],
  ['斜剪颚',0,95,(w,owner)=>w.jaws.push({owner,axis:Math.PI*0.35,cx:0,cy:0,len:98,spread:1.2,spread0:1.2,state:0,t:0,hit:false})],
  ['烬环边界',210,0,w=>{w.storm.radius=210;}],
  ['白线头',-78,40,(w,owner)=>w.weftLines.push({owner,x1:-70,y1:40,x2:70,y2:40,hooked:true,freeEnd:0,life:1,window:1})],
  ['另一端白线头',78,40,(w,owner)=>w.weftLines.push({owner,x1:-70,y1:40,x2:70,y2:40,hooked:true,freeEnd:1,life:1,window:1})],
  ['环门',250,0,(w,owner)=>{w.stormGate={owner,angle:0,width:1,innerRadius:125,outerRadius:250,side:1,t:2};}],
  ['信标',130,0,w=>{assert.ok(w.deployEvac(0,0));}],
  ['板影',-20,199,(w,owner)=>{
    w.coverBoards.push({owner,x:0,y:0,w:60,h:12,hp:3,unbreakable:true,broken:false});
    w.exposure={owner,angle:Math.PI/2,t:1,tick:0,left:3};
  }],
  ['虫卵',8,0,(w,owner)=>w.eggs.push({owner,x:0,y:0,time:1,maxTime:1,dead:false})],
  ['挡弹板',60,0,w=>w.walls.push({x:0,y:0,w:120,life:1,max:1})],
  ['宝箱',30,0,w=>w.spawnChest(0,0)],
  ['大宝箱',60,0,w=>w.spawnChest(0,0,true)],
  ['军械柜',0,-44,w=>{w.spawnChest(0,0);w.chests[0]!.armory=true;}],
  ['空投',35,0,w=>{w.events.crate={x:0,y:0,warn:1,age:0};}],
  ['落地补给',30,0,w=>{w.events.crate={x:0,y:0,warn:0,age:1};}],
  ['烫手纪念币',0,0,w=>{w.pushGem(0,0,1)!.hot=2;}],
];
for (const [name,x,y,setup] of targets) {
  const w = run(24);
  w.viewZoom = 0.55;
  w.camera.snap(0,0);
  w.camera.clearShake();
  const owner = w.spawnEnemy(w.enemyDefOf('charger'),0,0,1,1);
  const covered = (a:number,b:number) => groundWarnings(w,320,320).some(r =>
    coversGround({x:160+a*0.55,y:160+b*0.55,w:1,h:1},r));
  assert.ok(!covered(x,y),name);
  setup(w,owner);
  assert.ok(covered(x,y),name);
  if (name==='未用税印' || name==='解印') {
    const diameter=2*(x*w.viewZoom+4);
    const mark=groundWarnings(w,320,320).find(r=>r.glyph);
    assert.ok(mark && mark.w===diameter && mark.h===diameter,name);
  }
  if (name==='未用税印') {
    w.mintSeals[0]!.used=true;
    assert.ok(!covered(x,y));
  }
  if (name==='烬环边界') assert.ok(!covered(0,0));
  if (name==='折墙' || name.endsWith('剪颚')) {
    w.player.x=x;
    w.player.y=y;
    w.player.invuln=0;
    const hp=w.player.hp;
    if (name==='折墙') updateFoldWalls(w,dt);
    else for(let i=0;i<98;i++) updateJaws(w,dt);
    assert.ok(w.player.hp<hp,name);
  }
}

// v1.8.0：把必须找准位置的目标放到气泡中心，另一侧留空。核对最终底板，撤掉目标才可回原位。
for (const name of ['税印','经验石','折墙','剪颚']) {
  saved.delete('ember.gemTut');
  const {world,hud,boss,paint}=scene(375,667,name==='经验石'?0:14);
  world.banner=null;
  boss.age=10;
  const x=(270-188)/0.55, y=(547-334)/0.55;
  if (name==='税印') world.mintSeals.push({owner:boss,x,y,used:false});
  if (name==='经验石') {
    world.pushGem(x,y,1);
    hud.updateGemTut(world,world.player.xp,world.player.level);
  }
  if (name==='折墙') world.foldWalls.push({owner:boss,x1:x-50,x2:x+50,y1:y-60,y2:y-60,thickness:24,t:1,life:4,state:0});
  if (name==='剪颚') world.jaws.push({owner:boss,cx:x,cy:y-120,axis:Math.PI/2,len:98,spread:1.2,spread0:1.2,state:0,t:0,hit:false});
  const first=paint();
  assert.match(first.text,/右下圆钮/,name);
  if (name==='经验石') assert.match(first.text,/走过去拾取/);
  const plate=first.ink.find(i=>i.group.endsWith('教学') && i.h===32);
  assert.ok(plate && plate.x+plate.w<230,name+' '+JSON.stringify(plate));
  if (name==='税印') world.mintSeals[0]!.used=true;
  world.gems.length=world.jaws.length=world.foldWalls.length=0;
  assert.ok(paint().ink.some(i=>i.group.endsWith('教学') && i.h===32 && i.x+i.w>270),name);
}

// v1.8.0：落地补给占了登场故事的原位。可以平移到空处，署名、字高与底板大小都不变。
{
  const {world,paint}=scene(375,667);
  const plate=()=>{
    const {ink,text}=paint();
    assert.match(text,/烬神 · 热窝 · 虫群的意志.*烬神趴在水线上/);
    assert.doesNotMatch(text,/圆钮/);
    return ink.find(i=>i.group.startsWith('drawRadio') && i.mark==='fillRect')!;
  };
  const first=plate();
  const x=first.x+first.w/2, y=first.y+first.h/2;
  world.events.crate={x:(x-188)/0.55,y:(y-334)/0.55,warn:0,age:1};
  const moved=plate();
  assert.deepEqual([moved.w,moved.h],[first.w,first.h]);
  assert.ok(Math.hypot(Math.max(0,moved.x-x,x-moved.x-moved.w),Math.max(0,moved.y-y,y-moved.y-moved.h))>22);
}

// v1.8.0：首次被挡不等于已学。越过开局时限、切换触控、撤离口令读完也不能突然首次弹出。
for (const mode of ['受阻','切换','撤离']) {
  const {world,hud,paint}=scene(375,667);
  world.banner=null;
  world.armBlast(0,0,1600,1,1,'#ff0000');
  if (mode!=='切换') assert.doesNotMatch(paint().text,/圆钮/);
  world.blasts.length=0;
  if (mode==='撤离') { assert.ok(world.deployEvac(0,0)); world.evac!.age=7; }
  else world.time=mode==='切换'?105:45;
  assert.doesNotMatch(paint().text,/圆钮/);
  assert.equal(hud['tutUntil'],0);
  assert.equal(saved.get('ember.skillTut'),undefined);
}
// v1.8.0：在截止前最后一帧才腾出位置，仍能读完十秒。首播窗口不能截短已显示的气泡。
{
  assert.ok(LEVELS.every(level=>level.bossTimes[0]!>=60));
  const {world,hud,paint}=scene(375,667);
  world.banner=null;
  world.time=45-dt;
  assert.match(paint().text,/圆钮/);
  assert.equal(hud['tutUntil'],world.time+10);
  world.time+=9.9;
  assert.match(paint().text,/圆钮/);
  world.time+=0.2;
  assert.doesNotMatch(paint().text,/圆钮/);
}
process.stdout.write('双向踩印 792 帧、地面目标 '+targets.length+' 类与首播截止通过\n');

// 两组红圈取自验收图。独立用圆到实画矩形的最短距离检查，计入外沿，不能漏掉相交的另一只虫。
for (const mirror of [false,true]) {
  if (mirror) toggleJoystickRight();
  for (const [w,h] of views) {
    const { world, paint, hud } = scene(w,h);
    world.time = 124.5;
    activeSkillTutorial(hud,world);
    const circles = w === 844 ? [[556,243],[269,260]] as const : [[149,h-193],[134,h-203],[182,h-191]] as const;
    const drawn = circles.map(([cx,cy]) => {
      const x = mirror ? w-cx : cx;
      const e = world.spawnEnemy(world.enemyDefOf('screamer'),(x-Math.round(w/2))/0.55,(cy-Math.round(h/2))/0.55,1,1);
      e.screamPhase = 'channel';
      e.screamTimer = 0.95;
      return { x, y:cy, radius:e.def.scream!.ringRadius*0.55 };
    });
    const banner = world.banner;
    for (const mode of ['同时','仅教学','仅故事']) {
      world.banner = mode === '仅教学' ? null : banner;
      if (mode === '仅故事') hud['tutSeen'] = true;
      const { ink, text } = paint();
      for (const r of ink.filter(i => i.group.endsWith('教学') || i.group.startsWith('drawRadio'))) {
        for (const c of drawn) {
          const d = Math.hypot(Math.max(0,r.x-c.x,c.x-r.x-r.w),Math.max(0,r.y-c.y,c.y-r.y-r.h));
          assert.ok(d > c.radius,[w,h,r.mark,'盖住预警',text].join('/'));
        }
      }
      assert.ok(!text.includes('水线上') || !text.includes('圆钮'),text);
    }
    const clean = scene(w,h);
    assert.match(clean.paint().text,/烬神趴在水线上/);
    assert.doesNotMatch(clean.paint().text,/圆钮/);
    clean.world.banner = null;
    assert.match(clean.paint().text,mirror ? /左下圆钮/ : /右下圆钮/);

    // v1.8.0：覆盖全部候选，退回仅留指令。读秒、镜头偏移、顿帧与场上对象各自独立。
    const v = scene(w,h,8);
    v.world.time = 124.5;
    const p = v.world.player;
    p.x = 1750;
    v.world.storm.update(0.4,v.world);
    v.world.camera.snap(p.x,0);
    v.world.tracePrints.push({owner:v.boss,x:p.x,y:0,t:0.3,hot:false,hitCooldown:0});
    const second = v.world.spawnEnemy(v.world.enemyDefOf('emberbrood'),2700,0,1,1);
    second.age = 10;
    v.world.deployEvac(0,0);
    v.world.evac!.age = 7;
    v.world.armBlast(p.x,0,1800,1,1,'#ff0000');
    v.world.hitstop = 0.1;
    const { ink, text } = v.paint();
    for (const s of ['脚印会烧起来','立即撤入安全区','撤离进度','还剩 2 位']) assert.ok(text.includes(s),text);
    assert.equal(ink.filter(i => i.mark === 'fill圆13').length,3);
    assert.doesNotMatch(text,/圆钮|摸进车场/);
    v.world.time += 11;
    v.world.blasts.length = 0;
    v.world.banner = null;
    // 仍在撤离时不补播，下一局在开局时间内可以正常教。
    assert.doesNotMatch(v.paint().text,/圆钮/);
    assert.equal(v.hud['tutUntil'],0);
    assert.equal(saved.get('ember.skillTut'),undefined);
    v.hud.reset();
    v.world.evac = null;
    v.world.time = 20;
    assert.match(v.paint().text,/圆钮/);
  }
}
toggleJoystickRight();

// v1.8.0：右侧被预警占满，左侧仅存的气泡会挡主角。撤下教学重排，不能连关主指令也丢掉。
{
  const { world, boss, paint } = scene(375,667,8);
  world.player.x = -180;
  world.player.y = 370;
  world.tracePrints.push({owner:boss,x:0,y:0,t:0.3,hot:false,hitCooldown:0});
  world.banner = null;
  world.armBlast(200,350,120,1,1,'#ff0000');
  const { text } = paint();
  assert.match(text,/脚印会烧起来/);
  assert.doesNotMatch(text,/圆钮/);
  world.player.x = world.player.y = 0;
  assert.match(paint().text,/圆钮/);
}

// v1.8.0：女爵近身开门会把故事从正文搬进署名，两条路径都要只留下当前口令。
{
  const { world, boss, paint } = scene(390,844,10);
  const story = world.banner!.line;
  world.banner!.time = boss.age = 0;
  world.armBlast(0,0,1800,1,1,'#ff0000');
  const before = paint().text;
  assert.ok(before.includes('分清内外圈') && !before.includes(story),before);
  boss.x = 100;
  world.bosses.update(dt,world);
  assert.ok(world.banner!.who.includes(story));
  const duringFrame = paint();
  // v1.8.0：只从实际口令底板取署名，关主血条上也有同名文字。
  assert.equal(battleRadio(world,boss,0)?.withoutStory?.who,'环钥女爵');
  assert.ok(duringFrame.ink.some(i => i.group.startsWith('drawRadio') && i.mark === '字环钥女爵'));
  const during = duringFrame.text;
  assert.ok(during.includes('女爵内圈') && !during.includes(story),during);
  world.blasts.length = 0;
  assert.ok(paint().text.includes(story));
}

// v1.8.0：本机标记读写失败时，本页仍只教一次。已显示后短暂让位不重启读秒。
for (const blocked of [true,false]) {
  storage(blocked);
  const { world, paint } = scene(390,844);
  world.banner = null;
  assert.match(paint().text,/圆钮/);
  world.time += 4;
  world.armBlast(0,0,1800,1,1,'#ff0000');
  assert.doesNotMatch(paint().text,/圆钮/);
  world.time += 4;
  world.blasts.length = 0;
  assert.match(paint().text,/圆钮/);
  world.time += 3;
  assert.doesNotMatch(paint().text,/圆钮/);
  assert.equal(saved.get('ember.skillTut'),blocked ? undefined : '1');
}

// v1.8.0：重击和火雨同源，逐个检查落点。危险消失后不能补播已施放的教学。
{
  const { world, paint } = scene(375,667);
  world.bosses.pendingRain = () => [{ x:0,y:0,t:0.9,r:10 },{ x:0,y:0,t:0.7,r:1200 }];
  assert.doesNotMatch(paint().text,/圆钮|水线上/);
  assert.ok(world.skill.cast(world));
  world.bosses.pendingRain = () => [];
  world.banner = null;
  assert.doesNotMatch(paint().text,/圆钮/);
}
process.stdout.write('战斗避让与回退 '+frames+' 帧通过\n');

// v1.8.0：简报从真实结算入口带走当局快照。首幕混算件数，后四幕分别展示两条路。
function report(w: number,h: number) {
  game.gameOver.open(results.summary);
  game.gameOver.update(2,inputAt(),w,h);
  labels.length = 0;
  game.gameOver.draw(ctx,w,h);
  return labels.map(l => l.text).join('');
}
for (const [level,items,passives] of [[0,1,7],[14,1,7],[14,1,8],[14,5,7]] as const) {
  game.runLevel = level;
  game.startRun();
  const world = game.world;
  Object.assign(world.contract,{id:'fullKit'});
  for (const id in world.player.items) delete world.player.items[id];
  world.addItem('i118');
  world.addItem('i118');
  if (items === 5) for (const id of ['i124','i145','i160','i177']) world.addItem(id);
  Object.assign(world.player.passiveLevels,{power:5,armor:passives-5});
  world.time = 124.5;
  world.bossesKilled = world.level.bosses.length;
  for (const weapon of ['arc','wolf','nova'] as const) world.addWeapon(weapon);
  world.contract.update(world);
  const done = items === 5 || passives === 8;
  assert.equal(world.contract.done,done);
  game.endRun(world);
  world.player.passiveLevels.armor++;
  for (const [w,h] of [...views,[320,568]] as const) {
    const text = report(w,h).replaceAll(' ','');
    assert.match(text,done ? /满编出发.*(达成|已计入对局).*\+100/ : /满编出发未达成/);
    assert.ok(text.includes(level ? `道具${items}/5件或被动${passives}/8级` : '被动和道具3/4件'),text);
  }
}
process.stdout.write('满编出发两套条件与结算快照通过\n');

// v1.8.0：只复用已有的分裂教学，余烬虫接触仍走通用建议。
game.startRun();
game.world.player.invuln = 0;
game.world.hurtPlayer(10000,'contact','焰屑');
game.endRun(game.world);
assert.ok(report(390,844).includes(LEVELS[1]!.tip));
assert.match(report(375,667),/焰魄会裂成三只小虫，边打边走/);
results.summary.lastHurt = { kind:'contact',by:'余烬虫' };
assert.match(report(390,844),/余烬虫贴身咬伤.*拖着走/);
process.stdout.write('焰屑与余烬虫分开给建议通过\n');

const mutation = (game as unknown as {mutation:MutationScreen}).mutation;
for (const [w,h] of [...views,[667,375],[1280,800]] as const) {
  mutation.open(['hoarder','swiftHorde','denseHorde']);
  mutation.update(1,inputAt(),w,h);
  labels.length = 0;
  mutation.draw(ctx,w,h);
  const text = labels.map(l => l.text).join('');
  assert.match(text,/经验折算 ×1.30、经验折算 \+25%.*相乘/);
  assert.equal(text.split('相乘').length,2);
  assert.doesNotMatch(text,/…/);
}
const hoarder = run(0,'survivor',['hoarder']);
assert.equal(hoarder.creditMul * hoarder.difficulty.creditMul,1.625);
const combo = run(0,'survivor',['hoarder','denseHorde']);
assert.equal(combo.creditMul * combo.difficulty.creditMul,(1+0.25+0.4)*1.3);
process.stdout.write('囤积的倍率与卡片全文通过\n');
