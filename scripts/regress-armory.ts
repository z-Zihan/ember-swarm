// v1.8.0：实际入口从触柜到结算，按下、抬起和键盘走真实事件。组合画面按各组实际占位检查。
import assert from 'node:assert/strict';
import { inputClock } from './lib/controls';
import type { Input } from '../src/systems/Input';
import type { UpgradeOption } from '../src/systems/Upgrades';
import type { Rect } from '../src/ui/widgets';
import { activeSkillTutorial, skillBubble, groundWarnings, coversGround, EVOLUTIONS, HUD, area, killEnemy, labels, motion, paint, paths, pauseButtonRect, run, saved, skillButtonRect, spawn, weaponDefOf } from './lib/hud';
import { game, resize } from './lib/shell';

let seed=812;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const ui=game as typeof game & {hud:InstanceType<typeof HUD>;levelUp:{options:UpgradeOption[]};leaveRun(to:string):void};
const el=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:game.renderer.width,height:game.renderer.height})});
const GameInput=game.input.constructor as new (target:HTMLElement)=>Input;
const pad=game.input=new GameInput(el as unknown as HTMLElement);
const card=ui.hud.armory;
let now=10;
// v1.8.0：点按时长跟随军械柜的手动帧。
using _clock = inputClock(() => now);
function tick(n=1) {
  for (let i=0;i<n;i++) {
    labels.length=paths.length=0;
    game.frame(now+=20);
  }
  return labels.map(l=>l.text).join('|');
}
function key(code:string) {
  for (const type of ['keydown','keyup']) window.dispatchEvent(Object.assign(new Event(type),{code,key:code}));
}
function pointer(type:string,r:Rect,kind='touch',id=2) {
  el.dispatchEvent(Object.assign(new Event('pointer'+type),{pointerType:kind,pointerId:id,clientX:r.x+r.w/2,clientY:r.y+r.h/2,button:0}));
}
function begin(level=1) {
  if (game.fsm.state==='playing') { game.openPause(); ui.leaveRun('menu'); }
  resize(390,844);
  game.records.base={...game.records.base,F7:1,F9:1};
  game.runLevel=level-1;
  game.startRun();
  const w=game.world;
  w.player.invuln=100;
  const chest=w.chests.find(c=>c.armory)!;
  w.player.x=chest.x;
  w.camera.snap(chest.x,0);
  const text=tick();
  const offer=w.armoryOffer!;
  assert.ok(offer && card.box && text.includes('军械柜'),text);
  for (const item of [offer.current,offer.next]) assert.ok(text.includes(item.name+' '+item.level+' 级'),text);
  assert.match(text,/→/);
  const time=w.time;
  tick(2);
  assert.ok(w.time>time && w.armoryOffer===offer);
  return {w,offer};
}
for (const mode of ['键盘','触摸','鼠标','同时']) for (const accept of [true,false]) {
  const {w,offer}=begin();
  const original=w.weapons[0], trial=w.weapons[1]!;
  const resolve=w.resolveArmory.bind(w);
  let count=0;
  w.resolveArmory=(actual,yes)=>{
    assert.equal(actual,offer);
    assert.equal(yes,accept);
    count++;
    return resolve(actual,yes);
  };
  if (mode==='键盘') {
    assert.match(tick(),/Enter.*←.*→/);
    if (accept) { key('ArrowRight'); tick(); }
    key('Enter');
  } else {
    const r=accept?card.accept!:card.decline!;
    const kind=mode==='鼠标'?'mouse':'touch';
    pointer('down',r,kind);
    tick();
    assert.ok(!count && !pad.joystick && !pad.skillPressed);
    pointer('up',r,kind);
    if (mode==='同时') key('Enter');
  }
  tick(2);
  assert.equal(count,1);
  assert.ok(!w.armoryOffer && !card.box && game.fsm.state==='playing');
  assert.equal(w.weapons[1],trial);
  if (accept) {
    assert.equal(w.weapons[0]!.id,offer.next.id);
    assert.equal(w.weapons[0]!.level,offer.next.level);
    assert.equal(w.banner?.who,'遗物军械柜');
  } else assert.equal(w.weapons[0],original);
  key('Escape');
  const menu=tick(45);
  assert.ok(menu.includes(weaponDefOf(w.weapons[0]!.id).name) && menu.includes('试用'),menu);
  key('Escape'); tick();
}
for (const reason of ['升级','进化','同线','拒绝','阵亡','撤离']) {
  const {w,offer}=begin();
  const r=card.accept!;
  pointer('down',r);
  if (reason==='升级') w.weapons[0]!.levelUp();
  if (reason==='进化') w.evolveWeapon(EVOLUTIONS.find(e=>e.from===offer.current.id)!);
  if (reason==='同线') w.addWeapon(offer.next.id);
  if (reason==='拒绝') { const original=w.resolveArmory.bind(w); w.resolveArmory=o=>{original(o,false);return false;}; }
  if (reason==='阵亡') { w.player.dead=true; w['deathTimer']=2; }
  if (reason==='撤离') { w.evacuated=true; w['outroTimer']=2; }
  const before=[...w.weapons];
  pointer('up',r);
  tick();
  const text=tick(45);
  assert.ok(!card.box && !w.armoryOffer,reason);
  assert.deepEqual(w.weapons,before);
  if (!w.ended) assert.match(text,/没换成/);
  else assert.doesNotMatch(text,/没换成|不换/);
}
{
  const {w,offer}=begin();
  const r=card.accept!;
  pointer('down',card.decline!); pointer('move',r); pointer('up',r); tick();
  const stick={x:22,y:405,w:20,h:20};
  pointer('down',stick,'touch',3);
  pointer('down',r);
  tick();
  assert.ok(pad.joystick && !pad.skillPressed && w.armoryOffer===offer);
  pointer('cancel',r); pointer('up',stick,'touch',3);
  pointer('down',r); pointer('cancel',r); tick();
  pointer('down',r); resize(375,667); tick(); pointer('up',r); tick();
  pointer('down',card.accept!); key('Escape');
  assert.doesNotMatch(tick(12),/不换/);
  pointer('up',r); key('Escape'); tick();
  assert.ok(card.box && w.armoryOffer===offer);
  w.player.pendingLevelUps=1;
  assert.doesNotMatch(tick(35),/不换/);
  const index=ui.levelUp.options.findIndex(o=>o.icon!==offer.current.id && o.icon!==offer.next.id);
  assert.ok(index>=0);
  key('Digit'+(index+1));
  assert.match(tick(),/不换/);
  assert.equal(w.armoryOffer,offer);
  w.weapons[0]!.levelUp();
  assert.match(tick(45),/没换成/);
  assert.ok(!card.box);
}
// v1.8.0：在卡片出现前按下，出现后在同一点抬起，不能借用新触区。试用期结束也不作废初武预览。
{
  const {w}=begin();
  const spot=card.accept!;
  w['expireTrialWeapon']();
  key('Escape');
  assert.doesNotMatch(tick(35),/试用 ·/);
  key('Escape'); tick();
  assert.ok(card.box && w.armoryOffer);
  game.openPause(); ui.leaveRun('menu');
  game.records.base={...game.records.base,F7:1,F9:1};
  game.startRun();
  tick();
  pointer('down',spot);
  game.world.player.x=70;
  tick();
  pointer('up',spot); tick();
  assert.ok(card.box && game.world.armoryOffer);
  const before=game.world.player.x;
  window.dispatchEvent(Object.assign(new Event('keydown'),{code:'ArrowRight',key:'ArrowRight'}));
  key('Enter'); tick();
  window.dispatchEvent(Object.assign(new Event('keyup'),{code:'ArrowRight',key:'ArrowRight'}));
  assert.ok(!card.box && game.world.player.x===before);
}
{
  const {w}=begin();
  let count=0;
  w.resolveArmory=()=>{ count++; return false; };
  key('ArrowLeft'); key('NumpadEnter');
  assert.match(tick(45),/没换成/);
  assert.ok(!card.box && count===1);
}
process.stdout.write('W4 触控、鼠标、键盘与同帧确认各两项，失效、取消、重排、暂停、升级、撤离和阵亡通过\n');

