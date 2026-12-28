// v1.8.0：走入口的提交、结算、仓库和返回，逐一核对实际画到屏幕上的字段、颜色、触区。
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import type { RunSummary } from '../src/ui/GameOverScreen';
import type { Rect } from '../src/ui/widgets';
import { TOKENS, PALETTE } from '../src/render/color';
import { area, ctx, labels, saved, sizes, storage } from './lib/hud';
import { game, inputAt, results } from './lib/shell';

const { gameOver: screen } = game;
const key = 'ember-swarm.records.v1';
const exported = 'ember-swarm.backup.exported';
const colors = new Map<string, string>();
const fill = ctx.fillText;
ctx.fillText = (t,x,y) => {
  colors.set(t,String(ctx.fillStyle));
  fill(t,x,y);
};
function paint(s: RunSummary, w=390, h=844) {
  screen.open(s);
  screen.update(2, inputAt(), w,h);
  labels.length = 0;
  colors.clear();
  screen.draw(ctx,w,h);
  return labels.map(l=>l.text).join('|');
}
function press(r: Rect) {
  const real = game.input.consumeClick;
  game.input.consumeClick = inputAt(r).consumeClick;
  try { game.update(1); } finally { game.input.consumeClick = real; }
}
game.startRun();
const world = game.world;
world.time = 115;
world.bossesKilled = world.level.bosses.length;
// v1.8.0：固定致命伤，不直接改写只读的加成字段。
world.player.mods={...world.player.mods,dodgeAdd:0};
world.player.invuln=0;
world.hurtPlayer(10000,'contact','余烬虫');
world.weapons[0]!.level = 4;
world.addWeapon('arc');
world.trialWeapon = { id:'arc', left:2 };
game.endRun(world);
const base = results.summary;
assert.equal(base.submit.firstClear,true);
assert.equal(base.levelCleared,true);
assert.equal(base.evacuated,false);
assert.equal(base.submit.records.evacs,0);
assert.equal(base.submit.records.levelProgress[world.level.id],1);
const clear = '关主已清 · 下一关已解锁';
const fall = '撤离途中倒下 · 未获撤离加成';
const actual = paint(base);
assert.ok(actual.includes(clear) && actual.includes(fall), actual);
assert.equal(base.dead,true);
assert.match(actual,/余烬虫贴身咬伤.*拖着走，别让虫贴上来/);
assert.match(actual,/余烬飞弹 4 级/);
assert.match(actual,/震荡电弧 1 级.*试用/);
world.weapons[0]!.level++;
assert.match(paint(base),/余烬飞弹 4 级/);
const backup = results.layout(390,844).backup!;
assert.ok(backup);
screen.open(base);
assert.equal(screen.update(0.1,inputAt(backup),390,844),null);
press(backup);
assert.equal(game.fsm.state,'save');
assert.equal(game.saveScreen.tab,'save');
assert.equal(Boolean(game.world),false);
press({x:14,y:8,w:76,h:44});
assert.equal(game.fsm.state,'menu');
assert.equal(game.records.runs,1);

// v1.8.0：另一页在战斗中通关，主档损坏改读备份。以本关进度判首通，不看局数或本页旧快照。
game.runLevel=1;
game.startRun();
const replay = game.world;
const prior = { ...game.records, runs:80, levelProgress:{ ...game.records.levelProgress, [replay.level.id]:1 } };
saved.set(key,'{');
saved.set(key+'.bak', JSON.stringify(prior));
replay.bossesKilled = replay.level.bosses.length;
replay.evacuated = true;
game.endRun(replay);
assert.equal(results.summary.submit.firstClear,false);
assert.equal(results.summary.submit.records.runs,81);
assert.equal(results.summary.submit.records.evacs,1);
assert.equal(results.layout(390,844).backup,null);
// v1.8.0：读到旧的无进度存档允许首通。下一局两份都不能写时警告且不引导备份。
saved.set(key,JSON.stringify({runs:40,bestTime:30,bestKills:8}));
game.runLevel=0;
assert.ok(game.departureReady());
game.startRun();
const old = game.world;
old.bossesKilled = old.level.bosses.length;
old.evacuated=true;
game.endRun(old);
assert.equal(results.summary.submit.firstClear,true);
assert.equal(results.summary.submit.records.runs,41);
game.startRun();
storage();
localStorage.setItem=()=>{throw Error('双拒写');};
const failed = game.world;
failed.bossesKilled=failed.level.bosses.length;
failed.player.dead=true;
game.endRun(failed);
assert.equal(results.summary.submit.saved,false);
assert.match(paint(results.summary),/未保存/);
assert.doesNotMatch(paint(results.summary),/仓库|下一关已解锁/);
storage();

// v1.8.0：关主已清但主备同时禁读禁写，结算不能承诺解锁或引导备份。
game.startRun();
storage(true);
game.world.bossesKilled=game.world.level.bosses.length;
game.endRun(game.world);
assert.equal(results.summary.submit.status,'unreadable');
assert.doesNotMatch(paint(results.summary),/仓库|建议导出备份|下一关已解锁/);
assert.equal(results.layout(390,844).backup,null);
storage();

// v1.8.0：主档、备档任一拒写时，以仓库可读的完整内容为准。测试旧主档、空主档和回读失败。
const backupKey=key+'.bak';
function finish() {
  game.runLevel=0;
  // v1.8.0：独立样本在建局前读取开局快照，不把上一个样本的永久进度带进来。
  assert.ok(game.departureReady());
  if (game.fsm.state!=='playing') game.startRun();
  const w=game.world;
  w.time=120;
  w.bossesKilled=w.level.bosses.length;
  w.evacuated=true;
  game.endRun(w);
  return results.summary;
}
function currentText() {
  labels.length=0;
  screen.draw(ctx,390,844);
  return labels.map(l=>l.text).join('|');
}
function enterBackup() {
  const rect=results.layout(390,844).backup;
  assert.ok(rect);
  press(rect);
}
const stale=JSON.stringify({ ...game.records,runs:8,credits:230,bestTime:110,base:{ ...game.records.base,slots:1,E1:1,E2:1,E3:1,E4:1,E5:1,E6:1,E7:1,E8:1 },levelProgress:{} });
for (const mode of ['主拒写','备拒写','皆拒写','主缺失','主损坏','读回失败','正常']) {
  saved.clear();
  if (mode!=='主缺失') saved.set(key,mode==='主损坏'?'{':stale);
  saved.set(backupKey,stale);
  storage();
  const set=localStorage.setItem.bind(localStorage), get=localStorage.getItem.bind(localStorage);
  let wrote=false;
  localStorage.setItem=(k,v)=>{
    if (k===key || k===backupKey) {
      wrote=true;
      if (mode==='皆拒写' || (k===key && ['主拒写','主缺失','主损坏'].includes(mode)) ||
        (k===backupKey && mode==='备拒写')) throw Error('禁止写入');
    }
    set(k,v);
  };
  localStorage.getItem=k=>{
    if (mode==='读回失败' && wrote && k.startsWith(key)) throw Error('无法读回');
    return get(k);
  };
  const s=finish();
  const confirmed=['正常','备拒写','主缺失','主损坏'].includes(mode);
  assert.equal(s.submit.records.runs,9);
  assert.equal(s.submit.records.levelProgress.l01,1);
  assert.equal(s.submit.daily,100);
  if (mode==='主拒写') {
    assert.equal(saved.get(key),stale);
    assert.deepEqual(JSON.parse(saved.get(backupKey)!),s.submit.records);
  }
  const text=paint(s);
  assert.equal(text.includes(clear),confirmed,mode+' '+text);
  assert.equal(text.includes('仓库 → 存档'),confirmed,mode);
  assert.equal(!!screen['layout'](390,844).next,confirmed,mode);
  assert.equal(s.submit.saved,confirmed,mode);
  assert.equal(s.submit.status,confirmed?'confirmed':mode==='皆拒写'?'failed':'uncertain');
  assert.equal(text.includes(mode==='皆拒写'?'本局未保存，结果暂时留在本页':'保存未确认，建议先导出本局'),!confirmed,mode);
  assert.equal(!!results.layout(390,844).backup,confirmed);
  storage();
  if (confirmed) press(results.layout(390,844).retry);
  else {
    const leave=results.layout(390,844).actions.at(-1)!;
    press(leave);
    assert.equal(game.fsm.state,'gameover');
    press(leave);
    assert.equal(game.fsm.state,'menu');
  }
}
// v1.8.0：点击前另一页覆盖同局数的存档。逐项只改一个值，连局数更高也不能替代内容校验。
for (const field of ['credits','levelProgress','achievements','totalCredits','evacs','runs','base'] as const) {
  saved.clear();
  const s=finish(), other=structuredClone(s.submit.records);
  if (field==='levelProgress') other.levelProgress={};
  else if (field==='achievements') other.achievements={};
  else if (field==='base') other.base.F1=1;
  else other[field]++;
  saved.set(key,JSON.stringify(other));
  const priorButton=results.layout(390,844).backup!;
  enterBackup();
  assert.equal(game.fsm.state,'gameover',field);
  assert.ok(game.world);
  assert.match(currentText(),/存档未确认/);
  assert.doesNotMatch(currentText(),/下一关|仓库/);
  assert.equal(screen.update(1,inputAt(priorButton),390,844),null);
  assert.equal(results.layout(390,844).backup,null);
  press(results.layout(390,844).retry);
}
saved.clear();
const beforeFailure=finish();
const keep=game.world;
const realOpen=game.saveScreen.open;
try {
  game.saveScreen.open=()=>{throw Error('初始化抛错');};
  enterBackup();
  assert.equal(game.fsm.state,'gameover');
  assert.equal(game.world,keep);
  assert.equal(results.summary,beforeFailure);
  assert.match(currentText(),/仓库未打开/);
  const t=game.fsm.timeInState;
  const now=1100;
  game.frame(now);
  game.frame(now+16);
  assert.ok(game.fsm.timeInState>t);
  assert.equal(JSON.parse(saved.get(key)!).runs,1);
  game.saveScreen.open=realOpen;
  enterBackup();
  assert.equal(game.fsm.state,'save');
  assert.equal(Boolean(game.world),false);
} finally {
  game.saveScreen.open=realOpen;
}
// v1.8.0：直接等这次下载任务，涵盖旧档规整时的第二次摘要。返回、换档后也要等旧任务收尾。
function exportTask(click: () => void) {
  const screen = game.saveScreen as unknown as import('../src/ui/SaveScreen').SaveScreen;
  const download = screen['downloadBackup'];
  const tasks: Promise<void>[] = [];
  screen['downloadBackup'] = id => {
    const task = download.call(screen, id);
    tasks.push(task);
    return task;
  };
  try { click(); } finally { screen['downloadBackup'] = download; }
  assert.equal(tasks.length,1,'一次操作只应发起一次仓库下载任务');
  return tasks[0]!;
}
// v1.8.0：等结算页本次下载和回执处理全部结束，不能按时间猜测异步任务完成。
async function exportRun(button: Rect) {
  const count=files.length;
  screen.update(1,inputAt(button),390,844);
  const task=screen['busy'];
  assert.ok(task,'未开始导出本局');
  await task;
  assert.equal(files.length,count+1,'每次导出本局应恰好下载一份文件');
  assert(!saved.has(exported));
}
// v1.8.0：已进入仓库后再次换档，导出必须验证文件里的记录，不能标成已备份。
game.update(1);
saved.set(key,stale);
await exportTask(()=>press(game.saveScreen.exportRect));
assert.match(game.saveScreen.message?.text ?? '',/存档已变/);
assert.ok(!saved.has(exported));
press({x:14,y:8,w:76,h:44});
assert.equal(game.fsm.state,'menu');
assert.equal(game.records.runs,8);
saved.clear();

