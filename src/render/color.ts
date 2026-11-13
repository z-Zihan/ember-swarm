/**
 * 颜色工具：把 #rrggbb 转成带透明度的 rgba 字符串（带缓存，避免每帧重复拼接）。
 */
const cache = new Map<string, string>();

export function rgba(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 100) / 100;
  const key = hex + a;
  let out = cache.get(key);
  if (out === undefined) {
    const n = parseInt(hex.slice(1), 16);
    out = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    cache.set(key, out);
  }
  return out;
}

/** 全局调色板：暗色背景 + 余烬暖色 + 玩家冷色对比 */
export const PALETTE = {
  bg: '#0b0910',
  bgDeep: '#050409',
  player: '#7cf6ff',
  playerCore: '#e8feff',
  ember: '#ff7a2f',
  emberHot: '#ffd27a',
  hp: '#ff4d5e',
  xp: '#5ad1ff',
  gold: '#ffcc4d',
  boss: '#ff2d55',
  text: '#f4ece4',
  textDim: '#a79c95',
  panel: '#120e16',
  panelBorder: '#ff8c50',
} as const;

export const UI_FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
