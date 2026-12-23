import { CONFIG } from '../game/config';
import { randRange, TAU } from '../game/math';
import { PALETTE, rgba, TOKENS } from './color';
import { drawGlow } from './glow';
import { loadImage } from './assets';

/** 章节背景（v1.0.5，Codex 第 7 节）：按模拟钟切换的 10 张 AI 地面图（已压暗、降饱和） */
export const BIOMES: readonly { readonly from: number; readonly name: string; readonly file: string }[] = [
  { from: 0, name: '烬土荒原', file: 'b1' },
  { from: 150, name: '盐壳前哨', file: 'b2' },
  { from: 300, name: '倾轨车场', file: 'b3' },
  { from: 450, name: '褪色瓷渠', file: 'b4' },
  { from: 600, name: '焦糖泵站', file: 'b5' },
  { from: 750, name: '倒钟市场', file: 'b6' },
  { from: 930, name: '外环税关', file: 'b7' },
  { from: 1110, name: '蜡足温室', file: 'b8' },
  { from: 1290, name: '缺齿环城', file: 'b9' },
  { from: 1470, name: '沉砂账库', file: 'b10' },
];

/** 某时刻对应的章节背景序号 */
export function biomeIndexAt(time: number): number {
  let idx = 0;
  for (let i = 0; i < BIOMES.length; i++) if (time >= (BIOMES[i]?.from ?? 0)) idx = i;
  return idx;
}

/** 一块地面贴图覆盖的世界尺寸（镜像平铺，隐藏接缝） */
/** 每块地面贴图的世界边长 */
const BIOME_TILE = 1500;
/** 只取源图左上这一比例的正方形：生图水印「Z.AI生成」在右下角（x≥0.81、y≥0.92），镜像平铺后会在每块瓦片四角各出现一次 */
const BIOME_SRC_CROP = 0.78;

/** 预拼各章节贴图路径，避免每帧重复模板字符串拼接 */
const BIOME_SRCS: readonly string[] = BIOMES.map((b) => `${import.meta.env.BASE_URL}biomes/${b.file}.webp`);

function biomeSrc(idx: number): string {
  return BIOME_SRCS[idx] ?? BIOME_SRCS[0]!;
}

/** 主网格线间隔（格） */
const MAJOR_EVERY = 4;

/** 屏幕空间的氛围余烬粒子 */
interface Ember {
  x: number;
  y: number;
  /** 视差深度 0.2~1，越大越"近"：移动越快、越亮越大 */
  z: number;
  vy: number;
  phase: number;
  size: number;
}

/**
 * 背景层：墨色底 + 测绘网格 + 视差余烬 + 暗角。
 * 余烬在屏幕空间中模拟，随相机移动做视差偏移，营造纵深感。
 */
export class Background {
  private readonly embers: Ember[] = [];
  private w = 0;
  private h = 0;
  private vignette: HTMLCanvasElement | null = null;
  private vignetteFactor = 1;
  private lastCamX = 0;
  private lastCamY = 0;
  private time = 0;
  /** 当前章节背景序号 + 交叉淡入 */
  biome = 0;
  private fade = 1;
  private shownBiome = -1;

  /** 当前章节已解码的图片引用缓存（避免每帧在 drawBase / drawBiome 重复查询） */
  private curBiomeImg: HTMLImageElement | null = null;
  private curBiomeIdx = -1;

  /** 新开一局时调用：忘掉上一局显示到的章节，避免从旧章节背景交叉淡入 */
  reset(): void {
    this.biome = 0;
    this.fade = 1;
    this.shownBiome = -1;
    this.curBiomeImg = null;
    this.curBiomeIdx = -1;
  }

  /** 余烬密度（0~1）：手机 / 低帧率时降低，drawEmbers 按 stride 抽稀 */
  density = 1;

  resize(w: number, h: number): void {
    const aspectChanged = w * this.h !== this.w * h;
    const first = this.embers.length === 0;
    this.w = w;
    this.h = h;
    if (first) {
      for (let i = 0; i < CONFIG.render.emberCount; i++) {
        this.embers.push({
          x: randRange(0, w),
          y: randRange(0, h),
          z: randRange(0.2, 1),
          vy: randRange(10, 40),
          phase: randRange(0, TAU),
          size: randRange(0.8, 2.2),
        });
      }
    }
    if (!this.vignette || aspectChanged) this.vignette = this.buildVignette();
  }