// v1.8.0：首通和标题使用同一仓库。文件只替代浏览器选择器与下载落点，实际走解析、确认、双写及导出。
const vault=game.saveScreen;
const originalDocument=document;
const digest=crypto.subtle.digest.bind(crypto.subtle);
const files: Array<Pick<Blob,'text'> | undefined>=[];
const original={...game.records,runs:9,credits:1370,levelProgress:{l01:1}};
let onDownload: (()=>void) | undefined;
function tap(r?: Rect, code?: string) {
  return vault.update(0.3,inputAt(r,code),390,844);
}
// v1.8.0：下载、预览与标记分开验证。取消并行预览后仍能确认刚才下载的文件。
const receipt = () => (vault as typeof vault & { receipt: { filename: string } | null }).receipt;
function foundFile() {
  assert.equal(saved.get(exported),undefined,'下载请求不能关闭提醒');
  screen.open(base);
  assert(results.layout(390,844).backup,'未确认时下次首通仍有提醒');
  if (vault.pending) tap(vault.cancelRect);
  tap();
  const button = (vault as typeof vault & { foundRect: Rect | null }).foundRect;
  assert(button && receipt());
  tap(button);
  assert.equal(saved.get(exported),'1','找到文件后关闭提醒');
  screen.open(base);
  assert.equal(results.layout(390,844).backup,null);
}
function openVault(fromResult=true) {
  saved.clear();
  storage();
  for (const k of [key,backupKey]) saved.set(k,JSON.stringify(original));
  files.length=0;
  onDownload=undefined;
  assert.equal(vault.open('save',fromResult?original:undefined),'ready');
  tap();
}
// v1.8.0：每次选择独立等待文件读取。取消选择时没有文件，也不触发读取回调。
async function choose(records: string | File | null=stale) {
  const file=typeof records==='string'
    ? new File([JSON.stringify({app:'ember-swarm',records:{...JSON.parse(records),version:3}})],'存档.json') : records;
  let picked: Promise<void> | undefined;
  const picker={files:[file],onchange:async()=>{},click(){picked=file?this.onchange():Promise.resolve();}};
  Object.assign(globalThis,{document:{
    body:{appendChild(){}},
    createElement:(tag:string)=>tag==='input'?picker:{
      href:'',remove(){},click(this:{href:string}){
        const blob=resolveObjectURL(this.href);
        // v1.8.0：无效地址也要占一次下载，不能被随后的正确文件掩盖。
        files.push(blob);
        assert.ok(blob);
        onDownload?.();
      },
    },
  }});
  tap(vault.importRect);
  assert.ok(picked);
  await picked;
  tap();
}
function holdChoice(file: File) {
  let release!: ()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  const read=file.text.bind(file);
  file.text=async()=>{await wait; return read();};
  const reading=choose(file);
  return ()=>{release(); return reading;};
}
// 只拦住这一次导出的摘要。恢复计算后等到下载及成功、失败回执都已执行。
function holdExport() {
  let release: (fail: boolean)=>void;
  const wait=new Promise<boolean>(resolve=>{release=resolve;});
  let settled: Promise<ArrayBuffer> | undefined;
  crypto.subtle.digest=(...args)=>{
    crypto.subtle.digest=digest;
    settled=wait.then(fail=>{
      if (fail) throw Error('摘要失败');
      return digest(...args);
    });
    return settled;
  };
  const task=exportTask(()=>tap(vault.exportRect));
  assert.ok(settled);
  const hash=settled;
  return async (fail=false)=>{
    release(fail);
    // v1.8.0：摘要失败由备份校验接住，未过期的任务仍会交付一份仅供留存的原文。
    if (fail) await assert.rejects(hash,/摘要失败/);
    await task;
  };
}
function noDownload() {
  assert.equal(files.length,0);
  assert.equal(saved.has(exported),false);
}
// v1.8.0：第 11 版导出文件使用兼容旧页的记录版本 3，其余字段逐一相同。
async function checkDownload(expected:typeof game.records) {
  const file=JSON.parse(await files[0]!.text());
  assert.equal(file.version,11);
  assert.deepEqual(file.records,{...expected,version:3});
}
const message=()=>vault.message?.text ?? '';
let transfers=0, choices=0;
try {
  for (const fromResult of [true,false]) {
    for (const mode of ['直接恢复','延迟成功','延迟失败','再次恢复','仅备档可用','仅主档可用']) {
      openVault(fromResult);
      if (mode==='再次恢复') {
        await choose(JSON.stringify({...original,credits:900}));
        tap(vault.confirmRect);
        assert.equal(vault.cachedRecords.credits,900);
      }
      const resume=mode==='直接恢复'?null:holdExport();
      await choose();
      if (mode==='仅备档可用' || mode==='仅主档可用') {
        const blocked=mode==='仅备档可用'?key:backupKey;
        saved.delete(blocked);
        const set=localStorage.setItem.bind(localStorage);
        localStorage.setItem=(k,v)=>{
          if (k===blocked) throw Error(mode);
          set(k,v);
        };
      }
      tap(vault.confirmRect);
      storage();
      await resume?.(mode==='延迟失败');
      assert.match(message(),/已导入.*230/);
      assert.equal(vault.cachedRecords.runs,8);
      assert.deepEqual(vault.cachedRecords,JSON.parse((saved.get(key)??saved.get(backupKey))!));
      noDownload();
      await holdExport()();
      assert.equal(files.length,1,mode+' 未下载当前档案');
      await checkDownload(vault.cachedRecords);
      assert.match(receipt()?.filename ?? '',/^embersave-\d{4}-\d{2}-\d{2}\.json$/);
      foundFile();
      transfers++;
    }
  }
  // 两份都拒写时即使另一页写入了相同内容也不能报成功。主档拒写时只写入备档同样不足以确认。
  for (const mode of ['主拒写','皆拒写','拒写但同档','读回失败','同局数换档']) {
    openVault();
    const resume=holdExport();
    await choose();
    const set=localStorage.setItem.bind(localStorage);
    // v1.8.0：在实际写入时让另一页改成目标档，两次拒写仍须报失败。
    let refused=0;
    if (mode==='同局数换档') saved.set(key,JSON.stringify({...original,levelProgress:{l01:2}}));
    localStorage.setItem=(k,v)=>{
      if (mode==='拒写但同档' && (k===key || k===backupKey)) {
        saved.set(k,JSON.stringify(vault.pending!.records));
        refused++;
        throw Error(mode);
      }
      if ((k===key && mode!=='读回失败') || (k===backupKey && mode==='皆拒写')) throw Error(mode);
      set(k,v);
      if (k===backupKey && mode==='读回失败') storage(true);
    };
    tap(vault.confirmRect);
    storage();
    await resume();
    if (mode==='拒写但同档') assert.equal(refused,2);
    const expired=mode==='同局数换档';
    assert.equal(message(),expired?'本机进度有变化，请重新确认差额':'未能核对导入结果，请重新检查进度',mode);
    if (expired) {
      assert.ok(vault.pending);
      assert.equal(saved.has(key+'.pre-import'),false);
      tap(vault.cancelRect);
    }
    // v1.8.0：读回失败时保留原快照，恢复读取后先核实，不能把核对手势当成下载。
    if (mode==='读回失败') {
      assert.deepEqual(vault.cachedRecords,original);
      tap(vault.exportRect);
      assert.equal(vault.cachedRecords.credits,230);
      assert.equal(message(),'');
    }
    noDownload();
    saved.set(key,JSON.stringify({...JSON.parse(stale),credits:231}));
    await holdExport()();
    assert.match(message(),/存档已变/);
    noDownload();
    transfers++;
  }
  for (const mode of ['返回','Escape','Backspace','外页覆盖','外页覆盖后还原','导入后外页覆盖','取消恢复','下载时返回']) {
    openVault();
    await choose();
    tap(mode==='取消恢复'?vault.cancelRect:vault.confirmRect);
    if (mode.startsWith('外页') || mode==='取消恢复') saved.set(key,JSON.stringify({...vault.cachedRecords,bestTime:300}));
    if (mode==='下载时返回') onDownload=()=>tap(vault.backRect);
    const resume=holdExport();
    if (mode==='外页覆盖后还原') saved.set(key,JSON.stringify(vault.cachedRecords));
    if (mode==='导入后外页覆盖') saved.set(key,JSON.stringify({...vault.cachedRecords,bestTime:300}));
    if (mode==='返回') assert.equal(tap(vault.backRect),'back');
    if (mode==='Escape' || mode==='Backspace') assert.equal(tap(undefined,mode),'back');
    await resume();
    if (mode==='下载时返回') {
      assert.equal(files.length,1);
      assert.ok(!saved.has(exported));
    } else noDownload();
    assert.doesNotMatch(message(),/已导出|已请求下载/);
    assert(!receipt());
    if (mode.includes('覆盖') || mode==='取消恢复') assert.match(message(),/存档已变/);
    transfers++;
  }
  // 选完文件尚未读完就返回，再进同一份档也不能收到旧预览。
  openVault();
  const reading=choose();
  assert.equal(tap(vault.backRect),'back');
  openVault(false);
  await reading;
  tap(vault.confirmRect);
  assert.equal(vault.cachedRecords.runs,9);
  assert.equal(message(),'');
  noDownload();
  transfers++;

  // v1.8.0：首通和标题都可能连续选档。旧档、坏文件和同档的回调均不得更换新预览或覆盖反馈。
  const first={...original,runs:1,credits:15};
  const second={...original,runs:8,credits:230,levelProgress:{}};
  const archive=(records:typeof game.records)=>new File([JSON.stringify({app:'ember-swarm',records:{...records,version:3}})],'存档.json');
  const broken=()=>new File(['{'],'存档.json');
  const preview=()=>vault.pending?.records ?? null;
  for (const fromResult of [true,false]) {
    for (const [mode,older] of [
      ['预览后',archive(first)], ['确认后',archive(first)], ['旧档先读完',archive(first)],
      ['旧档损坏',broken()], ['旧档相同',archive(original)],
      ['同局数同余额',archive({...second,levelProgress:{l02:1}})],
    ] as const) {
      openVault(fromResult);
      const resumeOld=holdChoice(older);
      const resumeNew=holdChoice(archive(second));
      if (mode==='旧档先读完') {
        await resumeOld();
        assert.equal(preview(),null);
        assert.equal(message(),'');
      }
      await resumeNew();
      assert.deepEqual(preview(),second);
      if (mode!=='确认后' && mode!=='旧档先读完') await resumeOld();
      assert.deepEqual(preview(),second,mode+' 不得替换待确认档案');
      assert.equal(message(),'',mode+' 不得覆盖预览');
      tap(vault.confirmRect);
      if (mode==='确认后') await resumeOld();
      assert.equal(preview(),null);
      assert.match(message(),/已导入.*230/);
      for (const k of [key,backupKey]) assert.deepEqual(JSON.parse(saved.get(k)!),second);
      assert.deepEqual(JSON.parse(saved.get(key+'.pre-import')!),original);
      assert.deepEqual(vault.cachedRecords,second);
      noDownload();
      await holdExport()();
      assert.equal(files.length,1);
      await checkDownload(second);
      foundFile();
      choices++;
    }
    // 最新一次失败、同档或取消时，旧选择也不能再弹出。预览和取消不应终止正常导出。
    for (const [mode,newest,feedback] of [
      ['新档损坏',broken(),/导入失败/], ['新档相同',archive(original),/完全相同/],
      ['取消选档',null,/^$/], ['取消预览',archive(second),/已取消/],
      ['预览中导出完成',archive(second),/^$/],
    ] as const) {
      openVault(fromResult);
      const finishDownload=holdExport();
      const resumeOld=holdChoice(archive(first));
      const resumeMiddle=holdChoice(mode==='新档损坏'?archive(original):broken());
      await choose(newest);
      if (mode==='取消预览') tap(vault.cancelRect);
      await resumeMiddle();
      await resumeOld();
      assert.deepEqual(preview(),mode==='预览中导出完成'?second:null,mode);
      assert.match(message(),feedback);
      await finishDownload();
      assert.equal(files.length,1,mode+' 不应取消原档导出');
      await checkDownload(original);
      // v1.8.0：下载完成的回调也不能撤回或替换并行选中的预览。
      assert.deepEqual(preview(),mode==='预览中导出完成'?second:null,mode+' 下载完成后');
      foundFile();
      assert.equal(saved.has(key+'.pre-import'),false);
      choices++;
    }
  }
  // v1.8.0：点击核对或取文件内容时短暂换入另一页的进度，之后还原也不能下载错档。
  for (const switched of [1,2]) {
    openVault();
    const read=localStorage.getItem;
    let reads=0;
    localStorage.getItem=k=>k===key && ++reads===switched ? JSON.stringify({...original,bestTime:999}) : read(k);
    await holdExport()();
    noDownload();
    assert.match(message(),/存档已变/);
    transfers++;
  }
  // v1.8.0：主档连续两次禁读会让两次实时导出都取到同一份旧备档，不能用后者证明前者。
  for (const blocked of [[2],[2,3]]) {
    openVault();
    saved.set(key,JSON.stringify({...original,runs:8,credits:900}));
    saved.set(backupKey,JSON.stringify({...original,runs:5,credits:300}));
    assert.equal(vault.open('save'),'ready');
    tap();
    assert.deepEqual([vault.cachedRecords.runs,vault.cachedRecords.credits],[8,900]);
    const read=localStorage.getItem;
    let reads=0;
    localStorage.getItem=k=>{
      if (k===key && blocked.includes(++reads)) throw Error('主档禁读');
      return read(k);
    };
    await holdExport()();
    noDownload();
    assert.match(message(),/存档已变，未导出备份/);
    assert.doesNotMatch(message(),/已导出|已请求下载/);
    assert(!receipt());
    transfers++;
  }
  // v1.8.0：异常难度奖凭据会触发存档层的保守处理。不能只把画面记录传给导出绕过它。
  openVault(false);
  saved.set(key,JSON.stringify({...original,charRuns:{tier_l01_1:1.5}}));
  assert.equal(vault.open('save'),'ready');
  tap();
  assert.equal(vault.cachedRecords.charRuns.tier_l01_1,1);
  await holdExport()();
  noDownload();
  assert.match(message(),/存档已变，未导出备份/);
  transfers++;
  // v1.8.0：旧档的合法小数按存档层的文件规则规整，稳定的同一份档案仍能正常导出。
  openVault(false);
  saved.set(key,JSON.stringify({...original,version:3,bestKills:20.5}));
  assert.equal(vault.open(),'ready');
  tap();
  assert.equal(vault.cachedRecords.bestKills,20.5);
  await holdExport()();
  assert.equal(files.length,1);
  await checkDownload({...vault.cachedRecords,bestKills:20});
  foundFile();
  transfers++;

  // v1.8.0：同样的摘要错误在本机未换档时只留原文，不发可导入的回执。
  openVault();
  await holdExport()(true);
  assert.equal(files.length,1);
  assert.equal(JSON.parse(await files[0]!.text()).main,saved.get(key));
  assert.match(message(),/仅供留存.*不能导入/);
  assert(!receipt() && !saved.has(exported));

  // v1.8.0：回执、原操作、首通和改装入口共用一份触区表，逐个核对边界、画字和键盘顺序。
  const receiptSizes=[...sizes,[320,320]] as const;
  function receiptLayout(w:number,h:number) {
    labels.length=0;
    screen.draw(ctx,w,h);
    const text=labels.map(l=>l.text).join('|');
    const {actions,backup,workshop,next,found,dismiss,buttons}=screen['layout'](w,h);
    assert(found && dismiss);
    assert.deepEqual(buttons,[...actions,backup,workshop,next,found,dismiss].filter(Boolean));
    assert.match(text,/下载列表.*embersave-.*\.json.*导入备份.*我已找到文件.*返回战报/);
    assert.doesNotMatch(text,/…/);
    for (const r of buttons) {
      assert(r.h>=44 && r.w>=44 && r.x>=0 && r.y>=0 && r.x+r.w<=w && r.y+r.h<=h);
      for (const q of buttons) if (r!==q) assert.equal(area(r,q),0);
      assert(labels.some(l=>area(l,r)>0));
      for (const l of labels) if (area(l,r)) assert(area(l,r)>=l.w*l.h-1,JSON.stringify([w,h,r,l]));
    }
    for (const l of labels) {
      assert(l.x>=0 && l.x+l.w<=w && l.y>=0 && l.y+l.h<=h);
      for (const other of labels) if (l!==other) assert.equal(area(l,other),0,JSON.stringify([w,h,l,other]));
    }
    return text;
  }
  // v1.8.0：另一页回退后通第 3 关，导出的是本局的 1、3 关。保留所有恢复操作，关闭回执不等于文件已找到。
  for (const mode of ['连续','缺关','留存'] as const) {
    saved.clear();
    files.length=0;
    const records = structuredClone(base.submit.records);
    if (mode==='缺关') records.levelProgress.l03=1;
    if (mode==='留存') { records.base.F1=0; records.base.F2=1; }
    const s:RunSummary={...base,submit:{...base.submit,records,saved:false,status:'regressed'}};
    paint(s);
    const before=results.layout(390,844);
    await exportRun(before.actions[1]!);
    assert.equal(files.length,1);
    assert(!saved.has(exported));
    if (mode==='留存') {
      assert.match(currentText(),/仅供留存.*不能导入/);
      assert.doesNotMatch(currentText(),/我已找到文件/);
      continue;
    }
    await checkDownload(records);
    assert.deepEqual(results.layout(390,844).actions,before.actions);
    for (const [w,h] of receiptSizes) {
      const text=receiptLayout(w,h);
      assert.match(text,/下载列表.*embersave-.*\.json.*导入备份.*我已找到文件.*返回战报.*重试保存.*导出本局.*放弃保存并返回标题/);
      assert.equal(text.match(/第 2 关没有通关记录/g)?.length ?? 0,mode==='缺关'?1:0,text);
    }
    const dismiss=(results.layout(390,844) as ReturnType<typeof results.layout> & {dismiss:Rect}).dismiss;
    screen.update(1,inputAt(dismiss),390,844);
    assert(!saved.has(exported) && !s.submit.saved);
    assert.doesNotMatch(currentText(),/我已找到文件/);
    // v1.8.0：未保存时关闭回执也要保护连按，方向键只遍历剩下的恢复操作。
    assert.equal(screen.update(1,inputAt(undefined,'Enter'),390,844),null);
    assert.equal(screen['selected'],-1);
    screen.update(1,inputAt(undefined,mode==='连续'?'KeyW':'KeyA'),390,844);
    assert.equal(screen['selected'],before.actions.length-1);
  }
  // v1.8.0：仓库和未保存本局走同一标记。一次读回异常不能断言写失败，也不能删除已有标记。
  for (const entry of ['仓库','本局']) for (const retry of [false,true]) {
    openVault();
    if (entry==='仓库') {
      await holdExport()();
      tap();
    } else {
      paint({...base,submit:{...base.submit,saved:false,status:'failed'}});
      await exportRun(results.layout(390,844).actions[1]!);
    }
    assert.equal(files.length,1);
    assert(!saved.has(exported));
    await checkDownload(entry==='仓库'?vault.cachedRecords:base.submit.records);
    const confirm=()=>entry==='仓库' ? tap((vault as typeof vault & {foundRect:Rect}).foundRect)
      : screen.update(1,inputAt((results.layout(390,844) as ReturnType<typeof results.layout> & {found:Rect}).found),390,844);
    const read=localStorage.getItem;
    let refused=false;
    localStorage.getItem=k=>{
      if (k===exported && !refused && saved.get(k)==='1') { refused=true; throw Error('仅拒绝第一次读回'); }
      return read(k);
    };
    try { confirm(); } finally { localStorage.getItem=read; }
    assert(refused);
    assert.equal(saved.get(exported),'1');
    const notice=entry==='仓库'?message():currentText();
    assert.match(notice,/无法核实/);
    assert.doesNotMatch(notice,/仍会提醒|已关闭/);
    if (retry) {
      confirm();
      if (entry==='仓库') assert.match(message(),/已关闭/);
      else assert.doesNotMatch(currentText(),/我已找到文件/);
    }
    assert.equal(saved.get(exported),'1');
    assert.doesNotMatch(paint(base),/仓库 → 存档/);
    assert.equal(results.layout(390,844).backup,null);
  }
  // v1.8.0：实际结算先导出再重试。待选时仍锁住所有新去向，同余额换档不能沿用旧回执。
  const directions = ['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'];
  const cases = ['待选','换档','找到','返回'].flatMap(mode =>
    (mode==='找到'||mode==='返回' ? directions : ['']).map(direction=>({mode,direction})));
  for (const {mode,direction} of cases) {
    openVault();
    const rec={...original,levelProgress:{},base:{...original.base,F1:0}};
    const main=JSON.stringify(mode==='待选'?{...rec,evolutions:null,credits:rec.credits+1}:rec);
    saved.set(key,main);
    saved.set(backupKey,JSON.stringify(rec));
    saved.set('ember.baseTarget','F1');
    if (mode!=='待选') localStorage.setItem=()=>{throw Error('拒写');};
    const s=finish();
    storage();
    assert.equal(s.submit.status,mode==='待选'?'choice':'failed');
    paint({...s,dead:true,evacuated:false,characterId:'survivor',lastHurt:{kind:'zone',by:'封瓷祭主 · 解印超时'},
      fatalContext:{skillReady:true,healBlocked:false,farFrom:'封瓷祭主'},recipe:'余烬飞弹 5 级 · 余烬核心还差 1 级'});
    const pending=screen['layout'](390,844);
    await exportRun(pending.actions[1]!);
    await checkDownload(s.submit.records);
    const before=screen['layout'](390,844);
    assert(!before.next && !before.workshop && !before.backup);
    for (const [w,h] of receiptSizes) {
      const text=receiptLayout(w,h);
      assert.match(text,/解印超时.*靠近祭主.*震开虫群.*配方.*本局未保存/);
      if (mode==='待选') assert.match(text,/仓库 → 存档.*选进度.*只含备份/);
    }
    if (mode==='换档') saved.set(key,JSON.stringify({...rec,bestKills:rec.bestKills+1000}));
    press(before.actions[0]!);
    const after=screen['layout'](390,844);
    assert(!saved.has(exported));
    if (mode==='待选') {
      assert.equal(s.submit.status,'choice');
      assert(!after.next && !after.workshop && !after.backup);
      assert.deepEqual([saved.get(key),saved.get(backupKey),saved.get(key+'.corrupt')],[main,JSON.stringify(rec),undefined]);
      press(after.actions[2]!);
      press(after.actions[2]!);
    } else {
      assert(s.submit.saved && after.next && after.workshop && after.backup);
      if (mode==='换档') assert(!after.found && !after.dismiss);
      else {
        for (const [w,h] of receiptSizes) {
          assert.match(receiptLayout(w,h),/下一关已解锁.*解印超时.*震开虫群.*配方.*热机床.*我已找到文件.*仓库 → 存档/);
        }
        sendKey('ArrowLeft');
        if (mode==='找到') sendKey('ArrowLeft');
        sendKey('Enter');
        assert.equal(saved.get(exported),mode==='找到'?'1':undefined);
        assert.equal(!!results.layout(390,844).backup,mode==='返回');
        assert.doesNotMatch(currentText(),/我已找到文件/);
        // v1.8.0：两种关闭方式都会清焦点，连按不能重开，逆向从新的末项开始。
        sendKey('Enter');
        assert.equal(game.fsm.state,'gameover');
        assert.equal(screen['selected'],-1);
        const remaining=screen['layout'](390,844);
        assert.equal(remaining.buttons.at(-1),remaining.next);
        sendKey(direction);
        const reverse=direction==='ArrowLeft'||direction==='ArrowUp';
        assert.equal(screen['selected'],reverse?remaining.buttons.length-1:0,mode+direction);
        sendKey(reverse?'ArrowRight':'ArrowLeft');
        assert.equal(screen['selected'],reverse?0:remaining.buttons.length-1);
      }
      press(screen['layout'](390,844).next!);
      assert.equal(game.fsm.state,'level');
      sendKey('Escape');
    }
    assert.equal(game.fsm.state,'menu');
  }
  process.stdout.write('复核 3 仓库与本局写后一次拒读、直接首通和重试首通通过\n');
  process.stdout.write('SA1、SA2 首通提醒、本局连续与断档下载、仅供留存、待选保护、重试后回执与新入口 '+receiptSizes.length+' 种尺寸通过\n');
} finally {
  Object.assign(globalThis,{document:originalDocument});
  crypto.subtle.digest=digest;
  saved.clear();
  storage();
}

