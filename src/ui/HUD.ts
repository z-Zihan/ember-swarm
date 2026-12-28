import { reducedMotion, stormSignal } from '../render/motion';
import { ArmoryCard } from './ArmoryCard';
import { CONFIG } from '../game/config';

import { clamp, formatCount, formatTime } from '../game/math';
import { BattleResults, battleRadio, canTeachBroodBurst, coversGround, crown, evacOrder, freeSpot, groundWarnings, MARKER_SIZE, markerLabelWidth, planPointers, project, SKILL_ACTION, type Radio } from './battleSignals';
import { pactSkillLocked } from '../systems/Rewards';
import type { Enemy } from '../entities/Enemy';
import type { World } from '../game/World';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { drawGlow } from '../render/glow';
import { EVAC_COLOR, type EvacBeacon } from '../systems/Evac';
import { BLOOD_MOON_COLOR, type ArmoryChallenge, type EventBanner } from '../systems/Events';
import { mutationDefOf } from '../systems/Mutations';
import { PASSIVE_DEFS, PASSIVE_IDS, passiveMaxLevel } from '../systems/Passives';
import { joystickRight, JOY_RADIUS, pauseButtonRect, skillButtonRect, type Input } from '../systems/Input';
import { weaponDefOf, weaponRarity } from '../weapons/registry';
import { MAX_WEAPON_LEVEL } from '../weapons/Weapon';
import { drawMutationIcon, drawUpgradeIcon } from './icons';
import { drawIconArt } from './iconArt';
import { drawSkillArt } from './skillArt';
import { RARITY_HEX, TYPE, drawRule, drawSlotFrame, drawTag, drawText, ellipsize, fitTextStyle, measureText, roundPath, setFontScale, tagSize, textBounds, wrapText, type TextStyle, type Rect } from './widgets';

const PAD = 20;
/** v1.7.8：窄屏 HUD 的左右边距；合约明细按战斗时间停留（秒） */
const N_PAD = 12;
const N_CONTRACT_HOLD = 4;
/** v1.7.8：首颗经验石落地后，按战斗时间提示 10 秒，不计暂停时间 */
const GEM_TUT_HOLD = 10;
const GEM_TUT_KEY = 'ember.gemTut';

/** 血条分段数（每段 5%） */
const HP_SEGMENTS = 20;
/** 打字机速度（字/秒） */
const TYPE_CPS = 24;
/** 呼叫方标签先出现，再开始逐字打出正文 */
const TYPE_DELAY = 0.3;
/** 警报横幅时长（秒） */
const WARN_DURATION = 3.4;
type FitsHud = (x: number, y: number, width: number, height: number) => boolean;
/** 武器栏 / 被动栏的位置与格子尺寸 */
const WEAPON_ROW_Y = 112;
const WEAPON_SLOT = 34;
const PASSIVE_ROW_Y = WEAPON_ROW_Y + WEAPON_SLOT + 8;
const PASSIVE_SLOT = 26;
/** 虫潮表所在高度（存活时间下方） */
const METER_Y = 80;
/** 虫潮表尺寸：标签区 + 条 + 百分比区（CSS 像素） */
const METER_LABEL_W = 34;
const METER_BAR_W = 180;
const METER_BAR_H = 5;
const METER_W = METER_LABEL_W + METER_BAR_W + 40;
const METER_H = 16;
/** 虫潮表文本/条宽的刷新间隔（秒）：低频重绘到离屏缓存，每帧只贴图 */
const METER_REFRESH = 0.2;
/** 事件横幅所在高度（虫潮表下方） */
const EVENT_BANNER_Y = 106;
/** 事件状态行（血月潮 / 军械挑战 / 金卡计数）的行距 */
const EVENT_ROW_H = 24;
/** 军械挑战进度条宽度 */
const CHALLENGE_BAR_W = 180;
/** 右上角异变角标：所在高度与格子尺寸 */
const MUTATION_ROW_Y = 86;
const MUTATION_SLOT = 22;
/** 烬环倒计时进入警示色的剩余秒数 */
const STORM_SOON = 10;
/** 圈外警示文案 */
// v1.8.0：区分安全区和撤离信标，圈外受伤时烬环未必在收缩。
const STORM_WARN_TEXT = '烬环外灼烧 · 立即撤入安全区';
const STORM_BURN_PCT = Math.round(CONFIG.storm.outsideDpsRatio * 100);
/** 合约小字：位于烬环倒计时右侧（相对屏幕中线的偏移） */
const CONTRACT_X = 140;
/** 撤离进度条：宽度上限、高度与所在高度（屏幕高度比例） */
const EVAC_BAR_W = 360;
const EVAC_BAR_H = 8;
const EVAC_BAR_Y = 0.38;

/** 字距标签（参考 .h-k）：小号、拉开字距、骨白 72% */
const LABEL: TextStyle = { size: 11, weight: 600, spacing: 0.26, align: 'left', color: rgba(TOKENS.bone, 0.72), shadow: true };

/** 广播、烬环警报或菜单占位时，留住还没读完的提示。 */
export function noticeBlocked(world: World, overlay: boolean): boolean {
  return overlay || evacOrder(world) || !!world.banner || stormSignal(world) > 0;
}

