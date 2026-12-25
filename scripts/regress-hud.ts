// v1.8.0：覆盖战斗界面的来源切换、同帧覆盖、菜单、存储失败和触区边界。
import assert from 'node:assert/strict';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import type { Input } from '../src/systems/Input';
import { CHARACTERS, CharacterScreen, HUD, LEVELS, REWARD_BY_ID, applyReward, area, ctx, killEnemy, labels, paint, paths, pauseButtonRect, renderer, run, saved, sizes, spawn, spawnSkillMinion, storage, updateRewards } from './lib/hud';

const failed: string[] = [];
function check(name: string, test: () => void) {
  saved.clear();
  storage();
  try { test(); }
  catch (e) { failed.push(name); process.stderr.write(name+' '+(e instanceof Error ? e.stack : String(e))+'\n'); }
}

check('S3-1 矮屏与方位',()=>{
  const w=run(), hud=new HUD();
  w.combo=w.kills=1151;
  w.comboTimer=1;
  const boss=spawn(w);
  boss.age=20;
  w.banner=null;
  w.spawnChest(0,2000);
  for (const h of [375,390,519,520]) {
    const text=paint(hud,w,844,h);
    const count=labels.find(l=>l.text==='连杀 1151');
    assert.equal(!!count,h<520);
    if (count) assert.ok(count.x>422 && count.y<90);
    assert.equal(paths.some(p=>p.op==='setLineDash' && String(p.args[0])==='3,3'),h>=520);
    assert.match(text,/200m/);
    assert.ok(paths.some(p=>p.op==='strokeRect' && p.args.join(',')==='-8,-6,16,12'),'箱扣');
    assert.ok(labels.filter(l=>l.text==='200m').every(l=>l.y+l.h<h-64));
  }
  assert.match(paint(hud,w,568,320),/击杀 1151/);
  boss.y=1700;
  killEnemy(w,boss);
  w.spawnChest(0,1200);
  const gate=paint(hud,w);
  assert.match(gate,/撤离 170m/);
  assert.doesNotMatch(gate,/120m|200m/);
  assert.ok(paths.some(p=>p.op==='lineTo' && p.args[0]===7 && p.args[1]===8),'门框');
});

check('S3-3 同向、分向、主备与同帧招式',()=>{
  const w=run(4), hud=new HUD();
  const a=spawn(w,0,2000,0);
  w.spawnChest(1100,0);
  w.events.crate={x:1500,y:0,age:0,warn:0};
  const intro=paint(hud,w);
  assert.match(intro,/横着走，躲开齐射和冲锋/);
  assert.match(intro,/副将 1\/2/);
  assert.doesNotMatch(intro,/先到|110m|150m/);
  assert.match(intro,/200m/);
  assert.ok(paths.some(p=>p.op==='lineTo' && p.args[0]===0 && p.args[1]===-8),'冠形');
  a.age=61;
  const b=spawn(w,1,-2100,0);
  for (const x of [-2100,2100]) {
    b.x=x;
    const text=paint(hud,w);
    assert.match(text,/还剩 2 位/);
    assert.match(text,/210m/);
    assert.match(text,/200m/);
    assert.equal(area(labels.find(l=>l.text==='200m')!,labels.find(l=>l.text==='210m')!),0);
  }
  w.boss=b;
  killEnemy(w,b);
  w.boss=b;
  assert.match(paint(hud,w),/还剩 1 位/);
  assert.match(paint(hud,w),/雷冠/);
  a.x=0;
  assert.doesNotMatch(paint(hud,w),/200m/);
  assert.match(paint(hud,w),/150m/);
  w.events.crate.warn=1;
  assert.match(paint(hud,w),/110m/);
  // 同向的两位关主不能互相吞掉，尤其是右侧同时有暂停和技能按钮时。
  for (const [width,height] of sizes) {
    const pair=run(4);
    const one=spawn(pair,0), two=spawn(pair,1);
    for (let k=0; k<24; k++) {
      const rad=k*Math.PI/12;
      one.x=Math.cos(rad)*1500;
      one.y=Math.sin(rad)*1500;
      two.x=Math.cos(rad)*1700;
      two.y=Math.sin(rad)*1700;
      const text=paint(hud,pair,width,height);
      assert.ok(text.includes('150m') && text.includes('170m'),[width,height,k,text].join(' '));
      const first=labels.find(l=>l.text==='150m')!, second=labels.find(l=>l.text==='170m')!;
      assert.equal(area(first,second),0);
      for (const l of [first,second]) {
        assert.ok(l.x>=0 && l.x+l.w<=width && l.y+l.h<height-64);
        assert.equal(area(l,pauseButtonRect(width,height)),0);
      }
    }
  }
  for (const i of [10,12]) {
    const game=run(i);
    spawn(game);
    game.bosses.update(1/60,game);
    game.announce('章节','进入新地图','#fff',3);
    assert.match(paint(new HUD(),game),i===10?/女爵.*内圈/:/踩印顺序.*[点杠叉]/);
  }
});

