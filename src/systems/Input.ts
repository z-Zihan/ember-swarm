import { CONFIG } from '../game/config';
import type { Vec2 } from '../game/math';

const MOVE_UP = ['KeyW', 'ArrowUp'];
const MOVE_DOWN = ['KeyS', 'ArrowDown'];
const MOVE_LEFT = ['KeyA', 'ArrowLeft'];
const MOVE_RIGHT = ['KeyD', 'ArrowRight'];

/** 需要阻止浏览器默认行为的按键（页面滚动等） */
const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1', 'F2', 'F3']);

/** 虚拟摇杆：触点起始点半径（px）与最大拖动半径 */
export const JOY_RADIUS = 56;
/** 摇杆死区（相对最大拖动半径） */
const JOY_DEADZONE = 0.12;
// v1.8.0：同快速选卡，读失败用默认左手，写失败仍在本页生效。
const SIDE_KEY = 'ember.joystickRight';
let right: boolean | undefined;
export function joystickRight(): boolean {
  if (right === undefined) {
    try { right = localStorage.getItem(SIDE_KEY) === '1'; } catch { right = false; }
  }
  return right;
}

export function toggleJoystickRight(): void {
  right = !joystickRight();
  try { localStorage.setItem(SIDE_KEY, right ? '1' : '0'); } catch { /* 本页保留 */ }
}

// v1.8.0：标题、操作说明和结算按本页实际触区指路，换手后即使写入失败也同步。
const LEFT_STICK = { move: '左半屏', skill: '右下' } as const;
const RIGHT_STICK = { move: '右半屏', skill: '左下' } as const;
export function touchDirections() {
  return joystickRight() ? RIGHT_STICK : LEFT_STICK;
}

/** 从摇杆一侧起算的触区比例 */
const JOY_ZONE = 0.55;

// v1.8.0：点按仍用起点命中，附带整次触摸的边界，让封条能识别两帧之间滑出又滑回的手势。
interface TapBounds { min: Vec2; max: Vec2 }
export interface PointerPoint extends Vec2 { bounds?: TapBounds; target?: string }

function extendBounds({ min, max }: TapBounds, x: number, y: number): void {
  min.x = Math.min(min.x, x);
  min.y = Math.min(min.y, y);
  max.x = Math.max(max.x, x);
  max.y = Math.max(max.y, y);
}

/** 摇杆当前状态（供 HUD 绘制）：起点 + 当前触点 */
export interface JoystickState {
  readonly ox: number;
  readonly oy: number;
  readonly x: number;
  readonly y: number;
}

/**
 * 键鼠 + 触屏输入。
 * - isDown：持续按住
 * - pressed：本帧刚按下（每帧 endFrame 时清空）
 * - 触屏：摇杆侧按住拖动 = 虚拟摇杆（移动），其余区域点按 = 点击（菜单 / 暂停按钮）
 * 后续接手柄时，在这里统一抽象成"动作"即可，游戏逻辑不必改动。
 */
export class Input {
  /**
   * 是否为触屏设备（手机 / 平板）：HUD 据此绘制摇杆与暂停按钮，各界面据此隐藏键盘提示。
   * 启动时按系统报告判断（pointer: coarse / maxTouchPoints），之后一旦收到触摸/手写笔指针事件也立即置真——
   * 部分安卓浏览器 / WebView 启动时 matchMedia 不可靠，以实际收到的指针类型为准。
   */
  private readonly touchAtBoot: boolean =
    (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) || (navigator.maxTouchPoints ?? 0) > 0;

  /** 是否为触屏设备：启动时系统报告为触屏，或本会话收到过真实触摸事件（二者任一为真即锁定为触屏） */
  get isTouch(): boolean {
    return this.touchAtBoot || this.touchSeen;
  }

  /** 最近一次收到键盘按键的时刻（performance.now()）；-1 = 从未 */
  private lastKeyDownAt = -1;
  /** 本次会话是否收到过真实触摸 / 手写笔事件（收过就不再画键帽，除非真的在外接键盘上按键） */
  private touchSeen = false;
  /** 键盘提示只在「最近这段时间内有按键」时显示：触屏设备偶发的一个 keydown 不会把提示永久召回 */
  private readonly KEY_HINT_WINDOW_MS = 30000;

  /** 是否允许虚拟摇杆（仅 playing 状态；菜单/暂停/结算时关闭，避免点按钮时误起摇杆） */
  joystickEnabled = true;
  joystickStarted = false;

  // v1.8.0：有永久消费的菜单从按下起绑定目标，鼠标也等抬起再提交。别的页面保留原来的按下响应。
  tapTarget: ((p: Vec2) => string) | null = null;

