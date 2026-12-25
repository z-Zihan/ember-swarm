// v1.8.0：混用键盘和触摸，在真实选关、升级页和渲染器上检查边界。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import type { MessagePort } from 'node:worker_threads';
import { mock } from 'node:test';
import { createServer } from 'vite';

const events = new EventTarget();
Object.assign(globalThis, { window: Object.assign(events, { matchMedia: () => ({ matches: true }), devicePixelRatio: 1 }) });
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { LevelScreen, departureFor } = await loader.ssrLoadModule('/src/ui/LevelScreen.ts');
const { LevelUpScreen } = await loader.ssrLoadModule('/src/ui/LevelUpScreen.ts');
const { Renderer } = await loader.ssrLoadModule('/src/render/Renderer.ts');
const { drawCreature } = await loader.ssrLoadModule('/src/render/creatures.ts');
const { World } = await loader.ssrLoadModule('/src/game/World.ts');
const { loadImage, setImagePreloadQueue } = await loader.ssrLoadModule('/src/render/assets.ts');


const screen = new LevelScreen();
function input(key = '', click?: { x: number; y: number }) {
  return screen.update(0.7, { mouse: { x: 0, y: 0 }, wheelY: 0, dragDY: 0,
    pressedAny: (...keys: string[]) => keys.includes(key), consumeClick: () => click ?? null }, 390, 844);
}
const tap = (r: { x: number; y: number }) => input('', { x: r.x + 8, y: r.y + 8 });
screen.open(0, {});
input('PageDown');
assert.equal(screen.selected, 5);
assert.equal(tap(screen.startRect), null);
assert.equal(input('Enter'), null);
screen.open(0, {});
input();
tap(screen.actRects[1]);
input();
assert.equal(screen.selected, 5);
tap(screen.rows[2]);
assert.equal(screen.selected, 7);
assert.equal(tap(screen.startRect), null);
screen.open(0, { l01: 2 });
input('ArrowDown');
assert.deepEqual(input('Enter'), { kind: 'start', level: 1, tier: 0 });
screen.open(0, { l01: 3 });
input('ArrowRight');
assert.equal(tap(screen.startRect).tier, 2);
// v1.8.0：取到的档位必须与请求相符才允许出发。非法请求即使能预览也不能照原档开局。
for (const tier of [-1, 0.5, 3, NaN, Infinity]) {
  const actual = departureFor({ l01: 3 }, 0, tier)?.tier;
  assert.ok(Number.isInteger(actual) && actual >= 0 && actual <= 2 && actual !== tier);
}
assert.equal(departureFor({}, 0, 1)?.tier, 0);
assert.equal(departureFor({}, 1, 0), null);
// v1.8.0：旧关卡只随存档保留，不解锁新关或新难度。
assert.equal(departureFor({ ashen: 3, salt: 3, frost: 3, foundry: 3, crown: 3 }, 1, 0), null);
assert.equal(departureFor({ ashen: 3 }, 0, 1)?.tier, 0);
assert.equal(departureFor({ l25: 1 }, 25, 0), null);
assert.equal(departureFor({ l01: 2 }, 0, 2)?.tier, 2);

const world = (levelIndex: number) => new World(new Proxy({}, { get: () => () => {} }), [], null, undefined, 'survivor', { levelIndex, difficultyTier: 0 });
const first = world(0);
const ui = new LevelUpScreen();
ui.open([{ kind: 'weapon' }], first);
ui.tapped = ui.options[0];
ui.onReroll = () => [first];
ui.reset();
assert(!ui.world && !ui.onReroll && !ui.options.length && !ui.tapped);

