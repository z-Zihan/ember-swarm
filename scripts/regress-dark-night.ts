// v1.8.0：同一世界点在普通视野内、黑潮视野外，必须与画布变换、暗角、屏外判定一起切换。
import assert from 'node:assert/strict';
import { withSeed } from './lib/controls';
import { assertWolfDrawn, game, resize, seededLevelUp } from './lib/shell';
import type { Rect } from '../src/ui/widgets';
import { activeSkillTutorial, skillBubble, area, skillButtonRect, pauseButtonRect, ctx, labels, paths, sizes, spawn, run, HUD, paint } from './lib/hud';

const r=game.renderer;
const scales: number[]=[];
const radii: number[]=[];
const radial=ctx.createRadialGradient;
ctx.createRadialGradient=(...args)=>{
  if (args[0]===args[3] && args[1]===args[4] && args[5]>100 && args[5]<200) radii.push(args[5]);
  return radial(...args);
};
const scale=ctx.scale;
ctx.scale=(x,y)=>{scales.push(x); scale(x,y);};
const near=(a:number,b:number)=>Math.abs(a-b)<1e-6;
const text=()=>labels.filter(l=>l.alpha>0).map(l=>l.text).join('|');
function draw() {
  scales.length=paths.length=labels.length=0;
  game.draw(0.25);
  return text();
}
const masks = () => paths.filter(p=>p.op==='drawImage' && p.args.length===5 && p.args[3]===r.width && p.args[4]===r.height);
let count=0;
for (const [w,h] of [...sizes,[320,320],[568,320]] as const) {
  resize(w,h);
  const base=Math.max(0.55,Math.min(w/720,h/720,1));
  let mask;
  for (const night of [false,true,false]) {
    game.runMutations=night?['darkNight']:[];
    game.startRun();
    const world=game.world;
    const z=base*(night?1.15:1);
    world.time=20;
    world.camera.snap(0.4,0.6);
    world.camera.offsetX=3.1;
    world.camera.offsetY=-4.8;
    const dx=w*0.47/base;
    const boss=spawn(world,0,dx,1);
    boss.age=6;
    world.banner=null;
    world.storm.nextShrinkIn=5;
    const shown=draw();
    const dist=Math.round(dx/10)+'m';
    assert.equal(shown.split('|').includes(dist),night,w+' '+shown);
    assert.ok(near(world.viewZoom,z) && near(r.zoom,z) && near(r.background.zoomHint,z));
    assert.ok(near(world.viewW,w/z) && near(world.viewH,h/z));
    assert.ok(near(r.worldW,world.viewW) && near(r.worldH,world.viewH));
    assert.ok(near(scales[0]!,z), '实际画布缩放不一致');
    assert.ok(paths.some(p=>p.op==='translate' && p.args[0]===Math.round(w/2+3.1) && p.args[1]===Math.round(h/2-4.8)));
    assert.ok(masks().length);
    const image=masks().at(-1)!.args[0];
    if (!mask) mask=image;
    else {
      assert.notEqual(image,mask);
      const k=256/Math.max(w,h);
      assert.ok(near(radii.at(-1)!,Math.hypot(Math.round(w*k),Math.round(h*k))/2/(night?1.15:1)));
      mask=image;
    }
    assert.doesNotMatch(shown,/BOSS|尸潮/);
    assert.match(shown,/安全区将缩/);
    if (w>=1000) {
      assert.match(shown,/虫潮/);
      assert.ok(labels.some(l=>l.text==='关主'));
    }
    // 烬环用同一取整顺序，不能漏掉镜头追赶与震屏。
    world.storm.radius=100;
    world.player.x=25;
    draw();
    assert.ok(paths.some(p=>p.op==='translate' && near(p.args[0]!,Math.round(w/2+3.1)+100*z) && near(p.args[1]!,Math.round(h/2-4.8)-z)));
    assert.match(text(),/烬环内安全/);
    world.player.dead=true;
    game.endRun(world);
    count++;
  }
}
// v1.8.0：普通和黑潮开局、贴边、水平和斜向、震屏与镜头追赶。核对实际箭头和底板，不能只查文字。
let hints=0;
for (const [w,h] of [...sizes,[320,320],[568,320]] as const) for (const night of [false,true]) {
  const field=run(4,'survivor',night?['darkNight']:[]);
  field.skill.state.cooldownLeft=0;
  field.announce('避难所呼叫','开局先打小虫，攒经验升级','#fff',4);
  field.banner!.time=2;
  for (const crowded of [false,true]) {
    if (crowded) {
      spawn(field,0,1800,0).age=10;
      spawn(field,1,2100,0).age=10;
      field.storm.radius=2800;
      field.deployEvac(-1500,0);
      field.evac!.age=8;
      field.announce('挑战','到手了，接着走','#fff',5);
      field.banner!.time=1;
    }
    for (const [x,y] of [[500,11],[500,0],[-500,-11],[0,-500],[0,500],[0,0],[351,350]] as const) {
      for (const near of [false,true]) {
        field.time=near?20:3;
        field.player.x=x;field.player.y=y;
        field.storm.radius=near?Math.hypot(x,y)+6:2800;
        field.camera.snap(x-(near?18:0),y);
        field.camera.offsetX=near?3.1:0;field.camera.offsetY=near?-4.8:0;
        // v1.8.0：撤离时不再首播，仍要覆盖在读教学与烬环箭头的挤压。
        const hud=new HUD();
        if (crowded) activeSkillTutorial(hud,field);
        const shown=paint(hud,field,w,h);
        const z=Math.max(0.55,Math.min(w/720,h/720,1))*(night?1.15:1);
        assert.ok(Math.abs(z-field.viewZoom)<1e-6);
        const cx=Math.round(w/2+field.camera.offsetX)+(x-Math.round(field.camera.x))*z;
        const cy=Math.round(h/2+field.camera.offsetY)+(y-Math.round(field.camera.y))*z;
        const guard=Math.ceil(32*z+3);
        const hero={x:cx-guard,y:cy-guard,w:guard*2,h:guard*2};
        const skill=skillButtonRect(w,h);
        const tip=labels.find(l=>l.text.includes('按右下圆钮'));
        const bubble=tip && skillBubble();
        if (tip) assert.ok(bubble && area(bubble,tip)>=tip.w*tip.h-0.01);
        const blocks=[hero,skill,pauseButtonRect(w,h),...(bubble?[bubble]:[])];
        for (const [i,path] of paths.entries()) {
          if (path.op==='fillRect' && path.args[3]!>22 && (path.args[3]===36 || paths[i+1]?.args[2]===3)) {
            const [bx,by,bw,bh]=path.args;
            blocks.push({x:bx!,y:by!,w:bw!,h:bh!});
          }
          if (path.op==='translate' && paths[i+2]?.op==='arc' && paths[i+2]?.args[2]===13) {
            blocks.push({x:path.args[0]!-13,y:path.args[1]!-13,w:26,h:26});
          }
        }
        const tag=[w,h,night,crowded,x,y,near].join('/');
        if (crowded) {
          assert.match(shown,/撤离进度/);
          assert.match(shown,/100%/);
          if (!near) assert.ok(tip,tag);
          assert.equal(blocks.filter(b=>b.w===26).length,3,tag);
          blocks.push(...labels.filter(l=>/\dm$|还剩|100%/.test(l.text)));
        }
        function safe(rect: Rect) {
          assert.ok(rect.x>=0 && rect.y>=0 && rect.x+rect.w<=w && rect.y+rect.h<=h,tag);
          for (const other of blocks) assert.equal(area(rect,other),0,tag+' '+JSON.stringify([rect,other]));
        }
        const plate=paths.find(p=>p.op==='fillRect' && p.args[3]===22 && p.args[2]!>45);
        if (plate) {
          const [bx,by,bw,bh]=plate.args;
          safe({x:bx!,y:by!,w:bw!,h:bh!});
          blocks.push({x:bx!,y:by!,w:bw!,h:bh!});
        }
        if (!crowded && h>=520) assert.ok(plate && shown.includes('烬环内安全'),tag);
        const i=paths.findIndex((p,j)=>p.op==='translate' && paths[j+4]?.op==='lineTo' && paths[j+4]?.args[0]===-10);
        assert.ok(i>=0,'方向丢失 '+tag);
        const [ax,ay]=paths[i]!.args;
        const angle=paths[i+1]!.args[0]!;
        assert.ok(Math.cos(angle-Math.atan2(y,x))>0.9999,tag);
        if (!crowded && h>=520 && near) assert.ok((ax!-cx)*Math.cos(angle)+(ay!-cy)*Math.sin(angle)>0,tag);
        safe({x:ax!-5*Math.cos(angle)-7.1,y:ay!-5*Math.sin(angle)-7.1,w:14.2,h:14.2});
        hints++;
      }
    }
  }
}

