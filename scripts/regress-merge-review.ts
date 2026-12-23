// v1.8.0：仓库返回时作废旧页面的触点。首通入口区分清空存档、读取异常、主备损坏。
import assert from 'node:assert/strict';
import type { Input } from '../src/systems/Input';
import type { TitleScreen } from '../src/ui/TitleScreen';
import { game, resize } from './lib/shell';
import { saved, storage } from './lib/hud';

const key='ember-swarm.records.v1';
const seed={...game.records,runs:1,credits:140,levelProgress:{l01:1}};
for (const k of [key,key+'.bak']) saved.set(k,JSON.stringify(seed));
window.dispatchEvent(Object.assign(new Event('storage'),{key}));
resize(390,844);
const el=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:390,height:844})});
const GameInput=game.input.constructor as new (target:HTMLElement)=>Input;
const pad=game.input=new GameInput(el as unknown as HTMLElement);
pad.joystickEnabled=false;
function frame() {
  game.update(0.8);
  game.draw(0);
  pad.endFrame();
}
function press(code:string) {
  for (const type of ['keydown','keyup']) window.dispatchEvent(Object.assign(new Event(type),{code,key:code}));
  frame();
}
frame();
for (const pointerType of ['touch','pen','mouse']) {
  const {x,y,w,h}=(game as typeof game & {title:TitleScreen}).title['primary'];
  const point={pointerType,pointerId:17,clientX:x+w/2,clientY:y+h/2,button:0};
  const pointer=(type:string)=>{
    el.dispatchEvent(Object.assign(new Event('pointer'+type),point));
    if (pointerType==='mouse') (type==='up'?window:el).dispatchEvent(Object.assign(new Event('mouse'+type),point));
  };
  press('KeyS');
  frame();
  assert.equal(game.fsm.state,'save');
  pointer('down');
  assert.ok(pad.pointerDown);
  press('Escape');
  assert.equal(game.fsm.state,'menu');
  assert.equal(pad.pointerDown,null);
  pointer('up');
  frame();
  assert.equal(game.fsm.state,'menu');
}
const vault=game.saveScreen;
saved.clear();
assert.equal(vault.open('save',seed),'changed');
storage(true);
assert.equal(vault.open('save',seed),'unavailable');
storage();
saved.set(key,'{');
assert.equal(vault.open('save',seed),'unavailable');
saved.set(key+'.bak',JSON.stringify(seed));
assert.equal(vault.open('save',seed),'ready');
process.stdout.write('仓库换页、清空与主备读取边界通过\n');