// 仅替换画笔，实际执行切图与关主分派。
let angle = 0, fills = 0;
function canvas() {
  const ctx = new Proxy({ globalAlpha: 1, measureText: () => ({ width: 4 }),
    rotate: (a: number) => { angle = a; }, fill: () => { fills++; } },
  { get: (target, key) => key in target ? Reflect.get(target, key) : () => ({ addColorStop() {} }) });
  const c = { width: 0, height: 0, getContext: () => ctx, parentElement: { clientWidth: 390, clientHeight: 844 } };
  Object.assign(ctx, { canvas: c });
  return c;
}
Object.assign(globalThis, { document: { createElement: canvas } });
const cv = canvas();
const renderer = new Renderer(cv);
renderer.beginFrame(1 / 60, 0, 0);
renderer.drawWorld(first);
const last = world(24);
last.announce('测试', '开局广播', '#fff', 3);
renderer.drawWorld(last);
assert.equal(last.banner.line, '开局广播');
renderer.resetBiome();
assert.equal(renderer.lastBiome, -1);
for (const kind of ['foldbeast', 'tracemoth', 'louverbeetle', 'keyduchess', 'weaverwidow', 'scalearbiter', 'sealpriest', 'jawemperor']) {
  angle = fills = 0;
  const enemy = first.spawnEnemy(first.enemyDefOf(kind), 0, 0, 1, 1);
  Object.assign(enemy, { dashPhase: 'windup', dashDirX: 0, dashDirY: 1, angle: 0 });
  drawCreature(cv.getContext(), enemy);
  assert(fills >= 2, kind);
  assert.equal(angle, Math.PI / 2);
}

