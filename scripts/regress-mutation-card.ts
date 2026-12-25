// v1.8.0：协议页的收益来自效果拆分，卡片和目录都必须写明血月独有的吸血上限
import assert from 'node:assert/strict';
import { MUTATION_CATALOG_BY_ID, mutationTradeoff } from '../src/systems/MutationCatalog';

// v1.8.0：黑潮放大战场，能看到的范围缩小。
assert.equal(MUTATION_CATALOG_BY_ID.get('darkNight')!.desc, '镜头拉近，能看见的战场变小，四周更暗。');
assert.deepEqual(mutationTradeoff('darkNight').cost, ['看得更近，四周变暗']);
const moon = mutationTradeoff('bloodMoon');
for (const text of [moon.gain.join('、'), MUTATION_CATALOG_BY_ID.get('bloodMoon')!.desc]) {
  assert.match(text, /吸血 \+5%.*每秒.*2/);
}
assert.deepEqual(moon.cost, ['敌人每秒回血 +2%']);
assert.deepEqual(mutationTradeoff('vampiric').gain, ['吸血 +3%']);
process.stdout.write('血月协议收益上限与嗜血区分通过\n');
