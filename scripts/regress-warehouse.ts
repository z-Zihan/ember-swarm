// v1.8.0：从仓库触区走真实文件选择、预览与导出，在读取和摘要等待期间派发跨页通知。
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { createServer } from 'vite';
import { area, ctx, labels, saved, storage } from './lib/hud';
import { game, inputAt } from './lib/shell';
import type { Rect } from '../src/ui/widgets';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { readImportFile } = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
const { SaveScreen } = await loader.ssrLoadModule('/src/ui/SaveScreen.ts') as typeof import('../src/ui/SaveScreen');
await loader.close();

const key = 'ember-swarm.records.v1';
const bak = key + '.bak';
const original = { ...game.records, runs: 5, credits: 140, achievements: { firstRun: 1 } };
saved.set(key, JSON.stringify(original));
let vault = game.saveScreen as typeof game.saveScreen & { tabRects: Rect[]; scroll: number };
(game as typeof game & { openSave(): void }).openSave();
assert.equal(game.fsm.state, 'save');
const tap = (rect?: Rect) => vault.update(0.3, Object.assign(inputAt(rect), { wheelY: 0, dragDY: 0 }), 390, 844);
function draw() {
  labels.length = 0;
  vault.draw(ctx, 390, 844);
  return labels.map(l => l.text).join('|');
}
// v1.8.0：提示跨页签时不能遮住成就；矮屏也不能盖住存档页签与返回键。
function checkNotice(message: string) {
  for (const [w,h] of [[320,320],[320,568],[390,844],[844,390]] as const) {
    labels.length = 0;
    vault.draw(ctx,w,h);
    // v1.8.0：提示最后绘制，不能把标题里的“仓库”和页签里的“存档”算入提示。
    const notice = labels.slice(labels.findLastIndex(l => l.text && message.startsWith(l.text)));
    assert.equal(notice.map(l => l.text).join(''),message);
    for (const line of notice) {
      assert.ok(line.x >= 0 && line.y >= 0 && line.x + line.w <= w && line.y + line.h <= h);
      for (const r of [vault.backRect, ...vault.tabRects, ...labels]) {
        if (r !== line) assert.equal(area(line,r),0,JSON.stringify([w,h,line,r]));
      }
    }
  }
  draw();
}
tap();
// v1.8.0：在真实下载落点读取文件，选择器是否打开与导入是否落盘分开验证。
const files: Array<Pick<Blob, 'text'>> = [];
let onDownload: (() => void) | undefined;
let pickerClicks = 0;
function select(file: File | null) {
  let read: Promise<void> | undefined;
  const picker = { files: [file], onchange: async () => {}, click() { pickerClicks++; read = this.onchange(); } };
  Object.assign(globalThis, { document: {
    body: { appendChild() {} },
    createElement: (tag: string) => tag === 'input' ? picker : tag === 'canvas' ? { getContext: () => ctx } : {
      href: '', remove() {}, click(this: { href: string }) {
        const blob = resolveObjectURL(this.href);
        assert.ok(blob);
        files.push(blob);
        onDownload?.();
      },
    },
  } });
  tap(vault.importRect);
  return read;
}
function choose(file: File | null) {
  const read = select(file);
  assert.ok(read);
  return read;
}
const file = new File([JSON.stringify({ app: 'ember-swarm', records: { ...original, version: 3, credits: 600 } })], '进度.json');
const refused = new File([], '已移走.json');
refused.text = async () => { throw new DOMException('文件已移走', 'NotReadableError'); };
assert.deepEqual(await readImportFile(refused), { ok: false, reason: 'read_failed' });
await choose(refused);
assert.equal(vault.pending, null);
assert.equal(vault.message?.text, '文件读不出来，请重新选择');
assert.match(draw(), /文件读不出来，请重新选择/);
checkNotice('文件读不出来，请重新选择');
await choose(null);
assert.equal(vault.message, null);
assert.equal(vault.pending, null);
const later = Promise.withResolvers<string>();
const slow = new File([], '慢.json');
slow.text = () => later.promise;
const first = choose(slow);
await choose(file);
later.reject(Error('上次选择被拒'));
await first;
const preview = () => vault.pending?.records;
assert.equal(preview()?.credits, 600);
assert.equal(vault.message, null);
process.stdout.write('读文件拒绝、取消、迟到的失败不覆盖新预览通过\n');