// v1.8.0：强制长短句及中央箭头位置全部失败。方向仍在预留带内，主角与既有占位保持完整。
{
  const field=run();
  field.time=3;
  const hero={x:139,y:139,w:42,h:42};
  const full={x:0,y:104,w:320,h:216};
  paths.length=0;
  const plate=new HUD()['drawStormHint'](ctx,field,320,320,hero,null,[full]);
  assert.equal(plate,null);
  const arrow=paths.find(p=>p.op==='translate');
  assert.ok(arrow);
  const [x,y]=arrow.args;
  const bounds={x:x!-10,y:y!-5,w:10,h:10};
  assert.ok(bounds.x>=0 && x!<=320 && bounds.y>=34 && y!+5<=50);
  assert.equal(area(hero,bounds)+area(full,bounds),0);
}

// v1.8.0：换人、进出信标与安全区，提示明确指向当前目标。
const scout=run(0,'scout',['darkNight']);
const hud=new HUD();
scout.deployEvac(0,-1200);
assert.match(paint(hud,scout,1280,800),/斥候.*撤离信标/);
assert.match(paint(hud,scout),/进绿圈守信标/);
scout.evac!.age=8;
// v1.8.0：内核由击破播报接续撤离口令，单独部署信标不再同时设置广播。
scout.announce('避难所 · 撤离频道','进绿圈守信标','#fff',6);
scout.banner!.time=2;
assert.doesNotMatch(paint(hud,scout),/进绿圈守信标|撤离通道/);
scout.evac!.inside=true;
assert.match(paint(hud,scout),/正在守信标/);
scout.storm.warn=1;
assert.match(paint(hud,scout),/烬环外灼烧 · 立即撤入安全区/);
scout.player.dead=true;
assert.doesNotMatch(paint(hud,scout),/进绿圈|正在守信标/);
// v1.8.0：旋转后技能在模拟前看到新视野。暂停、升级与结算底图也要在旋转当帧重画。
game.runMutations=['darkNight'];
// v1.8.0：固定开局赠品和第一关升级牌，转屏后必须实际画出烬狼。
withSeed(1,()=>game.startRun());
const world=game.world;
let atCast=0;
world.skill.cast=()=>{atCast=world.viewZoom;return false;};
resize(1280,800);
game.input.pressedAny=(...codes)=>codes.includes('KeyQ');
world.hitstop=0.1;
let now=100;
game.frame(now);
assert.equal(atCast,1.15);
game.input.pressedAny=()=>false;
for (const state of ['paused','levelup','gameover'] as const) {
  if (state==='paused') game.openPause();
  if (state==='levelup') { world.player.pendingLevelUps=1; seededLevelUp(2037,()=>game.update(1/60)); }
  if (state==='gameover') { world.player.dead=true;game.endRun(world); }
  assert.equal(game.fsm.state,state);
  draw();
  resize(390,844);
  scales.length=0;
  const frame=()=>game.frame(now+=16);
  if (state==='levelup') assertWolfDrawn(frame);
  else frame();
  assert.ok(scales.some(s=>near(s,0.55*1.15)) && near(world.viewW,390/(0.55*1.15)),state);
  draw();
  assert.ok(!scales.some(s=>near(s,0.55*1.15)));
  // v1.8.0：逻辑尺寸不变时调高、调低像素密度都要重拍，下一帧才可复用。
  const frozen=game as typeof game & { snapshot: HTMLCanvasElement };
  for (const [width,height] of [[390,844],[844,390]] as const) {
    resize(width,height);
    draw();
    for (const dpr of [2,1]) {
      const old=frozen.snapshot;
      Object.assign(window,{devicePixelRatio:dpr});
      resize(width,height);
      draw();
      const snap=frozen.snapshot;
      assert.deepEqual([r.width,r.height],[width,height]);
      assert.deepEqual([r.canvas.width,r.canvas.height],[width*dpr,height*dpr]);
      assert.deepEqual([snap.width,snap.height],[r.canvas.width,r.canvas.height],state);
      assert.notEqual(snap,old);
      draw();
      assert.equal(frozen.snapshot,snap);
      assert.ok(paths.some(p=>p.op==='drawImage' && Object.is(p.args[0],snap)));
    }
  }
  if (state!=='gameover') {
    world.player.pendingLevelUps=0;
    game.fsm.go('playing');
    resize(1280,800);
    game.frame(now+=16);
  }
}
process.stdout.write('黑潮通过，'+count+' 组视野与标记，'+hints+' 组边界避让，技能前同步及 3 种冻结底图通过\n');
