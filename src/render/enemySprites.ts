import { reducedMotion } from './motion';
import type { Enemy, EnemyKind } from '../entities/Enemy';
import { loadImage } from './assets';

/**
 * AI 生成的虫子贴图（v0.7.4）：public/sprites/<kind>.webp，纯黑底生成后按亮度抠成透明，
 * 头部统一朝 +x；绘制时随朝向旋转，受击闪白换成纯白剪影。
 * v1.6.3 补上精英 / 妨愈虫 / 护盾兵 / 尖叫者 / 哨戒晶 / 烬之母：全部敌种都有生成图或建模。
 */
const base = import.meta.env.BASE_URL;

const SPRITE_KINDS: ReadonlySet<EnemyKind> = new Set<EnemyKind>([
  'swarmer',
  'brute',
  'mantis',
  'spitter',
  'bomber',
  'splitter',
  'phantom',
  'slime',
  'charger',
  'carrier',
  'wisp',
  'weaver',
  'leaper',
  'regen',
  'elite',
  'healer',
  'shieldbearer',
  'screamer',
  'sentry',
  'broodmother',
]);

/** 每种敌种的贴图路径只拼一次（原来每敌人每帧拼字符串 + 哈希查找） */
const SRC: Partial<Record<EnemyKind, string>> = {};
for (const k of SPRITE_KINDS) SRC[k] = `${base}sprites/${k}.webp`;

/** 贴图宽度 = 碰撞半径 × 该倍率（贴图含腿 / 触角 / 翅膀，整体比碰撞圆大一圈） */
const WIDTH_MUL: Readonly<Partial<Record<EnemyKind, number>>> = {
  swarmer: 1.4,
  brute: 1.3,
  mantis: 1.7,
  spitter: 1.35,
  bomber: 1.25,
  splitter: 1.35,
  phantom: 1.6,
  slime: 1.3,
  charger: 1.35,
  carrier: 1.3,
  wisp: 1.3,
  weaver: 1.7,
  leaper: 1.45,
  regen: 1.25,
  elite: 1.45,
  healer: 1.35,
  shieldbearer: 1.5,
  screamer: 1.5,
  sentry: 1.45,
  broodmother: 1.45,
};

const whiteCache = new Map<string, HTMLCanvasElement>();

/** 按当前关敌人池按需预载敌人贴图 */
export function preloadEnemySprite(kind: EnemyKind): void {
  const src = SRC[kind];
  if (src) loadImage(src);
}

/** 切局时释放敌人纯白剪影画布 */
export function clearEnemyWhiteCache(): void {
  for (const c of whiteCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  whiteCache.clear();
}

/** 受击闪白用的纯白剪影（按图片缓存） */
function whiteSilhouette(src: HTMLImageElement, key: string): HTMLCanvasElement {
  const hit = whiteCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const g = c.getContext('2d');
  if (g) {
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
  }
  whiteCache.set(key, c);
  return c;
}

/** 画生成贴图；返回 false 表示该种类没有贴图或图片尚未加载（调用方回退矢量画法） */
export function drawEnemySprite(ctx: CanvasRenderingContext2D, e: Enemy): boolean {
  const kind = e.def.kind;
  if (!SPRITE_KINDS.has(kind)) return false;
  const src = SRC[kind];
  if (!src) return false;
  const img = loadImage(src);
  if (!img) return false;
  const w = e.def.radius * 2 * (WIDTH_MUL[kind] ?? 1.3);
  const h = (w * img.naturalHeight) / img.naturalWidth;
  ctx.rotate(e.angle);
  ctx.drawImage(!reducedMotion && e.flash > 0 ? whiteSilhouette(img, src) : img, -w / 2, -h / 2, w, h);
  return true;
}
