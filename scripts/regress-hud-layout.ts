// v1.8.0：以实际画出的底板、正文和图形检查矮屏、镜头偏移、多指操作及边缘标记。
import assert from 'node:assert/strict';
import type { Rect } from '../src/ui/widgets';
import { activeSkillTutorial, skillBubble, HUD, LEVELS, REWARD_BY_ID, applyReward, area, killEnemy, labels, paint, paths, pauseButtonRect, run, skillButtonRect, spawn } from './lib/hud';

function panel(): Rect {
  // v1.8.0：按底板左沿的三像素色带定位，兼容紧凑与多行布局。
  const plate=paths.find((p,i)=>p.op==='fillRect' && p.args[3]!>22 && paths[i+1]?.op==='fillRect'
    && paths[i+1]!.args[2]===3 && [0,1,3].every(k=>p.args[k]===paths[i+1]!.args[k]));
  assert.ok(plate,'矮屏广播底板');
  const [x,y,w,h]=plate.args;
  return {x:x!,y:y!,w:w!,h:h!};
}

const short=[[480,320],[568,320],[740,360],[667,375],[844,390]] as const;
const failures:string[]=[];
function check(name:string,verify:()=>void) {
  try { verify(); }
  catch (e) { failures.push(name); process.stderr.write(name+' '+String(e)+'\n'); }
}

for (const [w,h] of short) {
  for (const type of ['开局','关主','撤离']) check(type+' '+w,()=>{
    const world=run(), hud=new HUD();
    world.announce('避难所呼叫','开局先打小虫，攒经验升级','#fff',4);
    world.banner!.time=2;
    if (type==='关主') spawn(world,0,0,-1500);
    if (type==='撤离') world.deployEvac(0,-1500);
    const line=type==='关主'?'离开虫卵，给自己留条退路':type==='撤离'?'进绿圈，守满 10 秒撤离':'开局先打小虫，攒经验升级';
    for (const delta of [0,32,96,-48]) {
      world.camera.snap(71.1,-32.2);
      world.camera.offsetY=delta?9:0;
      world.player.x=71;
      world.player.y=-32+delta;
      paint(hud,world,w,h);
      const r=panel();
      const hero={x:Math.round(w/2)-18,y:Math.round(h/2+world.camera.offsetY)+delta*0.55-18,w:36,h:36};
      assert.equal(area(r,hero),0,'广播压到本体或脚环 '+delta);
      assert.equal(area(r,skillButtonRect(w,h))+area(r,pauseButtonRect(w,h)),0);
      assert.ok(r.x>=0 && r.x+r.w<=w && r.y>=0 && r.y+r.h<=h-(type==='关主'?64:0));
      assert.ok(labels.some(l=>l.text===line && l.alpha===1 && area(l,r)>0),line);
    }
  });
}

// v1.8.0：窄窗口的长开场白会换成多行，给正文、脚环与右下技能留位。
// v1.8.0：逐关核对开场白，关卡表的原句必须完整放进底板。
const openings: Record<string,string> = {
  l04:'自爆蛹靠近就炸，边退边让武器打', l14:'虫挤成片了，带能打一大片的武器',
  l19:'找绿光的源头，妨愈虫在给别的虫回血', l23:'先找绿光，妨愈虫在给别的虫回血，再打远程',
  l24:'虫一拨接一拨，往空地走',
};
// v1.8.0：逐条核对实际机制与开局口令，避免把经验折算扩大到整笔结算。
for (const [n,rule,tip] of [
  [5,/杂兵血量 \+10%/,/杂兵/],[7,/移速 -5%.*虚化/,/虚化/],
  [15,/经验折算 \+20%/,/经验折算 \+20%/],[18,/零散.*词缀.*×1.6/,/零散.*词缀/],
  [23,/护盾兵.*妨愈虫/,/妨愈虫/],[25,/经验折算 \+50%/,/经验折算 \+50%/],
] as const) {
  const level=LEVELS[n-1]!;
  assert.match(level.rule,rule);
  assert.match(level.tip,tip);
  assert.doesNotMatch(level.sub+level.rule+level.tip,/全远程阵|厚甲|甲厚|幻影绕后|信用点 \+/);
}
assert.doesNotMatch(LEVELS[11]!.story.brief,/爬起|打不死/);
assert.match(LEVELS[12]!.sub,/虚化/);
check('各关开局长句',()=>{
  for (const [i,level] of LEVELS.entries()) {
    const world=run(i), hud=new HUD();
    if (openings[level.id]) assert.equal(level.tip, openings[level.id]);
    const line='信号已接通。'+level.tip+'。';
    world.announce('避难所呼叫','信号已接通。'+level.tip+'。','#fff',5);
    world.banner!.time=3;
    world.player.y=-32;
    for (const w of [320,375,420,568]) {
      paint(hud,world,w,320);
      const r=panel();
      const hero={x:Math.round(w/2)-21,y:160-32*0.55-21,w:42,h:42};
      assert.equal(area(r,hero)+area(r,skillButtonRect(w,320)),0,level.id+' '+w);
      assert.ok(r.x>=0 && r.x+r.w<=w && r.y+r.h<=320);
      assert.ok(labels.filter(l=>l.alpha===1 && area(l,r)>0).map(l=>l.text).join('').includes(line));
    }
  }
});

