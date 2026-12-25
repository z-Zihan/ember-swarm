// v1.8.0：在同一个游戏实例上核对合并后跨页通知、失效换牌、重试结算和仓库的交接。
import assert from 'node:assert/strict';
import { seededRandom } from './lib/controls';
import { getEventListeners } from 'node:events';
import { createServer } from 'vite';
import { ctx, labels, saved, storage, area, sizes } from './lib/hud';
import { game, results, inputAt } from './lib/shell';
import type { Rect } from '../src/ui/widgets';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { departureFor } = await loader.ssrLoadModule('/src/ui/LevelScreen.ts') as typeof import('../src/ui/LevelScreen');
const { loadRecords, importSave } = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
await loader.close();
const key = 'ember-swarm.records.v1';
const seed = { ...game.records, runs: 1, credits: 500, achievements: { firstRun: 1 } };
const notify = (name: string | null = key) => window.dispatchEvent(Object.assign(new Event('storage'), { key: name }));
const { base, levelUp, levelScreen, title } = game as unknown as {
  base: import('../src/ui/BaseScreen').BaseScreen;
  levelUp: import('../src/ui/LevelUpScreen').LevelUpScreen;
  levelScreen: import('../src/ui/LevelScreen').LevelScreen;
  title: import('../src/ui/TitleScreen').TitleScreen;
};
function step(code: string) {
  const prior = game.input.pressedAny;
  game.input.pressedAny = inputAt(undefined,code).pressedAny;
  try { game.update(1); } finally { game.input.pressedAny = prior; }
}
for (const [raw, normalized, tier] of [[0,undefined,0],[-1,undefined,0],[0.5,0,0],[1.9,1,1],[9,3,2],[NaN,undefined,0],[Infinity,undefined,0],[undefined,undefined,0]] as const) {
  // v1.8.0：缺失的关卡键不写入，保留原始值与读回值两条检查路径。
  const progress: Record<string, number> = raw === undefined ? {} : { l01: raw };
  saved.set(key,JSON.stringify({ ...seed, levelProgress: progress }));
  const read = loadRecords().levelProgress;
  assert.equal(read.l01, normalized);
  for (const source of [progress,read]) {
    assert.equal(departureFor(source,0,0)?.tier,0);
    assert.equal(departureFor(source,0,2)?.tier,tier);
    assert.equal(departureFor(source,1,2)?.tier ?? null, tier ? 0 : null);
  }
}
assert.equal(getEventListeners(window,'storage').length,1);
saved.set(key,'{');
notify();
assert.ok(!saved.has(key+'.corrupt'));
saved.set(key,JSON.stringify({ ...seed, version: 99 }));
notify();
labels.length = 0;
title.update(1,game.input,390,844,game.records);
game.draw(0);
assert.ok(labels.some(l => l.text === '新版存档只读，请更新游戏。仓库可导出原文。'));
assert.ok(labels.some(l => l.text === '—'));
// v1.8.0：本机为新版时不提供导入操作。普通档的说明与按钮分别按实际位置检查。
game.saveScreen.open();
game.saveScreen.update(1,inputAt(),390,844);
labels.length=0;
game.saveScreen.draw(ctx,390,844);
assert.ok(labels.some(l=>l.text==='导出存档原文' && area(l,game.saveScreen.exportRect)>0));
assert.ok(labels.some(l=>l.text==='请更新游戏' && area(l,game.saveScreen.importRect)>0));
assert.ok(!labels.some(l=>l.text==='导入备份'));
saved.set(key,JSON.stringify(seed));
notify('ember-swarm.muted');
assert.equal(game.records.credits,0);
notify();
assert.equal(game.records.credits,500);
step('KeyB');
assert.equal(game.fsm.state,'level');
saved.set(key,JSON.stringify({ ...seed, levelProgress:{l01:1} }));
notify();
assert.equal(levelScreen['progress'].l01,1);
step('Escape');
game.openBase();
base.update(1,game.input,390,844);
base.draw(ctx,390,844,game.records);
saved.set(key,JSON.stringify(seed));
notify();
assert.equal(game.records.levelProgress.l01,1);
base.deny('damage',true);
notify();
assert.ok(!base.awaitingCheck);
assert.deepEqual(game.records,seed);
step('Escape');
// v1.8.0：从开局到失效、重掷和连升都使用固定序列。
using _sequence = seededRandom(1);
game.startRun();
const world = game.world;
const opening = game.records;
saved.set(key,JSON.stringify({ ...seed,credits:700 }));
notify();
assert.equal(game.records,opening);
world.player.pendingLevelUps = 2;
world.rewards.rerolls = 2;
game.openLevelUp(world);
const first = levelUp['options'];
first[0]!.apply = () => false;
const reroll = levelUp.onReroll;
const reset = levelUp.reset.bind(levelUp);
let resets = 0;
levelUp.reset = () => { resets++; reset(); };
step('Digit1');
assert.equal(resets,0);
assert.equal(world.player.pendingLevelUps,2);
assert.equal(levelUp.onReroll,reroll);
assert.equal(levelUp['world'],world);
const replaced = levelUp['options'];
assert.ok(replaced.length && replaced !== first && levelUp['first']);
step('KeyR');
assert.notEqual(levelUp['options'],replaced);
assert.equal(world.rewards.rerolls,1);
step('Digit1');
assert.equal(world.player.pendingLevelUps,1);
assert.ok(levelUp.onReroll && levelUp['options'].length);
step('KeyR');
assert.equal(world.rewards.rerolls,0);
step('Digit1');
assert.equal(game.fsm.state,'playing');
assert.equal(resets,2);
assert.ok(!levelUp.onReroll && !levelUp['world'] && !levelUp['first'] && levelUp['seen']);
assert.deepEqual(levelUp['options'],[]);
world.bossesKilled = world.level.bosses.length;
storage(true);
game.endRun(world);
const screen = game.gameOver;
assert.equal(results.summary.submit.status,'unreadable');
// v1.8.0：重试前先看不可读时实际绘制的承诺与恢复动作。
labels.length=0;
screen.draw(ctx,390,844);
assert.doesNotMatch(labels.map(l=>l.text).join(''),/下一关已解锁|仓库|建议导出备份/);
assert.deepEqual(screen['recovery'].map(item=>item.action),['save','leave']);
assert.equal(results.layout(390,844).backup,null);
storage();
screen.update(1,inputAt(undefined,'Enter'),390,844);
game.update(1);
assert.ok(results.summary.submit.saved && results.summary.submit.firstClear && results.layout(390,844).backup);
const rec = game.records;
const vault = game.saveScreen;
assert.equal(vault.open('save',rec),'ready');
const changed = { ...rec,credits:rec.credits+1 };
saved.set(key,JSON.stringify(changed));
assert.equal(vault.open('save',rec),'changed');
storage(true);
assert.equal(vault.open('save',rec),'unavailable');
assert.equal(vault.open('save'),'ready');
storage();
saved.set(key,JSON.stringify(rec));
const refresh = vault.refreshRecords;
try {
  vault.refreshRecords = () => { throw Error('初始化失败'); };
  assert.equal(vault.open('save',rec),'unavailable');
} finally { vault.refreshRecords = refresh; }
saved.set(key,JSON.stringify({ ...rec,levelProgress:{ ...rec.levelProgress, l02:0 } }));
notify();
assert.ok(results.layout(390,844).backup);
saved.set(key,JSON.stringify(changed));
notify();
assert.equal(results.layout(390,844).backup,null);
assert.ok(results.summary.unconfirmed && game.world === world && game.records === rec);

