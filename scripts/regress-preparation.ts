// v1.8.0：用真实入口和画笔检查出发前五页，包含键鼠、触摸、窄屏和读写失败。
import assert from 'node:assert/strict';
import type { Input, PointerPoint } from '../src/systems/Input';
import type { Rect } from '../src/ui/widgets';
import type { TitleScreen } from '../src/ui/TitleScreen';
import type { LevelScreen } from '../src/ui/LevelScreen';
import type { MutationScreen } from '../src/ui/MutationScreen';
import type { BaseScreen } from '../src/ui/BaseScreen';
import { area, ctx, labels, paths, saved, sizes, storage, LEVELS, CHARACTERS, CharacterScreen } from './lib/hud';
import { game, resize } from './lib/shell';

const { title, levelScreen: level, base, mutation } = game as unknown as {
  title: TitleScreen; levelScreen: LevelScreen; base: BaseScreen; mutation: MutationScreen;
};
const key = 'ember-swarm.records.v1';
const views = [...sizes,[320,320],[568,320],[640,320],[360,480]] as const;
const center = (r: Rect) => ({ x:r.x+r.w/2, y:r.y+r.h/2 });
function input(click?: PointerPoint, code?: string, dragDY=0, dragStart=click): Input {
  return { mouse:dragStart ?? {x:-1,y:-1}, dragStart, dragDY, wheelY:0, showKeyHints:false,
    pressedAny:(...keys:string[])=>!!code && keys.includes(code), clearClicks() {}, cancelPendingTouch() {}, cancelTap() {},
    consumeClick() { const c=click; click=undefined; return c ?? null; },
  } as unknown as Input;
}
function paint(draw:()=>void) {
  labels.length=0;
  draw();
  return labels.filter(l=>l.alpha>0).map(l=>l.text).join('|');
}
function separate(w:number,h:number,rects:Rect[]) {
  for (const [i,r] of rects.entries()) {
    assert.ok(r.x>=0 && r.y>=0 && r.x+r.w<=w+0.01 && r.y+r.h<=h+0.01,JSON.stringify([w,h,r]));
    for (const q of rects.slice(i+1)) assert.equal(area(r,q),0,JSON.stringify([w,h,r,q]));
  }
}
function step(click?:PointerPoint, code?:string) {
  const fake=input(click,code);
  const {consumeClick,pressedAny}=game.input;
  game.input.consumeClick=fake.consumeClick;
  game.input.pressedAny=fake.pressedAny;
  try { game.update(1); } finally { Object.assign(game.input,{consumeClick,pressedAny}); }
  return paint(()=>game.draw(0));
}
const first=game.records;
const records={...first, runs:1, credits:140, achievements:{firstRun:1}};
const drawTitle=(w:number,h:number,rec=first)=>paint(()=>title.draw(ctx,w,h,rec));
const report=(s:string)=>process.stdout.write(s+'\n');

for (const [w,h] of views) {
  title.update(2,input(),w,h,first);
  drawTitle(w,h);
  const prompts=['左半屏拖动移动 · 武器自动攻击','打倒关主，进绿圈守满 10 秒就能撤离','右下技能亮了就按'];
  const lines=prompts.map(t=>labels.find(l=>l.text===t)!);
  assert.ok(lines.every(l=>l && l.y+l.h<title['primary'].y),w+' 首局指引');
  assert.ok(labels.some(l=>l.text==='立即开战'));
  assert.equal(title['baseRect'],null);
  separate(w,h,[...lines,title['primary'],...title['subs'],title['helpRect']]);
  title.update(1,input(center(title['helpRect'])),w,h,first);
  title.update(1,input(),w,h,first);
  assert.match(drawTitle(w,h),/关闭/);
  const close=title['closeRect'];
  assert.deepEqual([close.w,close.h],[44,44]);
  separate(w,h,[close]);
  if (h<=390) {
    title.update(1,input(undefined,undefined,-900,{x:w-80,y:130}),w,h,first);
    drawTitle(w,h);
    assert.ok(title['helpScroll']>0 && labels.some(l=>l.text.includes('回血宝箱') && l.y+l.h<h));
  }
  title.update(1,input(center(close)),w,h,first);
  assert.ok(!title['showHelp']);
  title.update(1,input(),w,h,records);
  assert.match(drawTitle(w,h,records),/出发前准备.*改装/);
  const baseRect=title['baseRect']!;
  assert.ok(baseRect.w>=44 && baseRect.h>=44);
  separate(w,h,[baseRect,title['primary'],...title['subs'],title['helpRect'],...labels.filter(l=>['140','信用点'].includes(l.text))]);
}
assert.doesNotMatch(drawTitle(390,844,{...records,credits:99}),/改装/);
assert.doesNotMatch(drawTitle(390,844,{...records,base:Object.fromEntries(Object.keys(first.base).map(k=>[k,99])) as typeof first.base}),/改装/);
report('S4-1 首局三行、说明滚动与关闭通过');

