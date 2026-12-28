// v1.8.0：战斗提示只读本帧的场上对象，既不改广播槽，也不依赖最后登记的关主。
import type { Enemy } from '../entities/Enemy';
import { clamp } from '../game/math';
import type { Banner, BattleResult, World } from '../game/World';
import { PALETTE, TOKENS, rgba } from '../render/color';
import { PHASE_WARNING } from '../systems/BossSystem';
import { stormGateSide } from '../systems/BossProps';
import { BOSSES, type BossMove } from '../systems/Bosses';
import { CRATE_RADIUS } from '../systems/Events';
import { EVAC_COLOR } from '../systems/Evac';
import { pauseButtonRect, skillButtonRect } from '../systems/Input';
import type { SkillKind } from '../systems/Characters';
import { drawText, measureText, type Rect } from './widgets';

// v1.8.0：极寒只减速，圣盾挡不住圈外的烬烧。
export const SKILL_ACTION: Record<SkillKind, string> = {
  nova: '震开虫群', blink: '闪到前方', fortify: '减伤并反击', meteor: '叫来火雨',
  freeze: '减慢虫群', chain: '放连锁闪电', heal: '打虫回血', turret: '架起炮台',
  summon: '叫来狼群', execute: '收掉残血小虫', pull: '把虫聚到一起', slowTime: '让虫群慢下来',
  bomb: '引爆周围一圈', rally: '扩大攻击范围', vanish: '藏起身形', dash: '冲出虫群',
  frenzy: '加快跑动和攻击', barrage: '向四周齐射', shield: '挡伤回血，别出圈', reflect: '弹回飞弹',
};

// v1.8.0：战斗看当下，结算看致死瞬间，两处共用首关爆发的适用条件和动作。
export function canTeachBroodBurst(levelId: string | undefined, characterId: string | undefined, ready: boolean | undefined): boolean {
  return levelId === 'l01' && characterId === 'survivor' && ready === true;
}

export function broodBurstAdvice(key?: string): string {
  return `沿虫群外缘横走，贴身${key ? '按' + key : ''}放爆发`;
}

// v1.8.0：对照各关主第一阶段的招式，先说当下的动作，再留时间给原来的关卡台词。
const ACTIONS: Partial<Record<Enemy['def']['kind'], string>> = {
  // v1.8.0：只有裂角坡能破卵。骸甲按当关的出怪表召人，两次登场都能用同一句。
  emberbrood: '离开虫卵，给自己留条退路', thorncrown: '横着走，躲开齐射和冲锋',
  broodmother: '先打虫卵，别让小虫孵出来', bonefort: '绕开援军，躲开砸地的红圈',
  boss: '往两侧躲，避开烬王的冲锋', icegiant: '快出红圈，别被砸中减速',
  foldbeast: '离开地上的线，墙要升起来了', bloodlord: '往外走，别被吸过去',
  tracemoth: '别走回头路，脚印会烧起来', louverbeetle: '灯一亮，站到挡板的影子里',
  keyduchess: '看女爵身边的金圈，站到亮处', weaverwidow: '绕开蛛丝，别碰到线',
  sealpriest: '按顺序踩印，踩对了就能解开', embergod: '找弹环的空隙，穿过去',
  scalearbiter: '少走几步，踩「免」字消掉步数', jawemperor: '快离开剪颚合拢的地方',
};

export function evacOrder(world: World, start = 0): boolean {
  return !world.ended && !!world.evac && world.evac.age - start < 6;
}

// v1.8.0：即时绘制只决定打字速度。登场故事可以单独让位，同行的动作和结果不能跟着消失。
export interface Radio extends Banner {
  instant?: boolean;
  duty?: boolean;
  instructions?: string[];
  essential?: string[];
  /** 有故事时给出仅含口令的版本，纯故事撤下后没有面板。 */
  withoutStory?: Radio | null;
}