// v1.8.0：先为恢复动作和保存提示留位，难度奖励与五把武器同时出现也不能互相覆盖。
function inside(r: Rect, w: number, h: number) {
  assert.ok(r.x>=0 && r.y>=0 && r.x+r.w<=w+0.01 && r.y+r.h<=h+0.01,JSON.stringify([w,h,r]));
}
let layouts = 0;
const summary = results.summary;
for (const [w,h] of [...sizes,[320,320],[568,320],[375,375],[640,320],[341,660]] as const) {
  for (const status of ['confirmed','failed','regressed','future','unreadable','uncertain'] as const) {
    for (const tierDeferred of [true,false]) {
      const submit = { ...summary.submit, status, saved:status==='confirmed', balanceBefore: 123456789012, records: { ...rec, credits: 123456789532 },
        credits:1425, daily:100, guarantee:20, bossBonus:140, achievementCredits:760,
        tierDeferred, tierBonus:tierDeferred ? 0 : 300 };
      screen.open({ ...summary, dead:true, difficultyTier:2, lastHurt:{kind:'zone',by:'地面灼伤'},
        weapons:Array.from({length:5},()=>({ id:'arc',level:4,trial:false })), submit });
      screen.update(1,inputAt(),w,h);
      labels.length=0;
      screen.draw(ctx,w,h);
      const text = labels.map(l=>l.text).join('');
      const layout = results.layout(w,h);
      assert.equal(!!layout.backup,submit.saved);
      const buttons = layout.backup ? [...layout.actions,layout.backup] : layout.actions;
      for (const [i,b] of buttons.entries()) {
        inside(b,w,h);
        assert.ok(b.h>=44 && b.w>=44);
        for (const q of buttons.slice(i+1)) assert.equal(area(b,q),0);
      }
      if (status==='unreadable') assert.match(text,/待结算.*读不到存档，暂时无法结算/);
      else assert.ok(text.includes(tierDeferred ? '钱包放不下难度奖，腾出空位再过本档可领' : '噩梦首次击破全部关主 +300'),text);
      if (!submit.saved) {
        // v1.8.0：所有未保存状态都逐项核对按钮绑定和画面，不能提前承诺解锁。
        assert.equal(layout.backup,null);
        assert.doesNotMatch(text,/下一关已解锁|仓库|建议导出备份/);
        assert.deepEqual(screen['recovery'].map(item=>item.action),status==='unreadable'?['save','leave']
          :status==='uncertain'?['export','leave']:['save','export','leave']);
        assert.equal(text.includes('重试保存'),status!=='uncertain');
        assert.equal(text.includes('导出本局'),status!=='unreadable');
        assert.ok(text.includes('放弃保存并返回标题'),text);
        assert.ok(text.includes(status==='uncertain' ? '请重新打开游戏查看存档' : '不要刷新页面'));
      }
      for (const [i,l] of labels.entries()) {
        inside(l,w,h);
        for (const q of labels.slice(i+1)) assert.ok(area(l,q)<1,JSON.stringify([w,h,status,l,q]));
      }
      layouts++;
    }
  }
}
// v1.8.0：在横屏高度切换点和最小屏核对替换说明、四项差额与两枚操作键。新版预览不能覆盖本机。
let previews = 0;
const wallet = { ...seed, credits:123456789012, runs:123456789012 };
saved.set(key,JSON.stringify(wallet));
for (const [w,h] of [...sizes,[320,320],[568,320],[667,334],[320,340],[320,397],[320,398],[320,509],[320,510]] as const) {
  for (const mode of ['等额','换档','新版'] as const) {
    const future = mode==='新版';
    const amount = mode==='等额' ? wallet.credits : 987654321098;
    const preview = await importSave(JSON.stringify({app:'ember-swarm',version:future?99:1,
      records:{ bestKills:20, bestTime:10, runs:amount, credits:amount, achievements:{firstRun:1} }}));
    assert.ok(preview.ok && !preview.same && preview.future===future);
    vault.open();
    vault.update(1,inputAt(),w,h);
    labels.length=0;
    vault.draw(ctx,w,h);
    for (const l of labels) inside(l,w,h);
    assert.ok(labels.some(l=>l.text==='导出备份' && area(l,vault.exportRect)>0));
    assert.ok(labels.some(l=>l.text==='导入备份' && area(l,vault.importRect)>0));
    const below = labels.filter(l=>l.y>=vault.importRect.y+vault.importRect.h);
    assert.equal(below.map(l=>l.text).join(''),'进度存在本机浏览器里。换网址或手机前，先在旧网址导出备份，再到新网址导入备份。');
    vault.pending=preview;
    labels.length=0;
    vault.draw(ctx,w,h);
    const {confirmRect:confirm,cancelRect:cancel} = vault;
    inside(confirm,w,h);
    inside(cancel,w,h);
    assert.ok(confirm.h>=44 && cancel.h>=44 && area(confirm,cancel)===0);
    const texts = labels.map(l=>l.text);
    for (const item of ['通关关卡','成就','信用点','总局数',future?'新版存档，仅供预览':'用文件替换本机存档？',
      future?'请更新游戏':'用文件替换本机存档','取消']) assert.ok(texts.includes(item),JSON.stringify(texts));
    assert.equal(texts.filter(t=>t.includes('123,456,789,012') && t.includes('→') && t.includes(amount.toLocaleString('en-US'))).length,2);
    if (mode==='等额') assert.ok(texts.some(t=>t.includes('两份存档的内容并不完全一样')));
    for (const [i,l] of labels.entries()) {
      inside(l,w,h);
      if (l.text.includes('→') && l.text.includes('123,456,789,012')) {
        assert.ok(l.x+l.w<=cancel.x+cancel.w,JSON.stringify([w,h,l,cancel]));
      }
      if (!['取消','请更新游戏','用文件替换本机存档'].includes(l.text)) assert.equal(area(l,confirm)+area(l,cancel),0,JSON.stringify([w,h,l,confirm]));
      for (const q of labels.slice(i+1)) {
        // 页标题有一层同文阴影。
        if (l.text==='仓库' && q.text===l.text) continue;
        assert.ok(area(l,q)<1,JSON.stringify([w,h,mode,l,q]));
      }
    }
    const before = new Map(saved);
    vault.update(1,inputAt(future?confirm:cancel),w,h);
    assert.deepEqual(saved,before);
    assert.equal(vault.pending,future ? preview : null);
    previews++;
  }
}
process.stdout.write('合并通过，单监听、8 组关档边界、失效与连升、仓库三态、恢复布局 '+layouts+' 组、仓库预览 '+previews+' 组\n');
