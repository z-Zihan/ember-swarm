import { fieldText } from './reviewCopy';
import { clamp, easeOutCubic } from '../game/math';
import { loadRecords, purchaseBaseNode, type Records } from '../game/save';
import { ACHIEVEMENT_BY_ID, achievementReward, checkAchievements } from '../systems/Achievements';
import { sameRecords } from './SaveScreen';
import { ASSET } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { BASE_BRANCHES, BASE_NODE_IDS, BASE_NODE_DEFS, baseNodeMaxLevel, baseNodePrice, baseNodesOfBranch, basePrereqMissing, baseGoalStatus, getBaseTarget, setBaseTarget, type BaseBranch, type BaseNodeId } from '../systems/BaseTree';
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

// v1.8.0：旧购买接口把拒写和不够钱都返回为空。先核对玩家看到的报价和前置，
// 成功后再比对实际能读回的整份存档，避免只写到备份却按旧主档继续购物。
type PurchaseResult = {
  kind: 'bought' | 'short' | 'locked' | 'full' | 'changed' | 'failed' | 'unconfirmed';
  records: Records;
  message: string;
};
const SAVE_FAILED = '没存下来，请重试';

// v1.8.0：仅按报价构造应有变化。沿用存档层的基地成就条件，旧档可能一次补发多项。
function receipt(id: BaseNodeId, before: Records, price: number, after: Records): string | null {
  const base = { ...before.base, [id]: before.base[id] + 1 };
  const achievements = { ...before.achievements };
  const added = checkAchievements({
    time: 0, kills: 0, evacuated: false, bossesKilled: 0, weaponCount: 0, maxedWeapons: 0,
    evolvedThisRun: false, damageTaken: 1, characterId: '',
    totalKills: before.totalKills, totalBosses: before.totalBosses, totalCreditsEarned: before.totalCredits,
    runs: before.runs, charRuns: before.charRuns, evacs: before.evacs, evolutions: before.evolutions.length,
    baseLevels: BASE_NODE_IDS.reduce((sum, node) => sum + base[node], 0),
    baseMaxed: BASE_NODE_IDS.every(node => base[node] >= baseNodeMaxLevel(node)),
  }, new Set(Object.keys(achievements)));
  for (const key of added) {
    const stamp = after.achievements[key];
    if (!stamp) return null;
    achievements[key] = stamp;
  }
  const rewards = achievementReward(added);
  const credits = before.credits - price + rewards;
  if (!sameRecords({ ...before, base, achievements, credits }, after)) return null;
  const first = added.includes('firstBase') ? ACHIEVEMENT_BY_ID.get('firstBase') : undefined;
  const other = rewards - (first?.reward ?? 0);
  return `${BASE_NODE_DEFS[id].name} −${price}`
    + (first ? ` · ${first.name} +${first.reward}` : '')
    + (other ? ` · ${first ? '其他成就' : '成就'} +${other}` : '');
}

export function purchaseUpgrade(id: BaseNodeId, expected: Records): PurchaseResult {
  const uncertain: PurchaseResult = {
    kind: 'unconfirmed', records: expected, message: '改装结果未确认，请返回后核对',
  };
  const records = loadRecords();
  if (!sameRecords(records, expected)) {
    // 旧接口双读失败时也返回空档。余额归零或两次结果不一致时不采信新报价。
    if (!records.credits || !sameRecords(records, loadRecords())) return uncertain;
    return { kind: 'changed', records, message: '存档有变化，请核对后再升级' };
  }
  const price = baseNodePrice(id, records.base[id]);
  if (price === null) return { kind: 'full', records, message: '已满级' };
  const missing = basePrereqMissing(id, records.base);
  if (missing.length) return { kind: 'locked', records, message: `需要 ${missing.join('、')}` };
  if (records.credits < price) return { kind: 'short', records, message: `差 ${price - records.credits} 信用点` };
  const next = purchaseBaseNode(id);
  const actual = loadRecords();
  // v1.8.0：返回空且原档未动才提示重试。仅备份写成、回读失败和基于另一份档购买都待核对。
  if (!next && sameRecords(records, actual)) return { kind: 'failed', records, message: SAVE_FAILED };
  if (!next || !sameRecords(next, actual)) return uncertain;
  const message = receipt(id, records, price, next);
  if (!message) return uncertain;
  return { kind: 'bought', records: actual, message };
}