// v1.8.0：判罚看各自的机关和施法者。横幅只有一个槽，换装、试射结束或另一位关主
// 登场都能改写它，不能用喊话人、当前血条或登场秒数推测机关是否仍在生效。
function liveOrders(world: World, lines: string[]): Enemy | undefined {
  let speaker: Enemy | undefined;
  const add = (owner: Enemy, text: string) => {
    if (owner.dead || owner.hp <= 0 || lines.includes(text)) return;
    speaker ??= owner;
    lines.push(text);
  };
  const puzzle = world.sealPuzzle;
  if (puzzle && puzzle.left > 0) {
    const order = puzzle.order.map(g => ['点', '杠', '叉'][g]).join(' → ');
    add(puzzle.owner, '踩印顺序：' + order);
  }
  const gate = world.stormGate;
  if (gate) {
    const side = stormGateSide(gate, world.player);
    const target = gate.side ? '外圈' : '内圈';
    const status = side === null ? '太远，往回走' : side === gate.side ? '站对了' : '站到亮处';
    add(gate.owner, `女爵${target} · ${status}`);
  }
  if (world.weftHook.line) add(world.weftHook.line.owner, '快去碰白线头');
  else {
    const thread = world.weftLines.find(line => !line.hooked);
    if (thread) add(thread.owner, ACTIONS.weaverwidow!);
  }
  if (world.exposure) add(world.exposure.owner, '灯亮时站到板影里');
  if (world.duty && world.duty.left > 0) {
    // v1.8.0：从机关读剩余步距，向下取整，超额时明确告诉玩家。
    const { owner, allow, walked, left } = world.duty;
    const steps = Math.floor(allow - walked);
    const unused = world.mintSeals.some(seal => seal.owner === owner && !seal.used);
    const action = unused ? ACTIONS.scalearbiter! : '少走几步，别超出步数';
    add(owner, `${action} · ${Math.ceil(left)}秒 ${steps < 0 ? '已超' : '余'}${Math.abs(steps)}步`);
  }
  for (const jaw of world.jaws) {
    if (!jaw.hit) add(jaw.owner, '守住轴心或跑出颚尖');
  }
  const wall = world.foldWalls.find(w => w.state === 0);
  if (wall) add(wall.owner, ACTIONS.foldbeast!);
  const trail = world.tracePrints[0] ?? world.traceQueue[0];
  if (trail) add(trail.owner, ACTIONS.tracemoth!);
  // 普通孕巢虫也能产卵，只对两位关主的卵发口令。第一关不能踩卵，第四关要等到重击落地。
  for (const egg of world.eggs) {
    if (egg.dead) continue;
    if (egg.owner.def.kind === 'emberbrood') add(egg.owner, ACTIONS.emberbrood!);
    if (egg.owner.def.kind === 'broodmother') add(egg.owner, '踩掉脚边的卵');
  }
  for (const enemy of world.bossesAlive()) {
    if (enemy.dashPhase === 'windup' || enemy.dashPhase === 'dash') add(enemy, '往两侧躲开冲锋');
  }
  return speaker;
}

function bossTitle(world: World, boss: Enemy): string {
  const spec = BOSSES.find(s => s.kind === boss.def.kind);
  if (!spec) return boss.def.name;
  const deputy = world.level.bosses.length === 2 && BOSSES[world.level.bosses[0] ?? -1] === spec;
  return `${spec.name} · ${deputy ? '副将 1/2' : spec.faction} · ${spec.title}`;
}

// v1.8.0：以首个实际出手的招式为界。未出手时可以预告，之后操作只由场上状态提供。
// 税印预告由开始计税接管，剪颚在仍能命中时同时保留第一招的动作句。
const FIRST_MOVE: Partial<Record<Enemy['def']['kind'], BossMove['kind']>> = {
  emberbrood: 'eggs', broodmother: 'eggs', bonefort: 'slam', icegiant: 'slam',
  thorncrown: 'aimed', boss: 'dash', bloodlord: 'pull', embergod: 'storm',
  foldbeast: 'fold', tracemoth: 'trace', louverbeetle: 'light', keyduchess: 'gate',
  weaverwidow: 'weft', sealpriest: 'seal', scalearbiter: 'duty', jawemperor: 'jaw',
};

// v1.8.0：每次绘制按施法者重建口令。登场动作、首招大字、故事夹带的操作和
// 阶段预告（含排队恢复）都走这里。实际出手后交给场上机关，不能直接重放原句。
function operation(world: World, enemy: Enemy, text: string | undefined, move = FIRST_MOVE[enemy.def.kind], phase = false): string | undefined {
  if (!text || !move || enemy.dead || enemy.hp <= 0) return;
  const bosses = world.bosses;
  if (phase) return bosses.hasUpcoming(enemy, move) ? text : undefined;
  if (!bosses.hasCast(enemy, move) && bosses.currentPhase(enemy) === 0) return text;
  if (text === ACTIONS[enemy.def.kind]) {
    if (move === 'jaw' && world.jaws.some(j => j.owner === enemy && !j.hit)) return text;
    if (move === 'slam' && bosses.hasLanding(enemy)) return text;
  }
  return undefined;
}