for (let i=0; i<16; i++) {
  const levelCleared=!!(i&8), evacuated=!!(i&4), dead=!!(i&2), source=!!(i&1);
  const s={ ...base,levelCleared,evacuated,dead,submit:{...base.submit,firstClear:levelCleared},
    lastHurt:source?{kind:'zone',by:'祭主的瓷印'}:null };
  const text=paint(s);
  const title=levelCleared?clear:'关主未清';
  const sub=evacuated?'撤离成功':!dead?'未撤离 · 未获撤离加成':levelCleared?fall:'中途倒下 · 未能撤离';
  assert.equal(colors.get(title),levelCleared?TOKENS.signal:TOKENS.alarm,text);
  assert.equal(colors.get(sub),evacuated?PALETTE.xp:dead?TOKENS.alarm:TOKENS.boneDim,text);
  assert.equal(text.includes('死因'),dead && !evacuated && source,text);
  assert.equal(text.includes('祭主的瓷印'),dead && !evacuated && source,text);
  if (dead && !evacuated && source) assert.match(text,/离开伤你的地面，绕到空地上再打/);
  assert.equal(text.includes('下一关'),levelCleared,text);
  assert.equal(text.includes('仓库 → 存档'),levelCleared,text);
  if (!evacuated) assert.doesNotMatch(text,/活着回来|撤离成功|交了班/);
}
for (const kind of ['bullet','blast','zone','contact','storm']) {
  const move=paint({...base,lastHurt:{kind,by:'剪颚'}});
  assert.match(move,/死因 · 剪颚/);
  assert.doesNotMatch(move,/剪颚贴身/);
  assert.match(paint({...base,lastHurt:{kind,by:''}}),/死因/);
}
assert.doesNotMatch(paint({...base,lastLevel:true}),/下一关/);
assert.match(paint({...base,lastLevel:true}),/已是最后一关/);
assert.match(paint({...base,evacuated:true,dead:false,damageTaken:0}),/没挨一下就交了班/);
saved.set(exported,'1');
assert.doesNotMatch(paint(base),/仓库/);
assert.equal(results.layout(390,844).backup,null);
saved.delete(exported);
storage(true);
assert.match(paint(base),/仓库 → 存档/);
storage();
for (const s of [{...base,submit:{...base.submit,firstClear:false}},{...base,levelCleared:false}]) {
  assert.doesNotMatch(paint(s),/仓库/);
  assert.equal(results.layout(390,844).backup,null);
}
assert.doesNotMatch(paint({...base,submit:{...base.submit,newAchievements:['firstEvac']}}),/活着回来/);
assert.match(paint({...base,submit:{...base.submit,newAchievements:['firstEvolution']}}),/武器进化/);
const weapons = ['missile_prime','g_chain_25','wolf','boomerang','g_missile_22'].map((id,i)=>({id,level:5-i,trial:i===4}));
const rich: RunSummary = { ...base, weapons, levelName:'铰冠帝蠊的王座', clearLine:'总闸合上了，二十五站全亮了。',
  kills:1285, bossesTotal:2, contract:{id:'armsMaster',done:true,bonus:100}, mutations:['darkNight','slowHands','frailBody'],
  submit:{...base.submit,bossesKilled:2,credits:1425, daily:100, guarantee:20, bossBonus:140, achievementCredits:760,
    creditsGained:1685, newAchievements:['firstRun','firstBoss','kills100','firstEvolution']} };