// v1.8.0：横屏的上沿也可能落在事件横幅或撤离进度上。
check('S3-3 正上方的关主和撤离门',()=>{
  const w=run(4), hud=new HUD();
  spawn(w,0,0,-1500);
  spawn(w,1,0,-1700);
  w.events.banner={title:'血月潮',sub:'25 秒内虫群倍增 · 宝石掉落 ×2',time:1,duration:3,color:'#fff'};
  paint(hud,w,844,390);
  const sub=labels.find(l=>l.text.includes('宝石掉落'))!;
  for (const dist of ['150m','170m']) {
    const tag=labels.find(l=>l.text===dist)!;
    assert.equal(area(sub,{ x:tag.x-10, y:tag.y-44, w:tag.w+20, h:tag.h+44 }),0);
  }
  const clear=run();
  clear.deployEvac(0,-1500);
  for (const [width,height] of sizes) {
    paint(hud,clear,width,height);
    const gate=labels.find(l=>l.text==='撤离 150m')!;
    const [x,y,w,h]=paths.find(p=>p.op==='fillRect' && p.args[3]===36 && p.args[2]!>250)!.args;
    assert.equal(area({x:x!,y:y!,w:w!,h:h!},{x:gate.x,y:gate.y-44,w:gate.w,h:gate.h+44}),0);
  }
});

// v1.8.0：逐个核对登记当帧的完整动作句，不能让血条人数或名号代替正文。
const actions: Record<string, string> = {
  emberbrood: '离开虫卵，给自己留条退路', broodmother: '先打虫卵，别让小虫孵出来',
  bonefort: '绕开援军，躲开砸地的红圈', thorncrown: '横着走，躲开齐射和冲锋',
  boss: '往两侧躲，避开烬王的冲锋', icegiant: '快出红圈，别被砸中减速',
  foldbeast: '离开地上的线，墙要升起来了', bloodlord: '往外走，别被吸过去',
  tracemoth: '别走回头路，脚印会烧起来', louverbeetle: '灯一亮，站到挡板的影子里',
  keyduchess: '看女爵身边的金圈，站到亮处', weaverwidow: '绕开蛛丝，别碰到线',
  sealpriest: '按顺序踩印，踩对了就能解开', embergod: '找弹环的空隙，穿过去',
  scalearbiter: '少走几步，踩「免」字消掉步数', jawemperor: '快离开剪颚合拢的地方',
};

check('S3-4 全部关卡击杀、撤离广播及演出',()=>{
  for (const [i,level] of LEVELS.entries()) {
    const w=run(i), hud=new HUD();
    for (let j=0;j<level.bosses.length;j++) {
      w.time=level.bossTimes[j]!;
      const b=spawn(w,j);
      const intro=paint(hud,w);
      const expected=actions[b.def.kind];
      assert.ok(expected && labels.some(l=>l.alpha===1 && l.text===expected && l.y>500),level.id+' '+b.def.name+' '+expected);
      if (level.bosses.length===2 && j===0) assert.match(intro,/副将 1\/2/);
      killEnemy(w,b);
      if (j+1<level.bosses.length) assert.doesNotMatch(paint(hud,w),/进绿圈/);
    }
    assert.ok(w.evac);
    const order='进绿圈，守满 10 秒撤离';
    assert.ok(paint(hud,w).includes(order));
    w.announce('挑战','兑现', '#fff',9,'挑战开始');
    w.banner!.time=1;
    w.evac.age=5.99;
    assert.equal(paint(hud,w,390,844,null,true),'');
    const text=paint(hud,w);
    assert.ok(text.includes(order));
    assert.doesNotMatch(text,/兑现|挑战开始/);
    w.banner=null;
    assert.ok(paint(hud,w).includes(order));
    w.evac.age=6.1;
    w.announce('挑战','兑现','#fff',9);
    w.banner!.time=1;
    assert.match(paint(hud,w),/兑现/);
    w.evac.age=1;
    w.evacuated=true;
    assert.doesNotMatch(paint(hud,w),/进绿圈/);
    w.evacuated=false;
    w.player.takeTrueDamage(99999);
    assert.doesNotMatch(paint(hud,w),/进绿圈/);
  }
});

