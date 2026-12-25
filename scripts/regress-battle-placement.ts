// v1.8.0：独立拼出一套可行解，再从画笔核对实画。不能用界面返回的「放不下」作为跳过依据。
import assert from 'node:assert/strict';
import { emptyBaseLevels } from '../src/systems/BaseTree';
import type { Rect } from '../src/ui/widgets';
import { HUD, area, ctx, labels, paint, paths, pauseButtonRect, run, saved, skillButtonRect, spawn, widgets } from './lib/hud';

let seed=1125;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const touches = [
  [120,94,120,94], [170,199,225,199], [158,217,158,217], [110,220,155,220],
  [165,214,214,206], [125,106,99,124], [96,155,62,185], [130,239,166,224],
] as const;
function witness(w:number,h:number,knob:Rect,lines:string[],card:boolean) {
  // 与产品代码无关的离散候选。上方保留整行血量和时间，底部留足两行关主条。
  const fixed:Rect[]=[knob,skillButtonRect(w,h),pauseButtonRect(w,h),
    {x:0,y:0,w:w-60,h:31},{x:0,y:h-78,w:w-92,h:52},
    {x:Math.round(w/2)-21,y:Math.round(h/2)-21,w:42,h:42}];
  const options:Rect[][]=[];
  const row=(width:number,height:number,xs:number[],ys:number[])=>xs.flatMap(x=>ys.map(y=>({x,y,w:width,h:height})));
  if (card) options.push(row(244,44,[6,14],[32]));
  else options.push(row(w-20,21,[10],[55]));
  widgets.setFontScale(0.9,11);
  const width=(s:string,size:number)=>Math.ceil(widgets.measureText(ctx,s,{size,weight:700}));
  // 警报按最长两位数距离留位。教学完整分两行，导航保留双冠、箭头和三位数距离。
  const alert=width('出圈！立即撤入安全区',12)+width('距安全区 99m·每秒烬烧4%生命',12)+10;
  options.push(row(alert,18,[(w-alert)/2],[77,84,92,102,112,118,121,145]));
  const tip=width('被围时按右下圆钮',14)+32;
  options.push(row(tip,32,[w-tip-6,6,w-tip-42,54],[h-136,h-130,h-170,136,182,201,208]));
  const orders:Rect[]=[];
  for(const max of [218,158,119,96]) {
    const body=lines.flatMap(line=>widgets.wrapText(ctx,line,max,14,700));
    const rw=Math.max(...body.map(s=>width(s,14)))+12,rh=body.length*14;
    orders.push(...row(rw,rh,[6,52,104,w-rw-6,w-88-rw],[h-78-rh,182,134,144,157,184,200,212]));
  }
  widgets.setFontScale(1);
  options.push(orders);
  for(let i=0;i<2;i++) options.push(row(46,45,[1,w-47,48,w-94,92,w-138],[96,120,134,139,145,158,185,194,h-145]));
  function search(i:number):boolean {
    if(i===options.length) return true;
    for(const box of options[i]!) {
      if(box.x<0||box.y<0||box.x+box.w>w||box.y+box.h>h||fixed.some(r=>area(r,box)>0)) continue;
      fixed.push(box);
      if(search(i+1)) return true;
      fixed.pop();
    }
    return false;
  }
  return fixed.every((r,i)=>fixed.slice(i+1).every(b=>!area(r,b))) && search(0);
}