// v1.8.0：阶段正文按用途拆开。实时口令只从 liveOrders 生成，尤其跳过开门不能说「门开了」。
// 纯说明保留，复合预告逐招判断，未登记的操作不从旧字符串直接放行。
function phaseText(world: World, source: Enemy, line: string): string | undefined {
  const phase = world.bosses.currentPhase(source);
  const kind = source.def.kind;
  if (kind === 'weaverwidow' && line === '解扣的时间更短了') return line;
  if (world.bosses.bossSpec(source)?.phaseLines[phase - 1] !== line) return;
  const upcoming = (move: BossMove['kind'], text = line) => operation(world, source, text, move, true);
  switch (kind) {
    case 'embergod':
    case 'boss': {
      if (phase === 1) return kind === 'boss' ? line : upcoming('rain');
      const ring = kind === 'boss' ? 'ring' : 'storm';
      const volley = upcoming(ring, ring === 'storm' ? '小心连发弹环' : '小心弹环');
      const dash = upcoming('dash', '小心冲锋');
      return volley && dash ? line : volley ?? dash;
    }
    case 'icegiant':
    case 'bonefort': return phase === 1 ? upcoming('slam') : line;
    case 'bloodlord': return phase === 1 ? upcoming('pull') ?? '血侯会自己回血' : line;
    case 'weaverwidow': return phase === 1 ? line : undefined;
    case 'scalearbiter': return phase === 1 ? line : undefined;
    case 'thorncrown': return phase === 1 ? upcoming('rain') : line;
    case 'emberbrood': return phase === 2 ? upcoming('rain') : line;
    case 'jawemperor':
    case 'broodmother':
    case 'louverbeetle': return line;
    default: return;
  }
}

function currentBanner(world: World): Banner | null {
  const b = world.banner;
  if (!b || b.cue === 'order' || b.stage === 'gate') return null;
  const source = world.bosses.sourceOf(b);
  if (!source) return b.warn === PHASE_WARNING || b.cue === 'lesson' || b.cue === 'arrival' ? null : b;
  if (source.dead || source.hp <= 0) return null;
  if (b.cue !== 'lesson' && b.cue !== 'arrival') {
    const line = b.warn === PHASE_WARNING && phaseText(world, source, b.line);
    return line ? { ...b, line } : null;
  }
  // 结果有独立的阅读时间。踩印顺序和挂扣指引只取本帧对象，登场故事继续播。
  let line = b.result ? b.line.replace(b.result.line, '') : b.line;
  if (source.def.kind === 'broodmother' && !operation(world, source, '先打卵')) line = line.replace('，先打卵！', '。');
  if (b.warn === '快去碰白线头' && line === '跑到亮起来的那一头就能解扣。') return null;
  const warn = b.warn === '快去碰白线头' || b.warn?.startsWith('踩印顺序') ? undefined : operation(world, source, b.warn);
  return { ...b, warn, line };
}

// v1.8.0：事件和原横幅共享同一个结果对象。试排、暂停和没有位置时都不扣时间。
export class BattleResults {
  private readonly seen = new WeakSet<BattleResult>();
  private readonly pending: { result: BattleResult; left: number }[] = [];

  receive(result: BattleResult): void {
    if (this.seen.has(result)) return;
    this.seen.add(result);
    this.pending.unshift({ result, left: result.duration });
  }

  get current(): BattleResult | undefined { return this.pending[0]?.result; }

  markRead(dt: number): void {
    const first = this.pending[0];
    if (first && (first.left -= dt) <= 1e-9) this.pending.shift();
  }

  reset(): void { this.pending.length = 0; }
}