// v1.8.0：灼烧击破与下一位登场同帧，插播不能抢掉教学、回报或即时动作。
const fixture=await import('./lib/combat-fixture');
for (const stage of [10,25]) check('副将击破与教学同屏 '+stage,()=>{
  const {fresh,dt,combat,still}=fixture;
  const w=fresh(stage), hud=new HUD();
  w.time=w.level.bossTimes[1]!-dt/2;
  w.spawner['bossIndex']=1;
  w.weapons.length=0;
  w.player.invuln=20;
  const old=fixture.spawn(w,stage===10?'bonefort':'scalearbiter',300);
  old.hp=1;
  combat.applyBurn(old,1e4,w);
  old.burnTick=dt;
  w.update(dt,still);
  w.announce('章节','插播','#fff',2);
  const warn=stage===10?'灯亮时站到板影里':'守住轴心或跑出颚尖';
  for(let f=0;f<72;f++) {
    w.update(dt,still);
    const text=paint(hud,w);
    assert.ok(text.includes(warn) && text.includes(old.def.name+'已击破'),text);
    assert.ok(text.includes(actions[w.boss!.def.kind]!));
  }
});
// v1.8.0：最后击破起就指路，前两秒保留击破消息，随后完整播完撤离频道。
for (const stage of [1,25]) check('击破到撤离 '+stage,()=>{
  const w=run(stage-1), hud=new HUD();
  for (let j=0;j<w.level.bosses.length;j++) killEnemy(w,spawn(w,j));
  for (let f=0;f<8;f++) {
    w['updateBanner'](f?1:0.5);
    w.evac!.age=f+0.5;
    const text=paint(hud,w);
    assert.equal(w.banner?.stage,f<2?'cleared':'evac');
    assert.equal(text.split('进绿圈，守满 10 秒撤离').length,2,text);
    if (f<2) {
      assert.match(text,/已击破/);
      assert.match(text,/关主已清/);
    } else assert.match(text,/撤离信标已开启/);
  }
  w['updateBanner'](1);
  w.evac!.age=8.5;
  assert.doesNotMatch(paint(hud,w),/进绿圈，守满|撤离信标已开启/);
});

// v1.8.0：倒序击破也只能在最后一位倒下时部署，随后从零开始计时。
check('S3-4 倒序击破、最后击杀顿帧、联动顺延',()=>{
  const w=run(24), hud=new HUD();
  const first=spawn(w), second=spawn(w,1);
  first.age=60;
  killEnemy(w,second);
  assert.equal(!!w.evac,false,'副将仍在场，不能部署信标');
  assert.doesNotMatch(paint(hud,w),/进绿圈/);
  killEnemy(w,first);
  w.banner=null;
  w.links.witness('test','联动顺延');
  w.update(1/60,{x:0,y:0});
  assert.equal(w.evac?.age,0);
  assert.match(paint(hud,w),/进绿圈/);
  w.evac!.age=5.9;
  assert.doesNotMatch(paint(hud,w),/联动顺延/);
  w.evac!.age=6;
  assert.match(paint(hud,w),/联动顺延/);
  hud.reset();
  const late=run();
  late.deployEvac(0,0);
  late.evac!.age=7;
  late.banner=null;
  assert.doesNotMatch(paint(hud,late),/进绿圈/);
});

check('S3-5 低血、合约、将缩',()=>{
  const w=run(), hud=new HUD();
  for (const width of [390,844]) {
    w.player.hp=35;
    w.storm.nextShrinkIn=10;
    w.contract.done=true;
    w.contract.failed=false;
    const t=paint(hud,w,width);
    assert.match(t,/将缩/);
    assert.match(t,/合约 ✓/);
    assert.match(t,/!/);
    w.player.hp=36;
    w.contract.done=false;
    w.contract.failed=true;
    w.storm.nextShrinkIn=11;
    w.time+=5;
    paint(hud,w,width);
    w.time+=5;
    const after=paint(hud,w,width);
    assert.match(after,/合约 ×/);
    assert.doesNotMatch(after,/将缩|!/);
  }
});

