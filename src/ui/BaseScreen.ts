import { clamp, easeOutCubic } from '../game/math';
import type { Records } from '../game/save';
import { ACHIEVEMENTS, achievementReward } from '../systems/Achievements';
import { CATALOG_MAP, weaponDefOf } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';
import { benefitsFromSleeve } from '../systems/ItemBenefit';
import { ASSET } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { BASE_BRANCHES, BASE_NODE_DEFS, BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, baseNodesOfBranch, basePrereqMissing, baseGoalStatus, getBaseTarget, setBaseTarget, type BaseBranch, type BaseNodeId } from '../systems/BaseTree';
import type { Input, PointerPoint } from '../systems/Input';
import { baseNodeArtOf, drawNodeIcon } from './baseNodeArt';
import { drawCreditIcon } from './icons';
import {
  backRectFor,
  contains,
  CONFIRM_KEYS,
  revealOffset,
  drawKeyRow,
  drawPageHeader,
  drawPanel,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawActionButton,
  drawText,
  fitTextStyle,
  isPressed,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  TYPE,
  wrapText,
  type Rect,
  roundPath,
} from './widgets';

/**
 * 基地改装屏动作：尝试升级某节点 / 返回标题。
 * 前置未满足时不发出 buy（屏内直接给出「需要 X n 级」反馈）；买不买得起由 Game 调存档判定后回调 confirm / deny。
 */
// v1.8.0：核对时只传节点。购买还需核实画面上的等级，避免按旧报价买到下一档。
export type BaseAction = { kind: 'buy'; id: BaseNodeId; level: number; quote: Records } | { kind: 'refresh'; id: BaseNodeId } | { kind: 'back' };

// v1.8.0：滑到按钮外再回来也不能扣款。
function tapped(r: Rect, p: PointerPoint): boolean {
  return contains(r, p) && (!p.bounds || (contains(r, p.bounds.min) && contains(r, p.bounds.max)));
}

/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接购买 */
const INPUT_DELAY = 0.25;
/** 购买成功 / 失败反馈的持续时间 */
const FEEDBACK_TIME = 0.6;
// v1.8.0：滚动直达列表末尾时也不能确认还没画出来的节点。
const ROW_DELAY = 0.05;

const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['↑', '↓'], '选择'],
  [['←', '→'], '换分支'],
  [['Enter'], '升级'],
  [['Esc'], '返回'],
];

/**
 * 基地改装屏（v1.0.4 六分支 53 节点）：标题画面的子界面，花信用点永久升级基地节点。
 * 左侧（手机：顶部）六个分支页签；右侧（手机：下方可拖动列表）是当前分支的节点。
 * Enter / 点击升级键 = 升级；前置未满足的节点显示锁与所需前置；Esc / Backspace = 返回标题。
 */
export class BaseScreen {
  private branch: BaseBranch = 'F';
  private focus = 0;
  private time = 0;
  /** 淡入是否已结束（结束后底图不透明，下层标题页可省略不画） */
  get settled(): boolean { return this.time >= 0.35; }
  /** 触屏设备：隐藏底部键位提示 */
  private touch = false;
  /** 窄屏（手机竖屏）布局 */
  private narrow = false;
  /** 横屏手机（高 <520） */
  private short = false;
  private backRect: Rect | null = null;
  private tabScroll = 0;
  private tabViewport: Rect | null = null;
  private tabRects: Rect[] = [];
  private listRect: Rect | null = null;
  private rects: Rect[] = [];
  // v1.8.0：输入先于绘制。只记上一帧已露出的操作区，数值为画出的升级价，锁定和满级行只保留提示。
  private readonly drawnRows = new Map<BaseNodeId, number | 'locked' | 'full'>();
  /** 列表滚动偏移（像素） */
  private scroll = 0;
  private notice: { message: string; ok: boolean; t: number } | null = null;
  private heights: number[] = [];
  private heightKey = '';
  /** 每个节点的反馈计时与类型 */
  private feedback: Partial<Record<BaseNodeId, { t: number; ok: boolean; reason?: string }>> = {};