// v1.8.0：按下到松手之间，跨页改档或打开仓库时核对失败都走同一个撤回入口。
let withdrawals=0;
for (const [w,h] of [...sizes,[320,320],[640,425],[768,1024]] as const) {
  for (const count of [1,2,5]) for (const evacuated of [false,true]) {
    paint({...rich,evacuated,dead:!evacuated,weapons:weapons.slice(0,count)},w,h);
    const before=results.layout(w,h), oldButton=before.backup;
    assert.ok(oldButton);
    screen.update(0,inputAt(undefined,'ArrowRight'),w,h);
    screen.update(0,inputAt(undefined,'ArrowRight'),w,h);
    assert.equal(screen.update(0,inputAt(undefined,'Enter'),w,h),'save');
    screen.saveChanged();
    screen.saveChanged();
    const after=results.layout(w,h);
    assert.equal(after.backup,null);
    for (const b of [after.retry,after.exit]) {
      assert.equal(area(oldButton,b),0,w+'×'+h+' 原备份触区被占用');
      assert.ok(b.h>=44 && b.x>=0 && b.y>=0 && b.x+b.w<=w && b.y+b.h<=h);
    }
    for (const r of [oldButton,{...oldButton,y:oldButton.y+oldButton.h-4,h:4}]) {
      assert.equal(screen.update(0,inputAt(r),w,h),null);
    }
    assert.equal(screen.update(0,inputAt(undefined,'Enter'),w,h),null);
    assert.deepEqual([after.card,after.retry,after.exit],[before.card,before.retry,before.exit]);
    labels.length=0;
    screen.draw(ctx,w,h);
    const text=labels.map(l=>l.text).join('|');
    assert.match(text,/存档未确认/);
    assert.doesNotMatch(text,/仓库|下一关/);
    for (const l of labels) for (const o of labels) if (l!==o) assert.ok(area(l,o)<1,JSON.stringify([l,o]));
    withdrawals++;
  }
}
let cases=0, minH=Infinity;
for (const [w,h] of [...sizes,[320,320],[568,320],[360,600],[340,620],[600,340],[480,480],[768,1024],[375,375],[361,361],[600,390],[601,401],[640,320],[341,660],[412,659],[390,600],[375,599],[599,320]] as const) {
  for (const s of [rich,{...rich,evacuated:true,dead:false},{...rich,levelCleared:false,submit:{...rich.submit,firstClear:false}},
    {...rich,submit:{...rich.submit,saved:false,status:'failed' as const}}]) {
    const text=paint(s,w,h);
    const { card, retry, exit, backup }=results.layout(w,h);
    const inside=(r: Rect)=>assert.ok(r.x>=0 && r.y>=0 && r.x+r.w<=w+0.1 && r.y+r.h<=h+0.1,w+'×'+h+JSON.stringify(r));
    inside(card);
    if (!s.submit.saved) assert.match(text,/未保存/);
    else if (s.levelCleared) assert.ok(screen['layout'](w,h).next && text.includes('下一关已解锁'),text);
    else assert.match(text,/关卡 → 改装基地/);
    assert.match(text,/关主 2\/2（含副将）/);
    for (const part of ['对局 1,425','每日 100','保底 20','成就 760']) assert.ok(text.includes(part),text);
    if (!s.evacuated) assert.match(text,/死因 · 余烬虫贴身咬伤/);
    assert.equal(!!backup,!!s.submit.firstClear && s.submit.saved);
    if (backup) assert.ok(text.includes('仓库 → 存档'));
    const buttons=screen['layout'](w,h).buttons;
    for (const r of buttons) {
      inside(r);
      minH=Math.min(minH,r.h);
      assert.ok(r.h>=44 && r.w>=44);
      for (const q of buttons) if (r!==q) assert.equal(area(r,q),0);
      assert.ok(labels.some(l=>area(l,r)>0));
    }
    if (w<=320 || w>h) assert.equal(retry.y,exit.y);
    if (s.submit.saved) {
      assert.equal(screen.update(0,inputAt(retry),w,h),'retry');
      assert.equal(screen.update(0,inputAt(exit),w,h),s.levelCleared?'base':'menu');
    } else {
      assert.equal(buttons.length,3);
      assert.match(text,/重试保存.*导出本局.*放弃保存并返回标题/);
      assert.equal(screen.update(0,inputAt(buttons[2]),w,h),null);
      assert.equal(screen.update(0,inputAt(buttons[2]),w,h),'menu');
    }
    if (backup) assert.equal(screen.update(0,inputAt(backup),w,h),'save');
    for (const t of ['本局信用点','2,445','本局武器','箭雨风暴 5 级','环城烽台接焰链 4 级','烬狼 3 级','烬木回旋镖 2 级','税吏催缴飞签 1 级 试用']) assert.ok(text.includes(t),t+' '+text);
    if (w>=375 && h>=375) assert.match(text,/已计入对局.*基础 \+100/);
    for (const l of labels) {
      inside(l);
      assert.ok(l.h>=11,l.text);
      for (const b of buttons) if (area(l,b)>0) assert.ok(area(l,b)>=l.w*l.h-1,JSON.stringify([l,b]));
      for (const o of labels) if (l!==o) assert.ok(area(l,o)<1, w+'×'+h+JSON.stringify([l,o]));
    }
    cases++;
  }
}
// v1.8.0：五位、六位、长余额及目标的三条提示都带着死因、五把武器、五项入账和独立触区一起核对。
let bills=0;
const target='ember.baseTarget';
for (const [w,h] of [[320,568],[320,320],[361,361],[375,667],[844,390]] as const) {
  for (const [id,before,after,expected] of [
    ['',12345,12865,'入场 12,345|可用 12,865'],['',123456,123976,'入场 123,456|可用 123,976'],
    ['',123456789012,123456789532,'入场 123,456,789,012|可用 123,456,789,532'],
    ['F1',1234,1754,'热机床|信用点已够'],['F9',100,620,'遗物军械柜|还差 1,780'],['F9',3200,3720,'遗物军械柜|前置'],
  ] as const) for (const status of ['成功','失败','未确认']) {
    if (id) saved.set(target,id); else saved.delete(target);
    const s:RunSummary={...rich,submit:{...rich.submit,status:status==='失败'?'failed':'confirmed',saved:status!=='失败',balanceBefore:before,
      records:{...rich.submit.records,credits:after}}};
    let text=paint(s,w,h);
    if (status==='未确认') {
      screen.saveChanged();
      labels.length=0;
      screen.draw(ctx,w,h);
      text=labels.map(l=>l.text).join('|');
    }
    const {backup}=results.layout(w,h);
    const progress=status==='失败'?'本局备份余额|'+after.toLocaleString('en-US'):expected;
    for (const term of progress.split('|')) assert.ok(text.includes(term),term+' '+text);
    for (const term of ['死因 · 余烬虫贴身咬伤','税吏催缴飞签 1 级 试用','2,445','对局 1,425','成就 760']) assert.ok(text.includes(term),text);
    assert.equal(!!backup,status==='成功');
    if (status==='成功') assert.ok(screen['layout'](w,h).next && text.includes('下一关已解锁'),text);
    else assert.ok(text.includes(status==='失败'?'本局未保存，结果暂时留在本页':'存档未确认，勿清除数据'),text);
    const buttons=screen['layout'](w,h).buttons;
    for (const b of buttons) assert.ok(b.h>=44 && b.y>=0 && b.y+b.h<=h && b.x>=0 && b.x+b.w<=w);
    for (const l of labels) {
      assert.ok(l.h>=11 && l.x>=0 && l.y>=0 && l.x+l.w<=w && l.y+l.h<=h,l.text);
      for (const b of buttons) if (area(l,b)>0) assert.ok(area(l,b)>=l.w*l.h-1,JSON.stringify([l,b]));
      for (const o of labels) if (l!==o) assert.ok(area(l,o)<1,w+'×'+h+JSON.stringify([l,o]));
    }
    bills++;
  }
}
saved.delete(target);
// v1.8.0：同宽重画复用行，旋转后重排。切换下一局时旧账目不能遗留。
paint(rich,390,844);
const cached=screen['accountLines'];
assert.ok(cached);
screen.draw(ctx,390,844);
assert.equal(screen['accountLines'],cached);
screen.draw(ctx,320,320);
assert.notEqual(screen['accountLines'],cached);
assert.doesNotMatch(paint(base,320,320),/对局 1,425/);