// 同一颗石，按下、松开、再次按下。技能气泡可以换边，按最终底板计算。
for (const [w,h,x,y,jx,jy] of [[375,667,180,636,160,547],[375,667,215,578,70,465],[667,375,180,108,160,206],[568,320,180,132,160,221],[480,320,190,270,150,196]] as const) {
  check('拾取 '+w,()=>{
    const world=run(), hud=new HUD();
    world.time=8;
    world.skill.state.cooldownLeft=0;
    world.announce('幸存者',world.character.homeLine,world.character.color,4);
    world.banner!.time=1;
    const g=world.pushGem((x-w/2)/0.55,(y-h/2)/0.55,1)!;
    hud.updateGemTut(world,0,1);
    const joy={ox:jx,oy:jy,x:jx,y:jy};
    for (const stick of [joy,null,{...joy,x:jx+54}]) {
      paint(hud,world,w,h,stick);
      const hint=labels.find(l=>l.text==='走过去拾取' && l.alpha>0);
      const skill=labels.find(l=>l.text.includes('按右下圆钮'));
      assert.ok(hint && skill);
      assert.equal(hud['gemTarget'],g);
      assert.equal(hud['gemTutUntil'],18);
      const bubble=skillBubble();
      assert.ok(bubble && area(bubble,skill)>=skill.w*skill.h-0.01);
      const blocks=[panel(),bubble,skillButtonRect(w,h)];
      if (stick) blocks.push({x:jx-56,y:jy-56,w:112,h:112},{x:stick.x-17,y:stick.y-17,w:34,h:34});
      for (const block of blocks) assert.equal(area(hint,block),0);
      assert.ok(hint.x>=0 && hint.x+hint.w<=w && hint.y>=0 && hint.y+hint.h<=h);
    }
  });
}

check('技能气泡左侧仍能放拾取提示',()=>{
  const w=375,h=667;
  const world=run(), hud=new HUD();
  world.time=8;
  world.skill.state.cooldownLeft=0;
  world.banner=null;
  world.pushGem((50-w/2)/0.55,(585-h/2)/0.55,1);
  hud.updateGemTut(world,0,1);
  paint(hud,world,w,h);
  const hint=labels.find(l=>l.text==='走过去拾取');
  const skill=labels.find(l=>l.text.includes('按右下圆钮'));
  assert.ok(hint && skill);
  assert.ok(hint.x+hint.w<=skill.x-14 && Math.abs(hint.y-skill.y)<16);
});

let scans=0;
for (const [w,h] of short) check('双冠 '+w,()=>{
  const world=run(4), hud=new HUD();
  const a=spawn(world,0), b=spawn(world,1);
  for (let k=0;k<120;k++) {
    const angle=k*Math.PI/60;
    a.x=Math.cos(angle)*940;
    a.y=Math.sin(angle)*940;
    b.x=Math.cos(angle)*750;
    b.y=Math.sin(angle)*750;
    // 844 宽时正右的第二位在屏内，扫描时统一放到镜头外。
    if (w>=825) {b.x*=2; b.y*=2;}
    for (const event of [false,true]) {
      world.events.banner=event?{title:'血月潮',sub:'25 秒内虫群倍增 · 宝石掉落 ×2',time:1,duration:3,color:'#fff'}:null;
      paint(hud,world,w,h);
      assert.equal(paths.filter(p=>p.op==='lineTo' && p.args[0]===0 && p.args[1]===-8).length,2,'冠数 '+k);
      const first=labels.find(l=>l.text==='94m');
      const second=labels.find(l=>l.text===(w>=825?'150m':'75m'));
      assert.ok(first && second);
      assert.equal(area(first,second),0);
      for (const tag of [first,second]) {
        assert.equal(area(tag,panel())+area(tag,skillButtonRect(w,h))+area(tag,pauseButtonRect(w,h)),0);
        assert.ok(tag.y+tag.h<h-64);
      }
      scans++;
    }
  }
});

