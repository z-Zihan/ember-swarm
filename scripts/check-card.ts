import assert from 'node:assert/strict';
import { effectFamily, itemOption, passiveOption, rewardOption, rollUpgrades, settleHand, togglePin, type UpgradeOption } from '../src/systems/Upgrades';
import { LINKS } from '../src/systems/Links';
import { SYNERGIES } from '../src/systems/Synergies';
import { cardBenefit, combinationEffects } from '../src/systems/CardBenefit';
import { ITEM_BY_ID, ITEM_DEFS, effectText, type ItemEffectKey } from '../src/systems/Items';
import { ALL_WEAPON_IDS, CATALOG_MAP, MAX_WEAPON_SLOTS, weaponDefOf } from '../src/weapons/registry';
import { createServer } from 'vite';
import { CHARACTERS } from '../src/systems/Characters';
import { allyBase } from '../src/game/Ally';
import { ALL_REWARDS } from '../src/systems/Rewards';
import { computeModifiers } from '../src/systems/Passives';
import { onVolley } from '../src/systems/PassiveHooks';
import { Projectile } from '../src/entities/Projectile';
import { emitsProjectile, effectTargets, itemNeeds, ITEM_EFFECT_NAME } from '../src/systems/ItemBenefit';
import { SkillSystem } from '../src/systems/SkillSystem';
import type { World } from '../src/game/World';

// 用项目自身的模块加载器解析界面资源路径，不启动网页服务。
const loader = await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
const [ui,hud,game,widgets] = await Promise.all(['/src/ui/LevelUpScreen.ts','/src/ui/HUD.ts','/src/game/World.ts','/src/ui/widgets.ts'].map(path=>loader.ssrLoadModule(path))).finally(()=>loader.close());
const {quickPickEnabled,toggleQuickPick,measureText} = widgets! as typeof import('../src/ui/widgets');
const {benefitLayout,LevelUpScreen,breakHeadline,cardTextOf} = ui! as typeof import('../src/ui/LevelUpScreen');
const {noticeBlocked} = hud! as typeof import('../src/ui/HUD');
const GameWorld = game!.World as typeof World;

const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof GameWorld>[0];

// v1.8.0：使用与奖励状态绑定的真实封印集合，出身赠品和主推不参与快照。
function shift(ids = ['missile'], index = 0): World {
  const run = new GameWorld(audio, [], undefined, 'scavenger', CHARACTERS[index]!.id, { levelIndex: (index % 5) * 5 });
  run.weapons.splice(0, run.weapons.length, ...ids.map(id => weaponDefOf(id).create()));
  for (const id of Object.keys(run.player.items)) delete run.player.items[id];
  run.refreshItemMods();
  run.player.mods = computeModifiers(run.player.passiveLevels);
  run.player.level = 4;
  run.chapters.override = null;
  Object.assign(run, { levelUpCount: 4, newWeaponOffers: 1, itemOffers: 1, lastItemOfferAt: 3, startUpOfferHand: -1, heldItemOfferHand: -99 });
  return run;
}
const item = (id: string, lv = 0) => itemOption(ITEM_BY_ID.get(id)!, lv);
const weapon = (id: string): UpgradeOption => ({...passiveOption('power', 0), key: `weapon:${id}`, kind:'weapon', icon:id, title:weaponDefOf(id).name, tag:'新武器'});
const empty = new Set<string>();
const entry = (value: UpgradeOption) => ({value, weight: 1});
const w = shift();
const [a,b,d] = [item('i001'), item('i005'), item('i042')];
assert.equal(effectFamily(a), effectFamily(b));
assert.equal(effectFamily(weapon('g_missile_01')), effectFamily(weapon('g_missile_02')));
assert.equal(effectFamily(weapon('orbit')), effectFamily(weapon('g_orbit_02')));
assert.notEqual(effectFamily(weapon('g_bolt_01')), effectFamily(weapon('g_bolt_04')));
assert.deepEqual(settleHand([a,b], [a,b].map(entry), empty, empty, 3), [a]);
const unavailable = new Set([d.key]);
const power = passiveOption('power',0);
assert.deepEqual(settleHand([d,a,b], [a,b,d,power].map(entry), unavailable, empty, 2).map(o=>o.key), [power.key,a.key]);
assert.equal(settleHand([d,a], [d,a,power].map(entry), unavailable, new Set([d.key]), 2)[0]?.key, d.key);
assert.equal(settleHand([a,b,d], [a,b,d].map(entry), unavailable, empty, 3).length, 2);
assert.deepEqual(settleHand([d,a], [d,a].map(entry), unavailable, empty, 2).map(o=>o.key), [a.key,d.key]);
const pact: UpgradeOption = {...power,key:'reward:C01',kind:'pact',slot:'C'};
assert.deepEqual(settleHand([{...d,slot:'A'},{...a,slot:'B'},pact], [d,a,pact].map(entry), unavailable, empty, 3)
  .map(o=>[o.slot,o.key]), [['A',a.key],['B',d.key],['C',pact.key]]);
assert.notEqual(effectFamily(d),effectFamily(item('i109')));
assert.equal(effectFamily(item('i388')),effectFamily(item('i394')));
// v1.8.0：受益快照和需要条件沿用目录的炮台名称。
const installed = shift(['g_turret_01']);
assert.equal(cardBenefit(item('i109'),installed).line, `当前受益：${weaponDefOf('g_turret_01').name}｜道具炮台射击间隔 -6%；幸存者｜道具护甲 +3 点`);
assert.equal(cardBenefit(item('i109'),w).line, '当前受益：幸存者｜道具护甲 +3 点');
assert.equal(cardBenefit(d,w).line, '尚无炮台｜本局暂不生效');
assert.match(cardBenefit(item('i109'),w).line, /幸存者.*护甲 \+3 点/);
assert.match(cardBenefit(d,shift(['g_turret_01','g_turret_02'])).line, /等 2 件.*道具炮台射击间隔 -5%/);
w.player.items.i042 = 1;
const turret = shift(['g_turret_01']); turret.player.items.i042 = 1;
assert.match(cardBenefit(item('i042',1),turret).line, /道具炮台射击间隔 -5% → -9\.[78]%/);
assert.match(cardBenefit(passiveOption('homing',0),w).line, /余烬飞弹.*0% → 50%/);
assert.ok(cardBenefit(passiveOption('homing',0),turret).inactive);
for (const suffix of ['长柄','挡肩','饲块','短簧']) {
  const list = ITEM_DEFS.filter(i=>i.name.endsWith(suffix));
  assert.ok(list.length >= 3 && list.every(i=>i.fieldUse));
  assert.equal(new Set(list.map(i=>i.fieldUse)).size,list.length);
}
for (const [id, use] of [['g_missile_01','锁得远'],['g_missile_02','拐弯'],['g_orbit_01','外沿'],['g_orbit_02','贴身']] as const) assert.ok(weaponDefOf(id).summary.includes(use));

