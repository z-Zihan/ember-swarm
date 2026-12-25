// v1.8.0：从仓库触区走真实文件选择、预览与导出，在读取和摘要等待期间派发跨页通知。
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { createServer } from 'vite';
import { area, ctx, labels, saved, storage } from './lib/hud';
import { game, inputAt } from './lib/shell';
import type { Rect } from '../src/ui/widgets';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { Input } = await loader.ssrLoadModule('/src/systems/Input.ts') as typeof import('../src/systems/Input');
const { readImportFile, downloadSave } = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
const { SaveScreen } = await loader.ssrLoadModule('/src/ui/SaveScreen.ts') as typeof import('../src/ui/SaveScreen');
await loader.close();

const key = 'ember-swarm.records.v1';
const bak = key + '.bak';
const original = { ...game.records, runs: 5, credits: 140, achievements: { firstRun: 1 } };
saved.set(key, JSON.stringify(original));
let vault = game.saveScreen as typeof game.saveScreen & { tabRects: Rect[]; scroll: number; foundRect: Rect | null };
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
let filename = '';
let pickerClicks = 0;
function select(file: File | null, rect?: Rect) {
  let read: Promise<void> | undefined;
  const picker = { files: [file], onchange: async () => {}, click() { pickerClicks++; read = this.onchange(); } };
  Object.assign(globalThis, { document: {
    body: { appendChild() {} },
    createElement: (tag: string) => tag === 'input' ? picker : tag === 'canvas' ? { getContext: () => ctx } : {
      href: '', remove() {}, click(this: { href: string; download: string }) {
        filename = this.download;
        const blob = resolveObjectURL(this.href);
        assert.ok(blob);
        files.push(blob);
        onDownload?.();
      },
    },
  } });
  tap(rect ?? vault.importRect);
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
  assert.doesNotMatch(draw(), /已导出|已请求下载|我已找到文件|导出失败/);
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
    // v1.8.0：下载前会用导入器再验摘要，等上一轮回调发起的所有任务结束。
    let count = 0;
    do {
      count = tasks.length;
      await Promise.all(tasks);
      await new Promise(resolve => setImmediate(resolve));
    } while (tasks.length !== count);
  } finally { crypto.subtle.digest = digest; }
  return files[0] && JSON.parse(await files[0].text());
}
async function locked(raw?: Record<string, string>) {
  const savedBefore = [saved.get(key), saved.get(bak), saved.get(key+'.pre-import')];
  const data = await download();
  assert.deepEqual(data,raw);
  assert.equal(files.length,raw ? 1 : 0);
  assert.equal(saved.get(marker),undefined);
  assert.doesNotMatch(draw(),/已导出|已请求下载|我已找到文件/);
  assert.equal(select(file),undefined);
  assert.equal(vault.pending,null);
  assert.deepEqual([saved.get(key), saved.get(bak), saved.get(key+'.pre-import')],savedBefore);
}
async function ordinary(rec: typeof game.records) {
  const data = await download();
  assert.equal(files.length,1);
  assert.equal(data.version,11);
  assert.deepEqual(data.records,{...rec,version:3});
  assert.equal(saved.get(marker),undefined,'请求下载不能关闭提醒');
  assert.match(draw(),/已请求下载.*下载列表.*传到新设备.*导入备份.*我已找到文件/);
  assert.match(filename,/^embersave-\d{4}-\d{2}-\d{2}\.json$/);
  assert(draw().includes(filename));
  assert(vault.foundRect);
  tap(vault.foundRect);
  assert.equal(saved.get(marker),'1');
  assert.doesNotMatch(draw(),/我已找到文件/);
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
  assert.doesNotMatch(draw(),/读不到存档|已导出|已请求下载|我已找到文件/);
  if (restored === '普通' || restored === '清空') await ordinary(restored === '普通' ? latest : empty);
  else await locked(Object.fromEntries(saved));
}
for (const receipt of ['已请求下载','已取消','预览'] as const) {
  fresh(normal);
  if (receipt === '已请求下载') assert.equal((await download()).records.credits,1002);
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
  assert.doesNotMatch(draw(),/读不到存档|已导出|已请求下载|我已找到文件|已取消|重新选择文件/);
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
  assert.doesNotMatch(draw(),/已导出|已请求下载|我已找到文件/);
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
  assert.doesNotMatch(draw(),/已导出|已请求下载|我已找到文件|读不到存档/);
  if (main === newer) await locked({[key]:newer});
  else await ordinary(main ? { ...original, credits: 1002 } : empty);
}
process.stdout.write('普通、新版、空档和损坏恢复后的主动核对均不会直接下载\n');

