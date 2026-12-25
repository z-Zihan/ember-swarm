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
  assert.equal(text.includes('选下一关'),confirmed,mode);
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
  let task: Promise<unknown> | undefined;
  screen['downloadBackup'] = id => task = download.call(screen, id);
  try { click(); } finally { screen['downloadBackup'] = download; }
  assert.ok(task, '未开始导出');
  return task;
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
const files: Array<Pick<Blob,'text'>>=[];
const original={...game.records,runs:9,credits:1370,levelProgress:{l01:1}};
let onDownload: (()=>void) | undefined;
function tap(r?: Rect, code?: string) {
  return vault.update(0.3,inputAt(r,code),390,844);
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
        assert.ok(blob);
        files.push(blob);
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
  return async (fail=false)=>{
    release(fail);
    if (fail) await assert.rejects(task,/摘要失败/);
    else await task;
    await new Promise(resolve=>setImmediate(resolve));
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
      assert.match(message(),/已导出备份/);
      assert.equal(saved.get(exported),'1');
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
    assert.doesNotMatch(message(),/已导出/);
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
      assert.equal(saved.get(exported),'1');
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
      assert.equal(saved.get(exported),'1');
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
    assert.doesNotMatch(message(),/已导出/);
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
  assert.equal(saved.get(exported),'1');
  transfers++;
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
    screen.update(0,inputAt(undefined,'ArrowUp'),w,h);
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
    else assert.match(text,/标题 → 关卡 → /);
    assert.match(text,/关主 2\/2（含副将）/);
    for (const part of ['对局 1,425','每日 100','保底 20','成就 760']) assert.ok(text.includes(part),text);
    if (!s.evacuated) assert.match(text,/死因 · 余烬虫贴身咬伤/);
    assert.equal(!!backup,!!s.submit.firstClear && s.submit.saved);
    if (backup) assert.ok(text.includes('仓库 → 存档'));
    const buttons=[...results.layout(w,h).actions,...(backup?[backup]:[])];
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
    if (status==='成功') assert.match(text,/标题 → 关卡 → 选下一关/);
    else assert.ok(text.includes(status==='失败'?'本局未保存，结果暂时留在本页':'存档未确认，勿清除数据'),text);
    const buttons=[...results.layout(w,h).actions,...(backup?[backup]:[])];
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
