// v1.8.0：战斗提示只读本帧的场上对象，既不改广播槽，也不依赖最后登记的关主。
import type { Enemy } from '../entities/Enemy';
import { clamp } from '../game/math';
import type { Banner, World } from '../game/World';
import { PALETTE, TOKENS, rgba } from '../render/color';
import { BOSSES } from '../systems/Bosses';
import { EVAC_COLOR } from '../systems/Evac';
import { pauseButtonRect, skillButtonRect } from '../systems/Input';
import type { SkillKind } from '../systems/Characters';
import { drawText, measureText, type Rect } from './widgets';

export const SKILL_ACTION: Record<SkillKind, string> = {
  nova: '震开虫群', blink: '闪到前方', fortify: '减伤并反击', meteor: '叫来火雨',
  freeze: '冻住虫群', chain: '放连锁闪电', heal: '打虫回血', turret: '架起炮台',
  summon: '叫来狼群', execute: '收掉残血小虫', pull: '把虫聚到一起', slowTime: '让虫群慢下来',
  bomb: '引爆周围一圈', rally: '扩大攻击范围', vanish: '藏起身形', dash: '冲出虫群',
  frenzy: '加快跑动和攻击', barrage: '向四周齐射', shield: '无敌并回血', reflect: '弹回飞弹',
};

// v1.8.0：对照各关主第一阶段的招式，先说当下的动作，再留时间给原来的关卡台词。
const ACTIONS: Partial<Record<Enemy['def']['kind'], string>> = {
  // v1.8.0：只有裂角坡能破卵。骸甲按当关的出怪表召人，两次登场都能用同一句。
  emberbrood: '离开虫卵，给自己留条退路', thorncrown: '横着走，躲开齐射和冲锋',
  broodmother: '先打虫卵，别让小虫孵出来', bonefort: '绕开援军，躲开砸地的红圈',
  boss: '往两侧躲，避开烬王的冲锋', icegiant: '快出红圈，别被砸中减速',
  foldbeast: '离开地上的线，墙要升起来了', bloodlord: '往外走，别被吸过去',
  tracemoth: '别走回头路，脚印会烧起来', louverbeetle: '灯一亮，站到挡板的影子里',
  keyduchess: '看清口令，按提示进出烬环', weaverwidow: '绕开蛛丝，别碰到线',
  sealpriest: '按顺序踩印，踩对了就能解开', embergod: '找弹环的空隙，穿过去',
  scalearbiter: '少走几步，踩「免」字消掉步数', jawemperor: '快离开剪颚合拢的地方',
};

export function evacOrder(world: World, start = 0): boolean {
  return !world.ended && !!world.evac && world.evac.age - start < 6;
}

export interface Radio extends Banner { instant?: boolean; instructions?: string[] }

// v1.8.0：只替换旧版固定广播，不覆盖其他剧情、招式或后续版本的新提示。
const CALLS = new Map([
  ['信号已接通。自爆蛹贴脸就炸——远程点掉，别让它们靠近。', '信号已接通。自爆蛹靠近就炸，边退边让武器打。'],
  ['信号已接通。虫海量——范围伤害优先，别被围死。', '信号已接通。虫挤成片了，带能打一大片的武器。'],
  ['信号已接通。虫群不散——先打妨愈虫，不然它们会互相奶回来。', '信号已接通。找绿光的源头，妨愈虫在给别的虫回血。'],
  ['信号已接通。远程多，还有妨愈虫奶人——先打妨愈虫，再打远程。', '信号已接通。先找绿光，妨愈虫在给别的虫回血，再打远程。'],
  ['信号已接通。刷怪很密——别恋战，往人少的地方走。', '信号已接通。虫一拨接一拨，往空地走。'],
  ['烬王已陨落。虫群……仍未停息。', '烬王倒了，虫群还在往这儿赶。'],
  ['烬神陨落。外环还有八位——继续吗？', '烬神倒了。'],
  ['远征结束。', '铰冠帝蠊倒了。'],
]);

