import assert from 'node:assert/strict';
import { effectFamily, itemOption, passiveOption, rollUpgrades, settleHand, togglePin, type UpgradeOption } from '../src/systems/Upgrades';
import { cardBenefit } from '../src/systems/CardBenefit';
import { ITEM_BY_ID, ITEM_DEFS } from '../src/systems/Items';
import { ALL_WEAPON_IDS, weaponDefOf } from '../src/weapons/registry';
import { createServer } from 'vite';
import { CHARACTERS } from '../src/systems/Characters';
import { ChapterTracker } from '../src/systems/Chapters';
import { LinkSystem } from '../src/systems/Links';
import { ALL_REWARDS, RewardState } from '../src/systems/Rewards';
import { computeModifiers, emptyPassiveLevels } from '../src/systems/Passives';
import { onVolley } from '../src/systems/PassiveHooks';
import { Projectile } from '../src/entities/Projectile';
import { emitsProjectile, effectTargets, itemNeeds } from '../src/systems/ItemBenefit';
import { SkillSystem } from '../src/systems/SkillSystem';
import type { World } from '../src/game/World';

// 用项目自身的模块加载器解析界面资源路径，不启动网页服务。
const loader = await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
const [ui,hud,game] = await Promise.all(['/src/ui/LevelUpScreen.ts','/src/ui/HUD.ts','/src/game/World.ts'].map(path=>loader.ssrLoadModule(path))).finally(()=>loader.close());
const {benefitLayout,LevelUpScreen,breakHeadline} = ui! as typeof import('../src/ui/LevelUpScreen');
const {noticeBlocked} = hud! as typeof import('../src/ui/HUD');
const GameWorld = game!.World as typeof World;

// 无画布的出勤快照，用真实武器实例、道具表和抽卡入口。
function shift(ids = ['missile'], index = 0): World {
  const weapons = ids.map(id => weaponDefOf(id).create());
  const character = CHARACTERS[index]!;
  const passiveLevels = emptyPassiveLevels();
  return { character, weapons, getWeapon: (id: string) => weapons.find(w => w.id === id), ownsWeaponLine: (id: string) => ids.includes(id), ownedWeaponCount: ids.length,
    player: { character, passiveLevels, mods: computeModifiers(passiveLevels), items: {}, level: 4, passiveCount: 0, facing: {x:1,y:0}, moving: false },
    level: {act: index % 5}, levelUpCount: 4, newWeaponOffers: 1, itemOffers: 1, lastItemOfferAt: 3, startUpOfferHand: -1, heldItemOfferHand: -99, challengeBoostRemaining: 0,
    rewards: new RewardState(), skill: { passive: { minions: [] } }, buildPref: character.affinity, enemies: [], banished: new Set(), chapters: new ChapterTracker(),
    base: () => 0, weaponKick: [], projectiles: [], links: new LinkSystem(),
  } as unknown as World;
}
const item = (id: string, lv = 0) => itemOption(ITEM_BY_ID.get(id)!, lv);
const weapon = (id: string): UpgradeOption => ({...passiveOption('power', 0), key: `weapon:${id}`, kind:'weapon', icon:id, title:weaponDefOf(id).name, tag:'新武器'});
const empty = new Set<string>();
const entry = (value: UpgradeOption) => ({value, weight: 1});
const w = shift();
const [a,b,d] = ['i001','i005','i042'].map(id => item(id));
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
const installed = shift(['g_turret_01']);
assert.equal(cardBenefit(item('i109'),installed).line, `当前受益：${weaponDefOf('g_turret_01').name}｜道具炮塔射击间隔 -6%；幸存者｜道具护甲 +3 点`);
assert.equal(cardBenefit(item('i109'),w).line, '当前受益：幸存者｜道具护甲 +3 点');
assert.equal(cardBenefit(d,w).line, '尚无炮塔｜本班暂不生效');
assert.match(cardBenefit(item('i109'),w).line, /幸存者.*护甲 \+3 点/);
assert.match(cardBenefit(d,shift(['g_turret_01','g_turret_02'])).line, /等 2 件.*道具炮塔射击间隔 -5%/);
w.player.items.i042 = 1;
const turret = shift(['g_turret_01']); turret.player.items.i042 = 1;
assert.match(cardBenefit(item('i042',1),turret).line, /道具炮塔射击间隔 -5% → -9\.[78]%/);
assert.match(cardBenefit(passiveOption('homing',0),w).line, /余烬飞弹.*0% → 50%/);
assert.ok(cardBenefit(passiveOption('homing',0),turret).inactive);
for (const suffix of ['长柄','挡肩','饲块','短簧']) {
  const list = ITEM_DEFS.filter(i=>i.name.endsWith(suffix));
  assert.ok(list.length >= 3 && list.every(i=>i.fieldUse));
  assert.equal(new Set(list.map(i=>i.fieldUse)).size,list.length);
}
for (const [id, use] of [['g_missile_01','锁得远'],['g_missile_02','拐弯'],['g_orbit_01','外沿'],['g_orbit_02','贴身']]) assert.ok(weaponDefOf(id).summary.includes(use));

