/**
 * 通用数学工具。
 * 全部为无副作用的纯函数，供各模块复用。
 */

/** 二维向量 */
export interface Vec2 {
  x: number;
  y: number;
}

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 与帧率无关的指数平滑：lambda 越大追得越快 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** 闭区间随机整数 */
export function randInt(min: number, max: number): number {
  return Math.floor(randRange(min, max + 1));
}

/** 把角度规整到 [-PI, PI) */
export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

/** 缓出（三次） */
export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

/** 回弹缓出，用于 UI 弹出 */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = clamp(t, 0, 1) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

/** 原地删除满足条件的元素（不分配新数组，保持顺序） */
export function removeWhere<T>(arr: T[], pred: (item: T) => boolean): void {
  let w = 0;
  for (let r = 0; r < arr.length; r++) {
    const item = arr[r] as T;
    if (!pred(item)) arr[w++] = item;
  }
  arr.length = w;
}

/** 按权重随机抽取一项 */
export function weightedPick<T>(entries: readonly { value: T; weight: number }[]): T {
  let total = 0;
  for (const e of entries) total += e.weight;
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= e.weight;
    if (roll <= 0) return e.value;
  }
  const last = entries[entries.length - 1];
  if (!last) throw new Error('weightedPick: 候选列表为空');
  return last.value;
}

/** 整数千分位格式化（避免战斗 HUD 每帧调用 toLocaleString 触发 Intl 开销） */
export function formatCount(n: number): string {
  const v = Math.trunc(n);
  if (v >= 0 && v < 1000) return String(v);
  const s = String(Math.abs(v));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return v < 0 ? '-' + out : out;
}

/** 秒 → mm:ss */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 按等级读取数值表（等级从 1 开始，越界时取最近的端点） */
export function levelValue(table: readonly number[], level: number): number {
  const v = table[clamp(level, 1, table.length) - 1];
  if (v === undefined) throw new Error('levelValue: 数值表为空');
  return v;
}