// v1.8.0：用真实入口跑状态切换。对局中只记版本，回到标题并点更新后才能刷新。
const target = Object.assign(new EventTarget(), cv, { focus() {} });
let reloads = 0;
let applied = 0;
let pauseDownload = false;
let missingReply = false;
let release: (() => void) | undefined;
// v1.8.0：检查、准备、提交都要等真实关闭事件。用模拟前的计时器限制整轮等待，避免漏关端口时挂住。
const { setTimeout: realTimeout, clearTimeout: clearRealTimeout } = globalThis;
const replies: { type: string; port: MessagePort; closed: Promise<unknown> }[] = [];
async function drainReplies(...expected: string[]) {
  assert.ok(replies.length, '未发出更新请求');
  const deadline = Promise.withResolvers<never>();
  const received: string[] = [];
  const timer = realTimeout(() => deadline.reject(new Error(`更新请求 ${replies[0]?.type} 的端口未关闭`)), 5000);
  try {
    // 准备成功后才会追加提交，不能在开始等待时截取队列。
    while (replies.length) {
      const reply = replies[0]!;
      await Promise.race([reply.closed, deadline.promise]);
      received.push(reply.type);
      replies.shift();
    }
    assert.deepEqual(received, expected);
  } finally { clearRealTimeout(timer); }
}
const page = Object.assign(new EventTarget(), {
  createElement: canvas, getElementById: () => target, visibilityState: 'visible',
  querySelectorAll: () => [{ src: 'https://example.test/assets/a.js' }],
});
Object.assign(events, { location: { search: '', reload() { reloads++; } } });
Object.assign(globalThis, {
  __APP_VERSION__: '回归', document: page, HTMLCanvasElement: EventTarget, requestAnimationFrame() {},
});
Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: {
  postMessage({ type }: { type: string }, [port]: MessagePort[]) {
    // v1.8.0：回信慢时也要等到关闭事件，避免进程先于最后一次确认退出。
    assert.ok(port);
    replies.push({ type, port, closed: once(port, 'close') });
    port.ref();
    if (type === 'prepare' && pauseDownload) {
      release = () => port.postMessage(true);
      return;
    }
    if (type === 'commit') {
      if (missingReply) { port.postMessage(undefined); return; }
      applied++;
    }
    port.postMessage(type === 'check' ? 'https://example.test/assets/b.js' : true);
  },
} } });
await loader.ssrLoadModule('/src/main.ts').finally(() => loader.close());
const game = Reflect.get(events, '__ember');
// v1.8.0：非法档位由玩家入口在建局前拒绝。
game.runTier = 3;
game.prepareDeparture(true);
assert.equal(game.fsm.state, 'menu');
assert.equal(game.world, null);
game.runTier = 0;
game.startRun();
assert.equal(game.fsm.state, 'playing');
// v1.8.0：冻结底图复用时，旋转后也要更新像素尺寸。
game.worldSnapshot(target.getContext());
target.parentElement.clientWidth = 844;
target.parentElement.clientHeight = 390;
game.renderer.resize();
game.worldSnapshot(target.getContext());
assert.deepEqual([target.width, target.height], [844, 390]);
target.parentElement.clientWidth = 390;
target.parentElement.clientHeight = 844;
game.renderer.resize();
game.worldSnapshot(target.getContext());
// v1.8.0：更新凭据和请求超时共用虚拟时间，不把宿主机暂停当作下载超时。
mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
try {
  game.watchForUpdates();
  page.dispatchEvent(new Event('visibilitychange'));
  await drainReplies('check');
  assert(game.pendingVersion);
  game.update(0.02);
  assert.equal(reloads, 0);
  assert.equal(applied, 0);
  game.openPause();
  game.levelUp.open([{}], game.world);
  game.levelUp.onReroll = () => [];
  game.leaveRun('menu');
  assert(!game.levelUp.world && !game.levelUp.onReroll);
  game.update(0.02);
  assert.equal(reloads, 0);
  // v1.8.0：下载中选择稍后，再收到准备成功消息也不能发起提交。
  pauseDownload = true;
  game.input.clicks.push({ x: 195, y: 422 });
  game.update(0.02);
  assert(release);
  game.input.clicks.push({ x: 195, y: 475 });
  game.update(0.02);
  assert(!game.pendingVersion);
  assert.equal(game.applyingUpdate, false);
  release();
  await drainReplies('prepare');
  assert.equal(applied, 0);
  assert.equal(reloads, 0);
  page.dispatchEvent(new Event('visibilitychange'));
  await drainReplies('check');
  assert(game.pendingVersion);
  // v1.8.0：准备阶段一直不回信，只有达到真实超时界线才允许重试，迟到的成功不能提交。
  game.input.clicks.push({ x: 195, y: 422 });
  game.update(0.02);
  // v1.8.0：每次推进后让异步更新完成，先核对状态再等端口，防止过早超时误过或过晚超时卡住。
  mock.timers.tick(14999);
  await setImmediate();
  assert.equal(game.applyingUpdate, true, '准备请求在 14999 毫秒时已提前结束');
  mock.timers.tick(1);
  await setImmediate();
  assert.equal(game.applyingUpdate, false, '准备请求在 15000 毫秒时仍未结束');
  assert.match(game.updateError, /更新没完成/);
  await drainReplies('prepare');
  release();
  await setImmediate();
  assert.equal(applied, 0);
  assert.equal(reloads, 0);
  pauseDownload = false;
  // v1.8.0：正式提交后未收到回执时，保留标题页且不能谎报失败或自动刷新。
  missingReply = true;
  game.input.clicks.push({ x: 195, y: 422 });
  game.update(0.02);
  await drainReplies('prepare', 'commit');
  assert(!game.applyingUpdate);
  assert.match(game.updateError, /暂未收到更新结果/);
  assert.equal(reloads, 0);
  missingReply = false;
  game.input.clicks.push({ x: 195, y: 422 });
  game.update(0.02);
  await drainReplies('prepare', 'commit');
  assert.equal(applied, 1);
  assert.equal(reloads, 1);
} finally {
  for (const { port } of replies) port.close();
  mock.timers.reset();
}