// v1.8.0：每手实际选卡，核对出牌统计只在提交时更新，下一手沿用真实的持有物和保底进度。
let seed = 737, hands = 0;
const random = Math.random;
try {
  Math.random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32);
  for (let i = 0; i < CHARACTERS.length; i++) {
    const run = new GameWorld(audio, [], undefined, undefined, CHARACTERS[i]!.id, {levelIndex: (i % 5) * 5});
    const stats = () => [run.newWeaponOffers, run.itemOffers, run.lastItemOfferAt, run.startUpOfferHand, run.heldItemOfferHand];
    for (let j = 0; j < 20; j++) {
      run.player.addXp(run.player.xpToNext - run.player.xp);
      const before = stats();
      const cards = rollUpgrades(run);
      assert.deepEqual(stats(), before);
      assert.equal(cards.length,3);
      assert.equal(new Set(cards.map(effectFamily)).size,3, cards.map(o=>o.key).join('、'));
      assert.ok(cards.every(o=>!cardBenefit(o,run).inactive), cards.map(o=>o.key).join('、'));
      const offered = cards.filter(o => o.key.startsWith('item:'));
      assert.equal(cards[j % 3]!.apply(run), true);
      assert.deepEqual(stats(), [
        before[0]! + Number(cards.some(o => o.tag === '新武器')),
        before[1]! + Number(offered.length > 0),
        offered.length ? j : before[2],
        cards.some(o => o.key === 'weapon:' + run.character.startWeapon && o.fromLevel !== undefined) ? j : before[3],
        offered.some(o => o.tag !== '新道具') ? j : before[4],
      ]);
      run.levelUpCount++;
      run.player.pendingLevelUps--;
      hands++;
    }
  }
  const restrict = (run: World, keep: string[]) => {
    for (const key of [...ALL_WEAPON_IDS.map(id=>`weapon:${id}`), ...ITEM_DEFS.map(d=>`item:${d.id}`), ...Object.keys(run.player.passiveLevels).map(id=>`passive:${id}`), ...ALL_REWARDS.map(r=>`reward:${r.id}`)]) {
      if (!keep.includes(key)) run.banished.add(key);
    }
    run.buildPref = 'free';
  };
  Math.random = () => 0;
  // v1.8.0：在上一手实际钉选再提交，保留这组测试预设的出牌统计。
  const carry = (run: World, wanted: string) => {
    const {newWeaponOffers, itemOffers, lastItemOfferAt, startUpOfferHand} = run;
    run.rewards.owned.add('P24');
    run.boss = {dead: false} as NonNullable<World['boss']>;
    run.levelUpCount--;
    restrict(run,[wanted,'reward:U01']);
    const previous = rollUpgrades(run);
    assert.ok(previous.some(o => o.key === wanted));
    togglePin(run, wanted);
    assert.equal(previous.find(o => o.key === 'reward:U01')!.apply(run), true);
    run.levelUpCount++;
    // v1.8.0：只解除上一手为缩小卡池手动加的封印，保留随装备而变的排除项。
    run.banished['sealed'].clear();
    Object.assign(run,{newWeaponOffers, itemOffers, lastItemOfferAt, startUpOfferHand});
  };
  const collision = shift(['g_missile_01']);
  collision.levelUpCount = 3; collision.newWeaponOffers = 0;
  carry(collision, 'weapon:g_missile_01');
  restrict(collision,['weapon:g_missile_01','weapon:g_missile_02','weapon:g_orbit_01','reward:U01']);
  const final = rollUpgrades(collision);
  assert.deepEqual(final.map(o=>[o.slot,o.key]), [['A','weapon:g_orbit_01'],['B','weapon:g_missile_01'],['C','reward:U01']]);
  assert.equal(collision.newWeaponOffers,0);
  Object.assign(collision,{addWeapon(id: string){collision.weapons.push(weaponDefOf(id).create());},ownsWeaponLine:(id:string)=>!!collision.getWeapon(id)});
  final[0]!.apply(collision);
  assert.equal(collision.newWeaponOffers,1); assert.equal(collision.itemOffers,1);
  collision.levelUpCount++; collision.banished.add('weapon:g_missile_02');
  const follow = rollUpgrades(collision).find(o=>o.key==='weapon:g_orbit_01')!;
  assert.notEqual(follow.tag,'新武器'); follow.apply(collision);
  assert.equal(collision.getWeapon('g_orbit_01')?.level,2); assert.equal(collision.newWeaponOffers,1);

  const ticket = shift(['missile'], 3); carry(ticket, 'item:i109'); ticket.rewards.guaranteeHighNext = true;
  restrict(ticket,['weapon:missile','weapon:orbit','reward:U15','reward:U01','item:i109']);
  const ticketHand = rollUpgrades(ticket);
  assert.deepEqual(ticketHand.map(o=>[o.slot,o.key]),[['A','weapon:orbit'],['B','item:i109'],['C','reward:U15']]);
  assert.equal(ticket.rewards.guaranteeHighNext,true);
  Object.assign(ticket,{addItem: () => true});
  assert.equal(ticketHand[1]!.apply(ticket),true);
  assert.equal(ticket.rewards.guaranteeHighNext,false);
  assert.equal(ticket.itemOffers,2); assert.equal(ticket.newWeaponOffers,2); assert.equal(ticket.lastItemOfferAt,4);
  ticket.levelUpCount++; ticket.rewards.guaranteeHighNext = true; ticket.banished.add('reward:U15');
  assert.ok(rollUpgrades(ticket).every(o=>(o.rarity ?? 1)<4)); assert.equal(ticket.rewards.guaranteeHighNext,true);

  const sparse = shift();
  restrict(sparse,['reward:U01','reward:U15','reward:U02']);
  assert.deepEqual(rollUpgrades(sparse).map(o=>o.slot), ['A','B','C']);
  const tight = shift(); carry(tight,'passive:armor'); tight.rewards.guaranteeHighNext=true;
  restrict(tight,['weapon:orbit','item:i215','reward:U15','passive:armor']);
  const rare = rollUpgrades(tight);
  assert.deepEqual(rare.map(o=>[o.slot,o.key]),[['A','weapon:orbit'],['B','passive:armor'],['C','reward:U15']]);
  assert.equal(tight.rewards.guaranteeHighNext,true);
  Object.assign(tight.player,{upgradePassive: () => true});
  assert.equal(rare[1]!.apply(tight),true);
  assert.equal(tight.rewards.guaranteeHighNext,false);
  const evo = shift(); while (!evo.weapons[0]!.isMaxed) evo.weapons[0]!.levelUp();
  evo.player.passiveLevels.power = 3; evo.rewards.extraOption = 1; evo.challengeBoostRemaining = 1;
  restrict(evo,['weapon:orbit','weapon:nova','weapon:arc','passive:magnet','reward:U01']);
  const four = rollUpgrades(evo);
  assert.deepEqual(four.map(o=>o.slot),['A','B','C','C']);
  assert.deepEqual(four.map(o=>o.kind),['evolve','boost','weapon','weapon']);
  assert.equal(four[0]?.key,'evolve:missile_prime'); assert.equal(four[1]?.key,'passive:magnet');
  assert.equal(evo.rewards.extraOption,1); assert.equal(evo.challengeBoostRemaining,1);
  Object.assign(evo,{evolveWeapon: () => {}});
  assert.equal(four[0]!.apply(evo),true);
  assert.equal(evo.rewards.extraOption,0); assert.equal(evo.challengeBoostRemaining,0);

  const named = {...weapon('g_missile_01'),tag:'Lv 1 → 2',slot:'B' as const};
  const guaranteed = {...weapon('g_missile_02'),slot:'C' as const};
  const epic = {...guaranteed,rarity:4 as const};
  const reward: UpgradeOption = {...power,key:'reward:U15',kind:'supply',rarity:4};
  const split = settleHand([{...power,slot:'A'},named,epic], [epic,weapon('orbit'),reward].map(entry), empty, new Set([named.key]), 3,
    new Map([[2,o=>o.tag==='新武器']]), {index:2,rule:o=>(o.rarity ?? 1)>=4});
  assert.deepEqual(split.map(o=>[o.slot,o.key]), [['A','weapon:orbit'],['B',named.key],['C',reward.key]]);
  // 随机数为零，池首的高稀有联动升级会与 A 唯一可补的新武器撞族。
  const linkedOrbit = {...weapon('g_orbit_02'), tag:'Lv 1 → 2', rarity:4 as const};
  const splitLinked = settleHand([{...power,slot:'A'},named,epic], [linkedOrbit,reward,weapon('orbit')].map(entry), empty, new Set([named.key]), 3,
    new Map([[2,o=>o.tag==='新武器']]), {index:2,rule:o=>(o.rarity ?? 1)>=4}, o=>o.key===linkedOrbit.key);
  assert.deepEqual(splitLinked.map(o=>[o.slot,o.key]), [['A','weapon:orbit'],['B',named.key],['C',reward.key]]);
  assert.equal(splitLinked[0]?.tag, '新武器');
  assert.equal(splitLinked[2]?.rarity, 4);
  const pool = [power,guaranteed,weapon('orbit')].map(entry);
  assert.deepEqual(settleHand([named,guaranteed],pool,empty,new Set([named.key]),2,new Map([[1,o=>o.tag==='新武器']])).map(o=>[o.slot,o.key]),[['B',named.key],['C','weapon:orbit']]);
  assert.deepEqual(settleHand([a,b],[power,d].map(entry),empty,new Set([a.key]),2,new Map([[1,o=>o.tag==='新道具']])).map(o=>o.key),[a.key,d.key]);
  for (const slot of ['A','B','C'] as const) {
    const same = {...b,slot};
    const refill = settleHand([a,same],[weapon('orbit'),power].map(entry),empty,empty,2);
    assert.equal(refill[1]?.key,slot==='A'?'weapon:orbit':power.key); assert.equal(refill[1]?.slot,slot);
  }
} finally { Math.random = random; }