// v1.8.0：同一个存档对象的更新和绘制共用改装查询，换档即使余额没变也要重算。
let reads=0;
const counted={...records,credits:99,base:new Proxy(records.base,{
  get(o,k){reads++;return Reflect.get(o,k);},
})};
title.update(1,input(),390,844,counted);
const once=reads;
assert.ok(once>0);
drawTitle(390,844,counted);
title.update(1,input(),375,667,counted);
assert.equal(reads,once,'标题每次换档只查一次');
assert.match(drawTitle(390,844,records),/改装/);

const progress=Object.fromEntries(LEVELS.map((l,i)=>[l.id,i===1?1:3]));
const choose=(code?:string,r?:Rect)=>level.update(1,input(r && center(r),code),390,844);
for (const code of ['ArrowDown','PageDown','Tab']) {
  level.open(0,{});
  choose(code);
  assert.ok(level['selected']>0);
  for (const enter of ['Enter','NumpadEnter','Space']) assert.equal(choose(enter),null);
  assert.equal(choose(undefined,level['startRect']!),null);
  assert.match(paint(()=>level.draw(ctx,390,844)),/通关「.*」后解锁/);
  assert.ok(labels.some(l=>l.text.endsWith('后解锁') && area(l,level['startRect']!)>0));
}
level.open(0,progress);
choose('ArrowRight');
assert.equal(level['tier'],2,'噩梦不能再往右升');
choose('ArrowDown');
assert.equal(level['tier'],1);
choose('ArrowUp');
assert.equal(level['tier'],2);
choose('ArrowLeft');
choose(undefined,level['rows'][0]);
assert.equal(level['tier'],1);
choose('PageDown');
assert.equal(level['tier'],1);
choose('PageUp');
assert.equal(level['tier'],1);
assert.deepEqual(choose('Enter'),choose(undefined,level['startRect']!));
level.open(0,{});
choose();
assert.match(paint(()=>level.draw(ctx,390,844)),/已过 0 \/ 3 档/);

// v1.8.0：三处历史误触坐标、裁剪边界与详情起手越界，最后一排也必须能点。
for (const [w,h] of views) {
  const s=new CharacterScreen();
  s.open('survivor',LEVELS[0]!);
  const update=(i:Input)=>s.update(1,i,w,h);
  update(input());
  const text=paint(()=>s.draw(ctx,w,h));
  if (w===390 && h===844) assert.match(text,/上推看其余主角 · 20 位.*回老家 · 开局送普通道具/);
  const d=s['detailRect'];
  update(input(undefined,undefined,-160,{x:d.x+30,y:d.y+40}));
  assert.equal(s['scroll'],0,'从详情起手');
  update(input({x:d.x+30,y:d.y+40}));
  if (w<=390 && h>=568) update(input({x:55,y:w===390?506:w===375?291:225}));
  const top=s['gridTop'], x=s['cells'][0]!.x+10;
  update(input({x,y:top+s['gridH']}));
  assert.equal(s.selected,'survivor');
  update(input(undefined,undefined,-5000,{x,y:top+10}));
  assert.equal(s['scroll'],Math.max(0,s['contentH']-s['gridH']));
  update(input({x,y:top-1}));
  assert.equal(s.selected,'survivor');
  update(input(center(s['cells'].at(-1)!)));
  assert.equal(s.selected,CHARACTERS.at(-1)!.id);
}
// v1.8.0：无本幕普通赠品或去外地时都不能承诺赠品。
const hero=new CharacterScreen();
hero.open('survivor',LEVELS[0]!);
hero.update(1,input(),390,844);
hero['hasGift']=false;
assert.doesNotMatch(paint(()=>hero.draw(ctx,390,844)),/开局送/);
hero.open('survivor',LEVELS[5]!);
hero.update(1,input(),390,844);
assert.doesNotMatch(paint(()=>hero.draw(ctx,390,844)),/回老家|开局送/);
const inside=center(hero['cells'][1]!);
hero.update(1,input({...inside,bounds:{min:inside,max:{x:inside.x,y:490}}}),390,844);
assert.equal(hero.selected,'survivor');
hero.update(1,input(inside),390,844);
assert.equal(hero.selected,CHARACTERS[1]!.id);
report('S4-3 详情、拖动起点与裁剪边界通过');