// v1.8.0：在下载端截取实际文件。正常文件回喂同一选择器，残片的原文不能算作迁移备份。
const orphan = { ...original, credits: 850, base: { ...original.base, F2: 1 } };
const rawOrphan = JSON.stringify(orphan);
fresh(rawOrphan, normal);
const archive = await download();
assert.equal(saved.has(marker), false);
assert.equal(archive.main, rawOrphan);
assert.equal(archive.bak, normal);
assert.match(draw(), /仅供留存.*本版不能导入/);
assert.doesNotMatch(draw(), /我已找到文件/);
assert(!vault.foundRect);
assert.match(await files[0]!.text(), /仅供留存、本版不能导入/);
assert(!(await readImportFile(new File([await files[0]!.text()], '留存.json'))).ok);
files.length = 0;
await downloadSave(orphan);
assert.match(await files[0]!.text(), /仅供留存、本版不能导入/);
assert.deepEqual(JSON.parse(await files[0]!.text()).run, orphan);
fresh(JSON.stringify({ ...orphan, base: { ...orphan.base, F1: 1 } }));
await download();
const actual = new File([await files[0]!.text()], '实存.json');
fresh(normal);
await choose(actual);
draw();
tap(vault.confirmRect);
assert.equal(vault.cachedRecords.credits, 850);
const huge = { ...original, charRuns: Object.fromEntries(Array.from({ length: 130000 }, (_, i) => [String(i).padStart(32,'x'),1])) };
files.length = 0;
await downloadSave(huge);
assert.match(await files[0]!.text(), /仅供留存、本版不能导入/);
process.stdout.write('仓库及本局下载文件回读、缺前置和排版后超过字节上限的留存通过\n');

// v1.8.0：专用恢复不能借用锁定的普通导入；文件迟到、确认前变动和取消都不得写主备。
const recover = (candidate: File) => {
  const button = (vault as typeof vault & { recoverRect: Rect }).recoverRect;
  assert(button);
  const read = select(candidate, button);
  assert(read);
  return read;
};
for (const stage of ['文件损坏','拒读','换档','确认时变化','取消','正常']) {
  fresh('{','[');
  await locked();
  assert.match(draw(), /从文件恢复/);
  const task = recover(stage === '文件损坏' ? new File(['{'],'坏.json') : file);
  if (stage === '拒读') deny(bak);
  if (stage === '换档') saved.set(key, newer);
  await task;
  if (['拒读','换档','文件损坏'].includes(stage)) {
    assert.equal(vault.pending, null);
    assert(!saved.has(key+'.corrupt'));
  } else {
    assert.equal(preview()?.credits, 600);
    assert.deepEqual(JSON.parse(saved.get(key+'.corrupt')!), { main:'{', bak:'[' });
    assert.match(draw(), /覆盖/);
    if (stage === '确认时变化') saved.set(bak,'[[');
    tap(stage === '取消' ? vault.cancelRect : vault.confirmRect);
  }
  if (stage === '正常') {
    assert.equal(JSON.parse(saved.get(key)!).credits, 600);
    assert.equal(saved.get(key),saved.get(bak));
    assert.match(draw(), /已恢复/);
  } else {
    assert.equal(saved.get(key),stage === '换档' ? newer : '{');
    assert.equal(saved.get(bak),stage === '确认时变化' ? '[[' : '[');
  }
}
process.stdout.write('双损坏专用恢复、取消与主备变动通过\n');

