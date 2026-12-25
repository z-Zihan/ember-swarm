// v1.8.0：检查实际画出的完整标题、余额、状态或回执，以及同屏的升级、目标两块触区。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { area, ctx, labels, saved, run, spawn, killEnemy } from './lib/hud';
import { game } from './lib/shell';
import type { BaseScreen } from '../src/ui/BaseScreen';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { readBaseRecords, purchaseBaseNode } = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
await loader.close();
const { base } = game as typeof game & { base: BaseScreen };
let cases = 0;
for (const [w, h] of [[320,568], [375,667], [390,844]] as const) {
  for (const credits of [140, 999_999_999_999, 1_000_000_000_049, Number.MAX_SAFE_INTEGER, 1e20]) {
    const rich = credits >= 999_999_999_999;
    const seed = { ...game.records, version: 3, runs: 5, credits, achievements: { firstRun: 1 }, totalKills: rich ? 5000 : 0 };
    saved.set('ember-swarm.records.v1', JSON.stringify(seed));
    const before = readBaseRecords();
    assert.ok(before);
    assert.equal(before.credits, credits);
    const after = purchaseBaseNode('F1', 0, before);
    assert.ok(after);
    assert.equal(after.credits, rich ? 999_999_999_999 : 90);
    base.open('F');
    base['time'] = 1;
    // v1.8.0：空基地看首购示例，已有改装保留花费说明，两者都不能挤掉余额或回执。
    for (const rec of [before, { ...before, base: { ...before.base, S1: 1 } }, after]) {
      if (rec === after) base.receipt('F1', before, after);
      labels.length = 0;
      base.draw(ctx, w, h, rec);
      const find = (text: string) => {
        const label = labels.find(l => l.text === text && l.alpha > 0);
        assert.ok(label, w + ' 缺少 ' + text);
        return label;
      };
      const { target, buy } = base['actions'](base['visibleRects']()[1]!);
      const status: string = rec === before ? '先试开局火力 · 热机床 100 · 下局生效'
        : rec !== after ? '效果从下一局开始 · 点升级才会花信用点'
        : rich ? '热机床 −100 · 成就已入账（钱包已达上限）' : '热机床 −100 · 第一次改装 +50';
      // 最长一档在 320 宽时必须走换行分支，拼回去仍逐位相同。
      const balance = labels.filter(l => l.y < 90 && /^[0-9,]+$/.test(l.text) && l.alpha > 0);
      assert.equal(balance.map(l => l.text).join(''), rec.credits.toLocaleString('en-US'));
      if (w === 320 && rec.credits === 1e20) assert.equal(balance.length, 2);
      const boxes = [find('基地改装'), ...balance, find('信用点'), find(status),
        find('火工'), base['backRect']!, buy, target];
      assert.ok(area(buy, find(rec !== after ? '升级 100' : '升级 160')) > 0);
      assert.ok(labels.some(l => l.text === '☆ 目标' && area(target,l) > 0));
      for (const [i,r] of boxes.entries()) {
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h);
        for (const q of boxes.slice(i+1)) assert.equal(area(r,q), 0, JSON.stringify([w,h,credits,r,q]));
      }
      cases++;
    }
  }
}
process.stdout.write('基地标题、完整余额、状态与回执、升级与目标不重叠 ' + cases + ' 组通过\n');

// v1.8.0：在购买前后读实际画出的说明，再用相同两份改装核对击破与撤离的差额。
const seed = { ...game.records, runs: 5, credits: 650, base: { ...game.records.base, slots:1, E1:1, E3:1, E5:1 } };
saved.clear();
saved.set('ember-swarm.records.v1', JSON.stringify(seed));
const before = readBaseRecords()!;
const after = purchaseBaseNode('E7',0,before)!;
assert.equal(after.base.E7,1);
for (const rec of [before,after]) for (const [width,height] of [[320,568],[375,667],[390,844]] as const) {
  base.open('E');
  base['time'] = 1;
  base['scroll'] = 1e4;
  labels.length = 0;
  base.draw(ctx,width,height,rec);
  const index = base['nodes']().findIndex(n => n.id === 'E7');
  const box = base['visibleRects']()[index]!;
  assert.ok(Math.abs(area(box,base['listRect']!) - box.w*box.h) < 0.01);
  const lines = labels.filter(l => l.alpha > 0 && area(l,box) > 0);
  const text = lines.map(l => l.text).join('').replaceAll(' ','');
  assert.match(text,/体面撤离.*第15关有效局，击破烬神并成功撤离，额外得80信用点/);
  assert.ok(text.includes(rec === before ? '升级650' : '已满级'));
}
for (const stage of [5,15,25]) for (const [seconds,kills] of [[59,0],[60,0],[30,20]] as const) {
  const earnings = [before,after].map(rec => {
    const w = run(stage-1,'survivor',[],rec.base);
    w.time = seconds;
    const deputy = spawn(w);
    killEnemy(w,spawn(w,1));
    killEnemy(w,deputy);
    w.kills = kills;
    const missed = w.runCredits;
    w['updateEvac'](10);
    assert.ok(w.evacuated);
    return [missed,w.runCredits] as const;
  });
  const won = stage === 15 && (seconds >= 60 || kills >= 20);
  assert.deepEqual(earnings[1]!.map((n,i) => n - earnings[0]![i]!), [0,won ? 80 : 0]);
}
process.stdout.write('体面撤离购买前后 6 张画面、3 关 9 组结算差额通过\n');
