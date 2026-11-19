import type { Chest } from '../entities/Chest';
import type { Enemy } from '../entities/Enemy';
import type { EnemyBullet } from '../entities/EnemyBullet';
import type { Gem } from '../entities/Gem';
import type { Player } from '../entities/Player';
import type { Projectile } from '../entities/Projectile';
import { TAU } from '../game/math';
import type { PendingBlast, Puddle, World } from '../game/World';
import { BLOOD_MOON_COLOR, CRATE_RADIUS, type SupplyCrate } from '../systems/Events';
import { Background } from './Background';
import { mix, PALETTE, rgba, TOKENS, UI_FONT } from './color';
import { drawCreature, drawEgg, drawPlayerFigure } from './creatures';
import { drawGlow } from './glow';
import { polygonPath } from './shapes';

/** 被霜牙减速的敌人叠加的冷色调 */
const CHILL_TINT = '#9fdcff';
/** 视口剔除的额外边距 */
const CULL_MARGIN = 80;
/** 冰蛞蝓水洼主色 */
const PUDDLE_COLOR = '#7fd8f0';
/** 幻影完全虚化时的不透明度 */
const PHANTOM_ALPHA = 0.28;
/** 血月 vignette 边缘最大不透明度 */
const BLOOD_MOON_ALPHA = 0.42;
/** 补给箱下落的起始高度（像素） */
const CRATE_DROP_HEIGHT = 260;

