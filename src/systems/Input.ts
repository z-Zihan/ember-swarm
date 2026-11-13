import type { Vec2 } from '../game/math';

const MOVE_UP = ['KeyW', 'ArrowUp'];
const MOVE_DOWN = ['KeyS', 'ArrowDown'];
const MOVE_LEFT = ['KeyA', 'ArrowLeft'];
const MOVE_RIGHT = ['KeyD', 'ArrowRight'];

/** 需要阻止浏览器默认行为的按键（页面滚动等） */
const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1', 'F2', 'F3']);

/**
 * 键鼠输入。
 * - isDown：持续按住
 * - pressed：本帧刚按下（每帧 endFrame 时清空）
 * 后续接手柄时，在这里统一抽象成"动作"即可，游戏逻辑不必改动。
 */
export class Input {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private click: Vec2 | null = null;
  readonly mouse: Vec2 = { x: -1, y: -1 };
  /** 本帧鼠标是否移动过（用于菜单在键盘/鼠标之间切换焦点） */
  mouseMoved = false;
  private gestureCallbacks: (() => void)[] = [];
  private readonly axis: Vec2 = { x: 0, y: 0 };

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.fireGesture();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    // 窗口失焦时清空按键，避免"粘键"导致角色一直移动
    window.addEventListener('blur', () => this.down.clear());
    target.addEventListener('mousemove', (e) => {
      this.updateMouse(e);
      this.mouseMoved = true;
    });
    target.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.updateMouse(e);
      this.click = { x: this.mouse.x, y: this.mouse.y };
      this.fireGesture();
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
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

  /** 读取本帧点击；读取后清空，避免多个界面重复响应 */
  consumeClick(): Vec2 | null {
    const c = this.click;
    this.click = null;
    return c;
  }

  /** 归一化后的移动方向（斜向不会更快） */
  moveAxis(): Vec2 {
    let x = 0;
    let y = 0;
    if (MOVE_LEFT.some((k) => this.down.has(k))) x -= 1;
    if (MOVE_RIGHT.some((k) => this.down.has(k))) x += 1;
    if (MOVE_UP.some((k) => this.down.has(k))) y -= 1;
    if (MOVE_DOWN.some((k) => this.down.has(k))) y += 1;
    const len = Math.hypot(x, y);
    this.axis.x = len > 0 ? x / len : 0;
    this.axis.y = len > 0 ? y / len : 0;
    return this.axis;
  }

  /** 每帧末尾调用，清空"本帧"类输入 */
  endFrame(): void {
    this.pressed.clear();
    this.click = null;
    this.mouseMoved = false;
  }

  private updateMouse(e: MouseEvent): void {
    const r = this.target.getBoundingClientRect();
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