  // v1.8.0：从结算直达目标时，等首次实测行高后再滚到该行，只预览不购买。
  private revealTarget = false;
  // v1.8.0：只标开局那把，换装后按当时的弹体判定。
  private fixtureHint = '';
  open(branch?: BaseBranch, target?: BaseNodeId, starter?: WeaponId): void {
    this.fixtureHint = '';
    if (starter) {
      const spec = CATALOG_MAP.get(starter);
      // 与开火钩子一致，先排除没有通用弹体和按固定射程折返的镖。
      const applies = benefitsFromSleeve({ id: starter, arch: spec?.archetype })
        && (starter === 'missile' || starter === 'missile_prime' || spec?.archetype === 'bolt' || spec?.modifiers.includes('pierce'));
      this.fixtureHint = `初始武器 · ${weaponDefOf(starter).name}${applies ? '适用' : '不适用'}`;
    }
    this.drawnRows.clear();
    this.time = 0;
    this.focus = 0;
    this.scroll = 0;
    this.tabScroll = 0;
    if (branch) this.branch = branch;
    this.revealTarget = !!target;
    if (target) {
      this.branch = BASE_NODE_DEFS[target].branch;
      this.focus = this.nodes().findIndex(node => node.id === target);
    }
    this.feedback = {};
    this.notice = null;
    this.recordsCache = null;
  }

  // v1.8.0：购买未确认时，所有节点先用于核对。新画面绘制前清掉旧报价。
  private needsCheck = false;
  get awaitingCheck(): boolean { return this.needsCheck; }
  refreshed(): void {
    this.needsCheck = false;
    this.drawnRows.clear();
    this.notice = null;
    this.recordsCache = null;
    this.feedback = {};
  }

  // v1.8.0：存档层已经验收。只展示原报价与新入账的成就，不再推算购买结果。
  receipt(id: BaseNodeId, before: Records, after: Records): void {
    const price = baseNodePrice(id, before.base[id]);
    if (price === null) return;
    // v1.8.0：封顶或旧档规整会改变余额差额，无法对上全部新增奖励时不拆分金额。
    const received = after.credits - before.credits + price;
    const added = ACHIEVEMENTS.filter(a => !Object.hasOwn(before.achievements, a.id) && Object.hasOwn(after.achievements, a.id));
    let message = `${BASE_NODE_DEFS[id].name} −${price}`;
    if (received < 0 || received !== achievementReward(added.map(a => a.id))) {
      message += added.length ? ' · 成就已入账（钱包已达上限）' : ' · 钱包已达上限';
    } else {
      const first = added.find(a => a.id === 'firstBase');
      const other = received - (first?.reward ?? 0);
      if (first) message += ` · ${first.name} +${first.reward}`;
      if (other) message += ` · ${first ? '其他成就' : '成就'} +${other}`;
    }
    this.notice = { message, ok: true, t: 3 };
  }

  /** 升级成功反馈 */
  confirm(id: BaseNodeId): void {
    this.drawnRows.clear();
    this.recordsCache = null;
    this.feedback[id] = { t: FEEDBACK_TIME, ok: true };
  }

  /** 信用点不足 / 已满级反馈 */
  deny(id: BaseNodeId, needsCheck = false): void {
    // v1.8.0：画面显示能买，实际却被拒绝时，也先核实最新余额和等级。
    const seen = this.recordsCache;
    const price = seen && baseNodePrice(id, seen.base[id]);
    this.needsCheck = needsCheck || !!seen && price !== null && seen.credits >= price;
    const reason = this.needsCheck ? '购买未确认，点一下核对' : undefined;
    this.feedback[id] = { t: FEEDBACK_TIME, ok: false, reason };
    this.notice = seen && price !== null && seen.credits < price && !this.needsCheck
      ? { message: `差 ${price - seen.credits} 信用点`, ok: false, t: 3 } : null;
  }

  private nodes() {
    return baseNodesOfBranch(this.branch);
  }

  update(dt: number, input: Input, w: number, h: number): BaseAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    if (this.notice && (this.notice.t -= dt) <= 0) this.notice = null;
    for (const id in this.feedback) {
      const fb = this.feedback[id as BaseNodeId];
      if (fb) fb.t = Math.max(0, fb.t - dt);
    }
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.cancelPendingTouch();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return { kind: 'back' };
    const bi = BASE_BRANCHES.findIndex((b) => b.id === this.branch);