// v1.8.0：首颗经验石的指引与到账回执也要让玩家看完，特别是紧凑顶栏。
for (const [width,height] of [[320,320],[390,844],[667,375]] as const) {
  const w=run(0,'survivor',[],{...game.records.base,F7:0,F9:1}), hud=new HUD();
  w.player.x=70;
  w.camera.snap(70,0);
  w['updatePickups'](1/60);
  w.dropXp(150,0,1);
  for (const msg of ['走过去拾取','捡到了']) {
    const xp=w.player.xp;
    if (msg==='捡到了') w.player.xp++;
    hud.updateGemTut(w,xp,w.player.level);
    const text=paint(hud,w,width,height);
    const tag=labels.find(l=>l.text.includes(msg));
    assert.ok(tag && hud.armory.box && area(tag,hud.armory.box)===0,text);
  }
}

// v1.8.0：以画布实画的警报、进度底板、指路、关主数字及教学检查卡片。两枚冠和门挤在同侧也要出现。
let frames=0;
for (const reduce of [false,true]) {
  if (motion.reducedMotion!==reduce) motion.toggleMotion();
  for (const [width,height] of [[320,320],[375,667],[390,844],[667,375],[844,390],[640,520],[800,540]] as const) {
    for (const dense of [false,true]) {
      saved.delete('ember.skillTut');
      const w=run(10,'survivor',[],{...game.records.base,F7:0,F9:1}), hud=new HUD();
      // v1.8.0：取本帧最终交给安全区提示的整组实画边界，包括箭头和气泡底板。
      let drawn: Rect[]=[];
      const hint=hud['drawStormHint'].bind(hud);
      hud['drawStormHint']=(...args)=>{
        drawn=args[6].filter((b):b is Rect=>!!b);
        return hint(...args);
      };
      w.player.x=70;
      w['updatePickups'](1/60);
      for (const id of ['nova','arc','orbit'] as const) w.addWeapon(id);
      w.combo=1234; w.comboTimer=3;
      w.time=130;
      activeSkillTutorial(hud,w);
      w.player.x=1750;
      w.camera.snap(1750,0);
      w.storm.update(0.4,w);
      w.skill.state.cooldownLeft=0;
      w.deployEvac(0,0);
      w.evac!.age=7;
      const owner=spawn(w,0,w.player.x-110);
      const deputy=dense?w.spawnEnemy(w.enemyDefOf('scalearbiter'),0,0,1,1):null;
      w.stormGate={owner,side:1,t:2.4,innerRadius:125,outerRadius:250,width:1,angle:0};
      for (let i=0;i<24;i++) {
        const a=i*Math.PI/12;
        if (deputy) {
          owner.x=1750+940*Math.cos(a); owner.y=940*Math.sin(a);
          deputy.x=1750+1050*Math.cos(a); deputy.y=1050*Math.sin(a);
        }
        const text=paint(hud,w,width,height);
        const box=hud.armory.box!;
        const label=(re:RegExp)=>{
          const l=labels.find(v=>v.alpha>0 && re.test(v.text));
          assert.ok(l,[width,height,i,re,text].join(' '));
          return l!;
        };
        assert.ok(box && w.weapons.length===4 && w.armoryOffer,text);
        const yes=hud.armory.accept!,no=hud.armory.decline!;
        for (const button of [yes,no]) assert.ok(button.w>=44 && button.h>=44 && area(button,box)===button.w*button.h);
        assert.equal(area(yes,no),0);
        for (const line of [label(/军械柜/),label(/^不换$/),label(/^换$/),label(new RegExp(w.armoryOffer!.next.name))]) {
          assert.ok(area(line,box)>=line.w*line.h-0.01,JSON.stringify([line,box]));
        }
        assert.equal(labels.filter(l=>/^(连杀 |×)1234$/.test(l.text)).length,1,text);
        if (width>=640) {
          const marks=paths.filter(p=>p.op==='fillRect' && [60,64,136,140].includes(p.args[1]!) && p.args[2]===3 && p.args[3]===3);
          assert.equal(marks.length,20,[width,height,text].join(' '));
        }
        const radius=Math.ceil(32*w.viewZoom+3);
        // v1.8.0：环门压到教学行时，气泡只能换位或让开；门在镜头外仍须完整教学。
        const teaching=text.includes('按右下圆钮');
        if (dense) assert.ok(teaching,text);
        if (teaching) {
          const bubble=skillBubble();
          assert.ok(bubble && !groundWarnings(w,width,height).some(zone=>coversGround(bubble,zone)),text);
        }
        for (const re of [/立即撤入安全区/,/距安全区/,/可用/,/撤离进度/,/女爵外圈/,/^撤离( 175m)?$/]) label(re);
        if (dense) { label(/^94m$/); label(/^105m$/); }
        assert.ok(drawn.includes(box) && drawn.length>=(dense?8:teaching?6:5));
        const required:Rect[]=[...drawn,skillButtonRect(width,height),pauseButtonRect(width,height),
          {x:Math.round(width/2)-radius,y:Math.round(height/2)-radius,w:2*radius,h:2*radius},
          label(/HP |^100$/),label(/^(连杀 |×)1234$/),label(/100%/),label(/还剩/)];
        for (const [j,b] of required.entries()) {
          assert.ok(b.x>=0 && b.y>=0 && b.x+b.w<=width+0.01 && b.y+b.h<=height+0.01,JSON.stringify([width,height,b]));
          for (const other of required.slice(j+1)) assert.equal(area(b,other),0,JSON.stringify([width,height,i,b,other]));
        }
        frames++;
      }
      if (dense) {
        const layout=hud.armory.layout.bind(hud.armory);
        hud.armory.layout=(w,h,bottom)=>layout(w,h,bottom,
          [{x:0,y:0,w:width,h:height}],null,()=>false);
        const text=paint(hud,w,width,height);
        assert.ok(!hud.armory.box && !hud.armory.accept && !hud.armory.decline && w.armoryOffer);
        for (const s of ['94m','105m','175m','100%','立即撤入安全区','撤离进度','按右下圆钮','女爵外圈']) assert.ok(text.includes(s),text);
        hud.armory.layout=layout;
        assert.match(paint(hud,w,width,height),/不换/);
      }
    }
  }
}
process.stdout.write('W4 / W7 七种尺寸、减闪开关、四武器、连杀、警报、信标、教学、指令与导航 '+frames+' 帧通过\n');

