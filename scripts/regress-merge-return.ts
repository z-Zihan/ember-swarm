// v1.8.0：失锁回标题要重新取进度，暂停、选卡回战斗只保留已有摇杆。
import assert from 'node:assert/strict';
import type { Input } from '../src/systems/Input';
import type { MutationScreen } from '../src/ui/MutationScreen';
import type { PauseMenu } from '../src/ui/PauseMenu';
import type { TitleScreen } from '../src/ui/TitleScreen';
import type { LevelUpScreen } from '../src/ui/LevelUpScreen';
import type { Rect } from '../src/ui/widgets';
import { labels, saved, storage } from './lib/hud';
import { inputClock, withSeed } from './lib/controls';
import { assertWolfDrawn, game, resize, seededLevelUp } from './lib/shell';

const ui=game as typeof game & {
  title:TitleScreen; mutation:MutationScreen; pause:PauseMenu; levelUp:LevelUpScreen; runTier:number; futureSave:boolean;
};
const key='ember-swarm.records.v1', bak=key+'.bak';
const main={...game.records,runs:8,credits:900,levelProgress:{l01:1}};
const backup={...game.records,runs:5,credits:300};
const el=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:390,height:844})});
const GameInput=game.input.constructor as new (target:HTMLElement)=>Input;
const pad=game.input=new GameInput(el as unknown as HTMLElement);
pad.joystickEnabled=false;
resize(390,844);
let now=10;
// v1.8.0：跨帧触点与战斗共用模拟时钟。
using _clock = inputClock(() => now);
function tick(n=1) {
  for(let i=0;i<n;i++) {
    labels.length=0;
    game.frame(now+=32);
  }
}
function press(code:string) {
  for (const type of ['keydown','keyup']) window.dispatchEvent(Object.assign(new Event(type),{code,key:code}));
  tick();
}
function touch(type:string,x:number,y:number,pointerId=2) {
  el.dispatchEvent(Object.assign(new Event('pointer'+type),{pointerType:'touch',pointerId,clientX:x,clientY:y,button:0}));
}
function tap({x,y,w,h}:Rect) {
  for(const type of ['down','up']) touch(type,x+w/2,y+h/2,1);
}
function seed() {
  saved.set(key,JSON.stringify(main));
  saved.set(bak,JSON.stringify(backup));
  window.dispatchEvent(Object.assign(new Event('storage'),{key}));
  game.runLevel=1;
  ui.runTier=0;
  tick(32);
}
// v1.8.0：选角确认、异变出发、结算重开是三个会因失锁而返回标题的入口。
for(const route of ['character','mutation','gameover']) for(const fault of ['主档禁读','主备禁读','主档缺失','确实失锁']) {
  seed();
  if(route==='character') { press('KeyB'); tick(25); }
  press('Enter');
  tick(25);
  if(route==='gameover') {
    press('Enter');
    assert.equal(game.fsm.state,'playing');
    game.endRun(game.world);
    tick(36);
    saved.set(key,JSON.stringify(main));
    saved.set(bak,JSON.stringify(backup));
  }
  assert.equal(game.fsm.state,route);
  if(fault==='确实失锁') saved.set(key,JSON.stringify(backup));
  const before=new Map(saved);
  const read=localStorage.getItem;
  let reads=0;
  localStorage.getItem=k=>{
    if(k===key) reads++;
    if(reads===1 && (k===key || k===bak)) {
      if(fault==='主备禁读' || (k===key && fault==='主档禁读')) throw Error('暂时禁读');
      if(k===key && fault==='主档缺失') return null;
    }
    return read(k);
  };
  try { press('Enter'); } finally { storage(); }
  assert.equal(game.fsm.state,'menu',fault);
  assert.ok(!game.world);
  tick(32);
  const locked=fault==='确实失锁';
  const expected=locked?backup:main;
  assert.deepEqual(game.records,expected,fault);
  assert.deepEqual(saved,before);
  assert.equal(ui.title.locked,locked);
  assert.equal(ui.futureSave,false);
  const text=labels.map(l=>l.text).join('|');
  assert.ok(text.includes(String(expected.credits)),text);
  assert.ok(text.includes(locked?'后解锁':'第 2 关'),text);
  assert.doesNotMatch(text,/立即开战|武器自动攻击|新版存档只读/);
  assert.ok(reads>=2);
}
process.stdout.write('选角、异变、重开 × 主档禁读、双禁读、短暂缺失和确实失锁，标题进度与主档一致\n');