// v1.8.0：刷新不能写入损坏副本或导出标记，也不能只比较局数和余额。
let writes = 0;
function notify(name: string | null = key) {
  const write = localStorage.setItem;
  localStorage.setItem = () => { writes++; };
  try { window.dispatchEvent(Object.assign(new Event('storage'), { key: name })); }
  finally { localStorage.setItem = write; }
  assert.equal(writes, 0);
}
notify('ember-swarm.muted');
notify(key + '.pre-import');
notify(key + '.corrupt');
assert.equal(preview()?.credits, 600);
const changed = { ...original, version: 3, credits: 975, achievements: { firstRun: 1, firstBoss: 2 } };
saved.set(key, JSON.stringify(changed));
notify();
assert.equal(vault.pending, null);
const warning = '本机进度有变化，请重新选择文件';
assert.ok(draw().includes(warning));
checkNotice(warning);
assert.match(draw(), /2 \/ 26.*975/);
saved.set(bak, JSON.stringify(changed));
notify(bak);
assert.ok(draw().includes(warning));
tap(vault.tabRects[1]);
vault.update(0.3, Object.assign(inputAt(), { wheelY: 600, dragDY: 0 }), 390, 844);
const scroll = vault.scroll;
assert.ok(scroll > 0);
saved.set(key, '{');
saved.set(bak, JSON.stringify({ ...changed, achievements: { firstRun: 1 } }));
notify(bak);
assert.match(draw(), /已解锁 1 \/ 26/);
assert.equal(vault.tab, 'achievements');
assert.equal(vault.scroll, scroll);
checkNotice(warning);
tap(vault.tabRects[0]);
await choose(file);
saved.set(key, JSON.stringify({ ...changed, levelProgress: { l01: 1 } }));
notify();
assert.equal(vault.pending, null);
assert.ok(draw().includes(warning));
assert.equal(vault.cachedRecords.levelProgress.l01, 1);

// v1.8.0：未完成的读档、导出即使恢复到相同内容也不能复活。失败回执同样失效。
const delay = Promise.withResolvers<string>();
slow.text = () => delay.promise;
const pending = choose(slow);
saved.set(key, JSON.stringify(original));
notify();
delay.resolve(await file.text());
await pending;
assert.equal(vault.pending, null);
assert.match(draw(), /140/);
for (const fail of [false, true]) {
  const gate = Promise.withResolvers<ArrayBuffer>();
  const digest = crypto.subtle.digest;
  let started = false;
  crypto.subtle.digest = () => { started = true; return gate.promise; };
  try { tap(vault.exportRect); } finally { crypto.subtle.digest = digest; }
  assert.ok(started);
  saved.set(key, JSON.stringify(changed));
  notify();
  saved.set(key, JSON.stringify(original));
  notify();
  if (fail) gate.reject(Error('摘要失败'));
  else gate.resolve(new ArrayBuffer(32));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(files.length, 0);
  assert.ok(!saved.has('ember-swarm.backup.exported'));
  assert.doesNotMatch(draw(), /已导出|导出失败/);
}
await choose(file);
storage(true);
notify();
storage();
assert.equal(vault.pending, null);
assert.ok(draw().includes(warning));
assert.equal(vault.cachedRecords.credits, 140);
saved.set(key, '{');
saved.set(bak, '{');
notify();
assert.match(draw(), /140/);
saved.set(key, JSON.stringify({ ...original, version: 99 }));
notify();
assert.match(draw(), /本机存档版本较新.*导出存档原文/);
saved.delete(key);
notify();
assert.doesNotMatch(draw(), /导出存档原文/);
saved.clear();
notify(null);
assert.equal(vault.cachedRecords.credits, 0);
assert.match(draw(), /共 0 局/);
// v1.8.0：导入回执中也有余额，不能让它盖过随后刷新的数字。
await choose(file);
assert.match(draw(), /用文件替换本机存档/);
tap(vault.confirmRect);
assert.match(draw(), /已导入 · 可用 600/);
saved.set(key, JSON.stringify(changed));
notify();
assert.match(draw(), /975/);
assert.doesNotMatch(draw(), /可用 600/);
process.stdout.write('仓库两页签、跨页主备切换、导入导出失效、禁读、损坏、新版和清空通过，通知写入 0 次\n');

