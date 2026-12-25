// v1.8.0：以本帧活机关为准。普通插播任意替换，关主换位、顿帧和同步撤场都不能留下旧口令。
import assert from 'node:assert/strict';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import { activeSkillTutorial, HUD, killEnemy, labels, paint, run, saved, spawn } from './lib/hud';
type Battle = ReturnType<typeof run>;
type Boss = ReturnType<typeof spawn>;
const arrivals = [
  '离开虫卵','躲开齐射','先打虫卵','躲开砸地的红圈','避开烬王的冲锋','快出红圈','墙要升起来了','别被吸过去',
  '脚印会烧起来','挡板的影子','金圈','绕开蛛丝','按顺序踩印','弹环的空隙','踩「免」字','剪颚合拢',
];
const cases: [number,number,string,(w:Battle,b:Boss)=>void][]=[
  [1,0,'离开虫卵',(w,b)=>{w.eggs.push({owner:b,x:0,y:0,time:0.6,maxTime:0.8,dead:false});}],
  [3,0,'踩掉脚边的卵',(w,b)=>{w.eggs.push({owner:b,x:0,y:0,time:0.6,maxTime:0.8,dead:false});}],
  [4,0,'躲开砸地的红圈',(_,b)=>{b.age=4.2;}],
  [7,0,'墙要升起来了',(w,b)=>{w.foldWalls.push({owner:b,x1:0,x2:5,y1:1,y2:5,thickness:2,state:0,t:0,life:2});}],
  [9,0,'脚印会烧起来',(w,b)=>{w.tracePrints.push({owner:b,x:2,y:4,t:0.3,hot:false,hitCooldown:0});}],
  [10,1,'站到板影里',(w,b)=>{w.exposure={owner:b,t:2,tick:0,left:1,angle:0};}],
  [11,0,'女爵外圈',(w,b)=>{w.stormGate={owner:b,t:2.4,side:1,width:1,angle:0,innerRadius:125,outerRadius:250};}],
  [12,0,'绕开蛛丝',(w,b)=>{w.weftLines.push({owner:b,x1:0,x2:20,y1:0,y2:10,window:2,life:2,hooked:false,freeEnd:0});}],
  [12,0,'快去碰白线头',(w,b)=>{w.weftHook={left:1,line:{owner:b,x1:0,x2:20,y1:0,y2:10,window:2,life:2,hooked:true,freeEnd:0}};}],
  [13,0,'踩印顺序：叉 → 点 → 杠',(w,b)=>{w.sealPuzzle={owner:b,order:[2,0,1],progress:1,left:1};}],
  [16,0,'少走',(w,b)=>{w.duty={owner:b,allow:40,walked:30,lastX:0,lastY:0,left:1};}],
  [25,1,'守住轴心或跑出颚尖',(w,b)=>{w.jaws.push({owner:b,axis:0,cx:0,cy:0,spread:1,spread0:1,len:98,state:0,t:0,hit:false});}],
  [25,1,'守住轴心或跑出颚尖',(w,b)=>{w.jaws.push({owner:b,axis:0,cx:0,cy:0,spread:0,spread0:1,len:98,state:1,t:1,hit:false});}],
  [5,1,'冲锋',(_,b)=>{b.dashPhase='windup';}],
  [6,0,'红圈',w=>{for(let i=0;i<65;i++) w.bosses.update(1/60,w);}],
];
const sources=['遗物军械柜','试射票','幸存者','成就','连杀','避难所呼叫','挑战','构筑协同','关主登场'];
let checks=0;
function interrupt(w:Battle,expected:string[],hud=new HUD()) {
  for (const who of sources) {
    w.banner=null;
    w.announce(who,'普通插播','#fff',4,'提示',undefined,who==='关主登场'?'arrival':undefined);
    w.banner!.time=1;
    w.hitstop=0.1;
    w.update(1/60,{x:0,y:0});
    w.combo=99; w.comboTimer=3;
    w.links.witness('test','联动提示');
    for (const [width,height] of [[320,320],[390,844],[667,375]] as const) {
      paint(hud,w,width,height);
      const text=labels.filter(l=>l.alpha>0).map(l=>l.text).join('');
      for (const line of expected) assert.ok(text.includes(line),[who,width,line,text].join(' '));
      assert.ok(!text.includes('普通插播') && !text.includes('联动提示'));
      checks++;
    }
  }
}
// 逐一覆盖所有关主的首招动作句，包含替代当前关主登场的普通横幅。
for (const [i,[level,index]] of ([[1,0],[2,0],[3,0],[4,0],[5,1],[6,0],[7,0],[8,0],[9,0],[10,1],[11,0],[12,0],[13,0],[15,1],[16,0],[25,1]] as const).entries()) {
  const w=run(level-1);
  spawn(w,index,120);
  interrupt(w,[arrivals[i]!]);
}
for (const [level,index,line,activate] of cases) {
  const w=run(level-1), boss=spawn(w,index,120);
  boss.age=18;
  activate(w,boss);
  interrupt(w,[line]);
}
// 同关组合和强制同屏。后来的关主、击破的结果不能把仍在生效的另一条指令挤走。
for (const [stage,first,second] of [[20,10,16],[25,16,25],[15,13,11]] as const) {
  saved.delete('ember.skillTut');
  const w=run(stage-1), hud=new HUD();
  w.skill.state.cooldownLeft=0;
  const pair=[first,second].map((level,i)=>{
    const [,,line,activate]=cases.find(row=>row[0]===level)!;
    const owner=stage===15 && i===1?w.spawnEnemy(w.enemyDefOf('keyduchess'),150,0,1,1):spawn(w,i,140);
    owner.age=20;
    activate(w,owner);
    return {owner,line};
  });
  interrupt(w,pair.map(p=>p.line),hud);
  killEnemy(w,pair[1]!.owner);
  const text=paint(hud,w);
  assert.ok(text.includes(pair[0]!.line) && text.includes('已击破') && !text.includes(pair[1]!.line),text);
}
// v1.8.0：首招故事、步税和剪颚同屏，矮屏还要留出警报、教程和军械柜。
{
  saved.delete('ember.skillTut');
  const w=run(24,'survivor',[],{...emptyBaseLevels(),F9:1}), hud=new HUD();
  w.player.x=70; w['updatePickups'](1/60);
  w.time=120; w.player.y=-1700; w.camera.snap(70,-1700);
  activeSkillTutorial(hud,w);
  w.storm.update(0.4,w); w.skill.state.cooldownLeft=0;
  const first=spawn(w,0,180,-1700), second=spawn(w,1,190,-1700);
  w.mintSeals.push({owner:first,x:180,y:-1700,used:false});
  for (const [level,boss] of [[16,first],[25,second]] as const) cases.find(row=>row[0]===level)![3](w,boss);
  for (const [width,height] of [[320,320],[390,844],[667,375]] as const) {
    const text=paint(hud,w,width,height).replaceAll('|','');
    for (const line of ['少走几步','消掉步数','守住轴心或跑出颚尖','立即撤入安全区','可用','军械柜']) assert.ok(text.includes(line),text);
    // v1.8.0：小屏圈边横贯教学行，必须保留双口令。圈边退远后再核对完整教学。
    w.storm.radius=1000;
    assert.match(paint(hud,w,width,height),/按右下圆钮/);
    w.storm.update(0,w);
  }
}
// 完成、超时、死亡三条出口，含未到期的顺序横幅和首招大字。
for (const end of ['完成','超时','死亡']) for (const stage of [13,15]) {
  const w=run(stage-1), b=spawn(w,0,180), hud=new HUD();
  w.bosses.update(1/60,w);
  assert.match(paint(hud,w),/踩印顺序/);
  const puzzle=w.sealPuzzle!;
  if (end==='死亡') killEnemy(w,b);
  else {
    if (end==='超时') puzzle.left=0.001;
    else {
      puzzle.progress=puzzle.order.length-1;
      const spot=w.sealSpots.find(s=>s.glyph===puzzle.order.at(-1))!;
      w.player.x=spot.x; w.player.y=spot.y;
    }
    w.spawner.update=()=>{};
    w.update(1/60,{x:0,y:0});
  }
  assert.ok(!w.sealPuzzle,end);
  assert.doesNotMatch(paint(hud,w),/踩印顺序|按顺序踩印/);
}
process.stdout.write('即时指令与 '+sources.length+' 种插播组合 '+checks+' 帧、双机关、完成、超时、死亡通过\n');