// v1.8.0：模拟按下、转屏、松手，直接走真实输入队列，不派发取消事件。
for (const mode of ['转屏298','转屏337','转回','移出','换预览','原位','鼠标'] as const) {
  fresh(normal);
  await choose(file);
  const target = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left:0, top:0, width:844, height:844 }) });
  const input = new Input(target as unknown as HTMLElement);
  input.joystickEnabled = false;
  const frame = (w = 390,h = 844) => vault.update(0.3,input,w,h);
  frame();
  const rotate = mode.startsWith('转屏');
  const x = rotate ? 240 : vault.confirmRect.x + 2;
  const y = rotate ? Number(mode.slice(2)) : vault.confirmRect.y + 10;
  const send = (type: string, clientX = x) => target.dispatchEvent(Object.assign(new Event(type),
    { pointerType: mode === '鼠标' ? 'mouse' : 'touch', pointerId: 1, button: 0, clientX, clientY: y }));
  send('pointerdown');
  if (rotate || mode === '转回') { frame(844,390); assert.equal(input.pointerDown,null); }
  if (mode === '转回') frame();
  if (mode === '换预览') {
    vault.open();
    tap();
    await choose(file);
    frame();
  }
  assert.equal(saved.get(key), normal);
  send('pointerup', mode === '移出' ? x - 4 : x);
  if (rotate) frame(844,390);
  else frame();
  assert.equal(JSON.parse(saved.get(key)!).credits, mode === '原位' || mode === '鼠标' ? 600 : 1002, mode);
}
process.stdout.write('真实输入转屏双坐标、转回、抬手越界、同值换预览、触屏和鼠标通过\n');

// v1.8.0：页签、两份进度、后果与操作必须同时放得下，不能因备用布局或提示挤掉确认键。
function decisionLayout(expected: RegExp, confirming: boolean, damaged = false) {
  for (const [w,h] of [[320,320],[320,398],[320,510],[375,667],[390,844],[844,390],[1280,800]] as const) {
    labels.length = 0;
    vault.draw(ctx,w,h);
    assert.match(labels.map(l => l.text).join('|'),expected);
    const buttons = [...vault.tabRects,...(confirming ? [vault.confirmRect,vault.cancelRect] : [vault.exportRect,vault.importRect])];
    if (vault.foundRect) buttons.push(vault.foundRect);
    if (damaged && !confirming) buttons.push((vault as typeof vault & { recoverRect: Rect }).recoverRect);
    for (const r of [...buttons,...labels]) {
      assert(r.x >= 0 && r.y >= 0 && r.x+r.w <= w && r.y+r.h <= h, JSON.stringify([w,h,r]));
    }
    for (const r of buttons) {
      assert(r.h >= 44 && r.w >= 44);
      for (const other of buttons) if (r !== other) assert.equal(area(r,other),0);
      for (const l of labels) if (area(r,l)) {
        assert(l.y >= r.y && l.y + l.h <= r.y + r.h && l.x >= r.x && l.x + l.w <= r.x + r.w, JSON.stringify([w,h,l,r]));
      }
    }
    for (const l of labels) for (const other of labels) {
      // 字影与同一行正文相差一个像素。
      if (l === other || (l.text === other.text && l.x === other.x && Math.abs(l.y - other.y) === 1)) continue;
      assert.equal(area(l,other),0,JSON.stringify([w,h,l,other]));
    }
  }
  draw();
}
for (const primary of [true,false]) {
  const high = { ...latest, credits:999999999999, runs:999999999999 };
  const mainRaw = JSON.stringify({ ...high, evolutions:null });
  const bakRaw = JSON.stringify({ ...high, credits:999999999998, runs:999999999998 });
  fresh(mainRaw,bakRaw);
  decisionLayout(/受损的主档.*999999999999 ?局.*正在使用的备份.*999999999998 ?局.*不会保存.*选用主档.*选用备份/,false);
  tap(primary ? vault.exportRect : vault.importRect);
  decisionLayout(primary ? /读不出的部分会清空.*确认用主档.*取消/ : /放弃主档.*确认用备份.*取消/,true);
  tap(vault.cancelRect);
  assert(!saved.has(key+'.corrupt'));
  tap(primary ? vault.exportRect : vault.importRect);
  saved.set(bak, newer);
  tap(vault.confirmRect);
  assert.equal(saved.get(key), mainRaw);
  assert.equal(saved.get(bak), newer);
  assert(!saved.has(key+'.corrupt'));
  fresh(mainRaw,bakRaw);
  tap(primary ? vault.exportRect : vault.importRect);
  tap(vault.confirmRect);
  assert.equal(vault.cachedRecords.credits,primary ? high.credits : high.credits-1);
  assert.deepEqual(JSON.parse(saved.get(key+'.corrupt')!),{main:mainRaw,bak:bakRaw});
}
fresh('{','[');
decisionLayout(/两份存档都损坏.*从文件恢复.*普通导入已停用/,false,true);
await recover(file);
decisionLayout(/600 信用点.*原文都已留存.*覆盖.*确认覆盖并恢复.*取消/,true,true);
process.stdout.write('七种尺寸的两种选择、两种确认、双损坏恢复布局与确认前新版保护通过\n');