// v1.8.0：标题和结算进入、重进、主备通知、清空、选择前后、确认前后、重试、摘要及下载回执都要核实。
const marker = 'ember-swarm.backup.exported';
const failed = '读不到存档，请重新打开仓库';
const newer = JSON.stringify({ version: 99, runs: 93, credits: 8765, extra: ['新版'] });
const next = JSON.stringify({ version: 99, runs: 94, credits: 8877, extra: ['保留原文'] });
const normal = JSON.stringify({ ...original, credits: 1002 });
const latest = { ...original, credits: 2222, levelProgress: { l01: 1 } };
const broken = '{';
const fresh = (main?: string, backup?: string) => {
  storage();
  saved.clear();
  if (main !== undefined) saved.set(key,main);
  if (backup !== undefined) saved.set(bak,backup);
  files.length = 0;
  Object.assign(game, { saveScreen: new SaveScreen() });
  vault = game.saveScreen as typeof vault;
  assert.equal(vault.open('save'),'ready');
  tap();
  draw();
};
function deny(name = key) {
  const read = localStorage.getItem;
  localStorage.getItem = k => {
    if (k === name) throw new DOMException('拒绝读取','SecurityError');
    return read(k);
  };
}
async function download() {
  files.length = 0;
  saved.delete(marker);
  // 同步记录摘要任务，等待摘要和完成回调，不依赖固定延时判断没有下载。
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const tasks: Promise<ArrayBuffer>[] = [];
  crypto.subtle.digest = (...args) => {
    const task = digest(...args);
    tasks.push(task);
    return task;
  };
  try {
    tap(vault.exportRect);
    for (const task of tasks) await task;
    await new Promise(resolve => setImmediate(resolve));
  } finally { crypto.subtle.digest = digest; }
  return files[0] && JSON.parse(await files[0].text());
}
async function locked(raw?: Record<string, string>) {
  const savedBefore = [saved.get(key), saved.get(bak), saved.get(key+'.pre-import')];
  const data = await download();
  assert.deepEqual(data,raw);
  assert.equal(files.length,raw ? 1 : 0);
  assert.equal(saved.get(marker),raw ? '1' : undefined);
  if (!raw) assert.doesNotMatch(draw(),/已导出/);
  assert.equal(select(file),undefined);
  assert.equal(vault.pending,null);
  assert.deepEqual([saved.get(key), saved.get(bak), saved.get(key+'.pre-import')],savedBefore);
}
async function ordinary(rec: typeof game.records) {
  const data = await download();
  assert.equal(files.length,1);
  assert.equal(data.version,11);
  assert.deepEqual(data.records,{...rec,version:3});
  assert.equal(saved.get(marker),'1');
  assert.match(draw(),/已导出备份/);
  await choose(file);
  assert.equal(preview()?.credits,600);
  draw();
  tap(vault.confirmRect);
  assert.match(draw(),/已导入.*600/);
  for (const k of [key,bak]) assert.equal(JSON.parse(saved.get(k)!).credits,600);
  assert.deepEqual(JSON.parse(saved.get(key+'.pre-import')!),rec);
}
const empty = { ...game.records, runs: 0, credits: 0, achievements: {}, levelProgress: {} };
for (const start of ['普通','新版','空','损坏'] as const) {
  for (const event of ['普通','新版','拒读','清空'] as const) {
    fresh({ 普通:normal, 新版:newer, 空:undefined, 损坏:broken }[start]);
    if (start === '损坏') {
      assert.match(draw(),/读不到存档/);
      assert.doesNotMatch(draw(),/共 0 局|0 \/ 26/);
      await locked();
    }
    if (event === '拒读') {
      deny();
      saved.set(key,start === '新版' ? next : JSON.stringify(latest));
      notify();
      // v1.8.0：空档遇到拒读时余额虽然仍为零，必须当场锁住，不能等点下载才补报失败。
      assert.ok(draw().includes(failed));
      await locked();
      const text = draw();
      assert.ok(text.includes(failed));
      if (start === '普通') assert.match(text,/1,002/);
      if (start === '新版') assert.match(text,/本机存档版本较新/);
      if (start === '空') assert.match(text,/共 0 局/);
      if (start === '损坏' || start === '新版') assert.doesNotMatch(text,/共 0 局|0 \/ 26/);
    } else if (event === '新版') {
      saved.set(key,next);
      notify();
      assert.match(draw(),/本机存档版本较新/);
      await locked({[key]:next});
    } else {
      if (event === '清空') saved.clear();
      else saved.set(key,JSON.stringify(latest));
      notify(event === '清空' ? null : key);
      assert.doesNotMatch(draw(),/读不到存档|本机存档版本较新/);
      assert.match(draw(),event === '清空' ? /共 0 局/ : /2,222/);
      await ordinary(event === '清空' ? empty : latest);
    }
  }
}
process.stdout.write('普通、新版、空、损坏 × 普通、新版、拒读、清空，16 组下载内容、导出标记与导入权限通过\n');