// v1.8.0：旧版可能在还有关主时部署信标。三个重要目标同向时仍保留两个冠和门，牺牲箱子。
check('同向双关主、门和宝箱',()=>{
  const w=run(4);
  spawn(w,0,940,0);
  spawn(w,1,750,0);
  w.deployEvac(1200,0);
  w.spawnChest(1700,0);
  paint(new HUD(),w,480,320);
  const tags=['94m','75m','撤离 120m'].map(text=>{
    const tag=labels.find(l=>l.text===text);
    assert.ok(tag,text);
    return tag;
  });
  for (const tag of tags) {
    for (const other of tags) if (other!==tag) assert.equal(area(tag,other),0);
  }
  assert.ok(!labels.some(l=>l.text==='170m'));
  const arrows=paths.filter((p,i)=>p.op==='rotate' && paths[i+2]?.op==='moveTo' && paths[i+2]!.args[0]===22);
  assert.deepEqual(arrows.map(p=>p.args[0]),[0,0,0]);
});

for (const gate of [false,true]) check('出圈 '+(gate?'门':'双冠'),()=>{
  const w=run(4);
  w.time=105;
  w.player.y=1700;
  w.storm.update(0.4,w);
  w.camera.snap(0,1700);
  if (gate) w.deployEvac(0,500);
  else { spawn(w,0,0,600); spawn(w,1,0,800); }
  paint(new HUD(),w,844,390);
  const warning=labels.filter(l=>l.text.includes('安全区'));
  assert.ok(warning.length>=2);
  for (const text of gate?['撤离 120m']:['110m','90m']) {
    const tag=labels.find(l=>l.text===text)!;
    assert.ok(tag,text);
    const mark={x:tag.x-6,y:tag.y-44,w:tag.w+12,h:tag.h+44};
    for (const line of warning) assert.equal(area(mark,line),0);
  }
});
// v1.8.0：普通广播来自开局与波次、出身、章节、挑战、协同、试用与换装、基地效果、保命、关主和撤离。
// 关主指令、实时招式、撤离口令也走同一底板。按绘制路径取皇冠或门框、箭头朝向和距离文字。
function marker(text: string, index: number, angle: number): Rect[] {
  const starts=paths.filter((p,i)=>p.op==='translate' && paths[i+2]?.op==='arc' && paths[i+2]?.args[2]===13);
  const start=starts[index];
  const whole=labels.find(l=>l.text===text && l.alpha>0);
  const split=!whole && text.startsWith('撤离 ');
  const label=split?labels.find(l=>l.text===text.slice('撤离 '.length) && l.alpha>0):whole;
  const prefix=split?labels.find(l=>l.text==='撤离' && l.alpha>0):null;
  if (split) assert.ok(prefix && label && prefix.h>=12 && area(prefix,label)===0);
  assert.ok(start && label && label.h>=12,'缺少标记或距离 '+text);
  const [x,y]=start.args;
  const path=paths.slice(paths.indexOf(start),starts[index+1]?paths.indexOf(starts[index+1]!):paths.length);
  const end=text.startsWith('撤离')?[7,8]:[0,-8];
  assert.ok(path.some(p=>p.op==='lineTo' && p.args[0]===end[0] && p.args[1]===end[1]),'缺冠或门框 '+text);
  const arrow=path.find((p,i)=>p.op==='rotate' && path[i+2]?.op==='moveTo' && path[i+2]?.args[0]===22);
  assert.ok(arrow && Math.cos(arrow.args[0]!-angle)>0.9999,'箭头方向 '+text);
  const cos=Math.cos(arrow.args[0]!),sin=Math.sin(arrow.args[0]!);
  const xs=[22*cos,14*cos+5*sin,14*cos-5*sin],ys=[22*sin,14*sin+5*cos,14*sin-5*cos];
  return [{x:x!-13,y:y!-13,w:26,h:26}, label,...(prefix?[prefix]:[]),
    {x:x!+Math.min(...xs),y:y!+Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)}];
}