// v1.8.0：购买按最新余额扣款，读回未确认时仍显示原先的余额和等级。
const key = 'ember-swarm.records.v1';
const memory = new Map([[key, JSON.stringify({ ...game.records, credits: 500, runs: 1 })]]);
let refuseMain = true;
let refuseBoth = false, attempts = 0;
let replaceAfterWrite: (() => void) | undefined;
// v1.8.0：写后读回异档，分别验证复查可读和复查禁读。
let changedReads: number | undefined;
let interruptBuy = false, unreadable = '', purchases = 0;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem(name: string) {
    if (name === key && changedReads !== undefined && ++changedReads === 2) throw Error('复查禁读');
    if (name === unreadable) throw Error('读取中断');
    return memory.get(name) ?? null;
  },
  setItem(name: string, value: string) {
    if (name === key || name === key + '.bak') {
      attempts++;
      if (refuseBoth) throw Error('双拒');
    }
    if (refuseMain && (name === key || (game.fsm.state === 'playing' && name === key + '.bak'))) throw Error('拒写');
    memory.set(name, value);
    if (name === key + '.bak') {
      purchases++;
      replaceAfterWrite?.();
      if (interruptBuy) unreadable = key;
    }
  },
} });
game.openLevel();
game.openBase();
game.base.recordsCache = game.records;
const updateBase = game.base.update;
game.base.update = () => game.base.tryBuy('damage');
// v1.8.0：在原报价上真实触发主拒备成，下一步核对前外页再换档。
game.update(0.02);
assert.equal(game.records.base.damage, 0);
assert.equal(game.records.credits, 500);
assert.match(game.base.feedback.damage?.reason ?? '', /未确认/);
assert(game.base.awaitingCheck);
assert.equal(attempts, 2);
memory.set(key, JSON.stringify({ ...game.records, credits: 600, runs: 2, achievements: { firstRun: 111 } }));
refuseMain = false;
game.update(0.02);
assert.deepEqual([game.records.credits, game.records.base.damage], [600, 0]);
assert(!game.base.awaitingCheck);
game.base.draw(canvas().getContext(), 390, 844, game.records);
game.update(0.02);
assert.equal(game.records.base.damage, 1);
assert.equal(game.records.credits, 500);
assert.equal(game.records.runs, 2);