export function battleRadio(world: World, boss: Enemy | undefined, start: number): Radio | null {
  const action = immediateRadio(world, boss, start);
  const b = world.banner;
  if (!b || world.ended) return action;
  // v1.8.0：首招与击破可能已经由内核合成一句。保护期间把它与当前动作放在同一块底板，
  // 击破后立即指路，随后由撤离频道播完剩余时间。旧版无阶段的固定频道仍交给即时口令处理。
  const held = (b.cue === 'lesson' || b.cue === 'defeat') && b.time < (b.holdUntil ?? 0);
  if (!held && b.stage !== 'cleared' && b.stage !== 'evac' && b.stage !== 'gate') return action;
  const instructions: string[] = [];
  if (b.warn && b.warn !== action?.line.replace('：', ' ')) instructions.push(b.warn);
  if (action && action.line !== b.line) instructions.push(action.line);
  instructions.push(b.line);
  return { ...(action ?? b), warn: undefined, instant: true, instructions };
}

function immediateRadio(world: World, boss: Enemy | undefined, start: number): Radio | null {
  // 旧版末关可能先出信标，仍有存活关主时先指路打关主。
  // v1.8.0：部署与击杀都可能留下旧广播。统一由下方的信标口令接管，过期后不再画旧标牌名。
  const banner = (boss || world.evac) && world.banner?.who === '避难所 · 撤离频道' ? null : world.banner;
  const line = banner && CALLS.get(banner.line);
  const b = banner && line ? { ...banner, line } : banner;
  if (world.ended) return world.evacuated ? b : null;
  if (!boss && world.evac && (evacOrder(world, start) || world.banner?.stage === 'evac')) {
    // v1.8.0：报出信标名，和烬环的安全区提示分开。
    const who = world.level.id === 'l15' ? '烬神倒了 · 撤离信标'
      : world.level.id === 'l25' ? '总闸合上了 · 撤离信标' : '避难所 · 撤离信标';
    return { who, line: `进绿圈，守满 ${world.evac.holdTime} 秒撤离`,
      color: EVAC_COLOR, time: world.evac.age - start, duration: 6, instant: true };
  }
  if (!boss || boss.age >= 5.5) return b;
  const kind = boss.def.kind;
  const spec = BOSSES.find(s => s.kind === kind);
  if (!spec) return b;
  const deputy = world.level.bosses.length === 2 && BOSSES[world.level.bosses[0] ?? -1] === spec;
  const who = `${spec.name} · ${deputy ? '副将 1/2' : spec.faction} · ${spec.title}`;
  const original = b?.warn === spec.name + ' 降临';
  // 有些招式与登场同帧写广播，实际的踩印顺序、进出方向等优先于通用动作。
  const puzzle = world.sealPuzzle;
  const gate = world.stormGate;
  if (kind === 'sealpriest' && puzzle) {
    const order = puzzle.order.map(g => ['点', '杠', '叉'][g]).join(' → ');
    return { who, line: '踩印顺序：' + order, color: PALETTE.gold, time: boss.age, duration: puzzle.left, instant: true };
  }
  // v1.8.0：内核关门时直接清空对象。
  if (kind === 'keyduchess' && gate) {
    return { who, line: gate.side === 0 ? '回到环内' : '走到环外', color: PALETTE.gold, time: boss.age, duration: gate.t, instant: true };
  }
  const move = b && (b.who === '祭主' || b.who === '环钥女爵' || b.who === '仲裁者' || b.who === '百叶圣甲');
  if (move) return { ...b, who: spec.name.includes(b.who) ? who : b.who, instant: true };
  if (boss.age >= 2.5) {
    if (!original) return b;
    if (!b.line.includes('先到')) return { ...b, who, warn: undefined, instant: true };
  }
  return { who, line: ACTIONS[kind] ?? spec.intro, color: PALETTE.boss, time: boss.age, duration: 5.5, instant: true };
}