function protectedAreas(w: number,h: number,dy=0,dx=0): Rect[] {
  const zoom=Math.max(0.55,Math.min(w/720,h/720,1));
  const guard=Math.ceil(32*zoom+3);
  const hero={x:Math.round(w/2)+dx*zoom-guard,y:Math.round(h/2)+dy*zoom-guard,w:2*guard,h:2*guard};
  const warning=labels.filter(l=>l.text.includes('立即撤入安全区') || l.text.includes('每秒烬烧'));
  assert.ok(warning.some(l=>l.text.includes('立即撤入安全区')) && warning.some(l=>l.text.includes('每秒烬烧')));
  const width=Math.max(...warning.map(l=>l.w+(l.text.includes('立即撤入')?24:0)));
  const protectedRects=[hero,skillButtonRect(w,h),pauseButtonRect(w,h),...warning,{x:(w-width)/2,y:h*0.3-19,w:width,h:51}];
  const progress=paths.find(p=>p.op==='fillRect' && p.args[3]===36 && p.args[2]!>250);
  if (labels.some(l=>l.text==='撤离进度')) assert.ok(progress);
  if (progress) {
    const [x,y,width,height]=progress.args;
    protectedRects.push({x:x!,y:y!,w:width!,h:height!});
  }
  const bar=labels.filter(l=>l.text.includes('还剩') || l.text==='BOSS' || l.text==='100%');
  return [...protectedRects,...bar];
}

function separate(w: number,h: number,parts: Rect[],blocks: Rect[],name: string) {
  for (const r of parts) {
    assert.ok(r.x>=0 && r.y>=0 && r.x+r.w<=w && r.y+r.h<=h,name+' 出屏');
    for (const b of blocks) assert.equal(area(r,b),0,name+' 遮挡 '+JSON.stringify([r,b]));
  }
}

function outside(time: number) {
  const world=run(4);
  world.time=time;
  world.player.y=-1700;
  world.storm.update(0.4,world);
  world.camera.snap(0,-1700);
  assert.equal(world.storm.warn,1);
  return world;
}

for (const w of [568,480,375,320]) check('出圈接挑战 '+w,()=>{
  for (const id of ['Q6','Q1','Q2','Q3','Q4','Q5']) {
    const world=outside(130);
    spawn(world,0,0,-760).age=70;
    spawn(world,1,0,-950).age=10;
    applyReward(REWARD_BY_ID.get(id)!,world);
    world.banner!.time=3;
    for (const dy of [0,-32,32,96]) {
      world.player.y=-1700+dy;
      paint(new HUD(),world,w,320);
      // v1.8.0：挑战仍使用规则表原值，进入广播后和卡面统一称关主。
      const r=panel(),line=world.banner!.line;
      const body=labels.filter(l=>l.alpha===1 && area(l,r)>0);
      assert.ok(body.map(l=>l.text).join('').includes(line),line);
      const blocks=protectedAreas(w,320,dy);
      separate(w,320,[r,...body],blocks,id+' 广播');
      const a=marker(Math.round((940-dy)/10)+'m',0,Math.PI/2);
      separate(w,320,a,[r,...blocks],id+' 第一冠');
      separate(w,320,marker(Math.round((750-dy)/10)+'m',1,Math.PI/2),[r,...blocks,...a],id+' 第二冠');
    }
  }
});

check('出身、摇杆、技能与拾取同屏',()=>{
  const w=375,h=320;
  const world=run(),hud=new HUD();
  world.time=8;
  world.skill.state.cooldownLeft=0;
  world.pushGem(-260,-63,1);
  hud.updateGemTut(world,0,1);
  world.announce('幸存者',world.character.homeLine,world.character.color,4);
  world.banner!.time=1;
  for (const x of [75,129,21]) {
    paint(hud,world,w,h,{ox:75,oy:230,x,y:230});
    const body=labels.find(l=>l.text===world.character.homeLine && l.alpha===1);
    const hint=labels.find(l=>l.text==='走过去拾取');
    const skill=labels.find(l=>l.text.includes('按右下圆钮'));
    assert.ok(body && hint && skill);
    const bubble=skillBubble();
    assert.ok(bubble && area(bubble,skill)>=skill.w*skill.h-0.01);
    const blocks=[bubble,
      {x:19,y:174,w:112,h:112},{x:x-17,y:213,w:34,h:34},{x:167,y:139,w:42,h:42}];
    separate(w,h,[panel(),body],blocks,'出身');
    separate(w,h,[hint],[panel(),...blocks],'拾取');
  }
});