for (const [w,h] of views) {
  mutation.open(['swiftHorde','darkNight','frenzy'],'eliteHunter','ranged');
  const click=(r?:Rect)=>mutation.update(1,input(r && center(r)),w,h);
  const draw=()=>paint(()=>{ paths.length=0; mutation.draw(ctx,w,h); });
  click();
  assert.match(draw(),/异变可选 0～3 项 · 再点取消/);
  assert.ok(labels.some(l=>l.text.includes('远程')) && labels.some(l=>l.text==='更改'));
  assert.match(draw(),/影响升级时更常见的卡/);
  assert.equal(mutation['prefHit'].length,0);
  const check=()=>{
    const view=mutation['cardView'];
    if (w===320 && h===568 && !mutation['expanded']) assert.equal(mutation['maxScroll'],0);
    const frames=paths.filter(p=>p.op==='strokeRect' && p.args[2]===18 && p.args[3]===18);
    assert.equal(frames.length,3,'每张卡一个框');
    for (const [i,p] of frames.entries()) {
      const box={x:p.args[0]!,y:p.args[1]!,w:18,h:18};
      assert.equal(area(box,mutation['rects'][i]!),324);
      if (area(box,view)>0) assert.ok(!labels.some(l=>area(l,view)>0 && area(l,box)>0),w+' 文字压住勾选框 '+labels.find(l=>area(l,box)>0)?.text);
    }
    const toggle=mutation['prefToggle'];
    const rects=[mutation['backRect'],view,...(toggle?[toggle]:[]),...mutation['prefHit'],mutation['button']];
    assert.ok(view.h>=94,'矮屏也能读全一张卡');
    separate(w,h,rects);
    for (const r of rects) assert.ok(r.w>=44 && r.h>=44,JSON.stringify([w,h,r]));
    for (const l of labels.filter(l=>['代价','换来'].includes(l.text))) {
      assert.ok(mutation['rects'].some(r=>area(r,l)>=l.w*l.h-0.01),w+' 卡片溢出 '+l.text);
    }
  };
  check();
  click(mutation['rects'][0]);
  assert.equal(mutation.selected.length,1);
  assert.match(draw(),/携 1 项出发/);
  assert.equal(paths.filter(p=>p.op==='fillRect' && p.args[2]===18 && p.args[3]===18).length,1,'一张已选');
  click(mutation['rects'][0]);
  assert.equal(mutation.selected.length,0);
  const button={...mutation['button']};
  click(mutation['prefToggle']!);
  draw();
  assert.equal(mutation['prefHit'].length,6);
  check();
  assert.deepEqual(mutation['button'],button);
  click(mutation['prefHit'][3]);
  assert.equal(mutation.buildPref,'summon');
  assert.equal(mutation.selected.length,0);
  if (mutation['maxScroll']) {
    const view=mutation['cardView'];
    mutation.update(1,input(undefined,undefined,-2000,center(view)),w,h);
    assert.equal(mutation['scroll'],mutation['maxScroll']);
    const r=mutation['rects'].at(-1)!;
    click({...r,y:Math.max(r.y,view.y),h:Math.min(view.h,r.h)});
    assert.deepEqual(mutation.selected,['frenzy']);
    click(mutation['prefToggle']!);
    assert.equal(mutation.selected.length,1);
  }
  assert.equal(click(mutation['button']),'start');
}
// v1.8.0：横屏三张长文案，勾选状态不能挤掉最后一项代价或收益。
for (const [w,h] of views) {
  mutation.open(['apocalypse','overcharge','thickSkin'],'eliteHunter','free');
  mutation.update(1,input(undefined,'Digit1'),w,h);
  const text=paint(()=>mutation.draw(ctx,w,h));
  assert.doesNotMatch(text,/…/,w+' 异变详情');
  assert.match(text.replaceAll('|',''),/敌人生命 \+40%、敌人伤害 \+30%、敌人移速 \+15%/);
}
report('S4-5 异变开关、偏好和固定出发通过');