// v1.8.0：N24。短提示消失后，触摸、鼠标与三个确认键先核对整页，再显示下一次报价。
game.base.update = updateBase;
const lines: string[] = [];
const pen = Object.assign(canvas().getContext(), { fillText: (text: string) => lines.push(text) });
const drawBase = () => { lines.length = 0; game.base.draw(pen, 390, 844, game.records); };
const clickNode = (key = '', index = 0) => {
  const box = game.base.actions(game.base.visibleRects()[index]).buy;
  if (!key) game.input.clicks.push({ x: box.x + 30, y: box.y + 20 });
  const pressed = game.input.pressedAny;
  game.input.pressedAny = (...keys: string[]) => keys.includes(key);
  game.update(0.7);
  game.input.pressedAny = pressed;
};
const notifyBase = () => events.dispatchEvent(Object.assign(new Event('storage'), { key }));
const offer = { ...game.records, credits: 530, base: { ...game.records.base, damage: 0 }, achievements: { firstRun: 1 } };
const showOffer = (record = offer) => {
  for (const name of [key, key + '.bak']) memory.set(name, JSON.stringify(record));
  // v1.8.0：通知不改变基地正在显示的报价，重进时读取设定的起始档并画完首帧。
  game.fsm.go('level');
  game.openBase();
  game.update(0.7);
  drawBase();
};
for (const fault of ['主拒备成', '主拒后主档损坏', '双拒', '读回中断', '读回原档', '读回变动', '读回双坏', '读回未来版', '初读中断', '未来版本']) {
  for (const trigger of ['', 'Enter', 'Space', 'NumpadEnter', '重进基地', '存储通知']) {
    showOffer();
    assert(lines.includes('530') && lines.includes('升级 150'));
    // v1.8.0：记录故障前后的写入次数，避免断言对循环下一轮产生类型收窄。
    const prior: number = attempts;
    refuseMain = fault.startsWith('主拒');
    refuseBoth = fault === '双拒';
    interruptBuy = fault === '读回中断';
    if (fault === '初读中断') unreadable = key;
    if (fault === '未来版本') memory.set(key, JSON.stringify({ ...offer, version: 5 }));
    if (fault === '读回原档') replaceAfterWrite = () => memory.set(key, JSON.stringify(offer));
    if (fault === '读回变动') replaceAfterWrite = () => {
      memory.set(key, JSON.stringify({ ...JSON.parse(memory.get(key)!), credits: 450 }));
      changedReads = 0;
    };
    if (fault === '读回未来版') replaceAfterWrite = () => memory.set(key, JSON.stringify({ ...offer, version: 5 }));
    if (fault === '读回双坏') replaceAfterWrite = () => {
      // v1.8.0：单个节点损坏只会回落到零级，双坏场景须破坏整个基地字段。
      for (const name of [key, key + '.bak']) memory.set(name, JSON.stringify({ ...JSON.parse(memory.get(name)!), base: '坏' }));
    };
    clickNode();
    interruptBuy = refuseMain = refuseBoth = false;
    replaceAfterWrite = undefined;
    if (fault === '读回变动') assert.equal(changedReads, 2);
    changedReads = undefined;
    assert.equal(attempts - prior, ['初读中断', '未来版本'].includes(fault) ? 0 : 2);
    assert.deepEqual([game.records.credits, game.records.base.damage], [530, 0]);
    assert.match(game.base.feedback.damage?.reason ?? '', /未确认/);
    assert(game.base.awaitingCheck, fault);
    assert.deepEqual(game.base.tryBuy('F1'), { kind: 'refresh', id: 'F1' });
    const after: number = attempts;
    game.update(1);
    drawBase();
    assert(lines.some((line) => line.includes('不扣信用点')) && lines.includes('核对存档'));
    if (fault === '主拒后主档损坏') {
      assert.equal(JSON.parse(memory.get(key + '.bak')!).credits, 430);
      memory.set(key, '{');
    }
    if (trigger) {
      unreadable = key;
      clickNode('', 1);
      assert.equal(attempts, after);
      drawBase();
      assert(game.base.awaitingCheck && lines.includes('核对存档'));
      game.base.focus = 0;
    }
    unreadable = '';
    if (fault === '未来版本' || fault === '读回未来版' || fault === '读回双坏') {
      notifyBase();
      clickNode('Space');
      assert(game.base.awaitingCheck);
      memory.set(key, JSON.stringify(offer));
    }
    if (trigger === '重进基地') {
      game.fsm.go('level');
      game.openBase();
      game.update(0.7);
    } else if (trigger === '存储通知') notifyBase();
    else clickNode(trigger);
    const level = ['主拒后主档损坏', '读回中断', '读回变动'].includes(fault) ? 1 : 0;
    const balance = fault === '读回变动' ? 450 : level ? 430 : 530;
    assert.equal(attempts, after);
    assert.deepEqual([game.records.credits, game.records.base.damage], [balance, level]);
    assert(!game.base.awaitingCheck);
    const confirm = trigger === '重进基地' || trigger === '存储通知' ? 'Enter' : trigger;
    clickNode(confirm);
    assert.equal(attempts, after);
    drawBase();
    assert(lines.includes(level ? '升级 300' : '升级 150') && lines.includes(String(balance)) && !lines.includes('核对存档'));
    clickNode(confirm);
    assert.equal(attempts, after + 2);
    assert.deepEqual([game.records.credits, game.records.base.damage], [level ? balance - 300 : 430, level + 1]);
    assert.deepEqual(game.records, JSON.parse(memory.get(key)!));
  }
}
// v1.8.0：同样的读回变动，复查可读时立即刷新，旧报价不能继续买。
showOffer();
const beforeChange = attempts;
replaceAfterWrite = () => memory.set(key, JSON.stringify({ ...JSON.parse(memory.get(key)!), credits: 450 }));
clickNode();
replaceAfterWrite = undefined;
assert.equal(attempts, beforeChange + 2);
assert.deepEqual([game.records.credits, game.records.base.damage], [450, 1]);
assert(!game.base.awaitingCheck && !game.base.notice);
clickNode('Enter');
assert.equal(attempts, beforeChange + 2);
drawBase();
assert(lines.includes('450') && lines.includes('升级 300') && !lines.includes('核对存档'));
// v1.8.0：存储已恢复时改点另一个可以买的节点，这次点击也只核对原购买结果。
showOffer();
refuseBoth = true;
clickNode();
refuseBoth = false;
const beforeSwitch = attempts;
clickNode('', 1);
drawBase();
assert.equal(attempts, beforeSwitch);
assert(!game.base.awaitingCheck && lines.includes('530') && lines.includes('升级 150'));
assert.equal(game.records.base.F1, 0);
// v1.8.0：核对后才切换到另一份进度，画面上的等级也不能用于扣下一档的钱。
showOffer();
refuseMain = true;
clickNode();
refuseMain = false;
clickNode('Enter');
drawBase();
assert(lines.includes('升级 150') && !game.base.awaitingCheck);
memory.set(key, '{');
const checked = attempts;
clickNode('Space');
assert.equal(attempts, checked);
assert(game.base.awaitingCheck);
clickNode('NumpadEnter');
drawBase();
assert(lines.includes('430') && lines.includes('升级 300'));
showOffer({ ...offer, credits: 10 });
clickNode();
assert.equal(attempts, checked);
assert(!game.base.awaitingCheck);
// v1.8.0：外页补足先刷新报价，重新点击才进入双拒写路径。
memory.set(key, JSON.stringify(offer));
refuseBoth = true;
clickNode();
assert.equal(attempts, checked);
drawBase();
assert(!game.base.awaitingCheck && lines.includes('530'));
clickNode();
refuseBoth = false;
assert(game.base.awaitingCheck);
clickNode();
drawBase();
assert(!game.base.awaitingCheck && lines.includes('530') && lines.includes('升级 150'));
// v1.8.0：真实余额降到不足时只刷新，无法核对时仍待确认，恢复后显示实际余额。
memory.set(key, JSON.stringify({ ...offer, credits: 10 }));
clickNode();
drawBase();
assert(!game.base.awaitingCheck && lines.includes('10'));
assert.equal(attempts, checked + 2);
showOffer();
memory.set(key, JSON.stringify({ ...offer, credits: 10 }));
unreadable = key;
clickNode();
unreadable = '';
assert(game.base.awaitingCheck);
clickNode();
drawBase();
assert(!game.base.awaitingCheck && lines.includes('10'));
assert.equal(attempts, checked + 2);