// v1.8.0：候选只记录几何和绘制参数，整组通过后才落笔，试排不能重复消费时间或输入。
interface Warning extends Rect { paint: (y: number) => void }
interface Clock { y: number; boxes: Rect[]; paint: () => void; end: number }
type Block = Rect | null;
function intersects(a: Rect, b: Block): boolean {
  return !!b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

interface SkillHint extends Rect { lines?: string[]; text: string; style: TextStyle }

export class HUD {
  readonly armory = new ArmoryCard();
  readonly results = new BattleResults();
  /** 平滑显示的 HP 比例（掉血时有"延迟扣除"的白条效果） */
  private displayHp = 1;
  private lagHp = 1;
  /** v1.7.8：只比较本局上一次可见的合约进度；首次绘制不是一次进度变化 */
  private contractRun: World | null = null;
  private contractValue = '';
  private contractUntil = 0;
  // v1.8.0：首局提示按战斗时间计，首次合约露出和首次近身各自只触发一次。
  private firstRun = false;
  private extraUntil: number | null = null;
  private broodUntil: number | null = null;
  /** v1.7.8：已看过标记跨局保留；截止时间只属于当前这一局 */
  private gemTutSeen = false;
  private gemTutUntil = 0;
  // v1.8.0：按对象锁定，镜头变化时重算屏幕位置。
  private gemTarget: World['gems'][number] | undefined;
  private gotGemUntil = 0;
  /** 虫潮表离屏缓存（标签 + 条 + 百分比），每 METER_REFRESH 秒重绘一次 */
  private meterCanvas: HTMLCanvasElement | null = null;
  private meterTimer = 0;
  private meterDpr = 0;
  /** 低血暗角渐变缓存：单位圆坐标系（内半径 0.5 → 外半径 1），绘制时按半屏对角线缩放，强度走 globalAlpha */
  private lowHpGrad: CanvasGradient | null = null;

  /** overlay 为 true 时有菜单（暂停 / 升级 / 结算）盖在上面：整个 HUD 不画，避免与菜单标题叠字 */
  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, dt: number, overlay = false, input?: Input): void {
    // 暂停 / 升级 / 结算屏盖在上面时不画 HUD：菜单自带标题与数据，HUD 的计时、血条会透出来
    // 和菜单标题行叠字（360 宽的升级屏最明显）
    if (world.ended) this.results.reset();
    if (overlay) {
      this.armory.hide();
      return;
    }
    this.armory.sync(world);
    // v1.8.0：第一帧和旋转当帧都用当前尺寸。战斗小字保底 11，关键提示用 14 号起排。
    setFontScale(Math.min(w, h) < 720 ? 0.9 : 1, 11);
    try {
      this.drawInner(ctx, world, w, h, dt, input, world.viewZoom);
    } finally {
      setFontScale(1);
    }
  }

  private drawInner(
    ctx: CanvasRenderingContext2D, world: World, w: number, h: number,
    dt: number, input: Input | undefined, zoom: number,
  ): void {
    const p = world.player;
    // v1.8.0：同一批出场顺序同时决定血条、剩余人数与屏外方向。
    const bosses = world.bossesAlive();
    const boss = bosses.at(-1);
    // v1.8.0：实时口令和重要结果优先，待显示的失效说明排在普通插播前，按实际绘制计时。
    if (!world.ended && world.banner?.result) this.results.receive(world.banner.result);
    // v1.8.0：进入范围和技能转好不分先后。第一次同时满足才取代普通技能气泡。
    const close = !world.ended && boss?.def.kind === 'emberbrood'
      && canTeachBroodBurst(world.level.id, world.character.id, world.skill.state.ready && !pactSkillLocked(world))
      && Math.hypot(p.x - boss.x, p.y - boss.y) <= 250;
    if (close) this.broodUntil ??= world.time + 4;
    else if (this.broodUntil !== null) this.broodUntil = 0;
    const burst = close && world.time < this.broodUntil!;
    const key = input?.isTouch ? (joystickRight() ? '左下圆钮' : '右下圆钮') : ' Q ';
    const channel = battleRadio(world, boss, 0, this.results.current, burst ? key : undefined);
    const radio = channel?.instant ? channel : this.armory.feedback ?? channel;
    const hpRatio = clamp(p.hp / p.maxHp, 0, 1);
    this.displayHp += (hpRatio - this.displayHp) * Math.min(1, dt * 20);
    this.lagHp = this.lagHp > this.displayHp ? Math.max(this.displayHp, this.lagHp - dt * 0.6) : this.displayHp;

    this.drawLowHpVignette(ctx, w, h, hpRatio, world.time);
    this.drawXpBar(ctx, world, w);
    // v1.8.0：警报与撤离进度先占位，章节、虫潮表和额外横幅只能用上方的余量。
    const joy = input?.joystick;
    const knob = joy ? { x: joy.x - 17, y: joy.y - 17, w: 34, h: 34 } : null;
    const narrow = w < 640;
    const pending = this.armory.pending;
    const bossTop = boss ? this.drawBossBar(ctx, boss, bosses.length, w, h, knob) : null;
    // v1.8.0：撤离口令读完后，普通播报与联动可以接在击破结果下面，空间不足只保留结果。
    const sharing = !!world.evac && !boss && radio?.instructions?.length === 1 && radio.line === this.results.current?.line;
    const notice = world.links.notice(dt, pending || (!!radio && !sharing) || noticeBlocked(world, false));
    if (notice && sharing) {
      radio.essential = [radio.line];
      radio.instructions = [radio.line, notice];
    }
    // v1.8.0：广播、指针和教学共用本帧的主角与控件占位，脚环和向上跳动的精灵都算在内。
    const pos = project(world, p, w, h, zoom);
    const guard = Math.ceil(32 * zoom + 3);
    const hero = { x: pos.x - guard, y: pos.y - guard, w: guard * 2, h: guard * 2 };
    const stick = joy ? { x: joy.ox - JOY_RADIUS, y: joy.oy - JOY_RADIUS, w: 2 * JOY_RADIUS, h: 2 * JOY_RADIUS } : null;
    // v1.8.0：按绘制入口分级，菜单覆盖时跳过本层。必须项先占位，次要项只用余量。
    // 必须项
    // · 世界层 drawPlayer 的主角、脚环和朝向。drawXpBar 的经验条，drawNarrowHud / drawVitals 的血条、
    //   低血提示及生命数值，clock 的计时、安全区状态和倒计时。drawBossBar 的角标或皇冠、姓名、人数、百分比和血条。
    // · stormWarnings 的撤入指令、距离和伤害，drawStormHint 的方向，drawEvacProgress 的状态、秒数和进度条。
    // · 桌面技能键与状态、首按前的淡环与拖动教学，drawTouch 的暂停键和摇杆头，drawSkillButton 的图标或替身、就绪或冷却，
    //   drawGemTut 的拾取指引和箭头、拾取后标签。ArmoryCard.draw 的卡框、标题、武器等级、按键和两按钮。
    // · v1.8.0：解印点和未用税印由世界层重描，警报、进度、口令底板、柜卡和导航试排时先给印字留位。
    // · planPointers 的屏外关主和信标底盘、皇冠或门、箭头、距离，drawRadio 的即时口令、重要结果和失效说明。
    // 次要项
    // · v1.8.0：登场故事与普通技能气泡互斥，都让开地面预警。焰蛹近身联合提示属于即时口令。
    // · 窄屏或宽屏顶栏的等级、身份、经验数，drawTimer 的波次及关主预告，drawKills 的击杀、drawCombo 的连杀，
    //   两种合约进度、drawChapter 的章节、drawIntensityMeter 的虫潮表及百分比。
    // · drawNarrowObjective / drawEventStatus 的关卡、事件与章节横幅和分隔线、血月、挑战计时与进度、金卡。
    // · 武器与被动图标、槽框和等级刻度、协同、联动通知，空投与箱子导航，drawMutations 的图标、边框和「异变」。
    // · 摇杆外圈、拾取高亮、近圈说明、频道信号条与故事署名、drawWarn 大字和分隔线。
    // · 低血暗角是底色。伤害、治疗、机关和奖励飘字由世界层先画，不参与前景排版。
    const skill = skillButtonRect(w, h), pause = pauseButtonRect(w, h);
    const picked = this.gotGemUntil > world.time && !world.ended && !stormSignal(world);
    const receipt = picked && pending ? { x: 8, y: 77, w: w - 16, h: 22 } : null;
    const candidates = input?.isTouch && !burst ? this.skillHints(ctx, world, w, h, knob) : [null];
    const narrative = radio?.withoutStory !== undefined ? radio : null;
    const gemSpot = this.gemTutUntil > world.time && !world.ended && !stormSignal(world)
      ? this.gemTutorialSpot(world,w,h,zoom) : null;
    const hazards = narrative || candidates[0] || world.sealSpots.length || world.mintSeals.length
      ? groundWarnings(world,w,h,{ gem:gemSpot?.target, marksOnly:!narrative && !candidates[0] }) : [];
    const marks = hazards.filter(b => b.glyph);
    // v1.8.0：印圈挤满极小屏时，撤下教学再试只保留印字和描边，字高下限为 12 像素。
    const letters = marks.map(r => {
      const half = Math.ceil(Math.max(12,14*zoom)/2 + 2);
      return { x:r.x+r.w/2-half, y:r.y+r.h/2-half, w:half*2, h:half*2 };
    });
    // v1.8.0：优先用原位置。两行气泡擦到预警时可收掉两侧留白，字号、行距和箭头都不变。
    const safe = (t: SkillHint | null) => !t || !hazards.some(r => coversGround(t, r));
    const tips = candidates.filter(safe);
    for (const t of candidates) {
      if (!t?.lines || safe(t)) continue;
      const compact = { ...t, x: t.x + 6, w: t.w - 12 };
      if (safe(compact)) tips.push(compact);
    }
    if (!tips.length) tips.push(null);
    // v1.8.0：首按前的淡环先和技能教学一起占位。矮屏压缩环径，控件留在各自半屏。
    const teachMove = this.firstRun && input?.isTouch && !input.joystickStarted && !joy;
    const warnings = this.stormWarnings(ctx, world, w, h, knob, hero);
    const bar = world.evac && this.evacPanel(world, w, h);
    const bars: Block[] = bar ? [bar, { ...bar, y: Math.floor(hero.y - bar.h) }, { ...bar, y: 54 }, { ...bar, y: 77 },
      { ...bar, y: Math.ceil(hero.y + hero.h) }, { ...bar, y: Math.ceil(hero.y + hero.h) + 18 }] : [null];
    // v1.8.0：三枚导航和摇杆同时截断横排时，进度仍显示状态、秒数和进度条。
    if (bar && (marks.length || (knob && (pending || knob.y < hero.y)))) {
      const compact = { x: 6, w: Math.min(bar.w, pause.x - 12), h: 22 };
      for (const y of [32, 77, Math.floor(hero.y) - compact.h, ...(knob ? [Math.ceil(knob.y + knob.h)] : []), Math.ceil(hero.y + hero.h)]) {
        bars.push({ ...compact, y });
      }
      // v1.8.0：三枚导航、印字和警报同时出现时，允许紧凑进度贴着两侧和印字边界排。
      if (marks.length) {
        const edges = new Set([32,54,76]);
        for (const r of [hero,knob,...letters]) {
          if (!r) continue;
          edges.add(Math.floor(r.y));
          edges.add(Math.ceil(r.y+r.h));
        }
        for (const [width,height] of [[244,22],[162,34]] as const) {
          for (const x of [6,w-6-width]) for (const edge of edges) {
            for (const y of [edge,edge-height]) bars.push({ x,y,w:width,h:height });
          }
        }
      }
    }
    const gate = world.stormGate;
    const center = gate && project(world, gate.owner, w, h, zoom);
    const field = gate && center && { ...center, inner: gate.innerRadius * zoom, outer: gate.outerRadius * zoom, side: gate.side };
    const bottom = bossTop ?? h - 6;
    const fits = (box: Block, blocks: Block[]) => !box || (box.x >= 0 && box.y >= 0 && box.x + box.w <= w
      && box.y + box.h <= bottom && !blocks.some(b => intersects(box, b)));
    const normal = this.clock(ctx, world, w, h, false, knob);
    let compact: Clock | undefined;
    const event = !narrow && (this.gotGemUntil <= world.time || stormSignal(world))
      ? this.drawEventStatus(ctx, world, w, Math.min(warnings[0]?.y ?? h, bar?.y ?? h), true) : null;
    const withPointers = !!(boss || world.evac || world.events.crate || world.chests.length);
    const attempt = (withCard: boolean, message: Radio | null, rim: Block, strip: boolean, tight: boolean, hints: (SkillHint | null)[], targets: Rect[] = marks) => {
      const clock = strip ? (compact ??= this.clock(ctx, world, w, h, true, knob)) : normal;
      const header = [...clock.boxes, { x: 0, y: 0, w, h: strip ? clock.y + 12 : narrow ? 54 : 76 }];
      // v1.8.0：给印字让位时进度可能上移到第 77 像素，宽屏左侧仍有分段血条和经验数。
      if (!strip && !narrow) header.push({ x:PAD, y:76, w:w/2-METER_W/2-PAD, h:30 });
      // 第二行右侧可能展开合约进度。用本行的实际标签高度占位，不能在试排后补到教学上。
      if (!strip && narrow) {
        const { h: height } = tagSize(ctx, '合约', { size: TYPE.body });
        header.push({ x: clock.end, y: Math.round(clock.y - height / 2), w: w - clock.end, h: height });
      }
      const eventRect = !strip && event && fits(event, [hero, knob, ...marks]) ? event : null;
      const fixed = [hero, pause, skill, knob, receipt, eventRect, ...header, ...targets];
      for (const progress of bars) {
        if (!fits(progress, fixed)) continue;
        for (const warning of warnings) {
          if (!fits(warning, [...fixed, progress])) continue;
          for (const tip of hints) {
            if (!fits(tip, [...fixed, progress, warning])) continue;
            // 镜头追赶迫使进度离开原位时，广播和指针优先留出原警报的展开空间，避免来回跳位。
            const unfold = !tight && !withCard && progress && progress !== bar && (!knob || knob.y > hero.y);
            const lane = unfold && warning ? warnings[0] ?? null : null;
            const blocks = [warning, progress, tip, ...fixed, lane];
            let guide: Block = null;
            if (teachMove) {
              const area = { x: joystickRight() ? w / 2 : 8, y: 104, w: w / 2 - 8, h: bottom - 104 };
              const x = joystickRight() ? w - 112 : 24;
              guide = (!tight && h >= 400 && freeSpot({ x, y: h - 152, w: 88, h: 94 }, area, blocks))
                || freeSpot({ x, y: bottom - 54, w: 64, h: 52 }, area, blocks);
              if (!guide) continue;
              blocks.push(guide);
            }
            const trial = (card: Block) => {
              const pointers = (rect: Block) => planPointers(ctx, world, bosses, w, h, zoom, bossTop, progress, [...blocks, card, rect], tight);
              const panel = message && this.drawRadio(ctx, message, w, h, bossTop, hero,
                [...blocks, card, rim], boss || world.evac ? r => !!pointers(r) : undefined,
                message === narrative ? r => !hazards.some(zone => coversGround(r,zone)) : undefined);
              if (message && !panel) return null;
              const paintPointers = withPointers ? pointers(panel?.spot ?? null) : null;
              if (withPointers && !paintPointers) return null;
              return { card, warning, progress, tip, guide, clock, strip, eventRect, panel, paintPointers };
            };
            // 卡片和广播都可能改变剩余空位。只有最后选中的卡位才可以交给输入层。
            if (withCard) {
              const candidates = new Map<Rect, NonNullable<ReturnType<typeof trial>>>();
              const card = this.armory.layout(w, h, bottom, blocks, field, r => {
                const plan = trial(r);
                if (plan) candidates.set(r, plan);
                return !!plan;
              }, !tip && (!message || message !== narrative));
              if (card) return candidates.get(card)!;
            } else {
              const plan = trial(null);
              if (plan) return plan;
            }
          }
        }
      }
      return null;
    };
    // v1.8.0：先撤故事再考虑压缩口令，保留首招、机关和结果各自的实际显示时间。
    const plain = radio?.withoutStory === undefined ? radio : radio.withoutStory;
    const essential = plain?.essential ? { ...plain, instructions: plain.essential } : plain;
    const solve = (withCard: boolean) => {
      const strip = (withCard && (picked || h < (narrow ? 520 : 600))) || (knob && knob.y < (narrow ? normal.y + 11 : 106))
        || normal.boxes.some(r => intersects(r, hero));
      const rows = (message: Radio | null, rim: Block, hints: (SkillHint | null)[]) =>
        attempt(withCard, message, rim, strip, false, hints)
        ?? (!strip ? attempt(withCard, message, rim, true, false, hints) : null);
      // 有空间先播故事，播完再教。双关主、击破、军械柜或撤离占位时，指令附带的故事先让给教学。
      const crowded = withCard || bosses.length > 1 || !!this.results.current || !!world.evac;
      if (narrative && !(plain && crowded && tips[0])) {
        const plan = rows(narrative, stick, [null]);
        if (plan) return plan;
      }
      const arrange = (hints: (SkillHint | null)[]) => rows(plain, stick, hints)
        ?? (essential !== plain ? rows(essential, stick, hints) : null)
        ?? (stick ? rows(essential, null, hints) : null)
        ?? (withPointers && !marks.length ? attempt(withCard, essential, null, true, true, hints) : null)
        ?? (plain && !plain.instant ? rows(null, null, hints) : null);
      // v1.8.0：剩下的安全气泡也可能与必需控件冲突。全部位置试完再撤教学，重新排齐所有指令。
      return arrange(tips) ?? (tips[0] ? arrange([null]) : null)
        // v1.8.0：极小屏连印旁都排不下时，先撤教学再试紧凑导航，保留即时口令。
        ?? (marks.length ? attempt(withCard, essential, null, true, true, [null], letters) : null);
    };
    // 全部卡位受阻时保留原预览，下帧重排。受阻结果不计时，不能占用摇杆或创建虚假触区。
    const layout = (pending && solve(true)) || solve(false)
      // 印字与必需控件实在无法同时排下，保留即时指令，不再尝试故事、教学或卡片。
      || (marks.length && essential?.instant && attempt(false, essential, null, true, true, [null], []))
      || attempt(false, null, null, true, true, [null], []);
    if (!layout) {
      // 容器缩到连最小控件都容纳不下时不启用卡片，保留输入、血量及时间，尺寸恢复即重新求解。
      this.armory.hide();
      this.drawNarrowHud(ctx, world, w, h, hpRatio, 0, true, compact!);
      if (input?.isTouch) {
        this.drawTouch(ctx, input, w, h);
        this.drawSkillButton(ctx, world, w, h, null);
      } else if (input) this.drawKeyboardSkill(ctx, world, skill);
      return;
    }
    const { card, warning, progress, tip, guide, clock, strip, eventRect, panel, paintPointers } = layout;
    warning?.paint(warning.y);
    if (progress && world.evac) this.drawEvacProgress(ctx, world, world.evac, progress);
    if (card) this.armory.draw(ctx, card);
    else this.armory.hide();
    const radioRect = panel?.spot ?? null;
    const occupied: Rect[] = card ? [card] : [];
    if (guide) occupied.push(guide);
    paintPointers?.(occupied);
    const ceiling = Math.min(warning?.y ?? h, progress?.y ?? h, radioRect?.y ?? h, tip?.y ?? h, knob?.y ?? h, ...occupied.map(r => r.y), ...marks.map(r => r.y));
    if (narrow || strip) this.drawNarrowHud(ctx, world, w, h, hpRatio, ceiling, strip, clock);
    else {
      this.drawVitals(ctx, world, hpRatio, w);
      this.drawTimer(ctx, world, w, !!boss);
      clock.paint();
      this.drawContract(ctx, world, w);
      this.drawChapter(ctx, world, w);
      if (ceiling > METER_Y + METER_H / 2) this.drawIntensityMeter(ctx, world, w, dt);
      this.drawKills(ctx, world, w);
      if (eventRect) this.drawEventStatus(ctx, world, w, Math.min(warnings[0]?.y ?? h, bar?.y ?? h));
    }
    // v1.8.0：装饰性大字和联动最后才放，不能再从顶栏、警报或教学上方穿过。
    const used = [hero, pause, skill, knob, warning, progress, tip, radioRect, eventRect, ...clock.boxes, ...occupied, ...marks];
    if (radio?.warn && panel && !warning && !progress && !card && h >= 520) {
      this.drawWarn(ctx, radio.warn, radio.color, radio.time, w, h, used);
    }
    if (notice && !sharing) {
      const style = { size: 14, color: TOKENS.signal, weight: 700, shadow: true };
      const box = textBounds(ctx, notice, w / 2, h - 112, style);
      const spot = freeSpot(box, { x: 4, y: 80, w: w - 8, h: bottom - 80 }, used);
      if (spot) {
        used.push(spot);
        drawText(ctx, notice, w / 2 + spot.x - box.x, h - 112 + spot.y - box.y, style);
      }
    }
    panel?.paint();
    if (panel && burst && input?.isTouch && !this.tutSeen) this.finishSkillTut();
    if (radioRect && this.results.current) this.results.markRead(dt);
    if (radioRect && radio === this.armory.feedback) this.armory.markRead(dt);
    if (!world.ended && !stormSignal(world)) {
      if (gemSpot) {
        const gem = this.drawGemTut(ctx, world, w, h, zoom, gemSpot, hero, radioRect, [stick, knob, tip, ...occupied]);
        if (gem) { occupied.push(gem); used.push(gem); }
      }
      if (this.gotGemUntil > world.time) {
        const msg = '捡到了，绿条满就升级';
        const opts = { size: 14, bg: PALETTE.xp, variant: 'outline' } as const;
        const tw = tagSize(ctx, msg, opts).w;
        const x = narrow ? (h < 520 && w < 440 ? N_PAD : (pauseButtonRect(w, h).x - tw) / 2) : (w - tw) / 2;
        const cy = receipt ? receipt.y + 11 : narrow ? 44 : 106;
        used.push({ x, y: cy - 11, w: tw, h: 22 });
        drawTag(ctx, msg, x, cy, opts);
      }
    }
    // v1.8.0：主角、警报、撤离、控件、教学、导航和关主血条必须完整。装备、协同和连杀最后排，
    // 共用本帧的实际占位。空间不足时只收紧或省去冲突的次要项，不回退到被占用的位置。
    if (guide) {
      const radius = guide.h > 52 ? 32 : 14;
      const x = guide.x + guide.w / 2, y = guide.y + radius + 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.42);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      drawText(ctx, '按住拖动', x, guide.y + guide.h - 10, { size: 15, weight: 600, color: TOKENS.bone, shadow: true });
    }
    if (!narrow) {
      const gear: Rect[] = [];
      const fits: FitsHud = (x, y, width, height) => {
        if (x < 0 || y < 0 || x + width > w || y + height > (bossTop ?? h)) return false;
        for (const b of used) {
          if (b && x < b.x + b.w + 2 && x + width + 2 > b.x && y < b.y + b.h + 2 && y + height + 2 > b.y) return false;
        }
        if (stick || world.mutations.length) gear.push({ x, y, w: width, h: height });
        return true;
      };
      this.drawWeapons(ctx, world, fits, strip ? card : null);
      this.drawPassives(ctx, world, h, fits);
      this.drawSynergies(ctx, world, fits);
      if (!strip) this.drawCombo(ctx, world, w, h, fits);
      used.push(...gear);
    }
    const hint = this.drawStormHint(ctx, world, w, h, hero, bossTop, [warning, progress, tip, knob, radioRect, eventRect, ...occupied], used);
    if (hint) used.push(hint);
    // v1.8.0：导航落笔后才知道图文的最终位置。外圈与异变整行只能使用所有必须项之外的空位。
    const top = strip ? clock.y + 12 : narrow ? (ceiling > clock.y + 36 ? 104 : 78) : 88;
    const ring = stick && { x: stick.x - 1, y: stick.y - 1, w: stick.w + 2, h: stick.h + 2 };
    const rim = ring && ring.y >= top && fits(ring, used.filter(r => r !== knob));
    if (rim) used.push(ring);
    if (world.mutations.length) this.drawMutations(ctx, world, w, h, top, bottom, used);
    if (input?.isTouch) {
      this.drawTouch(ctx, input, w, h, !!rim);
      this.drawSkillButton(ctx, world, w, h, tip);
    } else if (input) this.drawKeyboardSkill(ctx, world, skill);
  }

  /** 协同标签：被动栏下方一行彩色小标签，一眼看到当前激活的构筑 */
  private drawSynergies(ctx: CanvasRenderingContext2D, world: World, fits: FitsHud): void {
    const list = world.player.synergies;
    if (list.length === 0) return;
    let x = PAD + 14;
    const y = PASSIVE_ROW_Y + PASSIVE_SLOT + 14;
    for (const s of list) {
      const text = `协同 · ${s.name}`;
      const opts = { size: 10, bg: s.color, alpha: 0.92 };
      const tag = tagSize(ctx, text, opts);
      if (!fits(x, Math.round(y - tag.h / 2), tag.w, tag.h)) break;
      x += drawTag(ctx, text, x, y, opts) + 6;
    }
  }

  /** 连杀计数（爽感反馈）：屏幕中上方大号数字，新击杀时弹一下，窗口快结束前淡出 */
  private drawCombo(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, fits: FitsHud): void {
    const n = world.combo;
    if (n < 5) return;
    if (!this.armory.box && h >= 520 && world.banner?.warn && world.banner.time < WARN_DURATION) return;
    const fade = Math.min(1, world.comboTimer / 0.6);
    const pop = Math.min(1.5, 1 + world.comboPop * 0.18); // 烬环一次烧死几十只时弹跳封顶，免得数字盖住半屏
    const size = Math.round((22 + Math.min(14, n * 0.08)) * pop);
    const y = 152;
    // v1.8.0：按弹跳后的实际数字、下方标签和辉光一起避让，冲突时缩成击杀旁的一枚角标。
    const digits = { size, weight: 800, mono: true, color: PALETTE.emberHot, shadow: true };
    const glow = size * 1.45;
    const half = Math.max(glow, measureText(ctx, `×${n}`, digits) / 2 + 3);
    if (h < 520 || this.armory.box || !fits(w / 2 - half, y - glow, half * 2, glow * 2)) {
      const label = `连杀 ${n}`;
      const opts = { size: 14, align: 'right', variant: 'outline', bg: PALETTE.emberHot, alpha: fade } as const;
      const tag = tagSize(ctx, label, opts);
      const right = w - PAD - 96;
      if (fits(right - tag.w, Math.round(22 - tag.h / 2), tag.w, tag.h)) drawTag(ctx, label, right, 22, opts);
      return;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, PALETTE.emberHot, w / 2, y, glow, 0.55 * fade);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = fade;
    drawText(ctx, `×${n}`, w / 2, y, digits);
    drawText(ctx, '连杀', w / 2, y + size * 0.72, { ...LABEL, size: 10, align: 'center', color: rgba(TOKENS.bone, 0.85) });
    ctx.restore();
  }

  /** 触屏控件：虚拟摇杆（按下时显示，刻意做淡避免遮挡视线）+ 右上角暂停按钮 */
  private drawTouch(ctx: CanvasRenderingContext2D, input: Input, w: number, h: number, rim = false): void {
    const joy = input.joystick;
    if (joy) {
      ctx.save();
      if (rim) {
        // 外圈：细线 + 极淡填充
        ctx.globalAlpha = 0.16;
        ctx.strokeStyle = TOKENS.bone;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(joy.ox, joy.oy, JOY_RADIUS, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 0.05;
        ctx.fillStyle = TOKENS.bone;
        ctx.beginPath();
        ctx.arc(joy.ox, joy.oy, JOY_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
      // 摇杆头：小实心圆 + 细描边
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = TOKENS.signal;
      ctx.beginPath();
      ctx.arc(joy.x, joy.y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#fff1c9';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
    const r = pauseButtonRect(w, h);
    ctx.save();
    ctx.fillStyle = rgba(TOKENS.ink, 0.6);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = rgba(TOKENS.bone, 0.3);
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    ctx.fillStyle = TOKENS.bone;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    ctx.fillRect(cx - 7, cy - 8, 5, 16);
    ctx.fillRect(cx + 2, cy - 8, 5, 16);
    ctx.restore();
  }

  /** v1.7.8：在模拟子步结束时检查经验到账，避免同一步拾取并升级、还没画 HUD 就进了选卡页。 */
  updateGemTut(world: World, prevXp: number, prevLevel: number): void {
    if (world.spawner.level?.id !== 'l01' || this.gemTutSeen) return;
    const p = world.player;
    if (p.xp <= prevXp && p.level <= prevLevel) {
      // v1.7.8：超时只停止绘制，保留截止时间以免本局重复提示；经验到账才算学会。
      if (!world.ended && this.gemTutUntil === 0 && world.gems.some(g => !g.dead && g.hot === undefined)) {
        this.gemTutUntil = world.time + GEM_TUT_HOLD;
      }
      return;
    }
    this.gemTarget = undefined;
    this.gemTutUntil = 0;
    this.gotGemUntil = world.time + 1.5;
    this.gemTutSeen = true;
    try { localStorage.setItem(GEM_TUT_KEY, '1'); } catch { /* 存储不可用，本次打开仍只教一次 */ }
  }

  // v1.8.0：仅从当前可见的普通石里按掉落顺序选；新石更近、数组重排都不换目标。
  // v1.8.0：排版与高亮锁定同一颗石头，避免教学换边时遮住正要捡的目标。
  private gemTutorialSpot(world: World, w: number, h: number, zoom: number) {
    const screen = (g: World['gems'][number]) => {
      const point = project(world, g, w, h, zoom);
      point.y += Math.sin(g.age * 5 + g.x * 0.05) * 1.5 * zoom;
      return point;
    };
    const visible = (g: World['gems'][number]) => {
      if (g.dead || g.hot !== undefined) return false;
      const { x, y } = screen(g);
      return x >= 0 && x < w && y >= 0 && y < h;
    };
    if (!this.gemTarget || !world.gems.includes(this.gemTarget) || !visible(this.gemTarget)) {
      this.gemTarget = world.gems.find(visible);
    }
    const target = this.gemTarget;
    return target ? { target, ...screen(target) } : null;
  }

  private drawGemTut(
    ctx: CanvasRenderingContext2D, world: World, w: number, h: number, zoom: number,
    spotInfo: {target: World['gems'][number]; x: number; y: number}, hero: Rect, radio: Rect | null, controls: (Rect | null)[],
  ): Rect | null {
    const { target, x, y } = spotInfo;

    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(world.time * 5);
    const radius = target.radius * zoom + 5 + 5 * pulse;
    ctx.save();
    // 吸到脚边时只画角色轮廓以外的环，不在小人脸上闪。
    for (const block of [radio, hero, this.armory.box]) {
      if (!block) continue;
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(block.x, block.y, block.w, block.h);
      ctx.clip('evenodd');
    }
    ctx.strokeStyle = rgba(target.color, 0.65 + 0.35 * pulse);
    ctx.lineWidth = 2 + pulse;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const text = '走过去拾取';
    const style: TextStyle = { ...LABEL, size: TYPE.body, spacing: 0.04, align: 'center', color: TOKENS.bone };
    const half = measureText(ctx, text, style) / 2 + 4;
    // v1.8.0：为箭头也留出空间。先贴着目标放，周围都被挡住时沿所有障碍的边找空隙。
    const reach = Math.ceil(radius + 2);
    const box = { x: x - half, y: y - reach - 32, w: half * 2, h: 32 };
    const stone = { x: x - reach, y: y - reach, w: reach * 2, h: reach * 2 };
    const blocks = [hero, radio, skillButtonRect(w, h), pauseButtonRect(w, h), ...controls];
    const bounds = { x: 0, y: 104, w, h: h - 104 };
    const spot = freeSpot(box, bounds, [...blocks, stone])
      ?? freeSpot(box, bounds, blocks)
      ?? freeSpot(box, { x: 0, y: 0, w, h }, blocks);
    if (!spot) return null;
    const tx = spot.x + half, ty = spot.y + 16;
    if (Math.abs(y - ty) > 40 || Math.abs(x - tx) > 16) {
      ctx.save();
      ctx.translate(tx, ty + (y > ty ? 11 : -11));
      ctx.rotate(Math.atan2(y - ty, x - tx));
      ctx.fillStyle = PALETTE.xp;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-3, -4);
      ctx.lineTo(-3, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    drawText(ctx, text, tx, ty, style);
    return spot;
  }

  // v1.8.0：技能教学仅在开局就绪且有空位时首播，成功释放或实画起满十秒后本机不再教。
  private tutSeen = false;
  private tutUntil = 0;
  private tutChecked = false;
  private static tutKey = 'ember.skillTut';
  private shouldShowSkillTut(world: World, ready: boolean): boolean {
    if (this.tutSeen) return false;
    if (!this.tutChecked) {
      this.tutChecked = true;
      try { this.tutSeen = localStorage.getItem(HUD.tutKey) === '1'; } catch { /* 禁用存储时本次仍教一次 */ }
      if (this.tutSeen) return false;
    }
    // 触屏按下或键盘施放可能先于本帧的模拟和首次就绪绘制。只认成功释放。
    if (world.skill.lastCastAt >= 0) { this.finishSkillTut(); return false; }
    if (!ready || world.rewards.pact?.def.op === 'pactSilence') return false;
    // v1.8.0：普通教学只在开局前 45 秒首播，十秒读完仍早于最早的 60 秒副将。
    // 过期和撤离时不补播、不记已学。已画过的仍按原截止时间，焰蛹近身指令单独处理。
    if (!this.tutUntil && (world.time >= 45 || world.evac)) return false;
    if (this.tutUntil && world.time > this.tutUntil) { this.finishSkillTut(); return false; }
    return true;
  }

  /** 教学结束（放过一次或超时）：内存标记 + 写入本机，刷新后不再教 */
  private finishSkillTut(): void {
    this.tutSeen = true;
    try { localStorage.setItem(HUD.tutKey, '1'); } catch { /* ignore */ }
  }

  // v1.8.0：只占实际绘制的气泡，同一帧只结算一次教学状态。
  private skillHints(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, knob: Block): (SkillHint | null)[] {
    if (world.ended || evacOrder(world) || !this.shouldShowSkillTut(world, world.skill.state.ready)) return [null];
    const r = skillButtonRect(w, h);
    // v1.8.0：教学只有两行高度，技能短句里的逗号不能再拆出第三行。
    // v1.8.0：先统一到右侧技能坐标求候选，再整组镜像回实际触区。
    const mirror = joystickRight();
    if (mirror) {
      r.x = w - r.x - r.w;
      if (knob) knob = { ...knob, x: w - knob.x - knob.w };
    }
    const lines = [mirror ? '被围时按左下圆钮' : '被围时按右下圆钮', `${SKILL_ACTION[world.character.skill.kind]} ↓`];
    const text = lines.join('，');
    const style: TextStyle = { size: 14, weight: 700, spacing: 0.02, align: 'center', color: TOKENS.ink };
    const tw = measureText(ctx, text, style);
    const tip = { text, style, x: Math.max(8, r.x + r.w / 2 - tw - 14), y: r.y - 44, w: tw + 28, h: 32 };
    const width = Math.max(...lines.map(line => measureText(ctx, line, style))) + 28;
    const small = { ...tip, lines, x: w - width - 6, w: width };
    const options = [tip, small, { ...small, x: 6 }];
    if (knob) options.push({ ...small, x: knob.x - width - 2 }, { ...small, y: knob.y - 34 },
      { ...small, y: knob.y + knob.h + 2 });
    options.push({ ...small, y: r.y - 33 }, { ...small, y: tip.y - 34 }, { ...small, x: 6, y: r.y - 33 });
    if (mirror) for (const option of options) option.x = w - option.x - option.w;
    return options;
  }

  // v1.8.0：复用技能预留区，键盘提示始终静态，减闪与普通模式一致。
  private drawKeyboardSkill(ctx: CanvasRenderingContext2D, world: World, r: Rect): void {
    const s = world.skill.state;
    const sealed = world.rewards.pact?.def.op === 'pactSilence';
    const color = s.ready && !sealed ? TOKENS.signal : TOKENS.bone;
    const x = r.x + r.w / 2;
    drawText(ctx, 'Q / 空格', x, r.y + 20, { size: 13, weight: 700, color: TOKENS.bone, shadow: true });
    const text = sealed ? '已禁用' : s.ready ? '已就绪' : `冷却${Math.ceil(s.cooldownLeft)}秒`;
    const opts = { size: 11, bg: color, h: 22 };
    drawTag(ctx, text, x - tagSize(ctx, text, opts).w / 2, r.y + 43, opts);
  }

  /** 触屏技能按钮：摇杆对侧下角圆形，就绪时琥珀光、冷却时扇形遮罩 */
  private drawSkillButton(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, tip: SkillHint | null): void {
    const sk = world.skill;
    const r = skillButtonRect(w, h);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const rad = r.w / 2 - 4;
    const prog = sk.state.progress;
    const sealed = world.rewards.pact?.def.op === 'pactSilence';
    const ready = sk.state.ready && !sealed;
    ctx.save();
    // 外圈
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
    // 图标按透明轮廓离屏烘焙辉光，避免每帧模糊或在中心叠圆形光斑。
    ctx.strokeStyle = ready ? world.character.color : rgba(TOKENS.bone, 0.3);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
    // 冷却扇形（从顶部顺时针，随进度缩小）
    if (!ready) {
      ctx.fillStyle = rgba(TOKENS.ink, 0.75);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad - 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - prog));
      ctx.closePath();
      ctx.fill();
    }
    if (ready) {
      // v1.8.0：已解码的技能图带烘焙辉光，沿刚画出的圆盘裁剪，不伸进上方气泡或指令。
      ctx.save();
      ctx.clip();
      // 图标：有专属技能图（public/skills/<角色>.webp）就画图；没加载好时回落到主角色的小人
      if (!drawSkillArt(ctx, world.character.id, cx, cy - 5, rad * 0.7, world.character.color)) {
        ctx.fillStyle = world.character.color;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, rad * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = world.character.coreColor;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, rad * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      drawText(ctx, '可用', cx, cy + 16, { size: 14, weight: 800, spacing: 0.2, align: 'center', color: TOKENS.bone });
    } else if (sealed) {
      drawText(ctx, '已禁用', cx, cy, { size: 14, weight: 700, color: TOKENS.bone });
    } else {
      // Codex：冷却时中央画整数秒
      drawText(ctx, String(Math.ceil(sk.state.cooldownLeft)), cx, cy - 6, { size: 22, weight: 800, mono: true, align: 'center', color: TOKENS.bone });
      drawText(ctx, '技能', cx, cy + 13, { size: 14, weight: 700, color: TOKENS.bone });
    }
    // v1.8.0：第一次真正画出才起算十秒，登场故事和预警让教学延后时不能直接算作看过。
    if (tip) {
      if (!this.tutUntil) this.tutUntil = world.time + 10;
      ctx.globalAlpha = 0.96;
      roundPath(ctx, tip.x, tip.y, tip.w, tip.h, 8);
      ctx.fillStyle = TOKENS.signal;
      ctx.fill();
      ctx.restore();
      if (tip.lines) tip.lines.forEach((line, i) => drawText(ctx, line, tip.x + tip.w / 2, tip.y + 8 + 16 * i, tip.style));
      else drawText(ctx, tip.text, tip.x + tip.w / 2, tip.y + 17, tip.style);
      ctx.save();
    } else if (!ready && !sealed && this.tutUntil !== 0 && !this.tutSeen) {
      // 放过一次了：记下来，以后不再教
      this.finishSkillTut();
    }
    // 就绪提示
    if (ready) {
      ctx.globalAlpha = reducedMotion ? 0.7 : 0.5 + 0.3 * Math.sin(world.time * 6);
      ctx.strokeStyle = world.character.coreColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      // v1.8.0：就绪描边也要落在技能按钮占位内。
      ctx.arc(cx, cy, rad + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // v1.8.0：先确定计时、安全区文字和字形边界。卡片占上排时两项并入血量行，
  // 卡片收起时重新试排正常的第二行；不允许在警报已画完后恢复一行文字。
  private clock(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, strip: boolean, knob: Block): Clock {
    const storm = world.storm;
    const next = storm.nextShrinkIn;
    const soon = storm.shrinking || (next !== null && next <= STORM_SOON);
    const value = storm.shrinking ? '收缩中' : next === null ? '已稳定' : formatTime(Math.ceil(next));
    const label = soon && !storm.shrinking ? '安全区将缩' : '安全区';
    const color = soon ? PALETTE.hp : TOKENS.bone;
    const alpha = storm.shrinking && !reducedMotion ? 0.65 + 0.35 * Math.abs(Math.sin(world.time * 6)) : 1;
    const time = formatTime(world.time);
    const pause = pauseButtonRect(w, h);
    const y = strip ? (knob && knob.y < 25 ? Math.ceil(knob.y + knob.h + 12) : Math.min(16, (knob?.y ?? 28) - 11))
      : Math.max(48, pause.y + pause.h + 12);
    const boxes: Rect[] = [], draws: (() => void)[] = [];
    const put = (text: string, x: number, cy: number, style: TextStyle) => {
      const box = textBounds(ctx, text, x, cy, style);
      boxes.push(box);
      draws.push(() => drawText(ctx, text, x, cy, style));
      return box.x + box.w;
    };
    let end: number;
    if (w < 640 || strip) {
      const tight = strip && w < 380;
      const start = put(strip && w >= 640 ? `LV ${world.player.level} · ${time}` : time, tight ? 6 : N_PAD, y,
        { size: tight ? 12 : strip ? 14 : 20, weight: 600, mono: true, align: 'left', color: TOKENS.bone, shadow: true });
      end = put((tight ? '安全区' : label) + ' ' + value, start + (tight ? 4 : 14), y, { ...LABEL, size: tight ? 12 : TYPE.body,
        spacing: tight ? 0 : 0.02, mono: !storm.shrinking && next !== null, color, alpha });
    } else {
      put(time, w / 2, 52, { size: 30, weight: 600, mono: true, spacing: 0.04, color: TOKENS.bone, shadow: true });
      const x = w / 2 + 62;
      put(label, x, 45, { ...LABEL, size: 14, spacing: 0, color: soon ? PALETTE.hp : TOKENS.steel });
      end = put(value, x, 60, { size: 14, weight: 600, mono: !storm.shrinking && next !== null,
        align: 'left', color, shadow: true, alpha });
    }
    return { y, boxes, end, paint: () => draws.forEach(draw => draw()) };
  }

  // v1.8.0：首次实际画到合约才计时，进度变化、旋转屏幕都不续期。
  private contractLabel(world: World): string {
    if (world.contract.done) return '合约 ✓';
    if (world.contract.failed) return '合约 ×';
    if (this.firstRun && world.time < (this.extraUntil ??= world.time + N_CONTRACT_HOLD)) return '额外任务';
    return '合约';
  }

  /** 烬环倒计时右侧：本局合约（小标签 + 名称与进度；达成转金色、失败转灰） */
  private drawContract(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const c = world.contract;
    const def = c.def;
    const progress = def.progress(world);
    const value = c.done ? `${def.name} · 达成` : c.failed ? `${def.name} · 失败` : progress ? `${def.name} ${progress}` : def.name;
    // 窄屏（手机竖屏）：压成一行右对齐放在击杀数下方，避免与击杀数 / 暂停按钮挤在一起
    if (w < 640) {
      // 右侧给触屏暂停按钮留位
      drawText(ctx, `合约 ${value}`, w - PAD - 58, 122, { ...LABEL, size: 10, spacing: 0.12, align: 'right', color: c.done ? PALETTE.gold : c.failed ? TOKENS.steel : TOKENS.bone });
      return;
    }
    const x = w / 2 + CONTRACT_X;
    drawText(ctx, this.contractLabel(world), x, 45, { ...LABEL, size: 14, spacing: 0.05, color: c.done ? PALETTE.gold : TOKENS.steel });
    const label: TextStyle = { size: 14, weight: 600 };
    const available = w - PAD - measureText(ctx, formatCount(world.kills), { size: 30, mono: true, weight: 600 }) - x - 6;
    const suffix = value.slice(def.name.length);
    const name = ellipsize(ctx, def.name, available - measureText(ctx, suffix, label), label);
    drawText(ctx, name + suffix, x, 60, {
      ...label,
      align: 'left',
      color: c.done ? PALETTE.gold : c.failed ? TOKENS.steel : TOKENS.bone,
      alpha: c.failed ? 0.6 : 1,
      shadow: true,
    });
  }

  /**
   * 撤离进度条（屏幕中上方）：标签 + 状态（坚守中 / 离开信标·进度暂停）+ 绿色进度条 + 已坚守秒数。
   * 撤离成功后满条停留到结算。
   */
  // v1.8.0：试排和实画共用整块进度底板。
  private evacPanel(world: World, w: number, h: number): Rect {
    const bw = Math.min(EVAC_BAR_W, w - 32);
    const y = Math.round(h * (w < 640 && h >= 520 && !stormSignal(world) ? 0.27 : EVAC_BAR_Y));
    return { x: Math.round(w / 2 - bw / 2) - 6, y: y - 23, w: bw + 12, h: EVAC_BAR_H + 28 };
  }

  private drawEvacProgress(ctx: CanvasRenderingContext2D, world: World, evac: EvacBeacon, panel: Rect): void {
    const compact = panel.h < 36;
    // v1.8.0：印字截断整行时，状态仍在首行，秒数和进度条并排移到第二行。
    const folded = panel.h === 34;
    const x = panel.x + 6, y = panel.y + (compact && !folded ? 17 : 23), bw = panel.w - 12;
    const cy = panel.y + (compact ? 8 : 11), height = compact ? 4 : EVAC_BAR_H;
    const track = folded ? bw - 78 : bw;
    ctx.fillStyle = rgba(TOKENS.ink, 0.92);
    ctx.fillRect(panel.x, panel.y, panel.w, panel.h);
    const done = world.evacuated;
    const inside = evac.inside || done;
    drawText(ctx, '撤离进度', x, cy, { ...LABEL, spacing: 0.06, size: 14, color: EVAC_COLOR });
    // v1.8.0：仅在撤离口令有效时引导进圈。部署和顿帧时 inside 尚未更新，脚下已经是信标时不催人走。
    const enter = !inside && !world.bossesAlive().length && evacOrder(world)
      && Math.hypot(world.player.x - evac.x, world.player.y - evac.y) > evac.radius;
    const status = done ? '撤离成功' : world.player.dead ? '未能撤离' : inside ? '正在守信标'
      : enter ? '进绿圈守信标' : compact ? '进度暂停' : '离开光圈 · 进度暂停';
    drawText(ctx, status, x + 70, cy, {
      size: 14,
      weight: 600,
      spacing: 0.1,
      align: 'left',
      color: inside ? TOKENS.bone : PALETTE.hp,
      alpha: inside || reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(world.time * 5)),
      shadow: true,
    });
    const hold = evac.holdTime;
    drawText(ctx, `${Math.floor(evac.progress)} / ${hold}s`, x + bw, folded ? cy + 17 : cy, {
      size: 14,
      mono: true,
      align: 'right',
      color: TOKENS.bone,
      shadow: true,
    });
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(x, y, track, height);
    ctx.fillStyle = inside ? EVAC_COLOR : rgba(EVAC_COLOR, 0.45);
    ctx.fillRect(x, y, Math.round(track * evac.ratio), height);
    ctx.strokeStyle = rgba(TOKENS.bone, 0.24);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, track - 1, height - 1);
    // 每 10 秒一道刻度
    ctx.fillStyle = rgba(TOKENS.ink, 0.9);
    for (let i = 1; i < hold / 10; i++) ctx.fillRect(x + Math.round((track * i * 10) / hold), y, 1, height);
  }

  /** 计时器左侧：当前章节（「第 N 章」小标签 + 章节短字，章节色），与右侧烬环倒计时对称 */
  private drawChapter(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const ch = world.chapters;
    // v1.1.0 关卡模式：窄屏也常驻「第 N 关 · 关卡名 · 难度」（关卡色），放在计时器下方
    if (w < 640 && world.level) {
      const d = world.difficultyTier;
      const label = `第 ${world.levelIndex + 1} 关 · ${world.level.name}${d > 0 ? ` · ${['', '困难', '噩梦'][d]}` : ''}`;
      // 手机竖屏：关卡名开局有横幅播报、暂停页也写着，这里不再常驻，把位置让给合约
      void label;
      return;
    }
    // 窄屏：章节名会压到血量数字，改为不常驻（章节切换仍有横幅播报）
    if (w < 640) return;
    const x = w / 2 - 62;
    drawText(ctx, `第 ${Math.max(0, ch.index) + 1} 章`, x, 45, { ...LABEL, size: 10, spacing: 0.3, align: 'right', color: TOKENS.steel });
    drawText(ctx, ch.current.short, x, 60, { size: 12, weight: 600, align: 'right', color: ch.current.color, shadow: true });
  }

  /**
   * 存活时间下方的虫潮表：标签「虫潮」+ 余烬色窄条 + 百分比。
   * 文本与条宽每 METER_REFRESH 秒重绘到离屏画布，每帧只做一次 drawImage；
   * 血月潮期间额外叠一圈红色脉冲描边（描边是纯图形，逐帧绘制以保证脉冲流畅）。
   */
  private drawIntensityMeter(ctx: CanvasRenderingContext2D, world: World, w: number, dt: number): void {
    // 窄屏：虫潮表会压到血条，改成屏幕顶中一条细进度条（无标签）
    if (w < 640) {
      const bw = 120;
      const x = w / 2 - bw / 2;
      ctx.fillStyle = rgba(TOKENS.ink, 0.7);
      ctx.fillRect(x, 8, bw, 4);
      ctx.fillStyle = world.events.bloodMoonActive ? BLOOD_MOON_COLOR : PALETTE.emberHot;
      ctx.fillRect(x, 8, Math.max(2, bw * world.spawner.intensity), 4);
      return;
    }
    const dpr = ctx.getTransform().a || 1;
    this.meterTimer -= dt;
    if (!this.meterCanvas || this.meterDpr !== dpr || this.meterTimer <= 0) {
      this.meterTimer = METER_REFRESH;
      this.renderMeter(world.spawner.intensity, dpr);
    }
    const canvas = this.meterCanvas;
    if (!canvas) return;
    const left = Math.round(w / 2 - METER_W / 2);
    const top = Math.round(METER_Y - METER_H / 2);
    ctx.drawImage(canvas, left, top, METER_W, METER_H);

    if (world.events.bloodMoonActive) {
      const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(world.time * 8);
      const bx = left + METER_LABEL_W;
      const by = Math.round(METER_Y - METER_BAR_H / 2);
      ctx.save();
      ctx.strokeStyle = BLOOD_MOON_COLOR;
      ctx.globalAlpha = 0.18 + 0.18 * pulse;
      ctx.lineWidth = 5;
      ctx.strokeRect(bx - 2.5, by - 2.5, METER_BAR_W + 5, METER_BAR_H + 5);
      ctx.globalAlpha = 0.45 + 0.55 * pulse;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx - 2.5, by - 2.5, METER_BAR_W + 5, METER_BAR_H + 5);
      ctx.restore();
    }
  }

  /** 把虫潮表画进离屏缓存（CSS 像素坐标，按 dpr 放大保证清晰） */
  private renderMeter(intensity: number, dpr: number): void {
    let c = this.meterCanvas;
    if (!c || this.meterDpr !== dpr) {
      c = document.createElement('canvas');
      c.width = Math.ceil(METER_W * dpr);
      c.height = Math.ceil(METER_H * dpr);
      this.meterCanvas = c;
      this.meterDpr = dpr;
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, METER_W, METER_H);
    const ratio = clamp(intensity, 0, 1);
    const cy = METER_H / 2;
    drawText(g, '虫潮', 0, cy, { ...LABEL, size: 10, spacing: 0.3 });
    const bx = METER_LABEL_W;
    const by = Math.round(cy - METER_BAR_H / 2);
    g.fillStyle = rgba(TOKENS.ink, 0.7);
    g.fillRect(bx, by, METER_BAR_W, METER_BAR_H);
    g.fillStyle = ratio >= 0.75 ? PALETTE.burn : PALETTE.ember;
    g.fillRect(bx, by, Math.round(METER_BAR_W * ratio), METER_BAR_H);
    g.strokeStyle = rgba(TOKENS.bone, 0.24);
    g.lineWidth = 1;
    g.strokeRect(bx + 0.5, by + 0.5, METER_BAR_W - 1, METER_BAR_H - 1);
    // 25% 刻度
    g.fillStyle = rgba(TOKENS.ink, 0.9);
    for (let i = 1; i < 4; i++) g.fillRect(bx + Math.round((METER_BAR_W * i) / 4), by, 1, METER_BAR_H);
    drawText(g, `${Math.round(ratio * 100)}%`, METER_W, cy, {
      size: 10,
      mono: true,
      align: 'right',
      color: ratio >= 0.75 ? PALETTE.burn : TOKENS.boneDim,
      shadow: true,
    });
  }

  /** 玩家在烬环外：屏幕上方脉动警示 + 距安全区距离 */
  private stormWarnings(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, knob: Block, hero: Rect): (Warning | null)[] {
    const storm = world.storm;
    if (stormSignal(world) <= 0) return [null];
    const p = world.player;
    const alpha = reducedMotion ? 1 : storm.warn * (0.7 + 0.3 * Math.abs(Math.sin(world.time * 6)));
    const y = h * 0.3;
    const style: TextStyle = { size: 18, weight: 800, spacing: 0.16, color: PALETTE.hp, alpha, shadow: true };
    const title = reducedMotion ? '出圈灼烧 · 立即撤入安全区' : STORM_WARN_TEXT;
    const out = Math.max(0, Math.round((Math.hypot(p.x, p.y) - storm.radius) / 10));
    const distance = `距安全区 ${out}m · 每秒烬烧 ${STORM_BURN_PCT}% 生命`;
    const detail: TextStyle = {
      size: 14,
      weight: 600,
      spacing: 0.04,
      color: TOKENS.bone,
      alpha: reducedMotion ? 1 : storm.warn,
      shadow: true,
    };
    // v1.8.0：两行、紧凑一行和摇杆上下两侧都只是候选，外层用同一组矩形验证。
    const tw = measureText(ctx, title, style);
    const width = Math.max(tw + 24, measureText(ctx, distance, detail));
    const full: Warning = { x: (w - width) / 2, y: y - 19, w: width, h: 51, paint: top => {
      drawText(ctx, title, w / 2, top + 19, style);
      drawRule(ctx, w / 2 - tw / 2 - 12, top + 1, tw + 24, PALETTE.hp, alpha);
      drawText(ctx, distance, w / 2, top + 41, detail);
    } };
    const action = '出圈！立即撤入安全区';
    const report = w < 375 ? `距安全区 ${out}m·每秒烬烧${STORM_BURN_PCT}%生命` : distance;
    const size = w < 375 ? 12 : 14;
    const a = { ...style, size, spacing: 0 };
    const b = { ...detail, size, spacing: 0 };
    const aw = measureText(ctx, action, a);
    const bw = measureText(ctx, report, b);
    const span = aw + 10 + bw, x = (w - span) / 2;
    const small: Warning = { x, y: y - 18, w: span, h: 18, paint: top => {
      drawText(ctx, action, x + aw / 2, top + 9, a);
      drawText(ctx, report, x + aw + 10 + bw / 2, top + 9, b);
    } };
    const choices = [full, small];
    if (knob) choices.push({ ...small, y: Math.ceil(knob.y + knob.h) + 1 }, { ...small, y: Math.floor(knob.y) - 19 });
    choices.push({ ...small, y: 77 }, { ...small, y: Math.round(h * EVAC_BAR_Y) - 42 });
    // 贴着上沿的摇杆或追赶中的镜头可能截断整行，保留动作和伤害并排到暂停键左侧。
    const half = Math.max(aw, bw);
    const folded = (left: number, top: number): Warning => ({ x: left, y: top, w: half, h: 32, paint: () => {
      drawText(ctx, action, left + half / 2, top + 8, a);
      drawText(ctx, report, left + half / 2, top + 24, b);
    } });
    choices.push({ ...small, y: 54 }, { ...small, y: Math.ceil(hero.y + hero.h) });
    const obstacle = knob && knob.y < hero.y ? knob : hero;
    const left = obstacle.x + obstacle.w / 2 < w / 2 ? w - half - 6 : 6;
    for (const top of [54, 77, 90, 32, Math.floor(hero.y - 32)]) choices.push(folded(left, top));
    return choices;
  }

  /** 顶部贯穿的细经验条：琥珀填充 + 每 10% 一道刻度 */
  private drawXpBar(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const p = world.player;
    const ratio = clamp(p.xp / p.xpToNext, 0, 1);
    const h = 4;
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = rgba(TOKENS.bone, 0.1);
    ctx.fillRect(0, h, w, 1);
    ctx.fillStyle = PALETTE.xp;
    ctx.fillRect(0, 0, w * ratio, h);
    ctx.fillStyle = rgba(TOKENS.ink, 0.8);
    for (let i = 1; i < 10; i++) ctx.fillRect(Math.round((w * i) / 10), 0, 1, h);
  }

  /**
   * v1.7.8：顶部经验条下只排三行，不随装备数、协同数或事件数向下堆叠。
   * 第 1 行：等级、血量、临时连杀角标，右侧留给暂停键。
   * 第 2 行：计时、烬环、合约；第 3 行留给当前机制，没有目标时留空。
   */
  private drawNarrowHud(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, hpRatio: number, ceiling: number, strip: boolean, clock: Clock): void {
    const p = world.player;
    const crit = hpRatio <= 0.35;
    const pb = pauseButtonRect(w, h);
    const rightLimit = pb.x - 8;
    const y1 = strip ? clock.y : 22;

    // v1.7.8：从两端排版，只让中间的分段血条伸缩，不让 HP 或连杀伸进暂停键。
    clock.paint();
    const tw = strip ? clock.end - N_PAD : drawTag(ctx, `LV ${p.level}`, N_PAD, y1, { size: TYPE.body, mono: true });
    let hpRight = rightLimit;
    // v1.8.0：窄横屏也要保留总击杀，和连杀分开标识。
    if (!strip && h < 520 && w < 440) {
      drawTag(ctx, `击杀 ${world.kills}`, hpRight, 44, { size: 14, align: 'right', bg: TOKENS.bone });
    } else if (strip ? w >= 640 : h < 520) {
      hpRight -= drawTag(ctx, `击杀 ${world.kills}`, hpRight, y1, { size: 14, align: 'right', bg: TOKENS.bone }) + 8;
    }
    const hpText = `${crit && reducedMotion ? '低血' : crit ? '! HP' : 'HP'} ${Math.max(0, Math.ceil(p.hp))}/${p.maxHp}`;
    const hpStyle: TextStyle = {
      size: strip && w < 380 ? 12 : TYPE.body, weight: 700, mono: true, align: 'right', color: crit ? PALETTE.hp : TOKENS.bone, shadow: true,
      alpha: crit && !reducedMotion ? 0.65 + 0.35 * Math.abs(Math.sin(world.time * 5)) : 1,
    };
    const barX = N_PAD + tw + (strip ? 4 : 8);
    // v1.8.0：为低血文字和数字留足宽度，连杀先收紧字号，再省掉标签。
    if (world.combo >= 5 && (this.armory.box || h < 520 || !(world.banner?.warn && world.banner.time < WARN_DURATION))) {
      const room = hpRight - barX - measureText(ctx, hpText, hpStyle) - 8;
      const label = `连杀 ${world.combo}`;
      const badge = { size: TYPE.body, align: 'right', variant: 'outline', bg: PALETTE.emberHot, alpha: clamp(world.comboTimer / 0.6, 0, 1) } as const;
      const small = tagSize(ctx, label, badge).w > room ? { ...badge, size: 12 } : badge;
      const fit = tagSize(ctx, label, small).w <= room ? label : `×${world.combo}`;
      if (tagSize(ctx, fit, small).w <= room) hpRight -= drawTag(ctx, fit, hpRight, y1, small) + 8;
    }
    const barW = Math.max(0, hpRight - measureText(ctx, hpText, hpStyle) - 8 - barX);
    const gap = Math.min(2, barW / (2 * HP_SEGMENTS));
    const segW = (barW - (HP_SEGMENTS - 1) * gap) / HP_SEGMENTS;
    for (let i = 0; i < HP_SEGMENTS; i++) {
      const sx = barX + i * (segW + gap);
      const lo = i / HP_SEGMENTS;
      const lag = clamp((this.lagHp - lo) * HP_SEGMENTS, 0, 1);
      const cur = clamp((this.displayHp - lo) * HP_SEGMENTS, 0, 1);
      // Codex：空槽用明确的深灰（不再像"剩余血量"），实血珊瑚红
      ctx.fillStyle = '#30343A';
      ctx.fillRect(sx, y1 - 3, segW, 6);
      if (lag > 0) {
        ctx.fillStyle = rgba(TOKENS.bone, 0.75);
        ctx.fillRect(sx, y1 - 3, segW * lag, 6);
      }
      if (cur > 0) {
        ctx.fillStyle = '#FF6B5A';
        ctx.fillRect(sx, y1 - 3, segW * cur, 6);
      }
    }
    drawText(ctx, hpText, hpRight, y1 + 1, hpStyle);

    if (strip) return;
    // v1.7.8：第二行在暂停键下沿以下，可以用足整行；按实测文字宽度给合约留位。
    const y2 = Math.max(y1 + 26, pb.y + pb.h + 12);
    this.drawNarrowContract(ctx, world, clock.end + 12, w - N_PAD, y2);
    if (y2 + 36 < ceiling) this.drawNarrowObjective(ctx, world, w, y2 + 26);
  }

  /** v1.7.8：合约默认只占一个标签；比较合约自身的进度，不拿无关击杀刷新计时。 */
  private drawNarrowContract(ctx: CanvasRenderingContext2D, world: World, left: number, right: number, y: number): void {
    const c = world.contract;
    const value = c.done ? '达成' : c.failed ? '失败' : String(c.def.progress(world) ?? '');
    if (this.contractRun !== world) {
      this.contractRun = world;
      this.contractUntil = 0;
    } else if (value !== this.contractValue) {
      this.contractUntil = world.time + N_CONTRACT_HOLD;
    }
    this.contractValue = value;

    const color = c.done ? PALETTE.gold : c.failed ? TOKENS.steel : TOKENS.bone;
    const tagW = drawTag(ctx, this.contractLabel(world), right, y, { size: TYPE.body, bg: color, variant: 'outline', align: 'right' });
    if (world.time >= this.contractUntil && world.time >= (this.extraUntil ?? 0)) return;
    const end = right - tagW - 6;
    const width = end - left;
    if (width <= 0) return;
    const suffix = value ? ` ${value}` : '';
    const style = fitTextStyle(ctx, c.def.name + suffix, width, {
      ...LABEL, size: TYPE.body, spacing: 0, align: 'right', color,
    }, TYPE.note);
    // 极长名称先收短名称，保住行尾的进度数字 / 终态，不挤到烬环。
    const tail = ellipsize(ctx, suffix, width, style);
    const name = ellipsize(ctx, c.def.name, width - measureText(ctx, tail, style), style);
    drawText(ctx, name + tail, end, y, style);
  }

  /** v1.7.8：一条目标行。事件播报临时占位；持续机制并列，不为金卡库存再开一行。 */
  private drawNarrowObjective(ctx: CanvasRenderingContext2D, world: World, w: number, y: number): void {
    const ev = world.events;
    const challenge = ev.challenge;
    const banner = ev.banner ?? (!challenge && !ev.bloodMoonActive ? world.chapters.banner : null);
    const width = w - N_PAD * 2;
    let text = '';
    let color: string = TOKENS.bone;
    let alpha = 1;
    if (banner) {
      // 长机制说明按播报时长分页，保留原副标题，不挤出第四行。
      const message = banner.sub ? `${banner.title} · ${banner.sub}` : banner.title;
      const pages = wrapText(ctx, message, width - TYPE.body, TYPE.body, 700);
      const page = Math.floor(banner.time / Math.max(0.01, banner.duration) * pages.length);
      text = pages[clamp(page, 0, pages.length - 1)] ?? '';
      color = banner.color;
    } else if (challenge || ev.bloodMoonActive) {
      if (challenge) {
        text = `军械挑战 ${challenge.kills}/${challenge.goal} · ${Math.ceil(challenge.left)}s`;
        color = challenge.left <= 10 ? PALETTE.hp : PALETTE.gold;
      }
      if (ev.bloodMoonActive) {
        text += `${text ? '    ' : ''}血月潮 ${Math.ceil(ev.bloodMoonLeft)}s`;
        if (!challenge) color = BLOOD_MOON_COLOR;
      }
    } else if (world.level && world.time < 6) {
      const d = world.difficultyTier;
      text = `第 ${world.levelIndex + 1} 关 · ${world.level.name}${d > 0 ? ` · ${['', '困难', '噩梦'][d]}` : ''}`;
      color = world.level.color;
      alpha = Math.min(1, 6 - world.time);
    }
    if (!text) return;
    const style: TextStyle = { size: TYPE.body, weight: 700, align: 'left', color, alpha, shadow: true };
    drawText(ctx, ellipsize(ctx, text, width, style), N_PAD, y, style);
  }

  /**
   * 左上角生命信息块（参考 .h-obj / .h-health）：
   * 左侧琥珀竖线 + 等级角标 + 大号等宽 HP 数字 + 分段血条 + 经验数值。
   */
  private drawVitals(ctx: CanvasRenderingContext2D, world: World, hpRatio: number, w: number): void {
    const p = world.player;
    const x = PAD;
    const y = 22;
    const crit = hpRatio <= 0.35;

    // 左侧竖线
    ctx.fillStyle = crit ? PALETTE.hp : TOKENS.signal;
    ctx.fillRect(x, y, 2, 70);
    const bx = x + 14;

    // 角标行：LV 等级 + 身份标签
    const tw = drawTag(ctx, `LV ${p.level}`, bx, y + 7, { size: 14, mono: true });
    drawText(ctx, world.character.name, bx + tw + 10, y + 7, LABEL);

    // HP 大号数字
    const hpStyle: TextStyle = {
      size: 30,
      weight: 700,
      mono: true,
      align: 'left',
      baseline: 'alphabetic',
      color: crit ? PALETTE.hp : TOKENS.bone,
      shadow: true,
      alpha: crit && !reducedMotion ? 0.65 + 0.35 * Math.abs(Math.sin(world.time * 5)) : 1,
    };
    const hpText = (crit ? reducedMotion ? '低血 ' : '! ' : '') + Math.max(0, Math.ceil(p.hp));
    drawText(ctx, hpText, bx - 1, y + 46, hpStyle);
    const nw = measureText(ctx, hpText, hpStyle);
    drawText(ctx, `/ ${p.maxHp}`, bx + nw + 6, y + 46, {
      size: 13,
      mono: true,
      align: 'left',
      baseline: 'alphabetic',
      color: TOKENS.boneDim,
      shadow: true,
    });

    // 分段血条：延迟白条在下，警报红在上
    // v1.8.0：小横屏的分段血条也给放大后的虫潮标签留空。
    const gap = 2;
    const segW = Math.min(9, (w / 2 - METER_W / 2 - bx - 10) / HP_SEGMENTS - gap);
    const by = y + 54;
    const bh = 5;
    for (let i = 0; i < HP_SEGMENTS; i++) {
      const sx = bx + i * (segW + gap);
      const lo = i / HP_SEGMENTS;
      const lag = clamp((this.lagHp - lo) * HP_SEGMENTS, 0, 1);
      const cur = clamp((this.displayHp - lo) * HP_SEGMENTS, 0, 1);
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(sx, by, segW, bh);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.24);
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, by + 0.5, segW - 1, bh - 1);
      if (lag > 0) {
        ctx.fillStyle = rgba(TOKENS.bone, 0.75);
        ctx.fillRect(sx, by, segW * lag, bh);
      }
      if (cur > 0) {
        ctx.fillStyle = PALETTE.hp;
        ctx.fillRect(sx, by, segW * cur, bh);
      }
    }

    // 经验数值
    drawText(ctx, 'EXP', bx, by + 17, { ...LABEL, size: 10, spacing: 0.3, color: TOKENS.steel });
    drawText(ctx, `${Math.floor(p.xp)} / ${p.xpToNext}`, bx + 38, by + 17, {
      size: 11,
      mono: true,
      align: 'left',
      color: PALETTE.xp,
      shadow: true,
    });
  }

  /** 武器栏：细线方格 + 几何图标 + 等级刻度 */
  private drawWeapons(ctx: CanvasRenderingContext2D, world: World, fits: FitsHud, header: Rect | null): void {
    const y = header ? 36 : WEAPON_ROW_Y;
    const span = world.weapons.length * (WEAPON_SLOT + 6) - 6;
    const left = header && header.y < y + WEAPON_SLOT + 2 && header.x < PAD + 14 + span + 2
      ? header.x + header.w + 12 : PAD + 14;
    // v1.8.0：尽量保留整排装备，640 宽时四个紧凑格占 126 像素，刚好让开撤离条。
    const compact = !fits(left, y, span, WEAPON_SLOT);
    const size = compact ? 30 : WEAPON_SLOT;
    world.weapons.forEach((wpn, i) => {
      const x = compact ? 6 + i * (size + 2) : left + i * (size + 6);
      if (!fits(x, y, size, size)) return;
      const def = weaponDefOf(wpn.id);
      // v1.0.6：斜切角槽位，描边用稀有度色（进化 = 金）；3D 图标自带圆底
      drawSlotFrame(ctx, x, y, size, size, wpn.evolved ? PALETTE.gold : RARITY_HEX[weaponRarity(wpn.id)] ?? rgba(TOKENS.bone, 0.3), rgba(TOKENS.ink, 0.35), 7);
      if (!drawIconArt(ctx, wpn.id, x + size / 2, y + size / 2 - 2, size - 10)) drawUpgradeIcon(ctx, wpn.id, x + size / 2, y + size / 2 - 2, 9, def.color);
      for (let l = 0; l < MAX_WEAPON_LEVEL; l++) {
        ctx.fillStyle = wpn.evolved ? PALETTE.gold : l < wpn.level ? TOKENS.bone : rgba(TOKENS.bone, 0.18);
        ctx.fillRect(x + (size - 26) / 2 + l * 5.5, y + size - 6, 3, 3);
      }
    });
  }

  /**
   * 被动栏：武器栏下方一行小方格，图标 + 等级刻度（已获得的被动在前），
   * 其后以虚框补足剩余空槽；槽位数随基地「扩容背包」动态变化（mods.passiveSlots）。
   */
  private drawPassives(ctx: CanvasRenderingContext2D, world: World, h: number, fits: FitsHud): void {
    const x0 = PAD + 14;
    const y = PASSIVE_ROW_Y;
    const size = PASSIVE_SLOT;
    let i = 0;
    for (const id of PASSIVE_IDS) {
      const lv = world.player.passiveLevels[id];
      if (lv <= 0) continue;
      const def = PASSIVE_DEFS[id];
      const x = x0 + i++ * (size + 5);
      if (!fits(x, y, size, size)) continue;
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.2);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      if (!drawIconArt(ctx, id, x + size / 2, y + size / 2 - 2, size - 8)) drawUpgradeIcon(ctx, id, x + size / 2, y + size / 2 - 2, 6.5, def.color);
      for (let l = 0; l < passiveMaxLevel(id); l++) {
        ctx.fillStyle = l < lv ? def.color : rgba(TOKENS.bone, 0.18);
        ctx.fillRect(x + 3 + l * 4, y + size - 5, 2.5, 2.5);
      }
    }
    if (h < 520) return;
    const slots = world.player.mods.passiveSlots;
    ctx.save();
    ctx.strokeStyle = rgba(TOKENS.bone, 0.14);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (; i < slots; i++) {
      const x = x0 + i * (size + 5);
      if (!fits(x, y, size, size)) continue;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    }
    ctx.restore();
  }

  /**
   * 计时器下方：事件横幅（触发后 3 秒），横幅之外逐行显示持续状态：
   * 血月潮剩余时间 / 军械挑战倒计时与进度 / 剩余强化金卡次数。
   */
  private drawEventStatus(ctx: CanvasRenderingContext2D, world: World, w: number, ceiling: number, measure = false): Rect | null {
    const ev = world.events;
    // v1.8.0：有警报时只排放得下的行，不把章节副标题叠在撤离条或距离数字上。
    if (ceiling <= EVENT_BANNER_Y + 14) return null;
    // 事件横幅优先；章节横幅复用同一样式，在没有事件横幅时显示
    const banner = ev.banner ?? world.chapters.banner;
    if (banner && ceiling > EVENT_BANNER_Y + 40) return this.drawEventBanner(ctx, banner, w, measure);
    let y = EVENT_BANNER_Y;
    if (ev.bloodMoonActive) {
      if (!measure) this.drawCenteredTag(ctx, `血月潮 · ${Math.ceil(ev.bloodMoonLeft)}s`, w, y, BLOOD_MOON_COLOR, TOKENS.bone);
      y += EVENT_ROW_H;
    }
    if (ev.challenge && y + 18 < ceiling) {
      if (!measure) this.drawChallenge(ctx, ev.challenge, w, y, world.time);
      y += EVENT_ROW_H + 6;
    }
    if (world.challengeBoostRemaining > 0 && y + 12 < ceiling) {
      if (!measure) this.drawCenteredTag(ctx, `强化金卡 ×${world.challengeBoostRemaining}`, w, y, PALETTE.gold, TOKENS.ink);
      y += EVENT_ROW_H;
    }
    return y > EVENT_BANNER_Y ? { x: w / 2 - 130, y: EVENT_BANNER_Y - 12, w: 260, h: y - EVENT_BANNER_Y } : null;
  }

  /** 水平居中的角标 */
  private drawCenteredTag(ctx: CanvasRenderingContext2D, label: string, w: number, y: number, bg: string, color: string): void {
    const opts = { size: 14, bg, color, alpha: 0.9 } as const;
    const tw = tagSize(ctx, label, opts).w;
    drawTag(ctx, label, w / 2 - tw / 2, y, opts);
  }

  /** 军械挑战：金色角标 + 已杀/目标 + 倒计时，下方一道进度细条（最后 10 秒倒计时转警报红闪烁） */
  private drawChallenge(ctx: CanvasRenderingContext2D, c: ArmoryChallenge, w: number, y: number, time: number): void {
    const tagLabel = '军械挑战';
    const info = `已杀 ${c.kills}/${c.goal}`;
    const left = Math.ceil(c.left);
    const urgent = c.left <= 10;
    const tagW = tagSize(ctx, tagLabel, { size: 14 }).w;
    const infoStyle: TextStyle = { size: 14, weight: 600, mono: true, align: 'left', color: TOKENS.bone, shadow: true };
    const timeStyle: TextStyle = {
      ...infoStyle,
      color: urgent ? PALETTE.hp : TOKENS.boneDim,
      alpha: urgent && !reducedMotion ? 0.6 + 0.4 * Math.abs(Math.sin(time * 6)) : 1,
    };
    const infoW = measureText(ctx, info, infoStyle);
    const timeText = `${left}s`;
    const total = tagW + 10 + infoW + 10 + measureText(ctx, timeText, timeStyle);
    const x0 = w / 2 - total / 2;
    drawTag(ctx, tagLabel, x0, y, { size: 14, bg: PALETTE.gold, color: TOKENS.ink, alpha: 0.95 });
    drawText(ctx, info, x0 + tagW + 10, y, infoStyle);
    drawText(ctx, timeText, x0 + tagW + 10 + infoW + 10, y, timeStyle);
    // 进度细条
    const bx = Math.round(w / 2 - CHALLENGE_BAR_W / 2);
    const by = y + 12;
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(bx, by, CHALLENGE_BAR_W, 3);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(bx, by, Math.round(CHALLENGE_BAR_W * clamp(c.kills / c.goal, 0, 1)), 3);
  }

  // v1.8.0：窄屏文字在右，宽屏在左。先移动整排，放不下才收掉文字，仍然受阻就让位。
  private drawMutations(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, top: number, bottom: number, used: Block[]): void {
    const ids = world.mutations;
    const narrow = w < 640;
    const size = narrow ? 20 : MUTATION_SLOT;
    const span = ids.length * (size + 4) - 4;
    const style: TextStyle = { ...LABEL, size: narrow ? 9 : 10, spacing: narrow ? 0.2 : 0.3,
      align: narrow ? 'left' : 'right', color: TOKENS.steel };
    const label = textBounds(ctx, '异变', 0, 0, style);
    const extra = narrow ? 6 + label.x + label.w : 10 - label.x;
    const left = narrow ? 6 : Math.floor(w / 2);
    const bounds = { x: left, y: top, w: w - left - 6, h: bottom - top };
    // 矢量回退图标的柔光还会向外延伸一像素。
    const place = (width: number) => freeSpot({
      x: (narrow ? N_PAD : w - PAD - width) - 1, y: (narrow ? h - 150 : MUTATION_ROW_Y) - 1,
      w: width + 2, h: size + 2,
    }, bounds, used);
    const row = place(span + extra);
    const spot = row ?? place(span);
    if (!spot) return;
    const start = spot.x + 1 + (!narrow && row ? extra : 0);
    const y = spot.y + 1;
    ids.forEach((id, i) => {
      const def = mutationDefOf(id);
      const x = start + i * (size + 4);
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = rgba(def.color, 0.6);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      const cx = x + size / 2, cy = y + size / 2;
      if (!drawIconArt(ctx, id, cx, cy, size - 6)) drawMutationIcon(ctx, id, cx, cy, narrow ? 6 : 6.5, def.color);
    });
    if (row) drawText(ctx, '异变', narrow ? start + span + 6 : start - 10, y + size / 2, style);
  }

  /** 事件横幅：彩色角标 + 字距标题 + 说明，上下细线，淡入淡出 */
  private drawEventBanner(ctx: CanvasRenderingContext2D, b: EventBanner, w: number, measure: boolean): Rect {
    const alpha = Math.min(clamp(b.time / 0.2, 0, 1), clamp((b.duration - b.time) / 0.4, 0, 1));
    // 入场时字距由宽收紧
    const spacing = 0.2 + 0.3 * (1 - clamp(b.time / 0.3, 0, 1));
    const narrow = w < 640;
    const titleStyle: TextStyle = { size: narrow ? 18 : 22, weight: 800, spacing, color: b.color, alpha, shadow: true };
    const subStyle: TextStyle = { size: 14, weight: 500, spacing: 0.04, color: TOKENS.bone, alpha, shadow: true };
    // 窄屏：顶都被 HUD 占满，横幅下移到协同标签下方；副标题按宽度换行
    const y = narrow ? 214 : EVENT_BANNER_Y + 6;
    if (!measure) drawText(ctx, b.title, w / 2, y, titleStyle);
    let bottom = y + 24;
    if (narrow) {
      const lines = wrapText(ctx, b.sub, w - 48, 14).slice(0, 3);
      lines.forEach((line, i) => drawText(ctx, line, w / 2, y + 22 + i * 16, { ...subStyle, align: 'center' }));
      bottom = y + 22 + lines.length * 16 - 4;
    } else {
      if (!measure) drawText(ctx, b.sub, w / 2, bottom, subStyle);
    }
    const rw = Math.min(w - 32, Math.max(measureText(ctx, b.title, titleStyle), narrow ? 0 : measureText(ctx, b.sub, subStyle)) + 32);
    if (!measure) drawRule(ctx, w / 2 - rw / 2, y - 18, rw, b.color, alpha);
    if (!measure) drawRule(ctx, w / 2 - rw / 2, bottom + 14, rw, b.color, alpha);
    return { x: (w - rw) / 2, y: y - 18, w: rw, h: bottom + 14 - (y - 18) };
  }

  /** 顶部中央：波次角标 + 等宽计时 */
  private drawTimer(ctx: CanvasRenderingContext2D, world: World, w: number, hasBoss: boolean): void {
    const wave = Math.max(0, world.spawner.wave) + 1;
    const next = world.spawner.nextBoss;
    const toBoss = next ? next.time - world.time : 0;
    const bossSoon = next !== null && toBoss > 0 && toBoss <= 30 && !hasBoss;

    const tagText = `W${String(wave).padStart(2, '0')}`;
    const label = bossSoon && next ? `${next.name} ${Math.ceil(toBoss)} 秒后抵达` : '存活时间';
    const labelStyle: TextStyle = { ...LABEL, size: bossSoon ? 14 : 11, spacing: bossSoon ? 0.04 : 0.26, color: bossSoon ? PALETTE.boss : LABEL.color };
    const tagW = tagSize(ctx, tagText, { size: 11, mono: true }).w;
    const lw = measureText(ctx, label, labelStyle);
    const left = w / 2 - (tagW + 10 + lw) / 2;
    drawTag(ctx, tagText, left, 22, { size: 11, mono: true, bg: bossSoon ? PALETTE.boss : TOKENS.signal });
    drawText(ctx, label, left + tagW + 10, 22, labelStyle);

  }

  /** 右上角：击杀角标 + 等宽计数 */
  private drawKills(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const right = w - PAD;
    const tagW = drawTag(ctx, '击杀', right, 22, { size: 14, bg: TOKENS.bone, align: 'right' });
    drawText(ctx, 'KILLS', right - tagW - 10, 22, { ...LABEL, align: 'right', color: TOKENS.steel });
    drawText(ctx, formatCount(world.kills), right, 52, {
      size: 30,
      weight: 600,
      mono: true,
      align: 'right',
      color: TOKENS.bone,
      shadow: true,
    });
    drawRule(ctx, right - 72, 72, 72, TOKENS.signal);
  }

  /**
   * 烬环边界标注（v0.9.4）：玩家反馈开局看到一个大圆环以为是摇杆。
   * 开局 10s 内 + 玩家靠近边界 160 世界单位内时，在环上离玩家最近的点旁写「安全区边界 · 烬环内安全，出圈灼烧」。
   */
  private drawStormHint(
    ctx: CanvasRenderingContext2D, world: World, w: number, h: number,
    hero: Rect, bossTop: number | null, occupied: Block[], used?: Block[],
  ): Rect | null {
    const R = world.storm.radius;
    const p = world.player;
    const pd = Math.hypot(p.x, p.y);
    if (pd >= R) return null; // 已出圈，有灼烧提示
    const near = R - pd < 160;
    const early = !this.firstRun && world.time < 12;
    if (!near && !early) return null;
    // 环上离玩家最近的点（玩家在圆心方向上的投影）
    const nx = pd > 1 ? p.x / pd : 1;
    const ny = pd > 1 ? p.y / pd : 0;
    const ex = nx * R;
    const ey = ny * R;
    // v1.8.0：烬环也跟随黑潮缩放和震屏，取整顺序与关主、信标一致。
    const { x: rawX, y: rawY } = project(world, { x: ex, y: ey }, w, h, world.viewZoom);
    // 环在屏幕外（开局半径 2800）：标注贴到屏幕边缘（朝向环的方向），像宝箱指针一样
    const offscreen = rawX < 40 || rawX > w - 40 || rawY < 120 || rawY > h - 60;
    // v1.8.0：先排边界方向，三角形绕中心旋转的外接半径小于 8。贴边时也不能插到脚环上。
    const ang = Math.atan2(ey - p.y, ex - p.x);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const sx = offscreen ? clamp(rawX, 48, w - 48) : rawX;
    const sy = offscreen ? clamp(rawY, 150, h - 90) : rawY;
    // 贴近边界时把箭头向外推到脚环之外，避免箭头落在主角的反方向。
    const push = Math.max(0, hero.w / 2 + 13 - (R - pd) * world.viewZoom);
    const box = { x: sx + dx * (push - 5) - 8, y: sy + dy * (push - 5) - 8, w: 16, h: 16 };
    const bounds = { x: 8, y: 104, w: w - 16, h: (bossTop ?? h - 8) - 104 };
    const blocks = [hero, pauseButtonRect(w, h), skillButtonRect(w, h), ...occupied];
    // 中部塞满时仍可在血条与计时之间保留方向，沿用相同的保护区。
    const arrow = freeSpot(box, bounds, blocks) ?? freeSpot(box, { x: 8, y: 34, w: w - 16, h: 16 }, blocks);
    if (!arrow) return null;
    const fade = early ? clamp(Math.min(world.time / 0.6, (12 - world.time) / 1.5), 0, 1) : clamp((160 - (R - pd)) / 60, 0, 1);
    const a = fade * 0.9;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = PALETTE.emberHot;
    // v1.8.0：首局临近边界才亮警戒纹，避免开场把玩家引出圈。
    ctx.translate(arrow.x + 8 + dx * 5, arrow.y + 8 + dy * 5);
    if (this.firstRun) {
      ctx.translate(-dx * 5, -dy * 5);
      ctx.beginPath();
      for (let i = -5; i <= 5; i += 5) {
        ctx.moveTo(i + 1, -6);
        ctx.lineTo(i + 3, -6);
        ctx.lineTo(i - 1, 6);
        ctx.lineTo(i - 3, 6);
        ctx.closePath();
      }
      ctx.fill();
    } else {
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-10, -5);
      ctx.lineTo(-10, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 长句、短句都放不下时只保留方向，不覆盖前面排好的内容。
    blocks.push(arrow);
    used?.push(arrow);
    const style = { size: 14, weight: 600, spacing: 0.04 };
    const place = (label: string) => {
      const width = measureText(ctx, label, style) + 20;
      const spot = freeSpot({ x: arrow.x + 8 - dx * 9 - width / 2, y: arrow.y - dy * 9 - 22, w: width, h: 22 }, bounds, blocks);
      return spot && { label, spot };
    };
    const result = place('安全区边界 · 烬环内安全，出圈灼烧') ?? place('烬环内安全');
    if (!result) return null;
    const { label, spot: { x: bx, y: by, w: tw } } = result;
    ctx.save();
    ctx.globalAlpha = a * 0.85;
    ctx.fillStyle = rgba(TOKENS.ink, 0.8);
    ctx.fillRect(bx, by, tw, 22);
    ctx.fillStyle = PALETTE.emberHot;
    ctx.fillRect(bx, by, 3, 22);
    ctx.restore();
    drawText(ctx, label, bx + tw / 2 + 1, by + 11, { ...style, align: 'center', color: TOKENS.bone, alpha: a });
    return { x: bx, y: by, w: tw, h: 22 };
  }

  // v1.8.0：横竖屏均从技能触区反推血条右沿。先收掉关主角标，再压缩间距，保住全名和百分比。
  private drawBossBar(ctx: CanvasRenderingContext2D, boss: Enemy, count: number, w: number, h: number, knob: Block): number {
    const ratio = clamp(boss.hp / boss.maxHp, 0, 1);
    const pad = Math.max(w < 360 ? N_PAD : 40, Math.round((w - 560) / 2));
    const skill = skillButtonRect(w, h);
    const x = joystickRight() ? Math.max(pad, skill.x + skill.w + 10) : pad;
    const right = joystickRight() ? w - pad : Math.min(w - pad, skill.x - 10);
    const bw = right - x;
    const rate = `${Math.ceil(ratio * 100)}%`;
    const percent: TextStyle = { size: 14, mono: true, align: 'right', color: TOKENS.bone, weight: 800, shadow: true };
    const nameStyle: TextStyle = { ...LABEL, size: 14, spacing: 0.05, color: TOKENS.bone };
    const remain = w < 380 ? `还剩 ${count} 位` : `场上还剩 ${count} 位`;
    const tag = { size: 14, bg: PALETTE.boss, mono: true };
    const rx = right - measureText(ctx, rate, percent) - 10;
    const space = rx - x - measureText(ctx, boss.def.name, nameStyle) - measureText(ctx, remain, nameStyle);
    const badge = tagSize(ctx, '关主', tag).w;
    const tagged = space >= badge + 18;
    const offset = tagged ? badge + 8 : 26;
    const stacked = space < offset + 6;
    // v1.8.0：数字与血条整组移动，优先保留原高度，摇杆正压在底部时移到它上方。
    const above = stacked ? 46 : 26;
    let y = h - 34;
    if (knob && intersects({ x, y: y - above, w: bw, h: above + 6 }, knob)) {
      const lower = Math.ceil(knob.y + knob.h + above);
      y = lower + 6 <= h ? lower : Math.floor(knob.y - 6);
    }
    if (tagged) drawTag(ctx, '关主', x, y - 14, tag);
    else crown(ctx, x + 10, y - 14);
    drawText(ctx, boss.def.name, x + offset, y - 14, nameStyle);
    drawText(ctx, remain, rx, stacked ? y - 35 : y - 14, { ...nameStyle, align: 'right' });
    drawText(ctx, rate, right, y - 14, percent);
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(x, y, bw, 6);
    ctx.fillStyle = !reducedMotion && boss.flash > 0 ? TOKENS.bone : PALETTE.boss;
    ctx.fillRect(x, y, bw * ratio, 6);
    ctx.strokeStyle = rgba(TOKENS.bone, 0.24);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, 5);
    // 25% 刻度
    ctx.fillStyle = rgba(TOKENS.ink, 0.9);
    for (let i = 1; i < 4; i++) ctx.fillRect(x + Math.round((bw * i) / 4), y, 1, 6);
    // v1.8.0：人数另起一行时才多留一行高度，计入文字、角标和阴影。
    return y - above;
  }

  // v1.8.0：关键指令首帧全亮、整句显示；普通台词保留逐字效果。返回整块占位供教学和方位标记避让。
  private drawRadio(
    ctx: CanvasRenderingContext2D, b: Radio, w: number, h: number,
    bossTop: number | null, hero: Rect, blocks: Block[], fits?: (r: Rect) => boolean, safe?: (r: Rect) => boolean,
  ): { spot: Rect; paint: () => void } | null {
    const t = b.time;
    const alpha = b.instant ? 1 : Math.min(clamp(t / 0.25, 0, 1), clamp((b.duration - t) / 0.5, 0, 1));
    // v1.8.0：原样测量和显示播报，不改写署名、招式或武器名。
    // v1.8.0：首招、击破、方向和撤离指令必须同时可见。警报、进度、主角、技能教学和导航
    // 仍先占位，受保护的广播先压缩留白与署名，按完整正文的实际行数整体避让。
    const messages = b.instructions ?? [b.line];
    const speaker = b.who;
    const size = w < 640 || h < 520 ? 15 : 18;
    const body: TextStyle = { size, weight: b.instant ? 700 : 500, align: 'left', color: TOKENS.bone, alpha };
    const who: TextStyle = { size: b.instant ? 14 : 12, weight: 600, spacing: 0.1, color: b.color, shadow: true, alpha, align: 'left' };
    // v1.8.0：极矮窗口的长开场白可能有三行，给技能左侧留出整块底板及行尾标点的位置。
    const skill = skillButtonRect(w, h);
    const room = Math.max(skill.x, w - skill.x - skill.w);
    const hasBoss = bossTop !== null;
    const available = h < 360 && !hasBoss ? room - 46 : w - 56;
    const preferred = h < 520 ? Math.min(340, available) : available;
    const bottom = Math.min(h * 0.78 + (w < 640 ? 0 : (size + 8) / 2), h - (h < 520 ? 100 : 148));
    // v1.8.0：矮屏两侧各留一枚带距离的门或冠。紧凑底板在技能左侧时，至少留出一枚冠的宽度。
    const edge = hasBoss && h < 400 ? 74 : 0;
    const narrow = Math.min(preferred, room - (hasBoss ? MARKER_SIZE + 30 : 46), w - 2 * edge - 12);
    // v1.8.0：先挪整块广播，再收行距、缩短名号和改在技能左侧折行。每次试排都保留关键占位。
    const layout = (maxWidth: number, compact: boolean, blocks: (Rect | null)[]) => {
      const style = compact ? { ...body, size: 14 } : body;
      const pad = compact ? 6 : 12;
      // v1.8.0：极矮屏下，步距与相邻口令共用余下的行宽，保留数字和两位关主的动作。
      const lines = compact && messages.length > 1 && b.duty
        ? wrapText(ctx, messages.join('  '), maxWidth, style.size, body.weight)
        : messages.flatMap(message => wrapText(ctx, message, maxWidth, style.size, body.weight));
      const lh = compact ? (b.instructions ? 14 : 15) : size + 8;
      const head = compact && b.instructions ? 0 : compact ? 18 : 22;
      const from = !head ? '' : compact ? speaker.split(' · ', 2).join(' · ') : speaker;
      const width = Math.max(measureText(ctx, from, who) + 22, ...lines.map(line => measureText(ctx, line, style))) + 2 * pad;
      const height = lines.length * lh + head;
      // 动作句比两侧预留区之间的空位略宽时，左边放门，右边至少留够箭头的直径。
      const x = Math.max(Math.round((w - width) / 2), Math.min(edge, w - width - MARKER_SIZE));
      const box = { x, y: Math.round(bottom - height), w: width, h: height };
      const y = compact ? 80 : 96;
      const bounds = { x: 6, y, w: w - 12, h: (bossTop ?? h - 6) - y };
      if (!compact && width > w - 2 * edge) return null;
      const spot = freeSpot(box, bounds, blocks, fits);
      return spot && { spot, bounds, lines, lh, head, from, pad, style };
    };
    const leftRoom = Math.floor(hero.x) - 31, rightRoom = Math.floor(w - hero.x - hero.w) - 31;
    const side = Math.max(leftRoom, rightRoom);
    const fit = (blocks: (Rect | null)[]) => layout(preferred, false, blocks)
      ?? layout(narrow, true, blocks)
      ?? (narrow < preferred ? layout(preferred, true, blocks) : null)
      // v1.8.0：出圈与技能教学夹住主角两侧时，按技能键左侧整行宽度重排，给导航另找位置。
      ?? (b.instructions ? layout(room - 18, true, blocks) : null)
      // v1.8.0：闪现、冲锋后两侧空间不对称，按两侧实际余宽折行，扣掉边距、内衬及跟随上一行的标点。
      ?? layout(Math.max(60, leftRoom), true, blocks)
      ?? layout(Math.max(60, rightRoom), true, blocks)
      // 摇杆头隔开边缘空位时，在较宽的一侧让出三位数距离或整枚横向箭头的宽度。
      ?? (fits ? layout(Math.max(60, side - markerLabelWidth(ctx, '000m')), true, blocks)
        ?? layout(Math.max(60, side - MARKER_SIZE), true, blocks) : null);
    // v1.8.0：降级由整组试排控制，单个广播不再自行撤掉约束。
    const result = fit(blocks);
    if (!result) return null;
    // v1.8.0：登场故事原位被地面目标挡住，只平移整块底板。不能靠缩字号或截短署名挤进去。
    if (safe && !safe(result.spot)) {
      const moved = freeSpot(result.spot, result.bounds, blocks, r => safe(r) && (!fits || fits(r)));
      if (!moved) return null;
      result.spot = moved;
    }
    return { spot: result.spot, paint: () => {
      const { spot, lines, lh, head, from, pad, style } = result;
      const top = spot.y + head, left = spot.x;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = rgba(TOKENS.ink, 0.78);
      ctx.fillRect(left, spot.y, spot.w, spot.h);
      ctx.fillStyle = b.color;
      ctx.fillRect(left, spot.y, 3, spot.h);
      ctx.restore();
      if (head) {
        this.drawSignalBars(ctx, left + pad, top - 10, b.color, t, alpha);
        drawText(ctx, from, left + pad + 22, top - 10, who);
      }
      if (b.instant) {
        for (let i = 0; i < lines.length; i++) {
          drawText(ctx, lines[i] ?? '', left + pad, top + (i + 0.5) * lh, style);
        }
      } else {
        let remain = Math.max(0, Math.floor((t - TYPE_DELAY) * TYPE_CPS));
        for (let i = 0; i < lines.length && remain > 0; i++) {
          const line = Array.from(lines[i] ?? '');
          drawText(ctx, line.slice(0, remain).join(''), left + pad, top + (i + 0.5) * lh, style);
          remain -= line.length;
        }
      }
    } };
  }

  /** 呼叫方标签前的信号格：通话中逐格跳动 */
  private drawSignalBars(ctx: CanvasRenderingContext2D, x: number, cy: number, color: string, t: number, alpha: number): void {
    const lit = 1 + (Math.floor(t * 8) % 3);
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const bh = 4 + i * 3;
      ctx.globalAlpha = alpha * (i < lit ? 1 : 0.25);
      ctx.fillStyle = color;
      ctx.fillRect(x + i * 5, cy + 5 - bh, 3, bh);
    }
    ctx.restore();
  }

  /** 警报横幅：字距由宽收紧入场 → 短暂闪烁 → 停留 → 淡出，上下各一道细线 */
  private drawWarn(ctx: CanvasRenderingContext2D, text: string, color: string, t: number, w: number, h: number, used: Block[]): void {
    if (t >= WARN_DURATION) return;
    const k = t / WARN_DURATION;
    let alpha = 1;
    if (k < 0.08) alpha = k / 0.08;
    else if (k < 0.14 && !reducedMotion) alpha = 0.35;
    else if (k > 0.82) alpha = 1 - (k - 0.82) / 0.18;
    const spacing = k < 0.08 && !reducedMotion ? 0.5 - (k / 0.08) * 0.26 : 0.24;
    const size = clamp(w * 0.036, 20, 38);
    const style: TextStyle = { size, weight: 700, spacing, color, alpha, shadow: true };
    const tw = measureText(ctx, text, style);
    const y = h * 0.21;
    const rect = { x: (w - tw) / 2 - 12, y: y - size / 2 - 11, w: tw + 24, h: size + 22 };
    if (rect.x < 0 || used.some(b => intersects(rect, b))) return;
    used.push(rect);
    drawText(ctx, text, w / 2, y, style);
    drawRule(ctx, w / 2 - tw / 2 - 12, y - size * 0.5 - 10, tw + 24, color, alpha);
    drawRule(ctx, w / 2 - tw / 2 - 12, y + size * 0.5 + 9, tw + 24, color, alpha);
  }

  /** 低血量时屏幕边缘警报红脉动 */
  private drawLowHpVignette(ctx: CanvasRenderingContext2D, w: number, h: number, ratio: number, time: number): void {
    if (ratio > 0.35) return;
    // v1.8.0：低血并入原血量一行、出圈并入原警报，方向标记继续使用整块警报避让。
    if (reducedMotion) {
      ctx.save();
      ctx.strokeStyle = PALETTE.hp;
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, w - 2, h - 2);
      ctx.restore();
      return;
    }
    const intensity = (1 - ratio / 0.35) * (0.5 + 0.5 * Math.sin(time * 6));
    const r = Math.hypot(w, h) / 2;
    if (!this.lowHpGrad) {
      const grad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 1);
      grad.addColorStop(0, rgba(PALETTE.hp, 0));
      grad.addColorStop(1, rgba(PALETTE.hp, 0.3));
      this.lowHpGrad = grad;
    }
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(r, r);
    ctx.globalAlpha *= intensity;
    ctx.fillStyle = this.lowHpGrad;
    ctx.fillRect(-w / 2 / r, -h / 2 / r, w / r, h / r);
    ctx.restore();
  }

  reset(firstRun = false): void {
    this.firstRun = firstRun;
    this.extraUntil = this.broodUntil = null;
    this.armory.reset();
    this.results.reset();
    this.displayHp = 1;
    this.lagHp = 1;
    this.meterTimer = 0;
    // v1.7.8：没在第 1 关拾取过，下次进第 1 关仍从首次掉落重新计时。
    this.gemTutUntil = 0;
    this.gotGemUntil = 0;
    this.gemTarget = undefined;
    this.tutUntil = 0;
    this.tutChecked = false;
    if (!this.gemTutSeen) {
      try { this.gemTutSeen = localStorage.getItem(GEM_TUT_KEY) === '1'; } catch { /* 使用内存标记 */ }
    }
    this.contractRun = null;
    this.contractValue = '';
    this.contractUntil = 0;
  }
}