// v1.8.0：同局数换档、主备互换、选完人和异变才改档，都必须重新验锁。
saved.set(key,JSON.stringify(records));
game.records=records;
game.runLevel=1;
for (const code of ['Enter','Space','NumpadEnter',undefined]) {
  assert.match(step(code?undefined:center(title['primary']),code),/通关「哨站外围」后解锁/);
  assert.equal(game.fsm.state,'menu','标题不能走锁关');
}
game.runLevel=0;
step(undefined,'KeyB');
step(undefined,'ArrowDown');
assert.match(step(center(level['startRect']!)),/后解锁/);
assert.equal(game.fsm.state,'level');
step(undefined,'Escape');
const unlocked={...records,levelProgress:{[LEVELS[0]!.id]:1}};
saved.set(key+'.bak',JSON.stringify(unlocked));
saved.set(key,'{');
game.records=unlocked;
game.runLevel=1;
step();
step(center(title['primary']));
assert.equal(game.fsm.state,'mutation');
saved.set(key,JSON.stringify({...records,runs:50}));
step(center(mutation['button']));
assert.equal(game.fsm.state,'menu');
assert.ok(!game.world);
game.runLevel=0;
saved.set(key,JSON.stringify(records));
game.records=records;
step();
// v1.8.0：选人页停留中降档，以及准备完成后再来一局时前一关被锁。
const hard={...unlocked,levelProgress:{l01:1,l02:2}};
saved.set(key,JSON.stringify(hard));
step(undefined,'KeyB');
step(undefined,'ArrowDown');
step(undefined,'ArrowRight');
step(undefined,'Enter');
assert.equal(game.fsm.state,'character');
saved.set(key,JSON.stringify(unlocked));
step(undefined,'Enter');
assert.equal(game.fsm.state,'menu');
assert.ok(!game.world);
step(undefined,'Enter');
assert.equal(game.fsm.state,'mutation');
step(center(mutation['button']));
assert.equal(game.world.levelIndex,1);
assert.equal(game.world.difficultyTier,0);
game.endRun(game.world);
saved.set(key,JSON.stringify(records));
step(undefined,'Enter');
assert.equal(game.fsm.state,'menu');
assert.ok(!game.world);
game.runLevel=0;
step();
report('S4-2 锁关、三档、跨页换档通过');

step(center(title['baseRect']!));
assert.equal(game.fsm.state,'base');
for (const [w,h] of views) {
  base.open('F');
  base.update(1,input(),w,h);
  const text=paint(()=>base.draw(ctx,w,h,records));
  // v1.8.0：分支说明和节点统一第一格的称呼。
  assert.match(text,/开局火力与主武器/);
  assert.doesNotMatch(text,/初武/);
  assert.match(text,/差 10/);
  const row=base['rects'][0]!;
  const {target,buy}=base['actions'](row);
  separate(w,h,[buy,target]);
  assert.ok([target,buy].every(r=>r.w>=44 && r.h>=44));
  assert.equal(target.x-buy.x-buy.w,8);
  assert.equal(area(target,base['listRect']!),target.w*target.h);
}
// v1.8.0：用足够高的画布逐个核对六个分支的 53 个节点，包含多行说明和双前置。
for (const width of [320,375,390]) {
  let count=0;
  for (const branch of ['F','S','E','T','A','L'] as const) {
    base.open(branch);
    base.update(2,input(),width,2200);
    paint(()=>base.draw(ctx,width,2200,records));
    for (const row of base['rects']) {
      count++;
      const {buy,target}=base['actions'](row);
      const body=labels.filter(l=>l.y>=row.y+26 && l.y<buy.y);
      assert.ok(body.length>0);
      for (const l of body) assert.ok(l.x>=row.x+68 && l.x+l.w<=row.x+row.w-10 && l.y+l.h<buy.y,l.text);
      const need=labels.find(l=>l.y>=buy.y && l.y<buy.y+44 && l.text.startsWith('需要'));
      if (need) assert.ok(need.x+need.w<=target.x-4,need.text);
    }
  }
  assert.equal(count,53);
}
base.open('F');
step();
const row=base['rects'][1]!;
const {target,buy}=base['actions'](row);
assert.match(step(center(row)),/升级 100/);
for (let i=1;i<8;i++) step({x:target.x-i,y:center(target).y});
const edge={x:buy.x+buy.w-1,y:center(buy).y};
step({...edge,bounds:{min:edge,max:center(target)}});
assert.equal(game.records.credits,140);
assert.ok(!saved.has('ember.baseTarget'));
step(center(target));
assert.equal(saved.get('ember.baseTarget'),'F1');
assert.equal(game.records.credits,140);
const outcomes:string[]=[];
const confirm=base.showPurchase.bind(base);
base.showPurchase=(id,result)=>{outcomes.push(result.kind);confirm(id,result);};
localStorage.setItem=()=>{throw Error('拒写');};
assert.match(step(center(buy)),/没存下来，请重试/);
assert.equal(game.records.credits,140);
assert.equal(game.records.base.F1,0);
storage();
assert.deepEqual(outcomes,['failed']);
assert.match(step(center(buy)),/热机床 −100 · 第一次改装 \+50/);
assert.equal(game.records.credits,90);
assert.equal(game.records.base.F1,1);
assert.match(step(center(buy)),/差 70/);
assert.equal(game.records.base.F1,1);
assert.deepEqual(outcomes,['failed','bought','short']);
saved.set(key,JSON.stringify({...game.records,credits:1000}));
assert.match(step(center(buy)),/存档有变化/);
assert.equal(outcomes.at(-1),'changed');
assert.equal(game.records.base.F1,1);
assert.doesNotMatch(step(undefined,'Enter'),/第一次改装/);
assert.equal(game.records.credits,840);
assert.equal(game.records.base.F1,2);
step(undefined,'ArrowRight');
assert.match(step(),/生命、保护与保命/);
step(undefined,'Escape');
// v1.8.0：报价、购买内部、回读三次读取分别出错。核对实际主备内容和玩家收到的回执。
const rich={...records,runs:2,credits:900,base:{...first.base,F1:1},
  achievements:{firstRun:1,firstBase:1},levelProgress:{l01:2}};