// v1.8.0：离开不确认、拒写、原档静默变化都不能误关提醒。确认只记本机偏好，不写进度。
for (const stage of ['离开','拒写','主档','备档','新版','拒读','通知']) {
  fresh(normal, normal);
  await download();
  vault.update(10, inputAt(), 390, 844);
  assert.match(draw(), /我已找到文件/);
  const found = vault.foundRect!;
  assert(!saved.has(marker));
  if (stage === '离开') {
    assert.equal(vault.update(0.3,inputAt(undefined,'Escape'),390,844),'back');
    vault.open();
    tap();
  } else if (stage === '拒写') {
    const write = localStorage.setItem;
    for (const throws of [true,false]) {
      localStorage.setItem = () => { if (throws) throw Error('拒写'); };
      try { tap(found); } finally { localStorage.setItem = write; }
      assert(!saved.has(marker));
      assert.match(draw(),/仍会提醒/);
    }
    tap(found);
    assert.equal(saved.get(marker),'1');
    assert.deepEqual([saved.get(key),saved.get(bak)],[normal,normal]);
    continue;
  } else if (stage === '拒读') deny(bak);
  else if (stage === '新版') saved.set(bak,newer);
  else if (stage === '通知') notify();
  else saved.set(stage === '备档' ? bak : key, JSON.stringify({...JSON.parse(normal),levelProgress:{l01:1}}));
  tap(found);
  assert(!saved.has(marker),stage);
  assert.doesNotMatch(draw(),/我已找到文件/);
}
process.stdout.write('SA1 下载名称、可选确认、跨页失效、拒读和标记拒写重试通过\n');