screen.open(base);
assert.equal(screen.update(1,inputAt(undefined,'Enter'),390,844),'retry');
screen.update(0,inputAt(undefined,'ArrowRight'),390,844);
assert.equal(screen.update(0,inputAt(undefined,'Enter'),390,844),'base');
screen.update(0,inputAt(undefined,'ArrowDown'),390,844);
assert.equal(screen.update(0,inputAt(undefined,'Enter'),390,844),'save');
process.stdout.write('结算通过，16 种输入，'+cases+' 组布局，最小按钮 '+minH+'，'+bills+' 组账目，'+withdrawals+' 组触区撤回，'+transfers+' 组导入导出，'+choices+' 组连续选档，7 组读写及 7 组换档、仓库异常和返回通过\n');

// v1.8.0：在真实的伤害入口造出最后一击，推进顿帧和演出，必须由游戏自己提交并画出招式。
const { props, spawn, dt } = await import('./lib/combat-fixture');
type Battle = typeof world;
const shell = game as typeof game & {
  runCharacter: string;
  pause: import('../src/ui/PauseMenu').PauseMenu;
  base: import('../src/ui/BaseScreen').BaseScreen;
  levelScreen: import('../src/ui/LevelScreen').LevelScreen;
};
function begin(character = 'survivor') {
  storage();
  saved.clear();
  game.runLevel = 0;
  shell.runCharacter = character;
  assert.ok(game.departureReady());
  game.startRun();
  const w = game.world;
  w.time = 115;
  w.player.hp = 1;
  w.player.invuln = 0;
  w.player.mods = { ...w.player.mods, dodgeAdd: 0 };
  w.skill.state.cooldownLeft = 0;
  return w;
}
function settle(w: Battle, kind: string, by: string) {
  assert.ok(w.player.dead, by);
  assert.deepEqual(w.lastHurt, {kind,by});
  for (let i=0; i<180 && game.fsm.state==='playing'; i++) game.update(dt);
  assert.equal(game.fsm.state,'gameover');
  game.update(1);
  assert.deepEqual(results.summary.lastHurt,{kind,by});
  const text = currentText();
  assert.ok(text.includes('死因 · '+by),text);
  return text;
}
function contact(w: Battle) {
  w['rebuildGrid']();
  w['updateContactDamage']();
}
const deaths: [string,string,string,(w:Battle)=>void][] = [
  ['zone','经纬寡妇 · 线扣','快去碰白线头',w=>{
    w.weftLines.push({owner:spawn(w,'weaverwidow',200),x1:-80,y1:0,x2:80,y2:0,window:dt,life:2,hooked:false,freeEnd:0});
    props.updateWeftLines(w,dt);
  }],
  ['blast','骸甲 · 重击','看到地上的红圈',w=>{spawn(w,'bonefort'); w.bosses.update(4,w);}],
  ['bullet','雷冠 · 扇射','迎面有弹丸',w=>{spawn(w,'thorncrown'); w.bosses.update(3,w); w['updateEnemyProjectiles'](dt);}],
  ['contact','焰蛹','沿虫群外缘横走，贴身放爆发，放完拉开',w=>{spawn(w,'emberbrood'); contact(w);}],
  ['contact','裂角兽 · 冲锋','往两侧躲开冲锋',w=>{
    const e=spawn(w,'charger');
    e.dashPhase='windup';
    e.dashTimer=dt;
    e.update(dt,100,0);
    e.dashTimer=dt;
    e.update(dt,100,0);
    assert.equal(e.dashPhase,'idle');
    contact(w);
  }],
  ['zone','秤腹仲裁者 · 步税','踩「免」字',w=>{
    w.duty={owner:spawn(w,'scalearbiter',220),left:dt,walked:221,allow:220,lastX:0,lastY:0};
    props.updateDuty(w,dt);
  }],
  ['zone','铰冠帝蠊 · 剪颚','守住轴心或跑出颚尖',w=>{
    w.jaws.push({owner:spawn(w,'jawemperor',100),cx:-40,cy:0,len:98,axis:0,spread:0,spread0:1,t:0.49,hit:false,state:1});
    props.updateJaws(w,dt);
  }],
  ['zone','百叶圣甲 · 曝光','靠近圣甲',w=>{
    w.exposure={owner:spawn(w,'louverbeetle',900),angle:0,t:1.5,tick:0.75,left:1};
    spawn(w,'embergod');
    props.updateExposure(w,dt);
  }],
  ['zone','封瓷祭主 · 解印超时','靠近祭主',w=>{
    w.sealPuzzle={owner:spawn(w,'sealpriest',900),order:[0],progress:0,left:dt};
    props.updateSeals(w,dt);
  }],
  ['zone','封瓷祭主 · 踩错印','按顺序踩印，踩对了就能解开',w=>{
    const owner=spawn(w,'sealpriest',100);
    w.sealPuzzle={owner,order:[0],progress:0,left:1};
    w.sealSpots.push({owner,x:0,y:0,glyph:1,on:false});
    props.updateSeals(w,dt);
  }],
];
for (const [kind,by,hint,hit] of deaths) {
  const w=begin();
  hit(w);
  const text=settle(w,kind,by);
  assert.ok(text.includes(hint),text);
  assert.ok(!paint({...results.summary,lastHurt:{kind:'storm',by}}).includes(hint));
}
for (const x of [250,251]) {
  const w=begin();
  w.stormGate={owner:spawn(w,'keyduchess',x),innerRadius:125,outerRadius:250,side:0,angle:0,width:1,t:dt};
  props.updateStormGates(w,dt);
  assert.equal(w.stormGate,null);
  assert.equal(settle(w,'zone','环钥女爵 · 环门错侧').includes('靠近女爵'),x>250);
}
for (const mode of ['蓄力','停摆','眩晕']) {
  const w=begin(), e=spawn(w,'charger');
  e.dashPhase=mode==='蓄力'?'windup':'dash';
  e.dashTimer=dt;
  if (mode==='眩晕') e.stun=1;
  e.update(dt,100,0);
  if (mode==='停摆') w['updateEnemies'](0,dt);
  contact(w);
  assert.doesNotMatch(settle(w,'contact','裂角兽'),/躲开冲锋/);
}