const layoutWorld = shift(['g_turret_01','g_turret_02','g_missile_01','g_summon_01','g_orbit_01']);
Object.assign(layoutWorld.player.items, Object.fromEntries(ITEM_DEFS.map(d => [d.id,1])));
const measure = (s: string, size: number) => [...s].reduce((n,c)=>n + size * (c.charCodeAt(0) < 128 ? 0.65 : 1),0);
const ctx = {font:'',save(){},restore(){},measureText(this: {font:string}, s: string){return {width:measure(s,Number(this.font.match(/([\d.]+)px/)![1]))};}} as unknown as CanvasRenderingContext2D;
const longCard = ITEM_DEFS.filter(d=>Object.keys(d.effects).length>1).map(d=>item(d.id,1)).sort((a,b)=>measure(cardBenefit(b,layoutWorld).line,13)-measure(cardBenefit(a,layoutWorld).line,13))[0]!;
const partial = itemOption(ITEM_BY_ID.get('i109')!,0,itemNeeds(ITEM_BY_ID.get('i109')!,w));
const partialLine = cardBenefit(partial,w).line;
assert.match(partialLine,/部分需要/);
const partialLayout = benefitLayout(ctx,partialLine,160);
assert.ok(partialLayout.lines.length <= 2 && partialLayout.lines.every(s=>measure(s,partialLayout.style.size)<=160));
assert.ok(partialLayout.lines.join('').includes(partial.needs!));
assert.match(partialLayout.lines.join(''), /幸存者/);
const longest = cardBenefit(longCard,layoutWorld).line;  
const screen = new LevelUpScreen(); screen.open([a,b,d,longCard],layoutWorld); screen['layout'](360,700);
assert.equal(screen['rects'].length,4);
for (const rect of screen['rects']) {
  const width = rect.w-28;
  const {style,lines} = benefitLayout(ctx,longest,width);
  assert.ok(style.size >= 10.5 && lines.length >= 2);
  // 断行只允许吃掉分隔符（｜ 或 ；），其余文字必须原样保留
  // 断行后每一行都必须是原文的连续片段（不截断数字、不改字），放不下时才允许按分隔符省略后半段
  assert.ok(lines.every(line => longest.includes(line) && line.trim().length > 0), lines.join(' / '));
  assert.ok(lines.every(line=>measure(line,style.size)<=width));
  assert.ok(rect.h-13-14*(lines.length-1)>76 && rect.y+rect.h <= 636);
}

