// v1.8.0：测绘制结果，避免声明字号看似合格、实际却缩了两次，或技能框压住数字。
import assert from 'node:assert/strict';
import { HUD, area, ctx, labels, paint, pauseButtonRect, renderer, run, sizes, skillButtonRect, spawn, widgets } from './lib/hud';

const hud = new HUD();
const w = run(24,'survivor',['test']);
const boss = w.boss = spawn(w,0,0,2200);
w.banner = null;
boss.age = 8;
w.kills = w.combo = 1151;
w.comboTimer = 1;
w.player.level = 20;
w.player.hp = 20;
w.contract.done = true;
w.storm.nextShrinkIn = 9;
let cases = 0;
for (const [width,height] of sizes) {
  const skill = skillButtonRect(width,height);
  const pause = pauseButtonRect(width,height);
  for (const pct of [100, 47, 1]) {
    boss.hp = boss.maxHp * pct / 100;
    w.skill.state.cooldownLeft = pct === 47 ? 0 : 5;
    paint(hud,w,width,height);
    const key = (re: RegExp, min=12) => {
      const label = labels.find(l=>re.test(l.text) && l.alpha>0);
      assert.ok(label, width+' 缺 '+re);
      assert.ok(label.h >= min, width+' '+label.text+' '+label.h+'px');
      return label;
    };
    const rate = key(new RegExp('^'+pct+'%$'));
    assert.equal(area(rate,skill),0);
    assert.ok(rate.x+rate.w <= skill.x-10, '技能左侧应另留 10 像素');
    const name = key(/秤腹仲裁者/);
    const remaining = key(/还剩 1 位/);
    assert.equal(area(name,remaining) + area(remaining,rate) + area(remaining,skill),0);
    assert.equal(area(name,rate),0);
    if (width === 320 && pct === 100) assert.ok(!labels.some(l=>l.text==='BOSS'));
    key(/^220m$/);
    if (labels.some(l=>l.text==='BOSS')) key(/^BOSS$/);
    assert.equal(area(name,skill),0);
    assert.equal(area(key(/^LV /),pause),0);
    key(/合约/);
    key(/将缩/);
    key(/异变/,11);
    key(pct===47?/^可用$/:/^技能$/);
    if (width<640 || height<520) {
      const combo=key(/连杀 1151/);
      assert.equal(area(combo,pause),0);
      if (width<640) assert.equal(area(combo,key(/HP /)),0);
    }
    for (const l of labels) assert.ok(l.h>=11, l.text+' '+l.h);
    cases++;
  }
}
widgets.setFontScale(0.9);
const opts={size:14,mono:true};
const {w:tagW}=widgets.tagSize(ctx,'LV 20',opts);
assert.equal(widgets.drawTag(ctx,'LV 20',0,0,opts),tagW);
assert.equal(labels.at(-1)?.h,12.6);
widgets.setFontScale(1);
for (const zoom of [0.55,0.72,1]) {
  const world = run();
  const r=renderer(zoom);
  world.texts.add(0,0,'-12','#fff',16);
  world.texts.add(0,0,'-0.5','#fff',14);
  world.texts.addDamage({},1,0,0,3,'#fff',11);
  for (const dt of [0,0.25,0.4]) {
    world.texts.update(dt);
    labels.length=0;
    r.drawWorld(world);
    assert.equal(labels.length,6);
    for (const l of labels) assert.ok(l.h >=  (l.text==='3'?11:12),l.text+' '+l.h);
  }
  world.deployEvac(0,0);
  paint(hud,world,390,844);
  for (const t of ['进绿圈，守满 10 秒撤离','离开光圈 · 进度暂停','0 / 10s']) {
    assert.ok(labels.some(l=>l.text===t && l.h>=12 && l.alpha>0),t);
  }
  world.evac!.age = 2;
  // v1.8.0：在镜头外生成各自的施法关主，印记的字号仍在镜头内测量。
  const priest = world.spawnEnemy(world.enemyDefOf('sealpriest'), 2000, 0, 1, 1);
  const arbiter = world.spawnEnemy(world.enemyDefOf('scalearbiter'), -2000, 0, 1, 1);
  world.sealSpots.push({owner:priest,x:0,y:0,on:false,glyph:2});
  world.mintSeals.push({owner:arbiter,x:0,y:0,used:false});
  world.spawnChest(0,0);
  world.chests[0]!.armory=true;
  labels.length=0;
  r.drawWorld(world);
  assert.ok(labels.some(l=>l.text==='军械柜' && l.h>=11));
  // v1.8.0：门牌和撤离进度统一叫信标。
  assert.ok(!labels.some(l=>l.text.includes('撤离通道')));
  for (const t of ['叉','免','撤离信标']) assert.ok(labels.some(l=>l.text===t && l.h>=12),t);
}
process.stdout.write('战斗字号与技能避让通过，'+cases+' 组，重叠 0 px²\n');