  // 列表移动只撤销点按，保留拖动归属，让本次滑动能继续。
  cancelTap(): void {
    this.tapDown = null;
    this.mouseDownPt = null;
    this.pointerCancelled = true;
    this.clearClicks();
  }

  /**
   * 新的界面打开时调用：作废正在进行的触点（手指还按在摇杆上时升级屏弹出，
   * 之后抬起不应被当成本界面的点击），并丢弃本帧已排队的点击。
   */
  cancelPendingTouch(): void {
    this.dragDY = 0;
    this.dragStart = null;
    this.dragOwner = null;
    this.cancelTap();
  }

  /**
   * 当前是否应该显示键盘提示。
   * - 桌面（从未触摸）：显示
   * - 触屏设备：只有最近 30s 内按过物理按键才显示（外接键盘场景），否则不显示
   */
  get showKeyHints(): boolean {
    if (!this.isTouch) return true;
    // 触屏设备：只有「最近 30s 内按过物理键，且之后没再触摸」才显示（外接键盘正在用的场景）
    if (this.lastTouchAt > this.lastKeyDownAt) return false;
    return this.lastKeyDownAt >= 0 && performance.now() - this.lastKeyDownAt < this.KEY_HINT_WINDOW_MS;
  }

  /** 最近一次触摸的时刻；-1 = 从未 */
  private lastTouchAt = -1;

  /** 真实键盘事件判定：有合法 code，且 key 不是 Unidentified / 空 / 安卓返回键之类 */
  private looksLikeRealKey(e: KeyboardEvent): boolean {
    if (!e.code || e.code === '' || e.code === 'Unidentified') return false;
    const k = e.key;
    if (!k || k === 'Unidentified' || k === 'GoBack' || k === 'MediaPlayPause') return false;
    return true;
  }

  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  // v1.8.0：长按横向键的归属一直保持到抬起，触柜和关闭卡片都不能中途改作另一种操作。
  private readonly choiceKeys = new Set<string>();
  private readonly clicks: PointerPoint[] = [];
  readonly mouse: Vec2 = { x: -1, y: -1 };
  /** 本帧鼠标是否移动过（用于菜单在键盘/鼠标之间切换焦点） */
  mouseMoved = false;
  // v1.8.0：升级页封条的二次确认需要知道两帧之间发生的取消，不改变点击队列。
  pointerCancelled = false;
  /** 本帧滚轮增量（像素，向上为负） */
  wheelY = 0;
  /** 本帧触屏拖拽增量（触点 y 变化；用于列表滚动） */
  dragDY = 0;
  // v1.8.0：菜单拖动超过点按容差后仍保留起点，抬手帧也能判断手势来自哪一栏。
  dragStart: Vec2 | null = null;
  /** 技能按钮（触屏）：摇杆对侧下角 */
  skillPressed = false;
  private gestureCallbacks: (() => void)[] = [];
  private readonly axis: Vec2 = { x: 0, y: 0 };

  /** 虚拟摇杆状态 */
  private joyId: number | null = null;
  /** 触屏点按：按下时记录位置与时间，抬起时若仍在同一处且未超时才算一次点击（避免一次点按被当成两次） */
  private tapDown: { id: number; x: number; y: number; cx: number; cy: number; t: number; bounds: TapBounds; target?: string } | null = null;
  /** 桌面鼠标左键按住时的当前坐标（用于按钮按下态反馈） */
  private mouseDownPt: Vec2 | null = null;
  private dragOwner: number | null = null;
  private lastDragY = 0;
  private readonly TAP_MAX_MS = 400;
  private readonly TAP_SLOP = 14;
  private readonly joyOrigin: Vec2 = { x: 0, y: 0 };
  private readonly joyPoint: Vec2 = { x: 0, y: 0 };
  private readonly joyVec: Vec2 = { x: 0, y: 0 };

  /** 画布位置与尺寸缓存：避免每次 pointermove / mousemove 触发同步布局回流 getBoundingClientRect() */
  private rect: DOMRect | null = null;
  private getRect(): DOMRect {
    if (!this.rect) this.rect = this.target.getBoundingClientRect();
    return this.rect;
  }