// 记录第四张卡的实际绘制调用，避免只测量了文案、绘制时却又压扁文字。
// v1.7.10：卡面改为「名字下方一行主行写这次的变化，底部一行写谁受益」，不再按受益行的断行结果逐字核对。
const drawn: string[] = [];
let forbidden: Box[] = [];
let rect = screen['rects'][3]!;
// 跟着画笔的 save / translate / scale 还原每一行字在页面上的真实位置：横向压扁（x、y 缩放不等）或越出卡片都算失败。
const tf: {x:number;y:number;s:number}[] = [{x:0,y:0,s:1}];
const cur = () => tf[tf.length-1]!;
const canvas = new Proxy(ctx,{get(obj,key){
  if (key === 'save') return () => { tf.push({...cur()}); };
  if (key === 'restore') return () => { if (tf.length > 1) tf.pop(); };
  if (key === 'translate') return (a:number,b:number) => { const m = cur(); m.x += a * m.s; m.y += b * m.s; };
  if (key === 'scale') return (sx:number,sy:number) => {
    assert.equal(sx, sy, `横向压扁了文字（x ${sx} / y ${sy}）`);
    cur().s *= sx;
  };
  if (key === 'fillText') return (s:string,x:number,y:number,maxWidth?:number)=>{
    if (!s.trim()) return;
    const size=Number(obj.font.match(/([\d.]+)px/)![1]);
    const m = cur();
    const width = measure(s,size) * m.s;
    const cx = m.x + x * m.s;
    const left = obj.textAlign === 'center' ? cx - width / 2 : obj.textAlign === 'right' ? cx - width : cx;
    const cy = m.y + y * m.s;
    assert.ok(size >= 10.5, `字太小：「${s}」 size=${size}`);
    assert.equal(maxWidth, undefined, `用 maxWidth 压缩了文字：「${s}」`);
    assert.ok(left >= rect.x && left + width <= rect.x + rect.w, `左右越出卡片：「${s}」 左缘=${left} 右缘=${left + width} 卡片=${rect.x}~${rect.x + rect.w}`);
    assert.ok(cy - size * m.s / 2 >= rect.y && cy + size * m.s / 2 <= rect.y + rect.h, `上下越出卡片：「${s}」 y=${cy}`);
    for (const box of forbidden) assert.equal(area(box,{x:left,y:cy-size*m.s/2,w:width,h:size*m.s}),0,'文字压住操作键：'+s);
    drawn.push(s);
  };
  if (key==='createRadialGradient' || key==='createLinearGradient') return ()=>({addColorStop(){}});
  return Reflect.get(obj,key) ?? (()=>{});
}});
screen['touch']=true; screen['time']=1; screen['drawCard'](canvas,longCard,rect,3);
// 主行必须写出这次的变化（含「→」），底部必须写出受益的装备；两者都要在卡片范围内原样画出。
assert.ok(drawn.some(s => s.includes('→')), drawn.join(' / '));
for (const s of drawn.filter(s => s.startsWith('当前受益：'))) assert.ok(s.length > 6, '受益行只写了「当前受益：」却没有对象');
assert.ok(drawn.some(s => s.startsWith('当前受益：') && s.length > 6), `这张卡没有画出受益对象：${drawn.join(' / ')}`);
// v1.8.0：看正式武器格，试射不占格。新武器、协同和事件效果都检查实画。
{
  const id = 'arc';
  const def = weaponDefOf(id);
  const fresh = {key:`weapon:${id}`, kind:'weapon', title:def.name, tag:'新武器', description:def.summary, color:def.color, icon:id, apply(){}} as UpgradeOption;
  // 武器图标的辉光贴图要建画布：这里没有网页，给一个只会返回空对象的替身
  const stub: object = new Proxy({}, { get: () => () => stub, set: () => true });
  globalThis.document ??= { createElement: () => stub } as unknown as Document;
  const slots=shift(['missile','g_turret_01']);
  slots.trialWeapon={id:'g_turret_01',left:3};
  screen.open([a,b,d,fresh],slots); screen['layout'](390,844);
  rect = screen['rects'][3]!; drawn.length = 0; Object.assign(screen,{touch:true,time:1}); screen['drawCard'](canvas,fresh,rect,3);
  // 简介要么整句做主行，要么拆成主行 + 正文：拼起来必须等于简介原文，一个字不丢
  assert.ok(drawn.join('').includes(def.summary),drawn.join(' / '));
  assert.equal(drawn.filter(s => s===`选后武器 2/${MAX_WEAPON_SLOTS}`).length,1,drawn.join(' / '));
  assert.equal(cardTextOf(fresh,shift(['missile','nova','arc'])).slots,`选后武器 4/${MAX_WEAPON_SLOTS}`);
  // v1.8.0：联动增加或改名时，要有对应的触发和效果短句。每对协同都要能反向配装。
  for (const link of LINKS) assert.match(combinationEffects(id,null,link.name).hints.join(''),/^.+可.+$/,link.name);
  for (const pair of SYNERGIES) for (const own of pair.weapons) {
    const other=pair.weapons.find(w=>w!==own)!;
    assert.deepEqual(combinationEffects(own,pair.name,null).hints,['配'+weaponDefOf(other).name+' · '+pair.desc.split('：')[1]]);
  }
  for (const [icon,hint,effect] of [
    ['arc','⚡ 协同 → 弹幕　联动 → 串灯',/配余烬飞弹.*冷却 [-−]15%.*穿透.*追打/],
    ['g_beam_09','联动 → 旧城霓虹 / 联动 → 末站检票',/光束聚焦.*追打、减速/],
  ] as const) {
    const def=weaponDefOf(icon);
    const card={...weapon(icon),description:def.summary+'　'+hint};
    screen.open([card,a,b],w);
    screen['layout'](390,844);
    rect=screen['rects'][0]!;
    drawn.length=0;
    screen['time']=1;
    screen['drawCard'](canvas,card,rect,0);
    assert.match(drawn.join(''),effect);
    assert.ok(drawn.includes(`选后武器 2/${MAX_WEAPON_SLOTS}`));
  }
}
screen.open([a,b,d,partial],w); screen['layout'](360,700);
rect = screen['rects'][3]!;
drawn.length = 0;
screen['time']=1; screen['drawCard'](canvas,partial,rect,3);
assert.match(drawn.join(''),/现在.*护甲.*有炮台后.*炮台射击间隔 -6%/);
assert.doesNotMatch(drawn.join(''),/部分需要|当前受益：幸存者/);
// v1.8.0：缺主效果、缺次效果、全生效、禁疗各走真实道具。发牌的有效性不能被显示逻辑改变。
const ration=item('i030');
const mixed=cardTextOf(ration,w);
assert.match(mixed.headline,/现在.*护甲 \+3 点/);
assert.match(mixed.required.join(''),/有随从后.*随从伤害 \+8%/);
const active=cardTextOf(ration,shift(['wolf']));
assert.match(active.headline,/随从伤害 \+8%/);
assert.ok(!active.need && active.required.join('').includes('护甲'));
const duel=shift();
duel.player.healBlocked=true;
const healing=cardTextOf(item('i308'),duel);
assert.match(healing.headline,/现在.*护甲/);
assert.match(healing.required.join(''),/禁疗结束后.*治疗量/);
assert.ok(!cardBenefit(item('i051'),duel).inactive);
assert.match(cardTextOf(item('i051'),duel).headline,/禁疗结束后/);
assert.match(cardTextOf(passiveOption('regen',0),duel).required.join(''),/禁疗/);
const blockedReward=(id:string)=>cardTextOf(rewardOption(ALL_REWARDS.find(r=>r.id===id)!,'B'),duel);
assert.match(blockedReward('U04').headline,/20 经验.*临时盾 6/);
assert.match(blockedReward('U04').required.join(''),/落箱时没禁疗.*12 生命/);
assert.match(blockedReward('U13').required.join(''),/禁疗中不触发.*低于 25%/);
assert.match(blockedReward('P22').required.join(''),/禁疗结束后/);
assert.match(combinationEffects('wolf',null,'随队机修',true).hints.join(''),/解禁后回血/);