// v1.8.0：同向双冠、仅有门、旧版尚有关主时提前出门，三条路径都保留危险警报、广播和进度。
let crowded=0;
for (const [w,h] of [[320,320],[320,350],[360,320],[375,320],[480,320],[568,320],[844,390]] as const) {
  for (const mode of ['双冠','撤离','冠和门']) check(mode+' 出圈 '+w+'×'+h,()=>{
    const world=outside(120),hud=new HUD();
    const a=mode==='双冠'?spawn(world,0,0,-760):null;
    if (a) a.age=60;
    else assert.ok(world.deployEvac(0,0));
    const b=mode==='撤离'?null:spawn(world,1,0,-950);
    const line=b?'往两侧躲，避开烬王的冲锋':'进绿圈，守满 10 秒撤离';
    for (let k=0;k<24;k++) {
      const angle=Math.PI/2+k*Math.PI/12;
      const dist=w>=825?1500:750;
      if (a) {
        a.x=940*Math.cos(angle);
        a.y=-1700+940*Math.sin(angle);
      } else {
        // 信标固定在圆心，玩家绕着它移动，始终位于烬环外。
        world.player.x=-1700*Math.cos(angle);
        world.player.y=-1700*Math.sin(angle);
        world.camera.snap(world.player.x,world.player.y);
      }
      if (b) { b.x=world.player.x+dist*Math.cos(angle); b.y=world.player.y+dist*Math.sin(angle); }
      paint(hud,world,w,h);
      const r=panel();
      const body=labels.find(l=>l.text===line && l.alpha===1);
      assert.ok(body && area(body,r)>0,line);
      const blocks=protectedAreas(w,h);
      separate(w,h,[r],blocks,'广播');
      blocks.push(r,body);
      if (b) {
        const parts=marker(dist/10+'m',mode==='双冠'?1:0,angle);
        separate(w,h,parts,blocks,'75m 关主');
        blocks.push(...parts);
      }
      separate(w,h,marker(mode==='双冠'?'94m':'撤离 170m',mode==='冠和门'?1:0,angle),blocks,'关主或门');
      crowded++;
    }
  });
}
// v1.8.0：镜头追赶时，挑战可能占据左侧。沿斜边排列双冠，或在窄缝里把门牌分成两行。
check('镜头偏移和单挑契',()=>{
  for (const gate of [false,true]) {
    const world=outside(130);
    const angle=gate?0:3*Math.PI/8;
    const dx=gate?0:48,dy=gate?0:50;
    world.player.x+=dx;
    world.player.y+=dy;
    if (gate) assert.ok(world.deployEvac(0,0));
    for (const [i,d] of (gate?[940]:[940,750]).entries()) {
      spawn(world,i,d*Math.cos(angle),-1700+d*Math.sin(angle)).age=10;
    }
    applyReward(REWARD_BY_ID.get('Q6')!,world);
    world.banner!.time=3;
    paint(new HUD(),world,320,320);
    const r=panel(),blocks=protectedAreas(320,320,dy,dx);
    separate(320,320,[r],blocks,'单挑契');
    const dist=(d:number)=>Math.round(Math.hypot(d*Math.cos(angle)-dx,d*Math.sin(angle)-dy)/10)+'m';
    const first=marker(dist(940),0,angle);
    separate(320,320,first,[r,...blocks],'首冠');
    separate(320,320,gate?marker('撤离 170m',1,Math.PI/2):marker(dist(750),1,angle),[r,...first,...blocks],'第二标记');
  }
});