import { PASSIVE_DEFS } from '../src/systems/Passives';
// v1.8.0：放过技能才中招、封印刚结束、烬环先结算、演出期间读数变化，都用死亡那一刻。
const { applyReward, REWARD_BY_ID, weaponDefOf, EVOLUTIONS, CHARACTERS, CATALOG_MAP } = await import('./lib/hud');
// v1.8.0：只回放首关幸存者接触焰蛹时能用的爆发，演出中的解封和冷却变化不算。
for (const mode of ['就绪','斥候','封印','冷却','其他关']) {
  const w = begin(mode==='斥候' ? 'scout' : 'survivor');
  if (mode==='其他关') w.levelIndex=1;
  if (mode==='封印') applyReward(REWARD_BY_ID.get('Q3')!,w);
  if (mode==='冷却') w.skill.state.cooldownLeft=dt;
  spawn(w,'emberbrood');
  contact(w);
  w.skill.state.cooldownLeft=mode==='就绪' ? 5 : 0;
  w.rewards.pact=null;
  const text = settle(w,'contact','焰蛹');
  const burst = '沿虫群外缘横走，贴身放爆发，放完拉开';
  const retreat = '别贴着焰蛹，离开虫卵，给自己留条退路';
  for (const ink of [text,paint(results.summary,320,568)]) {
    assert.equal(ink.includes(burst),mode==='就绪',mode+' '+ink);
    assert.equal(ink.includes(retreat),mode!=='就绪',mode+' '+ink);
  }
  if (mode==='就绪') {
    const s = results.summary;
    assert.ok(paint({...s,fatalContext:undefined}).includes(retreat));
    assert.ok(paint({...s,levelId:undefined}).includes(retreat));
    assert.ok(!paint({...s,evacuated:true}).includes(burst));
    assert.ok(!paint({...s,lastHurt:{kind:'bullet',by:'焰蛹'}}).includes(burst));
  }
}
for (const mode of ['就绪','已放','封印','冷却','禁疗']) {
  const w=begin(mode==='禁疗'?'vampire':'survivor');
  if (mode==='已放') assert.ok(w.skill.cast(w));
  if (mode==='封印') applyReward(REWARD_BY_ID.get('Q3')!,w);
  if (mode==='冷却') w.skill.state.cooldownLeft=dt;
  if (mode==='禁疗') w.player.healBlocked=true;
  w.burnPlayer(1000);
  w.skill.state.cooldownLeft=mode==='就绪'?5:0;
  w.rewards.pact=null;
  w.player.healBlocked=false;
  game.endRun(w);
  const s=results.summary;
  assert.equal(paint(s).includes('按 Q 或空格，震开虫群'),mode==='就绪');
  assert.doesNotMatch(paint(s),/打虫回血/);
  assert.doesNotMatch(paint({...s,evacuated:true}),/被围时/);
}
const possible=new Set(['nova','blink','fortify','freeze','heal','slowTime','vanish','dash','frenzy','shield','reflect']);
for (const ch of CHARACTERS) {
  const s={...base,characterId:ch.id,fatalContext:{skillReady:true,healBlocked:false}};
  const text=paint(s);
  assert.equal(text.includes('按 Q 或空格'),possible.has(ch.skill.kind),ch.id);
  if (ch.id==='scout') assert.match(text,/闪到前方/);
  const touch=Object.assign(inputAt(),{isTouch:true});
  screen.update(1,touch,390,844);
  assert.equal(currentText().includes('按右下圆钮'),possible.has(ch.skill.kind),ch.id);
  assert.doesNotMatch(paint({...s,fatalContext:undefined}),/按 Q/);
}