// v1.8.0：新版无备档时拒读，既不能误下空档，也不能丢掉原文。恢复后以实际主备为准。
for (const restored of ['新版','普通','清空','新版备档','两份新版'] as const) {
  fresh(newer);
  await locked({[key]:newer});
  deny();
  saved.set(key,next);
  notify();
  await locked();
  assert.match(draw(),/本机存档版本较新/);
  assert.ok(draw().includes(failed));
  storage();
  saved.clear();
  if (restored === '普通') saved.set(key,JSON.stringify(latest));
  if (restored === '新版' || restored === '两份新版') saved.set(key,next);
  if (restored === '新版备档' || restored === '两份新版') saved.set(bak,newer);
  notify(restored === '清空' ? null : restored === '新版备档' ? bak : key);
  assert.doesNotMatch(draw(),/读不到存档|已导出/);
  if (restored === '普通' || restored === '清空') await ordinary(restored === '普通' ? latest : empty);
  else await locked(Object.fromEntries(saved));
}
for (const receipt of ['已导出','已取消','预览'] as const) {
  fresh(normal);
  if (receipt === '已导出') assert.equal((await download()).records.credits,1002);
  else {
    await choose(file);
    draw();
    if (receipt === '已取消') tap(vault.cancelRect);
  }
  assert.ok(draw().includes(receipt === '预览' ? '用文件替换' : receipt));
  deny();
  saved.set(key,JSON.stringify({ ...original, credits: 2120 }));
  notify();
  const notice = receipt === '预览' ? warning : failed;
  assert.ok(draw().includes(notice));
  notify(bak);
  assert.ok(draw().includes(notice));
  assert.equal(vault.pending,null);
  checkNotice(notice);
  tap(vault.tabRects[1]);
  checkNotice(notice);
  tap(vault.tabRects[0]);
  vault.update(4.6,inputAt(),390,844);
  assert.match(draw(),/1,002/);
  assert.ok(draw().includes(failed));
  await locked();
  storage();
  saved.set(key,JSON.stringify(latest));
  notify();
  assert.match(draw(),/2,222/);
  assert.doesNotMatch(draw(),/读不到存档|已导出|已取消|重新选择文件/);
}
process.stdout.write('新版拒读后 5 种恢复、普通回执与预览期间拒读及连续通知通过\n');