// v1.8.0：按实际关序找缺口，历史键不计。导出文件、普通预览、坏档恢复预览逐一核对，确认后仍保留缺口。
for (const [levelProgress, expected] of [
  [{l01:1,l02:2,l03:3,l04:0,ghost:1},''],
  [{l01:1,l02:0,l03:1},'通到第 3 关，第 2 关没有通关记录'],
  [{l01:1,l02:1,l04:2},'通到第 4 关，第 3 关没有通关记录'],
  [Object.fromEntries(Array.from({length:13},(_,i)=>['l'+String(2*i+1).padStart(2,'0'),1])),'2,4,6,8,10,12,14,16,18,20,22,24'],
  [{l04:1},'通到第 4 关，第 1-3 关没有通关记录'],
  [{l02:1,l04:1,l07:1,l10:1,l13:1,l16:1,l19:1,l22:1,l25:1},'1,3,5-6,8-9,11-12,14-15,17-18,20-21,23-24'],
] as const) {
  const cleared = Object.entries(levelProgress).filter(([,n])=>n>0).map(([id])=>id).sort();
  const count = cleared.length;
  const contiguous = Object.fromEntries(Array.from({length:count},(_,i)=>['l'+String(i+1).padStart(2,'0'),1]));
  const checkGaps = () => {
    const text = draw();
    assert.equal(text.match(/没有通关记录/g)?.length ?? 0,expected ? 1 : 0,text);
    if (expected) {
      assert(text.includes(expected),text);
      for (const w of [320,390]) {
        labels.length = 0;
        vault.draw(ctx,w,320);
        const list = labels.find(l=>l.text === expected);
        assert(list && list.x >= 32 && list.x + list.w <= w - 32,text);
      }
      draw();
    }
  };
  fresh(JSON.stringify({...original,levelProgress}));
  const exported = await download();
  checkGaps();
  decisionLayout(/我已找到文件/,false);
  const candidate = new File([await files[0]!.text()],filename);
  await choose(candidate);
  assert.match(draw(), /完全相同/);
  assert(!saved.has(marker));
  fresh(JSON.stringify({...original,levelProgress:contiguous,credits:expected ? original.credits : 100}));
  await choose(candidate);
  checkGaps();
  decisionLayout(expected ? /四项数量相同/ : /用文件替换/,true);
  tap(vault.confirmRect);
  assert.deepEqual(JSON.parse(saved.get(key)!).levelProgress,exported.records.levelProgress);
  if (expected) assert.deepEqual(Object.keys(exported.records.levelProgress).filter(k=>exported.records.levelProgress[k]>0).sort(),
    cleared);
  fresh('{','[');
  await recover(candidate);
  checkGaps();
  decisionLayout(/确认覆盖并恢复/,true);
}
process.stdout.write('SA2 连续、单缺口、多缺口、同数量不同档、恢复预览及原样导入通过\n');

// v1.8.0：余额会因购买下降。两边摘要也可能完全相同，确认时要逐项说明从放弃的那份到所选副本的变化。
for (const primary of [true,false]) for (const spent of [true,false]) {
  const damaged = { ...original, version:4, credits:700, runs:6, evolutions:null,
    levelProgress:spent ? {l01:1} : {l01:1,l02:1}, base:{ damage:spent ? 0 : 3 } };
  const using = { ...original, version:4, credits:spent ? 600 : 700, runs:spent ? 7 : 6,
    levelProgress:{l01:spent ? 1 : 2,l02:1}, base:{damage:1}, charRuns:spent ? {} : {tier_l01_1:2} };
  const a=JSON.stringify(damaged), b=JSON.stringify(using);
  fresh(a,b);
  assert.doesNotMatch(draw(),/较新|较早|更新的存档/);
  decisionLayout(/受损的主档.*正在使用的备份.*选用主档.*选用备份/,false);
  tap(primary ? vault.exportRect : vault.importRect);
  decisionLayout(primary ? /放弃备份.*主档.*覆盖两份.*确认用主档/ : /放弃主档.*备份.*覆盖两份.*确认用备份/,true);
  const text=draw();
  if (spent) {
    assert.match(text,primary ? /第 2 关.*普通 → 未通关/ : /第 2 关.*未通关 → 普通/);
    assert.match(text,primary ? /淬火核心.*1 级 → 0 级/ : /淬火核心.*0 级 → 1 级/);
    assert.match(text,primary ? /信用点.*600 → 700/ : /信用点.*700 → 600/);
    assert.doesNotMatch(text,/第 1 关/);
  } else {
    assert.match(text,primary ? /第 1 关.*困难 → 普通/ : /第 1 关.*普通 → 困难/);
    assert.match(text,primary ? /淬火核心.*1 级 → 3 级/ : /淬火核心.*3 级 → 1 级/);
    assert.doesNotMatch(text,/第 2 关|信用点|局数|难度奖.*失去/);
  }
  assert.deepEqual([saved.get(key),saved.get(bak),saved.get(key+'.corrupt')],[a,b,undefined]);
  tap(vault.confirmRect);
  const selected=primary ? damaged : using;
  const restored=JSON.parse(saved.get(key)!);
  assert.equal(restored.credits,selected.credits);
  assert.equal(restored.runs,selected.runs);
  assert.deepEqual(restored.levelProgress,selected.levelProgress);
  assert.equal(restored.base.damage,selected.base.damage);
  if (!spent) assert.equal(restored.charRuns.tier_l01_1,2);
  assert.equal(saved.get(key),saved.get(bak));
  assert.deepEqual(JSON.parse(saved.get(key+'.corrupt')!),{main:a,bak:b});
}