check('S3-5 友军技能先于登记、贴近与阵亡',()=>{
  for (const id of ['engineer','beast']) {
    const w=run(0,id), r=renderer(0.55);
    w.skill.state.cooldownLeft=0;
    assert.ok(w.skill.cast(w));
    const list=id==='engineer'?w.skill.passive.turrets:w.skill.passive.minions;
    const a=list[0]!;
    assert.ok(a);
    list.length=1;
    const draw=()=>{ paths.length=0; r['drawAllyBases'](w); return paths.filter(p=>p.op==='stroke').length; };
    assert.ok(draw()>0);
    assert.ok(paths.some(p=>p.op===(id==='engineer'?'lineTo':'ellipse')));
    w.registerAlly(a);
    assert.equal(draw(),2);
    list.push(a);
    assert.equal(draw(),2,'重复来源只画一个底座');
    list.pop();
    a.x=330;
    assert.equal(draw(),0);
    const e=w.spawnEnemy(w.enemyDefOf('swarmer'),a.x,a.y,1,1);
    assert.ok(draw()>0);
    e.dead=true;
    assert.equal(draw(),0);
    a.x=0;
    a.alive=false;
    assert.equal(draw(),0);
  }
});

// v1.8.0：消耗品、邮袋重放和技能入口共用僚机列表，生成当帧和失去来源后都检查。
check('S3-5 临时僚机的三个入口',()=>{
  const w=run(), r=renderer(0.55);
  const count=()=>{
    paths.length=0;
    r['drawAllyBases'](w);
    return paths.filter(p=>p.op==='ellipse').length;
  };
  applyReward(REWARD_BY_ID.get('P12')!,w);
  applyReward(REWARD_BY_ID.get('U10')!,w);
  assert.equal(count(),1);
  const earlier=w.skill.passive.minions.pop()!;
  w.registerAlly(earlier);
  assert.equal(count(),0);
  w.time=w.rewards.storedReplay!.at;
  updateRewards(1/60,w);
  assert.equal(count(),1);
  spawnSkillMinion(w.skill,20,20,4,15,'#fff');
  assert.equal(count(),2);
});

check('S3-5 武器随从、炮台和幽狼',()=>{
  for (const id of ['wolf','g_turret_26','g_summon_13'] as const) {
    const w=run(), r=renderer(0.55);
    w.addWeapon(id);
    const weapon=w.getWeapon(id)!;
    for (let i=0; i<90; i++) weapon.update(1/60,w);
    const draw=()=>{ paths.length=0; r['drawAllyBases'](w); };
    draw();
    assert.ok(paths.some(p=>p.op===(id==='g_turret_26'?'lineTo':'ellipse')),id);
    weapon.deactivate(w);
    draw();
    assert.equal(paths.length,0);
  }
});

// v1.8.0：登记表可能比武器多活一帧或更久，只认当前来源。试用指定抽中结果，回收走真实子步。
for (const source of ['g_turret_04','g_summon_13','F9'] as const) {
  check('S3-5 回收或换装 '+source,()=>{
    // v1.8.0：仅开启军械柜，其余节点按真实空基地初始化。
    const w=source==='F9'?run(0,'beast',[],{...emptyBaseLevels(),F9:1}):run();
    if (source!=='F9') {
      w.addWeapon(source);
      w.trialWeapon={id:source,left:18};
    }
    const r=renderer(0.55);
    const count=()=>{
      paths.length=0;
      r['drawAllyBases'](w);
      return paths.filter(p=>p.op==='translate').length;
    };
    for (let i=0;i<90;i++) w.update(1/60,{x:0,y:0});
    const old=w.weapons.at(-1)!;
    const before=count();
    assert.ok(before>0 && w.allies.length>0);
    if (source==='F9') w.player.x=70;
    else w.trialWeapon!.left=0.001;
    w.update(1/60,{x:0,y:0});
    // v1.8.0：军械柜改为确认后换装，仍须逐项核对旧武器和底座都已撤走。
    if (source==='F9') {
      assert.ok(w.armoryOffer && w.weapons.includes(old));
      assert.ok(w.resolveArmory(w.armoryOffer,true));
    }
    assert.ok(!w.weapons.includes(old));
    assert.equal(count(),0);
    // 重新获得同编号武器不能复用旧登记；新召唤、复活当帧仍要可见。
    if (source==='g_summon_13') {
      w.addWeapon(source);
      assert.equal(count(),0);
      const current=w.getWeapon(source)!;
      for (let i=0;i<90 && count()===0;i++) current.update(1/60,w);
      assert.ok(count()>0);
      current.update(1/60,w);
      const pet=w.allies.at(-1)!;
      w.unregisterAlly(pet);
      const live=count();
      pet.alive=false;
      assert.equal(count(),live-1);
      Object.assign(pet,{reviveT:0.001});
      current.update(1/60,w);
      assert.ok(pet.alive);
      assert.equal(count(),live);
    }
  });
}

