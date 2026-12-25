// v1.8.0：在两个独立进程里比对每组实测统计，避免只比对固定的成功提示。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'vite';

const play = () => execFileSync('node_modules/.bin/tsx', ['scripts/check-playability.ts'], { encoding: 'utf8' });
const first = play();
assert.equal(play(), first);
// v1.8.0：逐组核对实际发出的牌序；换标签、复用同一随机源不能冒充独立样本。
const groups = [...first.matchAll(/^种子 (\d+)：12 局 × 40 手，升级卡 \d+ 张，.*牌序 ([a-f0-9]{64})。$/gm)];
assert.deepEqual(groups.map(m => Number(m[1])), [1, 2, 3, 11, 12]);
assert.equal(new Set(groups.map(m => m[2])).size, groups.length, '不同种子发出了完全相同的牌序');

// v1.8.0：核对编译器实际纳入的文件，连同脚本共用的夹具一起检查。
function effectiveConfig(path: string) {
  const json = execFileSync('node_modules/.bin/tsc', ['-p', path, '--showConfig'], { encoding: 'utf8' });
  return JSON.parse(json) as { files: string[]; compilerOptions: Record<string, unknown> };
}
const config = effectiveConfig('tsconfig.scripts.json');
const main = effectiveConfig('tsconfig.json');
for (const [key, value] of Object.entries(main.compilerOptions)) {
  if (key !== 'types' && key !== 'lib') assert.deepEqual(config.compilerOptions[key], value, key);
}
for (const path of readdirSync('scripts', { recursive: true, encoding: 'utf8' })) {
  if (path.endsWith('.ts')) assert.ok(config.files.includes('./scripts/' + path), path);
}
const checks = readFileSync('.github/workflows/checks.yml', 'utf8');
assert.match(checks, /run: npm run typecheck\s+- run: npm run typecheck:scripts\s/);

// v1.8.0：走实际生产打包和入口插件，不写入发布目录；按最终脚本字节独立复算摘要。
assert.doesNotMatch(readFileSync('.github/workflows/pages.yml', 'utf8'), /rm\b.*\.map/);
const result = await build({ logLevel: 'silent', build: { write: false } });
const files = (Array.isArray(result) ? result : [result]).flatMap(r => {
  assert.ok('output' in r);
  return r.output;
});
assert.ok(!files.some(f => f.fileName.endsWith('.map')));
const page = files.find(f => f.fileName === 'index.html');
assert.ok(page?.type === 'asset' && typeof page.source === 'string');
const tags = [...page.source.matchAll(/<script\b[^>]*\bsrc="\.\/(assets\/[^"]+\.js)"[^>]*>/g)];
assert.ok(tags.length);
for (const [tag, path] of tags) {
  const script = files.find(f => f.fileName === path);
  assert.ok(script?.type === 'chunk');
  assert.doesNotMatch(script.code, /\/\/# sourceMappingURL=/);
  const digest = createHash('sha256').update(script.code).digest('base64');
  assert.ok(tag.includes(`integrity="sha256-${digest}"`), path);
}
process.stdout.write('可玩性统计可复现，脚本类型检查覆盖完整，生产包无映射且入口摘要吻合。\n');
