// v1.8.0：在独立环境运行真实离线程序，模拟首次安装、服务器停机、配额失败和换版。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const scope = 'https://example.test/game/';
const index = scope + 'index.html';
const first = scope + '.previous-index', alternate = first + '.next';
let previousCost = 0;
const a = scope + 'assets/a.js', b = scope + 'assets/b.test.js';
const handlers = new Map<string, (event: object) => void>();
const store = new Map<string, Response>();
const legacy = new Map<string, Response>();
const legacyName = 'ember-swarm-v1';
let now = 100;
let delay = 0;
let writeCost = 0;
let failIndexRead = false;
let missScriptOnce = false;
let holdScript: (() => Promise<void>) | undefined;
let active = 0, peak = 0;
const site = new Map<string, string>();
const names = new Set<string>();
const deleted: string[] = [];
const prefix = 'ember-swarm:' + scope + ':';
let reject = '', online = true, hasWindow = false;
const urlOf = (req: Request | string) => typeof req === 'string' ? req : req.url;
const context = {
  URL, Response, crypto, btoa, TextDecoder, Date: { now: () => now },
  self: { registration: { scope }, skipWaiting() {}, clients: { claim() {}, matchAll: () => hasWindow ? [{ url: scope }] : [] },
    addEventListener: (type: string, fn: (event: object) => void) => handlers.set(type, fn) },
  caches: {
    keys: () => ['foreign', 'ember-swarm:https://example.test/other/:v2', prefix + 'old', ...names],
    delete: (name: string) => deleted.push(name),
    match: (req: Request | string, { cacheName }: { cacheName: string }) =>
      (cacheName === legacyName ? legacy : store).get(urlOf(req))?.clone(),
    open: (name: string) => {
      const entries = name === legacyName ? legacy : store;
      names.add(name);
      return {
        keys: () => [...entries.keys()].map((url) => ({ url })),
        delete: (req: Request | string) => entries.delete(urlOf(req)),
        match: async (req: Request | string) => {
          if (failIndexRead && urlOf(req) === index) throw Error('入口读取中断');
          if (missScriptOnce && urlOf(req) === b) {
            missScriptOnce = false;
            throw Error('脚本读取中断');
          }
          if (holdScript && urlOf(req) === b) await holdScript();
          return entries.get(urlOf(req))?.clone();
        },
        put: (req: Request | string, res: Response) => {
          if (reject === urlOf(req)) throw new DOMException('配额不足', 'QuotaExceededError');
          if (urlOf(req) === first || urlOf(req) === alternate) now += previousCost;
          if (urlOf(req) === b) now += writeCost;
          entries.set(urlOf(req), res.clone());
        },
      };
    },
  },
  fetch: async (req: Request | string) => {
    if (!online) throw Error('已停机');
    const url = urlOf(req);
    if (url.endsWith('hero.webp')) {
      peak = Math.max(peak, ++active);
      // v1.8.0：同批缓存命中都进入限流判断后再完成回源，避免实际等待毫秒数。
      await new Promise(resolve => setImmediate(resolve));
      active--;
    }
    if (url === b) now += delay;
    const text = site.get(url);
    return new Response(text, { status: text ? 200 : 404, headers: { 'Content-Type': url.endsWith('.js') ? 'text/javascript' : 'text/html' } });
  },
};
runInNewContext(readFileSync('public/sw.js', 'utf8'), context);
async function dispatch(type: string, options: object = {}) {
  let result: Promise<Response> | undefined;
  const work: Promise<unknown>[] = [];
  handlers.get(type)!({ ...options, waitUntil: (task: Promise<unknown>) => work.push(task), respondWith: (value: Promise<Response>) => { result = value; } });
  await Promise.all(work);
  return result;
}
// v1.8.0：递归的更新消息和普通消息都透传端口实际回复。
async function message(type: string, version = '', src = '', token = '请求'): Promise<unknown> {
  if (type === 'apply') return await message('prepare', version) && await message('commit');
  let result: unknown;
  await dispatch('message', { data: { type, version, src, token, expires: now + 15000 }, ports: [{ postMessage: (v: unknown) => { result = v; } }] });
  return result;
}
const get = (url: string, mode = 'cors') => dispatch('fetch', { request: { url, method: 'GET', mode } });
const navigate = async () => (await get(scope + '?debug', 'navigate'))!.text();
const scriptB = 'export default 2' + ' '.repeat(1000);
const digest = (id: string) => createHash('sha256').update(id === 'a' ? 'export default 1' : scriptB).digest('base64');
const html = (id: string) => `<!-- <script type="module" src="./assets/unused.js"></script> --><script integrity="sha256-${digest(id)}" crossorigin src="./assets/${id}.js" type="module"></script>`;
site.set(index, html('a'));
site.set(a, 'export default 1');
await dispatch('install');
await dispatch('activate');
assert([...names].every((name) => name.startsWith(prefix)));
assert.deepEqual(deleted, [prefix + 'old']);
assert(store.has(index) && store.has(a));
online = false;
assert.equal(await navigate(), html('a'));
assert.equal((await get(a))?.status, 200);
assert.equal((await get(scope + 'sprites/new.webp'))?.status, 503);
assert.equal(await message('image', '', scope + 'sprites/new.webp'), null);
assert.equal(await get('https://example.test/other/file.js'), undefined);
online = true;
site.set(index, html('b.test'));
assert.equal(await message('check'), b);
await get(index);
assert.equal(await navigate(), html('a'));
assert(!store.has(b));
assert.equal(await message('apply', b), false);
site.set(b, '<html>错误页面</html>');
assert.equal(await message('apply', b), false);
// v1.8.0：截断的模块仍是合法脚本文本且类型正确，只能通过构建摘要发现。
site.set(b, scriptB.slice(0, 777));
assert.equal(await message('apply', b), false);
assert.equal(await navigate(), html('a'));
assert(!store.has(b));
site.set(b, scriptB);
for (reject of [b, index]) {
  assert.equal(await message('apply', b), false);
  online = false;
  assert.equal(await navigate(), html('a'));
  assert.equal((await get(a))?.status, 200);
  online = true;
}
reject = '';
site.set(index, html('b.test') + html('missing'));
assert.equal(await message('apply', b), false);
assert.equal(await message('apply', await message('check') as string), false);
assert.equal(await navigate(), html('a'));
site.set(index, html('b.test'));
// v1.8.0：延迟完成和过期确认都不能切换。只准备、取消和错用另一请求的凭据也不能发布。
store.delete(b);
hasWindow = true;
delay = 19000;
assert.equal(await message('prepare', b), false);
delay = 0;
assert.equal(await message('commit'), false);
assert.equal(await navigate(), html('a'));
assert.equal(await message('prepare', b), true);
assert.equal(await navigate(), html('a'));
assert.equal(await message('commit', '', '', '已取消'), false);
now += 16000;
assert.equal(await message('commit'), false);
assert.equal(await navigate(), html('a'));
assert.equal(await message('apply', b), true);
online = false;
assert.equal(await navigate(), html('b.test'));
assert.equal(await (await get(b))?.text(), scriptB);
assert.equal(await (await get(a))?.text(), 'export default 1');
const expired = scope + 'assets/stale.js';
store.set(expired, new Response('旧脚本'));
hasWindow = true;
await navigate();
assert(store.has(expired));
hasWindow = false;
await navigate();
assert(!store.has(expired) && store.has(a) && store.has(b));
store.set(b, new Response(scriptB.slice(0, 777), { headers: { 'Content-Type': 'text/javascript' } }));
assert.equal(await navigate(), html('a'));
// v1.8.0：损坏包不需要先手工删除。回源仍坏、准备未提交时都应继续用上版。
online = true;
hasWindow = true;
site.set(b, scriptB.slice(0, 777));
assert.equal(await message('apply', b), false);
assert.equal(await navigate(), html('a'));
site.set(b, scriptB);
assert.equal(await message('prepare', b), true);
assert.equal(await navigate(), html('a'));
assert.equal(await message('commit'), true);
assert.equal(await navigate(), html('b.test'));
assert.equal(await (await get(b))?.text(), scriptB);
// v1.8.0：当前入口引用的坏包在正式写入时跨过时限，失败后即使包已写完，离线仍应启动上版。
store.set(b, new Response(scriptB.slice(0, 777), { headers: { 'Content-Type': 'text/javascript' } }));
assert.equal(await navigate(), html('a'));
assert.equal(await message('prepare', b), true);
failIndexRead = true;
assert.equal(await message('commit'), false);
failIndexRead = false;
assert.equal(await navigate(), html('a'));
const began = now;
delay = 14950;
assert.equal(await message('prepare', b), true);
assert.equal(now - began, 14950);
assert.equal(await navigate(), html('a'));
// 另一页已经取出损坏入口，直到修包超时后才拿到脚本。它也必须走原来的完整版本。
const paused = Promise.withResolvers<void>();
const resume = Promise.withResolvers<void>();
holdScript = () => {
  holdScript = undefined;
  paused.resolve();
  return resume.promise;
};
const concurrent = navigate();
await paused.promise;
writeCost = 100;
assert.equal(await message('commit'), false);
assert.equal(now - began, 15050);
online = false;
resume.resolve();
assert.equal(await concurrent, html('a'));
assert.equal(await navigate(), html('a'));
assert.equal(await (await get(a))?.text(), 'export default 1');
online = true;
delay = writeCost = 0;
assert.equal(await message('prepare', b), true);
assert.equal(await navigate(), html('a'));
assert.equal(await message('commit'), true);
online = false;
assert.equal(await navigate(), html('b.test'));
assert.equal(await (await get(b))?.text(), scriptB);
online = true;
// 不能为了修包覆盖仍被完整上版使用的同名脚本。
site.set(index, html('b.test').replace('b.test.js', 'a.js'));
site.set(a, scriptB);
assert.equal(await message('apply', a), false);
assert.equal(await (await get(a))?.text(), 'export default 1');
site.set(a, 'export default 1');
site.set(index, html('b.test'));
// v1.8.0：另一个旧页面再确认同一版，仍须保留不同的上版，以便断网缺包时启动。
assert.equal(await message('apply', b), true);
assert.equal(await store.get(scope + '.previous-index')?.clone().text(), html('a'));
// v1.8.0：准备时偶发读错导致重复下载，提交时仍须按实际生效版本保留上版。
missScriptOnce = true;
assert.equal(await message('apply', b), true);
assert.equal(missScriptOnce, false);
assert.equal(await store.get(scope + '.previous-index')?.clone().text(), html('a'));
// 提交时读错不能把完整的当前版本当作坏包移走。
assert.equal(await message('prepare', b), true);
missScriptOnce = true;
assert.equal(await message('commit'), false);
assert.equal(await navigate(), html('b.test'));
assert.equal(await store.get(scope + '.previous-index')?.clone().text(), html('a'));
// v1.8.0：以当前入口的标记读取生效的上版，忽略提交中断留下的闲置槽。
const c = scope + 'assets/c.js';
const pair = async () => {
  const page = store.get(index);
  const slot = page?.headers.get('X-Ember-Previous');
  const previous = slot === 'none' ? undefined : store.get(slot === 'next' ? alternate : first);
  return Promise.all([page?.clone().text(), previous?.clone().text()]);
};
const snapshot = new Map(store);
const ba = [html('b.test'), html('a')], cb = [html('c'), html('b.test')];
assert.deepEqual(await pair(), ba);
site.set(index, html('c'));
site.set(c, scriptB);
for (const mode of ['入口拒写', '存上版超时', '上版拒写', '取消', '正常', '旧缓存', '再换版']) {
  store.clear();
  for (const [key, value] of snapshot) store.set(key, value);
  if (mode === '旧缓存') {
    store.set(index, new Response(html('b.test'), { headers: { 'Content-Type': 'text/html' } }));
    online = false;
    store.delete(b);
    assert.equal(await navigate(), html('a'));
    store.set(b, snapshot.get(b)!);
  }
  online = hasWindow = true;
  const start = now;
  const success = mode === '正常' || mode === '旧缓存' || mode === '再换版';
  assert.equal(await message('prepare', c), true, mode);
  assert.deepEqual(await pair(), ba);
  reject = mode === '入口拒写' ? index : mode === '上版拒写' ? alternate : '';
  previousCost = mode === '存上版超时' ? 100 : 0;
  now += 14950;
  if (mode === '取消') {
    assert.equal(await message('commit', '', '', '另一请求'), false);
    assert.deepEqual(await pair(), ba);
    now += 51;
  }
  assert.equal(await message('commit'), success, mode);
  if (mode === '存上版超时') assert.equal(now - start, 15050);
  previousCost = 0;
  reject = '';
  assert.deepEqual(await pair(), success ? cb : ba, mode);
  if (success) {
    assert.equal(await message('apply', c), true);
    assert.deepEqual(await pair(), cb);
  }
  if (mode === '再换版') {
    site.set(index, html('a'));
    reject = index;
    assert.equal(await message('apply', a), false);
    reject = '';
    assert.deepEqual(await pair(), cb);
    site.set(index, html('c'));
  }

  // 重启离线程序，清掉所有内存状态。先走一次无旧窗口的清理，再删除当前包停服重开。
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { ...context });
  online = hasWindow = false;
  assert.equal(await navigate(), success ? html('c') : html('b.test'), mode);
  assert(store.has(success ? b : a), mode);
  store.delete(success ? c : b);
  const offline = await get(scope, 'navigate');
  assert.equal(offline?.status, 200, mode);
  assert.equal(await offline.text(), success ? html('b.test') : html('a'), mode);
  assert.equal(await (await get(success ? b : a))?.text(), success ? scriptB : 'export default 1', mode);
}
// v1.8.0：上版分别在第二槽、第一槽时，入口和脚本各自出错仍应冷启动到最近完整版本。
const d = scope + 'assets/d.js';
site.set(d, scriptB);
for (const fourth of [false, true]) {
  store.clear();
  for (const [key, value] of snapshot) store.set(key, value);
  online = hasWindow = true;
  site.set(index, html('c'));
  assert.equal(await message('apply', c), true);
  assert.deepEqual(await pair(), cb);
  if (fourth) {
    site.set(index, html('d'));
    assert.equal(await message('apply', d), true);
    assert.deepEqual(await pair(), [html('d'), html('c')]);
  }
  const live = fourth ? d : c, backup = fourth ? c : b;
  const liveHTML = fourth ? html('d') : html('c'), priorHTML = fourth ? html('c') : html('b.test');
  const slot = fourth ? first : alternate;
  assert.equal(await store.get(slot)?.clone().text(), priorHTML);
  const versions = new Map(store);
  for (const fault of ['缺入口', '入口读错', '缺脚本', '坏入口', '正文读错', '双槽完整', '旧双槽', '旧双槽完整', '上版截断', '联网安装']) {
    const label = slot + fault;
    store.clear();
    for (const [key, value] of versions) store.set(key, value);
    online = hasWindow = false;
    const keepBoth = ['双槽完整', '旧双槽完整', '上版截断'].includes(fault);
    if (!keepBoth) {
      assert.equal(await navigate(), liveHTML);
      assert(!store.has(fourth ? b : a));
    }
    assert(store.has(backup));
    assert.equal(await store.get(slot)?.clone().text(), priorHTML);
    if (fault.startsWith('旧双槽')) {
      // 早期双槽只有缓存写入次序。模拟浏览器替换同一键时将新条目置于末尾。
      for (const key of [fourth ? alternate : first, slot]) {
        const entry = store.get(key)!;
        const old = new Response(await entry.clone().text(), { headers: entry.headers });
        old.headers.delete('X-Ember-Order');
        store.delete(key);
        store.set(key, old);
      }
    }
    if (fault === '入口读错') failIndexRead = true;
    else if (fault === '缺脚本') store.delete(live);
    else if (fault === '正文读错') {
      const body = new ReadableStream({ start(controller) { controller.error(Error('缓存正文读取中断')); } });
      store.set(index, new Response(body, { headers: store.get(index)!.headers }));
    } else if (fault === '坏入口') store.set(index, new Response('损坏'));
    else store.delete(index);
    if (fault === '上版截断') store.set(backup, new Response(scriptB.slice(0, 777), { headers: { 'Content-Type': 'text/javascript' } }));
    runInNewContext(readFileSync('public/sw.js', 'utf8'), { ...context });
    if (fault === '联网安装') {
      online = true;
      await dispatch('install');
      assert(!store.has(index), label);
      online = false;
    }
    const offline = await get(scope, 'navigate').catch((error) => assert.fail(label + String(error)));
    assert.equal(offline?.status, 200, label);
    assert.equal(await offline.text(), fault === '上版截断' ? (fourth ? html('b.test') : html('a')) : priorHTML, label);
    if (fault !== '上版截断') assert.equal(await (await get(backup))?.text(), scriptB, label);
    failIndexRead = false;
  }
}
store.clear();
for (const [key, value] of snapshot) store.set(key, value);
site.set(index, html('b.test'));
online = hasWindow = true;
store.delete(b);
online = false;
assert.equal(await navigate(), html('a'));
assert.equal(await (await get(a))?.text(), 'export default 1');
hasWindow = false;
// v1.8.0：旧版缓存只认本站入口及对应主包。新版安装缺包，停服后仍能启动原版。
store.clear();
names.add(legacyName);
const oldHTML = html('a').replace(/integrity="[^"]+" /, '');
const response = (content: string, mime: string) => new Response(content, { headers: { 'Content-Type': mime } });
legacy.set(index, response(oldHTML, 'text/html'));
legacy.set(a, response('export default 1', 'text/javascript'));
legacy.set(scope + 'hero.webp', response('旧图', 'image/webp'));
site.delete(b);
online = true;
await dispatch('install');
await dispatch('activate');
online = false;
assert.equal(await navigate(), oldHTML);
assert.equal(await (await get(a))?.text(), 'export default 1');
assert.equal(await (await get(scope + 'hero.webp'))?.text(), '旧图');
assert(!deleted.includes(legacyName));
legacy.set(index, response(oldHTML.replace('./assets/a.js', '../assets/a.js'), 'text/html'));
assert.equal((await get(scope, 'navigate'))?.status, 503);
legacy.set(index, response(oldHTML, 'text/html'));
legacy.delete(a);
assert.equal((await get(scope, 'navigate'))?.status, 503);

// v1.8.0：大量缓存命中只允许少量同时回源。
online = true;
await Promise.all(Array.from({ length: 32 }, () => message('image', '', scope + 'hero.webp')));
assert.equal(peak, 2);
process.stdout.write('离线通过：首次缓存、缺图 503、只读检查、缺包与配额回滚、旧版回退、截断 777 字节、修包 15050 毫秒超时保留上版、重新确认、重复发布回退、双入口拒写与超时、双槽轮换后缺入口、读取抛错、缺脚本停服重开、刷新限流\n');
