// v1.8.0：在画布出口收集整帧，供断言脚本和浏览器共用。没有登记的画法也要参与相交检查。
import type { HUD } from '../../src/ui/HUD';
import type { Rect } from '../../src/ui/widgets';

type Ink = Rect & { group: string; mark: string; panel?: string };
type Stroke = Ink & { save: number; path: number };
type Point = [number, number];
function bounds(points: Point[], pad = 0): Rect {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}
function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

export function recordHud(hud: HUD, ...args: Parameters<HUD['draw']>): Ink[] {
  const [ctx, world, w, h] = args;
  const ink: Ink[] = [];
  let id = 0;
  // v1.8.0：绘制入口只限定解析范围。每一笔默认独立，只有控件本身的连续绘制步骤才能合组。
  const entry = (name: string) => ({ name, key: name + ++id, strokes: [] as Stroke[] });
  let owner = entry('画布');
  const scope = <T>(name: string, draw: () => T) => {
    const old = owner;
    owner = entry(name);
    try { return draw(); } finally { owner = old; }
  };
  function instrument<T extends object>(target: T): T {
    return new Proxy(target, {
      get(obj, key, self) {
        const value = Reflect.get(obj, key, self);
        if (key === 'armory') return instrument(value as HUD['armory']);
        if (typeof key !== 'string' || typeof value !== 'function' || key === 'drawInner' || key === 'drawSignalBars') return value;
        if ((key === 'draw' && obj === hud) || (!key.startsWith('draw') && key !== 'clock')) return value;
        return (...a: unknown[]) => scope(key === 'draw' ? '军械柜' : key, () => {
          const result = value.apply(self, a);
          if (!result?.paint) return result;
          const paint = result.paint.bind(result);
          return { ...result, paint: (...p: unknown[]) => scope(key, () => paint(...p)) };
        });
      },
    });
  }

  // 从 CSS 坐标开始，记录平移、旋转、缩放、裁剪。每个未归组的独立画笔操作也有自己的编号。
  let state = { x: 0, y: 0, a: 1, b: 0, c: 0, d: 1, line: 1, save: 0, root: 0, clip: null as Rect | null };
  const stack: (typeof state)[] = [];
  const point = (x: number, y: number): Point =>
    [state.x + x * state.a + y * state.c, state.y + x * state.b + y * state.d];
  const rect = (x: number, y: number, dx: number, dy: number) =>
    [point(x, y), point(x + dx, y), point(x, y + dy), point(x + dx, y + dy)];
  let path: Point[] = [], shape = '', pathId = 0;
  const put = (mark: string, box: Rect, path = -1) => {
    const r = state.clip ? intersect(box, state.clip) : box;
    if (ctx.globalAlpha <= 0 || r.w <= 0 || r.h <= 0) return;
    const { name, key, strokes } = owner;
    const prev = strokes.at(-1), first = strokes[0];
    const text = mark.startsWith('字');
    const line = mark.startsWith('stroke');
    const rounded = mark === 'fill圆角';
    const boxFill = mark === 'fillRect';
    const pen: Stroke = { ...r, group: key + '/' + ++id, mark, save: state.save, path };

    // drawText 的投影和正文共用一次保存。drawTag 的圆角底板之后紧接一行文字。
    // 仅字面相同、位置相同或同一次 save 都不足以认定为同一控件。
    const shadow = text && prev?.mark === mark && state.save !== 0 && prev.save === state.save
      && prev.x === r.x && Math.abs(prev.y - r.y - 1) < 0.001;
    const caption = text && prev?.mark === 'fill圆角' && prev.save !== 0 && state.save !== 0 && prev.save !== state.save;
    const outline = prev && path >= 0 && prev.mark.startsWith('stroke') !== line && (prev.path === path
      || (mark === 'stroke圆角' && prev.mark === 'fill圆角' && prev.save === state.save));
    if (prev && (shadow || caption || outline)) pen.group = prev.group;

    // 矩形的内描边与原框一致。分段血条逐槽收底色、延迟层和实血，槽间不共享编号。
    if (prev && prev.save === state.save && (prev.mark === 'fillRect' || prev.mark === 'strokeRect')
      && r.x === prev.x && r.y === prev.y && r.h === prev.h) {
      const segment = (name === 'drawNarrowHud' && r.h === 6) || (name === 'drawVitals' && r.h === 5);
      const track = segment || name === 'drawChallenge' || name === 'drawIntensityMeter';
      if ((mark === 'strokeRect' && prev.mark === 'fillRect' && Math.abs(r.w - prev.w) < 0.001)
        || (track && !state.save && boxFill && r.w <= prev.w + 0.001)) pen.group = prev.group;
    }
    // 槽底、填充、描边、竖刻度组成一条进度条。刻度和填充都要落在同一条槽上。
    if (!state.save && (boxFill || mark === 'strokeRect') &&
      (name === 'drawXpBar' || name === 'drawBossBar' || name === 'drawEvacProgress')) {
      const rail = strokes.find(t => t.mark === 'fillRect' && t.y === r.y && t.h === r.h);
      if (rail && (r.w === 1 || r.x === rail.x) && r.x >= rail.x && r.x + r.w <= rail.x + rail.w) pen.group = rail.group;
    }

    // 面板只允许自己的衬底与内容相叠。各行文字、键帽、按钮和进度条仍然彼此比较。
    if (name === 'drawRadio' || name === 'drawEvacProgress') {
      if (!first && boxFill) pen.group = key;
      else pen.panel = key;
    }
    if (name === '军械柜' && state.root && (!first || state.root === first.save)) {
      // 卡框与裁剪在框内的按钮柔光是底层。按钮各自从圆角框开始，接内描边或高光，再接文字。
      if ((!first && rounded) || (mark === 'drawImage' && stack.length === 3 && state.clip)) pen.group = key;
      else pen.panel = key;
      if (prev && prev.group !== key && ((text && (prev.mark === 'strokeRect' || prev.mark === 'stroke圆角'))
        || (boxFill && prev.mark === 'fill圆角' && r.h === 1)
        || (text && prev.mark === 'fillRect' && prev.h === 1))) pen.group = prev.group;
    }
    // 各槽从独立外框起笔，随后是图或矢量笔画和等级刻度。空槽、下一枚图标和标签另起一组。
    if (name === 'drawMutations' || name === 'drawWeapons' || name === 'drawPassives') {
      const tick = boxFill && !state.save && r.w === r.h && r.w <= 3;
      const glyph = mark === 'drawImage' || (state.save && path >= 0 && !rounded);
      if (prev && !prev.mark.startsWith('字') && (tick || glyph)) pen.group = prev.group;
    }
    // 导航底盘到箭头、暂停与摇杆各有独立的保存和恢复。距离文字在恢复后另画。
    if (name === '画布' && state.root && !text && !rounded && (mark === 'fill圆13' || prev?.group === '导航' + state.root)) {
      pen.group = '导航' + state.root;
    }
    if (name === 'drawTouch' && state.root) {
      if (path >= 0 && !rounded) pen.group = key + '/' + state.root + '摇杆';
      if (boxFill && r.w === r.h) pen.group += '暂停';
      if (boxFill && prev?.group.endsWith('暂停') && prev.save === state.save && r.w < r.h) pen.group = prev.group;
    }
    if (name === 'drawSkillButton') {
      if (rounded) pen.group += '教学';
      else if (text && prev?.group.endsWith('教学')) pen.group = prev.group;
      else if ((mark.startsWith('stroke圆') && !mark.endsWith('角')) ||
        (state.root === (first?.save ?? state.save) && (mark.startsWith('fill圆') || text || mark === 'drawImage'))) {
        pen.group = key + '技能';
      }
    }
    if (name === 'drawStormHint' && prev) {
      if (boxFill && prev.mark === 'fillRect' && prev.save === state.save && r.w === 3) pen.group = prev.group;
      if (text && prev.mark === 'fillRect' && prev.w === 3) pen.group = prev.group;
    }
    if (name === 'drawCombo' && first?.mark === 'drawImage' && state.root === first.save && text) pen.group = first.group;
    if (name === 'drawIntensityMeter' && line && first?.mark === 'drawImage') pen.group = first.group;
    strokes.push(pen);
    ink.push(pen);
  };
  const pencil = new Proxy(ctx, {
    set(target, k, v) {
      if (k === 'lineWidth') state.line = v;
      return Reflect.set(target, k, v);
    },
    get(target, k) {
      const f = Reflect.get(target, k);
      if (typeof f !== 'function') return f;
      return (...args: unknown[]) => {
        const [x, y, dx, dy] = args as [number, number, number, number];
        switch (k) {
          case 'save': stack.push(state); state = { ...state, save: ++id, root: state.root || id }; break;
          case 'restore': state = stack.pop()!; break;
          case 'translate': [state.x, state.y] = point(x, y); break;
          case 'scale': state.a *= x; state.b *= x; state.c *= y; state.d *= y; break;
          case 'rotate': {
            const { a, b, c, d } = state, cos = Math.cos(x), sin = Math.sin(x);
            state.a = a*cos+c*sin; state.b = b*cos+d*sin;
            state.c = c*cos-a*sin; state.d = d*cos-b*sin;
            break;
          }
          case 'beginPath': pathId++; path = []; shape = ''; break;
          case 'lineTo': case 'moveTo': path.push(point(x,y)); break;
          case 'quadraticCurveTo': path.push(point(x,y),point(dx,dy)); shape = '圆角'; break;
          case 'bezierCurveTo': path.push(point(x,y),point(dx,dy),point(Number(args[4]), Number(args[5]))); break;
          case 'rect': case 'roundRect': path.push(...rect(x,y,dx,dy)); break;
          case 'arc': case 'ellipse': {
            const ry = k === 'arc' ? dx : dy;
            path.push(...rect(x-dx,y-ry,dx*2,ry*2));
            shape = '圆' + dx;
            break;
          }
          case 'clip': {
            const box = bounds(path);
            state.clip = state.clip ? intersect(box,state.clip) : box;
            break;
          }
          case 'fill': case 'stroke':
            if (!path.length || typeof args[0] === 'object') throw Error('未测量路径 ' + k);
            put(k + shape, bounds(path, k === 'stroke' ? state.line/2 : 0), pathId);
            break;
          case 'fillRect': case 'strokeRect': case 'clearRect':
            put(k, bounds(rect(x, y, dx, dy), k === 'strokeRect' ? state.line/2 : 0));
            break;
          case 'drawImage': {
            const img = args[0] as HTMLImageElement;
            const [u,v,width,height] = (args.length === 3 ? [y,dx,img.width,img.height] : args.slice(-4)) as [number,number,number,number];
            put(k, bounds(rect(u,v,width,height)));
            break;
          }
          case 'fillText': case 'strokeText': {
            // 浏览器取实测字形。无头画笔只提供字宽，按完整字号计高，投影由第二笔自动覆盖。
            const text = String(args[0]), m = ctx.measureText(text);
            const left = m.actualBoundingBoxLeft ?? m.width*(ctx.textAlign==='right'?1:ctx.textAlign==='center'?0.5:0);
            // 宽屏生命数字用字母基线。假画笔仍保留一整个字号，按基线分配上下高度。
            const size = Number(/([\d.]+)px/.exec(ctx.font)?.[1]);
            const top = m.actualBoundingBoxAscent ?? size * (ctx.textBaseline === 'alphabetic' ? 0.8 : 0.5);
            put('字'+text, bounds(rect(y-left, dx-top, (m.actualBoundingBoxRight ?? m.width-left)+left,
              top+(m.actualBoundingBoxDescent ?? size-top)), k === 'strokeText' ? state.line/2 : 0));
            break;
          }
          case 'closePath': case 'measureText': case 'setLineDash': case 'getTransform':
          case 'createLinearGradient': case 'createRadialGradient': break;
          default: throw Error('新的画笔调用尚未测量 '+String(k));
        }
        return f.apply(target, args);
      };
    },
  });
  args[0] = pencil;
  instrument(hud).draw(...args);
  if (stack.length) throw Error('画布状态未恢复');
  // 主角和脚环在世界层先画。用包含外描边、跳动和朝向箭头的投影包围盒保护它们。
  const p = world.player, c = world.camera, z = world.viewZoom, half = Math.ceil(32*z + 3);
  const x = Math.round(w/2+c.offsetX)+(p.x-Math.round(c.x))*z;
  const y = Math.round(h/2+c.offsetY)+(p.y-Math.round(c.y))*z;
  if (!args[5] && !p.dead) ink.push({group:'主角',mark:'脚环',x:x-half,y:y-half,w:half*2,h:half*2});
  return ink;
}

