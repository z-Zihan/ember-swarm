// v1.8.0：在同一个输入模块切换左右手，检查每一帧实际送到画布的教学、状态与方向。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import type { Input } from '../src/systems/Input';
import type { PauseMenu } from '../src/ui/PauseMenu';
import type { Rect } from '../src/ui/widgets';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import { activeSkillTutorial, ctx, renderer, run, saved, spawn, storage, paths, labels, applyReward, REWARD_BY_ID, pauseButtonRect, area } from './lib/hud';
import { collisions, recordHud } from './lib/hudInk';

const loader = await createServer({ configFile: false, define: { __APP_VERSION__: JSON.stringify('1.8.0') }, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const load = (path: string) => loader.ssrLoadModule('/src/' + path + '.ts');
const { HUD } = await load('ui/HUD') as typeof import('../src/ui/HUD');
const { TitleScreen } = await load('ui/TitleScreen') as typeof import('../src/ui/TitleScreen');
const { skillButtonRect, joystickRight, toggleJoystickRight } = await load('systems/Input') as typeof import('../src/systems/Input');
const { EnemyBullet } = await load('entities/EnemyBullet') as typeof import('../src/entities/EnemyBullet');
const { damageEnemy } = await load('systems/Combat') as typeof import('../src/systems/Combat');
const { setKeyHintsDeviceTouch } = await load('ui/widgets') as typeof import('../src/ui/widgets');
await loader.close();

let seed = 12137, frames = 0, rects = 0;
Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
const sizes = [[390,844],[320,568],[844,390],[320,320],[1280,800]] as const;
function draw(hud: InstanceType<typeof HUD>, world: ReturnType<typeof run>, w: number, h: number,
  touch = true, started = false, joystick: Input['joystick'] = null) {
  world.viewZoom = Math.max(0.55,Math.min(w/720,h/720,1));
  setKeyHintsDeviceTouch(touch);
  labels.length = paths.length = 0;
  const input = { isTouch: touch, joystickStarted: started, joystick } as Input;
  const ink = recordHud(hud,ctx,world,w,h,0,false,input);
  const errors = collisions(ink,w,h);
  const text = ink.filter(i=>i.mark.startsWith('字')).map(i=>i.mark.slice(1)).join('');
  assert.deepEqual(errors.slice(0,4),[],[w,h,joystickRight(),text,errors.slice(0,3)].join('/'));
  frames++;
  rects += ink.length;
  return text;
}

storage(true);
assert.equal(joystickRight(),false);
toggleJoystickRight();
assert.equal(joystickRight(),true);
storage();
for (const mirror of [false,true]) {
  toggleJoystickRight();
  assert.equal(joystickRight(),mirror);
  assert.equal(saved.get('ember.joystickRight'),mirror?'1':'0');
  const key = mirror ? '左下圆钮' : '右下圆钮';
  for (const [w,h] of sizes) {
    saved.delete('ember.skillTut');
    const hud = new HUD(), world = run();
    world.time = 1;
    hud.reset(true);
    const paint = () => draw(hud,world,w,h);
    const start = paint();
    assert.match(start,/额外任务/);
    assert.match(start,/按住拖动/);
    assert.doesNotMatch(start,/烬环内安全/);
    assert.equal(skillButtonRect(w,h).x,mirror?18:w-82);
    const ring = paths.find(p=>p.op==='arc' && (p.args[2]===32 || p.args[2]===14));
    assert.ok(ring && (ring.args[0]! > w/2) === mirror);
    world.time = 6;
    world.kills++;
    world.player.x = world.storm.radius - 80;
    world.camera.snap(world.player.x,0);
    const rim = paint();
    assert.match(rim,/合约/);
    assert.doesNotMatch(rim,/额外任务/);
    assert.match(rim,/烬环内安全/);
    assert.ok(paths.some(p=>p.op==='lineTo' && p.args[0]===8 && p.args[1]===-6));
    assert.doesNotMatch(draw(hud,world,w,h,true,true),/按住拖动/);
    world.player.x = 0;
    world.camera.snap(0,0);
    world.time = 100;
    activeSkillTutorial(hud,world);
    const boss = spawn(world,0,251);
    world.skill.state.cooldownLeft = 0;
    const far = paint();
    assert.ok(far.includes(key) && far.includes('按住拖动') && !far.includes('外缘'),far);
    boss.x = 250;
    world.skill.state.cooldownLeft = 1;
    assert.doesNotMatch(paint(),/外缘/);
    world.skill.state.cooldownLeft = 0;
    const near = paint();
    for (const word of ['离开虫卵，给自己留条退路','沿虫群外缘横走','贴身按'+key+'放爆发','100%']) assert.ok(near.includes(word),near);
    assert.doesNotMatch(near,/被围时按/);
    world.time += 4;
    assert.doesNotMatch(paint(),/外缘/);
    boss.x = 300; paint(); boss.x = 210;
    assert.doesNotMatch(paint(),/外缘/);
    hud.reset();
    assert.doesNotMatch(paint(),/按住拖动|额外任务/);
    const pc = () => draw(hud,world,w,h,false);
    assert.match(pc(),/Q \/ 空格.*已就绪/);
    assert.ok(world.skill.cast(world));
    assert.match(pc(),/冷却\d+秒/);
    assert.doesNotMatch(pc(),/外缘/);

    // v1.8.0：让全部卡位失败，双关主、出圈、步税、教学、信标和角色仍然同屏。
    saved.delete('ember.skillTut');
    const field = run(24,'survivor',[],{...emptyBaseLevels(),F9:1}), dense = new HUD();
    field.player.x=70;
    field['updatePickups'](1/60);
    assert.ok(field.armoryOffer);
    field.player.x=1750;
    field.time=120;
    activeSkillTutorial(dense,field);
    field.storm.update(0.4,field);
    field.camera.snap(1750,0);
    field.camera.clearShake();
    const a=spawn(field,0,200), b=spawn(field,1,3400);
    a.age=b.age=10;
    field.duty={owner:a,allow:220,walked:74.5,left:3.91,lastX:0,lastY:0};
    field.mintSeals.push({owner:a,x:1550,y:0,used:false});
    field.skill.state.cooldownLeft=0;
    field.deployEvac(0,0);
    field.evac!.age=7;
    field.announce('避难所','额外播报','#ffffff',3);
    dense.armory.layout=()=>null;
    for (const mode of ['触屏','按住','桌面']) {
      const x=mirror?w-120:120;
      const text=draw(dense,field,w,h,mode!=='桌面',true,mode==='按住'?{ox:x,oy:94,x,y:94}:null);
      for (const s of ['余145步','4秒','立即撤入安全区','撤离进度','155m','165m','175m','100%','还剩 2 位',
        mode==='桌面'?'已就绪':key]) assert.ok(text.includes(s),[mirror,mode,w,h,s,text].join('/'));
      assert.ok(field.armoryOffer && !dense.armory.accept && !dense.armory.decline);
    }
    field.duty.walked=220.2;
    assert.match(draw(dense,field,w,h,true,true),/已超1步/);
    field.duty.left=0;
    assert.doesNotMatch(draw(dense,field,w,h,true,true),/已超1步/);
  }
}
for (const mode of ['换人','换关','禁用','先按','先就绪']) {
  const w = run(mode==='换关'?1:0,mode==='换人'?'scout':'survivor'), hud = new HUD();
  const b = w.spawnEnemy(w.enemyDefOf('emberbrood'),80,0,1,1);
  w.bosses.register(b,w);
  w.skill.state.cooldownLeft=0;
  if (mode==='禁用') applyReward(REWARD_BY_ID.get('Q3')!,w);
  if (mode==='先按') assert.ok(w.skill.cast(w));
  if (mode==='先就绪') b.x=300;
  assert.doesNotMatch(draw(hud,w,390,844),/外缘/);
  if (mode==='先就绪') {
    b.x=249;
    assert.match(draw(hud,w,390,844),/外缘/);
  }
}

// v1.8.0：危险圈与印字在粒子和数字之后、主角和敌弹之前。边缘只有两次描边，不能再填色。
{
  const w = run(14), r=renderer(0.55), boss=spawn(w);
  const sequence:string[]=[];
  w.blasts.push({x:20,y:10,radius:36,damage:1,color:'#f00',time:0.4,maxTime:0.6});
  w.bosses.pendingRain=()=>[{x:0,y:10,r:32,t:0.35},{x:0,y:20,r:35,t:1}];
  w.sealSpots.push({x:4,y:8,owner:boss,glyph:2,on:false});
  w.mintSeals.push({x:4,y:8,owner:boss,used:false});
  w.enemyProjectiles.push(new EnemyBullet(0,0,0,10,5,1,'#ff0'));
  w.particles.draw=()=>sequence.push('粒子');
  w.texts.draw=()=>sequence.push('数字');
  r['drawPlayer']=()=>sequence.push('主角');
  r['drawEnemyBullet']=()=>sequence.push('敌弹');
  const edge=r['warningEdge'].bind(r);
  r['warningEdge']=(...args)=>{
    const from=paths.length;
    edge(...args);
    const calls=paths.slice(from);
    assert.equal(calls.filter(p=>p.op==='stroke').length,2);
    assert.equal(calls.filter(p=>p.op==='lineTo').length,8);
    assert.ok(!calls.some(p=>p.op==='fill'));
    sequence.push('齿'+args[2]);
  };
  const letter=r['sealLetter'].bind(r);
  r['sealLetter']=(...args)=>{ letter(...args); sequence.push(args[2]); };
  r.drawWorld(w);
  assert.deepEqual(sequence,['粒子','数字','齿36','齿24','免','叉','主角','敌弹']);
}
for (const zoom of [0.55,1]) {
  const w=run(), brightness:number[]=[];
  const pen=new Proxy(ctx,{get(o,k){return k==='stroke'?()=>brightness.push(ctx.globalAlpha):Reflect.get(o,k);}});
  for (const [x,ally] of [[39,true],[39,false],[41,true]] as const) {
    w.particles.emit('spark',x/zoom,0,0,0,1,2,'#fff',0,ally);
  }
  w.particles.draw(pen,0,0,zoom);
  assert.deepEqual(brightness,[0.32,1,1]);
  const e=w.spawnEnemy(w.enemyDefOf('brute'),0,8,1,1);
  damageEnemy(w,e,2,0,0,0);
  w.texts.add(0,0,'危险','#f00');
  w.texts.addDamage({},0,80/zoom,0,5,'#fff');
  const check=(alpha:number)=>{
    labels.length=0;
    w.texts.draw(ctx,zoom,0,0);
    assert.deepEqual(labels.slice(-3).map(l=>l.alpha),[alpha,1,1]);
  };
  check(0.42);
  damageEnemy(w,e,2,0,0,0,{crit:true});
  check(1);
}

// v1.8.0：从真实暂停按钮进出。第一指停在换手后的技能区，第二指操作菜单、接管移动。
{
  saved.delete('ember.joystickRight');
  const { game, resize, results, inputAt } = await import('./lib/shell');
  const { pause, title, gameOver } = game as typeof game & { pause: PauseMenu; title: InstanceType<typeof TitleScreen> };
  const el = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left:0, top:0, width:390, height:844 }) });
  const GameInput = game.input.constructor as new (target: HTMLElement) => Input;
  const pad = game.input = new GameInput(el as unknown as HTMLElement);
  resize(390,844);
  const first = game.records;
  game.startRun();
  game.endRun(game.world);
  const summary = results.summary;
  game.startRun();
  game.world.skill.state.cooldownLeft = 0;
  function tick(n = 1) {
    for (let i=0; i<n; i++) {
      game.update(1/60);
      pad.endFrame();
    }
  }
  function touch(id: number, type: string, x: number, y: number) {
    el.dispatchEvent(Object.assign(new Event('pointer'+type), { pointerId:id, pointerType:'touch', clientX:x, clientY:y }));
    assert.equal(pad.skillPressed,false,'换手时不能误触技能');
  }
  function tap(r: Rect) {
    for (const type of ['down','up']) touch(2,type,r.x+r.w/2,r.y+r.h/2);
    tick();
  }
  // v1.8.0：在同一页换手，逐字核对首局、两版说明和两种结算建议，包含键盘分支。
  function directions(right: boolean, w: number, h: number) {
    const move = right ? '右半屏' : '左半屏', skill = right ? '左下' : '右下';
    function check(text: string, top = 0, bottom = h) {
      const r = labels.find(l=>l.text===text && l.alpha>0);
      assert.ok(r,[w,h,text,labels.map(l=>l.text)].join('/'));
      assert.ok(r.x>=0 && r.y>=top && r.x+r.w<=w && r.y+r.h<=bottom,JSON.stringify(r));
      assert.ok(!labels.some(l=>l.text!==text && l.alpha>0 && area(l,r)>0),text);
    }
    title['touch'] = true;
    title['time'] = 1;
    labels.length = 0;
    title.draw(ctx,w,h,first);
    check(move+'拖动移动 · 武器自动攻击',0,title['primary'].y);
    check(skill+'技能亮了就按',0,title['primary'].y);
    for (const touch of [true,false]) {
      title['touch'] = touch;
      title['helpK'] = 1;
      labels.length = 0;
      title['drawHelp'](ctx,w,h,0);
      title['helpK'] = 0;
      for (const text of touch ? [move+'按住拖动',skill+'技能','点右上暂停'] : ['触屏'+move+'拖动']) {
        check(text,60,h-40);
      }
      for (const [characterId,when,action] of [['survivor','被围时','震开虫群'],['trickster','飞弹迎面时','弹回飞弹']] as const) {
        gameOver.open({...summary,characterId,dead:true,lastHurt:{kind:'contact',by:'余烬虫'},fatalContext:{skillReady:true,healBlocked:false}});
        gameOver.update(1,Object.assign(inputAt(),{isTouch:touch,showKeyHints:!touch}),w,h);
        labels.length = 0;
        gameOver.draw(ctx,w,h);
        check(when+'按'+(touch ? skill+'圆钮' : ' Q 或空格')+'，'+action);
      }
    }
  }
  const failures: string[] = [];
  for (const [right,end] of [[false,'up'],[true,'up'],[false,'cancel'],[true,'leave']] as const) {
    // v1.8.0：读不到偏好时默认左手，换手后即使存储不可用，提示也要与本页操作一致。
    storage(true);
    directions(right,390,844);
    storage();
    directions(right,320,568);
    const side = (right ? '右转左' : '左转右') + '/' + end + ' ';
    const origin = right ? 380 : 10, sign = right ? -1 : 1;
    const held = origin + sign*40;
    touch(1,'down',origin,784);
    touch(1,'move',held,784);
    const original = pad.moveAxis().x;
    assert.ok(original*sign>0);
    game.world.player.pendingLevelUps = 1;
    tick(45);
    assert.equal(game.fsm.state,'levelup');
    for (const type of ['keydown','keyup']) window.dispatchEvent(Object.assign(new Event(type),{code:'Digit1',key:'1'}));
    tick();
    assert.equal(game.fsm.state,'playing');
    assert.equal(pad.moveAxis().x,original);
    for (const mode of ['普通暂停','其他设置','换手']) {
      tap(pauseButtonRect(390,844));
      assert.equal(game.fsm.state,'paused');
      tick();
      assert.equal(pad.moveAxis().x,original);
      if (mode==='其他设置') {
        const r = pause['rightRect']!;
        for (const type of ['down','cancel']) touch(2,type,r.x+r.w/2,r.y+r.h/2);
        tick();
        for (const r of [pause['muteRect'],pause['motionRect'],pause['quickPickRect']!]) {
          tap(r);
          assert.equal(pad.moveAxis().x,original);
        }
      }
      if (mode==='换手') {
        // v1.8.0：后两组拒绝写入，存储仍是左手，本页按实际开关接管。
        storage(end!=='up');
        tap(pause['rightRect']!);
        storage();
        assert.equal(saved.get('ember.joystickRight'),end!=='up' || right ? '0' : '1');
        if (pad.joystick || pad.moveAxis().x!==0 || pad.moveAxis().y!==0) failures.push(side+'切换未归零');
      }
      tap(pause['menu'].getRects()[0]!);
      assert.equal(game.fsm.state,'playing');
      if (mode!=='换手') {
        assert.equal(pad.joystick?.ox,origin);
        assert.equal(pad.moveAxis().x,original);
      }
    }
    touch(1,'move',held,780);
    if (pad.moveAxis().x!==0 || pad.moveAxis().y!==0) failures.push(side+'旧指仍控制移动');
    const start = 390-origin;
    touch(2,'down',start,540);
    touch(2,'move',start-sign*40,540);
    if (pad.joystick?.ox!==start || pad.moveAxis().x!==-original) failures.push(side+'新侧未接管');
    touch(1,end,held,780);
    if (pad.joystick?.ox!==start || pad.moveAxis().x!==-original) failures.push(side+'旧指结束后新侧失效');
    assert.equal(pad.consumeClick(),null);
    touch(2,'cancel',start-sign*40,540);
    assert.deepEqual(pad.moveAxis(),{x:0,y:0});
  }
  assert.deepEqual(failures,[]);
  process.stdout.write('双向换手、旧指抬起或取消、普通暂停、升级、其他设置及两种屏宽的方位提示通过\n');
}

// v1.8.0：首局操作说明使用游戏现有精英贴图，老玩家不额外占图位。
{
  Object.assign(globalThis,{Image:class { complete=true; naturalWidth=64; naturalHeight=64; }});
  const title=new TitleScreen();
  title['helpK']=1;
  for (const first of [true,false]) {
    title['firstRun']=first;
    title['drawHelp'](ctx,390,844,0);
    paths.length=0;
    title['drawHelp'](ctx,390,844,0);
    assert.equal(paths.some(p=>p.op==='drawImage' && String((p.args[0] as unknown as {src:string}).src).endsWith('/sprites/elite.webp')),first);
  }
}
process.stdout.write(`战斗教学与镜像 ${frames} 帧、${rects} 个矩形，危险重描与近身压亮通过\n`);