    const overTabs = this.tabViewport && contains(this.tabViewport, input.dragStart ?? input.mouse);
    if (overTabs && (input.wheelY || input.dragDY)) {
      this.tabScroll += input.wheelY * 0.6 - input.dragDY;
      this.layout(w, h);
    }
    // v1.8.0：先处理真实滚动，含抬手帧的最后一段位移。滚回原地也不能恢复点按资格。
    const oldScroll = this.scroll;
    if (input.dragDY && this.listRect && input.dragStart && contains(this.listRect, input.dragStart)) {
      this.scroll -= input.dragDY;
    }
    if (input.wheelY && this.listRect && contains(this.listRect, input.mouse)) this.scroll += input.wheelY * 0.6;
    this.clampScroll();
    if (oldScroll !== this.scroll) input.cancelTap();
    // 分支切换
    if (input.pressedAny('ArrowLeft', 'KeyA', 'BracketLeft', 'KeyQ')) this.setBranch(BASE_BRANCHES[(bi - 1 + BASE_BRANCHES.length) % BASE_BRANCHES.length]!.id);
    if (input.pressedAny('ArrowRight', 'KeyD', 'BracketRight', 'KeyE')) this.setBranch(BASE_BRANCHES[(bi + 1) % BASE_BRANCHES.length]!.id);
    if (input.pressedAny('Tab')) this.setBranch(BASE_BRANCHES[(bi + 1) % BASE_BRANCHES.length]!.id);

