// v1.8.0：推进真实首招，核对预告、有效期和结束后的实际绘字，不能只检查横幅。
import assert from 'node:assert/strict';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import type { Rect } from '../src/ui/widgets';
import { activeSkillTutorial, clearHintArea, HUD, area, ctx, killEnemy, labels, paint, paths, run, saved, spawn } from './lib/hud';
const dt=1/60, still={x:0,y:0};
let seed=1125;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
function setup(level:number) {
  saved.delete('ember.skillTut');
  const w=run(level-1,'survivor',[],{...emptyBaseLevels(),F9:1});
  w.time=105;
  w.player.x=70; w.player.invuln=300; w.camera.snap(70,0);
  w.spawner.update=()=>{};
  w.weapons[0]!.update=()=>{};
  w['updatePickups'](dt);
  assert.ok(w.armoryOffer);
  const hud=new HUD();
  w.onBattleResult=result=>hud.results.receive(result);
  return {w,hud};
}
type Fight=ReturnType<typeof run>;
const advance=(w:Fight,n:number)=>{for(let i=0;i<n;i++) w.update(dt,still);};
const frame=(hud:InstanceType<typeof HUD>,w:Fight,width=390,height=844)=>paint(hud,w,width,height).replaceAll('|','');
// 开场预告的原句另由 regress-hud 逐关锁定。这里锁定动作已经生效和结束的边界。
const orders:[number,number,number,RegExp,RegExp,(w:Fight)=>boolean][]=[
  [1,0,66,/离开虫卵/,/离开虫卵/,w=>!!w.eggs.length],
  [2,0,224,/躲开冲锋/,/躲开冲锋|齐射和冲锋/,w=>w.boss!.dashPhase!=='idle'],
  [3,0,68,/踩掉脚边的卵/,/打虫?卵|踩掉脚边的卵/,w=>!!w.eggs.length],
  [4,0,251,/红圈/,/重击圈|红圈|绕开援军/,w=>!!w.bosses.pendingRain().length],
  [5,1,69,/冲锋/,/冲锋/,w=>w.boss!.dashPhase!=='idle'],
  [6,0,69,/红圈/,/重击圈|红圈/,w=>!!w.bosses.pendingRain().length],
  [7,0,12,/离开地上的线/,/墙要升|离开墙线|离开地上的线/,w=>w.foldWalls.some(f=>!f.state)],
  [9,0,12,/脚印会烧/,/脚印会烧|别走回头路/,w=>!!(w.traceQueue.length+w.tracePrints.length)],
  [10,1,188,/站到板影里/,/站到板影里|挡板的影子/,w=>!!w.exposure],
  [11,0,10,/女爵内圈/,/站到亮处|分清内外圈|女爵内圈|回到内圈/,w=>!!w.stormGate],
  [12,0,3,/碰白线头/,/白线头|绕开蛛丝|跑到亮起来/,w=>!!w.weftHook.line],
  [13,0,10,/踩印顺序/,/踩印顺序|按顺序踩印/,w=>!!w.sealPuzzle],
  [15,0,10,/踩印顺序/,/踩印顺序|按顺序踩印/,w=>!!w.sealPuzzle],
  [16,0,68,/消掉步数/,/少走|踩税印|踩「免」/,w=>!!w.duty],
  [25,1,12,/守住轴心或跑出颚尖/,/轴心|颚尖|合拢的地方/,w=>w.jaws.some(j=>!j.hit)],
];
let ended=0;
for (const [level,index,steps,active,banned,live] of orders) for (const death of [false,true]) {
  const {w,hud}=setup(level);
  const b=spawn(w,index,level===11?225:480);
  const tick=()=>frame(hud,w);
  const check=()=>{
    const text=tick();
    assert.doesNotMatch(text,banned,level+' '+text);
    ended++;
  };
  advance(w,steps);
  if (level===12) {
    const l=w.weftLines[0]!;
    w.player.x=(l.x1+l.x2)/2; w.player.y=(l.y1+l.y2)/2;
    advance(w,1);
  }
  assert.ok(live(w),level+' 机关未生效');
  assert.match(tick(),active);
  if (death) {
    killEnemy(w,b);
    labels.length=0; w.texts.draw(ctx);
    assert.ok(!labels.some(l=>l.text.includes('秒内少走')),'击破仲裁者时撤下步税飘字');
  } else {
    if (level===12) {
      const l=w.weftHook.line!;
      w.player.x=l.freeEnd?l.x2:l.x1; w.player.y=l.freeEnd?l.y2:l.y1;
    }
    if (w.sealPuzzle) for (const glyph of w.sealPuzzle.order) {
      const spot=w.sealSpots.find(s=>s.glyph===glyph)!;
      w.player.x=spot.x; w.player.y=spot.y; advance(w,1);
    }
    if (w.duty) {
      for (const mark of w.mintSeals) { w.player.x=mark.x; w.player.y=mark.y; advance(w,1); }
      assert.ok(w.mintSeals.length===2 && w.mintSeals.every(m=>m.used));
      for(let f=0;f<50;f++) {
        const text=tick();
        assert.match(text,/少走几步，别超出步数/);
        assert.doesNotMatch(text,/清零|踩「免」|消掉步数/);
        advance(w,1);
      }
    }
    for (let i=0;i<400 && live(w);i++) advance(w,1);
    assert.ok(!live(w),level+' 机关未结束');
    check();
    while (b.stun>0) {advance(w,1);check();}
  }
  // 旧教学、换装、普通插播、另一位关主登场，各自都不能复活已结束的动作。
  check();
  assert.ok(w.resolveArmory(w.armoryOffer!,true));
  w.weapons[0]!.update=()=>{};
  for (let f=0;f<20;f++) {
    if(f===3) w.announce('试射票','试用结束','#fff',3);
    if(f===8 && level===15) spawn(w,1,800);
    advance(w,1);
    // 第一批脚印消失后下一轮随即开始，新机关必须恢复对应操作。
    if (!death && live(w)) assert.match(tick(),active);
    else check();
  }
}
// v1.8.0：扇射、拉拽、连发弹环在出手时交给实体处理，不借旧横幅重发预告。
for (const [level,index,steps,hint] of [
  [2,0,36,/躲开齐射/],[8,0,66,/别被吸过去/],[15,1,112,/弹环的空隙/],
] as const) {
  const {w,hud}=setup(level);
  spawn(w,index,200);
  assert.match(frame(hud,w),hint);
  advance(w,steps);
  w.announce('普通插播','试用结束','#fff',3);
  assert.doesNotMatch(frame(hud,w),hint);
}
// v1.8.0：掐到解扣期限和丝线寿命这两条出口，过期后即使教学仍在排队也不再找线头。
for (const end of ['超时','断线']) {
  const {w,hud}=setup(12);
  spawn(w,0,480);
  advance(w,3);
  const thread=w.weftLines[0]!;
  w.player.x=(thread.x1+thread.x2)/2; w.player.y=(thread.y1+thread.y2)/2;
  advance(w,1);
  assert.match(frame(hud,w),/碰白线头/);
  if (end==='超时') w.weftHook.left=dt;
  else thread.life=dt;
  advance(w,1);
  assert.equal(w.weftHook.line,null);
  w.announce('挑战','新挑战','#fff',3);
  for(let f=0;f<18;f++) {
    assert.doesNotMatch(frame(hud,w),/白线头|就能解扣/);
    advance(w,1);
  }
}
// v1.8.0：第十三关实际回收试射票，也不能复活已经完成的口令。
{
  const w=run(12,'survivor',[],{...emptyBaseLevels(),F7:1}), hud=new HUD();
  w.spawner.update=()=>{};
  for(const weapon of w.weapons) weapon.update=()=>{};
  spawn(w,0,480);
  advance(w,1);
  for(const glyph of w.sealPuzzle!.order) {
    const spot=w.sealSpots.find(s=>s.glyph===glyph)!;
    w.player.x=spot.x; w.player.y=spot.y; advance(w,1);
  }
  advance(w,95);
  assert.ok(!w.sealPuzzle && !w.boss!.stun);
  w.trialWeapon!.left=dt;
  advance(w,1);
  assert.equal(w.banner?.who,'试射票');
  assert.doesNotMatch(frame(hud,w),/按顺序踩印|踩印顺序/);
}
process.stdout.write('首招、结束、换装、插播及退场 '+ended+' 帧通过\n');