// v1.8.0：清空来自另一页，菜单和结算页的存储通知都不能主动写盘。
game.fsm.go('menu');
memory.clear();
events.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
assert.equal(memory.size, 0);
assert.equal(game.records.runs, 0);
// v1.8.0：用真正的游戏实例走到结算。战斗期间的通知不能替换开局记录或待保存结果。
memory.set(key, JSON.stringify({ ...game.records, runs: 4, credits: 450 }));
assert(game.departureReady());
game.startRun();
memory.clear();
events.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
game.endRun(game.world);
assert.equal(game.fsm.state, 'gameover');
const held = game.gameOver.summary.submit;
assert.equal(held.status, 'regressed');
lines.length = 0;
game.gameOver.time = 2;
game.gameOver.draw(pen, 390, 844);
assert(lines.includes('存档与开局时不一致，本局结果已保留'));
assert(lines.some((line) => line.includes('请先重试或导出，不要刷新页面')));
assert.equal(game.records, held.records);
events.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
assert.equal(memory.size, 0);
assert.equal(game.records, held.records);
game.leaveRun('menu');
assert.equal(game.records.runs, 0);

// v1.8.0：N23。初读中断时只保留统计。读回中断时只允许导出或离开。
const drawEnd = () => { lines.length = 0; game.gameOver.time = 2; game.gameOver.draw(pen, 390, 844); };
const retryButton = () => {
  const r = game.gameOver.layout(390, 844).actions[0];
  game.input.clicks.push({ x: r.x + 10, y: r.y + 10 });
  game.update(0.5);
};
for (const failure of ['初读', '双拒', '读回']) {
  const seed = { ...game.records, runs: 4, credits: 850, achievements: { firstRun: 1 }, levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1 } };
  for (const name of [key, key + '.bak']) memory.set(name, JSON.stringify(seed));
  assert(game.departureReady());
  game.startRun();
  const prior = purchases;
  if (failure === '初读') unreadable = key;
  if (failure === '双拒') refuseMain = true;
  if (failure === '读回') interruptBuy = true;
  game.endRun(game.world);
  unreadable = '';
  interruptBuy = refuseMain = false;
  drawEnd();
  const sub = game.gameOver.summary.submit;
  assert(!sub.saved);
  if (failure === '读回') {
    assert(!lines.includes('重试保存') && lines.includes('导出本局'));
    assert(lines.some((line) => line.includes('请重新打开游戏查看存档')));
  } else {
    assert.equal(prior, purchases);
    assert(lines.includes('重试保存'));
    if (failure === '初读') {
      assert(!lines.includes('导出本局'));
      assert.deepEqual(game.records, seed);
    } else {
      memory.set(key, JSON.stringify({ ...seed, credits: 950, runs: 5, levelProgress: { ...seed.levelProgress, l05: 1 }, achievements: { firstRun: 1, survive10: 2 } }));
      events.dispatchEvent(Object.assign(new Event('storage'), { key }));
    }
    retryButton();
    assert(sub.saved);
    assert.deepEqual([game.records.runs, game.records.credits], failure === '初读' ? [5, 870] : [6, 970]);
    assert.deepEqual(game.records, JSON.parse(memory.get(key)!));
    assert.match(game.gameOver.creditProgress.full, /可用/);
    assert.equal(game.gameOver.sources.join(' + '), '保底 20');
  }
  assert.equal(purchases, prior + 1);
  game.leaveRun('menu');
}