  constructor(private readonly target: HTMLElement) {
    const invalidateRect = (): void => {
      this.rect = null;
    };
    window.addEventListener('scroll', invalidateRect, true);
    window.visualViewport?.addEventListener('scroll', invalidateRect);
    window.visualViewport?.addEventListener('resize', invalidateRect);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(invalidateRect).observe(target);
    window.addEventListener('resize', invalidateRect);
    window.addEventListener('orientationchange', invalidateRect);
    window.addEventListener('keydown', (e) => {
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      // 只有「像真实键盘」的按键才算用键盘：安卓 WebView / 部分浏览器会为返回键、音量键或输入法派发
      // code 为空或 key 为 Unidentified / GoBack 的假 keydown，不能让它们把键帽提示召回手机界面
      if (this.looksLikeRealKey(e)) this.lastKeyDownAt = performance.now();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.fireGesture();
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.choiceKeys.delete(e.code);
    });
    // 窗口失焦时清空按键，避免"粘键"导致角色一直移动
    window.addEventListener('blur', () => {
      this.down.clear();
      this.choiceKeys.clear();
      this.cancelPendingTouch();
      this.releaseJoystick();
    });
    target.addEventListener('mousemove', (e) => {
      this.updateMouse(e);
      this.mouseMoved = true;
      if (this.mouseDownPt) {
        this.mouseDownPt.x = this.mouse.x;
        this.mouseDownPt.y = this.mouse.y;
      }
    });
    target.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || this.tapTarget) return;
      this.updateMouse(e);
      this.mouseDownPt = { x: this.mouse.x, y: this.mouse.y };
      this.clicks.push({ x: this.mouse.x, y: this.mouse.y });
      this.fireGesture();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDownPt = null;
    });
    target.addEventListener('mouseleave', () => {
      this.pointerCancelled = true;
      this.mouseDownPt = null;
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener(
      'wheel',
      (e) => {
        this.updateMouse(e);
        this.wheelY += e.deltaY;
        e.preventDefault();
      },
      { passive: false },
    );

    // 触屏：统一走 Pointer 事件（iOS 13+ / Android Chrome 均支持）
    target.addEventListener(
      'pointerdown',
      (e) => {
        this.rect = this.target.getBoundingClientRect();
        if (e.pointerType === 'mouse') {
          if (!this.tapTarget || e.button !== 0) return;
        } else {
          this.touchSeen = true;
          this.lastTouchAt = performance.now();
          e.preventDefault();
        }
        if (!this.joystickEnabled && this.dragOwner !== null) return;
        this.updatePointer(e);
        this.fireGesture();
        const r = this.getRect();
        // v1.8.0：先绑定已画出的战斗卡片，连卡片留白也不能穿透到摇杆或技能。鼠标不启动摇杆。
        const bound = this.tapTarget?.(this.mouse);
        const touchControl = this.joystickEnabled && !bound && e.pointerType !== 'mouse';
        // 技能按钮：仅战斗进行中（joystickEnabled）生效，避免非战斗菜单点击被误吞
        if (touchControl) {
          const sb = skillButtonRect(r.width, r.height);
          if (this.mouse.x >= sb.x && this.mouse.x <= sb.x + sb.w && this.mouse.y >= sb.y && this.mouse.y <= sb.y + sb.h) {
            this.skillPressed = true;
            return;
          }
        }
        // v1.8.0：镜像只翻转移动和技能。右上暂停与军械柜始终优先。
        const pause = pauseButtonRect(r.width, r.height);
        const onPause = this.mouse.x >= pause.x && this.mouse.x <= pause.x + pause.w
          && this.mouse.y >= pause.y && this.mouse.y <= pause.y + pause.h;
        const fromSide = joystickRight() ? r.width - this.mouse.x : this.mouse.x;
        if (touchControl && !onPause && this.joyId === null && fromSide < r.width * JOY_ZONE) {
          this.joystickStarted = true;
          this.joyId = e.pointerId;
          this.joyOrigin.x = this.mouse.x;
          this.joyOrigin.y = this.mouse.y;
          this.joyPoint.x = this.mouse.x;
          this.joyPoint.y = this.mouse.y;
          this.joyVec.x = 0;
          this.joyVec.y = 0;
          try {
            target.setPointerCapture(e.pointerId);
          } catch {
            // 某些浏览器在合成事件下不支持捕获，忽略
          }
        } else if (this.dragOwner === null) {
          this.dragOwner = e.pointerId;
          this.lastDragY = this.mouse.y;
          this.dragStart = { x: this.mouse.x, y: this.mouse.y };
          this.dragDY = 0;
          const { x, y } = this.mouse;
          this.tapDown = { id: e.pointerId, target: bound, x, y, cx: x, cy: y, t: performance.now(), bounds: { min: { x, y }, max: { x, y } } };
        }
      },
      { passive: false },
    );
    target.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'mouse' && !this.tapTarget) return;
        // 非摇杆触点的拖动（列表滚动）
        if (e.pointerId !== this.joyId) {
          if (e.pointerId !== this.dragOwner) return;
          const r0 = this.getRect();
          const px = e.clientX - r0.left;
          const y = e.clientY - r0.top;
          if (px < 0 || px > r0.width || y < 0 || y > r0.height) {
            this.dragOwner = null;
            this.pointerCancelled = true;
            this.tapDown = null;
            return;
          }
          if (this.tapDown && e.pointerId === this.tapDown.id) {
            for (const p of e.getCoalescedEvents?.() ?? []) {
              extendBounds(this.tapDown.bounds, p.clientX - r0.left, p.clientY - r0.top);
            }
            extendBounds(this.tapDown.bounds, px, y);
            this.tapDown.cx = px;
            this.tapDown.cy = y;
            if (Math.hypot(px - this.tapDown.x, y - this.tapDown.y) > this.TAP_SLOP) {
              // 拖动超过点按容差即取消按下态，避免列表滑动时手指下方的项闪烁
              this.pointerCancelled = true;
              this.tapDown = null;
            }
          }
          this.dragDY += y - this.lastDragY;
          this.lastDragY = y;
          return;
        }
        e.preventDefault();
        this.updatePointer(e);
        this.joyPoint.x = this.mouse.x;
        this.joyPoint.y = this.mouse.y;
        let dx = this.joyPoint.x - this.joyOrigin.x;
        let dy = this.joyPoint.y - this.joyOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > JOY_RADIUS) {
          dx = (dx / len) * JOY_RADIUS;
          dy = (dy / len) * JOY_RADIUS;
          this.joyPoint.x = this.joyOrigin.x + dx;
          this.joyPoint.y = this.joyOrigin.y + dy;
        }
        const mag = Math.min(1, len / JOY_RADIUS);
        // 死区内视为不动；超出死区后放大到 0~maxMul，并按 gamma 压曲线（手机：轻推即接近全速，推满略快于桌面）
        const linear = mag < JOY_DEADZONE ? 0 : (mag - JOY_DEADZONE) / (1 - JOY_DEADZONE);
        const strength = Math.pow(linear, CONFIG.touchMove.gamma) * CONFIG.touchMove.maxMul;
        const norm = len > 0.0001 ? 1 / len : 0;
        this.joyVec.x = dx * norm * strength;
        this.joyVec.y = dy * norm * strength;
      },
      { passive: false },
    );
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.dragOwner) this.dragOwner = null;
      if (e.pointerId === this.joyId) this.releaseJoystick();
      // 触屏点按在「抬起」时确认：和按下同一触点、位移小、未超时才算一次点击
      const tap = this.tapDown;
      if (tap && tap.id === e.pointerId) {
        this.tapDown = null;
        this.updatePointer(e);
        const moved = Math.hypot(this.mouse.x - tap.x, this.mouse.y - tap.y);
        const r = this.getRect();
        const inside = this.mouse.x >= 0 && this.mouse.x <= r.width && this.mouse.y >= 0 && this.mouse.y <= r.height;
        if (inside && moved <= this.TAP_SLOP && performance.now() - tap.t <= this.TAP_MAX_MS) {
          extendBounds(tap.bounds, this.mouse.x, this.mouse.y);
          this.clicks.push({ x: tap.x, y: tap.y, bounds: tap.bounds, target: tap.target });
        } else this.pointerCancelled = true;
      }
    };
    target.addEventListener('pointerup', end);
    const cancel = (e: PointerEvent): void => {
      if (e.pointerId === this.dragOwner) {
        this.pointerCancelled = true;
        this.tapDown = null;
        this.dragOwner = null;
      }
      if (e.pointerId === this.joyId) this.releaseJoystick();
    };
    target.addEventListener('pointerleave', cancel);
    target.addEventListener('pointercancel', cancel);
  }

  /** 首次用户交互时回调（浏览器要求手势后才能播放音频） */
  onFirstGesture(fn: () => void): void {
    this.gestureCallbacks.push(fn);
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** 本帧是否刚按下了任一给定按键 */
  pressedAny(...codes: string[]): boolean {
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }

  /** 每次取出最早一次尚未处理的点击。 */
  consumeClick(): PointerPoint | null {
    const click = this.clicks.shift();
    if (!click || (click.target !== undefined && click.target !== this.tapTarget?.(click))) return null;
    return click;
  }

  clearClicks(): void {
    this.clicks.length = 0;
  }

  /** 当前按住的屏幕坐标（触屏点按或鼠标左键按住；列表拖动超容差或抬起时自动清零），供按钮按下态使用 */
  get pointerDown(): PointerPoint | null {
    if (this.tapDown) return { x: this.tapDown.cx, y: this.tapDown.cy, bounds: this.tapDown.bounds };
    return this.mouseDownPt;
  }

  /** 虚拟摇杆当前状态（未按下时为 null），供 HUD 绘制 */
  get joystick(): JoystickState | null {
    return this.joyId === null
      ? null
      : { ox: this.joyOrigin.x, oy: this.joyOrigin.y, x: this.joyPoint.x, y: this.joyPoint.y };
  }

  /** 归一化后的移动方向（斜向不会更快）；键盘优先，其次摇杆（摇杆为模拟量） */
  // v1.8.0：待决卡片使用左右箭头时，仍能用字母键和摇杆移动。
  moveAxis(selecting = false): Vec2 {
    let x = 0;
    let y = 0;
    if (selecting) {
      for (const k of ['ArrowLeft', 'ArrowRight']) if (this.pressed.has(k) && this.down.has(k)) this.choiceKeys.add(k);
    }
    if (MOVE_LEFT.some((k) => this.down.has(k) && !this.choiceKeys.has(k))) x -= 1;
    if (MOVE_RIGHT.some((k) => this.down.has(k) && !this.choiceKeys.has(k))) x += 1;
    if (MOVE_UP.some((k) => this.down.has(k))) y -= 1;
    if (MOVE_DOWN.some((k) => this.down.has(k))) y += 1;
    const len = Math.hypot(x, y);
    if (len > 0) {
      this.axis.x = x / len;
      this.axis.y = y / len;
    } else if (this.joyId !== null) {
      this.axis.x = this.joyVec.x;
      this.axis.y = this.joyVec.y;
    } else {
      this.axis.x = 0;
      this.axis.y = 0;
    }
    return this.axis;
  }

  /** 每帧末尾调用，清空"本帧"类输入 */
  endFrame(): void {
    this.rect = null;
    this.pressed.clear();
    this.mouseMoved = false;
    this.pointerCancelled = false;
    this.wheelY = 0;
    this.dragDY = 0;
    if (this.dragOwner === null) this.dragStart = null;
    this.skillPressed = false;
  }

  // v1.8.0：结算或退出对局时也应释放摇杆，不能把移动带到下一局。
  releaseJoystick(): void {
    this.joyId = null;
    this.joyVec.x = 0;
    this.joyVec.y = 0;
  }

  private updateMouse(e: MouseEvent): void {
    const r = this.getRect();
    this.mouse.x = e.clientX - r.left;
    this.mouse.y = e.clientY - r.top;
  }

  private updatePointer(e: PointerEvent): void {
    const r = this.getRect();
    this.mouse.x = e.clientX - r.left;
    this.mouse.y = e.clientY - r.top;
  }

  private fireGesture(): void {
    if (this.gestureCallbacks.length === 0) return;
    const fns = this.gestureCallbacks;
    this.gestureCallbacks = [];
    for (const fn of fns) fn();
  }
}