// v1.8.0：没有跨页通知时也不能把缺失的读取当作旧备档、空档或原文。
for (const name of [key,bak]) {
  for (const pair of [[undefined,undefined],[normal,normal],[newer,next],[normal,newer]] as const) {
    fresh(...pair);
    deny(name);
    await locked();
    assert.ok(draw().includes(failed));
    assert.equal(vault.open('save',original),'unavailable');
    assert.equal(vault.open('save'),'ready');
    tap();
    await locked();
  }
}
fresh(normal);
saved.set(key,broken);
saved.set(bak,broken);
notify();
assert.match(draw(),/1,002/);
await locked();
saved.set(bak,JSON.stringify(latest));
notify(bak);
await ordinary(latest);
fresh(newer);
saved.set(key,normal);
assert.equal(await download(),undefined);
assert.ok(!saved.has(marker));
assert.match(draw(),/1,002/);
for (const stage of ['选择前','读文件期间','确认前','确认后','重试'] as const) {
  fresh(normal);
  if (stage === '选择前') {
    deny();
    assert.equal(select(file),undefined);
  } else if (stage === '读文件期间') {
    const read = choose(file);
    deny();
    await read;
  } else {
    await choose(file);
    draw();
    if (stage === '重试') {
      const set = localStorage.setItem;
      localStorage.setItem = (k,v) => { if (k === key+'.pre-import') throw Error('拒写'); set(k,v); };
      tap(vault.confirmRect);
      assert.ok(vault.pending);
      storage();
    }
    if (stage === '确认后') {
      const set = localStorage.setItem;
      localStorage.setItem = (k,v) => { set(k,v); if (k === bak) deny(); };
    } else deny();
    tap(vault.confirmRect);
  }
  assert.equal(vault.pending,null,stage);
  assert.match(draw(),/1,002/);
  assert.match(draw(),/读不到存档/);
  await locked();
  assert.equal(JSON.parse(saved.get(key)!).credits,stage === '确认后' ? 600 : 1002);
  storage();
  notify();
  assert.equal(vault.cachedRecords.credits,stage === '确认后' ? 600 : 1002);
}
// v1.8.0：上面的“确认后”在存档层首次读回就失败。这里让主备读回成功，只拒绝仓库紧接着的一次读取。
for (const refusedKey of [key,bak]) {
  fresh(normal,normal);
  await choose(file);
  draw();
  const picks = pickerClicks;
  const get = localStorage.getItem, set = localStorage.setItem;
  const written: string[] = [];
  const reads: string[] = [];
  let count = 0;
  localStorage.setItem = (k,v) => { set(k,v); written.push(k); };
  localStorage.getItem = k => {
    if (written.includes(bak) && (k === key || k === bak)) {
      if (k === refusedKey && ++count === 2) {
        reads.push('拒读');
        throw new DOMException('拒绝读取','SecurityError');
      }
      reads.push(k);
    }
    return get(k);
  };
  tap(vault.confirmRect);
  assert.deepEqual(reads,[key,bak,...(refusedKey === key ? ['拒读',bak] : [key,'拒读'])]);
  const pre = key + '.pre-import';
  assert.deepEqual([key,bak,pre].map(k => JSON.parse(saved.get(k)!).credits),[600,600,1002]);
  const lockedText = draw();
  assert.equal(vault.pending,null);
  assert.equal(vault.cachedRecords.credits,1002);
  assert.doesNotMatch(lockedText,/重新选择文件|用文件替换|已导入/);
  assert.ok(lockedText.includes(failed));
  assert.match(lockedText,/1,002.*重新核对.*暂不可用/);
  assert.equal(files.length,0);
  // 同一触区此时是“重新核对”。立即点击，不能靠四秒后提示自然过期才通过。
  const before = new Map(saved);
  assert.equal(await download(),undefined);
  assert.equal(vault.cachedRecords.credits,600);
  assert.equal(vault.pending,null);
  assert.match(draw(),/600.*导出备份.*导入备份/);
  assert.doesNotMatch(draw(),/重新选择文件|读不到存档|重新核对/);
  assert.equal(pickerClicks,picks);
  assert.deepEqual(written,[pre,key,bak]);
  assert.deepEqual(saved,before);
  storage();
}
process.stdout.write('导入已确认后仅仓库主档或备档拒读，主备与导入前副本 600、600、1002，重新核对无重选、下载或写入\n');
for (const afterClick of [false,true]) {
  fresh(normal,normal);
  if (afterClick) onDownload = () => deny();
  const task = download();
  if (!afterClick) deny();
  await task;
  onDownload = undefined;
  assert.equal(files.length,afterClick ? 1 : 0);
  assert.equal(saved.has(marker),false);
  assert.doesNotMatch(draw(),/已导出/);
  assert.match(draw(),/读不到存档/);
}
process.stdout.write('主备单侧拒读、双损坏、选档到确认与重试、下载前后核对通过\n');
// v1.8.0：拒读解除而没有通知时，“重新核对”只恢复权限，不把这次点击当成下载。
for (const main of [normal,newer,undefined,broken]) {
  fresh(main);
  deny();
  notify();
  storage();
  if (main === broken) saved.set(key,normal);
  assert.equal(await download(),undefined);
  assert.equal(saved.has(marker),false);
  assert.doesNotMatch(draw(),/已导出|读不到存档/);
  if (main === newer) await locked({[key]:newer});
  else await ordinary(main ? { ...original, credits: 1002 } : empty);
}
process.stdout.write('普通、新版、空档和损坏恢复后的主动核对均不会直接下载\n');