export function crown(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-8, 6);
  ctx.lineTo(-10, -5);
  ctx.lineTo(-4, 0);
  ctx.lineTo(0, -8);
  ctx.lineTo(4, 0);
  ctx.lineTo(10, -5);
  ctx.lineTo(8, 6);
  ctx.closePath();
  ctx.strokeStyle = TOKENS.ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = PALETTE.boss;
  ctx.fill();
  ctx.restore();
}

// v1.8.0：箭头尖离中心 22 像素，四周再留 1 像素。广播侧边留白和标记紧凑占位共用。
export const MARKER_SIZE = 46;
// v1.8.0：广播预留的距离栏和标记实际换行共用同一字宽，两边各留两像素。
export function markerLabelWidth(ctx: CanvasRenderingContext2D, label: string): number {
  return Math.ceil(measureText(ctx, label, { size: 14, mono: true, weight: 700 })) + 4;
}
type Marker = 'boss' | 'gate' | 'crate' | 'chest';
interface Point { x: number; y: number }

// v1.8.0：主角、经验石和屏外目标使用与战场相同的取整顺序，含相机追赶和震屏。
export function project(world: World, target: Point, w: number, h: number, zoom: number): Point {
  const cam = world.camera;
  return {
    x: Math.round(w / 2 + cam.offsetX) + (target.x - Math.round(cam.x)) * zoom,
    y: Math.round(h / 2 + cam.offsetY) + (target.y - Math.round(cam.y)) * zoom,
  };
}

// v1.8.0：首选位置受阻时，最近的空位必能沿横纵轴贴到障碍边、屏幕边或原坐标。
// 仅在碰撞时枚举边界，避免固定步长跳过能放下文字的空隙。
export function freeSpot(box: Rect, bounds: Rect, blocks: readonly (Rect | null)[], fits?: (r: Rect) => boolean): Rect | null {
  if (box.w > bounds.w || box.h > bounds.h) return null;
  const right = bounds.x + bounds.w - box.w, bottom = bounds.y + bounds.h - box.h;
  const x0 = clamp(box.x, bounds.x, right), y0 = clamp(box.y, bounds.y, bottom);
  const free = (x: number, y: number) => {
    for (const b of blocks) {
      if (b && x < b.x + b.w && x + box.w > b.x && y < b.y + b.h && y + box.h > b.y) return false;
    }
    return true;
  };
  // v1.8.0：广播的最近空位还要容得下整组导航，失败就继续检查其它边界。
  const first = { ...box, x: x0, y: y0 };
  if (free(x0, y0) && (!fits || fits(first))) return first;
  const xs = [x0, bounds.x, right], ys = [y0, bounds.y, bottom];
  for (const b of blocks) {
    if (!b) continue;
    xs.push(Math.floor(b.x - box.w), Math.ceil(b.x + b.w));
    ys.push(Math.floor(b.y - box.h), Math.ceil(b.y + b.h));
  }
  let best = Infinity, result: Rect | null = null;
  for (const x of xs) for (const y of ys) {
    if (x < bounds.x || x > right || y < bounds.y || y > bottom) continue;
    const d = (x - box.x) ** 2 + (y - box.y) ** 2;
    if (d >= best || (x === x0 && y === y0) || !free(x, y)) continue;
    const candidate = { ...box, x, y };
    if (fits && !fits(candidate)) continue;
    best = d;
    result = candidate;
  }
  return result;
}

