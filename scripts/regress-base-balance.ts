// v1.8.0：检查实际画出的完整标题、余额、状态或回执，以及同屏的升级、目标两块触区。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { area, ctx, labels, saved } from './lib/hud';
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
    for (const rec of [before, after]) {
      if (rec === after) base.receipt('F1', before, after);
      labels.length = 0;
      base.draw(ctx, w, h, rec);
      const find = (text: string) => {
        const label = labels.find(l => l.text === text && l.alpha > 0);
        assert.ok(label, w + ' 缺少 ' + text);
        return label;
      };
      const { target, buy } = base['actions'](base['visibleRects']()[1]!);
      const status: string = rec === before ? '效果从下一局开始 · 点升级才会花信用点'
        : rich ? '热机床 −100 · 成就已入账（钱包已达上限）' : '热机床 −100 · 第一次改装 +50';
      // 最长一档在 320 宽时必须走换行分支，拼回去仍逐位相同。
      const balance = labels.filter(l => l.y < 90 && /^[0-9,]+$/.test(l.text) && l.alpha > 0);
      assert.equal(balance.map(l => l.text).join(''), rec.credits.toLocaleString('en-US'));
      if (w === 320 && rec.credits === 1e20) assert.equal(balance.length, 2);
      const boxes = [find('基地改装'), ...balance, find('信用点'), find(status),
        find('火工'), base['backRect']!, buy, target];
      assert.ok(area(buy, find(rec === before ? '升级 100' : '升级 160')) > 0);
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