// v1.8.0：在第二轮真正开印后才决定，整段检查画笔，不能只检查横幅槽。
// 第十五关保留祭主，让后到的烬神接管血条，验证依旧按副将的顺序画。
let sealFrames=0;
for (const stage of [13,15]) for (const accept of [false,true]) for (const keyboard of [false,true]) {
  const {w,offer}=begin(stage);
  w.spawner.update=()=>{};
  for (const weapon of w.weapons) weapon.update=()=>{};
  const priest=spawn(w,0,420,0);
  const still={x:0,y:0};
  for (let i=0;i<598;i++) w.update(1/60,still);
  assert.ok(priest.age>5.5 && !w.sealPuzzle);
  tick(6);
  if (stage===15) spawn(w,1,700,0);
  const puzzle=w.sealPuzzle!;
  assert.ok(puzzle && puzzle.owner===priest && puzzle.left>2.7 && card.box);
  const order='踩印顺序：'+puzzle.order.map(g=>['点','杠','叉'][g]).join(' → ');
  if (keyboard) {
    if (accept) key('ArrowRight');
    key('Enter');
  } else {
    const r=accept?card.accept!:card.decline!;
    pointer('down',r); pointer('up',r);
  }
  let frames=0;
  while (w.sealPuzzle && frames<180) {
    const text=tick();
    if (w.sealPuzzle) {
      assert.ok(text.includes(order),[stage,accept,keyboard,order,text].join(' '));
      frames++;
    } else assert.doesNotMatch(text,/踩印顺序/);
  }
  assert.ok(frames>130 && !w.sealPuzzle && !card.box && !w.armoryOffer);
  assert.equal(w.weapons[0]!.id,accept?offer.next.id:offer.current.id);
  sealFrames+=frames;
}
process.stdout.write('祭主第二轮触屏、键盘换与不换，含副将，共 '+sealFrames+' 帧顺序连续可见\n');