// v1.8.0：逐件实选，独立按幸存者只有余烬飞弹时的攻击来源核对卡面。匮乏让钥匙也有收益。
const missing = new Set<ItemEffectKey>(['turretDamageMul','turretFireRateMul','summonDamageMul','summonSpeedMul',
  'summonCountAdd','thornsMul','meleeAreaMul','zoneAreaMul','burnMul','chillMul']);
const selfCrit: string[] = [];
for (const def of ITEM_DEFS) {
  const run = new GameWorld(audio,['scarceLoot'],undefined,'scavenger','survivor',{levelIndex:Math.max(0,def.homeAct)*5});
  for (const id of Object.keys(run.player.items)) delete run.player.items[id];
  run.refreshItemMods();
  const option = itemOption(def,0,itemNeeds(def,run));
  const snapshot = cardBenefit(option,run);
  const text = cardTextOf(option,run);
  const lines = [text.headline,...text.required].map(line=>line.replace(/^现在/,''));
  assert.equal(run.player.mods.critAdd,0);
  assert.ok(option.apply(run),def.id);
  const crit = run.player.mods.critAdd;
  const keys = Object.keys(def.effects) as ItemEffectKey[];
  assert.equal(lines.length,keys.length,def.id);
  for (const key of keys) {
    const now = !missing.has(key) && (key!=='critDamageMul' || crit>0);
    const value = ITEM_EFFECT_NAME[key]+' '+effectText(key,def.effects[key]!);
    const matches = lines.filter(line=>line===value || line.endsWith('后，'+value));
    assert.equal(matches.length,1,def.id+' '+value);
    assert.equal(matches[0]===value,now,def.id+' '+matches[0]);
    if (key!=='critDamageMul') continue;
    assert.equal(run.player.mods.critDamageMul,def.effects.critDamageMul);
    assert.equal(crit,def.effects.playerCritAdd??0);
    if (!crit) continue;
    selfCrit.push(def.id);
    assert.equal(snapshot.inactive,false);
    assert.doesNotMatch(snapshot.line,/需要|尚无/);
    assert.equal(text.need,undefined);
    const next = cardTextOf(itemOption(def,1,itemNeeds(def,run)),run);
    assert.match([next.headline,...next.required].join(''),/暴击伤害 .*→.*暴击率 .*→/);
  }
}
assert.deepEqual(selfCrit,['i072','i131','i172','i193']);
process.stdout.write(`道具卡逐件核对 ${ITEM_DEFS.length} 件，自带暴击率和暴伤 ${selfCrit.length} 件\n`);

