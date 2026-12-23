// v1.8.0：合并只读提示和首局紧凑布局后，装饰线不能穿过标题，提示不能被按钮遮住。
import assert from 'node:assert/strict';
import { area, ctx, labels, paths, storage } from './lib/hud';
import { game, inputAt, results } from './lib/shell';
import type { TitleScreen } from '../src/ui/TitleScreen';

const { title } = game as unknown as { title: TitleScreen };
const sizes = [[844,390],[320,320],[568,320],[844,519],[844,520],[320,568],[375,667],[390,844],[1280,800]] as const;
for (const [w,h] of sizes) {
  for (const runs of [0,5]) {
    const records = { ...game.records, runs, credits: runs ? 1370 : 0 };
    title.update(1,game.input,w,h,records);
    labels.length = paths.length = 0;
    title.draw(ctx,w,h,records,true);
    const heading = labels.find(l => l.text === '余烬虫群');
    const warning = labels.find(l => l.text === '新版存档只读，请更新游戏。仓库可导出原文。');
    const balance = labels.find(l => l.text === '—');
    const bar = paths.find(p => p.op === 'fillRect' && p.args[2] === 72 && p.args[3] === 3);
    assert.ok(heading && warning && balance && bar);
    const y = bar.args[1]!;
    assert.ok(heading.y+heading.h <= y, `${w}×${h}，${runs} 局，琥珀短条压住标题`);
    assert.ok(y+3 <= warning.y && warning.y+warning.h < title['primary'].y);
    const boxes = [heading,warning,balance,title['muteRect'],title['primary'],...title['subs'],title['helpRect']];
    if (title['baseRect']) boxes.push(title['baseRect']);
    for (const [i,box] of boxes.entries()) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x+box.w <= w && box.y+box.h <= h, JSON.stringify(box));
      for (const other of boxes.slice(i+1)) assert.equal(area(box,other),0,JSON.stringify([box,other]));
    }
  }
}

// v1.8.0：320 宽时，12 个字按每字 11 像素正好填满右栏。浏览器实测稍宽也必须显示完整原因。
game.startRun();
storage(true);
game.endRun(game.world);
assert.equal(results.summary.submit.status,'unreadable');
const measure = ctx.measureText;
const reason = '读不到存档，暂时无法结算';
ctx.measureText = (text) => {
  const metrics = measure.call(ctx,text);
  if (text === reason) return { ...metrics, width: metrics.width + 0.5 };
  return metrics;
};
try {
  for (const [w,h] of sizes) {
    game.gameOver.update(1,inputAt(),w,h);
    labels.length = 0;
    game.gameOver.draw(ctx,w,h);
    const content = labels.map(l => l.text).join('');
    assert.ok(content.includes('待结算'+reason+'本局统计已保留，请重试保存'),content);
    assert.ok(content.includes('重试保存放弃保存并返回标题'));
    for (const [i,box] of labels.entries()) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x+box.w <= w && box.y+box.h <= h, JSON.stringify(box));
      for (const other of labels.slice(i+1)) assert.ok(area(box,other)<1,JSON.stringify([box,other]));
    }
  }
} finally {
  ctx.measureText = measure;
  storage();
}
process.stdout.write('新版只读标题 18 组、读档失败结算 9 组完整可见\n');