    // v1.8.0：切分支当帧不处理旧行上的点击和确认键。
    if (this.branch !== BASE_BRANCHES[bi]?.id) { input.cancelPendingTouch(); return null; }
    const nodes = this.nodes();
    const n = nodes.length;
    const oldFocus = this.focus;
    if (input.mouseMoved && !input.dragStart && oldScroll === this.scroll) {
      const ti = this.tabRects.findIndex((r) => contains(r, input.mouse));
      this.hoverTab = ti;
      const i = this.visibleRects().findIndex((r) => contains(r, input.mouse));
      if (i >= 0 && this.listRect && contains(this.listRect, input.mouse)) this.focus = i;
    }
    const up = input.pressedAny('ArrowUp', 'KeyW');
    const down = input.pressedAny('ArrowDown', 'KeyS');
    if (up) this.focus = (this.focus - 1 + n) % n;
    if (down) this.focus = (this.focus + 1) % n;
    const confirm = input.pressedAny(...CONFIRM_KEYS);
    if (up || down || confirm) {
      input.cancelPendingTouch();
      const cur = nodes[this.focus];
      const row = this.visibleRects()[this.focus];
      if (!cur || !row || !this.listRect) return null;
      // v1.8.0：滚入视口或刚换焦点的当帧只预览，下一次明确确认才花信用点。
      const dy = revealOffset(row, this.listRect);
      this.scroll += dy;
      if (!confirm || dy || !this.drawnRows.has(cur.id) || oldScroll !== this.scroll || oldFocus !== this.focus) return null;
      return this.tryBuy(cur.id);
    }
    const click = input.consumeClick();
    if (click) {
      if (this.backRect && contains(this.backRect, click)) return { kind: 'back' };
      const ti = !this.tabViewport || contains(this.tabViewport, click) ? this.tabRects.findIndex((r) => contains(r, click)) : -1;
      if (ti >= 0) {
        this.setBranch(BASE_BRANCHES[ti]!.id);
        input.cancelPendingTouch();
        return null;
      }
      // 点击的是列表里的哪一行（按内容坐标）
      if (!this.listRect || !contains(this.listRect, click)) return null;
      const rows = this.visibleRects();
      const row = rows.findIndex(r => contains(r, click));
      if (row < 0) return null;
      this.focus = row;
      const hit = nodes[row];
      if (!hit) return null;
      // v1.8.0：行身只预览。目标和升级各有自己的矩形，键间留白不接收操作。
      const { target, buy } = this.actions(rows[row]!);
      // 只露出一截的按钮先滚入视口，避免碰到边缘就买下。
      const dy = revealOffset(buy, this.listRect);
      if (dy) {
        input.cancelPendingTouch();
        this.scroll += dy;
        return null;
      }
      const action = this.actionAt(hit.id, target, buy, click);
      if (action === 'target') {
        const next = getBaseTarget() === hit.id ? null : hit.id;
        const ok = setBaseTarget(next) && getBaseTarget() === next;
        this.feedback[hit.id] = { t: FEEDBACK_TIME, ok };
        this.notice = ok ? null : { message: '没存下来，请重试', ok, t: 3 };
      } else if (action === 'buy') {
        return this.tryBuy(hit.id);
      }
    }
    return null;
  }

  // v1.8.0：按下和处理点击共用已显示的动作。锁定行仍可标目标，未画升级键的位置只预览。
  private actionAt(id: BaseNodeId, target: Rect, buy: Rect, point: PointerPoint): 'target' | 'buy' | 'preview' {
    const shown = this.drawnRows.get(id);
    if (this.needsCheck && shown !== undefined && (tapped(target, point) || tapped(buy, point))) return 'buy';
    if (shown === undefined || shown === 'full') return 'preview';
    if (tapped(target, point)) return 'target';
    return typeof shown === 'number' && tapped(buy, point) ? 'buy' : 'preview';
  }

  // v1.8.0：用按下时画出的节点、动作、报价和按钮坐标核对抬手，预览区不能变成升级键。
  pressTarget(p: PointerPoint): string {
    if (!this.listRect || !contains(this.listRect, p) || this.time < INPUT_DELAY) return '';
    const rows = this.visibleRects();
    const i = rows.findIndex(row => contains(row, p));
    const row = rows[i], node = this.nodes()[i];
    if (!row || !node) return '';
    const { buy, target } = this.actions(row);
    const action = this.actionAt(node.id, target, buy, p);
    return [node.id, action, this.drawnRows.get(node.id), buy.x, buy.y, buy.w, buy.h].join('/');
  }

  private actions(row: Rect): { target: Rect; buy: Rect } {
    const y = row.y + row.h - MIN_TOUCH - 6;
    const target = { x: row.x + row.w - 78, y, w: 68, h: MIN_TOUCH };
    return { target, buy: { x: target.x - 8 - 92, y, w: 92, h: MIN_TOUCH } };
  }

  private hoverTab = -1;

  private setBranch(id: BaseBranch): void {
    if (id === this.branch) return;
    this.branch = id;
    this.focus = 0;
    this.scroll = 0;
  }

  /** 发起购买：前置不满足时屏内直接反馈，不打到存档 */
  private tryBuy(id: BaseNodeId): BaseAction | null {
    if (!this.recordsCache) return null;
    if (this.needsCheck) return { kind: 'refresh', id };
    const lv = this.recordsCache.base[id];
    if (baseNodePrice(id, lv) === null) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false };
      return null;
    }
    const missing = basePrereqMissing(id, this.recordsCache.base);
    if (missing.length > 0) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false, reason: `需要 ${missing.join('、')}` };
      return null;
    }
    // v1.8.0：所有确认方式都带上本帧看到的整份报价，不能只比较节点等级。
    return { kind: 'buy', id, level: lv, quote: this.recordsCache };
  }

  /** draw 时缓存的记录（tryBuy 判前置用） */
  private recordsCache: Records | null = null;

  /** 可见行矩形 = 实际行矩形按 scroll 平移后的位置（点击判定用） */
  private visibleRects(): Rect[] {
    return this.rects.map((r) => ({ ...r, y: r.y - this.scroll }));
  }

  private clampScroll() {
    // 列表高度限制滚动范围
    const lastRow = this.rects[this.rects.length - 1];
    const contentH = lastRow ? lastRow.y + lastRow.h - (this.listRect?.y ?? 0) : 0;
    const maxScroll = Math.max(0, contentH - (this.listRect?.h ?? 0));
    this.scroll = clamp(this.scroll, 0, maxScroll);
    return { contentH, maxScroll };
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    this.recordsCache = records;
    this.drawnRows.clear();
    const fade = easeOutCubic(clamp(this.time / 0.35, 0, 1));
    this.layout(w, h, ctx);
    if (this.revealTarget && this.listRect) {
      this.revealTarget = false;
      const row = this.rects[this.focus];
      if (row) this.scroll = revealOffset(row, this.listRect);
    }
    const { contentH, maxScroll } = this.clampScroll();

    // 统一极暗底图，消除纯黑割裂
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);

    if (!this.narrow) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, fade, 0.95);
    }
    this.drawHeader(ctx, w, fade, records, this.narrow);

    // 统一分段页签（6 分支）
    ctx.save();
    if (this.tabViewport) {
      const v = this.tabViewport;
      ctx.beginPath();
      ctx.rect(v.x, v.y, v.w, v.h);
      ctx.clip();
    }
    drawSegmentedTabs(
      ctx,
      this.tabRects,
      BASE_BRANCHES.map((b, i) => ({
        label: b.name,
        sub: !this.narrow && !this.short ? b.sub : undefined,
        active: b.id === this.branch,
        accent: b.color,
        hovered: this.hoverTab === i,
      })),
      fade,
      { textSize: this.narrow ? 12 : this.short ? 12 : 14, subSize: TYPE.note },
    );
    ctx.restore();

    // 节点列表（裁剪到列表区域）
    const list = this.listRect;
    if (list) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(list.x, list.y, list.w, list.h);
      ctx.clip();
      const nodes = this.nodes();
      nodes.forEach((def, i) => {
        const r = this.rects[i];
        if (!r) return;
        const vr = { ...r, y: r.y - this.scroll };
        if (vr.y + vr.h < list.y || vr.y > list.y + list.h) return;
        this.drawNode(ctx, def, vr, i === this.focus && !this.touch ? 1 : i === this.focus ? 0.6 : 0, records, fade * clamp((this.time - ROW_DELAY * i) / 0.25, 0, 1));
      });
      // 滚动提示
      if (maxScroll > 0) {
        const k = this.scroll / maxScroll;
        ctx.fillStyle = rgba(TOKENS.bone, 0.18);
        ctx.fillRect(list.x + list.w - 3, list.y + 4, 3, list.h - 8);
        ctx.fillStyle = rgba(TOKENS.signal, 0.8);
        const th = Math.max(24, (list.h - 8) * Math.min(1, list.h / contentH));
        ctx.fillRect(list.x + list.w - 3, list.y + 4 + (list.h - 8 - th) * k, 3, th);
      }
      ctx.restore();
    }

    const label = { size: 12, weight: 500, spacing: 0.16, align: 'right', color: rgba(TOKENS.bone, 0.78), alpha: fade } as const;
    if (this.needsCheck) {
      const hint = this.touch ? '点按改装核对存档 · 不扣信用点' : '按 Enter 核对存档 · 不扣信用点';
      drawText(ctx, hint, w / 2, h - 13, { ...label, align: 'center' });
    } else if (!this.touch && w >= 640) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawKeyRow(ctx, KEY_HINTS, cx + cw - 20, cy + ch - 18, label);
    } else {
      drawText(ctx, '上推查看更多 · 点升级花信用点 · ☆ 标记目标', w / 2, h - 13, { size: TYPE.note, weight: 500, spacing: 0.04, align: 'center', color: TOKENS.steel, alpha: fade });
    }
  }

  /** 统一子页顶栏：左上角 76×44 返回键 + 眉标 + 标题 + 持有信用点 */
  private drawHeader(ctx: CanvasRenderingContext2D, w: number, fade: number, records: Records, mobile: boolean): void {
    const left = mobile ? PAGE_SIDE : this.panelRect.cx;
    const right = mobile ? w - PAGE_SIDE : this.panelRect.cx + this.panelRect.cw;
    const titleY = this.short ? 66 : 74;
    const back = this.backRect ?? backRectFor(w);

    const restored = BASE_NODE_IDS.filter(id => (records.base[id] ?? 0) > 0).length;
    const { titleEnd } = drawPageHeader(ctx, w, {
      title: '基地改装',
      // v1.8.0：切分支时始终保留用途，桌面同时展示避难所修复进度。
      eyebrow: mobile || this.short
        ? BASE_BRANCHES.find(b => b.id === this.branch)?.sub
        : `${BASE_BRANCHES.find(b => b.id === this.branch)?.sub ?? ''} · 避难所已修复 ${restored}/${BASE_NODE_IDS.length}`,
      topRight: { text: '信用点', mono: false, color: TOKENS.steel },
      backRect: back,
      titleY,
      left,
      right,
      alpha: fade,
    });

    // v1.8.0：标题、完整余额、状态或回执、下方两键必须可见，信用点图标可让位。
    // 先保留标题和独立状态行。旧档余额可能超过写入上限，最小字号仍过宽就分两行。
    const width = right - titleEnd - 8;
    const creditText = records.credits >= 1e21 ? String(records.credits) : records.credits.toLocaleString('en-US');
    const style = fitTextStyle(ctx, creditText, width,
      { size: mobile ? 20 : 24, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade }, 12);
    const creditW = measureText(ctx, creditText, style);
    if (creditW > width) {
      const mid = Math.ceil(creditText.length / 2);
      const split = creditText.includes(',') ? creditText.indexOf(',', mid - 2) + 1 : mid;
      drawText(ctx, creditText.slice(0, split), right, titleY - 7, style);
      drawText(ctx, creditText.slice(split), right, titleY + 8, style);
    } else {
      drawText(ctx, creditText, right, titleY + 1, style);
      const offset = mobile ? 13 : 16;
      const radius = mobile ? 7 : 8;
      if (creditW + offset + radius <= width) drawCreditIcon(ctx, right - creditW - offset, titleY, radius, TOKENS.signal, fade);
    }
    const goal = baseGoalStatus(records);
    // v1.8.0：只在还没有改装时举例，目标、回执和待核对提示先占位。
    const first = BASE_NODE_DEFS.F1;
    const hint = Object.values(records.base).some(lv => lv > 0) ? '效果从下一局开始 · 点升级才会花信用点'
      : `先试开局火力 · ${first.name} ${baseNodePrice(first.id, 0)} · 下局生效`;
    const sub = this.needsCheck ? '购买未确认 · 点任一改装核对余额和等级'
      : this.notice?.message ?? goal?.text ?? hint;
    const color = this.needsCheck ? TOKENS.alarm : this.notice ? (this.notice.ok ? TOKENS.signal : TOKENS.alarm) : goal?.ready ? TOKENS.signal : TOKENS.boneDim;
    drawText(ctx, sub, left, titleY + 24, fitTextStyle(ctx, sub, right - left,
      { size: TYPE.note, align: 'left', color, alpha: fade }, 10.5));
  }

  private drawNode(ctx: CanvasRenderingContext2D, def: (typeof BASE_NODE_DEFS)[BaseNodeId], r: Rect, activeK: number, records: Records, alpha: number): void {
    const lv = records.base[def.id] ?? 0;
    const max = baseNodeMaxLevel(def.id);
    const price = baseNodePrice(def.id, lv);
    const affordable = price !== null && records.credits >= price;
    const missing = basePrereqMissing(def.id, records.base);
    const locked = missing.length > 0;
    const fb = this.feedback[def.id];
    const fbK = fb ? fb.t / FEEDBACK_TIME : 0;
    const pressed = !locked && price !== null && isPressed(r);
    const { x, y } = r;
    const compact = this.narrow || this.short;
    // 未升满的节点行尾有 ☆：点亮 = 改装目标（页头和结算页会提醒离它还差多少信用点）
    const showStar = price !== null;
    const isGoal = showStar && getBaseTarget() === def.id;

    ctx.save();
    ctx.globalAlpha = alpha;
    roundPath(ctx, x, y, r.w, r.h, 10);
    const nGrad = ctx.createLinearGradient(0, y, 0, y + r.h);
    if (pressed) {
      nGrad.addColorStop(0, rgba(TOKENS.ink2, 0.96));
      nGrad.addColorStop(1, rgba(TOKENS.ink, 0.98));
    } else if (activeK > 0) {
      nGrad.addColorStop(0, '#262a3a');
      nGrad.addColorStop(1, '#171a25');
    } else if (locked) {
      nGrad.addColorStop(0, rgba(TOKENS.ink2, 0.72));
      nGrad.addColorStop(1, rgba(TOKENS.ink, 0.84));
    } else {
      nGrad.addColorStop(0, '#1f222f');
      nGrad.addColorStop(1, '#13151e');
    }
    ctx.fillStyle = nGrad;
    ctx.fill();
    ctx.save();
    roundPath(ctx, x, y, r.w, r.h, 10);
    ctx.clip();
    if (!locked && lv > 0) {
      ctx.fillStyle = rgba(def.color, isGoal ? 0.9 : 0.72);
      ctx.fillRect(x, y + 6, 3.5, r.h - 12);
    }
    ctx.fillStyle = rgba('#ffe9cc', locked ? 0.05 : 0.12);
    ctx.fillRect(x, y, r.w, 1);
    ctx.restore();
    if (fb?.ok && fbK > 0) {
      ctx.fillStyle = rgba(TOKENS.signal, 0.32 * fbK);
      ctx.fill();
    }
    ctx.strokeStyle = fb && !fb.ok && fbK > 0
      ? rgba(TOKENS.alarm, 0.45 + 0.55 * fbK)
      : isGoal
        ? rgba(TOKENS.signal, 0.8)
        : activeK > 0
          ? rgba(def.color, 0.85)
          : rgba('#ffe0b8', locked ? 0.07 : 0.14);
    ctx.lineWidth = 1;
    roundPath(ctx, x, y, r.w, r.h, 10, 0.5);
    ctx.stroke();
    ctx.restore();

    // v1.8.0：先给底部两键和差额留位，再按图标右缘到滚动条之间的实宽排说明。
    const { target, buy } = this.actions(r);
    const artKey = baseNodeArtOf(def.id);
    if (artKey) drawNodeIcon(ctx, artKey, x, y, buy.y - y, compact, locked, alpha);
    const lx = x + 68;
    const rx = x + r.w - 12;
    drawText(ctx, def.name, lx, y + 17, { size: 15, weight: 700, align: 'left', color: TOKENS.bone, alpha });
    const lvText = price === null ? '已满级' : `等级 ${lv}/${max}`;
    drawText(ctx, lvText, rx, y + 17,
      { size: TYPE.note, mono: true, align: 'right', color: price === null ? TOKENS.sage : TOKENS.steel, alpha });
    // 右上角可视化等级刻度点（一眼看出改装进度）
    const pips = Math.min(max, 6);
    const pipsW = pips * 8 - 4;
    const pipsX = rx - measureText(ctx, lvText, { size: TYPE.note, mono: true }) - 16 - pipsW;
    if (pipsX > lx + measureText(ctx, def.name, { size: 15, weight: 700 }) + 10) {
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let p = 0; p < pips; p++) {
        ctx.fillStyle = p < lv ? def.color : rgba('#ffe2ba', 0.24);
        ctx.fillRect(pipsX + p * 8, y + 13.5, 4, 6);
      }
      ctx.restore();
    }
    this.effectLines(ctx, def, lv, r.w).forEach((line, i) => {
      drawText(ctx, line, lx, y + 38 + i * 16, { size: 12, align: 'left', color: TOKENS.boneDim, alpha });
    });
    // v1.8.0：首帧透明度不足一个色阶或操作区被裁切时，不给下一帧提交资格。
    if (alpha >= 1 / 255 && this.listRect && !revealOffset(buy, this.listRect)) {
      this.drawnRows.set(def.id, price === null ? 'full' : locked ? 'locked' : price);
    }
    if (this.needsCheck) {
      // v1.8.0：两键均只核对，保留玩家上次看到的余额、等级与报价。
      drawText(ctx, '核对存档', rx, target.y + 22, { size: TYPE.note, align: 'right', color: TOKENS.alarm, alpha });
    } else if (price !== null) {
      drawActionButton(ctx, target, isGoal ? '★ 目标' : '☆ 目标', isGoal ? 'primary' : 'secondary', alpha, { size: 12, spacing: 0, cut: 6 });
    }
    if (price === null) return;
    if (locked) {
      const need = fb?.reason ?? '需要 ' + missing.join('、');
      drawText(ctx, need, x + 12, target.y + 22, fitTextStyle(ctx, need, target.x - x - 20,
        { size: 12, align: 'left', color: TOKENS.steel, alpha }, 10.5));
      return;
    }
    const denied = fb && !fb.ok && fbK > 0;
    drawActionButton(ctx, buy, `升级 ${price}`, denied ? 'danger' : affordable ? 'primary' : 'secondary', alpha, { size: 13, spacing: 0, cut: 6 });
    if (!affordable) drawText(ctx, `差 ${price - records.credits}`, x + 12, buy.y + 22,
      { size: 13, weight: 700, align: 'left', color: TOKENS.alarm, alpha });
  }

  private effectLines(ctx: CanvasRenderingContext2D, def: (typeof BASE_NODE_DEFS)[BaseNodeId], lv: number, width: number): string[] {
    // v1.8.0：目录提供完整说明，按同一份文字测量和绘制，给行末标点留一字。
    const text = lv === 0 ? def.effect(1) : lv === def.max ? def.effect(lv) : `${def.effect(lv)} → ${def.effect(lv + 1)}`;
    const room = width - 68 - 12 - 12;
    const lines = wrapText(ctx, text, room, 12);
    if (def.id === 'F2' && this.fixtureHint) lines.push(...wrapText(ctx, this.fixtureHint, room, 12));
    return lines;
  }

  private placeRows(ctx?: CanvasRenderingContext2D): void {
    const list = this.listRect!;
    const nodes = this.nodes();
    const key = this.branch + '/' + list.w + '/' + this.fixtureHint;
    // v1.8.0：同一行按各级最长的说明预留高度，连续升级时按钮不跳到手指下面。
    if (ctx && key !== this.heightKey) {
      this.heightKey = key;
      this.heights = nodes.map(def => {
        let lines = 1;
        for (let lv = 0; lv <= def.max; lv++) lines = Math.max(lines, this.effectLines(ctx, def, lv, list.w).length);
        return 86 + lines * 16;
      });
    }
    let y = list.y;
    this.rects = nodes.map((_, i) => {
      const h = this.heights[i] ?? 118;
      const row = { x: list.x, y, w: list.w, h };
      y += h + 6;
      return row;
    });
  }

  private panelRect = { cx: 0, cy: 0, cw: 0, ch: 0 };

  private layout(w: number, h: number, ctx?: CanvasRenderingContext2D): void {
    this.narrow = w < 640;
    this.short = !this.narrow && h < 520;
    // 全端统一左上角 76×44 返回键
    this.backRect = backRectFor(w);

    this.tabViewport = null;
    if (this.narrow) {
      const pad = PAGE_SIDE;
      const tabY = 112;
      const tabH = MIN_TOUCH;
      const tabW = (w - pad * 2 - 5 * 4) / 6;
      this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: pad + i * (tabW + 4), y: tabY, w: tabW, h: tabH }));
      const listY = tabY + tabH + 10;
      const listH = Math.max(120, h - listY - 26);
      this.listRect = { x: pad, y: listY, w: w - pad * 2, h: listH };
      this.placeRows(ctx);
      this.panelRect = { cx: pad, cy: 0, cw: w - pad * 2, ch: h };
      return;
    }

    const short = this.short;
    const cw = Math.min(short ? 760 : 880, w - 28);
    const cx = Math.round((w - cw) / 2);
    const cy = short ? 100 : 112;
    const ch = h - cy - 16;
    this.panelRect = { cx, cy, cw, ch };
    const pad = short ? 14 : 22;
    const tabW = short ? 118 : 150;
    const tabH = short ? MIN_TOUCH : 58;
    const tabX = cx + pad;
    const tabY = short ? clamp(h - BASE_BRANCHES.length * tabH - 12, cy, cy + pad) : cy + pad;
    const gapT = short ? clamp(Math.floor((h - tabY - BASE_BRANCHES.length * tabH - 4) / (BASE_BRANCHES.length - 1)), 0, 5) : 8;
    const tabAreaH = h - tabY - 4;
    const tabContentH = BASE_BRANCHES.length * (tabH + gapT) - gapT;
    this.tabScroll = clamp(this.tabScroll, 0, Math.max(0, tabContentH - tabAreaH));
    if (tabContentH > tabAreaH) this.tabViewport = { x: tabX, y: tabY, w: tabW, h: tabAreaH };
    this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: tabX, y: tabY + i * (tabH + gapT) - this.tabScroll, w: tabW, h: tabH }));
    const listX = tabX + tabW + (short ? 10 : 18);
    const listY = tabY;
    const listH = Math.max(120, ch - pad * 2 - (this.touch ? 0 : 22));
    const listW = cx + cw - pad - listX;
    this.listRect = { x: listX, y: listY, w: listW, h: listH };
    this.placeRows(ctx);
  }
}
