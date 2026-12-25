// v1.8.0：以实际菜单、战斗画笔和存储为准，覆盖小屏组合、键鼠和触屏。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import type { Input, PointerPoint } from '../src/systems/Input';
import type { Rect } from '../src/ui/widgets';
import { activeSkillTutorial, skillBubble, area, ctx, labels, paths, saved, storage, run, spawn, applyReward, sizes, skillButtonRect, pauseButtonRect, REWARD_BY_ID, LEVELS, CharacterScreen } from './lib/hud';
import { game, resize, allowScreenImages, SpiritWolf } from './lib/shell';

const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const load = (name: string) => server.ssrLoadModule('/src/' + name + '.ts');
const { pause, title, levelUp, audio, hud } = game as unknown as {
  pause: import('../src/ui/PauseMenu').PauseMenu;
  title: import('../src/ui/TitleScreen').TitleScreen;
  levelUp: import('../src/ui/LevelUpScreen').LevelUpScreen;
  audio: import('../src/systems/Audio').SoundFx;
  hud: import('../src/ui/HUD').HUD;
};
function input(point?: PointerPoint, key = '', isTouch = true): Input {
  return { mouse: point ?? { x: -1, y: -1 }, wheelY: 0, dragDY: 0, isTouch, showKeyHints: !isTouch,
    pressedAny: (...keys: string[]) => keys.includes(key), consumeClick: () => point ?? null,
    cancelPendingTouch() {}, clearClicks() {} } as unknown as Input;
}
function paint(draw: () => void) {
  paths.length = labels.length = 0;
  draw();
  return labels.filter(l => l.alpha > 0).map(l => l.text).join('|');
}
function separate(w: number, h: number, rects: Rect[]) {
  for (const [i,r] of rects.entries()) {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x+r.w <= w+0.01 && r.y+r.h <= h+0.01, JSON.stringify([w,h,r]));
    for (const q of rects.slice(i+1)) assert.equal(area(r,q),0,JSON.stringify([w,h,r,q]));
  }
}
const center = (r: Rect, k = 1) => ({x: (r.x+r.w/2)*k, y: (r.y+r.h/2)*k});
const views = [...sizes,[768,1024],[320,320],[568,320]] as const;
const progressKey = 'ember-swarm.records.v1';
const records = {...game.records, runs:1, credits:140, totalKills:37, achievements:{firstRun:1}};
const pass = (s:string) => process.stdout.write(s+'\n');
try {
  const { initialMotionSetting } = await load('render/motion') as typeof import('../src/render/motion');
  Object.assign(window,{matchMedia:(q:string)=>({matches:q==='(prefers-reduced-motion: reduce)'})});
  assert.ok(initialMotionSetting());
  saved.set('ember.reducedMotion','0');
  assert.equal(initialMotionSetting(),false);
  saved.set('ember.reducedMotion','坏值');
  assert.ok(initialMotionSetting());
  storage(true);
  assert.ok(initialMotionSetting());
  storage();
  saved.delete('ember.reducedMotion');
  Reflect.deleteProperty(window,'matchMedia');
  assert.equal(initialMotionSetting(),false);

  const { LevelScreen, departureFor } = await load('ui/LevelScreen') as typeof import('../src/ui/LevelScreen');
  const { purchaseBaseNode } = await load('game/save') as typeof import('../src/game/save');
  for (const [i,level] of LEVELS.entries()) {
    for (const tier of [0,1,2]) {
      const progress = { [level.id]: tier };
      if (i) assert.equal(departureFor(progress,i,2),null);
      if (i) progress[LEVELS[i-1]!.id] = 1;
      assert.deepEqual(departureFor(progress,i,2),{kind:'start',level:i,tier});
    }
  }
  for (const [w,h] of views) {
    const s = new CharacterScreen();
    s.open('survivor',LEVELS[0]!);
    s.update(1,input(),w,h);
    const r = s['cells'][1]!;
    if (w === 768) assert.ok(s['detailRect'].x >= s['cells'][4]!.x+s['cells'][4]!.w);
    const min = center(r);
    const max = {x:min.x,y:s['gridTop']+s['gridH']};
    s.update(1,input({...min,bounds:{min,max}}),w,h);
    assert.equal(s.selected,'survivor');
    s.update(1,input(min),w,h);
    assert.notEqual(s.selected,'survivor');
  }
  saved.set(progressKey,JSON.stringify(records));
  localStorage.setItem = () => { throw Error('拒写'); };
  // v1.8.0：双拒写必须要求核对，不能按余额不足处理。
  assert.equal(purchaseBaseNode('F1'),undefined);
  assert.equal(saved.get(progressKey),JSON.stringify(records));
  storage();
  assert.equal(purchaseBaseNode('F1')?.base.F1,1);
  pass('S4-13 可见网格、75 组锁关与档位、基地拒写返回值通过');

  resize(1280,800);
  title.update(2,input(undefined,'',false),1280,800,records);
  const desktop = () => paint(()=>title.draw(ctx,1280,800,records));
  const legend = desktop();
  assert.doesNotMatch(legend,/F3/);
  for (const key of ['Q / 空格','技能','Esc','M','1','2','3','4']) assert.ok(legend.split('|').includes(key),legend);
  title.update(1,input(undefined,'KeyH',false),1280,800,records);
  title.update(1,input(undefined,'',false),1280,800,records);
  assert.match(desktop(),/1 \/ 2 \/ 3 \/ 4.*Q \/ 空格.*Esc.*M.*F3/);
  title.update(1,input(undefined,'Escape'),1280,800,records);
  title.update(1,input(),1280,800,records);
  for (const [w,h] of views) {
    title.update(1,input(),w,h,records);
    title.draw(ctx,w,h,records);
    const mute = title['muteRect'];
    assert.deepEqual([mute.w,mute.h],[44,44]);
    separate(w,h,[mute,title['baseRect']!,title['primary'],...title['subs'],title['helpRect']]);
    assert.equal(title.update(1,input(center(mute)),w,h,records),'mute');
  }
  const tap = game.input.consumeClick;
  game.input.consumeClick = () => center(title['muteRect']);
  title.draw(ctx,1280,800,game.records);
  game.update(1);
  game.input.consumeClick = tap;
  assert.ok(audio.muted);
  assert.equal(saved.get('ember-swarm.muted'),'1');
  pass('S4-9 标题静音与触区通过');

  const { itemOption, passiveOption, rewardOption, rollUpgrades } = await load('systems/Upgrades') as typeof import('../src/systems/Upgrades');
  Object.assign(game,{runCharacter:'scout',runContract:'scavenger'});
  game.startRun();
  const world = game.world;
  world.time = 20;
  const options = [0,1,2,3].map(i=>passiveOption('power',i));
  saved.set('ember.levelUpSeen','1');
  for (const n of [3,4]) {
    levelUp.open(options.slice(0,n),world);
    // v1.8.0：每组尺寸固定包含宽和高。
    for (const [w,h] of [[768,1024],[820,1180],[1280,800]] as const) {
      levelUp.update(1,input(undefined,'',false),w,h);
      const text = paint(()=>levelUp.draw(ctx,w,h,3));
      const cards = levelUp['rects'];
      separate(w,h,cards);
      assert.equal(new Set(cards.map(r=>r.x)).size,w===1280?n:2);
      assert.ok(text.includes(world.character.name+'升级') && text.includes('1 → 2 级'),text);
      for (const k of ['Digit4','Numpad4']) assert.equal(levelUp.update(1,input(undefined,k,false),w,h),n===4?options[3]:null);
    }
  }
  pass('S4-6 平板分栏、三四选一、桌面说明和第四键通过');

  // v1.8.0：核对最终画布。主属性和副属性都可能是掉率，满掉率时其余收益仍要写清。
  const { ITEM_BY_ID, ITEM_DEFS, itemLevelDesc } = await load('systems/Items') as typeof import('../src/systems/Items');
  const { itemNeeds } = await load('systems/ItemBenefit') as typeof import('../src/systems/ItemBenefit');
  const keys = [
    ['i117','13','拾取范围 +18%'], ['i159','15','经验折算 +12%'],
    ['i189','18','拾取范围 +28%'], ['i200','20','经验折算 +15%'],
    ['i330','5.5','经验收益 +3.2%'], ['i334','7.2','经验收益 +4.2%'],
    ['i336','4.8','经验收益 +3.7%'], ['i340','6.3','经验收益 +4.8%'],
    ['i342','6.2','经验收益 +3.6%'], ['i348','5.5','经验收益 +4.2%'],
  ] as const;
  const mixed = ITEM_DEFS.filter(d=>d.effects.chestChanceMul && Object.keys(d.effects).length>1);
  assert.deepEqual(mixed.map(d=>d.id),keys.map(([id])=>id));
  const itemInk = (session: typeof world, id:string, w:number, h:number) => {
    const def = ITEM_BY_ID.get(id)!;
    const card = itemOption(def,session.player.items[id] ?? 0,itemNeeds(def,session));
    levelUp.open([options[0]!,card,options[1]!],session);
    levelUp.update(1,input(),w,h);
    paint(()=>levelUp.draw(ctx,w,h,4));
    return labels.filter(l=>l.alpha>0 && area(l,levelUp['rects'][1]!)>0).map(l=>l.text).join('');
  };
  for (const [mutation,chance] of [['',1],['scarceLoot',0.6],['lucky',1.5]] as const) {
    const session = run(21,'survivor',mutation ? [mutation] : []);
    for (const id of Object.keys(session.player.items)) delete session.player.items[id];
    session.refreshItemMods();
    assert.equal(session.difficulty.chestChanceMul,chance);
    const scarce = chance < 1;
    for (const [id,pct,other] of keys) for (const [w,h] of [[390,844],[320,568]] as const) {
      const ink = itemInk(session,id,w,h);
      assert.ok(ink.includes(scarce ? '宝箱出现率 +'+pct+'%' : '宝箱掉率已满'),id+' '+ink);
      assert.ok(ink.includes(other),id+' '+ink);
      assert.doesNotMatch(ink,/有适用武器后/);
      assert.doesNotMatch(ink,scarce ? /掉率已满/ : /宝箱出现率/);
    }
  }
  pass('10 件复合道具 × 满掉率、匮乏和幸运 × 两种尺寸，掉率和另一项收益均通过');

  // v1.8.0：核对实际提供给各界面的目录，不再给测试样例套用展示端替换。
  const { CONTRACT_DEFS } = await load('systems/Contracts') as typeof import('../src/systems/Contracts');
  assert.equal(CONTRACT_DEFS.fullKit.description,'首幕凑齐 4 件被动或道具，之后要 5 件道具或被动共 8 级');
  assert.equal(CONTRACT_DEFS.eliteHunter.description,'本局打倒 3 只精英，带特殊能力的也算');
  assert.equal(CONTRACT_DEFS.scavenger.description,'本局击杀 300 只');
  const { MUTATION_CATALOG } = await load('systems/MutationCatalog') as typeof import('../src/systems/MutationCatalog');
  const { BASE_NODE_DEFS, emptyBaseLevels } = await load('systems/BaseTree') as typeof import('../src/systems/BaseTree');
  for (const def of MUTATION_CATALOG) assert.doesNotMatch(def.name + def.desc, /Boss|尸群|尸潮/);
  for (const def of Object.values(BASE_NODE_DEFS)) assert.doesNotMatch(def.effect(1), /Boss|初武|升到 V/);
  // v1.8.0：各档距离以余烬虫为参照，试射票开场提示和基地同样写明武器格。
  for (const r of [1,2]) {
    const width = r===1 ? '半只' : '一只';
    assert.ok(BASE_NODE_DEFS.F6.effect(r).includes('约'+width+'余烬虫宽'));
    const trial = run(0,'survivor',[],{...emptyBaseLevels(),F7:r});
    assert.equal(trial.ownedWeaponCount,1);
    assert.equal(trial.weapons.length,2);
    const duration = trial.trialWeapon!.left+' 秒，不占武器格';
    assert.ok(BASE_NODE_DEFS.F7.effect(r).includes(duration));
    assert.ok(trial.banner?.line.includes(duration));
  }
  for (const r of [1,2,3]) assert.ok(BASE_NODE_DEFS.S4.effect(r).includes(4*r+' 点临时护盾，最多持续 5 秒'));
  assert.match(BASE_NODE_DEFS.F8.effect(1), /主武器（第一格）升到满级/);
  assert.match(BASE_NODE_DEFS.A7.effect(1), /重掷仍有四张/);
  assert.match(REWARD_BY_ID.get('P24')!.copy,/每场关主战期间/);
  const { CATALOG_MAP, weaponDefOf } = await load('weapons/registry') as typeof import('../src/weapons/registry');
  const { describeWeapon } = await load('weapons/catalog/describe') as typeof import('../src/weapons/catalog/describe');
  assert.equal(weaponDefOf('g_zone_10').name,'虫潮毒沼');
  const specs = [...CATALOG_MAP.values()];
  assert.match(describeWeapon(specs.find(d=>d.modifiers.includes('web'))!),/命中减速 0.6 秒/);
  assert.match(describeWeapon(specs.find(d=>d.archetype==='beam')!),/射程 \d+/);
  for (const id of ['P06','P09','P13','U02','U15']) {
    const reward = REWARD_BY_ID.get(id)!;
    assert.equal(reward.copy,rewardOption(reward,'B').description);
  }
  for (const id of ['P30','U11']) {
    const reward = REWARD_BY_ID.get(id)!;
    assert.equal(reward.cardCopy,rewardOption(reward,'B').description);
  }
  const hand = ['P06','P09','P30','P13','U02','U11'].map(id=>rewardOption(REWARD_BY_ID.get(id)!,'B'));
  for (const [i,words] of [/第 8 颗多给 4 经验/,/每捡 5 颗经验石.*试着再吸来附近 1 颗/,/第一把开火的满级武器.*6 轮.*伤害减半/,
    /5 秒内捡起.*主武器（第一格）下一轮全部暴击/,/下次升级可封 1 张卡，本局不再抽到它/,/主武器（第一格）.*3 轮.*40%/].entries()) {
    assert.match(hand[i]!.description,words);
  }
  for (const [w,h] of [[320,568],[375,667]] as const) {
    const people = new CharacterScreen();
    const sheetFor = () => paint(()=>people.draw(ctx,w,h));
    people.open('witchdoctor',LEVELS[0]!);
    people.update(1,input(),w,h);
    assert.match(sheetFor(),/巫医.*背药箱的巡渠人.*天赋/);
    people.open('scout',LEVELS[0]!);
    people.update(1,input(),w,h);
    sheetFor();
    people.update(1,input(center(people['storyRect']!)),w,h);
    assert.ok(sheetFor().replaceAll('|','').includes('她一闪身，虫就扑空了。'));
    const level = new LevelScreen();
    level.open(0,{});
    level.update(1,input(),w,h);
    const sheet = paint(()=>level.draw(ctx,w,h));
    assert.match(sheet,/约 3 分钟.*0\/25.*1:45 关主来 · 击倒后守圈/);
    assert.doesNotMatch(sheet,/Boss/);
    for (const cards of [hand.slice(0,3),hand.slice(3)]) {
      levelUp.open(cards,world);
      levelUp.update(1,input(),w,h);
      paint(()=>levelUp.draw(ctx,w,h,5));
      for (const [i,card] of cards.entries()) {
        const box = levelUp['rects'][i]!;
        const rows = labels.filter(l=>area(l,box)>0 && l.alpha>0);
        const text = rows.map(l=>l.text).join('').replaceAll(' ','');
        const sentence = card.key==='reward:U02' ? '下次升级可封1张卡' : card.description.replaceAll(' ','');
        assert.ok(text.includes(sentence),text+' '+sentence);
        assert.doesNotMatch(text,/下一枚|放逐当前|升至V|[ⅠⅡⅢⅣⅤ]/);
        for (const row of rows) assert.ok(row.y+row.h<=box.y+box.h+1,JSON.stringify([box,row]));
      }
    }
  }
  for (const [i,expected] of [[14,'烬神倒了'],[24,'总闸合上了']] as const) {
    const { battleRadio } = await load('ui/battleSignals') as typeof import('../src/ui/battleSignals');
    const last = run(i);
    last.deployEvac(0,0);
    const call = battleRadio(last,undefined,0);
    assert.ok(call?.who.includes(expected));
    assert.equal(call!.line,'进绿圈，守满 10 秒撤离');
  }
  // v1.8.0：实际签下单挑契，广播要在断行前统一叫法，不能把关主名或倍率挤掉。
  const pact = run();
  spawn(pact).age=10;
  applyReward(REWARD_BY_ID.get('Q6')!,pact);
  pact.banner!.time=2.5;
  const message = paint(()=>hud.draw(ctx,pact,390,844,0,false,input())).replaceAll('|','');
  assert.match(message,/对签约时血条上的关主伤害 \+65%，击破得 80 信用点。此前禁疗，含吸血和再生。/);
  assert.doesNotMatch(message,/Boss/);
  hud.reset();

  // v1.8.0：极矮四选一，逐张核对所有奖励卡正文和条件，包括灰烬书签最后一句。
  const { cardTextOf, LevelUpScreen } = await load('ui/LevelUpScreen') as typeof import('../src/ui/LevelUpScreen');
  const compact = new LevelUpScreen();
  const rewards = [...REWARD_BY_ID.values()].map(d=>rewardOption(d,'B'));
  assert.ok(rewards.some(c=>c.key==='reward:P24'),'缺少灰烬书签');
  // v1.8.0：同样会换到第五行的新武器说明，不能只修书签那一句。
  const long = (['g_bolt_12','g_bolt_36','g_summon_28','g_summon_35','g_summon_49','g_turret_20','g_turret_23'] as const).map(icon=>{
    const def = weaponDefOf(icon);
    return {key:'weapon:'+icon,kind:'weapon' as const,icon,title:def.name,tag:'新武器',description:def.summary,color:def.color,apply(){}};
  });
  // v1.8.0：在真实卡面上加长名称，分别逼出两行标题搭配六行效果、两行标题搭配必要条件。
  const summon = long.find(c=>c.key==='weapon:g_summon_35')!;
  const twoLines = [
    { ...summon, title: '试制型万蜕虫后出巡辇' },
    { ...rewards.find(c=>c.key==='reward:U13')!, title: '巡渠人随身携带的急救钟' },
  ];
  // v1.8.0：新武器、普通升级和跨两级金卡都要保留特殊机制，紧凑时也不能被角键挤掉。
  const special = (['g_orbit_01','g_missile_12','g_missile_41'] as const).flatMap(icon => {
    const def = weaponDefOf(icon);
    const first = {key:'weapon:'+icon,kind:'weapon' as const,icon,title:def.name,tag:'新武器',description:def.summary,color:def.color,apply(){}};
    return [first,...[2,3].map(fromLevel => ({
      ...first, kind:fromLevel === 2 ? 'boost' as const : 'weapon' as const, fromLevel,
      tag:'Lv '+fromLevel+' → 4', description:def.describe(4,fromLevel),
    }))];
  });
  // v1.8.0：六行武器说明、协同和多项联动同时挤进矮卡，提示也要避开角键。
  const paired = [
    { ...summon, description: summon.description+'　联动 → 旧城霓虹 / 联动 → 末站检票' },
    { ...long[0]!, description: long[0]!.description+'　联动 → 白汽开锅 / 联动 → 冰上签名 / 联动 → 霜路留痕 / 联动 → 坏消息 / 联动 → 以毒换药 / 联动 → 拆线' },
    { ...long[0]!, key:'weapon:orbit', icon:'orbit', title:weaponDefOf('orbit').name,
      description:weaponDefOf('orbit').summary+'　⚡ 协同 → 刃舞　联动 → 护星 / 联动 → 扫街卫星' },
    // v1.8.0：在同一手里逼出最紧的多效果排版，核对联动不会盖住内轨或裂弹说明。
    { ...long[1]!, description: long[1]!.description+'　联动 → 白汽开锅 / 联动 → 串灯 / 联动 → 回执 / 联动 → 末站检票 / 联动 → 坏消息 / 联动 → 以毒换药' },
    { ...special[0]!, description: special[0]!.description+'　联动 → 护星 / 联动 → 扫街卫星' },
    { ...special[3]!, description: special[3]!.description+'　联动 → 回执 / 联动 → 请踩这里 / 联动 → 红心验章' },
  ];
  const missing: string[] = [];
  // v1.8.0：只合并紧挨着绘制的同字同尺寸、下移一像素的投影。重复出现的正文仍逐行检查。
  const withoutShadows = (rows: typeof labels) => rows.filter((row,k)=>{
    const next = rows[k+1];
    return !(next && row.text===next.text && row.x===next.x && row.w===next.w && row.h===next.h && row.y===next.y+1);
  });
  const deck = [...rewards,...long,...twoLines,...special,...paired];
  const session = run();
  spawn(session);
  session.rewards.rerolls = 1;
  saved.set('ember.quickPick','0');
  compact.onReroll = ()=>options;
  const shortViews = [[320,320],[320,340],[320,360],[375,320],[568,320]] as const;
  // v1.8.0：初发、连升用打开入口，重掷、失效重发用换手入口。切换封条、书签和无角键时复用同一批卡。
  for (const mark of ['封','钉','']) for (const [w,h] of shortViews) {
    session.banishPending = mark==='封';
    if (mark==='钉') session.rewards.owned.add('P24');
    else session.rewards.owned.delete('P24');
    for (let i=0;i<deck.length;i+=4) {
      const cards = [0,1,2,3].map(j=>deck[(i+j)%deck.length]!);
      if (i===0) compact.open(cards,session);
      else compact.replaceHand(cards);
      compact.update(1,input(),w,h);
      paint(()=>compact.draw(ctx,w,h,4));
      if (mark === '钉') assert.ok(labels.some(l => l.text.includes('下次可选才出，失效退还')));
      const corners = mark ? compact['cornerRects'].map(r=>r!) : [];
      const controls = [compact['rerollRect']!,compact['confirmRect']!,...corners];
      assert.ok(controls.length===(mark?6:2) && controls.every(r=>r && r.w>=44 && r.h>=44));
      separate(w,h,controls);
      separate(w,h,[...compact['rects'],...controls.slice(0,2)]);
      for (const [j,card] of cards.entries()) {
        const box = compact['rects'][j]!;
        const corner = corners[j];
        const button = corner && labels.find(l=>l.alpha>0 && l.text===mark && area(l,corner)>0);
        if (corner) assert.ok(button);
        const rows = labels.filter(l=>l.alpha>0 && area(l,box)>0 && l!==button);
        const lines = withoutShadows(rows);
        for (const [k,line] of lines.entries()) for (const other of lines.slice(k+1)) {
          assert.equal(area(line,other),0,JSON.stringify([w,h,card.key,line,other]));
        }
        const text = lines.map(l=>l.text).join('');
        const copy = cardTextOf(card,session);
        // v1.8.0：最矮的四选一也要同时保住格数、整句机制和角键。
        if (card.tag === '新武器') assert.match(text,/选后武器 2\/4/);
        if (card===paired[0]) assert.match(text,/光束聚焦可追打、减速/);
        if (card===paired[1]) assert.match(text,/炸开点火/);
        if (card===paired[2]) assert.match(text,/配烬木回旋镖.*范围.*冷却.*短暂无敌.*聚拢经验石/);
        if (card===paired[3] && !/炸开点火.*追打.*掉经验石.*减速.*传火.*回血/.test(text)) missing.push(text);
        if (card===paired[4] && !/短暂无敌.*聚拢经验石/.test(text)) missing.push(text);
        if (card===paired[5] && !/掉经验石.*追打.*炸开/.test(text)) missing.push(text);
        if (card.key === 'reward:P24') {
          assert.match(text,/下次升级.*还能选.*出现.*失效.*退还/);
          assert.doesNotMatch(text,/必定出现/);
        }
        if (card.icon === 'g_orbit_01') {
          if (card.tag === '新武器') assert.match(text,/1 片守内圈.*55.*外圈半径 118/);
          else assert.match(text,/外圈半径 118 → 165.2/);
        }
        if (card.icon === 'g_missile_12' || card.icon === 'g_missile_41') {
          assert.match(card.description,/每轮首次命中.*两枚半伤追击弹/);
          assert.match(text,/每轮首次命中.*两枚半伤追击弹/);
          assert.equal(text.match(/半伤追击弹/g)?.length,1);
        }
        assert.ok(text.includes(card.title),card.key+' '+text);
        for (const line of [copy.headline,...copy.required]) assert.ok(text.includes(line),card.key+' '+text);
        if (corner && w===320) {
          if (card===summon) assert.ok(lines.some(l=>l.text===card.title));
          if (twoLines.some(c=>c===card)) assert.ok(lines.some((l,k)=>l.text+lines[k+1]?.text===card.title));
        }
        for (const row of rows) {
          assert.ok(row.h>=10.5,card.key+' '+row.text);
          assert.ok(Math.abs(area(row,box)-row.w*row.h)<0.01,JSON.stringify([w,h,card.key,row,box]));
          if (corner) assert.equal(area(row,corner),0,card.key);
        }
      }
    }
  }
  // v1.8.0：三选一也会比四选一矮。用实际抽出的手牌核对最终画布，再提交验证联动。
  const comboViews = [[320,420],[375,440],[320,320],[320,419],[320,460],[390,844],[375,667],[320,568],[844,390]] as const;
  for (const hero of ['survivor','scout']) {
    const world = run(0,hero,[],{...emptyBaseLevels(),L2:1,T7:1});
    world.buildPref = 'free';
    const draw = (id: string, pick: number) => {
      world.player.level = 2 + world.levelUpCount;
      world.player.pendingLevelUps = 1;
      const rand = Math.random, seq = [0.1,pick,0.6];
      try {
        Math.random = () => seq.shift() ?? 0.5;
        const cards = rollUpgrades(world);
        assert.equal(cards.length,3);
        assert.equal(cards[0]!.icon,id);
        return cards;
      } finally { Math.random = rand; }
    };
    const arc = hero==='survivor';
    if (!arc) {
      for (const [id,pick] of [['arc',0.021484375],['g_boomerang_39',0.91162109375]] as const) {
        assert.ok(draw(id,pick)[0]!.apply(world));
        world.levelUpCount++;
      }
    }
    const cards = arc ? draw('arc',0.01525) : draw('g_zone_30',0.5234375);
    const expected = arc ? /冷却 -15%.*追打.*选后武器 2\/4/ : /炸开点火.*掉经验石.*减速.*选后武器 4\/4/;
    spawn(world);
    for (const mark of ['封','钉','']) {
      world.banishPending = mark==='封';
      if (mark==='钉') world.rewards.owned.add('P24');
      else world.rewards.owned.delete('P24');
      compact.open(cards,world);
      for (const [w,h] of comboViews) {
        // 初发、连升走打开，重掷、失效换手走替换。旋转时保留同一批卡。
        for (const replace of [false,true]) {
          if (replace) compact.replaceHand(cards);
          compact.update(1,input(),w,h);
          paint(()=>compact.draw(ctx,w,h,4));
          const box = compact['rects'][0]!, corner = compact['cornerRects'][0]!;
          const controls = [compact['rerollRect']!,compact['confirmRect']!];
          separate(w,h,[...compact['rects'],...controls]);
          if (mark) {
            assert.ok(corner.w>=44 && corner.h>=44 && labels.some(l=>l.alpha>0 && l.text===mark && area(l,corner)>0));
          }
          const rows = labels.filter(l=>l.alpha>0 && l.text!==mark && area(l,box)>0);
          const ink = rows.map(l=>l.text).join('');
          if (!expected.test(ink)) missing.push([w,h,mark,replace,ink].join(' '));
          const lines = withoutShadows(rows);
          separate(w,h,mark ? [...lines,corner] : lines);
          for (const l of lines) assert.ok(l.h>=10.5 && Math.abs(area(l,box)-l.w*l.h)<0.01,ink);
        }
      }
    }
    assert.ok(cards[0]!.apply(world));
    assert.deepEqual(world.links.active.map(l=>l.def.id),arc ? ['stringLights'] : ['steam','receipt','frostSign']);
  }
  assert.deepEqual(missing,[]);
  pass('三选一协同和多联动 × '+comboViews.length+' 种尺寸 × 3 种角键 × 打开和换手，画布与激活效果通过');

  // v1.8.0：左侧两只近敌、右侧五只远敌，首轮目标与选角、新武器、升级说明一致。
  const frost = run(0,'frostwitch');
  for (const x of [-60,-90,120,125,130,135,140]) frost.spawnEnemy(frost.enemyDefOf('brute'),x,0,1,1);
  frost['rebuildGrid']();
  const missile = frost.weapons[0]!;
  missile.readyNow();
  missile.update(1/60,frost);
  assert.deepEqual(frost.projectiles.map(p=>p.target?.x),[-60,-90]);
  const launcher = weaponDefOf(missile.id);
  assert.match(launcher.summary,/通常朝近处的虫发射飞弹，挨到的虫走慢/);
  assert.match(launcher.describe(2,1),/通常朝近处的虫发射飞弹/);
  const witch = new CharacterScreen();
  witch.open('frostwitch',LEVELS[0]!);
  witch.update(1,input(),390,844);
  assert.match(paint(()=>witch.draw(ctx,390,844)),/开火方式.*通常朝近处的虫发射飞弹，挨到的虫走慢/);
  // v1.8.0：通用飞弹和余烬飞弹都会分火，也能优先打射程内的关主。
  for (const hero of ['survivor','frostwitch']) {
    const session = run(0,hero);
    const enemies = [100,110,120].map(x=>session.spawnEnemy(session.enemyDefOf('charger'),x,0,1,1));
    session.claimFocus({},enemies[0]!);
    session['rebuildGrid']();
    const weapon = session.weapons[0]!;
    weapon.readyNow();
    weapon.update(1/60,session);
    assert.equal(session.projectiles[0]?.target?.x,110);
    const boss = spawn(session,0,180);
    session.time=0;
    session['rebuildGrid']();
    assert.equal(session.nearestEnemies(0,0,300,1,[])[0],boss);
    witch.open(hero,LEVELS[0]!);
    witch.update(1,input(),390,844);
    assert.match(paint(()=>witch.draw(ctx,390,844)),/开火方式.*通常朝近处的虫发射飞弹/);
  }
  pass('霜巫、幸存者近敌分火、选角与武器说明通过');
  compact.reset();
  saved.delete('ember.quickPick');
  pass('S4-10 单挑契广播、'+rewards.length+' 张奖励卡、9 张特殊武器卡、7 把长说明武器、'+paired.length+' 张组合卡、2 张双行标题 × '+shortViews.length+' 种矮屏 × 封条、钉卡和无角键，文字互斥、重掷和确认键通过');
  pass('S4-10 两种窄屏、六张奖励卡、关卡、合约、撤离与武器文案通过');

  const { SaveScreen } = await load('ui/SaveScreen') as typeof import('../src/ui/SaveScreen');
  const save = new SaveScreen();
  saved.set(progressKey,JSON.stringify(records));
  for (const w of [320,375,390]) {
    save.open('achievements');
    save.update(1,input(),w,667);
    const text = paint(()=>save.draw(ctx,w,667));
    assert.match(text,/再打倒 63 只 · 累计.*已入账.*所有对局共击杀 100 只/);
    assert.equal(text.match(/1 \/ 26/g)?.length,1);
    separate(w,667,labels.filter(l=>/下一个|虫群清道夫|再打倒|已入账|所有对局共击杀 100 只|37 \/ 100/.test(l.text)));
    save.open('save');
    save.update(1,input(),w,667);
    // v1.8.0：说明里也有“导入备份”，必须单独核对按钮和换行后的完整说明。
    const backup = paint(()=>save.draw(ctx,w,667));
    assert.match(backup,/导出备份\|导入备份\|/);
    assert.ok(backup.replaceAll('|','').endsWith('进度存在本机浏览器里。换网址或手机前，先在旧网址导出备份，再到新网址导入备份。'));
  }
  for (const [stats,goal] of [
    [{totalBosses:4},'再打倒 1 位关主'], [{runs:9},'再完成 1 局'],
    [{totalCredits:4998},'再赚 2 信用点'], [{base:{F1:2},totalKills:0,runs:0},'基地再升 25 级'],
    [{totalKills:101},'已达目标，等待结算'],
  ] as const) {
    saved.set(progressKey, JSON.stringify({...records,...stats}));
    save.open('achievements');
    save.update(1,input(),320,568);
    const text = paint(()=>save.draw(ctx,320,568));
    assert.ok(text.includes(goal),text);
    assert.ok(save['achItems'].some(i=>i.label==='关主'));
  }
  // v1.8.0：按实际裁剪框和画布的交集验收，禁止用虚高的列表高度推算可见性。
  const { ACHIEVEMENTS } = await load('systems/Achievements') as typeof import('../src/systems/Achievements');
  for (const [w,h] of [[568,320],[667,334],[844,390],[375,667],[320,320],[568,280],[640,368]] as const) {
    for (const next of [true,false]) for (const unlocked of [true,false]) {
      const achievements = Object.fromEntries(ACHIEVEMENTS.filter(a=>a.id==='noDamage' ? unlocked : !next).map(a=>[a.id,1]));
      saved.set(progressKey,JSON.stringify({...records,achievements}));
      save.open('achievements');
      save.update(1,Object.assign(input(),next ? {wheelY:9999} : {dragDY:-9999}),w,h);
      const text = paint(()=>save.draw(ctx,w,h));
      assert.equal(text.includes('下一个'),next);
      const [x,y,width,height] = paths.filter(p=>p.op==='rect').at(-1)!.args as [number,number,number,number];
      const clip = {x,y,w:width,h:height};
      separate(w,h,[clip]);
      assert.ok(height>=66,'最后一行必须能完整放下');
      assert.equal(text.match(/已解锁 \d+ \/ 26/g)?.length,1);
      const end = labels.find(l=>l.text==='无伤')!;
      const row = labels.filter(l=>l.y>=end.y-4 && l.alpha>0);
      for (const t of ['无伤','无伤通关任意关','+300',unlocked?'已入账':'特殊']) {
        const label = row.find(l=>l.text===t);
        assert.ok(label && Math.abs(area(clip,label)-label.w*label.h)<0.01,JSON.stringify([w,h,t,clip,row]));
      }
    }
  }
  pass('S4-8 7 种尺寸 × 下一个与末行状态 4 种组合，滚动到底完整可见');
  pass('S4-8 成就到账、累计差额和总数通过');

  for (const def of ITEM_BY_ID.values()) assert.doesNotMatch([def.desc,def.flavor,def.fieldUse].join(''), /炮塔|敲哪中/);
  // v1.8.0：信用点乘区只覆盖经验折算，核对道具说明、各级升级卡、暂停清单和实际结算。
  for (const def of ITEM_DEFS.filter(d=>d.effects.creditMul)) {
    assert.match(def.desc,/经验折算/);
    for (let lv=1;lv<=def.max;lv++) assert.match(itemLevelDesc(def,lv),/经验折算/);
  }
  const wallet = run();
  for (const id of Object.keys(wallet.player.items)) delete wallet.player.items[id];
  wallet.refreshItemMods();
  wallet.time = 100;
  wallet.player.totalXp = 200;
  assert.equal(wallet.runCredits,200);
  assert.match(itemInk(wallet,'i053',390,844),/经验折算 \+6%/);
  assert.ok(itemOption(ITEM_BY_ID.get('i053')!,0).apply(wallet));
  assert.equal(wallet.runCredits,206);
  pause.open(true);
  assert.match(paint(()=>pause.draw(ctx,wallet,390,844)),/巡线钱夹.*经验折算 \+6%/);
  const item = ITEM_BY_ID.get('i109')!;
  for (const id of Object.keys(world.player.items)) delete world.player.items[id];
  world.player.items.i109 = 1;
  world.player.items.i042 = 0;
  const drawPause = (w:number,h:number) => paint(()=>pause.draw(ctx,world,w,h));
  for (const [w,h] of views) for (const touch of [true,false]) {
    pause.open(touch);
    pause.perf = {fps:60,minFps:48};
    const text = drawPause(w,h);
    const controls = [pause['muteRect'],pause['motionRect'],...pause['menu'].getRects()];
    if (touch) controls.push(pause['quickPickRect']!);
    assert.ok(controls.every(r=>r.w*pause.k>=44 && r.h*pause.k>=44));
    assert.ok(pause['buildRect'].h*pause.k>=44);
    separate(w/pause.k,h/pause.k,[...controls,pause['buildRect']]);
    assert.ok(text.includes('减少震动和闪光') && text.includes('已有道具 1') && text.includes(item.name),text);
    assert.match(text,/炮台射击间隔 -6%.*护甲 \+3 点/);
    assert.ok(text.replaceAll('|','').includes('本局击杀 300 只'));
    assert.doesNotMatch(text,/…/);
  }
  for (const d of [...ITEM_BY_ID.values()].slice(0,20)) world.player.items[d.id] = d.max;
  pause.open(true);
  assert.match(drawPause(320,568),/展开/);
  pause.update(0,input(center(pause['itemsRect']!,pause.k)),320,568,world);
  const expanded = drawPause(320,568);
  assert.match(expanded,/收起/);
  assert.ok(pause['maxScroll']>0);
  // v1.8.0：画笔不会真的裁剪。先确认没有提交不可见道具，再逐屏滚动读完整份清单。
  const names = Object.entries(world.player.items).filter(([,lv])=>lv).map(([id])=>ITEM_BY_ID.get(id)!.name);
  assert.ok(!expanded.includes(names.at(-1)!));
  const layout = pause['layoutCard'](world,320,568);
  const itemRows = pause['itemRows'];
  const height = pause['maxScroll'];
  let list = expanded;
  for (let i=0;i<30 && pause['scroll']<height;i++) {
    const view = pause['buildRect'];
    pause.update(0,Object.assign(input(),{mouse:center(view),wheelY:view.h*0.75}),320,568,world);
    list += drawPause(320,568);
    assert.equal(pause['maxScroll'],height);
    assert.equal(pause['itemRows'],itemRows,'滚动时复用道具换行');
    assert.equal(pause['layoutCard'](world,320,568),layout,'滚动时应复用同一份排版');
  }
  assert.equal(pause['scroll'],height);
  for (const name of names) assert.ok(list.includes(name),name);
  assert.ok(!drawPause(320,568).includes(names[0]!));
  drawPause(568,320);
  assert.notEqual(pause['itemRows'],itemRows,'宽度改变应重新换行');
  assert.notEqual(pause['layoutCard'](world,568/pause.k,320/pause.k),layout);
  assert.ok(pause['scroll']<=pause['maxScroll']);

  world.player.items.i109 = 2;
  pause.open(true);
  assert.match(drawPause(390,844),/炮台射击间隔 -11.6%.*护甲 \+6 点/);
  pass('S4b-8 暂停道具、复合加成与长列表通过');
  drawPause(320,568);
  const cam = world.camera;
  const toggle = () => pause.update(0,input(center(pause['motionRect'],pause.k)),320,568,world);
  cam.shake(1);
  cam.update(0);
  toggle();
  assert.equal(saved.get('ember.reducedMotion'),'1');
  assert.deepEqual([cam.offsetX,cam.offsetY],[0,0]);
  cam.shake(1);
  cam.update(0);
  assert.deepEqual([cam.offsetX,cam.offsetY],[0,0]);
  // v1.8.0：技能先于模拟，普通移动晚于烬环更新。两种顺序都检查当帧最终画面。
  resize(390,844);
  const axis = game.input.moveAxis;
  for (const id of ['scout','knight','walk']) for (const stop of id==='walk' ? [0] : [0,0.25]) for (const dir of [-1,1]) {
    const test = run(0,id==='walk'?'survivor':id);
    game.world = test;
    const p = test.player;
    p.x = test.storm.radius-dir*(id==='walk'?0.1:50);
    p.facing.x = dir;
    p.facing.y = p.y = 0;
    test.storm.update(0.1,test);
    test.camera.snap(p.x,p.y);
    test.hitstop = stop;
    test.skill.state.cooldownLeft = 0;
    game.input.skillPressed = id!=='walk';
    if (id==='walk') game.input.moveAxis = ()=>({x:dir,y:0});
    game.update(1/60);
    game.input.skillPressed = false;
    game.input.moveAxis = axis;
    assert.equal(p.x>test.storm.radius,dir>0);
    if (stop) assert.equal(test.storm.playerOutside,dir<0);
    // v1.8.0：警报、红边、联动提示、经验教学及撤离条都要跟随本帧最终位置。
    test.banner = null;
    test.links.witness('test','联动检查');
    hud['gotGemUntil'] = test.time+1;
    const text = paint(()=>game.draw(1/60));
    const edge = paths.some(a=>a.op==='strokeRect' && a.args[2]===388 && a.args[3]===842);
    assert.deepEqual([text.includes('立即撤入安全区'),text.includes('距安全区'),edge],Array(3).fill(dir>0),[id,stop,dir].join('/'));
    assert.equal(text.includes('联动检查'),dir<0);
    assert.equal(text.includes('捡到了，绿条满就升级'),dir<0);
    assert.ok(test.deployEvac(0,0));
    paint(()=>game.draw(1/60));
    const panel = paths.find(a=>a.op==='fillRect' && a.args[3]===36 && a.args[2]!>250);
    assert.equal(panel?.args[1],Math.round(844*(dir>0?0.38:0.27))-23);
    hud.reset();
  }
  game.world = world;
  hud.reset();
  const checkStorm = () => paint(()=>hud.draw(ctx,world,390,844,0,false,input()));
  world.storm.warn = 0.6;
  world.storm.playerOutside = true;
  world.player.x = world.storm.radius;
  assert.doesNotMatch(checkStorm(),/距安全区/);
  world.player.y = 5;
  world.player.dead = true;
  assert.doesNotMatch(checkStorm(),/距安全区/);
  world.player.dead = false;
  world.player.y = 0;
  toggle();
  assert.match(checkStorm(),/距安全区/);
  toggle();
  pass('S4-7 闪现、冲锋、步行双向跨圈 10 帧，圈沿、死亡与普通模式渐隐通过');
  world.player.x = world.storm.radius+110;
  world.camera.snap(world.player.x,0);
  world.player.hp = 1;
  world.storm.warn = 1;
  world.storm.playerOutside = true;
  world.combo = 1234;
  world.comboTimer = 1;
  world.player.level = 88;
  world.announce('避难所','别让虫贴上来','#fff',3);
  const boss = spawn(world,0,2000,0);
  boss.flash = world.player.flash = 0.1;
  const renderer = game.renderer;
  // v1.8.0：从实际受击走到两段无敌帧，记录躯干填色与透明度，不把眼睛、尾巴和光晕算进去。
  const pack = run();
  const wolf = new SpiritWolf();
  wolf.update(0,pack);
  const animal = wolf.wolvesForRender()[0]!;
  pack.spawnEnemy(pack.enemyDefOf('brute'),animal.x,animal.y,1,1);
  pack['rebuildGrid']();
  Object.assign(animal,{invuln:0});
  wolf.update(0,pack);
  assert.ok(animal.flash > 0 && animal.invuln > 0);
  const bodyInk = () => {
    const ellipse = ctx.ellipse;
    const seen: unknown[] = [];
    ctx.ellipse = (...args) => { if (args[2]===11 && args[3]===5.5) seen.push(ctx.fillStyle,ctx.globalAlpha); };
    try { wolf.draw(ctx); } finally { ctx.ellipse = ellipse; }
    return seen;
  };
  for (const [flash,invuln] of [[0.12,0.75],[0,0.5],[0,0.45],[0,0]] as const) {
    Object.assign(animal,{flash,invuln});
    assert.deepEqual(bodyInk(),['#ff7a3d',0.92],'减闪时保留狼本色和亮度');
    toggle();
    assert.deepEqual(bodyInk(),[flash?'#fff1c9':'#ff7a3d',invuln===0.75||invuln===0.5?0.55:0.92]);
    toggle();
  }
  pass('W6 幽狼受击、无敌两相与常态，减闪开关 8 帧通过');
  // v1.8.0：同一帧分别比较原图、矢量缓存及画笔颜色，额外白影和替换本体都必须能被识别。
  const { ENEMY_DEFS } = await load('entities/Enemy') as typeof import('../src/entities/Enemy');
  const sample = run();
  const swarm = sample.spawnEnemy(ENEMY_DEFS.swarmer,41,49,1,1);
  const chief = sample.spawnEnemy(ENEMY_DEFS.boss,140,49,1,1);
  const hero = sample.player;
  swarm.age = chief.age = 1;
  const hp = hero.hp;
  assert.ok(sample.hurtPlayer(14,'bullet'));
  assert.ok(hp>hero.hp && paint(()=>sample.texts.draw(ctx)).includes('-'+(hp-hero.hp)));
  sample.armBlast(23,42,80,10,1,'#ff9966');
  for (const time of [0.75,0.25]) {
    const blast = sample.blasts[0]!;
    blast.time = time;
    paint(()=>renderer['drawBlastWarning'](blast));
    assert.deepEqual(paths.filter(p=>p.op==='arc' && p.args[0]===23 && p.args[1]===42).map(a=>a.args[2]),[80*(1-time),80]);
  }
  class DecodedImage {
    complete = true;
    naturalWidth = 1024;
    naturalHeight = 128;
    src = '';
  }
  allowScreenImages();
  const images = new Map<object,number>();
  const capture = (target: typeof hero | typeof swarm, flash: number, invuln=0) => {
    target.flash = flash;
    hero.invuln = invuln;
    const layers: [number,number][] = [];
    const colors: string[] = [];
    const brush = new Proxy(ctx,{
      get(base,key) {
        if (key==='drawImage') return (image:object) => {
          if (!images.has(image)) images.set(image,images.size);
          layers.push([images.get(image)!,base.globalAlpha]);
        };
        return Reflect.get(base,key);
      },
      set(base,key,value) {
        if (key==='fillStyle' && typeof value==='string') colors.push(value);
        return Reflect.set(base,key,value);
      },
    });
    ctx.save();
    Object.assign(renderer,{ctx:brush});
    try {
      paint(()=> 'def' in target ? renderer['drawEnemy'](target) : renderer['drawPlayer'](target));
      const outline = paths.some(p=>p.op==='arc' && p.args[0]===target.x && p.args[1]===target.y && p.args[2]===target.radius+2);
      return {layers,colors,outline};
    } finally {
      Object.assign(renderer,{ctx});
      ctx.restore();
    }
  };
  // v1.8.0：八种离线甲壳轮廓也只加描边，蓄力方向仍由流程检查核对。
  for (const kind of ['foldbeast','tracemoth','louverbeetle','keyduchess','weaverwidow','scalearbiter','sealpriest','jawemperor'] as const) {
    const enemy = sample.spawnEnemy(ENEMY_DEFS[kind],140,49,1,1);
    enemy.age = 1;
    const body = capture(enemy,0);
    assert.ok(body.colors.includes(enemy.def.color));
    assert.deepEqual(capture(enemy,0.1),{...body,outline:true},kind);
  }
  for (const sprites of [false,true]) {
    if (sprites) Object.assign(globalThis,{Image:DecodedImage});
    for (const target of [hero,swarm,chief]) {
      const name = ('def' in target ? target.def.kind : '主角')+(sprites?'精灵':'矢量');
      capture(target,0);
      const body = capture(target,0);
      const art = body.layers.filter(([id])=>[...images.keys()][id] instanceof DecodedImage);
      assert.equal(art.length,Number(sprites),name);
      if (sprites) assert.equal(art[0]![1],1);
      else if (target===hero) assert.ok(body.colors.length>6);
      else assert.ok(body.layers.length>0);
      assert.ok(!body.outline);
      const hit = capture(target,0.1);
      assert.deepEqual(hit,{...body,outline:true},name+'应只多出描边');
      if (target===hero) for (const t of [0.2,0.25]) assert.deepEqual(capture(hero,0,t),body,name+'无敌不闪烁');
      toggle();
      const white = capture(target,0.1);
      assert.ok(!white.outline);
      if (sprites) {
        if (target===swarm) assert.ok(!white.layers.some(([id])=>id===art[0]![0]));
        else assert.equal(white.layers.length,body.layers.length+1);
      } else assert.ok(white.colors.includes('#ffffff'),name);
      if (target===hero) assert.notDeepEqual(capture(hero,0,0.2).layers,capture(hero,0,0.25).layers);
      toggle();
    }
  }
  Reflect.deleteProperty(globalThis,'Image');
  pass('S4-7 主角、普通敌人、关主 6 条绘制路径，扣血数字与落点倒计时通过');
  paint(()=>{ renderer.drawStormEdge(1); renderer.drawBloodMoon(1); });
  assert.equal(paths.filter(p=>p.op==='strokeRect').length,2);
  assert.ok(!paths.some(p=>p.op==='fillRect'));
  // v1.8.0：通过实际拾取、阵亡和进化生成飘字。额外的同名文本不应被画笔改写。
  const { onPickup } = await load('systems/PassiveHooks') as typeof import('../src/systems/PassiveHooks');
  const { allyBase } = await load('game/Ally') as typeof import('../src/game/Ally');
  const { EVOLUTIONS } = await load('weapons/registry') as typeof import('../src/weapons/registry');
  const field = run();
  field.texts.add(0,0,'-14','#fff',14);
  field.rewards.owned.add('P06');
  for (let i=0; i<8; i++) onPickup(field,false);
  field.hurtAlly({ ...allyBase(1), kind:'pet', x:0, y:0 },2);
  onPickup(field,true);
  field.evolveWeapon(EVOLUTIONS[0]!);
  const floats = paint(()=>field.texts.draw(ctx));
  assert.match(floats,/-14.*账房夹 · 这颗 \+4.*随从阵亡.*烫手纪念币 · 下轮暴击.*武器进化 · 箭雨风暴/);
  field.texts.add(0,0,'烫手纪念币','#fff');
  field.texts.add(0,0,'进化 · 飞轮','#fff');
  assert.match(paint(()=>field.texts.draw(ctx)),/\|烫手纪念币\|进化 · 飞轮/);
  // v1.8.0：以画布收到的贴图目标、槽位边框、弹跳文字为准。四把武器和六个被动都要实际参与布局。
  const { SYNERGIES } = await load('systems/Synergies') as typeof import('../src/systems/Synergies');
  Object.assign(globalThis,{Image:DecodedImage});
  let packedFrames = 0;
  for (const reduced of [true,false]) {
    assert.equal(saved.get('ember.reducedMotion'),reduced?'1':'0');
    for (const [w,h] of [[667,375],[640,520],[800,540],[844,390],[1280,800]] as const) {
      for (const evac of [false,true]) for (const outside of [true,false]) for (const pop of [0,4]) {
        hud.reset();
        const full = run();
        for (const id of ['arc','nova','orbit'] as const) full.addWeapon(id);
        assert.equal(full.weapons.length,4);
        const p = full.player;
        Object.assign(p.passiveLevels,{power:1,magnet:1,armor:1,cooldown:1,regen:2,swiftboots:2});
        p.synergies = SYNERGIES.slice(0,3);
        full.combo = pop ? 1234 : 26;
        full.comboTimer = 3;
        full.comboPop = pop;
        p.x = outside ? full.storm.radius+120 : 0;
        full.camera.snap(p.x,0);
        full.storm.update(0.1,full);
        if (evac) {
          full.deployEvac(300,0);
          full.evac!.age=8;
        }
        full.banner = null;
        full.viewZoom = Math.max(0.55,Math.min(w/720,h/720,1));
        const text = paint(()=>hud.draw(ctx,full,w,h,0,false,input()));
        const required: Rect[] = [];
        const alert = labels.filter(l=>l.alpha>0 && /立即撤入安全区|距安全区/.test(l.text));
        assert.equal(text.includes('距安全区'),outside);
        if (outside) {
          assert.ok(alert.length>=2,text);
          required.push(...new Map(alert.map(l=>[l.text,l])).values());
        }
        if (evac) {
          assert.match(text,/撤离进度/);
          const [x,y,width,height] = paths.find(a=>a.op==='fillRect' && a.args[3]===36 && a.args[2]!>250)!.args as [number,number,number,number];
          required.push({x,y,w:width,h:height});
        }
        separate(w,h,required);
        const extras: Rect[] = labels.filter(l=>l.alpha>0 && /^(连杀|×\d|协同 · )/.test(l.text));
        let weapons = 0, passives = 0;
        for (const op of paths) {
          if (op.op!=='drawImage') continue;
          const [img,x,y,width,height] = op.args as unknown as [DecodedImage,number,number,number,number];
          if (!img.src) continue;
          const weapon = img.src.includes('weapons/');
          if (!weapon && !img.src.includes('icons/passive-')) continue;
          if (weapon) weapons++;
          else passives++;
          extras.push({x,y,w:width,h:height});
          // 武器图以槽宽减 10 后放大 1.08 倍，被动图直接减 8。中心都向上移了 2 像素。
          const side = Math.round(weapon ? width/1.08+10 : width+8);
          extras.push({x:x+(width-side)/2,y:y+(height-side)/2+2,w:side,h:side});
        }
        assert.equal(weapons,4,JSON.stringify([w,h,evac,outside]));
        if (w===1280) {
          assert.deepEqual([weapons,passives],[4,6]);
          assert.ok(text.includes('协同 · ') && text.includes('连杀'),text);
        }
        for (const extra of extras) for (const r of required) {
          assert.equal(area(extra,r),0,JSON.stringify([w,h,evac,outside,pop,extra,r]));
        }
        packedFrames++;
      }
    }
    toggle();
  }
  Reflect.deleteProperty(globalThis,'Image');
  pass('S4-7 满装备、协同、连杀弹跳、撤离、出圈及减闪开关 '+packedFrames+' 帧通过');
  const display = hud;
  world.events.banner={title:'章节测试',sub:'临时横幅',color:'#fff',time:1,duration:3};
  for (const [w,h] of views) {
    const text = paint(()=>display.draw(ctx,world,w,h,0,false,input()));
    assert.match(text,/出圈.*立即撤入安全区.*低血/);
    const low = labels.find(l=>l.text.includes('低血'))!;
    const out = labels.find(l=>l.text.includes('出圈'))!;
    assert.equal(low.alpha,1);
    assert.equal(out.alpha,1);
    separate(w,h,[low,out,...new Map(labels.filter(l=>/^(LV |连杀 |击杀 |距安全区 )/.test(l.text)).map(l=>[l.text,l])).values()]);
    assert.ok(paths.some(p=>p.op==='strokeRect' && p.args[2]!>=w-6));
  }
  world.skill.state.cooldownLeft=0;
  // v1.8.0：强制在读教学与提前部署的信标同屏，验证完整控件布局。
  activeSkillTutorial(display,world);
  assert.ok(world.deployEvac(0,1600));
  world.evac!.age = 7;
  for (const [w,h] of views) {
    const text = paint(()=>display.draw(ctx,world,w,h,0,false,input()));
    assert.match(text,/出圈.*每秒烬烧.*撤离进度.*低血/);
    assert.match(text,/按右下圆钮/);
    const groups = labels.filter(l=>/按右下圆钮|出圈|距安全区 |章节测试|临时横幅|撤离进度|^低血|^LV |^连杀 |^击杀 |^100%|^还剩 |^场上还剩/.test(l.text));
    const unique = [...new Map(groups.map(l=>[l.text,l])).values()];
    separate(w,h,unique);
    const [x,y,width,height] = paths.find(p=>p.op==='fillRect' && p.args[3]===36 && p.args[2]!>250)!.args;
    for (const l of unique) if (l.text!=='撤离进度') assert.equal(area(l,{x:x!,y:y!,w:width!,h:height!}),0,l.text);
  }
  world.storm.playerOutside = false;
  world.player.x = 0;
  world.camera.snap(0,0);
  assert.doesNotMatch(paint(()=>hud.draw(ctx,world,390,844,0,false,input())),/立即撤入安全区/);
  // v1.8.0：在最挤的一帧让三枚导航、气泡、危险警报、关主血条和广播一起出现。
  hud.reset();
  const crowded = run(4);
  crowded.time = 130;
  activeSkillTutorial(hud,crowded);
  crowded.player.y = -1750;
  crowded.player.hp = 1;
  crowded.camera.snap(0,-1750);
  crowded.storm.update(0.4,crowded);
  crowded.skill.state.cooldownLeft = 0;
  assert.ok(crowded.deployEvac(0,0));
  crowded.evac!.age = 7;
  const pair = [spawn(crowded,0),spawn(crowded,1)];
  crowded.announce('避难所','别让虫贴上来','#fff',3);
  crowded.banner!.time = 1;
  let frames = 0;
  // v1.8.0：同时检查原圈边和圈边移出屏幕的正向样例，后者必须画出气泡。
  const edge=crowded.storm.radius;
  for (const radius of [edge,1000]) for (const [w,h] of [...views,[320,350],[375,320],[480,320]]) for (let i=0;i<24;i++) {
    crowded.storm.radius=radius;
    crowded.viewZoom = Math.max(0.55,Math.min(w/720,h/720,1));
    pair.forEach((b,j)=>{
      const distance = j ? 750 : 940;
      b.age = 10;
      b.x = distance*Math.cos(i*Math.PI/12);
      b.y = crowded.player.y + distance*Math.sin(i*Math.PI/12);
    });
    const text = paint(()=>hud.draw(ctx,crowded,w,h,0,false,input()));
    for (const needle of ['94m','75m','175m','出圈','撤离进度','低血','可用','别让虫','100%','还剩 2 位']) {
      assert.ok(text.includes(needle),w+'×'+h+' 缺少 '+needle+' '+text);
    }
    const distance = labels.filter(l=>l.alpha>0 && /94m|75m|175m|^撤离$|出圈|距安全区|撤离进度|低血|100%|还剩|别让虫/.test(l.text));
    const bubble = skillBubble();
    assert.equal(!!bubble,text.includes('按右下圆钮'));
    if (radius!==edge) assert.ok(bubble);
    const size = Math.ceil(32*crowded.viewZoom+3);
    const skill = skillButtonRect(w,h);
    separate(w,h,[...new Map(distance.map(l=>[l.text,l])).values(),skill,pauseButtonRect(w,h),
      {x:Math.round(w/2)-size,y:Math.round(h/2)-size,w:2*size,h:2*size},
      ...(bubble?[bubble]:[])]);
    frames++;
  }
  pass('S4-7 双关主、撤离门、广播、警报与技能教学 '+frames+' 帧通过');
  storage(true);
  toggle();
  assert.match(drawPause(320,568),/减少震动和闪光.*关/);
  cam.shake(1);
  cam.update(0);
  assert.equal(cam['trauma'],1);
  storage();
  pass('S4-7 震屏、低血出圈组合和禁写通过');

  const read = (file:string) => readFileSync(file,'utf8');
  const workflow = read('.github/workflows/checks.yml');
  for (const text of [workflow,read('README.md')]) assert.match(text,/20\.19\.0.*22\.12\.0/);
  assert.match(workflow,/run: node -v/);
  assert.match(read('README.md'),/53 个节点.*6 个分支/);
  assert.match(read('README.md'),/ember-swarm\.records\.v1\.bak/);
  // v1.8.0：只在确实换到可读备档、抢救出额外进度时才会要求选档。
  const changes = read('CHANGELOG-v1.6.md').split('## v1.8.0')[1]!;
  for (const text of [read('README.md'),changes]) {
    assert.match(text,/改用能正常读取的备档.*被跳过的主档.*备档没有的进度或领奖记录/);
  }
  assert.match(read('README.md'),/个别坏掉的数值.*忽略.*不一定暂停保存/);
  assert.match(changes,/仓库提示待选择时.*暂停自动保存.*仓库 → 存档/);
  assert.match(changes,/霜巫.*通常朝近处的虫发射飞弹/);
  pass('S4-11 文档和门禁通过');
} finally { await server.close(); }