Reflect.deleteProperty(navigator, 'serviceWorker');
setImagePreloadQueue(null);
let width = 1, height = 1, calls = 0;
Object.assign(globalThis, { Image: class {
  complete = true;
  naturalWidth = width;
  naturalHeight = height;
  constructor() { calls++; }
} });
Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
let ready = 0;
assert.equal(loadImage('sprites/test.webp', () => { ready++; }), null);
for (let i = 0; i < 60; i++) assert.equal(loadImage('sprites/test.webp'), null);
assert.equal(calls, 1);
assert.equal(ready, 0);
width = height = 32;
for (const dir of ['heroes', 'bosses', 'summons']) {
  const path = dir + '/test.webp';
  assert.equal(loadImage(path), null);
  assert.equal(loadImage(path), null);
}
width = 256;
Object.defineProperty(navigator, 'onLine', { value: true });
const offlineCalls = calls;
events.dispatchEvent(new Event('online'));
// v1.8.0：仅立即补有回调的标题，关卡资源等画面用到才重试。
assert.equal(calls, offlineCalls + 1);
assert.equal(ready, 1);
assert.equal(loadImage('bosses/test.webp').naturalWidth, 256);
process.stdout.write('流程通过：混合输入锁关、档位、标题更新、升级释放、换图公告、基地购买验收、八种关主轮廓与缺图重试\n');