seed();
press('Enter');
tick(25);
// v1.8.0：异变开局不是继续战斗。旧页左指和拖动都必须作废。
tap(ui.mutation['button']);
touch('down',71,603);
assert.ok(pad.pointerDown);
// v1.8.0：固定开局赠品，再逐手固定升级抽牌。
withSeed(1,tick);
assert.equal(game.fsm.state,'playing');
assert.equal(pad.joystick,null);
touch('move',148,620);
assert.equal(pad.moveAxis().x,0);
touch('up',148,620);
assert.equal(pad.joystick,null);
assert.equal(pad.dragDY,0);
assert.equal(pad.consumeClick(),null);
const world=game.world;
world.player.invuln=60;
tick(3);
for(const page of ['paused','levelup']) {
  // v1.8.0：按住旧菜单的真实触区，用键盘继续游戏或选第一张卡，手指不能变成摇杆。
  const control=page==='paused'?'按住返回标题':'按住第二张卡';
  for(const mode of ['已有摇杆',control,'提前按住','同帧落指','重新落指','右侧旧触点','取消','拖动']) {
    const label=page+' '+mode;
    if(mode==='已有摇杆') {
      touch('down',71,603);
      touch('move',148,603);
      tick();
      assert.ok(pad.joystick);
    }
    if(page==='paused') press('Escape');
    else {
      world.player.pendingLevelUps=1;
      seededLevelUp(2070+world.levelUpCount,tick);
    }
    // v1.8.0：第二关的第一手必出烬狼，继续用真实触点选中。
    if(page==='levelup' && mode==='已有摇杆') assertWolfDrawn(()=>tick(28));
    else tick(28);
    assert.equal(game.fsm.state,page,label);
    assert.equal(pad.joystickEnabled,false,label);
    assert.equal(pad['joyId'],mode==='已有摇杆'?2:null,label);
    const count=world.levelUpCount;
    const start=world.player.x, startY=world.player.y;
    const rects=page==='paused'?ui.pause['menu'].getRects():ui.levelUp['rects'];
    const old=mode===control?rects[1]:null;
    if(mode===control) assert.ok(old,label);
    const x=old?old.x+old.w*0.24:mode==='右侧旧触点'?280:71;
    const y=old?old.y+old.h/2:603;
    if(mode==='同帧落指' || mode==='已有摇杆') {
      tap(rects[0]!);
      if(mode==='同帧落指') touch('down',x,y);
      tick();
    } else {
      if(mode!=='重新落指') {
        touch('down',x,y);
        if(mode==='取消') touch('cancel',x,y);
        if(mode==='拖动') touch('move',x,y-100);
        tick();
        if(old) {
          assert.ok(x<game.renderer.width*0.55,label);
          assert.equal(pad['tapDown']?.id,2,label);
          assert.equal(pad.joystick,null,label);
        }
      }
      press(page==='paused'?'Escape':'Digit1');
    }
    assert.equal(game.fsm.state,'playing',label);
    assert.equal(pad.joystickEnabled,true,label);
    assert.equal(pad.pointerDown,null,label);
    assert.equal(pad['joyId'],mode==='已有摇杆'?2:null,label);
    if(mode==='重新落指') touch('down',x,y);
    const active=mode==='已有摇杆' || mode==='重新落指';
    // 旧触点同时横移和纵移，能检出未释放的拖动归属。
    const endY=old?y-24:y;
    touch('move',x+77,endY);
    assert.equal(!!pad.joystick,active,label);
    assert.equal(pad.dragDY,0,label);
    assert.equal(pad.dragStart,null,label);
    assert.equal(pad.moveAxis().x>0,active,label);
    if(!active) assert.deepEqual(pad.moveAxis(),{x:0,y:0},label);
    tick(2);
    assert.equal(world.player.x>start,active,label);
    if(!active) assert.deepEqual([world.player.x,world.player.y],[start,startY],label);
    touch('up',x+77,endY);
    assert.equal(pad.joystick,null);
    assert.deepEqual(pad.moveAxis(),{x:0,y:0},label);
    assert.equal(pad.dragDY,0,label);
    assert.equal(pad.dragStart,null,label);
    assert.equal(pad.consumeClick(),null);
    tick(2);
    assert.equal(game.fsm.state,'playing',label);
    if(!active) assert.deepEqual([world.player.x,world.player.y],[start,startY],label);
    assert.equal(world.levelUpCount,count+(page==='levelup'?1:0),label);
  }
}
process.stdout.write('暂停、选卡 × 8 种触点，摇杆归属、移动、抬手和升级次数通过\n');
// v1.8.0：结算结束的是上一局，原摇杆不能带进重开。
touch('down',71,603);
touch('move',148,603);
assert.ok(pad.joystick);
game.endRun(world);
assert.equal(pad.joystick,null);
tick(36);
touch('down',71,603,3);
press('Enter');
assert.equal(game.fsm.state,'playing');
assert.equal(pad.joystick,null);
touch('up',71,603,3);
touch('move',171,603);
touch('up',171,603);
assert.equal(pad.moveAxis().x,0);
assert.equal(pad.consumeClick(),null);
// v1.8.0：暂停后直接退出也必须释放原摇杆，回标题再松手不能产生点击。
touch('down',71,603);
touch('move',148,603);
press('Escape');
tick(28);
assert.equal(game.fsm.state,'paused');
assert.equal(pad['joyId'],2);
for(let i=0;i<2;i++) {
  tap(ui.pause['menu'].getRects()[1]!);
  tick();
}
assert.equal(game.fsm.state,'menu');
assert.equal(pad.joystick,null);
touch('up',148,603);
assert.equal(pad.consumeClick(),null);
assert.deepEqual(pad.moveAxis(),{x:0,y:0});