  /** 切换章节背景（序号不变则无操作）；下一张提前预载 */
  setBiome(idx: number): boolean {
    if (idx === this.biome) return false;
    this.biome = idx;
    this.fade = 0;
    this.curBiomeImg = null;
    this.curBiomeIdx = -1;
    loadImage(biomeSrc(idx));
    if (idx + 1 < BIOME_SRCS.length) loadImage(biomeSrc(idx + 1));
    return true;
  }

  /** 某章的贴图是否已解码（没好之前继续画旧网格） */
  biomeReady(idx: number): boolean {
    if (idx === this.curBiomeIdx && this.curBiomeImg) return true;
    const img = loadImage(biomeSrc(idx));
    if (img && img.complete && img.naturalWidth > 0) {
      if (idx === this.biome) {
        this.curBiomeImg = img;
        this.curBiomeIdx = idx;
      }
      return true;
    }
    return false;
  }

  update(dt: number, camX: number, camY: number): void {
    this.time += dt;
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / 0.8);
    const dx = camX - this.lastCamX;
    const dy = camY - this.lastCamY;
    this.lastCamX = camX;
    this.lastCamY = camY;
    // 相机瞬移（开新局）时不做视差，避免余烬"甩飞"
    const jump = Math.abs(dx) > 200 || Math.abs(dy) > 200;
    const margin = 20;
    for (const e of this.embers) {
      if (!jump) {
        e.x -= dx * e.z * 0.6;
        e.y -= dy * e.z * 0.6;
      }
      e.y -= e.vy * e.z * dt;
      e.x += Math.sin(this.time * 0.8 + e.phase) * 8 * dt;
      // 越界后从另一侧绕回
      if (e.y < -margin) e.y += this.h + margin * 2;
      if (e.y > this.h + margin) e.y -= this.h + margin * 2;
      if (e.x < -margin) e.x += this.w + margin * 2;
      if (e.x > this.w + margin) e.x -= this.w + margin * 2;
    }
  }

  /** 底色 + 测绘网格（网格对齐世界坐标，体现移动感；每 4 格一条主线）；zoom 为镜头缩放，网格间距随之变化 */
  drawBase(ctx: CanvasRenderingContext2D, camX: number, camY: number, zoom = 1): void {
    const { w, h } = this;
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, w, h);
    // 有章节背景贴图时网格改在世界坐标系里画（见 drawGridWorld），这里只画底色
    if (this.biomeReady(this.biome)) return;

    const size = CONFIG.render.gridSize * zoom;
    const major = size * MAJOR_EVERY;
    const ox = (((w / 2 - camX * zoom) % size) + size) % size;
    const oy = (((h / 2 - camY * zoom) % size) + size) % size;
    ctx.strokeStyle = rgba(TOKENS.bone, 0.022);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x < w; x += size) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = oy; y < h; y += size) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
    }
    ctx.stroke();

    // 主线交点画小十字标记，像地图上的测绘点
    const mx = (((w / 2 - camX * zoom) % major) + major) % major;
    const my = (((h / 2 - camY * zoom) % major) + major) % major;
    ctx.fillStyle = rgba(TOKENS.bone, 0.09);
    for (let x = mx; x < w + 4; x += major) {
      for (let y = my; y < h + 4; y += major) {
        const px = Math.round(x);
        const py = Math.round(y);
        ctx.fillRect(px - 4, py, 9, 1);
        ctx.fillRect(px, py - 4, 1, 9);
      }
    }
  }

  drawEmbers(ctx: CanvasRenderingContext2D): void {
    // 余烬是纯装饰却每帧 90 次 lighter 贴图——手机 GPU 的大头；按 density 抽稀（步长 = ceil(1/density)）
    const stride = this.density >= 1 ? 1 : Math.ceil(1 / Math.max(0.1, this.density));
    ctx.globalCompositeOperation = 'lighter';
    const n = this.embers.length;
    for (let i = 0; i < n; i += stride) {
      const e = this.embers[i];
      if (!e) continue;
      const flicker = 0.55 + 0.45 * Math.sin(this.time * 3 + e.phase * 5);
      const color = e.z > 0.7 ? PALETTE.emberHot : PALETTE.ember;
      drawGlow(ctx, color, e.x, e.y, e.size * 4 * e.z + 2, 0.4 * flicker * e.z);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // v1.8.0：镜头拉近时暗角向内收，画面中央保持透明。回标题或普通关恢复，平时只贴一次缓存。
  drawVignette(ctx: CanvasRenderingContext2D, viewFactor: number): void {
    if (viewFactor !== this.vignetteFactor) {
      this.vignetteFactor = viewFactor;
      this.vignette = this.buildVignette();
    }
    if (this.vignette) ctx.drawImage(this.vignette, 0, 0, this.w, this.h);
  }

  private buildVignette(): HTMLCanvasElement {
    const scale = 256 / Math.max(1, this.w, this.h);
    const c = document.createElement('canvas');
    const w = c.width = Math.max(1, Math.round(this.w * scale));
    const h = c.height = Math.max(1, Math.round(this.h * scale));
    const g = c.getContext('2d');
    if (!g) return c;
    const r = Math.hypot(w, h) / 2;
    const grad = g.createRadialGradient(w / 2, h / 2, r * 0.35 / this.vignetteFactor, w / 2, h / 2, r / this.vignetteFactor);
    grad.addColorStop(0, 'rgba(6,8,10,0)');
    grad.addColorStop(1, 'rgba(6,8,10,0.85)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    return c;
  }

  /** 世界坐标系里画测绘网格（背景贴图之上；对齐世界格线，体现移动感） */
  drawGridWorld(ctx: CanvasRenderingContext2D, l: number, t: number, r: number, b: number): void {
    const size = CONFIG.render.gridSize;
    const major = size * MAJOR_EVERY;
    ctx.strokeStyle = rgba(TOKENS.bone, 0.05);
    ctx.lineWidth = 1 / Math.max(0.5, this.zoomHint);
    ctx.beginPath();
    for (let x = Math.floor(l / size) * size; x < r; x += size) {
      ctx.moveTo(Math.round(x) + 0.5, t);
      ctx.lineTo(Math.round(x) + 0.5, b);
    }
    for (let y = Math.floor(t / size) * size; y < b; y += size) {
      ctx.moveTo(l, Math.round(y) + 0.5);
      ctx.lineTo(r, Math.round(y) + 0.5);
    }
    ctx.stroke();
    ctx.fillStyle = rgba(TOKENS.bone, 0.1);
    for (let x = Math.floor(l / major) * major; x < r; x += major) {
      for (let y = Math.floor(t / major) * major; y < b; y += major) {
        ctx.fillRect(x - 4, y, 9, 1);
        ctx.fillRect(x, y - 4, 1, 9);
      }
    }
  }

  zoomHint = 1;

  /** 按精确视口范围平铺地面瓦片（[Math.floor(l/T), Math.floor(r/T)]，消除 6.25× 过绘与每帧闭包分配） */
  private drawBiomeTiles(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    l: number,
    t: number,
    r: number,
    b: number,
    alpha: number,
  ): void {
    const x0 = Math.floor(l / BIOME_TILE);
    const y0 = Math.floor(t / BIOME_TILE);
    const x1 = Math.floor(r / BIOME_TILE);
    const y1 = Math.floor(b / BIOME_TILE);
    const sw = img.naturalWidth * BIOME_SRC_CROP;
    const sh = img.naturalHeight * BIOME_SRC_CROP;
    const half = BIOME_TILE / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let ix = x0; ix <= x1; ix++) {
      const sx = ix & 1 ? -1 : 1;
      const cx = (ix + 0.5) * BIOME_TILE;
      for (let iy = y0; iy <= y1; iy++) {
        ctx.save();
        ctx.translate(cx, (iy + 0.5) * BIOME_TILE);
        // 奇数格镜像：贴图不是无缝的，镜像拼起来看不出接缝
        ctx.scale(sx, iy & 1 ? -1 : 1);
        ctx.drawImage(img, 0, 0, sw, sh, -half, -half, BIOME_TILE, BIOME_TILE);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** 章节地面：镜像平铺覆盖视野 [l,r]×[t,b]（世界坐标）；切换时与上一张交叉淡入 */
  drawBiome(ctx: CanvasRenderingContext2D, l: number, t: number, r: number, b: number): void {
    let cur = this.curBiomeIdx === this.biome ? this.curBiomeImg : null;
    if (!cur) {
      cur = loadImage(biomeSrc(this.biome));
      if (!cur || !cur.complete || cur.naturalWidth === 0) return;
      this.curBiomeImg = cur;
      this.curBiomeIdx = this.biome;
    }
    const prev = this.shownBiome >= 0 && this.shownBiome !== this.biome ? loadImage(biomeSrc(this.shownBiome)) : null;
    if (prev && prev.complete && prev.naturalWidth > 0 && this.fade < 1) {
      this.drawBiomeTiles(ctx, prev, l, t, r, b, 1);
      this.drawBiomeTiles(ctx, cur, l, t, r, b, this.fade);
    } else {
      this.drawBiomeTiles(ctx, cur, l, t, r, b, 1);
      this.shownBiome = this.biome;
    }
  }
}