// v1.8.0：出圈时首招、击破、方向、即时口令与进度同时出现，实测文字与整块底板都要避让。
for (const [w,h] of [[320,320],[320,568],[375,667],[390,844],[844,390],[1280,800]] as const) {
  check('受保护广播 '+w+'×'+h,()=>{
    const world=run(24), hud=new HUD();
    world.time=120;
    activeSkillTutorial(hud,world);
    world.player.y=-1700;
    world.storm.update(0.4,world);
    world.camera.snap(0,-1700);
    world.skill.state.cooldownLeft=0;
    const old=spawn(world,0,0,-200);
    const jaw=spawn(world,1,0,-200);
    killEnemy(world,old);
    for (const stage of ['首招','击破','撤离']) {
      if (stage==='击破') killEnemy(world,jaw);
      if (stage==='撤离') { world['updateBanner'](2.5); world.evac!.age=2.5; }
      paint(hud,world,w,h);
      const r=panel(),blocks=protectedAreas(w,h);
      if (stage==='首招') {
        const hint=labels.find(l=>l.text.includes('按右下圆钮'));
        assert.ok(hint);
        const bubble=skillBubble();
        assert.ok(bubble && area(bubble,hint)>=hint.w*hint.h-0.01);
        blocks.push(bubble);
      }
      const body=labels.filter(l=>l.alpha===1 && area(l,r)>0);
      const text=body.map(l=>l.text).join('');
      for (const message of stage==='首招'?['守住轴心或跑出颚尖','秤腹仲裁者已击破','快离开剪颚合拢的地方']
        :stage==='击破'?['关主已清','铰冠帝蠊已击破','进绿圈，守满 10 秒撤离']:['撤离信标已开启','进绿圈，守满 10 秒撤离']) {
        assert.ok(text.includes(message),message+' '+text);
      }
      separate(w,h,[r,...body],blocks,stage);
      separate(w,h,marker(stage==='首招'?'150m':'撤离 150m',0,Math.PI/2),[r,...blocks],stage);
    }
  });
}

check('镜头追赶时撤离口令不能压进度',()=>{
  const world=outside(120);
  assert.ok(world.deployEvac(0,0));
  world.camera.snap(0,-1772);
  paint(new HUD(),world,320,320);
  const r=panel(),blocks=protectedAreas(320,320,72);
  assert.ok(labels.some(l=>l.text==='进绿圈，守满 10 秒撤离' && area(l,r)>0));
  separate(320,320,[r],blocks,'撤离口令');
  separate(320,320,marker('撤离 170m',0,Math.PI/2),[r,...blocks],'门牌');
});

// v1.8.0：同一帧先核实广播全文，再按镜头投影校验每个标记。距离始终从玩家起算。
function navigation(gate: boolean, id='survivor', bx=0, by=-810, gx=0, gy=-1000) {
  const world=run(gate?24:4,id);
  world.time=130;
  world.player.y=-1750;
  world.camera.snap(0,-1750);
  world.storm.update(0.4,world);
  assert.equal(world.storm.warn,1);
  spawn(world,0,bx,by).age=70;
  if (gate) {
    // 兼容帝蠊先死的旧版，也覆盖合并战斗改动后由界面单独模拟提前出门的情形。
    const emperor=spawn(world,1,gx,gy);
    emperor.age=10;
    killEnemy(world,emperor);
    if (!world.evac) assert.ok(world.deployEvac(gx,gy));
    assert.equal(world.evac!.y,gy);
    // v1.8.0：先过击破保护期，再让单挑契成为当前广播。
    world['updateBanner'](4);
  } else spawn(world,1,0,-1000).age=10;
  applyReward(REWARD_BY_ID.get('Q6')!,world);
  assert.match(world.banner!.line,/单挑契/);
  world.banner!.time=3;
  return world;
}