// v1.8.0：主备共有的已领奖凭据不会被舍弃。仅凭据不同也要能确认，不能虚报进度变动。
const duplicate = { ...original, version:4, levelProgress:{l01:2} };
fresh(JSON.stringify({...duplicate,evolutions:null,charRuns:{tier_l01_1:2}}),JSON.stringify(duplicate));
tap(vault.importRect);
assert.match(draw(),/可保存的进度相同/);
assert.doesNotMatch(draw(),/第 1 关|信用点|局数/);
tap(vault.confirmRect);
assert.equal(JSON.parse(saved.get(key)!).charRuns.tier_l01_1,2);

// v1.8.0：关卡、基地、余额、成就、角色、进化和统计叠在一起时，逐页列完再允许提交，不能丢掉后几项。
const manyLevels=Object.fromEntries(Array.from({length:25},(_,i)=>['l'+String(i+1).padStart(2,'0'),2]));
const manyA=JSON.stringify({...original,version:4,evolutions:null,credits:999999999999});
const manyB=JSON.stringify({...original,version:4,credits:999999999998,levelProgress:manyLevels,base:{damage:3,slots:1},
  achievements:{firstBoss:1},charRuns:{survivor:4},evolutions:['missile_prime'],totalKills:123});
const target=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:844,height:844})});
const input=new Input(target as unknown as HTMLElement);
input.joystickEnabled=false;
for (const [w,h] of [[320,320],[320,568],[390,844],[844,390]] as const) {
  fresh(manyA,manyB);
  vault.update(0.3,input,w,h);
  const press=(rect:Rect,dt=0.4)=>vault.update(dt,inputAt(rect),w,h);
  press(vault.exportRect);
  const pages:string[]=[];
  for (let i=0;i<20;i++) {
    labels.length=0;
    vault.draw(ctx,w,h);
    const text=labels.map(l=>l.text).join('|');
    pages.push(text);
    assert.match(text,/放弃备份.*覆盖两份.*取消/);
    for (const l of labels) {
      assert(l.x>=0 && l.x+l.w<=w && l.y>=0 && l.y+l.h<=h,JSON.stringify([w,h,l]));
      for (const other of labels) if (l!==other && l.text!==other.text) assert.equal(area(l,other),0,JSON.stringify([w,h,l,other]));
    }
    assert(!saved.has(key+'.corrupt'));
    if (!text.includes('下一页')) break;
    press(vault.confirmRect);
    press(vault.confirmRect,0.07);
  }
  assert.match(pages.at(-1)!,/确认用主档/);
  const all=pages.join('|');
  for (let i=1;i<=25;i++) assert(all.includes('第 '+i+' 关'),all);
  for (const item of ['淬火核心','扩容背包','成就','幸存者','进化','累计击杀','999999999998 → 999999999999']) assert(all.includes(item),all);
  press(vault.confirmRect);
  assert.equal(JSON.parse(saved.get(key)!).credits,999999999999);
}