// v1.8.0：实际装备进简报。单件、单级、齐料待进化、已进化、放逐、试用和完全无关。
function recipe(ids: string[], setup?: (w: Battle)=>void) {
  const w=begin();
  w.weapons.length=0;
  for (const id of ids) w.addWeapon(id);
  setup?.(w);
  w.evacuated=true;
  game.endRun(w);
  const text=paint(results.summary);
  assert.ok((text.match(/配方 · /g)??[]).length<=1,text);
  return labels.find(l=>l.text.startsWith('配方 · '))?.text??'';
}
for (const [a,b] of [['orbit','boomerang'],['frost','flamethrower'],['grenade','nova'],['thorns','wolf'],['missile','arc']] as const) {
  for (const [have,missing] of [[a,b],[b,a]] as const) {
    assert.equal(recipe([have]),'配方 · '+weaponDefOf(have).name+' · 还差'+weaponDefOf(missing).name);
  }
  assert.ok(!recipe([a,b]).includes('还差'+weaponDefOf(b).name));
}
for (const evo of EVOLUTIONS) {
  const passive = PASSIVE_DEFS[evo.passive].name;
  const equip=(w: Battle) => {
    w.weapons[0]!.level=5;
    w.player.passiveLevels[evo.passive]=evo.passiveLevel-1;
  };
  assert.ok(recipe([evo.from],equip).includes(passive+'还差 1 级'));
  assert.match(recipe([evo.from],w=>{equip(w); w.player.upgradePassive(evo.passive);}),/还差进化卡/);
  assert.doesNotMatch(recipe([evo.from],w=>{equip(w); w.banished.add('evolve:'+evo.to);}),/核心|之靴/);
  assert.ok(recipe([evo.to]).includes(weaponDefOf(evo.to).name));
  assert.equal(recipe([evo.from],w=>{w.trialWeapon={id:evo.from,left:1};}),'');
}
assert.match(recipe(['g_chain_25']), /冷却晶簇 0\/2 级/);
assert.match(recipe(['missile','orbit'],w=>{
  w.weapons[0]!.level=5;
  w.weapons[1]!.level=4;
  w.player.passiveLevels.swiftboots=3;
}),/环绕刃还差 1 级/);