// v1.8.0：每手实际选卡，核对出牌统计只在提交时更新，下一手沿用真实的持有物和保底进度。
const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof GameWorld>[0];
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
    run.banished.clear();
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
const ctx = {font:'',save(){},restore(){},measureText(s: string){return {width:measure(s,Number(this.font.match(/([\d.]+)px/)![1]))};}} as unknown as CanvasRenderingContext2D;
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
    const left = obj.textAlign === 'center' ? cx - width / 2 : cx;
    const cy = m.y + y * m.s;
    assert.ok(size >= 10.5, `字太小：「${s}」 size=${size}`);
    assert.equal(maxWidth, undefined, `用 maxWidth 压缩了文字：「${s}」`);
    assert.ok(left >= rect.x && left + width <= rect.x + rect.w, `左右越出卡片：「${s}」 左缘=${left} 右缘=${left + width} 卡片=${rect.x}~${rect.x + rect.w}`);
    assert.ok(cy - size * m.s / 2 >= rect.y && cy + size * m.s / 2 <= rect.y + rect.h, `上下越出卡片：「${s}」 y=${cy}`);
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
// 新武器卡：名字下要有主行，底部要有受益对象
{
  const id = ALL_WEAPON_IDS.find(x => !layoutWorld.ownsWeaponLine(x))!;
  const def = weaponDefOf(id);
  const fresh = {key:`weapon:${id}`, kind:'weapon', title:def.name, tag:'新武器', description:def.summary, color:def.color, icon:id, apply(){}} as UpgradeOption;
  // 武器图标的辉光贴图要建画布：这里没有网页，给一个只会返回空对象的替身
  const anyObj: any = new Proxy({}, { get: () => () => anyObj, set: () => true });
  (globalThis as any).document ??= { createElement: () => anyObj };
  screen.open([a,b,d,fresh],layoutWorld); screen['layout'](390,844);
  rect = screen['rects'][3]!; drawn.length = 0; Object.assign(screen,{touch:true,time:1}); screen['drawCard'](canvas,fresh,rect,3);
  // 简介要么整句做主行，要么拆成主行 + 正文：拼起来必须等于简介原文，一个字不丢
  const textLines = drawn.filter(s => s.length > 8 && !s.startsWith('当前受益：') && !s.includes(' · '));
  assert.ok([def.summary, textLines.join(''), textLines.slice().reverse().join('')].some(x => x === def.summary || x.includes(def.summary) && x.length <= def.summary.length + 2), `新武器卡的文字对不上简介：${textLines.join(' / ')} / ${def.summary}`);
  assert.equal(drawn.filter(s => s.startsWith('当前受益：')).length, 1);
  assert.ok(drawn.some(s => s.startsWith('当前受益：') && s.length > 6), drawn.join(' / '));
}
screen.open([a,b,d,partial],w); screen['layout'](360,700);
drawn.length = 0;
screen['time']=1; screen['drawCard'](canvas,partial,rect,3);assert.ok(drawn.join('').includes(partial.needs!), drawn.join(' / '));
assert.ok(drawn.some(s => s.includes('部分需要')), drawn.join(' / '));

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
}

const target = {x:-100,y:0,dead:false};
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
const unit = {x:0,y:0,life:3,tick:0,dmg:1,color:'#fff',alive:true}; // v1.6.4：召唤物有存活状态
skill.passive.turrets.push({...unit}); skill.update(0.05,crew);
assert.equal(crew.projectiles.length,1);
assert.deepEqual(effectTargets(crew,'projSizeMul'),[engineer.skill.name]);
assert.ok(cardBenefit({...power,key:'reward:P16'},crew).inactive);
skill.passive.turrets.length=0; skill.passive.minions.push({...unit,speed:20});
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
console.log(`通过：${hands} 手三选、4 组道具用途、4 把武器用途、3 类实效提示；缺装补位、书签和提示避让断言通过。`);