// v1.8.0：关门次帧立即提交同一预览，期间暂停、没有空位都不消耗阅读时间。
for (const [width,height] of [[320,320],[390,844]] as const) {
  for (const accept of [false,true]) for (const correct of [false,true]) {
    const {w,hud}=setup(11);
    const text=correct?'落脚正确':'错侧 · 受罚';
    const b=spawn(w,0,w.player.x+(correct?100:155));
    w.player.invuln=0;
    advance(w,1);
    assert.ok(w.stormGate);
    while(w.stormGate) advance(w,1);
    const draw=()=>frame(hud,w,width,height);
    assert.equal(w.player.hp,correct?100:80);
    assert.ok(draw().includes(text));
    const offer=w.armoryOffer!;
    assert.ok(w.resolveArmory(offer,accept));
    assert.equal(w.weapons[0]!.id,accept?offer.next.id:offer.current.id);
    w.weapons[0]!.update=()=>{};
    for (let i=0;i<180;i++) assert.equal(paint(hud,w,width,height,null,true),'');
    const radio=hud['drawRadio'].bind(hud);
    hud['drawRadio']=()=>null;
    for(let i=0;i<35;i++) {advance(w,1);assert.ok(!draw().includes(text));}
    hud['drawRadio']=radio;
    let visible=1;
    for(let f=0;f<170;f++) {
      advance(w,1);
      const n=draw().split(text).length-1;
      assert.equal(n,f<119?1:0,[width,correct,accept,f,b.age].join(' '));
      visible+=n;
    }
    assert.equal(visible,120);
  }
  for(const delta of [0,5]) {
    const {w,hud}=setup(15);
    spawn(w,0,480);
    const god=spawn(w,1,800);
    advance(w,599-delta);
    assert.ok(!w.sealPuzzle);
    killEnemy(w,god);
    const lines:string[]=[];
    for (let f=0;f<170;f++) {
      advance(w,1);
      const text=frame(hud,w,width,height);
      const puzzle=w.sealPuzzle as Fight['sealPuzzle'];
      if (puzzle) assert.ok(text.includes('踩印顺序：'+puzzle.order.map(g=>'点杠叉'[g]).join(' → ')),text);
      if (text.includes('烬神倒了')) {
        assert.equal(text.split('烬神倒了').length,2);
        lines.push(text);
      } else assert.ok(f>=90,text);
    }
    assert.equal(lines.length,90);
  }
}
process.stdout.write('关门正误、换与不换、暂停与排版受阻后均显示 120 帧，击破与开印同屏 90 帧\n');