// v1.8.0：比较所有不同组件，不筛选文字、图标、颜色、画序。只有铺满屏幕的底色不属于前景。
export function collisions(ink: Ink[], w: number, h: number): string[] {
  const errors: string[] = [];
  const name = (a: Ink) => a.group+' '+a.mark+' '+[a.x,a.y,a.w,a.h].map(x=>+x.toFixed(2)).join(',');
  const background = (r: Ink) => r.group.startsWith('drawLowHpVignette') && r.w >= w-0.001 && r.h >= h-0.001;
  for (const [i,a] of ink.entries()) {
    if (!(a.x>=-0.001 && a.y>=-0.001 && a.x+a.w<=w+0.001 && a.y+a.h<=h+0.001)) errors.push('越界 '+name(a));
    if (background(a)) continue;
    for (let j=0;j<i;j++) {
      const b=ink[j]!;
      // 同一面板中的两段不同文字也不能重叠。相同文字的投影是同一行的一部分。
      const labels = a.mark.startsWith('字') && b.mark.startsWith('字') && a.mark !== b.mark;
      if (background(b) || (a.group === b.group && !labels)) continue;
      if (a.panel === b.group || b.panel === a.group) continue;
      const r=intersect(a,b);
      if (r.w>0.001 && r.h>0.001) errors.push(name(b)+' 与 '+name(a));
    }
  }
  return errors;
}
