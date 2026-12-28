// v1.8.0：从升级页的真实输入入口验证首次提示、预选与封条，保留原规则脚本对提交的独立检查。
import assert from 'node:assert/strict';
import { inputClock, seededRandom } from './lib/controls';
import { createServer } from 'vite';
import type { Rect } from '../src/ui/widgets';
import type { Input } from '../src/systems/Input';

// v1.8.0：载入入口类时只跳过挂载 DOM 的启动段，用旧画布模拟升级中旋转手机。
Object.assign(globalThis,{__APP_VERSION__:'test',window:Object.assign(new EventTarget(),{location:{search:''}})});
const loader = await createServer({ configFile: false, plugins: [{
  name: 'upgrade-screen-check', enforce: 'pre',
  transform(src,id) {
    if (!id.endsWith('/src/main.ts')) return;
    const end = src.indexOf("const canvas = document.getElementById('game')");
    assert.ok(end > 0);
    return src.slice(0,end) + 'export { Game };';
  },
}], server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const [game, up, ui, widgets, main, inputs, rewards] = await Promise.all([
  '/src/game/World.ts','/src/systems/Upgrades.ts','/src/ui/LevelUpScreen.ts','/src/ui/widgets.ts','/src/main.ts','/src/systems/Input.ts','/src/systems/Rewards.ts',
].map(p=>loader.ssrLoadModule(p))).finally(()=>loader.close());
const { World } = game! as typeof import('../src/game/World');
const { rollUpgrades, markedKey, passiveOption } = up! as typeof import('../src/systems/Upgrades');
const { Input: GameInput } = inputs! as typeof import('../src/systems/Input');
const { LevelUpScreen } = ui! as typeof import('../src/ui/LevelUpScreen');
const { toggleQuickPick, quickPickEnabled } = widgets! as typeof import('../src/ui/widgets');

const saved = new Map<string,string>();
let blocked = false;
Object.defineProperty(globalThis, 'localStorage', {configurable:true,value:{
  getItem(key:string) { if (blocked) throw Error('禁读'); return saved.get(key) ?? null; },
  setItem(key:string,val:string) { if (blocked) throw Error('禁写'); saved.set(key,val); },
}});
const audio = new Proxy({}, {get:()=>()=>{}}) as unknown as ConstructorParameters<typeof World>[0];
// v1.8.0：开局、重掷、失效换牌、连续升级与封条走同一条可重放序列。
using _sequence = seededRandom(1);
const world = new World(audio, [], undefined, undefined, 'survivor');
world.player.addXp(world.player.xpToNext);
const hand = rollUpgrades(world);
const center = (r:Rect) => ({x:r.x+r.w/2,y:r.y+r.h/2});
const screen = new LevelUpScreen();
const step = (click: ReturnType<typeof center>|null = null,dt=0.1, changes:Partial<Input>={})=>screen.update(dt,{
  isTouch:true,showKeyHints:false,pressedAny:()=>false, consumeClick:()=>click, ...changes,
} as unknown as Input,390,844);
const labels:string[]=[];
const corners:number[][]=[];
const canvas = new Proxy({
  font:'', measureText(s:string){return {width:s.length*12};},
  fillText(s:string){labels.push(s);},
  quadraticCurveTo(x:number,y:number){corners.push([x,y]);},
  createLinearGradient(){return {addColorStop(){}};},
  createRadialGradient(){return {addColorStop(){}};},
},{get:(obj,k)=>Reflect.get(obj,k)??(()=>{})}) as unknown as CanvasRenderingContext2D;
Object.assign(globalThis,{document:{createElement:()=>({getContext:()=>canvas})}});
const renderer = {
  canvas:{width:390,height:844},width:390,height:844,dprScale:1,
  // v1.8.0：像素尺寸已在判断快照复用前同步。
  syncResolution(){this.canvas.width=this.width;this.canvas.height=this.height;},
  beginFrame(){},
  drawWorld(){},drawAtmosphere(){},drawBloodMoon(){},drawStormEdge(){},
};
const frozen = {renderer,world,fsm:{state:'levelup'}};
const snap = () => main!.Game.prototype.worldSnapshot.call(frozen,canvas);
snap();
Object.assign(renderer,{width:844,height:390});
snap();
assert.deepEqual(renderer.canvas,{width:844,height:390},'停在升级页旋转后仍在旧画布上画卡');
const paint = () => {
  labels.length=corners.length=0;
  screen.draw(canvas,390,844,world.player.level);
  return labels.join(' / ');
};
screen.open(hand,world);
step(null,0.2);
const card = ()=>center(screen['rects'][0]!);
assert.equal(step(card(),0.3),null);
assert.equal(screen['tapped'],null);
step(null,0.2);
assert.match(paint(),/经验满了 · 已暂停 · 选 1 张/);
assert.match(paint(),/已暂停 · 点卡立即选/);
assert.match(paint(),/先预览/);
assert.equal(step(card()),hand[0]);
const toggle = ()=>step(center(screen['previewRect']!));
assert.equal(toggle(),null);
assert.equal(saved.get('ember.quickPick'),'0');
assert.doesNotMatch(paint(),/点卡立即选/);
assert.equal(step(card()),null);
assert.equal(screen['tapped'],hand[0]);
assert.equal(step(center(screen['confirmRect']!)),hand[0]);
toggle();
assert.equal(screen['tapped'],null);
assert.equal(step(card()),hand[0]);
screen.reset();
screen.open(hand,world);
step(null,0.7);
assert.doesNotMatch(paint(),/经验满了|点卡立即选/);
assert.equal(step(card()),hand[0]);
const reopened = new LevelUpScreen();
reopened.open(hand,world);
assert.equal(reopened['first'],false,'新页面沿用已显示的标记');

// 首次提示与快速偏好分开记。暂停页先关快速选卡，首张卡必须先预选。
saved.clear();
toggleQuickPick();
const first = new LevelUpScreen();
first.open(hand,world);
const touch = (click:ReturnType<typeof center>|null)=>first.update(0.7,{
  showKeyHints:false,pressedAny:()=>false,consumeClick:()=>click,
} as unknown as Input,390,844);
touch(null);
labels.length=0;
first.draw(canvas,390,844,2);
assert.match(labels.join(''),/经验满了/);
assert.doesNotMatch(labels.join(''),/点卡立即选/);
assert.equal(touch(center(first['rects'][0]!)),null);
assert.equal(first['tapped'],hand[0]);
blocked=true;
assert.equal(touch(center(first['previewRect']!)),null);
assert.equal(quickPickEnabled(),true);
const denied = new LevelUpScreen();
denied.open(hand,world);
const act = ()=>denied.update(0.7,{showKeyHints:false,pressedAny:()=>false,consumeClick:()=>null} as unknown as Input,390,844);
act();
assert.ok(denied['previewRect']);
denied.open(hand,world);
act();
assert.equal(denied['previewRect'],null);
blocked=false;

// v1.8.0：外接键盘不撤掉触屏底栏。检查画出的选中框、按钮名字和提交后真正升级的被动。
const keys = (code:string):Partial<Input> => ({showKeyHints:true, pressedAny:(...codes)=>codes.includes(code)});
const frames:number[][]=[];
const focusCanvas = new Proxy(canvas,{get(obj,k){
  if (k==='fillRect') return (...args:number[])=>frames.push(args);
  return Reflect.get(obj,k);
}});
const ids = ['power','magnet','regen'] as const;
let mixed=0;
for (const fast of [false,true]) for (const tapFirst of [false,true]) {
  for (const nav of ['ArrowRight','ArrowLeft','KeyD','KeyA']) for (const commit of ['Enter','Space','NumpadEnter','按钮']) {
    if (fast && (tapFirst || commit==='按钮')) continue;
    if (quickPickEnabled()!==fast) toggleQuickPick();
    const run = new World(audio, [], undefined, undefined, 'survivor');
    const choices = ids.map(id=>passiveOption(id,0));
    screen.open(choices,run);
    step(null,0.7,keys(''));
    if (tapFirst) assert.equal(step(card()),null);
    assert.equal(step(null,0.1,keys(nav)),null);
    const target = nav==='ArrowRight'||nav==='KeyD'?1:2;
    const rect = screen['rects'][target]!;
    labels.length=frames.length=0;
    screen.draw(focusCanvas,390,844,2);
    assert.ok(frames.some(([x,y,w,h])=>x===rect.x-7&&y===rect.y-7&&w===14&&h===2),nav+' 未显示选中框');
    assert.equal(!!screen['confirmRect'],!fast);
    if (!fast) assert.ok(labels.includes('强化：'+choices[target]!.title),labels.join('/'));
    const pick = commit==='按钮'?step(center(screen['confirmRect']!)):step(null,0.1,keys(commit));
    assert.ok(pick);
    assert.notEqual(pick.apply(run),false);
    assert.deepEqual(ids.map(id=>run.player.passiveLevels[id]),ids.map((_,i)=>Number(i===target)),nav+commit);
    mixed++;
  }
}
screen.open(hand,world);
assert.equal(step(null,0.7,keys('Enter')),null,'触屏没有可见焦点不能直接提交');
assert.equal(step(null,0.1,keys('Enter')),hand[0]);
screen.open(hand,world);
assert.equal(step(null,0.7,{...keys('Enter'),isTouch:false}),hand[0]);

// v1.8.0：初次决策的换牌不结束引导，只有成功提交后连升的下一手才结束。
saved.clear();
const intro = new LevelUpScreen();
const run = new World(audio, [], undefined, undefined, 'survivor');
run.player.pendingLevelUps=2;
run.rewards.rerolls=2;
intro.open(rollUpgrades(run),run);
intro.onReroll=()=>rollUpgrades(run);
const advance = (code='', click:ReturnType<typeof center>|null=null)=>{
  const input = {isTouch:true,...keys(code),consumeClick:()=>click,clearClicks(){}};
  main!.Game.prototype.update.call({input,renderer,world:run,levelUp:intro,audio,fsm:{state:'levelup'}},0.7);
};
Object.assign(renderer,{width:390,height:844});
advance();
advance('KeyR');
advance();
assert.ok(intro['previewRect'],'首次键盘重掷后仍能先预览');
advance('',center(intro['rerollRect']!));
advance();
assert.ok(intro['previewRect'],'首次触屏重掷后仍能先预览');
intro['options'][0]={...intro['options'][0]!,apply:()=>false};
advance('Digit1');
advance();
assert.ok(intro['previewRect'],'失效换牌后仍能先预览');
assert.equal(run.levelUpCount,0);
advance('Digit1');
advance();
assert.equal(run.levelUpCount,1);
assert.equal(intro['previewRect'],null);

// v1.8.0：同一局从角标到签约、热汤、下一手，额外验证手牌打开后才失效的提交。
const { applyReward, REWARD_BY_ID } = rewards! as typeof import('../src/systems/Rewards');
const randomBeforeDuel = Math.random;
for (const path of ['签约', '邮袋', '失效', '满血', '差一点五']) {
  let seed = 8894;
  Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
  const w = new World(audio, [], undefined, undefined, 'survivor');
  w.player.base = {...w.player.base!, E5:1};
  w.time = 110;
  w.levelUpCount = 7;
  w.heldItemOfferHand = 6;
  w.player.level = 10;
  w.player.pendingLevelUps = 2;
  w.player.hp = path === '满血' ? 100 : path === '差一点五' ? 98.5 : 60;
  w.rewards.owned.add('P24');
  w.spawner['spawnBoss'](w,3,'emberbrood');
  const page = new LevelUpScreen();
  page.onReroll = () => rollUpgrades(w);
  page.open(rollUpgrades(w),w);
  const cards = () => page['options'].map(o => o.key);
  assert.deepEqual(cards().slice(1), ['reward:U06','reward:Q6']);
  if (path === '邮袋') w.rewards.owned.add('P12');
  const fsm = {state:'levelup',go(next:string){this.state=next;}};
  const act = (code='', click:ReturnType<typeof center>|null=null) => {
    const input = {isTouch:true,...keys(code),consumeClick:()=>click,clearClicks(){}};
    main!.Game.prototype.update.call({input,renderer,world:w,levelUp:page,audio,fsm},0.7);
  };
  const soup = () => w.texts['ring'].filter(t=>t.life>0 && t.text.startsWith('热汤')).map(t=>t.text);
  if (path === '满血' || path === '差一点五') {
    act('Digit1');
    assert.deepEqual(soup(),path === '满血' ? [] : ['热汤 +1.5']);
    continue;
  }
  act();
  act('',center(page['cornerRects'][1]!));
  assert.equal(markedKey(w),'reward:U06');
  if (path === '失效') {
    applyReward(REWARD_BY_ID.get('Q6')!, w);
    act('Digit2');
    assert.deepEqual([w.levelUpCount,w.player.pendingLevelUps],[7,2]);
  } else {
    act('Digit3');
    assert.deepEqual([w.levelUpCount,w.player.pendingLevelUps],[8,1]);
  }
  assert.equal(w.player.hp,60);
  assert.ok(w.player.healBlocked);
  assert.deepEqual(soup(),[]);
  assert.equal(page['cornerMode'](),'pin');
  for (const key of ['', 'KeyR']) {
    w.rewards.rerolls = 1;
    act(key);
    assert.equal(cards().length,3);
    assert.ok(!cards().includes('reward:U06'));
    if (key) assert.equal(w.rewards.rerolls,0);
  }
  act('Digit1');
  assert.equal(w.player.pendingLevelUps,path === '失效' ? 1 : 0);
  assert.equal(fsm.state,path === '失效' ? 'levelup' : 'playing');
  assert.equal(w.rewards.storedReplay,null);
}
Math.random = randomBeforeDuel;

// 封条优先于钉卡。点角标外缘，移开、撤销、换手、再次点同一张，只有最后一次扣封条。
world.boss=world.spawnEnemy(world.enemyDefOf('emberbrood'),200,0,1,1);
world.rewards.owned.add('P24');
world.banishPending=true;
world.rewards.rerolls=1;
screen.onReroll=()=>rollUpgrades(world);
screen.open(rollUpgrades(world),world);
step(null,0.7);
const corner = (i=0)=>screen['cornerRects'][i]!;
const seal = (i=0)=>step({x:corner(i).x+2,y:corner(i).y+2});
const idle = ()=>assert.deepEqual([world.banishPending,world.banished['sealed'].size,world.banishCount],[true,0,0]);
paint();
for (const r of screen['cornerRects']) {
  assert.ok(r);
  assert.deepEqual([r.w,r.h],[44,44]);
  for (const x of [r.x,r.x+44]) for (const y of [r.y,r.y+44]) {
    assert.ok(corners.some(([cx,cy])=>cx===x && cy===y),'按钮实绘外框和触区不一致');
  }
}
assert.equal(seal(),null);
idle();
assert.ok(paint().includes('确认封掉 '+screen['options'][0]!.title));
step(null,0.1,{mouseMoved:true,mouse:card(),showKeyHints:true,isTouch:false});
assert.doesNotMatch(paint(),/确认封掉/);
step();
seal();
idle();
step(null,0.1,{pointerDown:card()});
assert.doesNotMatch(paint(),/确认封掉/);
assert.equal(step(card()),null,'按下取消封条后，抬起不能穿透成快速选卡');
seal();
step(null,0.1,{pointerCancelled:true});
assert.doesNotMatch(paint(),/确认封掉/);
seal();
step({x:corner().x+1,y:corner().y+1},0.1,{mouse:{x:corner().x-1,y:corner().y+1}});
idle();
assert.doesNotMatch(paint(),/确认封掉/);
seal();
idle();
seal(1);
idle();
assert.ok(paint().includes('确认封掉 '+screen['options'][1]!.title));
step(center(screen['rerollRect']!));
step(null,0.7);
assert.doesNotMatch(paint(),/确认封掉/);
const key=screen['options'][0]!.key;
// v1.8.0：经过真实输入队列。手指离开后返回，即使四个事件全在同一帧也不能重开确认。
const target = Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:390,height:844})});
const pad = new GameInput(target as unknown as HTMLElement);
pad.joystickEnabled=false;
const pointer = (type:string,x:number,y:number,kind='touch')=>target.dispatchEvent(Object.assign(new Event('pointer'+type),{
  pointerType:kind,pointerId:7,clientX:x,clientY:y,
}));
// v1.8.0：跨帧封条手势按每帧 50 毫秒推进。
let elapsed=0;
using _clock = inputClock(() => elapsed);
const frame = ()=>{
  elapsed+=50;
  const picked=screen.update(0.05,pad,390,844);
  pad.endFrame();
  return picked;
};
const x=corner().x+2, y=corner().y+10;
assert.equal(x,330);
const pressSeal = ()=>{
  pointer('down',x,y);
  pointer('up',x,y);
  assert.equal(frame(),null);
};
for (const kind of ['touch','pen']) for (const across of [false,true]) {
  pressSeal();
  assert.ok(screen['sealing']);
  pointer('down',330,y,kind);
  pointer('move',320,y,kind);
  if (across) {assert.equal(frame(),null);assert.equal(screen['sealing'],null);}
  pointer('move',330,y,kind);
  pointer('up',330,y,kind);
  assert.equal(frame(),null);
  assert.equal(screen['sealing'],null);
  idle();
}
// 两次移动在同帧，抬手在下一帧。离开任意一条边都应立即取消。
for (const [dx,dy] of [[-10,0],[10,0],[0,-10],[0,10]] as const) {
  const sx=corner().x+(dx>0?42:2), sy=corner().y+(dy>0?42:2);
  pressSeal();
  pointer('down',sx,sy);
  pointer('move',sx+dx,sy+dy);
  pointer('move',sx,sy);
  assert.equal(frame(),null);
  assert.equal(screen['sealing'],null);
  pointer('up',sx,sy);
  assert.equal(frame(),null);
  assert.equal(screen['sealing'],null);
  idle();
}
pressSeal();
pointer('down',x,y);
pointer('up',x-10,y);
assert.equal(frame(),null);
assert.equal(screen['sealing'],null);
idle();
const p=card();
pointer('down',p.x,p.y);
pointer('move',p.x-10,p.y);
pointer('up',p.x,p.y);
assert.equal(frame(),screen['options'][0],'普通点按仍允许小幅移动');
pressSeal();
idle();
pressSeal();
assert.ok(world.banished.has(key));
assert.equal(world.banishCount,1);
assert.match(paint(),/钉卡下次可选才出，失效退还/);
seal();
assert.equal(markedKey(world),screen['options'][0]!.key);
seal();
assert.equal(markedKey(world),undefined);
process.stdout.write(`通过：${mixed} 组混合输入提交、首次预告与换牌、入场保护、快选与预览、暂停偏好、存储失败、44×44 外框、同帧与跨帧封条取消、确认及钉卡。\n`);