// v1.8.0：候选立即失效，原播报照走。被菜单、重要结果或排版阻挡的时间不能算作读完。
for (const source of ['试射','出身','关门','击破','无空位','重开','阵亡']) {
  const {w}=begin(source==='关门'?11:source==='击破'?5:1);
  const first=w.weapons[0]!;
  w.spawner.update=()=>{};
  const target=source==='试射'?17.817:source==='出身'?4.8:w.time;
  while (w.time+1/60<target) w.update(1/60,{x:0,y:0});
  if (w.time<target) w.update(target-w.time,{x:0,y:0});
  if (source==='关门') {
    w.player.invuln=0;
    spawn(w,0,w.player.x+155);
    w.bosses.update(1/60,w);
  }
  if (source==='击破') {
    const old=spawn(w,0,400);
    killEnemy(w,old);
  }
  const r=card.accept!;
  pointer('down',r);
  first.levelUp();
  const paintRadio=ui.hud['drawRadio'].bind(ui.hud);
  if (source==='无空位') ui.hud['drawRadio']=()=>null;
  tick();
  assert.ok(!card.box && !w.armoryOffer);
  pointer('up',r);
  if (source==='重开') {
    game.openPause(); ui.leaveRun('menu'); game.startRun();
    for(let i=0;i<130;i++) assert.doesNotMatch(tick(),/没换成/);
    continue;
  }
  if (source==='阵亡') {
    w.player.dead=true;
    assert.doesNotMatch(tick(),/没换成/);
    continue;
  }
  if (source==='无空位') {
    tick(160);
    ui.hud['drawRadio']=paintRadio;
  }
  let visible=0, periods=0, previous=false, penalty=0, defeat=0, normal=false;
  for (let i=0;i<(source==='关门'?620:390);i++) {
    const text=tick();
    const seen=text.includes('武器已变，这次没换成');
    assert.equal(text.includes('武器已'),seen,'不得只画半句');
    assert.ok(!card.box && w.weapons[0]===first);
    if (source==='试射' && w.banner?.who==='试射票' && !w.trialWeapon) normal=true;
    if (source==='出身' && w.banner?.line===w.character.homeLine) normal=true;
    if (text.includes('错侧 · 受罚')) penalty++;
    if (text.includes('已击破')) defeat++;
    if (seen) {
      if (source==='关门') assert.ok(!w.stormGate && penalty>=80);
      if (source==='击破') assert.ok(defeat>=60);
      // 第二次开门会打断第一段，余下的阅读时间应在第二次关门结果之后续上。
      if (!previous) periods++;
      visible++;
      if (visible===5) {
        key('Escape'); assert.doesNotMatch(tick(130),/没换成/);
        key('Escape'); tick();
      }
    }
    previous=seen;
  }
  if (source==='出身' || source==='试射') assert.ok(normal,source);
  if (source==='关门') assert.ok(w.player.hp<100 && w.lastHurt?.by.includes('环门错侧'));
  assert.ok(visible>=90 && visible<=101 && !previous && periods===(source==='关门'?2:1),JSON.stringify({source,visible,periods}));
  process.stdout.write('失效说明 '+source+' 完整 '+visible+' 帧，受罚 '+penalty+' 帧，击破 '+defeat+' 帧\n');
}