function openBase(rec:typeof first) {
  saved.clear();
  saved.set(key,JSON.stringify(rec));
  saved.set(key+'.bak',JSON.stringify(records));
  game.records=rec;
  step();
  step(center(title['baseRect']!));
  assert.equal(game.fsm.state,'base');
  base.open('F');
  step();
}
for (const fault of ['验价双读','内部主读','回读双读','仅写备档','回读换档','内部同局换档','内部别的节点','内部等级','内部余额','内部成就']) {
  openBase(rich);
  const read=localStorage.getItem, write=localStorage.setItem;
  let count=0;
  localStorage.getItem=k=>{
    if(k===key) count++;
    if(k===key || k===key+'.bak'){
      if ((fault==='验价双读' && count===1) || (fault==='回读双读' && count===3) ||
          (fault==='内部主读' && count===2 && k===key)) throw Error('拒读');
      if (fault==='回读换档' && count===3) return JSON.stringify({...rich,credits:740});
      if (count===2 && k===key) {
        if(fault==='内部同局换档') return JSON.stringify({...rich,levelProgress:{l01:1}});
        if(fault==='内部别的节点') return JSON.stringify({...rich,base:{F1:1,S1:1}});
        if(fault==='内部等级') return JSON.stringify({...rich,base:{F1:0},credits:840});
        if(fault==='内部余额') return JSON.stringify({...rich,credits:901});
        if(fault==='内部成就') return JSON.stringify({...rich,achievements:{firstRun:1,firstBase:2}});
      }
    }
    return read(k);
  };
  localStorage.setItem=(k,v)=>{
    if (fault==='仅写备档' && k===key) throw Error('主档拒写');
    write(k,v);
  };
  const message=step(center(buy));
  storage();
  assert.equal(outcomes.at(-1),'unconfirmed',fault);
  assert.match(message,/未确认.*核对/);
  assert.doesNotMatch(message,/请重试|热机床 −/);
  assert.match(message,/待核对.*改装前的等级/);
  assert.doesNotMatch(message,/点升级|升级 [0-9]/);
  assert.equal(game.records.credits,900,fault);
  const main=JSON.parse(saved.get(key)!);
  if(fault==='回读双读') assert.deepEqual([main.credits,main.base.F1],[740,2]);
  if(fault==='验价双读' || fault==='仅写备档') assert.equal(main.credits,900);
  if(fault==='仅写备档') assert.equal(JSON.parse(saved.get(key+'.bak')!).credits,740);
  const after=new Map(saved);
  step(center(buy));
  for (const code of ['Enter','Space','NumpadEnter']) assert.match(step(undefined,code),/未确认/);
  assert.deepEqual(saved,after,'没核实前不能重复购买');
  step(undefined,'Escape');
}
openBase({...records,achievements:{}});
assert.match(step(center(buy)),/热机床 −100 · 第一次改装 \+50 · 其他成就 \+50/);
assert.equal(game.records.credits,140);
assert.equal(game.records.base.F1,1);
step(undefined,'Escape');
report('R2、A2 三阶段异常、部分写入、进度和成就核验、旧档多项奖励通过');