/** 触屏暂停按钮的位置（CSS 像素，右上角、击杀数下方，避免遮挡） */
// v1.8.0：宽屏四边各扩 2 像素，按钮中心不动。
export const PAUSE_BTN = { size: 44, margin: 12, top: 116 } as const;
/** 窄屏（手机）：暂停按钮放右上角，可点区域 44px */
export const PAUSE_BTN_NARROW = { size: 44, margin: 10, top: 10 } as const;

/** 触屏技能按钮：摇杆对侧下角，可点区 64 × 64 */
export const SKILL_BTN = { size: 64, margin: 18, bottom: 28 } as const;
export function skillButtonRect(w: number, h: number): { x: number; y: number; w: number; h: number } {
  return { x: joystickRight() ? SKILL_BTN.margin : w - SKILL_BTN.margin - SKILL_BTN.size, y: h - SKILL_BTN.bottom - SKILL_BTN.size, w: SKILL_BTN.size, h: SKILL_BTN.size };
}

export function pauseButtonRect(w: number, _h: number): { x: number; y: number; w: number; h: number } {
  if (w < 640) {
    const p = PAUSE_BTN_NARROW;
    return { x: w - p.margin - p.size, y: p.top, w: p.size, h: p.size };
  }
  return { x: w - PAUSE_BTN.margin - PAUSE_BTN.size, y: PAUSE_BTN.top, w: PAUSE_BTN.size, h: PAUSE_BTN.size };
}