/**
 * 世界渲染器：负责画布尺寸/DPR、相机变换以及所有实体的程序化绘制。
 * UI 由 ui/ 下各模块在屏幕空间自行绘制。
 */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly background = new Background();
  /** CSS 像素尺寸 */
  width = 0;
  height = 0;
  private dpr = 1;
  private time = 0;

  // 当前帧的可视范围（世界坐标），用于剔除
  private viewL = 0;
  private viewR = 0;
  private viewT = 0;
  private viewB = 0;
  /** 血月 vignette 渐变缓存（只随视口尺寸变化） */
  private bloodGrad: CanvasGradient | null = null;
  private bloodGradW = 0;
  private bloodGradH = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('浏览器不支持 Canvas 2D');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.background.resize(this.width, this.height);
  }

  /** 帧开始：重置变换并绘制背景底色与网格 */
  beginFrame(dt: number, camX: number, camY: number): void {
    this.time += dt;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.background.update(dt, camX, camY);
    this.background.drawBase(ctx, camX, camY);
  }

  /** 世界之上、UI 之下的氛围层 */
  drawAtmosphere(): void {
    this.background.drawEmbers(this.ctx);
    this.background.drawVignette(this.ctx);
  }

  drawWorld(world: World): void {
    const ctx = this.ctx;
    const cam = world.camera;
    const halfW = this.width / 2;
    const halfH = this.height / 2;
    this.viewL = cam.x - halfW - CULL_MARGIN;
    this.viewR = cam.x + halfW + CULL_MARGIN;
    this.viewT = cam.y - halfH - CULL_MARGIN;
    this.viewB = cam.y + halfH + CULL_MARGIN;

    ctx.save();
    ctx.translate(Math.round(halfW - cam.x + cam.offsetX), Math.round(halfH - cam.y + cam.offsetY));

    for (const pd of world.puddles) if (this.visible(pd.x, pd.y, pd.radius)) this.drawPuddle(pd);
    for (const g of world.gems) if (this.visible(g.x, g.y, 10)) this.drawGem(g);
    for (const c of world.chests) this.drawChest(c);
    const crate = world.events.crate;
    if (crate) this.drawSupplyCrate(crate);
    for (const w of world.weapons) if (w.layer === 'under') w.draw(ctx, world);
    for (const egg of world.eggs) {
      if (this.visible(egg.x, egg.y, 20)) drawEgg(ctx, egg.x, egg.y, 1 - egg.time / egg.maxTime);
    }
    for (const e of world.enemies) if (this.visible(e.x, e.y, e.radius * 2)) this.drawEnemy(e);
    // 遗爆预警画在敌人之上，保证不被怪群遮住
    for (const b of world.blasts) if (this.visible(b.x, b.y, b.radius)) this.drawBlastWarning(b);
    for (const p of world.projectiles) this.drawProjectile(p);
    if (!world.player.dead) this.drawPlayer(world.player);
    // 敌方子弹画在玩家之上，保证始终可见
    for (const b of world.enemyProjectiles) if (this.visible(b.x, b.y, 12)) this.drawEnemyBullet(b);
    for (const w of world.weapons) if (w.layer === 'over' && !world.player.dead) w.draw(ctx, world);
    world.particles.draw(ctx);
    world.texts.draw(ctx);

    ctx.restore();
  }

  /**
   * 血月潮：屏幕边缘暗红径向渐变。渐变对象按视口尺寸缓存，强度用 globalAlpha 控制，
   * 每帧只有一次 fillRect，开销可忽略。
   */
  drawBloodMoon(intensity: number): void {
    if (intensity <= 0) return;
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

  private visible(x: number, y: number, r: number): boolean {
    return x + r > this.viewL && x - r < this.viewR && y + r > this.viewT && y - r < this.viewB;
  }

  private drawPlayer(p: Player): void {
    const ctx = this.ctx;
    const t = this.time;

    // 拾取范围提示
    ctx.strokeStyle = rgba(PALETTE.player, 0.06);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.pickupRange, 0, TAU);
    ctx.stroke();

    // 无敌帧闪烁
    const blink = p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0;
    ctx.globalAlpha = blink ? 0.35 : 1;

    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, PALETTE.player, p.x, p.y - 3, p.radius * 4 + Math.sin(t * 4) * 2, 0.45 * (blink ? 0.35 : 1));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = blink ? 0.35 : 1;

    // 本体：兜帽斗篷剪影（含核心呼吸灯）
    drawPlayerFigure(ctx, p, t);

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

  private drawEnemy(e: Enemy): void {
    const ctx = this.ctx;
    const def = e.def;
    const color = def.color;
    // 出生淡入；幻影虚化时整体变淡
    const alpha = Math.min(1, e.age * 4) * (1 - (1 - PHANTOM_ALPHA) * e.phaseFade);
    const r = e.radius;

    ctx.globalCompositeOperation = 'lighter';
    const glowBoost =
      e.dashPhase === 'windup' || e.fusing ? 1 + Math.sin(e.age * 40) * 0.5 : e.burning ? 0.6 : 0.35;
    drawGlow(ctx, color, e.x, e.y, r * (e.isBoss ? 3 : 2.4), glowBoost * alpha);
    // 灼烧：额外一层闪动的火光
    if (e.burning) drawGlow(ctx, PALETTE.burn, e.x, e.y - r * 0.3, r * 1.8, (0.45 + Math.sin(e.age * 25) * 0.15) * alpha);
    ctx.globalCompositeOperation = 'source-over';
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

    drawCreature(ctx, e);

    // 霜牙减速：叠一层淡蓝冷光 + 半透明霜壳
    if (e.chilled) {
      // 末段 0.4s 渐隐
      const k = Math.min(1, e.chillTime / 0.4);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, CHILL_TINT, e.x, e.y, r * 2, 0.55 * k * alpha);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = rgba(CHILL_TINT, 0.22 * k);
      ctx.strokeStyle = rgba('#e6f6ff', 0.4 * k);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.95, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = alpha;
    }

    // 非 Boss 的厚血量敌人显示小血条（Boss 血条在 HUD 中）；词缀精英常驻血条 + 词缀名
    const affix = e.affix;
    if (!e.isBoss && (affix || (e.hp < e.maxHp && def.kind !== 'swarmer'))) {
      const w = r * 2;
      const y = e.y - r - 8;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(e.x - w / 2, y, w, 3);
      ctx.fillStyle = affix ? affix.color : color;
      ctx.fillRect(e.x - w / 2, y, (w * Math.max(0, e.hp)) / e.maxHp, 3);
      if (affix) {
        ctx.font = `bold 10px ${UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(affix.name, e.x, y - 2);
        ctx.fillStyle = affix.color;
        ctx.fillText(affix.name, e.x, y - 2);
      }
    }

    ctx.globalAlpha = 1;
  }

  private drawProjectile(p: Projectile): void {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, p.color, p.x, p.y, p.radius * 3.5, 0.8);
    // 拖尾
    const tail = 0.06;
    ctx.strokeStyle = rgba(p.color, 0.7);
    ctx.lineWidth = p.radius * 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * tail, p.y - p.vy * tail);
    ctx.stroke();
    ctx.fillStyle = '#fbf8f1';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 0.6, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 敌方子弹：酸绿光晕 + 白芯，无拖尾，与玩家投射物区分 */
  private drawEnemyBullet(b: EnemyBullet): void {
    const ctx = this.ctx;
    const pulse = 1 + Math.sin(b.age * 20) * 0.15;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, b.color, b.x, b.y, b.radius * 3.2 * pulse, 0.9);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * 0.7, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }

  private drawGem(g: Gem): void {
    const ctx = this.ctx;
    const bob = Math.sin(g.age * 5 + g.x * 0.05) * 1.5;
    const r = g.radius;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, g.color, g.x, g.y + bob, r * 3, 0.6);
    ctx.globalCompositeOperation = 'source-over';
    polygonPath(ctx, g.x, g.y + bob, r, 4, Math.PI / 2);
    ctx.fillStyle = g.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** 冰蛞蝓水洼：冷蓝晕染 + 冰晶描边 + 缓转的霜纹；末段 0.6s 渐隐 */
  private drawPuddle(pd: Puddle): void {
    const ctx = this.ctx;
    const k = Math.min(1, pd.life / 0.6, (pd.maxLife - pd.life) / 0.2 + 0.2);
    const r = pd.radius;
    const grad = ctx.createRadialGradient(pd.x, pd.y, r * 0.2, pd.x, pd.y, r);
    grad.addColorStop(0, rgba(PUDDLE_COLOR, 0.1 * k));
    grad.addColorStop(0.8, rgba(PUDDLE_COLOR, 0.2 * k));
    grad.addColorStop(1, rgba(PUDDLE_COLOR, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(pd.x, pd.y, r, r * 0.86, 0, 0, TAU);
    ctx.fill();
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

  /** 遗爆预警：虚线范围圈 + 由内向外填充的橙红脉冲，临爆前急闪 */
  private drawBlastWarning(b: PendingBlast): void {
    const ctx = this.ctx;
    const progress = 1 - b.time / b.maxTime;
    const blink = Math.sin(this.time * (20 + progress * 30)) > 0;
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
    drawGlow(ctx, PALETTE.gold, c.x, y, c.radius * 3.5, pulse);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#2a1f12';
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(c.x - w / 2, y - h / 2, w, h, 3);
    ctx.fill();
    ctx.stroke();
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
      ctx.strokeStyle = rgba(gold, 0.5 + 0.4 * Math.abs(Math.sin(c.warn * 14)));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, CRATE_RADIUS * 2.2, CRATE_RADIUS * 1.2, 0, 0, TAU);
      ctx.stroke();
      // 坠落中的箱子（下落加速）
      const fy = c.y - CRATE_DROP_HEIGHT * (1 - k * k);
      this.drawCrateBox(c.x, fy, 1);
      return;
    }
    // 光柱
    const pulse = 0.6 + Math.sin(c.age * 4) * 0.3;
    const beam = ctx.createLinearGradient(c.x, c.y - 140, c.x, c.y);
    beam.addColorStop(0, rgba(gold, 0));
    beam.addColorStop(1, rgba(gold, 0.22 * pulse));
    ctx.fillStyle = beam;
    ctx.fillRect(c.x - 9, c.y - 140, 18, 140);
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, gold, c.x, c.y, CRATE_RADIUS * 4, pulse);
    ctx.globalCompositeOperation = 'source-over';
    this.drawCrateBox(c.x, c.y + Math.sin(c.age * 3) * 1.5, pulse);
  }

  private drawCrateBox(x: number, y: number, pulse: number): void {
    const ctx = this.ctx;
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