check('S3-6 锁定、替换、避让与升级同帧',()=>{
  storage(true);
  const w=run(), hud=new HUD();
  hud.reset();
  w.pushGem(999,0,2);
  const first=w.pushGem(-200,420,1)!;
  w.announce('呼叫','试播一行字','#fff',4);
  w.banner!.time=1;
  const joy={ox:85,oy:652,x:85,y:630};
  const hint=()=>{
    hud.updateGemTut(w,0,1);
    paint(hud,w,390,844,joy);
    const tag=labels.find(l=>l.text==='走过去拾取')!;
    assert.ok(tag);
    assert.equal(area(tag,{x:29,y:596,w:112,h:112}),0);
    const radio=paths.find(p=>p.op==='fillRect' && p.args[3]===45)!.args;
    assert.equal(area(tag,{x:radio[0]!,y:radio[1]!,w:radio[2]!,h:radio[3]!}),0);
    return tag.x+tag.w/2;
  };
  const left=hint();
  assert.ok(left<195);
  const other=w.pushGem(130,0,1)!;
  assert.equal(hint(),left);
  first.x=-900;
  w.time=6;
  assert.ok(hint()>195);
  const storm=labels.find(l=>l.text.startsWith('安全区边界'))!;
  assert.equal(area(storm,labels.find(l=>l.text==='走过去拾取')!),0);
  w.time=20;
  first.x=-250;
  assert.ok(hint()>195);
  w.gems.splice(w.gems.indexOf(other),1);
  assert.ok(hint()<195);
  w.time+=11;
  assert.doesNotMatch(paint(hud,w),/走过去拾取/);
  w.player.addXp(w.player.xpToNext);
  hud.updateGemTut(w,0,1);
  assert.equal(paint(hud,w,390,844,null,true),'');
  const got=/捡到了，绿条满就升级/;
  assert.match(paint(hud,w),got);
  w.time+=1.6;
  assert.doesNotMatch(paint(hud,w),got);
  hud.reset();
  hud.updateGemTut(w,0,1);
  assert.doesNotMatch(paint(hud,w),got);
  storage();
  const auto=run(), h=new HUD();
  auto.pushGem(0,0,1);
  auto.update(1/60,{x:0,y:0});
  h.updateGemTut(auto,0,1);
  assert.match(paint(h,auto),got);
  const again=new HUD();
  again.reset();
  again.updateGemTut(auto,0,1);
  assert.doesNotMatch(paint(again,auto),got);
});

check('S3-6 二十种技能与冷却',()=>{
  const tips=new Set<string>();
  for (const c of CHARACTERS) {
    const w=run(0,c.id), hud=new HUD();
    saved.clear();
    w.skill.state.cooldownLeft=1;
    assert.match(paint(hud,w),/技能/);
    w.skill.state.cooldownLeft=0;
    paint(hud,w);
    const tip=labels.find(l=>l.text.includes('按右下圆钮'))!;
    assert.ok(tip && tip.h>=12 && tip.text.endsWith('↓'));
    assert.doesNotMatch(tip.text,/undefined/);
    if (c.id==='survivor') assert.equal(tip.text,'被围时按右下圆钮，震开虫群 ↓');
    tips.add(tip.text);
    w.skill.state.cooldownLeft=1;
    paint(hud,w);
    w.skill.state.cooldownLeft=0;
    assert.doesNotMatch(paint(hud,w),/按右下圆钮/);
  }
  assert.equal(tips.size,20);
  saved.clear();
  const acted=run();
  acted.skill.state.cooldownLeft=0;
  assert.ok(acted.skill.cast(acted));
  acted.skill.state.cooldownLeft=0;
  assert.doesNotMatch(paint(new HUD(),acted),/按右下圆钮/);
  storage(true);
  const w=run(), hud=new HUD();
  w.skill.state.cooldownLeft=0;
  assert.match(paint(hud,w),/按右下圆钮/);
  w.time+=11;
  assert.doesNotMatch(paint(hud,w),/按右下圆钮/);
});

