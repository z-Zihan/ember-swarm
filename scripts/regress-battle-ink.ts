// v1.8.0：实画检查从画布底层取全部前景，包括正式异变、连杀和以后增加的内容。
import assert from 'node:assert/strict';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import type { Input } from '../src/systems/Input';
import { activeSkillTutorial, groundWarnings, coversGround, project, renderer, HUD, ctx, labels, paths, run, saved, skillButtonRect, spawn, widgets } from './lib/hud';
import { collisions, recordHud } from './lib/hudInk';

let seed = 812;
Math.random = () => ((seed = Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const ids = ['swiftHorde','denseHorde','sprinters'];
const touches = [[120,94,120,94],[115,178,115,178],[170,199,225,199],[42,180,42,180]] as const;
// v1.8.0：与 main.ts 同步触屏模式。否则假画布会在紧凑卡片上凭空多画两枚键盘提示。
widgets.setKeyHintsDeviceTouch(true);
let taught = 0, letters = 0, folded = 0;
let count = 0, cards = 0, mutations = 0, calls = 0, loaded = 0, hidden = 0;
// v1.8.0：在同一个顶栏里复现遮挡。只移动原标签的实画记录，保留采集器分配的归属。
function checkOwnership(hud: InstanceType<typeof HUD>, frame: ReturnType<typeof recordHud>, ...args: Parameters<typeof hud.draw>) {
  const [, , w, h] = args;
  const badge = frame.find(r => r.mark === '字连杀 1123')!;
  const bar = frame.find(r => r.mark === 'fillRect' && r.h === 6 && r.y === 19)!;
  assert.ok(badge && bar && frame.some(r => r.mark === 'fill圆角' && r.group === badge.group));
  const moved = frame.map(r => r.group === badge.group ? { ...r, x: r.x + bar.x + 8 - badge.x } : r);
  assert.ok(collisions(moved, w, h).some(s => s.includes(badge.mark) && s.includes('fillRect')), '连杀移进分段血条未检出');

  // 触屏按真实入口隐藏键帽，另画一帧键盘模式，核实键帽底板、描边、文字与按钮的正常叠绘。
  assert.ok(!frame.some(r => r.mark === '字Enter'));
  widgets.setKeyHintsDeviceTouch(false);
  try {
    const keyboard = recordHud(hud, args[0], args[1], w, h, 0);
    assert.ok(keyboard.some(r => r.mark === '字Enter'));
    assert.deepEqual(collisions(keyboard, w, h), []);
  } finally { widgets.setKeyHintsDeviceTouch(true); }

  // 同一矩形从内外两层落笔，都必须撞到生命数字及其投影。重复画相同标签也应视作两个控件。
  const original = hud['drawNarrowHud'];
  const outer = hud['drawInner'];
  const cover = (c: CanvasRenderingContext2D) => {
    c.save();
    c.fillRect(197, 16, 50, 14);
    c.restore();
  };
  const probe = () => collisions(recordHud(hud, ...args), w, h);
  try {
    hud['drawNarrowHud'] = function (...a) { original.apply(this, a); cover(a[0]); };
    const inside = probe();
    hud['drawNarrowHud'] = original;
    hud['drawInner'] = function (...a) { outer.apply(this, a); cover(a[0]); };
    const outside = probe();
    for (const errors of [inside, outside]) {
      assert.equal(errors.length, 2, '顶栏内外同一遮挡应同时检出正文与投影');
      assert.ok(errors.every(s => s.includes('字HP ') && s.includes('fillRect 197,16,50,14')));
    }
    hud['drawInner'] = outer;
    hud['drawNarrowHud'] = function (...a) {
      original.apply(this, a);
      for (let i = 0; i < 2; i++) widgets.drawTag(a[0], '重复', 10, 250, { size: 12 });
      a[0].save();
      for (let i = 0; i < 2; i++) a[0].fillRect(5, 120, 10, 10);
      a[0].restore();
    };
    const duplicates = probe();
    assert.ok(duplicates.some(s => /字重复.*字重复/.test(s)), '两次绘制的同名标签被合并');
    assert.ok(duplicates.some(s => /fillRect 5,120,10,10.*fillRect 5,120,10,10/.test(s)), '同一次保存内的矩形被合并');
  } finally {
    hud['drawNarrowHud'] = original;
    hud['drawInner'] = outer;
  }
}
for (const [w,h] of [[320,320],[320,340],[375,320],[390,844],[667,375],[844,390]] as const)
for (const level of [15,20,25]) for (const n of [2,0,1,3]) {
  // v1.8.0：先走未解码的矢量回退，再让画笔实际收到带柔光的图像。
  if (level===25 && n===2 && w===320 && h===320) {
    Object.assign(globalThis,{ Image: class { complete=true; naturalWidth=128; naturalHeight=128; } });
  }
  saved.delete('ember.skillTut');
  const world = run(level-1,'survivor',ids.slice(0,n),{...emptyBaseLevels(),F9:1}), hud = new HUD();
  world.viewZoom = Math.max(0.55,Math.min(w/720,h/720,1));
  world.spawner.update=()=>{};
  world.weapons[0]!.update=()=>{};
  const p=world.player;
  p.x=70; p.invuln=300; world['updatePickups'](1/60);
  world.time=120; p.x=1750; world.storm.update(0.4,world);
  activeSkillTutorial(hud,world);
  const advance=(steps:number)=>{for(let i=0;i<steps;i++) world.update(1/60,{x:0,y:0});};
  const a=spawn(world,0,1050);
  if(level===15) a.hp=a.maxHp/2;
  advance(level===20?150:level===25?70:0);
  const b=spawn(world,1,2490);
  advance(level===20?65:2);
  a.x=w>800?900:1050; b.x=w>800?2600:2490; a.y=b.y=p.y=0; p.x=1750;
  world.skill.state.cooldownLeft=0; world.camera.snap(p.x,p.y); world.camera.clearShake();
  world.kills=world.combo=1123; world.comboTimer=1;
  const orders=level===15?['踩印顺序：'+world.sealPuzzle!.order.map(g=>'点杠叉'[g]).join(' → ')]
    :['少走几步，踩「免」字消掉步数',level===20?'灯亮时站到板影里':'守住轴心或跑出颚尖'];
  for(const card of [true,false]) {
    if(!card) assert.ok(world.resolveArmory(world.armoryOffer!,true));
    for (const [ox,oy,x,y] of touches) {
      const input={isTouch:true,joystick:{ox,oy,x,y}} as Input;
      const check=(evac:boolean, blocked=false, noSpace=false)=>{
        labels.length=paths.length=0;
        const ink=recordHud(hud,ctx,world,w,h,1/60,false,input);
        const tag=[w,h,level,n,card,ox,oy,x,y,evac,blocked,noSpace].join('/');
        const errors=collisions(ink,w,h);
        assert.equal(errors.length,0,tag+' '+errors.slice(0,6).join('\n'));
        // 面板标题不能取得整块衬底的豁免，否则同面板内的独立图形会遮住它。
        for (const r of ink) if (r.mark.startsWith('字')) assert.notEqual(r.group,r.panel,tag+' '+r.mark);
        if (w===390 && level===15 && n===2 && card && ox===120 && !evac) {
          checkOwnership(hud,ink,ctx,world,w,h,0,false,input);
        }
        // 正向检查保证提前返回或漏掉控件也会失败。这些名字不参与碰撞对象的选择。
        const text=ink.filter(a=>a.mark.startsWith('字')).map(a=>a.mark.slice(1)).join('');
        for(const s of [...orders,'安全区','立即撤入安全区','距安全区','可用',...(w>800?['85m']:['70m','74m']),'还剩 2 位','100%',
          ...evac?['撤离进度','175m']:[]]) assert.ok(text.includes(s),tag+' '+s+' '+text);
        assert.ok(text.includes('HP ') || text.includes('/ 100'),tag);
        assert.match(text,/\d\d:\d\d/);
        assert.equal(text.includes('军械柜'),card&&!blocked,tag);
        assert.equal(!!hud.armory.box,card&&!blocked,tag);
        if (card&&!blocked) { assert.ok(text.includes('不换')&&hud.armory.accept&&hud.armory.decline); cards++; }
        if (blocked) assert.ok(world.armoryOffer&&!hud.armory.accept&&!hud.armory.decline);
        assert.ok(ink.some(r=>r.mark==='stroke圆16' && r.x+r.w/2===x && r.y+r.h/2===y),tag);
        assert.ok(ink.some(r=>r.group.endsWith('暂停')&&r.w===44),tag);
        // v1.8.0：极小屏的圈边、印字和剪颚会堵住教学行。控件、指令与进度照查，有空则须完整教学。
        const bubble=ink.filter(r=>r.group.endsWith('教学'));
        if (h>340 || (level===15 && ox===120 && !evac)) assert.ok(bubble.length,tag);
        if (evac) {
          assert.ok(text.includes('进度暂停') && text.includes('0 / 10s'),tag);
          const plate=ink.find(r=>r.group.startsWith('drawEvacProgress') && r.mark==='fillRect');
          assert.ok(plate && ink.some(r=>r.group.startsWith('drawEvacProgress') && r.mark==='strokeRect'),tag);
          if (plate.h===34) {
            folded++;
            for (const r of ink.filter(i=>i.group.startsWith('drawEvacProgress') && i.mark.startsWith('字'))) {
              assert.ok(r.x>=plate.x && r.y>=plate.y && r.x+r.w<=plate.x+plate.w && r.y+r.h<=plate.y+plate.h,tag);
            }
          }
        }
        assert.equal(text.includes('按右下圆钮'),!!bubble.length,tag);
        assert.equal(text.includes('震开虫群'),!!bubble.length,tag);
        if (bubble.length) {
          const zones=groundWarnings(world,w,h);
          assert.ok(bubble.some(r=>r.h===32),tag);
          for (const r of bubble) assert.ok(!zones.some(z=>coversGround(r,z)),tag+' '+r.mark);
          taught++;
        }
        // 世界层在虫群上方重描印字，独立按圆到气泡实画的最短距离检查，防止漏收集。
        const marks=[...world.sealSpots,...world.mintSeals.filter(s=>!s.used)];
        assert.ok(marks.length,tag);
        const layer=renderer(world.viewZoom);
        const rx=w/2/world.viewZoom, ry=h/2/world.viewZoom;
        Object.assign(layer,{viewL:world.camera.x-rx,viewR:world.camera.x+rx,viewT:world.camera.y-ry,viewB:world.camera.y+ry});
        labels.length=0;
        layer['drawWarningEdges'](world,[]);
        for (const m of marks) {
          const letter='glyph' in m ? '点杠叉'[m.glyph] : '免';
          assert.ok(labels.some(l=>l.text===letter && Math.abs(l.x+l.w/2-m.x)<0.01 && Math.abs(l.y+l.h/2-m.y)<0.01),tag);
          const {x,y}=project(world,m,w,h,world.viewZoom);
          // 主角和手指位置由玩家决定，不能移动。其余前景不得遮字，普通教学要避开整个圈。
          for (const r of ink) {
            if (r.group==='主角' || r.group.endsWith('摇杆')) continue;
            const radius=r.group.endsWith('教学') ? ('glyph' in m ? 22 : 20)*world.viewZoom : 8;
            assert.ok(Math.hypot(Math.max(0,r.x-x,x-r.x-r.w),Math.max(0,r.y-y,y-r.y-r.h))>=radius,
              tag+' 盖印 '+letter+' '+r.group+' '+r.mark);
          }
          letters++;
        }
        const skill=skillButtonRect(w,h);
        for (const r of ink.filter(t=>t.group.endsWith('技能'))) {
          if (r.mark==='drawImage') loaded++;
          assert.ok(r.x>=skill.x && r.y>=skill.y && r.x+r.w<=skill.x+skill.w && r.y+r.h<=skill.y+skill.h,tag+JSON.stringify(r));
        }
        const markers=ink.filter(r=>r.mark==='fill圆13');
        assert.equal(markers.length,evac?3:2,tag);
        for (const r of markers.slice(0,2)) {
          const group=ink.filter(t=>t.group===r.group);
          assert.ok(group.some(t=>t.mark==='stroke'&&t.w>=20)&&group.some(t=>t.mark==='fill'&&t.w>=8),tag);
        }
        const icons=ink.filter(r=>r.mark==='fillRect' && r.w===(w<640?20:22) && r.h===r.w);
        assert.equal(icons.length,noSpace?0:n,tag);
        assert.equal(new Set(icons.map(r=>r.group)).size,icons.length,tag);
        if (!n || noSpace) assert.ok(!text.includes('异变'),tag);
        else if (w===390 || n===2&&!evac) assert.ok(text.includes('异变'),tag);
        if (noSpace) hidden++;
        if (icons.length) mutations++;
        calls+=ink.length; count++;
      };
      check(false);
      if(n===2) {
        assert.ok(world.deployEvac(0,0)); world.evac!.age=7;
        check(true);
        if (card&&ox===120) {
          // 封锁次要项的全部候选，原卡及全部必须项仍要画出。再封锁卡位，核对无虚假触区且可恢复。
          const badge=hud['drawMutations'];
          hud['drawMutations']=function(...args) {
            args[6].push({x:0,y:0,w,h});
            badge.apply(this,args);
          };
          try {check(true,false,true);} finally {hud['drawMutations']=badge;}
          const layout=hud.armory.layout;
          hud.armory.layout=()=>null;
          try {check(true,true);} finally {hud.armory.layout=layout;}
          check(true);
        }
        world.evac=null;
      }
    }
  }
}
assert.ok(loaded>0 && loaded<count);
assert.equal(count,774);
assert.ok(taught>0 && taught<count && folded>0);
process.stdout.write('教学实画 '+taught+' 帧、受阻 '+(count-taught)+' 帧、折行进度 '+folded+' 帧、核对印字 '+letters+' 次\n');
process.stdout.write('战斗实画 '+count+' 帧、'+calls+' 个矩形，军械柜 '+cards+' 帧、异变图标 '+mutations+' 帧、异变全部卡位受阻 '+hidden+' 帧、技能贴图 '+loaded+' 帧，越界与跨组件相交 0\n');
