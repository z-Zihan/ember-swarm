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
const MIX_CACHE_MAX = 256;

/** 仅供回归测试核验混色表上限，确保无无界增长 */
export function mixCacheSize(): number {
  return mixCache.size;
}

/** 两个 #rrggbb 颜色按 t 线性混合，返回 #rrggbb（32 档量化 + 有界缓存，防连续浮点造成内存泄漏） */
export function mix(a: string, b: string, t: number): string {
  const q = Math.round(Math.max(0, Math.min(1, t)) * 32);
  const key = a + b + q;
  let out = mixCache.get(key);
  if (out === undefined) {
    const na = parseInt(a.slice(1), 16);
    const nb = parseInt(b.slice(1), 16);
    const f = q / 32;
    const r = Math.round(((na >> 16) & 255) + ((((nb >> 16) & 255) - ((na >> 16) & 255)) * f));
    const g = Math.round(((na >> 8) & 255) + ((((nb >> 8) & 255) - ((na >> 8) & 255)) * f));
    const bl = Math.round((na & 255) + (((nb & 255) - (na & 255)) * f));
    out = `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
    if (mixCache.size >= MIX_CACHE_MAX) {
      const oldest = mixCache.keys().next().value;
      if (oldest !== undefined) mixCache.delete(oldest);
    }
    mixCache.set(key, out);
  }
  return out;
}

/**
 * 设计 tokens：「余烬黑曜工坊 × 电影标题卡」（Obsidian & Forged Ember）。
 * 暖黑曜石底 + 锻造金属层次面 + 高对比骨白文字 + 熔铸琥珀强调色。
 */
export const TOKENS = {
  /** 黑曜底色 */
  ink: '#090a0e',
  ink2: '#13151d',
  /** 抬升层：悬停/分段/按钮底色 */
  ink3: '#1e212d',
  /** 锻造面板高光顶面色 */
  inkSurface: '#252836',
  /** 骨白：主文字 */
  bone: '#efeae0',
  /** 骨白 70% 叠在墨底上的实色（rgba() 需要 hex，故预先混合） */
  boneDim: '#aca69b',
  /** 固定灰：未解锁/禁用态文字（保证暗底对比度，不再低 alpha 叠暗） */
  muted: '#727b85',
  /** 琥珀信号色：核心强调色 */
  signal: '#ffb347',
  signalHot: '#ffd685',
  signalDeep: '#d97524',
  /** 铁锈：余烬、次级暖色 */
  rust: '#d9622b',
  /** 钢灰：标签、说明文字 */
  steel: '#909da8',
  /** 警报红：伤害、Boss、危急 */
  alarm: '#ff5247',
  /** 冰钢蓝：冰缓/护盾/战术信息 */
  frost: '#7fd4ff',
  /** 鼠尾草绿：治疗/撤离安全区 */
  sage: '#7ce0a3',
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