// v1.8.0：实际触点队列，两方向 × 触屏、鼠标。连按和提前按住等解锁均不能穿过确认保护。
const doubleMain=JSON.stringify({...original,evolutions:null,credits:700});
const doubleBak=JSON.stringify({...original,credits:100});
for (const [w,h,x,y,side] of [[320,568,175,463,'bak'],[390,844,110,463,'main']] as const) {
  for (const pointerType of ['touch','mouse']) {
    fresh(doubleMain,doubleBak);
    const frame=(dt:number)=>vault.update(dt,input,w,h);
    const send=(type:string)=>target.dispatchEvent(Object.assign(new Event(type),{pointerType,pointerId:1,button:0,clientX:x,clientY:y}));
    const click=()=>{send('pointerdown');send('pointerup');frame(0.001);};
    frame(0.3);
    click();
    frame(0.074);
    click();
    const untouched=()=>assert.deepEqual([saved.get(key),saved.get(bak),saved.get(key+'.corrupt')],[doubleMain,doubleBak,undefined]);
    untouched();
    send('pointerdown'); frame(0.5); send('pointerup'); frame(0.01);
    untouched();
    click();
    assert.equal(JSON.parse(saved.get(key)!).credits,side==='main'?700:100);
    assert.equal(saved.get(key),saved.get(bak));
    assert.deepEqual(JSON.parse(saved.get(key+'.corrupt')!),{main:doubleMain,bak:doubleBak});
  }
  // v1.8.0：在两帧之间按下并松开，和主循环一样在消费后清空本帧按键。
  const press=(code:string,dt=0.016)=>{
    for (const type of ['keydown','keyup']) window.dispatchEvent(Object.assign(new Event(type),{code,key:code,repeat:false}));
    const action=vault.update(dt,input,390,844);
    input.endFrame();
    return action;
  };
  fresh(doubleMain,doubleBak);
  const [digit,numpad,arrow]=side==='main'?['Digit1','Numpad1','ArrowLeft']:['Digit2','Numpad2','ArrowRight'];
  press(digit);
  decisionLayout(/Enter 确认用.*Esc 取消/,true);
  assert.equal(press('Escape',0.02),null);
  decisionLayout(/正在使用的备份.*1 选用主档.*2 选用备份/,false);
  // v1.8.0：双向选档、翻页和最后确认共用保护期。跨过 280 毫秒的那一帧不能追认提前按下的键。
  for (const [main,backup,paged] of [[doubleMain,doubleBak,false],[manyA,manyB,true]] as const) {
    for (const [select,code] of [[digit,'Enter'],[numpad,'NumpadEnter'],[arrow,'Space']] as const) {
      fresh(main,backup);
      press(select);
      assert.equal(draw().includes('下一页'),paged);
      const untouched=()=>assert.deepEqual([saved.get(key),saved.get(bak),saved.get(key+'.corrupt')],[main,backup,undefined]);
      for (let page=1; ; page++) {
        const text=draw();
        const next=text.includes('下一页');
        if (next) assert(text.includes('下一页 '+page+'/'),text);
        else assert.match(text,side==='main'?/确认用主档/:/确认用备份/);
        press(code,0.075);
        untouched();
        press(code,0.210);
        untouched();
        assert.equal(draw(),text);
        press(code);
        if (!next) break;
      }
      assert.equal(JSON.parse(saved.get(key)!).credits,JSON.parse(side==='main'?main:backup).credits);
      assert.equal(saved.get(key),saved.get(bak));
      assert.deepEqual(JSON.parse(saved.get(key+'.corrupt')!),{main,bak:backup});
    }
  }
}
process.stdout.write('复核 1、2 双向取舍、同摘要、凭据、长列表与两坐标连按、跨时长按、三键单页和分页跨帧保护、重新确认通过\n');