// v1.8.0：只计产生效果的事件。第一条在冷却时第二条仍有机会，击中多只也只加一次。
const build=begin();
build.addWeapon('arc');
build.addWeapon('flamethrower');
build.addWeapon('frost');
const links=build.links;
const victim=spawn(build,'charger',70);
// v1.8.0：让第二只在串灯的命中范围外，仍在旧城霓虹的折射范围内。
const second=spawn(build,'charger',155);
build['rebuildGrid']();
const fire=(on: Parameters<typeof links.fire>[0],enemy:typeof victim|null,elapsed=dt)=>{
  links.fire(on,enemy,70,0);
  links.update(elapsed,build);
};
const counts=()=>links.active.map(l=>links.effectCount(l.def.id));
assert.deepEqual(counts(),[0,0,0]);
victim.dead=true;
fire('pierceSecond',victim);
assert.deepEqual(counts(),[0,0,0]);
victim.dead=false;
fire('pierceSecond',victim);
assert.deepEqual(counts(),[1,0,0]);
// v1.8.0：首个活目标已生效，再排一次同帧事件核对冷却。
fire('pierceSecond',victim);
fire('beamFocus',victim);
fire('beamFocus',victim);
assert.deepEqual(counts(),[1,1,1]);
assert.ok(second.hp<second.maxHp && victim.chillTime>0);
for (const id of ['P03','P10','P29']) build.rewards.owned.add(id);
build.rewards.usedLethal=true;
const {pause}=shell;
for (const [width,height] of [[390,844],[320,568],[844,390],[320,320]] as const) {
  pause.open(true);
  const drawn=new Set<string>();
  const draw=()=>{
    labels.length=0;
    pause.draw(ctx,build,width,height);
    const view=pause['buildRect'];
    for (const l of labels) if (l.y>=view.y+pause['scroll'] && l.y+l.h<=view.y+pause['scroll']+view.h) drawn.add(l.text);
    const buttons=pause['menu'].getRects();
    assert.ok(view.h>0 && view.y+view.h<=pause['motionRect'].y);
    for(const b of buttons) assert.ok(b.h*pause.k>=44 && b.y>=view.y+view.h && (b.y+b.h)*pause.k<=height);
    assert.ok(labels.some(l=>l.text==='继续游戏') && labels.some(l=>l.text==='返回标题'));
  };
  draw();
  for(let y=0;y<pause['maxScroll']+16;y+=16) {
    pause['scroll']=Math.min(y,pause['maxScroll']);
    draw();
  }
  for(const name of ['蜂蜡保险','分针匣','替身工牌 · 已用掉','串灯 · 生效 1 次','旧城霓虹 · 生效 1 次','末站检票 · 生效 1 次','霜火','弹幕']) {
    assert.ok(drawn.has(name),width+' '+name);
  }
  assert.ok([...drawn].some(t=>t.includes('全武器伤害 +15%')));
}
links.refresh(['arc','missile_prime','flamethrower','frost']);
assert.equal(links.effectCount('stringLights'),1);
build.refreshSynergies();
links.refresh(['thorns','orbit']);
build.player.invuln=1;
fire('shieldAbsorb',null);
assert.equal(links.effectCount('satellite'),0);
build.player.invuln=0;
fire('shieldAbsorb',null,6);
assert.equal(links.effectCount('satellite'),1);
links.refresh(['grenade','thorns']);
fire('pushedIntoZone',victim);
assert.equal(links.effectCount('stepHere'),1);
// v1.8.0：空目标仍可掉经验，减速没有延长、禁疗和满血则没有新效果。
const bolt=(mod:'execute'|'lifesteal')=>[...CATALOG_MAP.values()].find(c=>c.archetype==='bolt' && c.modifiers.includes(mod))!.id;
links.refresh(['boomerang',bolt('execute')]);
const gems=build.gems.length;
fire('returnHit',null);
assert.equal(build.gems.length,gems+1);
assert.equal(links.effectCount('receipt'),1);
links.refresh(['boomerang','frost']);
second.chillTime=0;
fire('bladeChill',second);
fire('bladeChill',second,4);
assert.equal(links.effectCount('frostSign'),1);
links.refresh(['wolf',bolt('lifesteal')]);
build.player.healBlocked=true;
fire('summonFifth',null);
build.player.healBlocked=false;
build.player.hp=build.player.maxHp;
fire('summonFifth',null,9);
assert.equal(links.effectCount('mech'),0);
build.player.hp-=5;
fire('summonFifth',null,9);
assert.equal(links.effectCount('mech'),1);
game.endRun(build);
assert.equal(begin().links.effectCount('satellite'),0);
game.endRun(game.world);

// v1.8.0：三种入口、技能、最长机关名、五把武器、长余额、难度奖和恢复动作一起出现。
let combinations=0;
for (const [w,h] of [...sizes,[320,320],[320,460],[361,460],[375,500],[375,375],[390,600],[341,600],[361,600],
  [599,320],[600,320],[600,365],[610,380],[667,390],[390,720]] as const) {
  for (const id of ['','T8','F1']) for (const state of ['正常','未确认','拒写','撤离','末关','未清']) {
    if (id) saved.set(target,id); else saved.delete(target);
    const s: RunSummary={...rich, characterId:'survivor', lastHurt:{kind:'zone',by:'封瓷祭主 · 解印超时'},
      dead:state!=='撤离', evacuated:state==='撤离', lastLevel:state==='末关', levelCleared:state!=='未清',
      fatalContext:{skillReady:true,healBlocked:false,farFrom:'封瓷祭主'}, recipe:'余烬飞弹 5 级 · 余烬核心还差 1 级',
      submit:{...rich.submit, saved:state!=='拒写', status:state==='拒写'?'failed':'confirmed', tierDeferred:true,
        balanceBefore:123456789012,records:{...rich.submit.records,credits:123456789532}}};
    paint(s,w,h);
    if (state==='未确认') screen.saveChanged();
    labels.length=0;
    screen.draw(ctx,w,h);
    const text=labels.map(l=>l.text).join('');
    const layout=screen['layout'](w,h);
    const context=w+'×'+h+' '+id+' '+state+' '+text;
    assert.ok(!text.includes('…'),context);
    assert.ok(text.includes(s.recipe!) && text.includes('钱包放不下难度奖，腾出空位再过本档可领'),context);
    if (s.dead) for (const term of ['封瓷祭主 · 解印超时','靠近祭主，按顺序踩印','按 Q 或空格，震开虫群']) assert.ok(text.includes(term),context);
    assert.equal(!!layout.next,['正常','撤离'].includes(state),context);
    assert.equal(!!layout.workshop, !['未确认','拒写'].includes(state) && (!!id || state==='未清'),context);
    if (layout.workshop) assert.ok(labels.some(l=>l.text.includes(id==='F1'?'热机床':id?'热插拔':'改装基地') && area(l,layout.workshop!)>0),context);
    if (layout.next) assert.ok(labels.some(l=>l.text.includes('下一关已解锁') && area(l,layout.next!)>0),context);
    for(const b of layout.buttons){
      assert.ok(b.h>=44 && b.w>=44 && b.x>=0 && b.y>=0 && b.x+b.w<=w && b.y+b.h<=h,context);
      for(const q of layout.buttons) if (b!==q) assert.equal(area(b,q),0,context);
      for(const l of labels) if(area(l,b)) assert.ok(area(l,b)>=l.w*l.h-1,JSON.stringify([l,b,context]));
    }
    for (const [i,l] of labels.entries()) {
      assert.ok(l.x>=0 && l.y>=0 && l.x+l.w<=w && l.y+l.h<=h && l.h>=11,context);
      for (const other of labels.slice(i+1)) assert.ok(area(l,other)<1,JSON.stringify([l,other,context]));
    }
    combinations++;
  }
}

// v1.8.0：真实派发、重读验锁、下次打开不沿用旧焦点。换档与禁读不能误跳到旧目标。
function sendKey(code:string) {
  const pressed=game.input.pressedAny;
  game.input.pressedAny=inputAt(undefined,code).pressedAny;
  try { game.update(1); } finally { game.input.pressedAny=pressed; }
}
for(const path of ['next','workshop','跨分支','无目标','换档','禁读','备档','不足']) for(const keyboard of [false,true]) {
  const w=begin();
  const goal=path==='无目标'?'':path==='不足'||path==='跨分支'?'T8':'F1';
  if (path==='跨分支') w.rewards.pactCredits=3600;
  if(goal) saved.set(target,goal);
  if (path==='next'||path==='换档'||path==='备档') w.bossesKilled=w.level.bosses.length;
  w.burnPlayer(1000);
  game.endRun(w);
  game.update(1);
  const rec=results.summary.submit.records;
  const layout=screen['layout'](390,844);
  if (path==='不足') {
    assert.equal(layout.workshop,null);
    continue;
  }
  if (path==='禁读') storage(true);
  if (path==='换档') saved.set(key,JSON.stringify({...rec,levelProgress:{}}));
  if (path==='备档') saved.set(key,'{');
  const r=layout.next??layout.workshop;
  assert.ok(r);
  if (keyboard) {
    for(let i=0;i<layout.buttons.indexOf(r);i++) sendKey('ArrowRight');
    sendKey('Enter');
  } else press(r);
  if (path==='换档'||path==='禁读') {
    assert.equal(game.fsm.state,'gameover');
    assert.ok(!screen['layout'](390,844).next && !screen['layout'](390,844).workshop);
    assert.equal(game.world,w);
    press(r);
    assert.equal(game.fsm.state,'gameover');
    continue;
  }
  assert.ok(!game.world);
  if (layout.next) {
    assert.equal(game.fsm.state,'level');
    assert.equal(shell.levelScreen['selected'],1);
  } else {
    assert.equal(game.fsm.state,'base');
    game.update(1);
    shell.base.draw(ctx,320,568,game.records);
    if (goal) assert.equal(shell.base['nodes']()[shell.base['focus']]!.id,goal);
    if (path==='跨分支') {
      assert.equal(shell.base['drawnRows'].get('T8'),'locked');
      assert.equal(game.records.base.T8,0);
    }
    assert.equal(game.records.credits,rec.credits);
  }
  sendKey('Escape');
  assert.equal(game.fsm.state,'menu');
  assert.equal(game.records.runs,1);
}
process.stdout.write(`简报通过，${deaths.length+2} 组真实招式，3 组普通接触，20 种技能，7 条配方，4 种暂停尺寸，${combinations} 组组合，16 组按键与点击\n`);
