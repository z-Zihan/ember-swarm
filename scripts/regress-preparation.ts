// v1.8.0：用真实入口和画笔检查出发前五页，包含键鼠、触摸、窄屏和读写失败。
import assert from 'node:assert/strict';
import { inputClock } from './lib/controls';
import type { Input, PointerPoint } from '../src/systems/Input';
import type { Rect } from '../src/ui/widgets';
import type { TitleScreen } from '../src/ui/TitleScreen';
import type { LevelScreen } from '../src/ui/LevelScreen';
import type { MutationScreen } from '../src/ui/MutationScreen';
import type { BaseScreen } from '../src/ui/BaseScreen';
import { area, ctx, labels, paths, saved, sizes, storage, LEVELS, CHARACTERS, CharacterScreen, weaponDefOf } from './lib/hud';
import { game, resize } from './lib/shell';

import { BASE_NODE_DEFS, baseNodePrice } from '../src/systems/BaseTree';
import { creditMultiplier } from '../src/systems/Mutations';

const { title, levelScreen: level, base, mutation } = game as unknown as {
  title: TitleScreen; levelScreen: LevelScreen; base: BaseScreen; mutation: MutationScreen;
};
// v1.8.0：点击出发后重新读取对局，不能沿用上一页断言「没有对局」时的类型。
const currentWorld = () => game.world;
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

// v1.8.0：首次绘制、换幕、变矮、进度改变和手动滚动分开验。整行都要在裁剪区内。
for (const [w,h] of [...views,[390,390],[320,339],[320,340]] as const) {
  const visible=(idx:number)=>{
    const text=paint(()=>level.draw(ctx,w,h));
    const r=level['rows'][idx%5]!;
    assert.equal(level['selected'],idx);
    assert.ok(r.y>=level['listTop'] && r.y+r.h<=level['listBottom'],JSON.stringify([w,h,idx,r]));
    const lines=labels.filter(l=>l.y>=r.y && l.y+l.h<=r.y+r.h && l.alpha>0);
    separate(w,h,[...level['tierRects'],level['startRect']!,level['baseRect']!,r]);
    return {text,lines,r};
  };
  // v1.8.0：所有关卡的规则都要放得下，不能只让短句通过。
  for (const [i,def] of LEVELS.entries()) {
    level.open(i,progress);
    level.update(1,input(),w,h);
    const {lines,r}=visible(i);
    const rule=lines.find(l=>l.text.includes(def.rule));
    assert.ok(rule && rule.x>=r.x && rule.x+rule.w<=r.x+r.w,JSON.stringify([w,h,i,rule,r]));
    for (const other of lines) if (rule!==other) assert.equal(area(rule,other),0,JSON.stringify([w,h,i,rule,other]));
  }
  level.open(1,{l01:1});
  visible(1);
  level.open(24,progress);
  visible(24);
  level.update(1,input(),w,h);
  const {text,lines,r}=visible(24);
  assert.ok(lines.some(l=>l.text.includes(LEVELS[24]!.rule) && l.x+l.w<=r.x+r.w),text);
  if (w>=640 || h>=340) assert.match(text,/经验换信用点 ×2.20/);
  if (h===667 || h===568) {
    assert.ok(!lines.some(l=>l.text===LEVELS[24]!.story.brief));
    assert.equal(level.update(1,input(center(r)),w,h),null);
    assert.ok(visible(24).lines.some(l=>l.text===LEVELS[24]!.story.brief));
  }
  if (r.h===96) assert.ok(lines.some(l=>l.text===LEVELS[24]!.story.brief));
  level.update(1,input(center(level['actRects'][1]!)),w,h);
  visible(9);
  level.update(1,input(undefined,'PageDown'),w,h);
  visible(14);
  level.update(1,input(undefined,'ArrowUp'),w,h);
  visible(13);
  level.open(24,progress);
  level.draw(ctx,390,900);
  visible(24);
  if (level['maxScroll']>0) {
    level.update(1,input(undefined,undefined,900,{x:50,y:level['listTop']+10}),w,h);
    level.draw(ctx,w,h);
    level.refresh({...progress});
    level.draw(ctx,w,h);
    assert.equal(level['scroll'],0,'手动翻回第一行后不能吸回去');
  }
  level.open(24,{});
  visible(24);
  level.refresh(progress);
  visible(24);
}
report('FB3、FB8 首帧、返回、旋转、进度刷新、行内故事与手动滚动通过');