saved.clear();
game.records=first;
step();
// v1.8.0：事件经过真实输入队列和主循环。触摸、笔、鼠标、滚轮、键盘都跨帧检查。
const targetEl=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({
  left:0,top:0,width:game.renderer.width,height:game.renderer.height,
})});
const keyboard=new EventTarget();
const oldListener=window.addEventListener;
window.addEventListener=keyboard.addEventListener.bind(keyboard);
const GameInput=game.input.constructor as new (el:HTMLElement)=>Input;
const pad=game.input=new GameInput(targetEl as unknown as HTMLElement);
window.addEventListener=oldListener;
pad.joystickEnabled=false;
const frame=(dt=0.04)=>{
  game.update(dt);
  const text=paint(()=>game.draw(0));
  pad.endFrame();
  return text;
};
const pointer=(type:string,x:number,y:number,kind='touch')=>{
  targetEl.dispatchEvent(Object.assign(new Event('pointer'+type),{pointerType:kind,pointerId:7,clientX:x,clientY:y,button:0}));
  if(kind==='mouse') (type==='up'?keyboard:targetEl).dispatchEvent(Object.assign(new Event('mouse'+type),{clientX:x,clientY:y,button:0}));
};
const tap=(x:number,y:number)=>{pointer('down',x,y);pointer('up',x,y);frame();};
const press=(code:string,dt=0.04)=>{
  for(const event of ['keydown','keyup']) keyboard.dispatchEvent(Object.assign(new Event(event),{code,key:code}));
  return frame(dt);
};
function enterBase(w:number,h:number) {
  resize(w,h);
  base.open('F');
  openBase(records);
  frame(0.8);
}
function unchanged(reason:string) {
  assert.deepEqual([game.records.credits,game.records.base.F1],[140,0],reason);
  assert.equal(JSON.parse(saved.get(key)!).credits,140);
  assert.ok(!saved.has('ember.baseTarget'));
  press('Escape');
}
for(const kind of ['touch','pen','mouse']) {
  enterBase(390,844);
  const button=base['actions'](base['rects'][1]!).buy;
  assert.ok(338<button.y && button.y<=350);
  pointer('down',243,338,kind);frame();
  pointer('move',243,350,kind);frame();
  pointer('move',243,338,kind);frame();
  if(kind!=='mouse') assert.equal(base['scroll'],12);
  pointer('up',243,338,kind);frame();
  unchanged('预览往返 '+kind);
  enterBase(375,667);
  pointer('down',287,364,kind);frame();
  resize(390,667);frame();
  pointer('up',287,364,kind);frame();
  unchanged('目标变升级 '+kind);
  for(const mode of ['切分支','滚回原处','滑出后返回','重排同帧抬手','只增高一像素']) {
    enterBase(390,844);
    pointer('down',201,364,kind);frame();
    if(mode==='切分支') {press('Tab');press('ArrowLeft');}
    if(mode==='滚回原处') {wheel(201,364,10);frame();wheel(201,364,-10);frame();}
    if(mode==='滑出后返回') {pointer('move',195,364,kind);pointer('move',201,364,kind);}
    if(mode==='重排同帧抬手') resize(391,844);
    // 按钮原位不动，也应独立检出旧视口未取消的问题。
    if(mode==='只增高一像素') resize(390,845);
    pointer('up',201,364,kind);frame();
    unchanged(mode+' '+kind);
  }
  enterBase(390,844);
  pointer('down',243,364,kind);frame();
  assert.equal(game.records.credits,140);
  pointer('up',243,364,kind);frame();
  assert.equal(game.records.credits,90);
  press('Escape');
}
// 同帧的两次点击绑定同一报价。第一次升级改变价格后，第二次不能再以新价扣款。
enterBase(390,844);
saved.set(key,JSON.stringify({...records,credits:900}));
game.records={...records,credits:900};
frame();
for (let i=0;i<2;i++) {pointer('down',243,364);pointer('up',243,364);}
frame();frame();
assert.deepEqual([game.records.credits,game.records.base.F1],[850,1],'同帧旧报价');
press('Escape');
report('R1 触摸、笔、鼠标，预览往返、切分支、滚动、重排和正常购买通过');
// v1.8.0：同一张画面里的旧输入不能消费下一张画面上的报价。覆盖已抬手的队列和未抬手的触点。
const funded={...records,credits:900};
const copies=()=>[saved.get(key),saved.get(key+'.bak')];
function checkPurchase(credits:number,F1:number,F2:number) {
  assert.deepEqual([game.records.credits,game.records.base.F1,game.records.base.F2],[credits,F1,F2]);
  for(const raw of copies()) assert.deepEqual(JSON.parse(raw!),game.records);
}
for(const kind of ['touch','pen','mouse']) for(const held of [false,true]) {
  for(const mode of ['解锁','原本可买','换档','同余额换档','换备档']) {
    const bought=mode==='解锁' || mode==='原本可买';
    openBase(bought || mode==='同余额换档'?funded:records);
    const fresh=JSON.stringify({...funded,levelProgress:{l01:1}});
    if(!bought) {
      saved.set(key,mode==='换备档'?'{':fresh);
      saved.set(key+'.bak',fresh);
    }
    const old=copies();
    const other=mode==='原本可买';
    const second=mode==='解锁'?488:other?center(base['actions'](base['rects'][0]!).buy).y:364;
    if(mode==='解锁') assert.match(base.pressTarget({x:244,y:488}),/^F2\/preview\//,'锁定区只能预览');
    pointer('down',244,364,kind);
    pointer('up',244,364,kind);
    pointer('down',244,second,kind);
    if(!held) pointer('up',244,second,kind);
    const feedback=frame();
    if(held) pointer('up',244,second,kind);
    frame();frame();
    if(bought) {
      checkPurchase(850,1,0);
      assert.equal(game.records.base.damage,0,'另一张已显示的升级键也需重新按下');
      assert.match(base.pressTarget({x:244,y:488}),/^F2\/buy\/150\//);
    } else {
      assert.match(feedback,/存档有变化，请核对后再升级/);
      assert.match(base['notice']!.message,/存档有变化/);
      assert.deepEqual(copies(),old,'旧手势不能改写新档');
      assert.deepEqual([game.records.credits,game.records.base.F1,game.records.levelProgress.l01],[900,0,1]);
    }
    pointer('down',244,second,kind);
    pointer('up',244,second,kind);
    frame();
    checkPurchase(bought?700:850,1,mode==='解锁'?1:0);
    assert.equal(game.records.base.damage,other?1:0);
    press('Escape');
  }
}
// 锁定项允许标记，满级后目标和升级都没有按钮。
openBase({...funded,base:{...funded.base,F1:0,damage:5}});
const maxed=base['actions'](base['rects'][0]!);
for(const rect of [maxed.target,maxed.buy]) assert.match(base.pressTarget(center(rect)),/\/preview\//);
const goal=center(base['actions'](base['rects'][2]!).target);
tap(goal.x,goal.y);
assert.equal(saved.get('ember.baseTarget'),'F2');
assert.equal(game.records.credits,900);
press('Escape');
report('R1 触摸、笔、鼠标 × 排队和按住 × 解锁、独立节点、换档、同余额换档、备档，共 30 组通过');
// v1.8.0：上面从标题直达，这里补齐选关和结算交班两个基地入口。
for(const route of ['选关','结算']) {
  saved.set(key,JSON.stringify(funded));
  game.records=funded;
  frame();
  if(route==='选关') {
    press('KeyB');frame(0.5);
    const p=center(level['baseRect']!);
    tap(p.x,p.y);
  } else {
    press('Enter');frame(0.5);
    const p=center(mutation['button']);
    tap(p.x,p.y);
    game.world.bossesKilled=game.world.level.bosses.length;
    game.endRun(game.world);
    frame(0.5);press('ArrowRight');press('Enter');
  }
  assert.equal(game.fsm.state,'base',route);
  frame(0.8);
  const credits=game.records.credits;
  for(const y of [364,488]) {
    pointer('down',244,y);pointer('up',244,y);
  }
  frame();frame();
  checkPurchase(credits-100+50,1,0);
  press('Escape');
  if(route==='选关') press('Escape');
  assert.equal(game.fsm.state,'menu');
}
const character=(game as unknown as {characterScreen:InstanceType<typeof CharacterScreen>}).characterScreen;
for(const mode of ['原地抬手','上推','同帧抬手']) {
  resize(375,667);frame();
  press('KeyC');frame(0.8);
  assert.equal(game.fsm.state,'character');
  pointer('down',55,291);frame();
  resize(375,747);
  if(mode!=='同帧抬手') frame();
  if(mode==='上推') {pointer('move',55,216);frame();}
  pointer('up',55,mode==='上推'?216:291);frame();
  assert.equal(character.selected,'survivor',mode);
  assert.equal(character['scroll'],0,mode);
  press('Escape');
}
report('R3 详情按下后增高 80，抬手和上推均无操作');
function wheel(x:number,y:number,deltaY:number){
  targetEl.dispatchEvent(Object.assign(new Event('wheel'),{clientX:x,clientY:y,deltaY}));
}
function scrollAway(x:number,y:number,drag:boolean){
  pointer('move',x,y,'mouse');frame();
  if(drag) {
    pointer('down',x,y);frame();
    pointer('move',x,10);frame();
    pointer('up',x,10);frame();
  } else {wheel(x,y,900);frame();}
}
for(const drag of [false,true]) for(const code of ['Enter','Space','NumpadEnter']) {
  enterBase(1280,800);
  const pt=center(base['actions'](base['rects'][1]!).buy);
  scrollAway(pt.x,pt.y,drag);
  assert.equal(base['focus'],1);
  assert.equal(area(base['listRect']!,base['actions'](base['visibleRects']()[1]!).buy),0);
  press(code);
  assert.equal(game.records.credits,140,code+' 隐藏升级');
  assert.equal(area(base['listRect']!,base['actions'](base['visibleRects']()[1]!).buy),92*44);
  press(code);
  assert.equal(game.records.credits,90);
  press('Escape');
  resize(360,420);frame();
  press('Enter');frame(0.8);
  assert.equal(game.fsm.state,'mutation');
  scrollAway(120,177,drag);
  assert.equal(mutation['focus'],0);
  assert.equal(area(mutation['cardView'],mutation['rects'][0]!),0);
  press(code);
  assert.deepEqual(mutation.selected,[],code+' 隐藏异变');
  const r=mutation['rects'][0]!;
  assert.equal(area(mutation['cardView'],r),r.w*r.h);
  press(code);
  assert.equal(mutation.selected.length,1);
  press('Escape');
}
for(const prefix of ['Digit','Numpad']) for(const number of [1,2,3]) {
  const code=prefix+number;
  press('Enter');frame(0.8);
  if(number===1) {wheel(120,145,400);frame();}
  press(code);
  assert.deepEqual(mutation.selected,[],code+' 先展示隐藏卡');
  press(code);
  assert.equal(mutation.selected.length,1);
  press('Escape');
}
// 键盘可在入场时直接跳到末行。节点尚未画出时，即使已经滚到视口里也不能确认。
enterBase(390,844);
base.open('F');
frame(0.26);
press('ArrowUp');
assert.equal(base['focus'],9);
const before=outcomes.length;
press('Enter');
assert.equal(outcomes.length,before,'尚未画出的焦点');
frame(0.5);press('Enter');
assert.equal(outcomes.length,before+1);
press('Escape');
report('R5 滚轮和拖动，三种确认键和数字键均先显示再提交');
// v1.8.0：入场每帧 20 毫秒。按键前看不到末行，跨过 0.45 秒的首次绘制帧不能提交。
const cabinet={...records,credits:3000,achievements:{firstRun:1,firstBase:1},
  base:{...first.base,damage:1,F1:1,F2:1,F3:1,F4:1,F5:1,F6:1,F7:1,F8:1}};
resize(1280,800);
for(const code of ['Enter','Space','NumpadEnter','touch','pen','mouse']) {
  openBase(cabinet);
  saved.set(key+'.bak',saved.get(key)!);
  const old=copies();
  base.open('F');
  for(let i=0;i<13;i++) frame(0.02);
  press('ArrowUp',0.02);
  let screen='';
  for(let i=0;i<8;i++) screen=frame(0.02);
  assert.equal(base['focus'],9);
  assert.equal(Math.round(base['time']*1000),440);
  assert.doesNotMatch(screen,/遗物军械柜|升级 2400/);
  const count=outcomes.length;
  const held=['touch','pen','mouse'].includes(code);
  const p=center(base['actions'](base['visibleRects']()[9]!).buy);
  if(held) pointer('down',p.x,p.y,code);
  const shown=held?frame(0.02):press(code,0.02);
  assert.equal(Math.round(base['time']*1000),460);
  assert.equal(outcomes.length,count,code+' 首次显示帧只预览');
  assert.deepEqual([game.records.credits,game.records.base.F9],[3000,0]);
  assert.deepEqual(copies(),old,'首次显示帧主备均不得写入');
  assert.match(shown,/遗物军械柜.*升级 2400/);
  for(let i=0;i<14;i++) frame(0.02);
  if(held) {
    pointer('up',p.x,p.y,code);frame(0.02);
    assert.deepEqual(copies(),old,code+' 未显示时按下的触点不能在显示后购买');
    pointer('down',p.x,p.y,code);pointer('up',p.x,p.y,code);
  }
  assert.match(held?frame(0.02):press(code,0.02),/遗物军械柜 −2400/);
  assert.deepEqual([game.records.credits,game.records.base.F9],[600,1]);
  for(const raw of copies()) assert.deepEqual(JSON.parse(raw!),game.records);
  press('Escape');
}
report('R5 入场 0.44 → 0.46 秒，三种确认键均保留 3000，重新确认后主备均为 600');
saved.clear();
resize(390,844);
game.records=first;
frame();
for(const close of ['点按','关闭键','Escape','Backspace','Enter','Space']) for(const elapsed of [0.045,0.19]) {
  press('KeyH');frame(0.3);
  if(close==='点按') tap(195,652);
  else if(close==='关闭键') {const p=center(title['closeRect']);tap(p.x,p.y);}
  else press(close);
  assert.ok(!title['showHelp']);
  frame(elapsed);
  assert.ok(title['helpK']>0);
  pointer('down',195,652);
  frame(0.04);frame(0.18);
  pointer('up',195,652);frame();
  assert.equal(game.fsm.state,'menu','说明退场中按下不能开战');
}
tap(195,652);
report('R4 关闭后 45 毫秒和退场最后一帧按下都不穿透，下一次点按正常');
assert.equal(game.fsm.state,'playing');
assert.equal(game.world.levelIndex,0);
assert.equal(game.world.difficultyTier,0);
assert.equal(game.world.mutations.length,0);
report('S4-4 两键、误触、主档拒写、双拒写、首购、差额通过');
report('出发前五页回归通过，'+views.length+' 种尺寸');