const characterSizes=[...sizes,[480,320],[568,320],[740,360],[640,320],[600,480],[360,480],[480,450],[320,320],[667,450]] as const;
check('S3-8 触区、中心与出战',()=>{
  for (const [width,height] of characterSizes) {
    const p=pauseButtonRect(width,height);
    assert.deepEqual([p.w,p.h,p.x+22,p.y+22],[44,44,width-(width<640?32:34),width<640?32:138]);
    const s=new CharacterScreen();
    for (const c of CHARACTERS) {
      s.open(c.id,LEVELS[0]!);
      s['time']=2;
      labels.length=0;
      s.draw(ctx,width,height);
      const skill=c.skill.name+' · 冷却 '+c.skill.cooldown+'s';
      assert.ok(labels.some(l=>l.text===skill && l.alpha===1 && l.x+l.w<=s['detailRect'].x+s['detailRect'].w && l.y+l.h<=s['storyRect']!.y),width+' '+skill);
      // v1.8.0：头像只在裁剪窗口内响应。折叠和展开都不可占用可见头像或出战。
      const separate=()=>{
        for (const cell of s['cells']) {
          const y=Math.max(s['gridTop'],cell.y);
          const h=Math.max(0,Math.min(s['gridTop']+s['gridH'],cell.y+cell.h)-y);
          const visible={...cell,y,h};
          assert.equal(area(visible,s['storyRect']!)+area(visible,s['startRect']!),0);
        }
      };
      separate();
      const r=s['storyRect']!;
      const brief=labels.find(l=>l.text && !l.text.startsWith('出身') && l.x>r.x && Math.abs(l.y+l.h/2-r.y-12)<1);
      assert.ok(brief && brief.x+brief.w<=r.x+r.w+1,'出身摘要越界 '+width+' '+c.id);
      assert.equal(r.h,44);
      assert.equal(area(r,s['startRect']!),0);
      assert.ok(r.y+r.h<=height);
      const input={pressedAny:()=>false,wheelY:0,dragDY:0,consumeClick:()=>({x:r.x+4,y:r.y+43})} as unknown as Input;
      assert.equal(s.update(0.4,input,width,height),null);
      assert.ok(s['storyOpen']);
      labels.length=0;
      s.draw(ctx,width,height);
      separate();
      assert.ok(labels.some(l=>l.text.startsWith('出身 ·')),c.id+' '+width);
      assert.equal(area(s['storyRect']!,s['startRect']!),0);
    }
  }
});
check('S3-8 斥候头像下缘与竖横屏切换',()=>{
  const screen=new CharacterScreen();
  screen.open('survivor',LEVELS[0]!);
  const click=(x:number,y:number)=>({pressedAny:()=>false,wheelY:0,dragDY:0,consumeClick:()=>({x,y})} as unknown as Input);
  screen.draw(ctx,568,320);
  screen.update(1,click(200,216),568,320);
  assert.equal(screen.selected,'scout');
  assert.ok(!screen['storyOpen']);
  screen.draw(ctx,568,320);
  const r=screen['storyRect']!;
  screen.update(1,click(r.x+12,r.y+43),568,320);
  screen.draw(ctx,568,320);
  assert.ok(screen['storyOpen']);
  screen.update(1,click(200,216),568,320);
  assert.equal(screen.selected,'scout');
  screen.draw(ctx,390,844);
  screen.update(1,click(205,500),390,844);
  assert.equal(screen.selected,'scout','不能点到详情卡下的头像');
  screen.update(1,click(200,216),568,320);
  assert.equal(screen.selected,'scout');
  assert.equal(screen['storyRect'],null,'换方向后不能沿用上一帧出身触区');
});
assert.deepEqual(failed,[]);
process.stdout.write('战斗界面回归通过，25 关、20 主角、选角 '+characterSizes.length+' 种尺寸\n');