let frames=0;
function verifyNavigation(hud: InstanceType<typeof HUD>,world: ReturnType<typeof run>,h: number,joy: Parameters<typeof paint>[4]=null,metres=[94,75]) {
  const w=320,cam=world.camera;
  paint(hud,world,w,h,joy);
  const dx=world.player.x-Math.round(cam.x),dy=world.player.y-Math.round(cam.y);
  const r=panel(),blocks=protectedAreas(w,h,dy,dx);
  blocks[0]!.x+=Math.round(cam.offsetX);
  blocks[0]!.y+=Math.round(cam.offsetY);
  const body=labels.filter(l=>l.alpha===1 && area(l,r)>0);
  assert.ok(body.map(l=>l.text).join('').includes(world.banner!.line),'单挑契全文');
  separate(w,h,[r,...body],blocks,'单挑契');
  blocks.push(r,...body);
  if (joy) blocks.push({x:joy.x-17,y:joy.y-17,w:34,h:34});
  const starts=paths.filter((p,i)=>p.op==='translate' && paths[i+2]?.op==='arc' && paths[i+2]?.args[2]===13);
  assert.equal(starts.length,2,'只绘制一次双冠或冠和门');
  const targets=world.enemies.filter(e=>e.def.isBoss && !e.dead).map(e=>({x:e.x,y:e.y}));
  if (world.evac) targets.push(world.evac);
  assert.equal(targets.length,2);
  for (const [i,target] of targets.entries()) {
    const x=Math.round(cam.offsetX)+(target.x-Math.round(cam.x))*world.viewZoom;
    const y=Math.round(cam.offsetY)+(target.y-Math.round(cam.y))*world.viewZoom;
    const dist=Math.round(Math.hypot(target.x,target.y+1750)/10);
    assert.equal(dist,metres[i]);
    const name=(world.evac && i===1?'撤离 ':'')+dist+'m';
    const parts=marker(name,i,Math.atan2(y,x));
    separate(w,h,parts,blocks,name);
    blocks.push(...parts);
  }
  frames++;
}

// v1.8.0：移动、牵引或推挤、闪现与冲锋最终都改变玩家和镜头的相对位置。覆盖技能先于模拟的那帧和镜头追赶。
const offsets=[[128,74],[104,60],[86,49],[70,40],[57,33]] as const;
for (const [dx,dy] of offsets) check('双冠追赶 '+dx+','+dy,()=>{
  const world=navigation(false);
  world.camera.snap(-dx,-1750-dy);
  verifyNavigation(new HUD(),world,320);
});
const held={ox:75,oy:300,x:75,y:300};
check('帝蠊先死后按住、松开摇杆',()=>{
  const world=navigation(true),hud=new HUD();
  for (const joy of [null,held,null,held,{...held,x:97,y:258},null]) verifyNavigation(hud,world,350,joy);
});
// v1.8.0：摇杆头隔开左侧空位时，第一枚冠也要收紧留白，给斜向的三位数门牌留位置。
for (const [dx,dy,bx,by,gx,gy,ox,oy,x,y,dist] of [
  [-107,62,0,-10,0,-490,25,213,48,200,174],
  [-92,77,0,-10,0,-490,8,207,37,192,174],
  [-69,73,0,-10,0,-490,28,209,52,188,174],
  [-69,35,735,-1163,440,-569,33,201,83,186,94],
  [-117,58,234,-3474,86,-493,2,213,31,191,174],
  [-77,42,202,-22,-436,-568,27,205,49,183,174],
  [180,3,0,-810,0,-490,9,221,28,218,94],
] as const) check('长门牌、摇杆拖动 '+dx+','+dy,()=>{
  const world=navigation(true,'survivor',bx,by,gx,gy);
  world.camera.snap(-dx,-1750-dy);
  verifyNavigation(new HUD(),world,320,{ox,oy,x,y},[dist,126]);
});
for (const id of ['scout','knight']) for (const gate of [false,true]) check(id+(gate?' 冠和门':' 双冠'),()=>{
  for (let k=0;k<12;k++) {
    const world=navigation(gate,id),hud=new HUD(),p=world.player;
    p.facing.x=Math.cos(k*Math.PI/6);
    p.facing.y=Math.sin(k*Math.PI/6);
    p.x-=p.facing.x*world.character.skill.power;
    p.y-=p.facing.y*world.character.skill.power;
    world.camera.snap(p.x,p.y);
    world.skill.state.cooldownLeft=0;
    assert.ok(world.skill.cast(world));
    assert.ok(Math.hypot(p.x,p.y+1750)<0.001);
    for (const joy of [null,held,{...held,x:103,y:260},null,held,null]) {
      verifyNavigation(hud,world,320,joy);
      world.camera.follow(p.x,p.y,1/60);
    }
    world.camera.offsetX=-9;
    world.camera.offsetY=7;
    verifyNavigation(hud,world,350,held);
  }
});

assert.deepEqual(failures,[]);
process.stdout.write('战斗布局通过，15 组广播、100 组开场白、5 组摇杆、'+scans+' 组双冠、2 组烬烧警报、96 组挑战、出身教学、'+crowded+' 组出圈标记、3 组镜头追赶、'+frames+' 帧导航\n');
