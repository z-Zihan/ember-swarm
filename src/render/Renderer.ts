import { reducedMotion } from './motion';
import type { Chest } from '../entities/Chest';
import { drawWeaponModel, weaponModelOf } from './weaponSprites';
import { drawHeroSprite, heroFrameFor, heroSpriteReady } from './heroSprites';
import { SCREAM_COLOR, type Enemy } from '../entities/Enemy';
import type { EnemyBullet } from '../entities/EnemyBullet';
import { GEM_COLORS, type Gem, type GemTier } from '../entities/Gem';
import type { Player } from '../entities/Player';
import type { Projectile } from '../entities/Projectile';
import { clamp, TAU } from '../game/math';
import type { PendingBlast, Puddle, World } from '../game/World';
import { EVAC_COLOR, type EvacBeacon } from '../systems/Evac';
import { BLOOD_MOON_COLOR, CRATE_RADIUS, type SupplyCrate } from '../systems/Events';
import { SpatialHash } from '../systems/SpatialHash';
import type { Storm } from '../systems/Storm';
import { Background, biomeIndexAt } from './Background';
import { mix, PALETTE, rgba, TOKENS, UI_FONT } from './color';
import { drawCreature, drawEgg, drawPlayerFigure } from './creatures';
import { drawGlow } from './glow';
import { bulletShade } from './bulletLook';
import { SpiritWolf } from '../weapons/SpiritWolf';
import { GenericWeapon } from '../weapons/catalog/GenericWeapon';
import type { Ally } from '../game/Ally';
import { weaponDefOf } from '../weapons/registry';
import type { BulletShape, BulletVisual } from './bulletLook';
import { polygonPath } from './shapes';
import { buildLayer, getLayer, type LayerSprite } from './spriteCache';
import { drawSummonSprite } from './summonSprites';
import { drawPickupSprite } from './pickupSprites';
import { loadImage } from './assets';
import { drawEffectSolid, drawEffectGlow } from './effectSprites';

/** 被霜牙减速的敌人叠加的冷色调 */
const CHILL_TINT = '#9fdcff';
/** 视口剔除的额外边距 */
const CULL_MARGIN = 80;
/** 冰蛞蝓水洼主色 */
const PUDDLE_COLOR = '#7fd8f0';
/** 织网者蛛网的颜色（与敌种主色一致） */
const WEB_COLOR = '#c9a7ff';
/** 幻影完全虚化时的不透明度 */
const PHANTOM_ALPHA = 0.28;
/** 血月 vignette 边缘最大不透明度 */
const BLOOD_MOON_ALPHA = 0.42;
/** 补给箱下落的起始高度（像素） */
const CRATE_DROP_HEIGHT = 260;
/** 烬环：圈外覆盖的暗红色、边界发光环的余烬橙红 */
const STORM_FOG_COLOR = '#4a0c10';
const STORM_RING_COLOR = '#ff5a2a';
/** 圈外暗红渐变的外沿（相对半径）：边界处淡、往外逐渐加深 */
const STORM_FOG_SPAN = 1.3;
/** 玩家在圈外时屏幕边缘红闪的最大不透明度 */
const STORM_EDGE_ALPHA = 0.5;
/** 撤离信标光柱的高度（像素，向屏幕上方延伸） */
const EVAC_BEAM_HEIGHT = 520;
/** 撤离信标部署的展开时长（秒） */
const EVAC_DEPLOY_TIME = 0.6;
/** v1.6.2：撤离闸门立在坚守圈北侧，门口比圈心高这么多 */
const EVAC_GATE_LIFT = 70;
/** 宝石贴图缓存键（按档位，常量串避免每帧拼接） */
const GEM_KEYS = ['gem.0', 'gem.1', 'gem.2'] as const;
/** 宝石描边色 */
const GEM_STROKE = 'rgba(255,255,255,0.7)';

/**
 * 宝石贴图：3 档各预渲染一张（菱形填充 + 1px 白描边），绘制时一次 blit，
 * 代替每颗每帧一条 polygon path 的 fill + stroke。
 */
function gemSprite(tier: GemTier, r: number): LayerSprite {
  const key = GEM_KEYS[tier];
  return (
    getLayer(key) ??
    buildLayer(key, r + 2, (g) => {
      // 晶体：主体 + 亮面（上半）+ 暗面（下半）+ 白色核心，放大后仍像一颗宝石而不是色块
      polygonPath(g, 0, 0, r, 4, Math.PI / 2);
      g.fillStyle = GEM_COLORS[tier];
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(-r, -r, r * 2, r);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(-r, r * 0.45, r * 2, r);
      g.restore();
      polygonPath(g, 0, 0, r, 4, Math.PI / 2);
      g.strokeStyle = GEM_STROKE;
      g.lineWidth = 1.2;
      g.lineJoin = 'miter';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(0, -r * 0.25, Math.max(1, r * 0.22), 0, Math.PI * 2);
      g.fill();
    })
  );
}

/**
 * 世界渲染器：负责画布尺寸/DPR、相机变换以及所有实体的程序化绘制。
 * UI 由 ui/ 下各模块在屏幕空间自行绘制。
 */
/** 弹体立体着色精灵缓存（LRU，上限 64）：离线执行一次 clip+明暗+高光+描边，每帧单次 drawImage，0 次 clip */
interface BulletSprite {
  readonly canvas: HTMLCanvasElement;
  readonly half: number;
  readonly rBucket: number;
}

const BULLET_SPRITE_MAX = 64;
const BULLET_SPRITE_RES = 2;
const bulletSpriteCache = new Map<string, BulletSprite>();

/** 弹体轮廓路径（局部坐标，沿 +x 为弹头方向；供离屏预渲染复用） */
function traceBulletPath(ctx: CanvasRenderingContext2D, shape: BulletShape, r: number): void {
  const s = r * 1.15;
  ctx.beginPath();
  switch (shape) {
    case 'needle':
      ctx.moveTo(s * 1.8, 0);
      ctx.lineTo(s * 0.5, s * 0.6);
      ctx.lineTo(-s * 1.1, s * 0.6);
      ctx.lineTo(-s * 1.1, -s * 0.6);
      ctx.lineTo(s * 0.5, -s * 0.6);
      ctx.closePath();
      break;
    case 'dart':
      ctx.moveTo(s * 1.5, 0);
      ctx.lineTo(s * 0.2, s * 0.55);
      ctx.lineTo(-s * 0.2, s * 0.28);
      ctx.lineTo(-s * 1.1, s * 0.7);
      ctx.lineTo(-s * 0.85, 0);
      ctx.lineTo(-s * 1.1, -s * 0.7);
      ctx.lineTo(-s * 0.2, -s * 0.28);
      ctx.lineTo(s * 0.2, -s * 0.55);
      ctx.closePath();
      break;
    case 'shard':
      ctx.moveTo(s * 1.4, 0);
      for (let i = 1; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.lineTo(Math.cos(a) * s * 0.9, Math.sin(a) * s * 0.55);
      }
      ctx.closePath();
      break;
    case 'blob':
      ctx.arc(0, 0, s, 0, TAU);
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        const rr = i % 2 === 0 ? s * 1.3 : s * 0.55;
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      break;
    case 'leaf':
      ctx.moveTo(s * 1.5, 0);
      ctx.quadraticCurveTo(0, s * 1.1, -s * 1.3, s * 0.2);
      ctx.quadraticCurveTo(-s * 0.3, s * 0.35, s * 0.6, 0);
      ctx.quadraticCurveTo(-s * 0.3, -s * 0.35, -s * 1.3, -s * 0.2);
      ctx.quadraticCurveTo(0, -s * 1.1, s * 1.5, 0);
      break;
    case 'disc':
      ctx.ellipse(0, 0, s * 1.1, s * 0.62, 0, 0, TAU);
      break;
    case 'ring':
      ctx.arc(0, 0, s, 0, TAU);
      break;
    case 'spark':
    default:
      ctx.arc(0, 0, s, 0, TAU);
      break;
  }
}