// v1.8.0：滑到按钮外再回来也不能扣款。
function tapped(r: Rect, p: PointerPoint): boolean {
  return contains(r, p) && (!p.bounds || (contains(r, p.bounds.min) && contains(r, p.bounds.max)));
}

export type BaseAction = { kind: 'buy'; id: BaseNodeId } | { kind: 'back' };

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
  private unconfirmed = false;
  private heights: number[] = [];
  private heightKey = '';
  /** 每个节点的反馈计时与类型 */
  private feedback: Partial<Record<BaseNodeId, { t: number; ok: boolean }>> = {};

  open(branch?: BaseBranch): void {
    this.drawnRows.clear();
    this.time = 0;
    this.focus = 0;
    this.scroll = 0;
    this.tabScroll = 0;
    if (branch) this.branch = branch;
    this.feedback = {};
    this.notice = null;
    this.unconfirmed = false;
  }

  showPurchase(id: BaseNodeId, result: PurchaseResult): void {
    const ok = result.kind === 'bought';
    this.feedback[id] = { t: FEEDBACK_TIME, ok };
    this.unconfirmed = result.kind === 'unconfirmed';
    this.notice = { message: result.message, ok, t: this.unconfirmed ? Infinity : 3 };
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
    // v1.8.0：回执未确认时只接受返回，重新进基地会重新读取存档。
    if (this.unconfirmed) {
      const back = input.consumeClick();
      input.clearClicks();
      return back && this.backRect && contains(this.backRect, back) ? { kind: 'back' } : null;
    }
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
      return { kind: 'buy', id: cur.id };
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
        this.notice = ok ? null : { message: SAVE_FAILED, ok, t: 3 };
      } else if (action === 'buy') {
        return { kind: 'buy', id: hit.id };
      }
    }
    return null;
  }

  // v1.8.0：按下和处理点击共用已显示的动作。锁定行仍可标目标，未画升级键的位置只预览。
  private actionAt(id: BaseNodeId, target: Rect, buy: Rect, point: PointerPoint): 'target' | 'buy' | 'preview' {
    const shown = this.drawnRows.get(id);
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
    this.drawnRows.clear();
    const fade = easeOutCubic(clamp(this.time / 0.35, 0, 1));
    this.layout(w, h, ctx);
    const { contentH, maxScroll } = this.clampScroll();

    // 统一极暗底图，消除纯黑割裂
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);

    if (!this.narrow) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, fade, 0.88);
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
        sub: !this.narrow && !this.short ? b.sub.replace('初武', '主武器') : undefined,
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
    if (this.unconfirmed) {
      // v1.8.0：待核对时屏幕保留原来的等级，撤下所有升级提示。
      drawText(ctx, '这里是改装前的等级 · 点左上角返回', w / 2, h - 13,
        { size: TYPE.note, align: 'center', color: TOKENS.steel, alpha: fade });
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

    drawPageHeader(ctx, w, {
      title: '基地改装',
      // v1.8.0：切分支时始终保留用途，购买回执和目标提示另占一行。
      eyebrow: BASE_BRANCHES.find(b => b.id === this.branch)?.sub.replace('初武', '主武器'),
      topRight: { text: '信用点', mono: false, color: TOKENS.steel },
      backRect: back,
      titleY,
      left,
      right,
      alpha: fade,
    });

    // 持有信用点：对齐在标题行右端（不与左上返回键冲突）
    const creditText = this.unconfirmed ? '待核对' : records.credits.toLocaleString('en-US');
    const creditSize = mobile ? 20 : 24;
    const creditStyle = { size: creditSize, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade } as const;
    drawText(ctx, creditText, right, titleY + 1, creditStyle);
    const creditW = measureText(ctx, creditText, creditStyle);
    drawCreditIcon(ctx, right - creditW - (mobile ? 13 : 16), titleY, mobile ? 7 : 8, TOKENS.signal, fade);
    const goal = baseGoalStatus(records);
    const sub = this.notice?.message ?? goal?.text ?? '效果从下一局开始 · 点升级才会花信用点';
    const color = this.notice ? (this.notice.ok ? TOKENS.signal : TOKENS.alarm) : goal?.ready ? TOKENS.signal : TOKENS.boneDim;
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
    ctx.fillStyle = pressed
      ? rgba(TOKENS.ink, 0.96)
      : activeK > 0
        ? rgba(def.color, 0.08 + 0.08 * activeK)
        : locked
          ? rgba(TOKENS.ink, 0.72)
          : rgba(TOKENS.ink2, 0.85);
    roundPath(ctx, x, y, r.w, r.h, 10);
    ctx.fill();
    if (fb?.ok && fbK > 0) {
      ctx.fillStyle = rgba(TOKENS.signal, 0.32 * fbK);
      ctx.fill();
    }
    ctx.strokeStyle = fb && !fb.ok && fbK > 0
      ? rgba(TOKENS.alarm, 0.45 + 0.55 * fbK)
      : isGoal
        ? rgba(TOKENS.signal, 0.75)
        : activeK > 0
          ? rgba(def.color, 0.85)
          : rgba('#ffffff', locked ? 0.06 : 0.1);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // v1.8.0：先给底部两键和差额留位，再按图标右缘到滚动条之间的实宽排说明。
    const { target, buy } = this.actions(r);
    const artKey = baseNodeArtOf(def.id);
    if (artKey) drawNodeIcon(ctx, artKey, x, y, buy.y - y, compact, locked, alpha);
    const lx = x + 68;
    const rx = x + r.w - 12;
    drawText(ctx, def.name, lx, y + 17, { size: 15, weight: 700, align: 'left', color: TOKENS.bone, alpha });
    drawText(ctx, price === null ? '已满级' : `等级 ${lv}/${max}`, rx, y + 17,
      { size: TYPE.note, mono: true, align: 'right', color: TOKENS.steel, alpha });
    this.effectLines(ctx, def, lv, r.w).forEach((line, i) => {
      drawText(ctx, line, lx, y + 38 + i * 16, { size: 12, align: 'left', color: TOKENS.boneDim, alpha });
    });
    // v1.8.0：首帧透明度不足一个色阶或操作区被裁切时，不给下一帧提交资格。
    if (!this.unconfirmed && alpha >= 1 / 255 && this.listRect && !revealOffset(buy, this.listRect)) {
      this.drawnRows.set(def.id, price === null ? 'full' : locked ? 'locked' : price);
    }
    if (price === null || this.unconfirmed) return;
    drawActionButton(ctx, target, isGoal ? '★ 目标' : '☆ 目标', isGoal ? 'primary' : 'secondary', alpha, { size: 12, spacing: 0, cut: 6 });
    if (locked) {
      const need = '需要 ' + missing.join('、');
      drawText(ctx, need, x + 12, target.y + 22, fitTextStyle(ctx, need, target.x - x - 20,
        { size: 12, align: 'left', color: TOKENS.steel, alpha }, 10.5));
      return;
    }
    drawActionButton(ctx, buy, `升级 ${price}`, affordable ? 'primary' : 'secondary', alpha, { size: 13, spacing: 0, cut: 6 });
    if (!affordable) drawText(ctx, `差 ${price - records.credits}`, x + 12, buy.y + 22,
      { size: 13, weight: 700, align: 'left', color: TOKENS.alarm, alpha });
  }

  private effectLines(ctx: CanvasRenderingContext2D, def: (typeof BASE_NODE_DEFS)[BaseNodeId], lv: number, width: number): string[] {
    const text = def.id === 'A7' ? '每局首次升级四选一，重掷仍有四张'
      : lv === 0 ? def.effect(1) : lv === def.max ? def.effect(lv) : `${def.effect(lv)} → ${def.effect(lv + 1)}`;
    // 标点可能随上一行多带一个字。
    // v1.8.0：这些改装跟随第一格，换装后也适用。
    const effect = fieldText(text).replaceAll('初武（武器栏第一把）', '初武').replaceAll('初武', '主武器（第一格）').replace('升到 V', '升到满级');
    return wrapText(ctx, effect, width - 68 - 12 - 12, 12);
  }

  private placeRows(ctx?: CanvasRenderingContext2D): void {
    const list = this.listRect!;
    const nodes = this.nodes();
    const key = this.branch + '/' + list.w;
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