// v1.8.0：同一绘制前已换装，原横幅完全被替换。重开、阵亡和撤离都要清掉尚未读完的结果。
for(const end of ['重开','阵亡','撤离']) {
  const {w,hud}=setup(11);
  spawn(w,0,w.player.x+155);
  advance(w,1);
  assert.ok(w.stormGate);
  while(w.stormGate) advance(w,1);
  assert.ok(w.resolveArmory(w.armoryOffer!,true));
  assert.equal(w.banner?.who,'遗物军械柜');
  assert.match(frame(hud,w),/错侧 · 受罚/);
  if (end==='重开') hud.reset();
  else {
    if (end==='撤离') w.evacuated=true;
    else {w.player.invuln=0;w.player.takeTrueDamage(99999);}
    assert.ok(w.ended);
    paint(hud,w,390,844,null,true);
  }
  assert.equal(hud.results.current,undefined);
  assert.doesNotMatch(frame(hud,run()),/错侧|受罚/);
}
// v1.8.0：实际时间轴触发双关主，在卡片确认前后同时检查字框、底板、教学、两枚冠和摇杆头。
let positions=0;
// v1.8.0：保留真实机关原位，再加空出教学区的正向对照，两组都要保住双口令。
for (const clear of [false,true]) for (const stage of [15,20,25]) for (const [width,height] of [[320,320],[375,667],[390,844],[667,375]] as const) {
  const {w,hud}=setup(stage);
  w.time=120; w.player.x=1750; w.storm.update(0.4,w);
  activeSkillTutorial(hud,w);
  const a=spawn(w,0,1050);
  if(stage===15) a.hp=a.maxHp/2;
  if(stage===20) advance(w,150);
  if(stage===25) advance(w,70);
  spawn(w,1,2490);
  advance(w,stage===20?65:2);
  w.player.x=1750; w.player.y=0; w.camera.snap(1750,0); w.camera.clearShake();
  w.skill.state.cooldownLeft=0;
  if (clear) clearHintArea(w);
  let blocks:Rect[]=[];
  const hint=hud['drawStormHint'].bind(hud);
  hud['drawStormHint']=(...args)=>{
    blocks=args[6].filter((r):r is Rect=>!!r);
    return hint(...args);
  };
  for (const card of [true,false]) {
    if (!card) assert.ok(w.resolveArmory(w.armoryOffer!,true));
    for (const [x,y] of [[158,217],[155,220],[140,221],[105,224],[135,227],[100,231],[150,246],[90,125]] as const) {
      const joy={x,y,ox:x,oy:y};
      const text=paint(hud,w,width,height,joy).replaceAll('|','');
      const order=stage===15?['踩印顺序：'+w.sealPuzzle!.order.map(g=>'点杠叉'[g]).join(' → ')]
        :['少走几步',stage===20?'站到板影里':'守住轴心或跑出颚尖'];
      const tag=[stage,width,x,y,card,text].join(' ');
      const distances=w.bossesAlive().map(b=>Math.round(Math.hypot(b.x-w.player.x,b.y-w.player.y)/10)+'m');
      for(const line of [...order,'立即撤入安全区','可用',...distances]) assert.ok(text.includes(line),tag);
      const teaching=text.includes('按右下圆钮');
      if (clear) assert.ok(teaching,tag);
      assert.equal(!!hud.armory.box,card,tag);
      const plate=paths.find((v,i)=>v.op==='fillRect' && v.args[2]!>40 && v.args[3]!>=14 && paths[i+1]?.args[2]===3
        && paths[i+1]?.op==='fillRect' && paths[i+1]?.args[0]===v.args[0]);
      assert.ok(plate,tag);
      const [rx,ry,rw,rh]=plate.args;
      const panel={x:rx!,y:ry!,w:rw!,h:rh!};
      const body=labels.filter(l=>l.alpha>0 && area(l,panel)>0);
      for(const line of order) assert.ok(body.map(l=>l.text).join('').includes(line),tag);
      const knob={x:x-17,y:y-17,w:34,h:34};
      for(const r of [panel,...body]) assert.equal(area(r,knob),0,tag);
      assert.ok(blocks.length>=(card?6:5)+Number(teaching),tag);
      for(const [i,r] of blocks.entries()) {
        assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=width+0.01&&r.y+r.h<=height+0.01,tag);
        for(const other of blocks.slice(i+1)) assert.equal(area(r,other),0,tag+JSON.stringify([r,other]));
      }
      positions++;
    }
  }
}
process.stdout.write('双关主、出圈、教学、导航、摇杆及卡片 '+positions+' 帧通过\n');