// v1.7.10 主行折行：没有标点的长句也要每行都放得下，不丢字、不压扁
{
  const style = {size: 17, weight: 800, align: 'left', color: '#fff'} as import('../src/ui/widgets').TextStyle;
  const long = '每过一秒伤害都会继续累积并且不会被任何方式打断或清除';
  const width = 210;
  for (const text of [long, '甲'.repeat(30), '短句', '飞弹数 1 → 2，冷却 0.55→0.50s，伤害也提高一些']) {
    const lines = breakHeadline(text, ctx, style, width);
    assert.equal(lines.join(''), text, '折行不能丢字或改字');
    assert.ok(lines.every(line => measure(line, 17) <= width), lines.map(l => measure(l, 17)).join(','));
    assert.ok(lines.length <= 3);
  }
  assert.equal(breakHeadline('短句', ctx, style, width).length, 1);
  // v1.8.0：两项都能独立成行时，数值跟着自己的属性名。
  assert.deepEqual(breakHeadline('片数 2，单片伤害 22',ctx,{...style,size:14},130), ['片数 2，','单片伤害 22']);
}

// v1.8.0：从注册表走到卡面，逐属性反查同一张数值表，普通升一级和金卡跨两级都验。
const upgraded = (id: string, from: number, step = 1): UpgradeOption => ({
  ...weapon(id), kind: step === 2 ? 'boost' : 'weapon', fromLevel: from, tag: `Lv ${from} → ${from + step}`,
  description: weaponDefOf(id).describe(from + step, step === 2 ? from : undefined),
});
const ice = [...CATALOG_MAP.values()].find(s => s.name === '冰壳雾嘴')!;
assert.equal(cardTextOf(upgraded(ice.id,2),w).headline, '伤害 3 → 4');
// v1.8.0：宠物的攻击和复活各有计时。补位检查不能写成攻击冷却。
const hound = cardTextOf(upgraded('g_summon_01',2),w);
assert.match(hound.headline,/^伤害 /);
assert.match(hound.body,/补位检查 6s → 4.56s/);
const byLabel = {
  伤害: 'damage', 单片伤害: 'damage', 片数: 'count', 飞弹数: 'count', 弹数: 'count', 连跳: 'count',
  炮台数: 'count', 随从数: 'count', 圈数: 'count', 投掷数: 'count', 镖数: 'count',
  冷却: 'cooldown', 补位检查: 'cooldown', 射程: 'range', 半径: 'area', 外圈半径: 'area', 持续: 'duration',
} as const;
const arches = new Set<string>();
let comparisons = 0;
for (const spec of CATALOG_MAP.values()) {
  arches.add(spec.archetype);
  for (const step of [1,2]) for (let from = 1; from + step <= 5; from++) {
    const { headline, body } = cardTextOf(upgraded(spec.id,from,step),w);
    const parts = [headline, ...body.split(' · ')];
    if (spec.archetype==='summon') assert.doesNotMatch(parts.join(' '),/冷却/);
    assert.ok(headline.includes('→'), spec.id + ' ' + headline);
    for (const s of parts.filter(t => t.includes('→'))) {
      const m = /^([^ ]+) ([\d.]+)s?\s*→\s*([\d.]+)s?$/.exec(s);
      assert.ok(m, spec.name + ' ' + s);
      // v1.8.0：只有石片环的范围升级只改变外圈。
      if (spec.id === 'g_orbit_01' && m[1]!.includes('半径')) assert.equal(m[1], '外圈半径');
      const key = byLabel[m[1] as keyof typeof byLabel];
      assert.ok(key, s);
      const values = spec.stats[key];
      const pair = [values[from-1]!,values[from+step-1]!];
      const round = key === 'damage' && Math.round(pair[0]!) !== Math.round(pair[1]!);
      assert.deepEqual([Number(m[2]),Number(m[3])], pair.map(v=>round ? Math.round(v) : +v.toFixed(2)), spec.id+' '+s);
      assert.notEqual(m[2],m[3],s);
    }
    if (spec.archetype === 'orbit') {
      assert.ok(parts.some(s=>s.startsWith('片数 ')) && parts.some(s=>s.startsWith('单片伤害 ')), parts.join(' / '));
    }
    comparisons++;
  }
}
assert.equal(arches.size,13);
for (const id of ALL_WEAPON_IDS.filter(id=>!CATALOG_MAP.has(id))) {
  for (const step of [1,2]) for (let from=1;from+step<=5;from++) {
    const opt = upgraded(id,from,step);
    const {headline,body} = cardTextOf(opt,w);
    const normalized = (s:string)=>s.replaceAll(' ', '').replace('片数','刃数').replace('单片伤害','伤害');
    assert.ok(opt.description.split(' · ').some(s=>normalized(s)===normalized(headline)), id+' '+headline);
    if (id==='orbit') assert.match(headline+' '+body,/片数 .*单片伤害|单片伤害 .*片数/);
  }
}
for (const d of ITEM_DEFS) for (const lv of [0,1]) {
  const opt = item(d.id,lv);
  const {headline,body} = cardTextOf(opt,layoutWorld);
  const facts = cardBenefit(opt,layoutWorld).changes ?? [];
  for (const fact of facts) assert.equal([headline,...body.split(' · ')].filter(t=>t.replace(/^现在/,'')===fact).length,1,d.name+' '+body);
  if (facts.length) assert.doesNotMatch(headline+body, /[／/]\s*级|升后累计/);
}
for (const def of ALL_REWARDS) {
  const opt = {...power,key:'reward:'+def.id,kind:def.kind,icon:'supply',title:def.name,description:def.copy};
  const {headline,body}=cardTextOf(opt,w);
  assert.ok(headline,def.name);
  if (def.kind==='pact') assert.equal(headline,def.copy);
  if (def.id==='U10') assert.deepEqual([headline,body],['帮手助战 12 秒','不占武器格']);
}
// v1.8.0：首次获得和进化不经过普通升阶描述，环刃仍要能同时读出两个数。
for (const id of ['orbit', ...[...CATALOG_MAP.values()].filter(s=>s.archetype==='orbit').map(s=>s.id)]) {
  const fresh = {...weapon(id),description:weaponDefOf(id).summary};
  const {headline} = cardTextOf(fresh,w);
  assert.match(headline,/片数 \d+，单片伤害 [\d.]+/,id+' '+headline);
}
for (const id of ['missile_prime','orbit_prime']) {
  const def = weaponDefOf(id);
  const t = cardTextOf({...weapon(id),kind:'evolve',key:'evolve:'+id,tag:'进化',description:def.summary},w);
  assert.ok(t.headline && t.benefit, id);
  if (id==='orbit_prime') {
    assert.equal(t.headline,'片数 5 → 9');
    assert.match(t.body,/单片伤害 20/);
  }
}
for (const kind of ['passive','boost'] as const) {
  const opt={...passiveOption('power',0),kind};
  assert.equal(cardTextOf(opt,w).headline,kind==='boost'?'伤害 100% → 116%':'伤害 100% → 108%');
}
assert.equal(cardTextOf({...power,kind:'heal',key:'heal',description:'回复 40% 最大生命'},w).headline,'回复 40% 最大生命');

