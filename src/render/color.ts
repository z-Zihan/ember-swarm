/**
 * 颜色工具：把 #rrggbb 转成带透明度的 rgba 字符串。
 * 每种颜色首次使用时预生成 101 项表（alpha 0.00~1.00），之后 table[Math.round(a*100)] 直接查，
 * 热路径上不再拼接缓存键字符串。
 */
const tables = new Map<string, readonly string[]>();

function rgbaTable(hex: string): readonly string[] {
  const n = parseInt(hex.slice(1), 16);
  const prefix = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},`;
  const table: string[] = [];
  for (let i = 0; i <= 100; i++) table.push(`${prefix}${i / 100})`);
  tables.set(hex, table);
  return table;
}

export function rgba(hex: string, alpha: number): string {
  const table = tables.get(hex) ?? rgbaTable(hex);
  return table[Math.round(Math.max(0, Math.min(1, alpha)) * 100)] as string;
}

const mixCache = new Map<string, string>();

/** 两个 #rrggbb 颜色按 t 线性混合，返回 #rrggbb（带缓存，用于从主色派生暗部/亮部） */
export function mix(a: string, b: string, t: number): string {
  const key = a + b + t;
  let out = mixCache.get(key);
  if (out === undefined) {
    const na = parseInt(a.slice(1), 16);
    const nb = parseInt(b.slice(1), 16);
    let n = 0;
    for (const shift of [16, 8, 0]) {
      const ca = (na >> shift) & 255;
      const cb = (nb >> shift) & 255;
      n |= Math.round(ca + (cb - ca) * t) << shift;
    }
    out = `#${n.toString(16).padStart(6, '0')}`;
    mixCache.set(key, out);
  }
  return out;
}

/**
 * 设计 tokens：「避难所标识牌 × 电影标题卡」。
 * 深墨底 + 高对比米白文字 + 琥珀信号色强调，其余颜色都从这几种派生。
 */
export const TOKENS = {
  /** 墨黑：底色 */
  ink: '#0b0d0f',
  ink2: '#14181b',
  /** 抬升层：悬停/分段底色 */
  ink3: '#1d2328',
  /** 骨白：主文字 */
  bone: '#e8e4da',
  /** 骨白 70% 叠在墨底上的实色（rgba() 需要 hex，故预先混合） */
  boneDim: '#a8a399',
  /** 固定灰：未解锁/禁用态文字（保证暗底对比度，不再低 alpha 叠暗） */
  muted: '#6d767d',
  /** 琥珀信号色：唯一的强调色 */
  signal: '#ffb347',
  signalHot: '#ffc977',
  /** 铁锈：余烬、次级暖色 */
  rust: '#d2622a',
  /** 钢灰：标签、说明文字 */
  steel: '#8d9aa3',
  /** 警报红：伤害、Boss、危急 */
  alarm: '#ff5a40',
} as const;

/** 全局调色板：保留原有语义键名，色值全部映射到 TOKENS 体系 */
export const PALETTE = {
  bg: '#0e1013',
  bgDeep: TOKENS.ink,
  /** 玩家：骨白，与暖色虫群形成冷暖对比 */
  player: TOKENS.bone,
  playerCore: '#fbf8f1',
  ember: TOKENS.rust,
  emberHot: TOKENS.signal,
  hp: TOKENS.alarm,
  /** 经验：琥珀信号色（进度条语言与参考一致） */
  xp: '#4dff9a',
  gold: TOKENS.signalHot,
  boss: TOKENS.alarm,
  /** 回复：低饱和鼠尾草绿，只在治疗飘字/卡片上出现 */
  heal: '#b4cf9a',
  /** 灼烧：跳伤飘字与燃烧火苗 */
  burn: '#ff7a2a',
  text: TOKENS.bone,
  textDim: TOKENS.boneDim,
  steel: TOKENS.steel,
  panel: TOKENS.ink,
  panelBorder: TOKENS.bone,
} as const;

/** 标签/正文字体 */
export const UI_FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
/** 数字字体：等宽，用于计时、计数、数值 */
export const MONO_FONT = '"SF Mono", "JetBrains Mono", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", ui-monospace, monospace';