function getBulletSprite(shape: BulletShape, color: string, stretch: number, r: number): BulletSprite | null {
  if (typeof document === 'undefined') return null;
  const rBucket = Math.max(4, Math.round(r / 2) * 2);
  const stretchQ = Math.max(5, Math.round(stretch * 10));
  const key = `${shape}|${color}|${stretchQ}|${rBucket}`;
  const hit = bulletSpriteCache.get(key);
  if (hit) {
    // LRU 刷新
    bulletSpriteCache.delete(key);
    bulletSpriteCache.set(key, hit);
    return hit;
  }
  if (bulletSpriteCache.size >= BULLET_SPRITE_MAX) {
    const oldestKey = bulletSpriteCache.keys().next().value;
    if (oldestKey !== undefined) {
      const old = bulletSpriteCache.get(oldestKey);
      if (old) {
        old.canvas.width = 0;
        old.canvas.height = 0;
      }
      bulletSpriteCache.delete(oldestKey);
    }
  }
  const st = stretchQ / 10;
  const half = Math.ceil(rBucket * Math.max(2.2 * st, 1.8)) + 4;
  const size = half * 2 * BULLET_SPRITE_RES;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const c = bulletShade(color);
  g.translate(size / 2, size / 2);
  g.scale(BULLET_SPRITE_RES * st, BULLET_SPRITE_RES);
  traceBulletPath(g, shape, rBucket);
  g.fillStyle = color;
  g.fill();
  if (shape === 'disc') {
    g.globalAlpha = 0.75;
    g.fillStyle = c.dark;
    g.beginPath();
    g.ellipse(0, 0, rBucket * 0.42, rBucket * 0.22, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }
  g.save();
  g.clip();
  g.fillStyle = c.light;
  g.globalAlpha = 0.42;
  g.fillRect(-rBucket * 3, -rBucket * 3, rBucket * 6, rBucket * 2.1);
  g.fillStyle = c.dark;
  g.globalAlpha = 0.6;
  g.fillRect(-rBucket * 3, rBucket * 0.9, rBucket * 6, rBucket * 2.1);
  g.restore();
  g.globalAlpha = 0.5;
  g.strokeStyle = '#ffffff';
  g.lineWidth = Math.max(0.8, rBucket * 0.18);
  g.beginPath();
  g.moveTo(rBucket * 0.9, -rBucket * 0.22);
  g.lineTo(-rBucket * 0.6, -rBucket * 0.3);
  g.stroke();
  g.globalAlpha = 1;
  g.strokeStyle = c.dark;
  g.lineWidth = Math.max(1, rBucket * 0.28);
  traceBulletPath(g, shape, rBucket);
  g.stroke();

  const sprite: BulletSprite = { canvas, half, rBucket };
  bulletSpriteCache.set(key, sprite);
  return sprite;
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly background = new Background();
  /** CSS 像素尺寸 */
  width = 0;
  height = 0;
  private dpr = 1;
  /** 当前实际使用的设备像素比（只读，供外部恢复画布变换） */
  get dprScale(): number { return this.dpr; }
  private time = 0;

  // 当前帧的可视范围（世界坐标），用于剔除
  private viewL = 0;
  private viewR = 0;
  private viewT = 0;
  private viewB = 0;

  /**
   * 世界缩放（v0.7.2）：手机竖屏的画布只有 ~390×844，可见范围是桌面的 1/3，人物和怪都显得巨大、看不到周围的怪。
   * 短边不足 720px 时按比例拉远镜头（最低 0.55×），可见世界范围接近桌面；桌面与平板保持 1×。
   * HUD 与世界坐标换算时乘该值（见 World.viewZoom）。
   */
  zoom = 1;
  private baseZoom = 1;
  private viewFactor = 1;
  /** 性能档：0 正常 / 1 降级（关余烬、跳过宝石与普通小怪辉光、粒子限 600）/ 2 低（降 DPR≤1.35、粒子限 300、跳过地面网格与子弹尾迹） */
  perfLevel = 0;
  private resolutionDirty = true;
  setPerfLevel(level: number): void {
    const next = Math.max(0, Math.min(2, level));
    if ((this.perfLevel === 2) !== (next === 2)) this.resolutionDirty = true;
    this.perfLevel = next;
    this.background.density = [1, 0, 0][next] ?? 1;
  }

  /** 当前性能档对应的 DPR 上限 */
  private maxDpr(): number {
    return this.perfLevel >= 2 ? 1.35 : 2;
  }

  private applyCanvasResolution(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr());
    const width = Math.floor(this.width * this.dpr);
    const height = Math.floor(this.height * this.dpr);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  /** 当前可见的世界尺寸（世界单位，已计入缩放） */
  get worldW(): number {
    return this.width / this.zoom;
  }

  get worldH(): number {
    return this.height / this.zoom;
  }
  /** 血月 vignette 渐变缓存（只随视口尺寸变化） */
  private bloodGrad: CanvasGradient | null = null;
  private bloodGradW = 0;
  private bloodGradH = 0;
  /**
   * 烬环圈外渐变缓存：在单位圆坐标系下建一次，绘制时 scale(R) 适配当前半径，
   * 收缩过程中无需重建。
   */
  private stormGrad: CanvasGradient | null = null;
  /** 圈外屏幕边缘红闪渐变缓存（只随视口尺寸变化） */
  private stormEdgeGrad: CanvasGradient | null = null;
  private stormEdgeW = 0;
  private stormEdgeH = 0;
  /** 水洼晕染渐变缓存：单位圆坐标系下建一次，绘制时 translate + scale(r) 适配，强度走 globalAlpha */
  private puddleGrad: CanvasGradient | null = null;
  /** 蛛网水洼的径向渐变（与冰水洼分开缓存） */
  private puddleGradWeb: CanvasGradient | null = null;
  /** 焦土径向渐变缓存（单位圆坐标系） */
  private emberPatchGrad: CanvasGradient | null = null;
  /** 遮光板板影渐变缓存（已 rotate 抵消角度，仅需一张） */
  private boardShadowGrad: CanvasGradient | null = null;
  /** 撤离信标地面圈径向渐变缓存（单位圆） */
  private evacZoneGrad: CanvasGradient | null = null;
  /** 撤离信标竖直光柱渐变缓存（单位高度 0 → -1） */
  private evacBeamGrad: CanvasGradient | null = null;
  /** 补给箱光柱渐变缓存（0 → -140） */
  private crateBeamGrad: CanvasGradient | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('浏览器不支持 Canvas 2D');
    const container = canvas.parentElement;
    if (!container) throw new Error('找不到画布安全容器');
    this.container = container;
    this.ctx = ctx;
    // v1.7.8：战斗贴图由入口在标题首帧后预热，构造渲染器不发这两批请求。
    this.resize();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(container);
    window.addEventListener('resize', () => this.resize());
  }

  private readonly container: HTMLElement;

  resize(): void {
    this.resolutionDirty = true;
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    // 390 宽的手机 ≈ 0.55×（可见世界 ~709 宽，人物 14px），平板与桌面 1×
    this.baseZoom = clamp(Math.min(this.width, this.height) / 720, 0.55, 1);
    this.background.resize(this.width, this.height);
  }

  // v1.8.0：黑潮沿用原有刷怪视野，战场、剔除、暗角和方位标记共用这次缩放，不逐帧累乘。
  syncView(world: World): void {
    this.viewFactor = world.darkNight ? 1.15 : 1;
    this.zoom = this.baseZoom * this.viewFactor;
    world.viewZoom = this.zoom;
    world.viewW = this.worldW;
    world.viewH = this.worldH;
  }

  // v1.8.0：复用结算快照时也要同步画布尺寸。
  syncResolution(): void {
    if (this.resolutionDirty) {
      this.applyCanvasResolution();
      this.resolutionDirty = false;
    }
  }

  /** 帧开始：重置变换并绘制背景底色与网格 */
  beginFrame(dt: number, camX: number, camY: number, zoom = 1): void {
    this.syncResolution();
    this.time += dt;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ;(window as unknown as { __emberZoom?: number }).__emberZoom = zoom;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // 余烬视差按屏幕位移计算，缩放时相机位移先乘 zoom
    this.background.update(dt, camX * zoom, camY * zoom);
    this.background.zoomHint = zoom;
    this.background.drawBase(ctx, camX, camY, zoom);
  }

  /** 世界之上、UI 之下的氛围层（perfLevel >= 1 关闭纯装饰余烬） */
  drawAtmosphere(battle = false): void {
    if (this.perfLevel === 0) this.background.drawEmbers(this.ctx);
    this.background.drawVignette(this.ctx, battle ? this.viewFactor : 1);
  }

  drawWorld(world: World): void {
    const ctx = this.ctx;
    const cam = world.camera;
    // 视野范围按世界单位计算（已计入缩放），刷怪圈 / 粒子剔除 / 烬环都用它
    const halfW = this.worldW / 2;
    const halfH = this.worldH / 2;
    this.viewL = cam.x - halfW - CULL_MARGIN;
    this.viewR = cam.x + halfW + CULL_MARGIN;
    this.viewT = cam.y - halfH - CULL_MARGIN;
    this.viewB = cam.y + halfH + CULL_MARGIN;

    // 屏幕中心 → 镜头缩放 → 世界坐标（震动偏移按屏幕像素叠加在缩放之前）
    ctx.save();
    ctx.translate(Math.round(this.width / 2 + cam.offsetX), Math.round(this.height / 2 + cam.offsetY));
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-Math.round(cam.x), -Math.round(cam.y));

    // v1.0.5 章节地面（按模拟钟切换，切章时播报）+ 世界坐标网格
    // v1.1.0：关卡模式整局用关卡地图（不随时间切章）
    const biome = world.spawner.level ? world.level.biome : biomeIndexAt(world.time);
    // v1.8.0：章节广播由章节切换逻辑处理，绘制时不改写开局公告。
    if (biome !== this.lastBiome) {
      this.lastBiome = biome;
      this.background.setBiome(biome);
    }
    this.background.drawBiome(ctx, this.viewL, this.viewT, this.viewR, this.viewB);
    // perfLevel 2 跳过世界地面网格，减轻低端机填充压力
    if (this.perfLevel < 2) this.background.drawGridWorld(ctx, this.viewL, this.viewT, this.viewR, this.viewB);

    for (const pd of world.puddles) if (this.visible(pd.x, pd.y, pd.radius)) this.drawPuddle(pd);
    // v1.0.3/4 地面物：焦土（折角地图）/ 灰印（冷灰步）/ 挡弹板（地契碎角、遮风墙）
    if (world.emberPatches.length > 0) {
      if (!this.emberPatchGrad) {
        const g = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
        g.addColorStop(0, rgba(PALETTE.emberHot, 0.55));
        g.addColorStop(1, rgba(PALETTE.emberHot, 0));
        this.emberPatchGrad = g;
      }
      for (const z of world.emberPatches) {
        if (!this.visible(z.x, z.y, z.r)) continue;
        ctx.save();
        ctx.translate(z.x, z.y);
        ctx.scale(z.r, z.r);
        // v1.7.10：友方焦土保留原来的淡出曲线，亮度降到原来的六成
        ctx.globalAlpha = 0.3 * Math.min(1, z.life / 0.6);
        ctx.fillStyle = this.emberPatchGrad;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
    }
    for (const z of world.ashPatches) {
      if (!this.visible(z.x, z.y, z.r)) continue;
      ctx.save();
      // v1.7.10：灰印同样压暗，只改地面表现
      ctx.globalAlpha = 0.27 * Math.min(1, z.life / 0.5);
      ctx.fillStyle = '#9aa3a8';
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, z.r, z.r * 0.7, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    for (const wl of world.walls) {
      if (!this.visible(wl.x, wl.y, wl.w)) continue;
      const k = Math.min(1, wl.life / 0.6);
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.6 * k;
      // v1.6.11：挡弹板换成铆接钢板图（按板宽横向平铺）；图没就绪时退回色块
      const plank = loadImage(`${import.meta.env.BASE_URL}fx/wall.webp`);
      if (plank) {
        const ph = 30;
        ctx.beginPath();
        ctx.rect(wl.x - wl.w / 2 - 4, wl.y - ph / 2, wl.w + 8, ph);
        ctx.clip();
        // 板宽差异不大，整张图按板宽拉伸即可（平铺会在接缝处出现一串亮点）
        ctx.drawImage(plank, wl.x - wl.w / 2 - 4, wl.y - ph / 2, wl.w + 8, ph);
        ctx.restore();
        continue;
      }
      ctx.fillStyle = '#c9b78f';
      ctx.fillRect(wl.x - wl.w / 2, wl.y - 7, wl.w, 14);
      ctx.fillStyle = rgba(TOKENS.ink, 0.35);
      for (let i = 1; i < 4; i++) ctx.fillRect(wl.x - wl.w / 2 + (wl.w / 4) * i - 1, wl.y - 7, 2, 14);
      ctx.strokeStyle = rgba('#e8dcb8', 0.8 * k);
      ctx.lineWidth = 1;
      ctx.strokeRect(wl.x - wl.w / 2 + 0.5, wl.y - 6.5, wl.w - 1, 13);
      ctx.restore();
    }
    // S7 纸壳替身
    const dc = world.decoy;
    if (dc && this.visible(dc.x, dc.y, 24)) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, dc.left / 0.4) * 0.9;
      const wob = Math.sin(this.time * 9) * 2;
      // v1.6.9：纸壳替身换成草人贴图；贴图没加载好才退回色块
      if (drawEffectSolid(ctx, 'decoy', undefined, dc.x + wob, dc.y - 2, 50)) {
        // 只画草人贴图
      } else {
      ctx.fillStyle = '#d8cbb0';
      ctx.beginPath();
      ctx.arc(dc.x + wob, dc.y - 10, 6, 0, TAU);
      ctx.fill();
      ctx.fillRect(dc.x - 6 + wob, dc.y - 4, 12, 16);
      ctx.strokeStyle = rgba(TOKENS.ink, 0.5);
      ctx.lineWidth = 1;
      ctx.strokeRect(dc.x - 6 + wob, dc.y - 4, 12, 16);
      }
      ctx.restore();
    }
    const evac = world.evac;
    if (evac && this.visible(evac.x, evac.y, evac.radius)) this.drawEvacZone(evac);
    // perfLevel >= 1 跳过宝石辉光（宝石本体贴图自带亮面与白核，依然醒目）
    if (this.perfLevel === 0 && world.gems.length > 0) {
      ctx.globalCompositeOperation = 'lighter';
      // v1.7.10：只给近处经验石叠辉光，远处不再做加色混合
      for (const g of world.gems) {
        if (this.visible(g.x, g.y, 10) && this.gemNearPlayer(g, world.player)) this.drawGemGlow(g);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    for (const g of world.gems) {
      if (!this.visible(g.x, g.y, 10)) continue;
      if (this.gemNearPlayer(g, world.player)) {
        this.drawGem(g);
      } else {
        // v1.7.10：以宝石自身为中心缩到 7/8，仍用原半径取精灵缓存
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.transform(0.875, 0, 0, 0.875, g.x * 0.125, g.y * 0.125);
        this.drawGem(g);
        ctx.restore();
      }
    }
    for (const c of world.chests) if (this.visible(c.x, c.y, c.radius * 5)) this.drawChest(c);
    const crate = world.events.crate;
    if (crate && this.visible(crate.x, crate.y, CRATE_DROP_HEIGHT + 40)) this.drawSupplyCrate(crate);
    // v1.7.10：拾取范围是地面提示，不跟主角一起提到虫群和飘字之上
    if (!world.player.dead) {
      const p = world.player;
      ctx.strokeStyle = rgba(PALETTE.player, 0.036);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.pickupRange, 0, TAU);
      ctx.stroke();
    }
    for (const w of world.weapons) if (w.layer === 'under') w.draw(ctx, world);
    for (const egg of world.eggs) {
      if (this.visible(egg.x, egg.y, 20)) drawEgg(ctx, egg.x, egg.y, 1 - egg.time / egg.maxTime);
    }
    // 尖叫蓄力的预警波纹远大于本体，剔除半径按波纹最大半径放宽
    // 辉光一遍 lighter（含灼烧/冰缓/尖叫蓄力冷光）、本体一遍 source-over，消除逐怪混合模式切换
    if (world.enemies.length > 0) {
      ctx.globalCompositeOperation = 'lighter';
      for (const e of world.enemies) {
        const reach = e.screamPhase === 'channel' && e.def.scream ? e.def.scream.ringRadius : e.radius * (e.isBoss ? 3 : 2.4);
        if (this.visible(e.x, e.y, reach)) this.drawEnemyGlow(e);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    for (const e of world.enemies) {
      const reach = e.screamPhase === 'channel' && e.def.scream ? e.def.scream.ringRadius : e.radius * 2;
      if (this.visible(e.x, e.y, reach)) this.drawEnemy(e);
    }
    // v1.0 Boss 场景物（地面层：预警圈 / 印 / 门 / 板影）
    this.drawBossPropsGround(world);
    // 撤离光柱叠在敌人之上，怪群再密也能一眼看到信标
    if (evac && this.visible(evac.x, evac.y - EVAC_BEAM_HEIGHT / 2, EVAC_BEAM_HEIGHT / 2)) this.drawEvacBeam(evac);
    // 烬环盖在地面与敌人之上、玩家与预警之下：圈外的怪被暗红吞没，玩家始终清晰
    this.drawStorm(world.storm, cam.x, cam.y, halfW, halfH);
    // 遗爆预警画在敌人之上，保证不被怪群遮住
    for (const b of world.blasts) if (this.visible(b.x, b.y, b.radius)) this.drawBlastWarning(b);
    // 技能待爆落点预警圈（噬灵 / 火雨）：基于初始总时长 maxT 线性膨胀，让玩家清晰预判起爆瞬间
    if (world.skill.passive.pending.length > 0) {
      const sc = world.character.color;
      for (const b of world.skill.passive.pending) {
        if (b.t <= 0 || b.t >= 50 || !this.visible(b.x, b.y, b.r)) continue;
        const prog = clamp(1 - b.t / Math.max(0.05, b.maxT), 0, 1);
        ctx.save();
        ctx.globalAlpha = 0.14 + prog * 0.24;
        ctx.fillStyle = sc;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * prog, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.55 + prog * 0.35;
        ctx.strokeStyle = sc;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }
    // Boss 火雨预警圈（落地前 0.7s 内渐显）
    const rain = world.bosses?.pendingRain();
    if (rain) {
      for (const r of rain) {
        if (r.t > 0.7 || !this.visible(r.x, r.y, r.r)) continue;
        const a = 1 - r.t / 0.7;
        this.ctx.save();
        this.ctx.globalAlpha = 0.15 + a * 0.35;
        this.ctx.strokeStyle = PALETTE.hp;
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.arc(r.x, r.y, r.r * (0.5 + a * 0.5), 0, TAU);
        this.ctx.stroke();
        this.ctx.globalAlpha = a * 0.12;
        this.ctx.fillStyle = PALETTE.hp;
        this.ctx.fill();
        this.ctx.restore();
      }
    }
    // v1.0 Boss 场景物（上层：墙 / 线 / 剪颚 / 曝光光束）；无内容时不切换 lighter
    if (world.weftLines.length > 0 || world.jaws.length > 0) {
      ctx.globalCompositeOperation = 'lighter';
      this.drawBossPropsOver(world);
      ctx.globalCompositeOperation = 'source-over';
    }
    // v1.0.8：子弹实体绘制（预渲染精灵缓存，0 次 clip / 0 次渐变），火尾与火花抽到统一 lighter 遍
    let hasBulletGlow = false;
    for (const p of world.projectiles) {
      if (!this.visible(p.x, p.y, 24)) continue;
      if (this.drawProjectile(p)) hasBulletGlow = true;
    }
    if (hasBulletGlow) {
      ctx.globalCompositeOperation = 'lighter';
      for (const p of world.projectiles) {
        if (p.visual && (p.visual.tail === 'smoke' || p.visual.tail === 'sparkle') && this.visible(p.x, p.y, 24)) {
          this.drawProjectileGlow(p);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
    // v1.7.10：武器上层、命中粒子和飘字先画，不把它们的画笔状态带到角色层
    ctx.save();
    for (const w of world.weapons) if (w.layer === 'over' && !world.player.dead) w.draw(ctx, world);
    // v1.8.0：离场武器只补绘待爆落点、地面圈和碎片，弹丸由世界统一绘制。
    if (!world.player.dead) for (const w of world.inFlightWeapons()) w.drawInFlight(ctx);
    world.particles.draw(ctx, world.player.x, world.player.y, this.zoom);
    this.drawSkillBolts(world);
    // v1.8.0：世界字与飘字按实际镜头倍率换算字号下限。
    world.texts.draw(ctx, this.zoom, world.player.x, world.player.y);
    ctx.restore();

    this.ashForm = world.ashLeft > 0;
    if (!world.player.dead) {
      this.drawWeaponDrones(world);
      this.drawSkillMinions(world);
      if (!world.ended) this.drawAllyBases(world);
      // v1.8.0：友方光效之后只补危险轮廓和印字，人物与敌弹仍在上层。
      this.drawWarningEdges(world, rain);
      this.drawPlayer(world.player, world);
    }
    // 敌方子弹画在玩家之上，保证始终可见
    if (world.enemyProjectiles.length > 0) {
      ctx.globalCompositeOperation = 'lighter';
      for (const b of world.enemyProjectiles) if (this.visible(b.x, b.y, 12)) this.drawEnemyBullet(b);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  /**
   * 血月潮：屏幕边缘暗红径向渐变。渐变对象按视口尺寸缓存，强度用 globalAlpha 控制，
   * 每帧只有一次 fillRect，开销可忽略。
   */
  drawBloodMoon(intensity: number): void {
    if (intensity <= 0) return;
    // v1.8.0：血月、出圈只留常亮细线，事件名、倒计时和距离由界面照常给出。
    if (reducedMotion) {
      this.drawAlertEdge();
      return;
    }
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!this.bloodGrad || this.bloodGradW !== w || this.bloodGradH !== h) {
      const r = Math.hypot(w, h) / 2;
      const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
      grad.addColorStop(0, rgba(BLOOD_MOON_COLOR, 0));
      grad.addColorStop(0.6, rgba(BLOOD_MOON_COLOR, 0.35));
      grad.addColorStop(1, rgba(BLOOD_MOON_COLOR, 1));
      this.bloodGrad = grad;
      this.bloodGradW = w;
      this.bloodGradH = h;
    }
    ctx.save();
    ctx.globalAlpha = BLOOD_MOON_ALPHA * intensity * (0.85 + 0.15 * Math.sin(this.time * 2));
    ctx.fillStyle = this.bloodGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  /** 玩家在烬环外：屏幕边缘警报红脉动（与血月潮同样的缓存渐变 + globalAlpha 手法） */
  drawStormEdge(intensity: number): void {
    if (intensity <= 0) return;
    // v1.8.0：血月、出圈只留常亮细线，事件名、倒计时和距离由界面照常给出。
    if (reducedMotion) {
      this.drawAlertEdge();
      return;
    }
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!this.stormEdgeGrad || this.stormEdgeW !== w || this.stormEdgeH !== h) {
      const r = Math.hypot(w, h) / 2;
      const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.5, w / 2, h / 2, r);
      grad.addColorStop(0, rgba(PALETTE.hp, 0));
      grad.addColorStop(0.55, rgba(PALETTE.hp, 0.3));
      grad.addColorStop(1, rgba(PALETTE.hp, 1));
      this.stormEdgeGrad = grad;
      this.stormEdgeW = w;
      this.stormEdgeH = h;
    }
    ctx.save();
    ctx.globalAlpha = STORM_EDGE_ALPHA * intensity * (0.55 + 0.45 * Math.abs(Math.sin(this.time * 5)));
    ctx.fillStyle = this.stormEdgeGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  /**
   * 烬环：圈外暗红覆盖 + 边界余烬发光环（世界坐标，圆心为原点）。
   * 视口完全在圈内且看不到边界时直接跳过，开销只有一次距离判断。
   */
  private drawStorm(storm: Storm, camX: number, camY: number, halfW: number, halfH: number): void {
    const R = storm.radius;
    const camD = Math.hypot(camX, camY);
    const reach = Math.hypot(halfW, halfH) + CULL_MARGIN;
    if (camD + reach <= R - 24) return;
    const ctx = this.ctx;

    // 圈外覆盖：视口矩形挖掉安全圆（evenodd），在单位圆坐标系下用缓存渐变填充
    if (!this.stormGrad) {
      const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, STORM_FOG_SPAN);
      grad.addColorStop(0, rgba(STORM_FOG_COLOR, 0.38));
      grad.addColorStop(1, rgba(STORM_FOG_COLOR, 0.72));
      this.stormGrad = grad;
    }
    ctx.save();
    ctx.scale(R, R);
    ctx.beginPath();
    ctx.rect(this.viewL / R, this.viewT / R, (this.viewR - this.viewL) / R, (this.viewB - this.viewT) / R);
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fillStyle = this.stormGrad;
    ctx.fill('evenodd');
    ctx.restore();

    // 边界发光环：宽幅柔光 + 亮芯 + 缓慢流动的虚线火舌；收缩过渡中更亮
    if (Math.abs(camD - R) > reach) return;
    const t = this.time;
    const hot = storm.shrinking ? 1 : 0;
    const flicker = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(t * 3.1) + 0.25 * hot * Math.abs(Math.sin(t * 9));
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(STORM_RING_COLOR, 0.12 * flicker);
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(STORM_RING_COLOR, 0.28 * flicker);
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.strokeStyle = rgba(PALETTE.emberHot, 0.75 * flicker);
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = rgba(PALETTE.burn, 0.55);
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 26]);
    ctx.lineDashOffset = -t * (storm.shrinking ? 90 : 30);
    ctx.beginPath();
    ctx.arc(0, 0, R + 10, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }

  /** Boss 场景物·地面层 */
  private drawBossPropsGround(world: World): void {
    const ctx = this.ctx;
    // 折墙预警虚线
    for (const w of world.foldWalls) {
      ctx.save();
      if (w.state === 0) {
        ctx.globalAlpha = reducedMotion ? 0.5 : 0.3 + 0.3 * Math.abs(Math.sin(w.t * 8));
        ctx.strokeStyle = PALETTE.hp;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(w.x1, w.y1);
        ctx.lineTo(w.x2, w.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = w.state === 1 ? PALETTE.emberHot : '#8d8478';
        ctx.lineWidth = w.thickness;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(w.x1, w.y1);
        ctx.lineTo(w.x2, w.y2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 脚印
    for (const pr of world.tracePrints) {
      if (!this.visible(pr.x, pr.y, 20)) continue;
      ctx.save();
      if (pr.hot) {
        ctx.globalAlpha = 0.75;
        // v1.6.9：发烫的脚印换成焦痕爪印贴图
        ctx.globalCompositeOperation = 'lighter';
        if (!drawEffectGlow(ctx, 'print', PALETTE.emberHot, pr.x, pr.y, 17, pr.x * 0.01)) {
          ctx.fillStyle = PALETTE.emberHot;
          ctx.beginPath();
          ctx.arc(pr.x, pr.y, 16, 0, TAU);
          ctx.fill();
        }
      } else {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = PALETTE.emberHot;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, 16 * Math.min(1, pr.t / 1.2), 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 遮光板 + 板影（曝光期间）
    for (const b of world.coverBoards) {
      if (b.broken || !this.visible(b.x, b.y, Math.max(b.w, b.h))) continue;
      ctx.save();
      ctx.fillStyle = b.unbreakable ? '#c9a060' : '#5a5448';
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.4);
      ctx.strokeRect(b.x - b.w / 2 + 0.5, b.y - b.h / 2 + 0.5, b.w - 1, b.h - 1);
      ctx.restore();
    }
    const ex = world.exposure;
    if (ex) {
      // 曝光：整屏暖色 + 板影（沿光方向的长矩形暗区）
      ctx.save();
      ctx.globalAlpha = ex.t < 1.5 ? 0.1 + (ex.t / 1.5) * 0.15 : 0.25;
      ctx.fillStyle = '#ffd878';
      ctx.fillRect(this.viewL, this.viewT, this.viewR - this.viewL, this.viewB - this.viewT);
      ctx.restore();
      if (!this.boardShadowGrad) {
        const sg = ctx.createLinearGradient(0, 0, 200, 0);
        sg.addColorStop(0, 'rgba(0,0,0,0.6)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        this.boardShadowGrad = sg;
      }
      for (const b of world.coverBoards) {
        if (b.broken || !this.visible(b.x, b.y, 220 + b.w)) continue;
        ctx.save();
        // 板影：已通过 rotate 抵消角度，仅需一张局部渐变
        ctx.translate(b.x, b.y);
        ctx.rotate(ex.angle);
        ctx.fillStyle = this.boardShadowGrad;
        ctx.fillRect(0, -b.w / 2, 200, b.w);
        ctx.restore();
      }
      // 光向箭头（屏幕边缘）
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = '#ffd878';
      ctx.lineWidth = 2;
      const cx = (this.viewL + this.viewR) / 2;
      const cy = (this.viewT + this.viewB) / 2;
      const ax = Math.cos(ex.angle);
      const ay = Math.sin(ex.angle);
      ctx.beginPath();
      ctx.moveTo(cx - ax * 60, cy - ay * 60);
      ctx.lineTo(cx + ax * 60, cy + ay * 60);
      ctx.lineTo(cx + ax * 60 - ay * 10, cy + ay * 60 + ax * 10);
      ctx.moveTo(cx + ax * 60, cy + ay * 60);
      ctx.lineTo(cx + ax * 60 + ay * 10, cy + ay * 60 - ax * 10);
      ctx.stroke();
      ctx.restore();
    }
    // v1.8.0：与关门判定共用女爵当前位置和两条半径。金色只铺目标侧，外沿暗带表示越界。
    const g = world.stormGate;
    if (g) {
      const { x, y } = g.owner;
      const pulse = reducedMotion ? 0.5 : Math.abs(Math.sin(g.t * 6));
      ctx.save();
      ctx.fillStyle = PALETTE.gold;
      ctx.globalAlpha = 0.16 + 0.08 * pulse;
      ctx.beginPath();
      if (g.side === 0) ctx.arc(x, y, g.innerRadius, 0, TAU);
      else {
        ctx.arc(x, y, g.outerRadius, 0, TAU);
        ctx.moveTo(x + g.innerRadius, y);
        ctx.arc(x, y, g.innerRadius, TAU, 0, true);
      }
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = TOKENS.ink;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(x, y, g.outerRadius + 6, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.65 + 0.3 * pulse;
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, g.innerRadius, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, g.outerRadius, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // 税印
    for (const s of world.mintSeals) {
      if (!this.visible(s.x, s.y, 24)) continue;
      ctx.save();
      ctx.globalAlpha = s.used ? 0.2 : 0.7;
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 18, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = PALETTE.gold;
      ctx.font = `bold ${Math.max(12, Math.ceil(12 / this.zoom))}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('免', s.x, s.y);
      ctx.restore();
    }
    // 解印点
    for (const sp of world.sealSpots) {
      if (!this.visible(sp.x, sp.y, 28)) continue;
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = sp.on ? PALETTE.gold : '#f0ece0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 22, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = sp.on ? PALETTE.gold : '#f0ece0';
      ctx.font = `bold ${Math.max(14, Math.ceil(12 / this.zoom))}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(['点', '杠', '叉'][sp.glyph] ?? '', sp.x, sp.y);
      ctx.restore();
    }
  }

  /** Boss 场景物·上层 */
  private drawBossPropsOver(world: World): void {
    const ctx = this.ctx;
    // 线
    for (const l of world.weftLines) {
      if (!this.visible((l.x1 + l.x2) * 0.5, (l.y1 + l.y2) * 0.5, Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * 0.5 + 16)) continue;
      ctx.save();
      ctx.globalAlpha = l.hooked ? 0.9 : 0.6;
      ctx.strokeStyle = l.hooked ? PALETTE.hp : '#b04050';
      ctx.lineWidth = l.hooked ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      // 亮线头（解扣端）
      if (l.hooked) {
        const ex = l.freeEnd === 0 ? l.x1 : l.x2;
        const ey = l.freeEnd === 0 ? l.y1 : l.y2;
        ctx.globalAlpha = reducedMotion ? 0.8 : 0.6 + 0.4 * Math.abs(Math.sin(world.time * 8));
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex, ey, 8, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
    // 剪颚：两条旋转胶囊，从 spread 合到 0
    for (const j of world.jaws) {
      if (!this.visible(j.cx, j.cy, j.len + 20)) continue;
      ctx.save();
      const warn = j.state === 0;
      ctx.globalAlpha = warn ? reducedMotion ? 0.5 : 0.3 + 0.3 * Math.abs(Math.sin(j.t * 8)) : 0.85;
      ctx.strokeStyle = warn ? PALETTE.hp : '#f0ece0';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        const a = j.axis + side * j.spread;
        ctx.beginPath();
        ctx.moveTo(j.cx, j.cy);
        ctx.lineTo(j.cx + Math.cos(a) * j.len, j.cy + Math.sin(a) * j.len);
        ctx.stroke();
      }
      // 轴心安全区
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(j.cx, j.cy, 18, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  private visible(x: number, y: number, r: number): boolean {
    return x + r > this.viewL && x - r < this.viewR && y + r > this.viewT && y - r < this.viewB;
  }

  private ashForm = false;
  private lastBiome = -1;

  resetBiome(): void {
    this.lastBiome = -1;
    this.background.reset();
  }

  /** v1.0.5：装备的武器以小型浮游炮环绕主角，开火时后坐——每把武器都有自己的模型 */
  private drawWeaponDrones(world: World): void {
    const ctx = this.ctx;
    const p = world.player;
    const n = world.weapons.length;
    const r = 34;
    if (n === 0 || !this.visible(p.x, p.y, r + 20)) return;
    // 后坐方向：远离主角朝向（像开火后被顶回去），提到循环外只算一次 Math.hypot
    const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
    const fx = -(p.facing.x / fl);
    const fy = -(p.facing.y / fl);
    const baseAngle = world.time * 0.35;
    for (let i = 0; i < n; i++) {
      const wid = world.weapons[i]?.id ?? '';
      const key = weaponModelOf(wid);
      const a = baseAngle + (i / n) * Math.PI * 2;
      const kick = world.weaponKick[i] ?? 0;
      const kx = fx * kick * 5;
      const ky = fy * kick * 5;
      const x = p.x + Math.cos(a) * r + kx;
      const y = p.y - 8 + Math.sin(a) * r * 0.72 + ky + Math.sin(world.time * 3 + i) * 1.5;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(x, y + 10, 7, 2.4, 0, 0, TAU);
      ctx.fill();
      // 已超构进化的武器在浮游炮位叠加柔和金芒光晕，一眼分辨满级觉醒武
      const weapon = world.weapons[i];
      if (weapon?.evolved && this.perfLevel < 2) {
        ctx.globalCompositeOperation = 'lighter';
        drawGlow(ctx, '#ffd98a', x, y, 17, 0.32);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
      drawWeaponModel(ctx, key, x, y, 26, 0.95, weaponDefOf(wid || 'missile').color);
    }
  }

  /** 渲染技能瞬态特效：雷役锯齿闪电链（天罚/击杀放电）与冲锋/闪现残影光带 */
  private drawSkillBolts(world: World): void {
    const bolts = world.skill.bolts;
    if (bolts.length === 0) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const b of bolts) {
      if (b.pts.length < 2 || b.t <= 0) continue;
      const alpha = clamp(b.t / b.max, 0, 1);
      if (b.kind === 'lightning') {
        ctx.globalCompositeOperation = 'lighter';
        if (this.perfLevel < 2) {
          ctx.globalAlpha = alpha * 0.55;
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(b.pts[0]!.x, b.pts[0]!.y);
          for (let i = 1; i < b.pts.length; i++) ctx.lineTo(b.pts[i]!.x, b.pts[i]!.y);
          ctx.stroke();
        }
        ctx.globalAlpha = alpha * 0.95;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.pts[0]!.x, b.pts[0]!.y);
        for (let i = 1; i < b.pts.length; i++) ctx.lineTo(b.pts[i]!.x, b.pts[i]!.y);
        ctx.stroke();
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha * 0.42;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 14 * alpha;
        ctx.beginPath();
        ctx.moveTo(b.pts[0]!.x, b.pts[0]!.y);
        ctx.lineTo(b.pts[b.pts.length - 1]!.x, b.pts[b.pts.length - 1]!.y);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3 * alpha;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * v1.2.0：技能僚机 / 试用执照的临时僚机。skill.passive.minions 原来只有命中特效，没有任何绘制，场上完全看不见；
   * 有 public/summons/drone.webp 时画精灵，否则画一个矢量小僚机（不让它继续隐身）。
   */
  private drawSkillMinions(world: World): void {
    const ctx = this.ctx;
    const minions = world.skill.passive.minions;
    if (minions.length === 0) return;
    const bob = Math.sin(world.time * 6) * 1.5;
    for (let i = 0; i < minions.length; i++) {
      const m = minions[i];
      if (!m?.alive || !this.visible(m.x, m.y, 24)) continue;
      const fade = Math.min(1, m.life / 0.5);
      const y = m.y + bob + (i % 2) * 1.5;
      ctx.save();
      ctx.globalAlpha = fade * 0.35;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + 13, 8, 2.6, 0, 0, TAU);
      ctx.fill();
      // 技能随从主题色脚下光环，让玩家一眼分辨主角召唤的僚机与武器随从
      ctx.globalAlpha = fade * 0.48;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + 12, 11, 4, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
      if (drawSummonSprite(ctx, 'drone', m.x, y, 30, m.facing ?? 0, fade)) continue;
      drawDroneFallback(ctx, m.x, y, m.facing ?? 0, m.color, fade);
    }
  }

  // v1.8.0：试用到期、换装后索敌登记可能滞留。按仍在场的武器和技能本体绘制，含刚放下或复活的那帧。
  private markedAllies?: Set<object>;
  // v1.8.0：模拟网格早于位移和召唤。仅有远处底座时才按绘制坐标建一次网格，所有来源共用。
  private baseGrid?: SpatialHash<Enemy>;
  private baseNearby?: Enemy[];
  private baseGridReady = false;

  private drawAllyBases(world: World): void {
    const marked = this.markedAllies ??= new Set<object>();
    marked.clear();
    this.baseGridReady = false;
    for (const weapon of world.weapons) {
      if (weapon instanceof GenericWeapon) this.drawBases(world, weapon.minionsForRender(), marked);
      if (weapon instanceof SpiritWolf) {
        const wolfMaxHp = weapon.maxHpForRender();
        for (const wolf of weapon.wolvesForRender()) {
          if (wolf.dead || marked.has(wolf)) continue;
          marked.add(wolf);
          this.drawBase(world, wolf.x, wolf.y, 11, false, wolf.hp <= wolfMaxHp * 0.4);
        }
      }
    }
    this.drawBases(world, world.skill.passive.turrets, marked);
    this.drawBases(world, world.skill.passive.minions, marked);
    if (this.baseGridReady) {
      this.baseGrid?.clear();
      if (this.baseNearby) this.baseNearby.length = 0;
    }
  }

  private drawBases(world: World, allies: readonly Readonly<Ally>[], marked: Set<object>): void {
    for (const a of allies) {
      if (!a.alive || marked.has(a)) continue;
      marked.add(a);
      this.drawBase(world, a.x, a.y, a.radius, a.kind === 'turret', a.hp <= a.maxHp * 0.4);
    }
  }

  private drawBase(world: World, x: number, y: number, r: number, turret: boolean, low: boolean): void {
    if (!this.visible(x, y, 24)) return;
    if ((world.player.x - x) ** 2 + (world.player.y - y) ** 2 > 160 ** 2) {
      const grid = this.baseGrid ??= new SpatialHash<Enemy>(96);
      if (!this.baseGridReady) {
        for (const e of world.enemies) if (!e.dead && e.hp > 0) grid.insert(e);
        this.baseGridReady = true;
      }
      let close = false;
      for (const e of grid.query(x, y, r + 12, this.baseNearby ??= [])) {
        if ((e.x - x) ** 2 + (e.y - y) ** 2 <= (r + e.radius + 12) ** 2) {
          close = true;
          break;
        }
      }
      if (!close) return;
    }
    // 只画开口底座，保留原有的蓝金等级圈。低血量时再补一个叹号。
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y + 14);
    ctx.beginPath();
    if (turret) {
      ctx.moveTo(-15, -6);
      ctx.lineTo(-15, 5);
      ctx.lineTo(15, 5);
      ctx.lineTo(15, -6);
    } else {
      ctx.ellipse(0, -2, 15, 7, 0, 0.08 * Math.PI, 0.92 * Math.PI);
    }
    if (low) {
      ctx.moveTo(0, -8);
      ctx.lineTo(0, -3);
      ctx.moveTo(0, -1);
      ctx.lineTo(0, 1);
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = TOKENS.ink;
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = low ? PALETTE.hp : '#8fffe2';
    ctx.stroke();
    ctx.restore();
  }

  private drawAlertEdge(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = PALETTE.hp;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, this.width - 2, this.height - 2);
    ctx.restore();
  }

  // v1.8.0：沿碰撞轮廓短描边，不画白色剪影，不改受击时间、停顿和伤害飘字。
  private hitOutline(x: number, y: number, radius: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, radius + 2, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  private drawPlayer(p: Player, world?: World): void {
    const ctx = this.ctx;
    const t = this.time;

    // 无敌帧闪烁；灰身（A8）期间整体半透明
    const blink = !reducedMotion && p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0;
    const ash = this.ashForm;
    const ps = world?.skill.passive;
    const vanishAlpha = ps && ps.vanishLeft > 0 && !ash ? 0.72 : 1;
    ctx.globalAlpha = ash ? 0.3 : blink ? 0.35 : vanishAlpha;

    // 主角持续型主动技能光环（圣盾 / 铁壁 / 镜面 / 战歌 / 狂怒 / 心静）：实时可视化当前技能状态
    if (ps && (ps.shieldLeft > 0 || ps.fortifyLeft > 0 || ps.reflectLeft > 0 || ps.rallyLeft > 0 || ps.frenzyLeft > 0 || ps.slowTimeLeft > 0)) {
      ctx.save();
      const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 7);
      const ringColor = ps.shieldLeft > 0 ? '#ffd166'
        : ps.reflectLeft > 0 ? '#b388eb'
        : ps.fortifyLeft > 0 ? '#b7c2cc'
        : ps.rallyLeft > 0 ? '#ff9ecb'
        : ps.frenzyLeft > 0 ? '#a8f0c8'
        : '#e8e4da';
      const auraR = p.radius + 14 + (reducedMotion ? 0 : pulse * 3);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, ringColor, p.x, p.y - 2, auraR * 1.45, 0.28 + (reducedMotion ? 0 : pulse * 0.14));
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = ringColor;
      ctx.globalAlpha = 0.62 + (reducedMotion ? 0 : pulse * 0.25);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, auraR, 0, TAU);
      ctx.stroke();
      if (ps.shieldLeft > 0 || ps.fortifyLeft > 0 || ps.reflectLeft > 0) {
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, auraR + 4, t * 1.4, t * 1.4 + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      ctx.globalAlpha = ash ? 0.3 : blink ? 0.35 : vanishAlpha;
    }

    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, PALETTE.player, p.x, p.y - 3, p.radius * 4 + Math.sin(t * 4) * 2, 0.45 * (blink ? 0.35 : 1));
    ctx.globalCompositeOperation = 'source-over';
    // v1.7.10：脚标定点贴地，只让半径轻微呼吸；暗边与两层同色柔光衬出亮圈
    const footScale = 1 + 0.06 * Math.sin(t * TAU / 1.2);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 10, 20 * footScale, 8 * footScale, 0, 0, TAU);
    ctx.strokeStyle = TOKENS.ink;
    ctx.lineWidth = 7.5;
    ctx.stroke();
    ctx.strokeStyle = '#d5ff47';
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.globalAlpha = ash ? 0.3 : blink ? 0.35 : 1;

    // v1.0.5：主角 3D 精灵（按朝向选 8 向帧）；贴图未就绪时回退矢量小人
    const bob = p.moving ? -Math.abs(Math.sin(t * 12)) * 1.6 : 0;
    const heroId = p.character?.id ?? 'survivor';
    if (heroSpriteReady(heroId)) {
      ctx.save();
      ctx.globalAlpha = ash ? 0.5 : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 10, 10, 3.5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      drawHeroSprite(ctx, heroId, p.x, p.y - 5 + bob, 48, heroFrameFor(Math.atan2(p.facing.y, p.facing.x)), !reducedMotion && p.flash > 0 ? 0.6 : 0);
    } else {
      // 本体：兜帽斗篷剪影（含核心呼吸灯）
      drawPlayerFigure(ctx, p, t);
    }
    if (reducedMotion && p.flash > 0) this.hitOutline(p.x, p.y, p.radius, PALETTE.hp);

    // 朝向指示（烬火喷射等武器依赖朝向，保留为淡色小箭头）
    const a = Math.atan2(p.facing.y, p.facing.x);
    const r = p.radius + 8;
    ctx.fillStyle = rgba(PALETTE.player, 0.55);
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(a) * (r + 6), p.y + Math.sin(a) * (r + 6));
    ctx.lineTo(p.x + Math.cos(a + 0.35) * r, p.y + Math.sin(a + 0.35) * r);
    ctx.lineTo(p.x + Math.cos(a - 0.35) * r, p.y + Math.sin(a - 0.35) * r);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 1;
  }

  /** 敌人辉光（第一遍，调用方统一设 lighter）：合并冰缓冷光与尖叫蓄力光晕，perfLevel >= 1 跳过普通小怪底辉光 */
  private drawEnemyGlow(e: Enemy): void {
    const ctx = this.ctx;
    const def = e.def;
    const alpha = Math.min(1, e.age * 4) * (1 - (1 - PHANTOM_ALPHA) * e.phaseFade);
    const r = e.radius;
    const telegraph = e.dashPhase === 'windup' || e.fusing || e.screamPhase === 'channel';
    // perfLevel >= 1 跳过普通无状态小怪的底辉光，精英/Boss/灼烧/预警怪始终保留
    const important = e.isBoss || !!e.affix || def.kind === 'elite' || telegraph || e.burning;
    if (this.perfLevel === 0 || important) {
      const glowBoost = telegraph ? reducedMotion ? 1 : 1 + Math.sin(e.age * 40) * 0.5 : e.burning ? 0.6 : 0.35;
      drawGlow(ctx, def.color, e.x, e.y, r * (e.isBoss ? 3 : 2.4), glowBoost * alpha);
    }
    if (e.burning) drawGlow(ctx, PALETTE.burn, e.x, e.y - r * 0.3, r * 1.8, (reducedMotion ? 0.45 : 0.45 + Math.sin(e.age * 25) * 0.15) * alpha);
    // 霜牙减速冷光并入统一 lighter 遍，不再在 drawEnemy 里逐怪切换混合模式
    if (e.chilled) {
      const k = Math.min(1, e.chillTime / 0.4);
      drawGlow(ctx, CHILL_TINT, e.x, e.y, r * 2, 0.55 * k * alpha);
    }
    // 尖叫蓄力辉光并入统一 lighter 遍
    if (e.screamPhase === 'channel' && def.scream) {
      const charge = e.screamCharge;
      const R = def.scream.ringRadius * charge;
      drawGlow(ctx, SCREAM_COLOR, e.x, e.y, Math.max(r * 3, R * 0.9), 0.35 * charge * alpha);
    }
  }

  private drawEnemy(e: Enemy): void {
    const ctx = this.ctx;
    const def = e.def;
    const color = def.color;
    // 出生淡入；幻影虚化时整体变淡
    const alpha = Math.min(1, e.age * 4) * (1 - (1 - PHANTOM_ALPHA) * e.phaseFade);
    const r = e.radius;

    ctx.globalAlpha = alpha;

    // 冲刺预警线：长度与实际冲刺距离一致
    if (e.dashPhase === 'windup') {
      const dash = e.dashProfile;
      const len = Math.min(220, e.speed * dash.speedMul * dash.duration);
      ctx.strokeStyle = rgba(color, 0.35);
      ctx.lineWidth = r * 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + e.dashDirX * len, e.y + e.dashDirY * len);
      ctx.stroke();
    }

    if (e.screamPhase === 'channel') this.drawScreamTell(e, alpha);

    drawCreature(ctx, e);
    if (reducedMotion && (e.flash > 0 || e.blockFlash > 0)) this.hitOutline(e.x, e.y, r, PALETTE.gold);

    // 霜牙减速：半透明霜壳（冷光已合并至 drawEnemyGlow 统一 lighter 遍）
    if (e.chilled) {
      // 末段 0.4s 渐隐
      const k = Math.min(1, e.chillTime / 0.4);
      ctx.fillStyle = rgba(CHILL_TINT, 0.22 * k);
      ctx.strokeStyle = rgba('#e6f6ff', 0.4 * k);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.95, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // v0.9：小怪不显示血条；只有词缀精英保留一条血条（它是「小 Boss」），头顶不写字
    const affix = e.affix;
    if (!e.isBoss && affix) {
      const w = r * 2;
      const y = e.y - r - 8;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(e.x - w / 2, y, w, 3);
      ctx.fillStyle = affix.color;
      ctx.fillRect(e.x - w / 2, y, (w * Math.max(0, e.hp)) / e.maxHp, 3);
      // v1.6.2（子涵：小怪 / 精英怪头上不要带文字）：词缀名不再显示，只留一条血条；词缀仍靠体型、角和颜色区分
    }

    ctx.globalAlpha = 1;
  }

  /**
   * 尖叫蓄力预警（世界坐标，不随变体缩放）：
   * 主波纹随蓄力进度从 0 扩到最终半径 + 圈内淡红填充，内侧持续涌出两道细波纹，
   * 最终半径处一圈虚线标出召唤范围；临近完成时整体加速闪烁。
   */
  private drawScreamTell(e: Enemy, alpha: number): void {
    const scream = e.def.scream;
    if (!scream) return;
    const ctx = this.ctx;
    const charge = e.screamCharge;
    const R = scream.ringRadius * charge;
    const blink = reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(e.age * (14 + charge * 26));

    ctx.fillStyle = rgba(SCREAM_COLOR, 0.1 * blink);
    ctx.beginPath();
    ctx.arc(e.x, e.y, R, 0, TAU);
    ctx.fill();

    // 内侧涌出的细波纹：周期 0.5s，从中心扩到当前主波纹
    ctx.strokeStyle = rgba(SCREAM_COLOR, 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const q = (e.age * 2 + i * 0.5) % 1;
      ctx.moveTo(e.x + R * q, e.y);
      ctx.arc(e.x, e.y, R * q, 0, TAU);
    }
    ctx.stroke();

    // 主波纹
    ctx.strokeStyle = rgba('#ffd0c8', 0.9 * blink);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e.x, e.y, R, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(SCREAM_COLOR, 0.85 * blink);
    ctx.lineWidth = 6;
    ctx.globalAlpha = alpha * 0.5;
    ctx.stroke();
    ctx.globalAlpha = alpha;

    // 最终半径虚线
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = rgba(SCREAM_COLOR, 0.45);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(e.x, e.y, scream.ringRadius, e.age * 0.8, e.age * 0.8 + TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** 返回 true 表示该弹体在统一 lighter 遍还有火尾/弹头火花需要绘制 */
  private drawProjectile(p: Projectile): boolean {
    const ctx = this.ctx;
    const v = p.visual;
    if (!v) {
      // 没有外观信息的弹（技能弹等）：简单立体小球
      this.drawBulletLegacy(p);
      return false;
    }
    const sp = Math.hypot(p.vx, p.vy) || 1;
    const ux = p.vx / sp;
    const uy = p.vy / sp;
    // 手机上原始半径只有 3~6px，太小看不清形状：统一放大 1.5 倍，再乘该弹体的外观大小（碰撞半径不变）
    const r = p.radius * 1.5 * v.size * p.scale;
    const ang = Math.atan2(uy, ux);
    // ── 尾迹（perfLevel 2 跳过子弹尾迹与地面投影以换取流畅帧率） ──
    if (this.perfLevel < 2) {
      if (v.tail !== 'none' && v.tailLen > 0) this.drawBulletTail(p, v, ux, uy, r);
      // ── 地面投影：让子弹看起来有体积、贴在地面上方飞 ──
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(p.x + 3, p.y + r * 1.6, r * v.stretch * 0.9, r * 0.42, ang, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // ── 弹体：预渲染立体精灵（单次 drawImage，0 次 clip） ──
    const sprite = getBulletSprite(v.shape, v.color, v.stretch, r);
    const rot = ang + (v.spin !== 0 ? p.age * v.spin : 0);
    if (sprite) {
      const half = sprite.half * (r / sprite.rBucket);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rot);
      ctx.drawImage(sprite.canvas, -half, -half, half * 2, half * 2);
      ctx.restore();
    } else {
      this.drawBulletLegacy(p);
    }
    // 穿透命中瞬闪 / 必暴击星芒：增强高穿透与暴击弹的战场打击辨识度（低档位仅保留瞬闪）
    if (p.hitFlash > 0 || (p.crit && this.perfLevel < 2)) {
      const flashK = p.hitFlash > 0 ? clamp(p.hitFlash / 0.11, 0, 1) : 0.72;
      const starR = r * (p.hitFlash > 0 ? 2.1 : 1.55);
      ctx.save();
      ctx.globalAlpha = flashK * 0.85;
      ctx.fillStyle = p.crit ? '#ffe899' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - starR);
      ctx.lineTo(p.x + starR * 0.28, p.y - starR * 0.28);
      ctx.lineTo(p.x + starR, p.y);
      ctx.lineTo(p.x + starR * 0.28, p.y + starR * 0.28);
      ctx.lineTo(p.x, p.y + starR);
      ctx.lineTo(p.x - starR * 0.28, p.y + starR * 0.28);
      ctx.lineTo(p.x - starR, p.y);
      ctx.lineTo(p.x - starR * 0.28, p.y - starR * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return v.tail === 'smoke' || v.tail === 'sparkle';
  }

  /** 弹体火尾与弹头火花（统一在 lighter 遍调用，0 次 createLinearGradient / 0 次逐弹状态切换） */
  private drawProjectileGlow(p: Projectile): void {
    const v = p.visual;
    if (!v) return;
    const ctx = this.ctx;
    const sp = Math.hypot(p.vx, p.vy) || 1;
    const ux = p.vx / sp;
    const uy = p.vy / sp;
    const r = p.radius * 1.5 * v.size * p.scale;
    // smoke 弹的火尾（perfLevel < 2 才画尾迹）：用双层半透明三角替代逐弹 createLinearGradient
    if (this.perfLevel < 2 && v.tail === 'smoke' && v.tailLen > 0) {
      const len = v.tailLen * 0.55;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.moveTo(p.x - ux * r * 0.5 - uy * r * 0.75, p.y - uy * r * 0.5 + ux * r * 0.75);
      ctx.lineTo(p.x - ux * len, p.y - uy * len);
      ctx.lineTo(p.x - ux * r * 0.5 + uy * r * 0.75, p.y - uy * r * 0.5 - ux * r * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#ffd27a';
      ctx.beginPath();
      ctx.moveTo(p.x - ux * r * 0.5 - uy * r * 0.42, p.y - uy * r * 0.5 + ux * r * 0.42);
      ctx.lineTo(p.x - ux * len * 0.55, p.y - uy * len * 0.55);
      ctx.lineTo(p.x - ux * r * 0.5 + uy * r * 0.42, p.y - uy * r * 0.5 - ux * r * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    // 弹头火花
    drawGlow(ctx, v.color, p.x + ux * r, p.y + uy * r, r * 1.6, 0.5);
  }

  /** 没有外观信息的弹：立体小球（暗边 + 主色 + 高光） */
  private drawBulletLegacy(p: Projectile): void {
    const ctx = this.ctx;
    const r = p.radius;
    const c = bulletShade(p.color);
    ctx.fillStyle = c.dark;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x - r * 0.15, p.y - r * 0.15, r * 0.78, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(p.x - r * 0.35, p.y - r * 0.4, r * 0.28, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /** 子弹尾迹：火光 / 烟 / 火花 / 螺旋，都是半透明、贴着弹体后方（0 次 createLinearGradient / 0 次混合模式切换） */
  private drawBulletTail(p: Projectile, v: BulletVisual, ux: number, uy: number, r: number): void {
    const ctx = this.ctx;
    const tail = v.tail;
    const len = v.tailLen;
    if (tail === 'streak') {
      // 直线拖尾：两段透明线段模拟渐隐，替代每弹每帧 createLinearGradient
      const mid = r + (len - r) * 0.5;
      ctx.lineWidth = r * 0.9;
      ctx.lineCap = 'round';
      ctx.strokeStyle = v.color;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(p.x - ux * r, p.y - uy * r);
      ctx.lineTo(p.x - ux * mid, p.y - uy * mid);
      ctx.stroke();
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.moveTo(p.x - ux * mid, p.y - uy * mid);
      ctx.lineTo(p.x - ux * len, p.y - uy * len);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (tail === 'smoke') {
      // 烟尾：沿轨迹渐大渐淡的灰团（火尾移至统一 lighter 遍 drawProjectileGlow）
      for (let i = 1; i <= 5; i++) {
        const k = i / 5;
        const d = len * k;
        const wobble = Math.sin(p.age * 14 + i * 2.1) * r * 0.5 * k;
        ctx.globalAlpha = (1 - k) * 0.22;
        ctx.fillStyle = i % 2 === 0 ? v.color : '#6b6f76';
        ctx.beginPath();
        ctx.arc(p.x - ux * d - uy * wobble, p.y - uy * d + ux * wobble, r * (0.9 + k * 1.1), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (tail === 'sparkle') {
      // 火花尾：沿轨迹散落的细小火星
      for (let i = 1; i <= 4; i++) {
        const k = i / 4;
        const jitter = Math.sin(p.age * 40 + i * 3.3) * r * 0.9 * k;
        ctx.globalAlpha = (1 - k) * (reducedMotion ? 0.65 : 0.5 + 0.5 * Math.abs(Math.sin(p.age * 30 + i)));
        ctx.fillStyle = i % 2 === 0 ? '#fff4d6' : v.color;
        const sx = p.x - ux * len * k - uy * jitter;
        const sy = p.y - uy * len * k + ux * jitter;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.6, r * (0.3 - k * 0.08)), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (tail === 'spiral') {
      // 螺旋尾：回旋镖的弧线气浪（精简为 8 段流畅波浪，减轻高密弹幕绘线压力）
      ctx.strokeStyle = rgba('#ffffff', 0.22);
      ctx.lineWidth = r * 0.55;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        const off = Math.sin(k * 8 + p.age * 20) * r * 1.6 * (1 - k);
        const px = p.x - ux * len * k - uy * off;
        const py = p.y - uy * len * k + ux * off;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  /** 敌方子弹：酸绿光晕 + 白芯，无拖尾，与玩家投射物区分 */
  private drawEnemyBullet(b: EnemyBullet): void {
    const ctx = this.ctx;
    const pulse = reducedMotion ? 1 : 1 + Math.sin(b.age * 20) * 0.15;
    // v1.6.3：外圈换成生成的光球贴图（按弹体颜色着色）；没加载好时回退纯色光晕
    if (!drawEffectGlow(ctx, 'ebullet', b.color, b.x, b.y, b.radius * 3.2 * pulse)) {
      drawGlow(ctx, b.color, b.x, b.y, b.radius * 3.2 * pulse, 0.9);
    }
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * 0.7, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }

  // v1.7.10：按世界坐标的平方距离分级，不开方，也不创建临时向量
  private gemNearPlayer(g: Gem, p: Player): boolean {
    const dx = g.x - p.x;
    const dy = g.y - p.y;
    return dx * dx + dy * dy <= 160 * 160;
  }

  private drawGemGlow(g: Gem): void {
    const bob = Math.sin(g.age * 5 + g.x * 0.05) * 1.5;
    const r = g.radius;
    const pulse = 0.75 + 0.25 * Math.sin(g.age * 4 + g.y * 0.03);
    drawGlow(this.ctx, g.color, g.x, g.y + bob, r * 3.6 * pulse, 0.85);
  }

  private drawGem(g: Gem): void {
    const ctx = this.ctx;
    const bob = Math.sin(g.age * 5 + g.x * 0.05) * 1.5;
    const r = g.radius;
    // v1.6.11：烫手纪念币（精英掉的热币）换成发红的硬币图，和普通经验晶体区分开；图没就绪时按普通晶体画
    if (g.hot !== undefined) {
      const coin = loadImage(`${import.meta.env.BASE_URL}fx/hotcoin.webp`);
      if (coin) {
        const d = r * 5.6;
        ctx.save();
        ctx.translate(g.x, g.y + bob);
        ctx.rotate(Math.sin(g.age * 6) * 0.35);
        ctx.drawImage(coin, -d / 2, -d / 2, d, d);
        ctx.restore();
        return;
      }
    }
    const sprite = gemSprite(g.tier, r);
    const half = sprite.half;
    ctx.drawImage(sprite.canvas, g.x - half, g.y + bob - half, half * 2, half * 2);
  }

  /** 撤离信标地面圈：绿色柔光底 + 脉动描边 + 沿圈顺时针增长的坚守进度弧（单位圆渐变缓存） */
  private drawEvacZone(evac: EvacBeacon): void {
    const ctx = this.ctx;
    const k = Math.min(1, evac.age / EVAC_DEPLOY_TIME);
    const r = evac.radius * (0.4 + 0.6 * k);
    const hot = evac.inside ? 1 : 0.55;
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 4);
    if (!this.evacZoneGrad) {
      const grad = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 1);
      grad.addColorStop(0, rgba(EVAC_COLOR, 0.05));
      grad.addColorStop(0.85, rgba(EVAC_COLOR, 0.16));
      grad.addColorStop(1, rgba(EVAC_COLOR, 0));
      this.evacZoneGrad = grad;
    }
    ctx.save();
    ctx.translate(evac.x, evac.y);
    ctx.scale(r, r);
    ctx.globalAlpha = hot * pulse;
    ctx.fillStyle = this.evacZoneGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(EVAC_COLOR, 0.18 * pulse);
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(evac.x, evac.y, r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(EVAC_COLOR, 0.7 * hot * k);
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = -this.time * 24;
    ctx.stroke();
    ctx.setLineDash([]);
    // v1.6.2：圈南半边三道朝北（指向闸门）的行进箭头，站进圈里也能看出该往哪走
    for (let i = 0; i < 3; i++) {
      const ph = (this.time * 0.6 + i / 3) % 1;
      const yy = evac.y + evac.radius * (0.82 - ph * 1.1);
      ctx.strokeStyle = rgba(EVAC_COLOR, (1 - ph) * 0.75 * hot);
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(evac.x - 17, yy + 10);
      ctx.lineTo(evac.x, yy - 6);
      ctx.lineTo(evac.x + 17, yy + 10);
      ctx.stroke();
    }
    // 进度弧：从正上方顺时针
    if (evac.progress > 0) {
      ctx.strokeStyle = rgba('#e9ffe9', 0.85);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(evac.x, evac.y, r + 7, -Math.PI / 2, -Math.PI / 2 + TAU * evac.ratio);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * v1.6.2（子涵：没发现撤离通道在哪）：原来只有一个绿色光圈 + 光柱，看不出是「通道」。
   * 现在在圈的北侧立一座避难所闸门（生成的实物图，门里透绿光），头顶常驻一块「撤离信标」标牌。
   */
  private drawEvacGate(evac: EvacBeacon): void {
    const ctx = this.ctx;
    const k = Math.min(1, evac.age / EVAC_DEPLOY_TIME);
    const size = evac.radius * 1.5;
    const baseY = evac.y - evac.radius * 0.5;
    const y = baseY - size * 0.31 + (1 - k) * 14;
    // 门口地面的绿光
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 * k;
    ctx.fillStyle = EVAC_COLOR;
    ctx.beginPath();
    ctx.ellipse(evac.x, baseY - 4, size * 0.3, size * 0.1, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = k;
    drawEffectSolid(ctx, 'evac', undefined, evac.x, y, size);
    ctx.restore();
    // 标牌：淡入后一直挂着，轻微上下浮动
    const bob = Math.sin(this.time * 2.4) * 2;
    const ly = y - size * 0.42 + bob;
    ctx.save();
    ctx.font = `bold ${Math.max(13, Math.ceil(12 / this.zoom))}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.globalAlpha = Math.min(1, Math.max(0, (evac.age - 0.6) / 0.6));
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    // v1.8.0：门牌描边、正文和坚守提示使用同一名称。
    ctx.strokeText('撤离信标', evac.x, ly);
    ctx.fillStyle = EVAC_COLOR;
    ctx.fillText('撤离信标', evac.x, ly);
    ctx.restore();
  }

  /** 撤离光柱：自闸门口向上的竖直渐变光束 + 底部辉光，单位高度渐变缓存 */
  private drawEvacBeam(evac: EvacBeacon): void {
    const ctx = this.ctx;
    const k = Math.min(1, evac.age / EVAC_DEPLOY_TIME);
    const breathe = 0.8 + 0.2 * Math.sin(this.time * 2.6);
    const beamH = EVAC_BEAM_HEIGHT * k;
    if (!this.evacBeamGrad) {
      const grad = ctx.createLinearGradient(0, 0, 0, -1);
      grad.addColorStop(0, rgba(EVAC_COLOR, 1));
      grad.addColorStop(1, rgba(EVAC_COLOR, 0));
      this.evacBeamGrad = grad;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (beamH > 0.5) {
      ctx.save();
      ctx.translate(evac.x, evac.y - EVAC_GATE_LIFT);
      ctx.scale(1, beamH);
      ctx.fillStyle = this.evacBeamGrad;
      ctx.globalAlpha = 0.16 * breathe;
      ctx.fillRect(-26, -1, 52, 1);
      ctx.globalAlpha = 0.4 * breathe;
      ctx.fillRect(-9, -1, 18, 1);
      ctx.restore();
    }
    drawGlow(ctx, EVAC_COLOR, evac.x, evac.y - EVAC_GATE_LIFT, 60, 0.5 * breathe * k);
    this.drawEvacGate(evac);
    ctx.restore();
  }

  /** 冰蛞蝓水洼：冷蓝晕染 + 冰晶描边 + 缓转的霜纹；末段 0.6s 渐隐 */
  private drawPuddle(pd: Puddle): void {
    const ctx = this.ctx;
    const k = Math.min(1, pd.life / 0.6, (pd.maxLife - pd.life) / 0.2 + 0.2);
    const r = pd.radius;
    const col = pd.web ? WEB_COLOR : PUDDLE_COLOR;
    let grad = pd.web ? this.puddleGradWeb : this.puddleGrad;
    if (!grad) {
      const g0 = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 1);
      g0.addColorStop(0, rgba(col, pd.web ? 0.06 : 0.1));
      g0.addColorStop(0.8, rgba(col, pd.web ? 0.12 : 0.2));
      g0.addColorStop(1, rgba(col, 0));
      grad = g0;
      if (pd.web) this.puddleGradWeb = g0;
      else this.puddleGrad = g0;
    }
    ctx.save();
    ctx.translate(pd.x, pd.y);
    ctx.scale(r, r);
    ctx.globalAlpha *= k;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 1, 0.86, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    // v1.6.3：冰水洼叠一层焦裂地面贴图（冰蓝着色），不再只是一块半透明纯色
    if (!pd.web) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 * k;
      drawEffectGlow(ctx, 'zone', col, pd.x, pd.y, r * 0.96, (pd.x + pd.y) * 0.01);
      ctx.restore();
    }
    if (pd.web) {
      // v1.6.9：蛛网换成贴图（按武器色着色）；贴图没加载好才退回下面的线条画法
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1.0 * k;
      const drawn = drawEffectGlow(ctx, 'web', col, pd.x, pd.y, r * 0.95, pd.x * 0.003);
      ctx.restore();
      if (drawn) return;
      // 蛛网：8 根辐条 + 两圈同心网，随时间轻微抖动
      const wob = this.time * 0.8;
      ctx.strokeStyle = rgba(col, 0.55 * k);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + wob * 0.05;
        ctx.moveTo(pd.x, pd.y);
        ctx.lineTo(pd.x + Math.cos(a) * r * 0.95, pd.y + Math.sin(a) * r * 0.95 * 0.86);
      }
      for (const rr of [0.45, 0.8]) {
        for (let i = 0; i <= 16; i++) {
          const a = (i / 16) * TAU;
          const sag = 1 - 0.05 * Math.abs(Math.sin(a * 4));
          const x = pd.x + Math.cos(a) * r * rr * sag;
          const y = pd.y + Math.sin(a) * r * rr * sag * 0.86;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      return;
    }
    // 冰晶边：不规则波浪描边
    const wob = this.time * 1.5;
    ctx.strokeStyle = rgba('#e6f6ff', 0.35 * k);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const rr = r * (0.9 + Math.sin(a * 3 + wob + pd.x) * 0.04);
      const x = pd.x + Math.cos(a) * rr;
      const y = pd.y + Math.sin(a) * rr * 0.86;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // 霜纹：三道交叉短线
    ctx.strokeStyle = rgba(PUDDLE_COLOR, 0.3 * k);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = wob * 0.2 + (i / 3) * Math.PI;
      ctx.moveTo(pd.x - Math.cos(a) * r * 0.45, pd.y - Math.sin(a) * r * 0.4);
      ctx.lineTo(pd.x + Math.cos(a) * r * 0.45, pd.y + Math.sin(a) * r * 0.4);
    }
    ctx.stroke();
  }

  // v1.8.0：复用地面层本帧的雨点列表，不作第二次查询。
  private drawWarningEdges(world: World, rain: ReturnType<World['bosses']['pendingRain']>): void {
    for (const b of world.blasts) {
      if (this.visible(b.x, b.y, b.radius)) this.warningEdge(b.x, b.y, b.radius, b.color);
    }
    if (rain) for (const r of rain) {
      if (r.t <= 0.7 && this.visible(r.x, r.y, r.r)) this.warningEdge(r.x, r.y, r.r * (1 - r.t / 1.4), PALETTE.hp);
    }
    for (const s of world.mintSeals) {
      if (!s.used && this.visible(s.x, s.y, 24)) this.sealLetter(s.x, s.y, '免', PALETTE.gold, 12);
    }
    for (const s of world.sealSpots) {
      if (this.visible(s.x, s.y, 28)) this.sealLetter(s.x, s.y, '点杠叉'[s.glyph]!, s.on ? PALETTE.gold : '#f0ece0', 14);
    }
  }

  private warningEdge(x: number, y: number, r: number, color: string): void {
    const ctx = this.ctx;
    const d = Math.min(r / 3, 5 / this.zoom);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    for (let i = -1; i <= 1; i += 2) {
      ctx.moveTo(x - d, y + r * i);
      ctx.lineTo(x, y + (r - d) * i);
      ctx.lineTo(x + d, y + r * i);
      ctx.moveTo(x + r * i, y - d);
      ctx.lineTo(x + (r - d) * i, y);
      ctx.lineTo(x + r * i, y + d);
    }
    ctx.lineWidth = 3.5 / this.zoom;
    ctx.strokeStyle = TOKENS.ink;
    ctx.stroke();
    ctx.lineWidth = 1.5 / this.zoom;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  private sealLetter(x: number, y: number, text: string, color: string, size: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `bold ${Math.max(size, Math.ceil(12 / this.zoom))}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3 / this.zoom;
    ctx.strokeStyle = TOKENS.ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  /** 遗爆预警：虚线范围圈 + 由内向外填充的橙红脉冲，临爆前急闪 */
  private drawBlastWarning(b: PendingBlast): void {
    const ctx = this.ctx;
    const progress = 1 - b.time / b.maxTime;
    const blink = !reducedMotion && Math.sin(this.time * (20 + progress * 30)) > 0;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, b.color, b.x, b.y, b.radius * (0.5 + progress * 0.6), (blink ? 0.8 : 0.45) * progress);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = rgba(b.color, 0.1 + progress * 0.15);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * progress, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(blink ? '#fff1c9' : b.color, 0.45 + progress * 0.45);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawChest(c: Chest): void {
    const ctx = this.ctx;
    const pulse = 0.6 + Math.sin(c.age * 5) * 0.3;
    const w = c.radius * 1.6;
    const h = c.radius * 1.2;
    const y = c.y + Math.sin(c.age * 3) * 2;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, c.armory ? '#C9A6F1' : PALETTE.gold, c.x, y, c.radius * (c.armory ? 5 : 3.5), pulse);
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(c.x, y + c.radius * 1.9, c.radius * 2.2, c.radius * 0.7, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    // v1.6：实物图；贴图没就绪时回退到原来的线框
    // v1.6.1（子涵：「宝箱的样式也太low了」）：换成金包木的实物图，放大到原来的 1.45 倍，
    // 脚下加投影和一圈暖光，让它落地、醒目；军械柜用同一张图染成紫色；大宝箱更大并保留外圈金环
    const size = c.radius * (c.big ? 6.6 : 5.2);
    const tint = c.armory ? '#C9A6F1' : undefined;
    if (drawEffectSolid(ctx, 'chest', tint, c.x, y, size)) {
      if (c.armory) {
        ctx.fillStyle = '#C9A6F1';
        ctx.font = `bold ${Math.max(10, Math.ceil(11 / this.zoom))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('军械柜', c.x, y - size / 2 - 8);
      }
      if (c.big) {
        const spin = c.age * 1.2;
        ctx.save();
        ctx.strokeStyle = rgba(PALETTE.gold, 0.6 * pulse);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(c.x, y, size * 0.62, spin, spin + TAU * 0.35);
        ctx.moveTo(c.x + Math.cos(spin + Math.PI) * size * 0.62, y + Math.sin(spin + Math.PI) * size * 0.62);
        ctx.arc(c.x, y, size * 0.62, spin + Math.PI, spin + Math.PI + TAU * 0.35);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }
    if (drawPickupSprite(ctx, 'chest', c.x, y, c.radius * 3.6)) return;
    ctx.fillStyle = c.armory ? '#241a30' : '#2a1f12';
    ctx.strokeStyle = c.armory ? '#C9A6F1' : PALETTE.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(c.x - w / 2, y - h / 2, w, h, 3);
    ctx.fill();
    ctx.stroke();
    if (c.armory) {
      ctx.fillStyle = '#C9A6F1';
      ctx.font = `bold ${Math.max(10, Math.ceil(11 / this.zoom))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('军械柜', c.x, y - h / 2 - 12);
    }
    // 箱盖与锁扣
    ctx.beginPath();
    ctx.moveTo(c.x - w / 2, y - h / 6);
    ctx.lineTo(c.x + w / 2, y - h / 6);
    ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(c.x - 2.5, y - h / 6 - 2, 5, 6);
    if (c.big) {
      // 大宝箱：箱角包铁 + 外圈缓转的金色光环
      ctx.fillStyle = mix(PALETTE.gold, TOKENS.ink, 0.25);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) ctx.fillRect(c.x + sx * (w / 2 - 3) - 3, y + sy * (h / 2 - 3) - 3, 6, 6);
      }
      const spin = c.age * 1.2;
      ctx.strokeStyle = rgba(PALETTE.gold, 0.5 * pulse);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, y, c.radius * 1.5, spin, spin + TAU * 0.35);
      ctx.moveTo(c.x + Math.cos(spin + Math.PI) * c.radius * 1.5, y + Math.sin(spin + Math.PI) * c.radius * 1.5);
      ctx.arc(c.x, y, c.radius * 1.5, spin + Math.PI, spin + Math.PI + TAU * 0.35);
      ctx.stroke();
    }
  }

  /** 补给箱：预警期为收缩的落地阴影圈 + 从高处坠下的箱子，落地后同宝箱样式但更大、带光柱 */
  private drawSupplyCrate(c: SupplyCrate): void {
    const ctx = this.ctx;
    const gold = PALETTE.gold;
    if (c.warn > 0) {
      const k = 1 - c.warn; // 0 → 1
      const r = CRATE_RADIUS * (3 - k * 1.6);
      ctx.fillStyle = rgba(TOKENS.ink, 0.25 + 0.3 * k);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, r * 0.55, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(gold, reducedMotion ? 0.7 : 0.5 + 0.4 * Math.abs(Math.sin(c.warn * 14)));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, CRATE_RADIUS * 2.2, CRATE_RADIUS * 1.2, 0, 0, TAU);
      ctx.stroke();
      // 坠落中的箱子（下落加速）
      const fy = c.y - CRATE_DROP_HEIGHT * (1 - k * k);
      this.drawCrateBox(c.x, fy, 1);
      return;
    }
    // 光柱（局部坐标渐变缓存）
    const pulse = 0.6 + Math.sin(c.age * 4) * 0.3;
    if (!this.crateBeamGrad) {
      const beam = ctx.createLinearGradient(0, -140, 0, 0);
      beam.addColorStop(0, rgba(gold, 0));
      beam.addColorStop(1, rgba(gold, 0.22));
      this.crateBeamGrad = beam;
    }
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = this.crateBeamGrad;
    ctx.fillRect(-9, -140, 18, 140);
    ctx.restore();
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, gold, c.x, c.y, CRATE_RADIUS * 4, pulse);
    ctx.globalCompositeOperation = 'source-over';
    this.drawCrateBox(c.x, c.y + Math.sin(c.age * 3) * 1.5, pulse);
  }

  private drawCrateBox(x: number, y: number, pulse: number): void {
    const ctx = this.ctx;
    // v1.6：实物图（军绿帆布 + 皮带捆扎的空投箱）；贴图没就绪时回退到线框
    if (drawEffectSolid(ctx, 'crate', undefined, x, y, CRATE_RADIUS * 4.8)) return;
    if (drawPickupSprite(ctx, 'crate', x, y, CRATE_RADIUS * 3.4)) return;
    const gold = PALETTE.gold;
    const w = CRATE_RADIUS * 1.8;
    const h = CRATE_RADIUS * 1.4;
    ctx.fillStyle = '#2a1f12';
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
    ctx.fill();
    ctx.stroke();
    // 十字绑带
    ctx.strokeStyle = rgba(gold, 0.6 + 0.4 * pulse);
    ctx.beginPath();
    ctx.moveTo(x, y - h / 2);
    ctx.lineTo(x, y + h / 2);
    ctx.moveTo(x - w / 2, y - h / 6);
    ctx.lineTo(x + w / 2, y - h / 6);
    ctx.stroke();
  }
}

/** 机械僚机的矢量替身（summons/drone.webp 没加载好时用）：青铜六边机身 + 琥珀单眼 + 两侧旋翼，机头朝 angle */
function drawDroneFallback(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, color: string, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  const s = 19;
  ctx.lineJoin = 'round';
  // 旋翼
  ctx.fillStyle = '#3a3d44';
  ctx.beginPath();
  ctx.ellipse(-s * 0.25, -s * 0.75, s * 0.42, s * 0.2, 0, 0, TAU);
  ctx.ellipse(-s * 0.25, s * 0.75, s * 0.42, s * 0.2, 0, 0, TAU);
  ctx.fill();
  // 机身（亮青铜，场上隔着虫群也要认得出）
  ctx.fillStyle = '#a8844f';
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(s * 0.3, -s * 0.5);
  ctx.lineTo(-s * 0.8, -s * 0.5);
  ctx.lineTo(-s * 0.8, s * 0.5);
  ctx.lineTo(s * 0.3, s * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 亮面 + 琥珀单眼 + 尾灯
  ctx.fillStyle = 'rgba(255,236,190,0.45)';
  ctx.fillRect(-s * 0.6, -s * 0.42, s * 0.8, s * 0.2);
  ctx.fillStyle = '#ffcf7a';
  ctx.beginPath();
  ctx.arc(s * 0.3, 0, s * 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff6dc';
  ctx.beginPath();
  ctx.arc(s * 0.36, -s * 0.06, s * 0.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(-s * 0.7, 0, s * 0.16, 0, TAU);
  ctx.fill();
  ctx.restore();
}