// v1.8.0：四种手机尺寸加桌面、窄横屏，交叉切换卡数、快速模式和重掷余额。
const sizes = [[390,844],[375,667],[320,568],[844,390],[1280,800],[667,375],[568,320],[320,480],[568,280]] as const;
type Box = import('../src/ui/widgets').Rect;
function area(a:Box,b:Box) {
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}
let layouts=0;
for (const [width,height] of sizes) for (const count of [3,4]) for (const fast of [true,false]) for (const rerolls of [0,1]) {
  const game = shift();
  game.banishPending=true;
  game.rewards.rerolls=rerolls;
  const s = new LevelUpScreen();
  const orbit = upgraded('g_orbit_01',4);
  const hand = [a,b,partial,orbit].slice(4-count);
  s.open(hand,game);
  s.onReroll=()=>hand;
  if (quickPickEnabled()!==fast) toggleQuickPick();
  Object.assign(s,{touch:true,time:1});
  s['layout'](width,height);
  const cards=s['rects'];
  assert.equal(cards.length,count);
  assert.equal(!!s['confirmRect'],!fast);
  assert.equal(!!s['rerollRect'],!!rerolls);
  const buttons=[s['confirmRect'],s['rerollRect'],s['previewRect']].filter((b):b is Box=>!!b);
  const boxes=[...cards,...buttons];
  for (const [i,box] of boxes.entries()) {
    assert.ok(box.w>=44 && box.h>=44 && box.x>=0 && box.y>=0 && box.x+box.w<=width && box.y+box.h<=height,JSON.stringify(box));
    for (const other of boxes.slice(i+1)) assert.equal(area(box,other),0,JSON.stringify([width,height,box,other]));
  }
  if (width===320 && count===4) assert.equal(new Set(cards.map(c=>c.x)).size,2);
  if (width===844 && rerolls && !fast) assert.equal(s['confirmRect']!.y,s['rerollRect']!.y);
  rect=cards[count-1]!;
  forbidden=[...buttons,s['cornerRects'][count-1]!];
  drawn.length=0;
  s['drawCard'](canvas,orbit,rect,count-1);
  const full=drawn.join('');
  assert.ok(full.includes('片数 3 → 4') && full.includes('单片伤害 48.3 → 47.7'), [width,height,full].join(' / '));
  // 窄屏实绘检查，角标在场时长句不能溢出，末尾的数字、条件和补给效果都要保留。
  const id = 'g_bolt_12';
  const trial = ALL_REWARDS.find(r=>r.id==='U10')!;
  for (const opt of [
    {...weapon(id),description:weaponDefOf(id).summary},
    {...power,kind:'supply' as const,key:'reward:U10',icon:'supply',title:trial.name,description:trial.copy},
    itemOption(ITEM_BY_ID.get('i109')!,0,itemNeeds(ITEM_BY_ID.get('i109')!,game)),
  ]) {
    drawn.length=0;
    s['drawCard'](canvas,opt,rect,count-1);
    const text = cardTextOf(opt,game);
    assert.ok(drawn.join('').includes(text.headline),drawn.join(' / '));
    if (text.need) assert.ok(drawn.join('').includes(text.need),drawn.join(' / '));
  }
  // v1.8.0：实持一级才有前后值。缺少近战武器的条件可能在正文，不能只比对卡面顶层的要求。
  game.player.items.i209=1;
  const hook=ITEM_BY_ID.get('i209')!;
  const held=itemOption(hook,1,itemNeeds(hook,game));
  const bolt={...weapon(id),description:weaponDefOf(id).summary};
  const long={...weapon('g_summon_35'),description:weaponDefOf('g_summon_35').summary};
  const clock=ALL_REWARDS.find(r=>r.id==='U13')!;
  const low={...power,kind:'supply' as const,key:'reward:U13',icon:'supply',title:clock.name,description:clock.copy};
  const index=2;
  s['options'][index]=bolt;
  rect=cards[index]!;
  for (const seal of [true,false]) {
    game.banishPending=seal;
    forbidden=seal?[...buttons,s['cornerRects'][index]!]:buttons;
    for (const opt of [held,orbit,bolt,long,low]) {
      drawn.length=0;
      s['drawCard'](canvas,opt,rect,index);
      const joined=drawn.join('');
      const msg=[width,height,count,fast,rerolls,seal,joined].join(' / ');
      const text=cardTextOf(opt,game);
      assert.ok(joined.includes(text.headline),msg);
      if (text.need) assert.ok(joined.includes(text.need),msg);
      if (opt===held) assert.ok(joined.includes('有近战武器后，近战范围 +4.2%'),msg);
      if (opt===orbit) assert.ok(joined.includes('单片伤害 48.3 → 47.7'),msg);
      if (opt===low) assert.ok(joined.includes('生命首次低于 25% 时触发'),msg);
      if (opt===long) assert.ok(joined.includes(opt.title),msg);
    }
  }
  forbidden=[];
  layouts++;
}
assert.equal(layouts,sizes.length*8);
// v1.8.0：挤出通用测字缓存后，原尺寸重画不重排主行。旋转后须按新宽度重新测量。
{
  const opt={...weapon('g_bolt_12'),description:weaponDefOf('g_bolt_12').summary};
  const title=cardTextOf(opt,w).headline;
  const s=new LevelUpScreen();
  s.open([a,b,d,opt],w);
  Object.assign(s,{touch:true,time:1});
  let measured=0;
  const probe=new Proxy(canvas,{get(obj,k){
    if (k==='measureText') return (line:string)=>{
      if (line===title) measured++;
      return obj.measureText(line);
    };
    return Reflect.get(obj,k);
  }});
  function render(width:number,height:number) {
    s['layout'](width,height);
    rect=s['rects'][3]!;
    drawn.length=0;
    s['drawCard'](probe,opt,rect,3);
    assert.ok(drawn.join('').includes(title));
  }
  render(390,844);
  for (let i=0;i<1024;i++) measureText(ctx,'测字'+i,{size:12});
  measured=0;
  render(390,844);
  assert.equal(measured,0,'同一张卡每帧重复排版');
  render(568,280);
  assert.ok(measured>0,'屏幕旋转后仍使用旧折行');
}
process.stdout.write(`卡面：${arches.size} 类，${comparisons} 个目录升级组合，${layouts} 组布局，按钮交叠 0。\n`);