function drawMarker(ctx: CanvasRenderingContext2D, kind: Marker, x: number, y: number, angle: number, label: string, wrap = false): void {
  const color = kind === 'boss' ? PALETTE.boss : kind === 'gate' ? EVAC_COLOR : PALETTE.gold;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = rgba(TOKENS.ink, 0.86);
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ctx.fillStyle = color;
  if (kind === 'boss') crown(ctx, 0, 0);
  else if (kind === 'gate') {
    ctx.beginPath();
    ctx.moveTo(-7, 8);
    ctx.lineTo(-7, -8);
    ctx.lineTo(7, -8);
    ctx.lineTo(7, 8);
    ctx.stroke();
    ctx.fillRect(2, 0, 3, 2);
  } else {
    ctx.strokeRect(-8, -6, 16, 12);
    ctx.fillRect(-8, -2, 16, 2);
    ctx.fillRect(-2, -3, 4, 6);
    if (kind === 'crate') ctx.fillRect(-1, -6, 2, 12);
  }
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(14, -5);
  ctx.lineTo(14, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // v1.8.0：窄缝里把「撤离」和距离分两行，给箭头留在原来的方向。
  const above = Math.sin(angle) > 0.65;
  const style = { size: kind === 'gate' || kind === 'boss' ? 14 : 12, mono: true, weight: 700,
    color: kind === 'gate' ? color : TOKENS.bone, shadow: true };
  if (wrap) {
    drawText(ctx, '撤离', x, y + (above ? -36 : 21), style);
    drawText(ctx, label.slice('撤离 '.length), x, y + (above ? -21 : 36), style);
  } else drawText(ctx, label, x, y + (above ? -21 : 21), style);
}

// v1.8.0：沿视线与安全矩形的交点摆标记。同向的箱子让位，两位关主撞位时沿边错开。
// v1.8.0：先排完屏外关主和撤离门，全部放得下才返回绘制函数。试排不落笔，箱子只用最终空位。
export function planPointers(
  ctx: CanvasRenderingContext2D, world: World, bosses: readonly Enemy[], w: number, h: number, zoom: number,
  radio: Rect | null, event: Rect | null, progress: Rect | null,
  warning: Rect | null, hero: Rect, tip: Rect | null, bossTop: number | null, knob: Rect | null,
): ((occupied: Rect[]) => void) | null {
  const crate = world.events.crate;
  const cx = w / 2, cy = h / 2;
  const top = Math.min(cy, w < 640 ? 137 : 132);
  const bottom = Math.min(h - (bosses.length || h < 520 ? 96 : 40), (bossTop ?? h) - 30);
  const pause = pauseButtonRect(w, h), skill = skillButtonRect(w, h);
  // v1.8.0：沿边、向内和紧凑排布都要保护同一组内容，已画标记按整个图文框占位。
  const blocks = [radio, progress, warning, hero, tip, event, knob];
  const placed: (Rect & { angle: number; kind: Marker; label: string; cy: number; wrap: boolean })[] = [];
  function place(target: Point, kind: Marker, compact = false): boolean {
    const { x: sx, y: sy } = project(world, target, w, h, zoom);
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) return true;
    const dx = sx - cx, dy = sy - cy;
    const angle = Math.atan2(dy, dx);
    const important = kind === 'boss' || kind === 'gate';
    // 约 10 度内算同向，按关主、门、已落地空投、普通宝箱的顺序保留。
    if (!important && placed.some(p => Math.cos(p.angle - angle) > 0.985)) return false;
    const dist = Math.round(Math.hypot(target.x - world.player.x, target.y - world.player.y) / 10);
    const label = (kind === 'gate' ? '撤离 ' : '') + dist + 'm';
    const pad = kind === 'gate' ? 44 : 30;
    const tx = (cx - pad) / Math.abs(dx);
    const ty = dy === 0 ? Infinity : (dy > 0 ? bottom - cy : cy - top) / Math.abs(dy);
    const t = Math.min(tx, ty);
    const baseX = cx + t * dx, baseY = cy + t * dy;
    // 右边正好卡在暂停和技能之间时，第二枚冠可向内并排，箭头仍指向目标。
    for (let i = 0; !compact && i < 15; i++) {
      const step = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
      const shift = i < 13 ? 0 : -Math.sign(dx) * (i - 12) * 82;
      let x = clamp(baseX + (tx < ty ? shift : step * 82), pad, w - pad);
      // v1.8.0：同侧还要放第二枚冠或门时，把不足一枚箭头直径的边角空隙让到内侧。
      if (kind === 'boss' && !placed.length && (bosses.length > 1 || world.evac) && h < 400) {
        if (x - pad < MARKER_SIZE) x = pad;
        if (w - x - pad < MARKER_SIZE) x = w - pad;
      }
      const minY = x + pad > pause.x ? Math.max(top, pause.y + pause.h + 30) : top;
      const maxY = x + pad > skill.x ? Math.min(bottom, skill.y - 30) : bottom;
      if (minY > maxY) continue;
      let y = clamp(baseY + (tx < ty && !shift ? step * 58 : 0), minY, maxY);
      // v1.8.0：横屏正上方的标记沿边让出事件和进度条。竖屏进度条横贯屏幕，改贴在它下方。
      const covers = (r: Rect | null) => r && x + pad > r.x && x - pad < r.x + r.w && y + 30 > r.y && y - 30 < r.y + r.h;
      if (progress && w < 560 && covers(progress)) y = progress.y + progress.h + 30;
      if (y > maxY || blocks.some(covers) || placed.some(covers)) continue;
      placed.push({ x: x - pad, y: y - 30, w: pad * 2, h: 60, angle, kind, label, cy: y, wrap: false });
      return true;
    }
    if (!important) return false;
    // v1.8.0：挤在广播两侧时按实际字宽、箭头半径和文字所在的一侧收掉留白。
    // v1.8.0：箭头尖距中心 22，底角在 (14, ±5)。只给实际伸出圆盘的那一侧留空间。
    const cos = Math.abs(Math.cos(angle)), sin = Math.sin(angle);
    const reach = (along: number, across: number) => Math.ceil(Math.max(13, 22 * along, 14 * along + 5 * across)) + 1;
    const horizontal = reach(cos, Math.abs(sin));
    const vertical = reach(sin > 0.65 ? sin : -sin, cos);
    const bounds = { x: 0, y: 96, w, h: bottom + 30 - 96 };
    const avoid = [pause, skill, ...blocks, ...placed];
    for (const wrap of kind === 'gate' ? [false, true] : [false]) {
      const lines = wrap ? label.split(' ') : [label];
      const bw = Math.max(2 * horizontal, ...lines.map(line => markerLabelWidth(ctx, line)));
      // v1.8.0：文字离中心 21 或 36，半行加阴影最多 8 像素。矮屏留足上下两枚标记的总高度。
      const height = vertical + (wrap ? 36 : 21) + 8;
      const above = sin > 0.65 ? height - vertical : vertical;
      // v1.8.0：整组重排时让第一枚贴齐上下边，避免几像素的空隙把第二枚挤掉。
      const y = compact && !placed.length ? (dy > 0 ? bottom + 30 - height : bounds.y) : baseY - above;
      const box = { x: baseX - bw / 2, y, w: bw, h: height };
      const spot = freeSpot(box, bounds, avoid);
      if (!spot) continue;
      placed.push({ ...spot, angle, kind, label, cy: spot.y + above, wrap });
      return true;
    }
    return false;
  }
  function placeAll(compact: boolean): boolean {
    for (const boss of bosses) if (!place(boss, 'boss', compact)) return false;
    return !world.evac || place(world.evac, 'gate', compact);
  }
  // v1.8.0：先放的冠也可能多占了空隙。整组按实际图文尺寸再排一次，仍放不下才换广播位置。
  if (!placeAll(false)) {
    placed.length = 0;
    if (!placeAll(true)) return null;
  }
  return occupied => {
    if (crate && crate.warn <= 0) place(crate, 'crate');
    for (const chest of world.chests) if (!chest.dead) place(chest, 'chest');
    // v1.8.0：把最后画出的整组标记交给安全区提示避让，试排的候选不占位置。
    occupied.push(...placed);
    for (const m of placed) drawMarker(ctx, m.kind, m.x + m.w / 2, m.cy, m.angle, m.label, m.wrap);
  };
}