export function battleRadio(world: World, boss: Enemy | undefined, start: number, result?: BattleResult, burstKey?: string): Radio | null {
  const b = currentBanner(world);
  if (world.ended) return world.evacuated && !b?.stage ? b : null;
  const lines: string[] = [];
  const owner = boss && liveOrders(world, lines);
  const gate = world.stormGate;
  const evacuating = !boss && world.evac && (evacOrder(world, start) || b?.stage === 'evac');
  const held = b?.cue === 'lesson' && b.time < (b.holdUntil ?? 0);
  let who = owner ? bossTitle(world, owner) : '';
  // v1.8.0：近身开门时故事在署名里，站位仍只读当前这道门。
  const gateCall = gate && owner === gate.owner && world.banner?.stage === 'gate' && world.bosses.sourceOf(world.banner) === owner
    ? world.banner.who : undefined;
  if (gateCall && owner) who = owner.def.name;
  let color: string = owner ? PALETTE.gold : PALETTE.boss;
  const add = (line: string) => { if (!lines.includes(line)) lines.push(line); };
  if (evacuating && world.evac) {
    who = world.level.id === 'l15' ? '烬神倒了 · 撤离信标'
      : world.level.id === 'l25' ? '总闸合上了 · 撤离信标' : '避难所 · 撤离信标';
    add(`进绿圈，守满 ${world.evac.holdTime} 秒撤离`);
    color = EVAC_COLOR;
  }
  // v1.8.0：能一起排下就保留故事和动作句。极矮屏先留齐实战口令，不让长故事挤掉整块。
  const essential = lines.slice();
  const requireLine = (line: string) => {
    add(line);
    if (!essential.includes(line)) essential.push(line);
  };
  if (boss) {
    const kind = boss.def.kind;
    // v1.8.0：近身与爆发同时满足时，离卵提醒和按键共用一块即时指令。
    if (burstKey) {
      who ||= bossTitle(world, boss);
      requireLine(ACTIONS.emberbrood!);
      requireLine(broodBurstAdvice(burstKey));
    }
    const action = operation(world, boss, ACTIONS[kind]);
    const live = (kind === 'sealpriest' && world.sealPuzzle) || (kind === 'keyduchess' && gate)
      || (kind === 'scalearbiter' && world.duty) || (kind === 'weaverwidow' && world.weftHook.line);
    if (action && !live
      && (boss.age < 2.5 || (kind === 'bonefort' && boss.age < 5.5))) {
      if (kind === 'emberbrood' || kind === 'bonefort' || (kind === 'jawemperor' && held && !owner)) requireLine(action);
      else add(action);
      who ||= bossTitle(world, boss);
    }
    for (const enemy of world.bossesAlive()) {
      if (!world.bosses.hasLanding(enemy)) continue;
      requireLine(lines.find(line => line.includes('红圈')) ?? '快离开地上的红圈');
      who ||= bossTitle(world, enemy);
    }
  }
  let story: string | undefined;
  if (b && (held || b.stage === 'cleared' || b.stage === 'evac')) {
    if (b.warn) requireLine(b.warn);
    if (held) story = b.line;
    else if (b.cue !== 'defeat') add(b.line);
    if (!who) who = b.who;
    if (!owner && !evacuating) color = b.color;
  }
  if (result) {
    const share = !lines.length && world.evac && !boss && b && !b.result && !b.cue;
    requireLine(result.line);
    if (share) add(b.line);
    if (!who) { who = result.who; color = result.color; }
  }
  // v1.8.0：脚印等持续口令可能覆盖整个登场期。只把同一位关主仍有效的故事附在末尾，
  // 不加入必须项，整段排不下时沿用原有的指令和结果布局。
  if (owner && b?.cue === 'arrival' && world.banner && world.bosses.sourceOf(world.banner) === owner) {
    story = b.line;
  }
  if (lines.length) {
    const instructions = lines.length > 1 || owner || held || evacuating || result ? lines : undefined;
    const shorter = essential.length && essential.length < lines.length ? essential : undefined;
    const orders: Radio = { who, line: lines[0]!, color, duty: !!world.duty, instructions, essential: shorter,
      time: b?.time ?? 0, duration: b?.duration ?? 0, instant: true };
    if (story) return { ...orders, instructions: [...lines, story], withoutStory: orders };
    if (gateCall && gateCall !== who) return { ...orders, who: gateCall, withoutStory: orders };
    return orders;
  }
  if (!b || b.cue === 'defeat' || (b.result && !b.cue) || ((boss || world.evac) && b.who === '避难所 · 撤离频道')) return null;
  if (b.cue === 'lesson' || b.cue === 'arrival') return { ...b, warn: undefined, instant: true, withoutStory: null };
  return b;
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

// v1.8.0：凡是玩家必须看清位置才能正确行动的地面目标，故事和普通技能教学都要让开。
// 包括危险及预警、机关字与安全站位、可交互的落点。普通吸附经验石、友方攻击特效不占位。
// 印字还要先于口令底板占位。大圆按真实圆边判断，安全区中间不能整屏算成障碍。
interface GroundArea extends Rect { glyph?: boolean; inner?: number }

export function coversGround(box: Rect, area: GroundArea): boolean {
  if (box.x >= area.x+area.w || box.x+box.w <= area.x || box.y >= area.y+area.h || box.y+box.h <= area.y) return false;
  if (area.inner === undefined) return true;
  const r = area.w/2;
  const dx = Math.abs(area.x+r-box.x-box.w/2), dy = Math.abs(area.y+r-box.y-box.h/2);
  return Math.hypot(Math.max(0,dx-box.w/2),Math.max(0,dy-box.h/2)) <= r
    && Math.hypot(dx+box.w/2,dy+box.h/2) >= area.inner;
}

export function groundWarnings(world: World, w: number, h: number,
  options: { gem?: World['gems'][number]; marksOnly?: boolean } = {}): GroundArea[] {
  const zoom = world.viewZoom;
  const blocks: GroundArea[] = [];
  const screen = { x:0, y:0, w, h };
  // 视口粗裁边界：世界坐标远离屏幕的实体直接跳过投影与对象分配
  const margin = 360;
  const halfW = (w * 0.5) / zoom + margin;
  const halfH = (h * 0.5) / zoom + margin;
  const minX = world.camera.x - halfW;
  const maxX = world.camera.x + halfW;
  const minY = world.camera.y - halfH;
  const maxY = world.camera.y + halfH;
  const onScreen = (x: number, y: number, pad = 0) => x + pad >= minX && x - pad <= maxX && y + pad >= minY && y - pad <= maxY;
  const reserve = (x: number, y: number, radius: number, x2 = x, y2 = y) => {
    const p = project(world, { x: Math.min(x,x2), y: Math.min(y,y2) }, w,h,zoom);
    const pad = radius * zoom + 4;
    const box = { x: p.x-pad, y: p.y-pad, w: Math.abs(x2-x)*zoom + 2*pad, h: Math.abs(y2-y)*zoom + 2*pad };
    if (coversGround(screen,box)) blocks.push(box);
  };
  const circle = (center: Point, radius: number, inner = 0, glyph = false) => {
    const { x, y } = project(world,center,w,h,zoom);
    const r = radius*zoom + 4;
    const box = { x:x-r, y:y-r, w:2*r, h:2*r, inner:Math.max(0,inner*zoom-4), glyph };
    if (coversGround(screen,box)) blocks.push(box);
  };
  for (const s of world.sealSpots) circle(s,22,0,true);
  for (const s of world.mintSeals) if (!s.used) circle(s,20,0,true);
  // 没有故事或气泡时，口令排版只需印字，省去遍历整场虫群和掉落。
  if (options.marksOnly) return blocks;
  const gate = world.stormGate, evac = world.evac;
  if (gate) circle(gate.owner,gate.outerRadius+12);
  if (evac) circle(evac,evac.radius+7);
  circle({x:0,y:0},world.storm.radius+12,world.storm.radius-2);
  for (const b of world.coverBoards) {
    if (b.broken) continue;
    reserve(b.x-b.w/2,b.y-b.h/2,0,b.x+b.w/2,b.y+b.h/2);
    const ex = world.exposure;
    if (!ex || ex.owner !== b.owner) continue;
    // 与曝光判定一致，板后沿光向延伸 200，板前半个厚度也能站人。
    const dx = Math.cos(ex.angle), dy = Math.sin(ex.angle);
    reserve(b.x-dx*b.h/2,b.y-dy*b.h/2,b.w/2,b.x+dx*200,b.y+dy*200);
  }
  for (const b of world.walls) reserve(b.x-b.w/2-4,b.y-15,0,b.x+b.w/2+4,b.y+15);
  for (const egg of world.eggs) if (!egg.dead && onScreen(egg.x, egg.y, 30)) reserve(egg.x,egg.y,15);
  for (const c of world.chests) if (!c.dead && onScreen(c.x, c.y, 80)) {
    const half = c.radius * (c.big ? 3.3 : 2.6) + 2;
    reserve(c.x,c.y,half,c.x,c.y-(c.armory ? 16 : 0));
  }
  const crate = world.events.crate;
  if (crate) reserve(crate.x,crate.y,CRATE_RADIUS*(crate.warn>0 ? 3 : 2.4));
  for (const g of world.gems) if (!g.dead && g.hot !== undefined && onScreen(g.x, g.y, 48)) reserve(g.x,g.y,g.radius*4+2);
  const gem = options.gem;
  if (gem) reserve(gem.x,gem.y,gem.radius+2+10/zoom);
  for (const e of world.enemies) {
    if (!onScreen(e.x, e.y, 260)) continue;
    if (e.screamPhase === 'channel' && e.def.scream) reserve(e.x,e.y,e.def.scream.ringRadius);
    if (e.fusing && e.def.bomb) reserve(e.x,e.y,e.def.bomb.blastRadius);
    if (e.dashPhase === 'windup') {
      const dash = e.dashProfile;
      const len = Math.min(220, e.speed * dash.speedMul * dash.duration);
      reserve(e.x,e.y,e.radius * 0.4,e.x + e.dashDirX * len,e.y + e.dashDirY * len);
    }
  }
  for (const b of world.blasts) if (onScreen(b.x, b.y, b.radius + 20)) reserve(b.x,b.y,b.radius);
  for (const r of world.bosses.pendingRain()) if (r.t <= 0.7 && onScreen(r.x, r.y, r.r + 20)) reserve(r.x,r.y,r.r);
  for (const p of world.tracePrints) if (onScreen(p.x, p.y, 30)) reserve(p.x,p.y,17);
  for (const p of world.puddles) if (onScreen(p.x, p.y, p.radius + 20)) reserve(p.x,p.y,p.radius);
  for (const wall of world.foldWalls) reserve(wall.x1,wall.y1,wall.thickness+world.player.radius,wall.x2,wall.y2);
  for (const line of world.weftLines) reserve(line.x1,line.y1,8,line.x2,line.y2);
  for (const j of world.jaws) if (!j.hit) {
    // v1.8.0：剪颚两臂会扫到轴线，命中角容差为 0.12。扇形极值在两端或横纵轴方向。
    const from = j.axis-j.spread-0.12, to = j.axis+j.spread+0.12;
    const angles = [from,to];
    const quarter = Math.PI/2;
    for (let k=Math.ceil(from/quarter); k*quarter<=to; k++) angles.push(k*quarter);
    const xs = angles.map(a=>j.len*Math.cos(a)), ys = angles.map(a=>j.len*Math.sin(a));
    reserve(j.cx+Math.min(-18,...xs),j.cy+Math.min(-18,...ys),5,
      j.cx+Math.max(18,...xs),j.cy+Math.max(18,...ys));
  }
  return blocks;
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
  // v1.8.0：顶栏和整组控件共用边界时，重复坐标只试一次，避免反复求同一组导航。
  const xs = new Set([x0, bounds.x, right]), ys = new Set([y0, bounds.y, bottom]);
  for (const b of blocks) {
    if (!b) continue;
    xs.add(Math.floor(b.x - box.w)).add(Math.ceil(b.x + b.w));
    ys.add(Math.floor(b.y - box.h)).add(Math.ceil(b.y + b.h));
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
  bossTop: number | null, progress: Rect | null, blocks: (Rect | null)[], tight: boolean,
): ((occupied: Rect[]) => void) | null {
  const crate = world.events.crate;
  const cx = w / 2, cy = h / 2;
  const top = Math.min(cy, w < 640 ? 137 : 132);
  const bottom = Math.min(h - (bosses.length || h < 520 ? 96 : 40), (bossTop ?? h) - 30);
  const pause = pauseButtonRect(w, h), skill = skillButtonRect(w, h);
  // v1.8.0：沿边、向内和紧凑排布都要保护同一组内容，已画标记按整个图文框占位。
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
      const maxY = x + pad > skill.x && x - pad < skill.x + skill.w ? Math.min(bottom, skill.y - 30) : bottom;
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
    const start = tight ? 0 : 96;
    const bounds = { x: 0, y: start, w, h: (tight ? bossTop ?? h : bottom + 30) - start };
    const avoid = [...blocks, ...placed];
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
