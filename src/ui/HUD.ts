import { CONFIG } from '../game/config';
import { clamp, easeOutBack, formatTime } from '../game/math';
import type { World } from '../game/World';
import { PALETTE, rgba } from '../render/color';
import { WEAPON_DEFS } from '../weapons/registry';
import { MAX_WEAPON_LEVEL } from '../weapons/Weapon';
import { drawUpgradeIcon } from './icons';
import { drawText } from './widgets';

const PAD = 18;

/** 游戏内 HUD：经验条 / HP / 等级 / 计时 / 击杀 / 武器栏 / Boss 血条 / 横幅 */
export class HUD {
  /** 平滑显示的 HP 比例（掉血时有"延迟扣除"的白条效果） */
  private displayHp = 1;
  private lagHp = 1;

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, dt: number): void {
    const p = world.player;
    const hpRatio = clamp(p.hp / p.maxHp, 0, 1);
    this.displayHp += (hpRatio - this.displayHp) * Math.min(1, dt * 20);
    this.lagHp = this.lagHp > this.displayHp ? Math.max(this.displayHp, this.lagHp - dt * 0.6) : this.displayHp;

    this.drawLowHpVignette(ctx, w, h, hpRatio, world.time);
    this.drawXpBar(ctx, world, w);
    this.drawHpBar(ctx, world);
    this.drawWeapons(ctx, world);
    this.drawTimer(ctx, world, w);
    this.drawKills(ctx, world, w);
    this.drawChestPointers(ctx, world, w, h);
    if (world.boss && !world.boss.dead) this.drawBossBar(ctx, world, w, h);
    this.drawBanner(ctx, world, w, h);
  }

  private drawXpBar(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const p = world.player;
    const ratio = clamp(p.xp / p.xpToNext, 0, 1);
    const h = 8;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#2a7dff');
    grad.addColorStop(1, PALETTE.xp);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w * ratio, h);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(0, 0, w * ratio, 2);
  }

  private drawHpBar(ctx: CanvasRenderingContext2D, world: World): void {
    const p = world.player;
    const x = PAD;
    const y = 24;
    const bw = 240;
    const bh = 16;

    // 等级徽章
    ctx.fillStyle = rgba(PALETTE.panel, 0.85);
    ctx.strokeStyle = PALETTE.xp;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x + 20, y + 16, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawText(ctx, 'Lv', x + 20, y + 8, { size: 10, color: PALETTE.textDim });
    drawText(ctx, String(p.level), x + 20, y + 21, { size: 16, weight: 'bold', color: PALETTE.text });

    const bx = x + 50;
    const by = y + 2;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 4);
    ctx.fill();
    // 延迟白条
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(bx + 2, by + 2, (bw - 4) * this.lagHp, bh - 4);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#c41a3a');
    grad.addColorStop(1, PALETTE.hp);
    ctx.fillStyle = grad;
    ctx.fillRect(bx + 2, by + 2, (bw - 4) * this.displayHp, bh - 4);
    drawText(ctx, `${Math.ceil(p.hp)} / ${p.maxHp}`, bx + bw / 2, by + bh / 2 + 1, { size: 11, weight: 'bold' });

    // 经验数值
    drawText(ctx, `EXP ${Math.floor(p.xp)} / ${p.xpToNext}`, bx, by + bh + 12, {
      size: 11,
      align: 'left',
      color: PALETTE.xp,
    });
  }

  private drawWeapons(ctx: CanvasRenderingContext2D, world: World): void {
    const x0 = PAD + 50;
    const y = 82;
    const size = 34;
    world.weapons.forEach((wpn, i) => {
      const def = WEAPON_DEFS[wpn.id];
      const x = x0 + i * (size + 8);
      ctx.fillStyle = rgba(PALETTE.panel, 0.8);
      ctx.strokeStyle = rgba(def.color, 0.6);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, size, size, 6);
      ctx.fill();
      ctx.stroke();
      drawUpgradeIcon(ctx, wpn.id, x + size / 2, y + size / 2 - 2, 10, def.color);
      // 等级点
      for (let l = 0; l < MAX_WEAPON_LEVEL; l++) {
        ctx.fillStyle = l < wpn.level ? def.color : 'rgba(255,255,255,0.15)';
        ctx.fillRect(x + 4 + l * 5.5, y + size - 6, 4, 3);
      }
    });
  }

  private drawTimer(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    drawText(ctx, formatTime(world.time), w / 2, 36, {
      size: 30,
      weight: 'bold',
      glow: PALETTE.ember,
      glowBlur: 12,
    });
    const wave = Math.max(0, world.spawner.wave) + 1;
    const toBoss = CONFIG.waves.bossTime - world.time;
    const sub = toBoss > 0 && toBoss <= 30 ? `Boss 将在 ${Math.ceil(toBoss)} 秒后出现` : `第 ${wave} 波`;
    drawText(ctx, sub, w / 2, 62, { size: 13, color: toBoss > 0 && toBoss <= 30 ? PALETTE.boss : PALETTE.textDim });
  }

  private drawKills(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    drawText(ctx, '击杀', w - PAD, 26, { size: 12, align: 'right', color: PALETTE.textDim });
    drawText(ctx, String(world.kills), w - PAD, 48, { size: 24, weight: 'bold', align: 'right', color: PALETTE.emberHot });
  }

  /** 屏幕外宝箱的方向指示箭头 */
  private drawChestPointers(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const cam = world.camera;
    for (const c of world.chests) {
      const sx = c.x - cam.x + w / 2;
      const sy = c.y - cam.y + h / 2;
      if (sx > 0 && sx < w && sy > 0 && sy < h) continue;
      const a = Math.atan2(sy - h / 2, sx - w / 2);
      const margin = 40;
      const px = clamp(sx, margin, w - margin);
      const py = clamp(sy, margin + 70, h - margin);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.fillStyle = PALETTE.gold;
      ctx.shadowColor = PALETTE.gold;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawBossBar(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const boss = world.boss;
    if (!boss) return;
    const bw = Math.min(560, w - 80);
    const x = (w - bw) / 2;
    const y = h - 46;
    drawText(ctx, boss.def.name, w / 2, y - 12, { size: 14, weight: 'bold', color: PALETTE.boss, glow: PALETTE.boss });
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x, y, bw, 12);
    ctx.fillStyle = boss.flash > 0 ? '#ffffff' : PALETTE.boss;
    ctx.fillRect(x + 2, y + 2, (bw - 4) * clamp(boss.hp / boss.maxHp, 0, 1), 8);
    ctx.strokeStyle = rgba(PALETTE.boss, 0.6);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, 11);
  }

  private drawBanner(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const b = world.banner;
    if (!b) return;
    const t = b.time;
    const fadeOut = clamp((b.duration - t) / 0.5, 0, 1);
    const alpha = Math.min(clamp(t / 0.2, 0, 1), fadeOut);
    const scale = easeOutBack(t / 0.4);
    ctx.save();
    ctx.translate(w / 2, h * 0.3);
    ctx.scale(scale, scale);
    drawText(ctx, b.text, 0, 0, { size: 44, weight: 'bold', color: b.color, glow: b.color, glowBlur: 24, alpha });
    drawText(ctx, b.sub, 0, 40, { size: 16, color: PALETTE.text, alpha: alpha * 0.85 });
    ctx.restore();
  }

  /** 低血量时屏幕边缘红色脉动 */
  private drawLowHpVignette(ctx: CanvasRenderingContext2D, w: number, h: number, ratio: number, time: number): void {
    if (ratio > 0.35) return;
    const intensity = (1 - ratio / 0.35) * (0.5 + 0.5 * Math.sin(time * 6));
    const r = Math.hypot(w, h) / 2;
    const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.5, w / 2, h / 2, r);
    grad.addColorStop(0, 'rgba(255,30,60,0)');
    grad.addColorStop(1, `rgba(255,30,60,${0.35 * intensity})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  reset(): void {
    this.displayHp = 1;
    this.lagHp = 1;
  }
}
