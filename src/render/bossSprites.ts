import { reducedMotion } from './motion';
/**
 * Boss 3D 精灵（v1.0）：public/bosses/<name>.webp 是 Hyper3D 低模经 three.js 渲染的 8 帧俯视序列
 * （frame 0 头朝右、顺时针每帧 45°）。绘制时按朝向选帧；受击闪白用纯白剪影。
 * 15 个 Boss 对应 kind → 文件名（v1.6.3 补上旧 8 场的 5 个：雷冠 / 冰骸 / 血侯 / 骸甲 / 焰蛹）。
 */
import { loadImage } from './assets';

const base = import.meta.env.BASE_URL;

/** EnemyKind → 精灵文件名 */
const BOSS_SPRITE: Readonly<Partial<Record<string, string>>> = {
  boss: 'emberking',
  foldbeast: 'foldbeast',
  tracemoth: 'tracemoth',
  louverbeetle: 'louverbeetle',
  keyduchess: 'keyduchess',
  weaverwidow: 'weaverwidow',
  scalearbiter: 'scalearbiter',
  sealpriest: 'sealpriest',
  jawemperor: 'jawemperor',
  embergod: 'embergod',
  thorncrown: 'thorncrown',
  icegiant: 'icegiant',
  bloodlord: 'bloodlord',
  bonefort: 'bonefort',
  emberbrood: 'emberbrood',
};

const FRAMES = 8;
const whiteCache = new Map<string, HTMLCanvasElement>();

/** 预载指定 Boss 贴图（按当前关 Boss 按需触发，避免开局并发拉取全 10 个 Boss） */
export function preloadBossSprite(kind: string): void {
  const name = BOSS_SPRITE[kind];
  if (name) loadImage(`${base}bosses/${name}.webp`);
}

/** 切局时释放 Boss 纯白剪影画布（大尺寸画布主动归零宽高，便于 iOS Safari 及时回收显存） */
export function clearBossWhiteCache(): void {
  for (const c of whiteCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  whiteCache.clear();
}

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

/** 画 Boss 精灵；返回 false 表示该 Boss 没有贴图（调用方回退矢量） */
export function drawBossSprite(ctx: CanvasRenderingContext2D, e: { def: { kind: string; radius: number; color: string }; angle: number; flash: number }): boolean {
  const name = BOSS_SPRITE[e.def.kind];
  if (!name) return false;
  const src = `${base}bosses/${name}.webp`;
  const img = loadImage(src);
  if (!img) return false;
  const cell = img.naturalHeight;
  // 朝向 → 帧：angle 0 = 朝右 = frame 0；顺时针为正
  const norm = ((e.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const frame = Math.round(norm / ((Math.PI * 2) / FRAMES)) % FRAMES;
  // Boss 贴图按半径的 3.2 倍画；手机镜头 0.55× 时再按 1/zoom 补偿（否则屏幕上只占 22%，压不住场）
  const zoom = (window as unknown as { __emberZoom?: number }).__emberZoom ?? 1;
  const mobileBoost = zoom < 0.8 ? Math.min(1.5, (0.8 / zoom) * 0.9) : 1;
  const w = e.def.radius * 3.2 * mobileBoost;
  const h = w;
  const flash = !reducedMotion && e.flash > 0;
  ctx.save();
  // Boss 受击闪白：本体照常画，上面叠一层半透明白剪影（Boss 被连续攻击时 flash 几乎常驻，整只变白会看不见本体）
  ctx.drawImage(img, frame * cell, 0, cell, cell, -w / 2, -h / 2, w, h);
  if (flash) {
    ctx.globalAlpha = 0.45;
    ctx.drawImage(whiteSilhouette(img, src), frame * cell, 0, cell, cell, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
  return true;
}