let verified=0, dense=0;
for(const level of [15,20,25]) for(const [w,h] of [[320,320],[320,350],[375,320],[390,844],[667,375]] as const) {
  saved.delete('ember.skillTut');
  const world=run(level-1,'survivor',[],{...emptyBaseLevels(),F9:1}), hud=new HUD();
  world.spawner.update=()=>{};
  world.weapons[0]!.update=()=>{};
  world.player.x=70; world.player.invuln=300; world['updatePickups'](1/60);
  world.time=120; world.player.x=1750; world.storm.update(0.4,world);
  const a=spawn(world,0,1050);
  const advance=(n:number)=>{for(let i=0;i<n;i++) world.update(1/60,{x:0,y:0});};
  if(level===15) a.hp=a.maxHp/2;
  advance(level===20?150:level===25?70:0);
  const b=spawn(world,1,2490);
  advance(level===20?65:2);
  a.x=1050; b.x=2490; a.y=b.y=world.player.y=0; world.player.x=1750;
  world.skill.state.cooldownLeft=0; world.camera.snap(1750,0); world.camera.clearShake();
  const lines=level===15?['踩印顺序：'+world.sealPuzzle!.order.map(g=>'点杠叉'[g]).join(' → ')]
    :['少走几步，踩「免」字消掉步数',level===20?'灯亮时站到板影里':'守住轴心或跑出颚尖'];
  for(const card of [true,false]) {
    if(!card) assert.ok(world.resolveArmory(world.armoryOffer!,true));
    for(const [ox,oy,x,y] of touches) {
      const tag=[level,w,h,card,ox,oy,x,y].join('/');
      const knob={x:x-17,y:y-17,w:34,h:34};
      assert.ok(witness(w,h,knob,lines,card),'独立求解未找到布局 '+tag);
      const text=paint(hud,world,w,h,{ox,oy,x,y}).replaceAll('|','');
      const label=(pattern:RegExp)=>{
        const value=labels.findLast(l=>l.alpha>0&&pattern.test(l.text));
        assert.ok(value,tag+' 缺少 '+pattern+' '+text);
        return value;
      };
      const top=labels.filter(l=>l.alpha>0&&/^(LV |HP |安全区|合约|击杀 |\d\d:\d\d)/.test(l.text));
      const alert=labels.filter(l=>l.alpha>0&&/立即撤入安全区|距安全区/.test(l.text));
      label(/立即撤入安全区/);label(/距安全区/);label(/\d\d:\d\d/);label(/^安全区/);
      for(const line of top) for(const warning of alert) assert.equal(area(line,warning),0,'顶栏叠警报 '+tag);
      assert.equal(!!hud.armory.box,card,'卡片 '+tag);
      const tip=label(/按右下圆钮/);
      // 从圆角底板的右上、右下、左下三条曲线取边界，避免拿文字反推教学留白。
      // v1.8.0：二次曲线调用的前两个参数是控制点坐标。
      const corner=paths.findLastIndex((v,i)=>v.op==='quadraticCurveTo' && paths[i+4]?.op==='quadraticCurveTo'
        && paths[i+4]!.args[1]!-v.args[1]! === 32 && v.args[0]!-paths[i+4]!.args[0]!>100);
      assert.ok(corner>=0,tag);
      const [right,topY]=paths[corner]!.args;
      const left=paths[corner+4]!.args[0]!;
      const bubble={x:left,y:topY!,w:right!-left,h:32};
      assert.ok(area(bubble,tip)>=tip.w*tip.h-0.01,tag);
      assert.equal(area(bubble,knob),0,'教学盖住摇杆 '+tag);
      const panel=paths.find((v,i)=>v.op==='fillRect' && v.args[2]!>40 && v.args[3]!>=14 && paths[i+1]?.args[2]===3
        && paths[i+1]?.op==='fillRect' && paths[i+1]?.args[0]===v.args[0]);
      assert.ok(panel,tag);
      const [rx,ry,rw,rh]=panel.args as [number,number,number,number];
      const plate={x:rx,y:ry,w:rw,h:rh};
      const body=labels.filter(l=>l.alpha>0&&area(l,plate)>0);
      for(const line of lines) assert.ok(body.map(l=>l.text).join('').includes(line),tag+' '+text);
      const starts=paths.filter((v,i)=>v.op==='translate'&&paths[i+2]?.op==='arc'&&paths[i+2]?.args[2]===13);
      assert.ok(starts.length>=2,tag);
      for(const start of starts.slice(0,2)) {
        const i=paths.indexOf(start);
        assert.ok(paths.slice(i,i+16).some(p=>p.op==='lineTo'&&p.args[0]===0&&p.args[1]===-8),tag+' 缺少关主皇冠');
      }
      const crowns=starts.slice(0,2).map((start,i)=>{
        const [cx,cy]=start.args as [number,number];
        const distance=label(i?/^74m$/:/^70m$/);
        // 水平箭头向外伸至 22，底盘半径 13，距离包括阴影。
        const left=Math.min(cx-(i?13:22),distance.x), right=Math.max(cx+(i?22:13),distance.x+distance.w);
        return {x:left,y:cy-13,w:right-left,h:distance.y+distance.h+1-(cy-13)};
      });
      const groups:Rect[][]=[top,alert,[bubble,tip,label(/震开虫群/)], [knob], [plate,...body],
        [skillButtonRect(w,h)], [pauseButtonRect(w,h)], [label(/还剩/),label(/^100%$/)],
        [{x:Math.round(w/2)-21,y:Math.round(h/2)-21,w:42,h:42}],...crowns.map(r=>[r])];
      if(card) groups.push([hud.armory.box!,label(/军械柜/),label(/^换$/),label(/^不换$/)]);
      for(const [i,group] of groups.entries()) for(const r of group) {
        assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=w+0.01&&r.y+r.h<=h+0.01,tag+JSON.stringify(r));
        for(const other of groups.slice(i+1).flat()) assert.ok(area(r,other)<0.01,tag+JSON.stringify([r,other]));
      }
      verified++;
    }
    // v1.8.0：强制旧局的提前信标，三枚标记、第二行合约、真实拖动和关主数字一起检查。
    // 另封锁全部卡位，仍须保留其余所有必须项，不得生成悬空按钮或丢掉预览。
    if (w===320) {
      assert.ok(world.deployEvac(0,0));
      world.evac!.age=7;
      const hint=hud['drawStormHint'].bind(hud), layout=hud.armory.layout.bind(hud.armory);
      let drawn:Rect[]=[];
      hud['drawStormHint']=(...args)=>{
        drawn=args[6].filter((r):r is Rect=>!!r);
        return hint(...args);
      };
      for(const [ox,oy,x,y] of [...touches,[126,86,120,106],[155,108,190,96],[139,70,181,42],[90,269,118,269]]) {
        const joy={ox,oy,x,y};
        const tag=[level,w,h,card,ox,oy,x,y].join('/');
        const verify=(blocked:boolean)=>{
          drawn=[];
          const text=paint(hud,world,w,h,joy).replaceAll('|','');
          const areas=[...drawn,skillButtonRect(w,h),pauseButtonRect(w,h)];
          assert.equal(!!hud.armory.box,card&&!blocked,tag);
          if(blocked) assert.ok(!hud.armory.accept&&!hud.armory.decline&&world.armoryOffer,tag);
          for(const s of [...lines,'立即撤入安全区','按右下圆钮','撤离进度','70m','74m','175m','100%','还剩 2 位']) {
            assert.ok(text.includes(s),tag+' '+s+' '+text);
          }
          assert.ok(drawn.length>=(card&&!blocked?9:8),tag);
          assert.ok(drawn.some(r=>r.x===x-17&&r.y===y-17&&r.w===34&&r.h===34),tag);
          for(const [i,r] of areas.entries()) {
            assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=w+0.01&&r.y+r.h<=h+0.01,tag);
            for(const other of areas.slice(i+1)) assert.ok(area(r,other)<0.01,tag+JSON.stringify([r,other]));
            for(const l of labels.filter(line=>/^(LV |HP |安全区|合约|击杀 |\d\d:\d\d|还剩|100%)/.test(line.text))) {
              assert.ok(area(r,l)<0.01,tag+JSON.stringify([r,l]));
            }
          }
          dense++;
        };
        verify(false);
        if(card && x===120 && y===94) {
          hud.armory.layout=()=>null;
          verify(true);
          hud.armory.layout=layout;
          verify(false);
        }
      }
      world.evac=null;
      hud['drawStormHint']=hint;
    }
  }
}
process.stdout.write('独立求解与实画几何 '+verified+' 帧、额外信标与卡位受阻 '+dense+' 帧通过，含按下、拖动与换装前后\n');