// v1.8.0：追踪只读取目标位置和存活状态。
const target = {x:-100,y:0,dead:false} as import('../src/entities/Enemy').Enemy;
Object.assign(w,{eggs:[],enemiesNear:()=>[], nearestEnemies:(_x:number,_y:number,_r:number,_n:number,out:unknown[])=>{out.splice(0,out.length,target);return out;},particles:{burst(){}},audio:{play(){}},storm:{warn:0},boss:{dead:false},spawner:{nextBoss:{time:30}},time:1});
Object.assign(w.player,{x:0,y:0});
// 同样叫炮塔或回程镖，是否进入武器齐射取决于弹体在哪里生成。
for (const [id,expected] of [['g_turret_01',true],['g_boomerang_01',true],['boomerang',false]] as const) {
  const source = shift([id]);
  Object.assign(source,{nearestEnemies:w.nearestEnemies,findNearestEnemy:()=>target,enemiesNear:()=>[],particles:w.particles,audio:w.audio});
  Object.assign(source.player,{x:0,y:0});
  const gun = source.weapons[0]!;
  gun.update(1,source); gun.update(0.05,source);
  assert.equal(source.projectiles.length>0,expected,id);
  assert.equal(emitsProjectile(gun),expected,id);
}
const engineer = CHARACTERS.find(c=>c.skill.kind==='turret')!;
const crew = shift(['boomerang'],CHARACTERS.indexOf(engineer));
const skill = new SkillSystem(engineer);
Object.assign(crew,{skill,nearestEnemies:w.nearestEnemies});
// v1.8.0：技能炮台和随从沿用技能系统的生命、嘲讽与受击字段。
const unit = {x:0,y:0,life:3,tick:0,dmg:1,color:'#fff',...allyBase(Math.round(crew.player.maxHp * 0.6))};
skill.passive.turrets.push({...unit,kind:'turret',taunt:240,radius:15}); skill.update(0.05,crew);
assert.equal(crew.projectiles.length,1);
assert.deepEqual(effectTargets(crew,'projSizeMul'),[engineer.skill.name]);
assert.ok(cardBenefit({...power,key:'reward:P16'},crew).inactive);
skill.passive.turrets.length=0; skill.passive.minions.push({...unit,kind:'pet',speed:20});
skill.update(0.05,crew);
assert.ok(skill.passive.minions[0]!.x<0); assert.equal(crew.projectiles.length,1);
assert.equal(noticeBlocked(w,false),false); assert.equal(noticeBlocked(w,true),true);
w.storm.warn=1; assert.equal(noticeBlocked(w,false),true); w.storm.warn=0;
Object.assign(w,{banner:{}}); assert.equal(noticeBlocked(w,false),true); Object.assign(w,{banner:null,boss:null}); assert.equal(noticeBlocked(w,false),false);
const fire = () => { const n = w.projectiles.length; w.weapons[0]!.update(2,w); assert.equal(w.projectiles.length,n+1); return w.projectiles[n]!; };
const tick = () => GameWorld.prototype['updateProjectiles'].call(w,0.01);
const oldShot = fire(); assert.equal(oldShot.homingAssisted,false);
const intrinsic = new Projectile({x:0,y:0,angle:0,speed:50,turnRate:1,damage:2,radius:1,life:2,pierce:0,color:'#fff',knockback:1,target,weapon:'missile'});
w.projectiles.push(intrinsic);
w.player.passiveLevels.homing=1; w.player.mods = computeModifiers(w.player.passiveLevels);
target.y=80; tick();
assert.notEqual(intrinsic.vy,0); assert.equal(w.links.notice(0,false),undefined);
target.y=0; const q = fire(); const start = w.projectiles.indexOf(q);
assert.ok(q.homingAssisted); target.y=80; const vy=q.vy; tick(); assert.notEqual(q.vy,vy); tick();
w.rewards.owned.add('P16'); w.rewards.owned.add('P17');
const life=q.life; onVolley(w,w.weapons[0]!,start); assert.equal(q.dmgMul,undefined); assert.equal(q.life,life);
w.rewards.steadyReady = true; w.player.moving = true;
onVolley(w,w.weapons[0]!,start); assert.equal(q.dmgMul,1.3); assert.equal(q.life,life*1.35);
assert.equal(w.links.notice(10,true),undefined);
for (const part of ['追踪仪','三脚底座','风向袖标']) assert.ok(w.links.notice(2.5,false)?.includes(part));
onVolley(w,w.weapons[0]!,0); assert.equal(w.links.notice(1,false),undefined);
process.stdout.write(`通过：${hands} 手三选、4 组道具用途、4 把武器用途、3 类实效提示；缺装补位、书签和提示避让断言通过。\n`);