// v1.8.0：卡片出现前按住的按键继续移动，松开重按才选卡，选卡按键也不能在提交后变成移动。
for (const code of ['ArrowLeft','ArrowRight']) {
  begin();
  game.openPause(); ui.leaveRun('menu');
  game.records.base={...game.records.base,F9:1};
  game.startRun();
  const w=game.world, sign=code==='ArrowRight'?1:-1;
  w.player.x=70-sign*50;
  const dispatch=(type:string)=>window.dispatchEvent(Object.assign(new Event(type),{code,key:code}));
  dispatch('keydown');
  for (let i=0;i<40 && !card.box;i++) tick();
  assert.ok(card.box);
  const x=w.player.x;
  tick(10);
  assert.ok((w.player.x-x)*sign>10,code+' 被卡片截断');
  dispatch('keyup'); dispatch('keydown');
  const at=w.player.x;
  tick(5); key('Enter'); tick(5);
  assert.ok(!card.box && w.player.x===at);
  dispatch('keyup');
}
process.stdout.write('左右长按、抬起再按和提交后持有均通过\n');

// v1.8.0：矩形最近点和外圈比较。横屏四角在给定距离内至少有一个合法紧凑位置。
let geometry=0;
for (const [width,height] of [[667,375],[844,390],[640,520],[800,540]] as const) {
  for (const evac of [false,true]) for (const side of [0,1] as const) for (const reduced of [false,true]) {
    if (motion.reducedMotion!==reduced) motion.toggleMotion();
    saved.delete('ember.skillTut');
    const w=run(10,'survivor',[],{...game.records.base,F9:1,F7:0}), hud=new HUD();
    w.player.x=70; w['updatePickups'](1/60);
    for (const id of ['nova','arc','orbit'] as const) w.addWeapon(id);
    w.time=130; w.player.x=1750; w.camera.snap(1750,0); w.storm.update(0.4,w);
    activeSkillTutorial(hud,w);
    if (evac) { w.deployEvac(0,0); w.evac!.age=7; }
    w.combo=1234; w.comboTimer=3; w.skill.state.cooldownLeft=0;
    const owner=spawn(w);
    owner.age=10;
    w.stormGate={owner,side,t:2.4,innerRadius:125,outerRadius:250,width:1,angle:0};
    for (const d of [60,150,240]) for (let i=0;i<16;i++) {
      const dx=Math.round(d*Math.cos(i*Math.PI/8)), dy=Math.round(d*Math.sin(i*Math.PI/8));
      owner.x=w.player.x+dx; owner.y=dy;
      const text=paint(hud,w,width,height);
      const box=hud.armory.box!;
      assert.ok(box && text.includes('立即撤入安全区') && text.includes('可用') && text.includes(side?'女爵外圈':'女爵内圈'),text);
      if (evac) assert.ok(text.includes('撤离进度') && text.includes('175m'),text);
      for (const r of [hud.armory.accept!,hud.armory.decline!]) assert.ok(r.w>=44 && r.h>=44);
      const x=Math.round(width/2)+dx*w.viewZoom, y=Math.round(height/2)+dy*w.viewZoom;
      const dist=(r:Rect)=>Math.hypot(Math.max(0,r.x-x,x-r.x-r.w),Math.max(0,r.y-y,y-r.y-r.h));
      const outer=250*w.viewZoom;
      // v1.8.0：以最终气泡和女爵实际位置核对。卡片避不开亮区时，不能同时保留可撤的教学。
      const bubble=skillBubble();
      if (text.includes('按右下圆钮')) assert.ok(bubble && dist(bubble)>outer && dist(box)>=outer,text);
      else {
        const right={x:width-166,y:height-136,w:160,h:32};
        const left={...right,x:6};
        assert.ok(dist(box)<outer || Math.min(dist(left),dist(right))<=outer+12*w.viewZoom+4,
          JSON.stringify({width,height,dx,dy,side,reduced,evac,box,outer,actual:dist(box)}));
      }
      // 顶栏在警报和导航上沿以上。任一端能放下就必须完全离圈，另检查本次复现点。
      if ([6,width-250].some(x=>dist({x,y:32,w:244,h:44})>=outer) || (width===667 && dx===-106 && dy===-106)) {
        assert.ok(dist(box)>=outer,JSON.stringify({width,height,dx,dy,side,reduced,evac,box,outer,actual:dist(box)}));
        geometry++;
      }
    }
  }
}
process.stdout.write('女爵实际外圈，四种横屏、16 方位、三种距离、撤离和减闪开关、内外指令，验证可避让 '+geometry+' 帧\n');

// v1.8.0：在两排都与外圈相交的窄缝里，亮内圈时选下排，亮外圈时选上排。
// 禁掉较优的一排后必须保住指令和导航，最后一排也不可用时不抢占触区。
for (const side of [0,1] as const) {
  const field={x:160,y:86,inner:100,outer:140,side};
  const blocks=[{x:0,y:76,w:320,h:88}];
  const layout=(fits:(r:Rect)=>boolean)=>card.layout(320,320,208,blocks,field,fits);
  const preferred=side?32:164;
  assert.equal(layout(()=>true)?.y,preferred);
  assert.equal(layout(r=>r.y!==preferred)?.y,side?164:32);
  assert.equal(layout(()=>false),null);
}
