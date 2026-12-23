import type { World } from '../game/World';

// v1.8.0：设置独立于进度。每次打开页面读一次，只有手动选择才覆盖系统偏好。
const KEY = 'ember.reducedMotion';

export function initialMotionSetting(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === '0' || saved === '1') return saved === '1';
  } catch { /* 隐私模式仍可跟随系统。 */ }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

export let reducedMotion = initialMotionSetting();

export function toggleMotion(): void {
  reducedMotion = !reducedMotion;
  try {
    localStorage.setItem(KEY, reducedMotion ? '1' : '0');
  } catch { /* 禁止写入时保留本页的选择。 */ }
}

// v1.8.0：烬环的伤害判定早于走位，顿帧时还会跳过。常亮警报以绘制当帧的位置为准。
export function stormSignal({ player: p, storm }: Pick<World, 'player' | 'storm'>): number {
  if (!reducedMotion) return storm.warn;
  return Number(!p.dead && p.x * p.x + p.y * p.y > storm.radius * storm.radius);
}