// v1.8.0：三处历史误触坐标、裁剪边界与详情起手越界，最后一排也必须能点。
for (const [w,h] of views) {
  const s=new CharacterScreen();
  s.open('survivor',LEVELS[0]!);
  const update=(i:Input)=>s.update(1,i,w,h);
  update(input());
  const text=paint(()=>s.draw(ctx,w,h));
  // v1.8.0：矮屏仍能一起读到技能、初始武器和出手方式。
  assert.ok(text.includes(weaponDefOf('missile').summary.split('；')[0]!),w+'×'+h+' '+text);
  assert.match(text,/余烬爆发.*冷却/);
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
// v1.8.0：只替换空属性，武器出手句与卡片共源。
const initial=paint(()=>hero.draw(ctx,390,844));
assert.ok(initial.includes(weaponDefOf('missile').summary.split('；')[0]!));
assert.doesNotMatch(initial,/无属性修正/);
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
assert.match(paint(()=>hero.draw(ctx,390,844)),/属性.*移速/);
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
  // v1.8.0：按卡片的经验折算和真实出发倍率核对，合约在按钮上方且不压偏好。
  const chosen=draw();
  assert.match(chosen,/携 1 项出发/);
  assert.match(chosen.replaceAll('|',''),/经验折算 \+\d+%/);
  assert.ok(chosen.includes('经验换信用点 ×'+creditMultiplier(mutation.selected).toFixed(2)),chosen);
  assert.doesNotMatch(chosen,/难度 ×|异变 ×|信用点 \+\d+%/);
  const auto=labels.find(l=>l.text.includes('自动接取'))!;
  assert.ok(auto && auto.y+auto.h<mutation['button'].y,chosen);
  separate(w,h,[auto,mutation['button'],mutation['prefToggle']!,mutation['cardView']]);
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
// v1.8.0：囤积自带单独的折算倍率。最长合约和展开偏好也不能压按钮或丢字。
for (const [w,h] of views) {
  mutation.open(['hoarder','apocalypse','bloodMoon'],'fullKit');
  mutation.update(1,input(),w,h);
  mutation.update(1,input(center(mutation['prefToggle']!)),w,h);
  const text=paint(()=>mutation.draw(ctx,w,h)).replaceAll('|','');
  assert.match(text,/经验折算 ×1.30/);
  assert.match(text,/经验折算 \+25%/);
  assert.doesNotMatch(text,/信用点 \+\d+%|×1.00|…/);
  // 记录画布不模拟列表裁剪，单独收集合约实画，与真实按键做交叠检查。
  paint(()=>mutation['drawContract'](ctx,w,1,w<640));
  const contract=labels.slice();
  assert.ok(contract.every(l=>l.y>=mutation['prefHit'][0]!.y+44 && l.y+l.h<=mutation['button'].y));
  const lines=contract.map(l=>l.text).join('');
  assert.match(lines,/自动接取/);
  assert.match(lines,/满编出发.*首幕.*被动共.*级/);
  separate(w,h,[...contract,...mutation['prefHit'],mutation['button']]);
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
// v1.8.0：异变、选角、再来一局被拒时，回标题应重读存档，选关画面只刷新一次。
function rejectDeparture(click?:PointerPoint, code?:string) {
  const refresh=level.refresh;
  let refreshes=0;
  level.refresh=function(progress){refreshes++;refresh.call(this,progress);};
  try { step(click,code); } finally { level.refresh=refresh; }
  assert.equal(refreshes,1,'拒绝出发只刷新一次进度');
}
saved.set(key,JSON.stringify({...records,runs:50}));
rejectDeparture(center(mutation['button']));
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
rejectDeparture(undefined,'Enter');
assert.equal(game.fsm.state,'menu');
assert.ok(!game.world);
step(undefined,'Enter');
assert.equal(game.fsm.state,'mutation');
step(center(mutation['button']));
const secondLevel=currentWorld();
assert.equal(secondLevel.levelIndex,1);
assert.equal(secondLevel.difficultyTier,0);
game.endRun(secondLevel);
saved.set(key,JSON.stringify(records));
rejectDeparture(undefined,'Enter');
assert.equal(game.fsm.state,'menu');
assert.ok(!game.world);
game.runLevel=0;
step();
report('S4-2 锁关、三档、跨页换档通过');

// v1.8.0：通过真实选角与标题入口传当前武器，不能固定取幸存者。
for (const i of [0,2,1,0]) {
  step(undefined,'KeyC');
  step();
  const c=(game as unknown as {characterScreen:InstanceType<typeof CharacterScreen>}).characterScreen;
  step(center(c['cells'][i]!));
  step(center(c['startRect']!));
  step();
  step(center(title['baseRect']!));
  assert.equal(game.fsm.state,'base');
  step();
  const text=paint(()=>base.draw(ctx,390,844,records)).replaceAll('|','');
  assert.ok(text.includes(BASE_NODE_DEFS.F1.name+' '+baseNodePrice('F1',0)),text);
  assert.ok(text.includes(weaponDefOf(CHARACTERS[i]!.startWeapon).name+(i===2?'不适用':'适用')),text);
  assert.match(text,/全程武器伤害/);
  assert.match(text,/每打 6 轮.*尾针.*35%/);
  assert.match(text,/关主登场.*清空.*冷却/);
  assert.equal(records.base.F1,0);
  step(undefined,'Escape');
  step();
}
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
// v1.8.0：在实际尝试处计数，另对照存档层确认、拒绝及待核对三种回调。
const confirm=base.confirm.bind(base), deny=base.deny.bind(base);
base.confirm=id=>{outcomes.push('bought');confirm(id);};
base.deny=(id,check)=>{deny(id,check);outcomes.push(base.awaitingCheck?'check':'short');};
const attempts:string[]=[];
const tryBuy=base['tryBuy'].bind(base);
base['tryBuy']=id=>{attempts.push(id);return tryBuy(id);};
localStorage.setItem=()=>{throw Error('拒写');};
assert.match(step(center(buy)),/购买未确认.*核对存档/);
assert.equal(game.records.credits,140);
assert.equal(game.records.base.F1,0);
storage();
assert.deepEqual(outcomes,['check']);
const quoted=new Map(saved);
assert.doesNotMatch(step(center(target)),/购买未确认/);
assert.deepEqual(saved,quoted,'目标键只核对，不改目标也不扣款');
assert.equal(base.awaitingCheck,false);
assert.match(step(center(buy)),/热机床 −100 · 第一次改装 \+50/);
assert.equal(game.records.credits,90);
assert.equal(game.records.base.F1,1);
assert.match(step(center(buy)),/差 70 信用点.*差 70/);
assert.equal(game.records.base.F1,1);
assert.deepEqual(outcomes,['check','bought','short']);
// v1.8.0：同一节点报价过期，先核对，换回原等级后须用新画面重新确认。
saved.set(key,JSON.stringify({...game.records,credits:1000,base:{...game.records.base,F1:2}}));
const oldQuote=new Map(saved);
assert.match(step(center(buy)),/购买未确认/);
assert.equal(outcomes.at(-1),'check');
assert.equal(game.records.base.F1,1);
assert.deepEqual(saved,oldQuote);
saved.set(key,JSON.stringify({...game.records,credits:1000}));
assert.doesNotMatch(step(center(buy)),/购买未确认/);
assert.equal(game.records.credits,1000);
assert.doesNotMatch(step(undefined,'Enter'),/第一次改装/);
assert.equal(game.records.credits,840);
assert.equal(game.records.base.F1,2);
step(undefined,'ArrowRight');
assert.match(step(),/生命、保护与保命/);
step(undefined,'Escape');
// v1.8.0：存档层只读报价和写后验收。对下列字段分别注入同局数的读回偏差。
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
// v1.8.0：仅余额变化也必须重新报价，不能把画面上差 70 的点击变成新档上的成交。
const poor={...rich,credits:90};
saved.clear();
saved.set(key,JSON.stringify(poor));
game.openBase();
base.open('F');
assert.match(step(),/90.*升级 160.*差 70/);
saved.set(key,JSON.stringify({...rich,credits:1000}));
const beforeRefresh=new Map(saved);
assert.doesNotMatch(step(center(buy)),/热机床 −/);
assert.deepEqual(saved,beforeRefresh);
assert.deepEqual([game.records.credits,game.records.base.F1],[1000,1]);
assert.doesNotMatch(step(center(buy)),/第一次改装/);
assert.deepEqual([game.records.credits,game.records.base.F1],[840,2]);
step(undefined,'Escape');
// v1.8.0：键盘也只能签收上一帧的报价，内存进度即使先更新，也不能代替玩家看到的那份。
for (const code of ['Enter','Space','NumpadEnter']) {
  openBase(rich);
  game.records={...rich,credits:1100};
  saved.set(key,JSON.stringify(game.records));
  const before=new Map(saved);
  step(undefined,code);
  assert.deepEqual(saved,before);
  assert.equal(game.records.credits,1100);
  assert.equal(base['notice'],null);
  step(undefined,code);
  assert.ok(game.records.credits<1100);
  step(undefined,'Escape');
}
// v1.8.0：空白本机可以显示差额，主备损坏却不能当成空白报价。
saved.clear();
game.openBase();
base.open('F');
step();
assert.match(step(center(buy)),/差 100 信用点/);
assert.ok(!base.awaitingCheck && !saved.has(key));
saved.set(key,'{');
assert.match(step(center(buy)),/购买未确认/);
assert.equal(saved.get(key),'{');
saved.set(key,JSON.stringify(rich));
step(center(target));
assert.equal(base.awaitingCheck,false);
step(undefined,'Escape');
// v1.8.0：成交前的同局数换档与写后读回偏差独立注入。逐个字段变化都不能写入。
for (const changed of [
  {...rich,levelProgress:{l01:1}}, {...rich,base:{...rich.base,S1:1}}, {...rich,base:{...rich.base,F1:0}},
  {...rich,credits:901}, {...rich,achievements:{...rich.achievements,firstBase:2}},
]) for (const backup of [false,true]) {
  openBase(rich);
  saved.set(key,backup?'{':JSON.stringify(changed));
  if (backup) saved.set(key+'.bak',JSON.stringify(changed));
  const before=new Map(saved);
  assert.doesNotMatch(step(center(buy)),/热机床 −/);
  assert.deepEqual(saved,before);
  if (changed.base.F1===rich.base.F1) assert.deepEqual(game.records,changed);
  else {
    assert.ok(base.awaitingCheck);
    step(center(target));
    assert.deepEqual(saved,before);
  }
  step(undefined,'Escape');
}
// v1.8.0：三次读取分别是派发、交易、写后验收。外页换档不计入游戏的写入次数。
for (const timing of [1,2,3]) for (const field of ['余额','进度','其他节点','购买等级','成就','换备档']) {
  const label=field+' 第'+timing+'次读取';
  const quote=field==='余额' && timing!==3 ? poor : rich;
  if(quote===poor) {
    saved.set(key,JSON.stringify(quote));
    saved.set(key+'.bak',JSON.stringify(quote));
    game.openBase();
    base.open('F');
    assert.match(step(),/90.*升级 160.*差 70/);
  } else openBase(quote);
  const read=localStorage.getItem, write=localStorage.setItem;
  let reads=0;
  const writes:string[]=[];
  // 在存档层的异常捕获之外断言，避免把断言失败当作读写故障。
  const swap:{original?:typeof first; replacement?:typeof first; snapshot?:Map<string,string>; writes?:string[]}={};
  localStorage.setItem=(k,v)=>{writes.push(k);write(k,v);};
  localStorage.getItem=k=>{
    if(k===key && ++reads===timing) {
      swap.writes=writes.slice();
      const fresh:typeof first=JSON.parse(read(k)!);
      swap.original=structuredClone(fresh);
      if(field==='余额') fresh.credits=1000;
      if(field==='进度' || field==='换备档') fresh.levelProgress={l01:1};
      if(field==='其他节点') fresh.base.S1=1;
      if(field==='购买等级') fresh.base.F1=0;
      if(field==='成就') fresh.achievements.firstBase=2;
      swap.replacement=fresh;
      saved.set(key,field==='换备档'?'{':JSON.stringify(fresh));
      saved.set(key+'.bak',JSON.stringify(fresh));
      swap.snapshot=new Map(saved);
    }
    return read(k);
  };
  const message=step(center(buy));
  storage();
  const {snapshot,replacement,original}=swap;
  assert.ok(snapshot && replacement && original,label);
  if(timing===3) assert.deepEqual([original.credits,original.base.F1],[740,2],label);
  else assert.deepEqual(original,quote,label);
  assert.deepEqual(swap.writes,timing===3?[key,key+'.bak']:[],label);
  assert.deepEqual(writes,swap.writes,label);
  assert.deepEqual(saved,snapshot,label);
  assert.doesNotMatch(message,/热机床 −|成就 \+/,label);
  if(timing===1 && field==='购买等级') {
    assert.ok(base.awaitingCheck);
    step(center(target));
    assert.deepEqual(saved,snapshot);
  }
  assert.equal(base.awaitingCheck,false,label);
  assert.equal(base['notice'],null,label);
  assert.deepEqual(game.records,replacement,label);
  if(timing===2 && field==='余额') {
    assert.deepEqual([game.records.credits,game.records.base.F1],[1000,1]);
    assert.match(step(center(buy)),/热机床 −160/);
    assert.deepEqual([game.records.credits,game.records.base.F1],[840,2]);
  }
  step(undefined,'Escape');
}
report('换档 6 组 × 派发、交易、写后读回，主备原文和全部写入次数通过');
// v1.8.0：只在交易内部读到异档，下一次又读到原报价，五种偏差都必须保留待核对。
const differences=['同局换档','别的节点','等级','余额','成就'];
for (const fault of ['验价双读','内部主读','交易主读','回读双读','仅写备档','回读换档',
  ...differences.flatMap(field=>['内部'+field,'回读'+field])]) {
  openBase(rich);
  const read=localStorage.getItem, write=localStorage.setItem;
  let count=0, written=false;
  const writes:string[]=[];
  const internal=differences.some(field=>fault==='内部'+field);
  const original=new Map(saved);
  localStorage.getItem=k=>{
    if(k===key) count++;
    if(k===key || k===key+'.bak'){
      if ((fault==='验价双读' && count===1) || (fault==='回读双读' && written) ||
          (fault==='交易主读' && count===2 && k===key) ||
          (fault==='内部主读' && count===1 && k===key)) throw Error('拒读');
      // 写后读回偏差且复查禁读时，保留原来的待核对保护。复查能读到异档的情况由上表覆盖。
      if (written && count>3 && fault.startsWith('回读')) throw Error('复查禁读');
      if (fault==='回读换档' && written) return JSON.stringify({...rich,credits:740});
      if ((internal ? count===2 && !written : written) && k===key) {
        const actual=JSON.parse(read(k)!);
        if(fault.endsWith('同局换档')) actual.levelProgress={l01:1};
        if(fault.endsWith('别的节点')) actual.base.S1=1;
        if(fault.endsWith('等级')) {
          actual.base.F1=0;
          if(internal) actual.credits=840;
        }
        if(fault.endsWith('余额')) actual.credits++;
        if(fault.endsWith('成就')) actual.achievements.firstBase=2;
        return JSON.stringify(actual);
      }
    }
    return read(k);
  };
  localStorage.setItem=(k,v)=>{
    writes.push(k);
    if (fault==='仅写备档' && k===key) throw Error('主档拒写');
    write(k,v);
    if (k===key || k===key+'.bak') written=true;
  };
  const message=step(center(buy));
  storage();
  if (internal) {
    assert.deepEqual(writes,[],fault+' 不得尝试写入');
    assert.equal(count,3,fault);
    assert.deepEqual(saved,original,fault);
  }
  assert.equal(outcomes.at(-1),'check',fault);
  assert.ok(base.awaitingCheck,fault);
  assert.match(message,/未确认.*核对/);
  assert.doesNotMatch(message,/请重试|热机床 −/);
  assert.match(message,/900.*购买未确认.*核对存档/);
  assert.match(message,/升级 160.*核对存档.*不扣信用点/);
  assert.equal(game.records.credits,900,fault);
  const main=JSON.parse(saved.get(key)!);
  if(fault==='回读双读') assert.deepEqual([main.credits,main.base.F1],[740,2]);
  if(fault==='验价双读' || fault==='交易主读' || fault==='仅写备档') assert.equal(main.credits,900);
  if(fault==='仅写备档') assert.equal(JSON.parse(saved.get(key+'.bak')!).credits,740);
  const after=new Map(saved);
  storage(true);
  assert.match(step(center(buy)),/未确认/);
  assert.match(step(center(target)),/未确认/);
  for (const code of ['Enter','Space','NumpadEnter']) assert.match(step(undefined,code),/未确认/);
  assert.deepEqual(saved,after,'没核实前不能重复购买');
  storage();
  assert.doesNotMatch(step(center(target)),/未确认/);
  assert.deepEqual(saved,after,'核对成功的这一笔也不能扣款');
  assert.equal(base.awaitingCheck,false);
  assert.deepEqual(game.records,main);
  step(undefined,'Escape');
}
openBase({...records,achievements:{}});
assert.match(step(center(buy)),/热机床 −100 · 第一次改装 \+50 · 其他成就 \+50/);
assert.equal(game.records.credits,140);
assert.equal(game.records.base.F1,1);
// v1.8.0：可明确拆分的回执总额必须等于扣除价格后的实际增量。
const ordinary=base['notice']!.message;
assert.equal([...ordinary.matchAll(/\+(\d+)/g)].reduce((n,m)=>n+Number(m[1]),0),game.records.credits-records.credits+100);
step(undefined,'Escape');
const cap=999999999999;
// v1.8.0：旧档余额会在写入时规整。实收与名义奖励不符时只说明上限，不分摊金额。
for (const excess of [0,50,200]) for (const paid of [false,true]) {
  const achievements=paid ? {...records.achievements,firstBase:1} : records.achievements;
  openBase({...records,achievements,credits:cap+excess,totalKills:5000,totalCredits:10000});
  const text=step(center(buy));
  const receipt=base['notice']!.message;
  assert.ok(Object.keys(game.records.achievements).length>3);
  assert.ok(game.records.achievements.firstBase);
  assert.equal(game.records.credits,cap);
  assert.equal(game.records.credits-(cap+excess)+100,100-excess);
  assert.equal(game.records.totalCredits,10100);
  assert.match(receipt,/^热机床 −100 · 成就已入账（钱包已达上限）$/);
  assert.ok(text.includes(receipt));
  step(undefined,'Escape');
}
report('R2、A2 初读与验收异常、部分写入、进度和成就核验、旧档多项奖励通过');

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
// v1.8.0：模拟按住、移动和取消时不计入主机挂起时间。
let elapsed=0;
using _clock = inputClock(() => elapsed);
const frame=(dt=0.04)=>{
  elapsed+=dt*1000;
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
    // v1.8.0：页面收到实际的换档通知时必须同时作废排队和未抬手的触点，仍保留原报价。
    if(!bought) window.dispatchEvent(Object.assign(new Event('storage'),{key}));
    const feedback=frame();
    if(held) pointer('up',244,second,kind);
    frame();frame();
    if(bought) {
      checkPurchase(850,1,0);
      assert.equal(game.records.base.damage,0,'另一张已显示的升级键也需重新按下');
      assert.match(base.pressTarget({x:244,y:488}),/^F2\/buy\/150\//);
    } else {
      assert.doesNotMatch(feedback,/热机床 −/);
      assert.equal(base['notice'],null);
      assert.deepEqual(copies(),old,'旧手势不能改写新档');
      assert.deepEqual(game.records,mode==='同余额换档'?funded:records);
      press('Escape');
      assert.equal(game.fsm.state,'menu');
      step(center(title['baseRect']!));
      frame(0.8);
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
// v1.8.0：分别覆盖无通知、通知迟于处理帧、先通知再按及交易内部换档。排队点击与未抬手触点都不能跨报价。
for (const kind of ['touch','pen','mouse']) for (const held of [false,true]) {
  for (const timing of ['无通知','延迟','已通知后重按','交易内换档']) for (const mode of ['余额','进度','备档']) {
    openBase(mode==='进度'?funded:records);
    const fresh={...funded,levelProgress:mode==='余额'?funded.levelProgress:{l01:1}};
    const notify=()=>window.dispatchEvent(Object.assign(new Event('storage'),{key}));
    const replace=()=>{
      saved.set(key,mode==='备档'?'{':JSON.stringify(fresh));
      saved.set(key+'.bak',JSON.stringify(fresh));
      return copies();
    };
    let old:ReturnType<typeof copies> | undefined;
    const read=localStorage.getItem;
    let reads=0;
    if(timing==='交易内换档') localStorage.getItem=k=>{
      if(k===key && ++reads===2) old=replace();
      return read(k);
    };
    else old=replace();
    if (timing==='已通知后重按') notify();
    pointer('down',244,364,kind);pointer('up',244,364,kind);
    pointer('down',244,364,kind);
    if (!held) pointer('up',244,364,kind);
    assert.doesNotMatch(frame(),/热机床 −/);
    localStorage.getItem=read;
    assert.ok(old);
    if (timing==='延迟') notify();
    if (held) pointer('up',244,364,kind);
    frame();frame();
    assert.deepEqual(copies(),old,[timing,mode,kind,held].join('/'));
    assert.deepEqual(game.records,fresh);
    assert.equal(base['notice'],null);
    pointer('down',244,364,kind);pointer('up',244,364,kind);frame();
    checkPurchase(850,1,0);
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
    const world=currentWorld();
    world.bossesKilled=world.level.bosses.length;
    game.endRun(world);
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
const before=attempts.length;
press('Enter');
assert.equal(attempts.length,before,'尚未画出的焦点');
frame(0.5);press('Enter');
assert.equal(attempts.length,before+1);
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
  const count=attempts.length;
  const held=['touch','pen','mouse'].includes(code);
  const p=center(base['actions'](base['visibleRects']()[9]!).buy);
  if(held) pointer('down',p.x,p.y,code);
  const shown=held?frame(0.02):press(code,0.02);
  assert.equal(Math.round(base['time']*1000),460);
  assert.equal(attempts.length,count,code+' 首次显示帧只预览');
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
const firstRun=currentWorld();
assert.equal(firstRun.levelIndex,0);
assert.equal(firstRun.difficultyTier,0);
assert.equal(firstRun.mutations.length,0);
report('S4-4 两键、误触、主档拒写、双拒写、首购、差额通过');
report('出发前五页回归通过，'+views.length+' 种尺寸');
