import { clamp, formatTime } from '../game/math';
import type { Banner, World } from '../game/World';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { BLOOD_MOON_COLOR, type EventBanner } from '../systems/Events';
import { PASSIVE_DEFS, PASSIVE_IDS, PASSIVE_MAX_LEVEL } from '../systems/Passives';
import { WEAPON_DEFS } from '../weapons/registry';
import { MAX_WEAPON_LEVEL } from '../weapons/Weapon';
import { drawUpgradeIcon } from './icons';
import { drawRule, drawTag, drawText, measureText, type TextStyle } from './widgets';

const PAD = 20;
/** 血条分段数（每段 5%） */
const HP_SEGMENTS = 20;
/** 打字机速度（字/秒） */
const TYPE_CPS = 24;
/** 呼叫方标签先出现，再开始逐字打出正文 */
const TYPE_DELAY = 0.3;
/** 警报横幅时长（秒） */
const WARN_DURATION = 3.4;
/** 武器栏 / 被动栏的位置与格子尺寸 */
const WEAPON_ROW_Y = 112;
const WEAPON_SLOT = 34;
const PASSIVE_ROW_Y = WEAPON_ROW_Y + WEAPON_SLOT + 8;
const PASSIVE_SLOT = 26;
/** 事件横幅所在高度（计时器下方） */
const EVENT_BANNER_Y = 92;

/** 字距标签（参考 .h-k）：小号、拉开字距、骨白 72% */
const LABEL: TextStyle = { size: 11, weight: 600, spacing: 0.26, align: 'left', color: rgba(TOKENS.bone, 0.72), shadow: true };

/** 游戏内 HUD：经验条 / HP / 等级 / 计时 / 击杀 / 武器栏 / 被动栏 / 事件横幅 / Boss 血条 / 无线电字幕 */
export class HUD {
  /** 平滑显示的 HP 比例（掉血时有"延迟扣除"的白条效果） */
  private displayHp = 1;
  private lagHp = 1;

  /** overlay 为 true 时有菜单盖在上面，隐藏无线电字幕避免穿帮 */
  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number, dt: number, overlay = false): void {
    const p = world.player;
    const hpRatio = clamp(p.hp / p.maxHp, 0, 1);
    this.displayHp += (hpRatio - this.displayHp) * Math.min(1, dt * 20);
    this.lagHp = this.lagHp > this.displayHp ? Math.max(this.displayHp, this.lagHp - dt * 0.6) : this.displayHp;

    this.drawLowHpVignette(ctx, w, h, hpRatio, world.time);
    this.drawXpBar(ctx, world, w);
    this.drawVitals(ctx, world, hpRatio);
    this.drawWeapons(ctx, world);
    this.drawPassives(ctx, world);
    this.drawTimer(ctx, world, w);
    this.drawEventStatus(ctx, world, w);
    this.drawKills(ctx, world, w);
    this.drawChestPointers(ctx, world, w, h);
    if (world.boss && !world.boss.dead) this.drawBossBar(ctx, world, w, h);
    if (world.banner && !overlay) this.drawRadio(ctx, world.banner, w, h);
  }

  /** 顶部贯穿的细经验条：琥珀填充 + 每 10% 一道刻度 */
  private drawXpBar(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const p = world.player;
    const ratio = clamp(p.xp / p.xpToNext, 0, 1);
    const h = 4;
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = rgba(TOKENS.bone, 0.1);
    ctx.fillRect(0, h, w, 1);
    ctx.fillStyle = PALETTE.xp;
    ctx.fillRect(0, 0, w * ratio, h);
    ctx.fillStyle = rgba(TOKENS.ink, 0.8);
    for (let i = 1; i < 10; i++) ctx.fillRect(Math.round((w * i) / 10), 0, 1, h);
  }

  /**
   * 左上角生命信息块（参考 .h-obj / .h-health）：
   * 左侧琥珀竖线 + 等级角标 + 大号等宽 HP 数字 + 分段血条 + 经验数值。
   */
  private drawVitals(ctx: CanvasRenderingContext2D, world: World, hpRatio: number): void {
    const p = world.player;
    const x = PAD;
    const y = 22;
    const crit = hpRatio <= 0.35;

    // 左侧竖线
    ctx.fillStyle = crit ? PALETTE.hp : TOKENS.signal;
    ctx.fillRect(x, y, 2, 70);
    const bx = x + 14;

    // 角标行：LV 等级 + 身份标签
    const tw = drawTag(ctx, `LV ${p.level}`, bx, y + 7, { size: 11, mono: true });
    drawText(ctx, '幸存者', bx + tw + 10, y + 7, LABEL);

    // HP 大号数字
    const hpStyle: TextStyle = {
      size: 30,
      weight: 700,
      mono: true,
      align: 'left',
      baseline: 'alphabetic',
      color: crit ? PALETTE.hp : TOKENS.bone,
      shadow: true,
      alpha: crit ? 0.65 + 0.35 * Math.abs(Math.sin(world.time * 5)) : 1,
    };
    const hpText = String(Math.ceil(p.hp));
    drawText(ctx, hpText, bx - 1, y + 46, hpStyle);
    const nw = measureText(ctx, hpText, hpStyle);
    drawText(ctx, `/ ${p.maxHp}`, bx + nw + 6, y + 46, {
      size: 13,
      mono: true,
      align: 'left',
      baseline: 'alphabetic',
      color: TOKENS.boneDim,
      shadow: true,
    });

    // 分段血条：延迟白条在下，警报红在上
    const segW = 9;
    const gap = 2;
    const by = y + 54;
    const bh = 5;
    for (let i = 0; i < HP_SEGMENTS; i++) {
      const sx = bx + i * (segW + gap);
      const lo = i / HP_SEGMENTS;
      const lag = clamp((this.lagHp - lo) * HP_SEGMENTS, 0, 1);
      const cur = clamp((this.displayHp - lo) * HP_SEGMENTS, 0, 1);
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(sx, by, segW, bh);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.24);
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, by + 0.5, segW - 1, bh - 1);
      if (lag > 0) {
        ctx.fillStyle = rgba(TOKENS.bone, 0.75);
        ctx.fillRect(sx, by, segW * lag, bh);
      }
      if (cur > 0) {
        ctx.fillStyle = PALETTE.hp;
        ctx.fillRect(sx, by, segW * cur, bh);
      }
    }

    // 经验数值
    drawText(ctx, 'EXP', bx, by + 17, { ...LABEL, size: 10, spacing: 0.3, color: TOKENS.steel });
    drawText(ctx, `${Math.floor(p.xp)} / ${p.xpToNext}`, bx + 38, by + 17, {
      size: 11,
      mono: true,
      align: 'left',
      color: PALETTE.xp,
      shadow: true,
    });
  }

  /** 武器栏：细线方格 + 几何图标 + 等级刻度 */
  private drawWeapons(ctx: CanvasRenderingContext2D, world: World): void {
    const x0 = PAD + 14;
    const y = WEAPON_ROW_Y;
    const size = WEAPON_SLOT;
    world.weapons.forEach((wpn, i) => {
      const def = WEAPON_DEFS[wpn.id];
      const x = x0 + i * (size + 6);
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(x, y, size, size);
      // 进化武器：金色描边 + 金色满格刻度
      ctx.strokeStyle = wpn.evolved ? PALETTE.gold : rgba(TOKENS.bone, 0.24);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      // 顶部一道武器色短线，表明归属
      ctx.fillStyle = def.color;
      ctx.fillRect(x, y, size, 2);
      drawUpgradeIcon(ctx, wpn.id, x + size / 2, y + size / 2 - 2, 9, def.color);
      for (let l = 0; l < MAX_WEAPON_LEVEL; l++) {
        ctx.fillStyle = wpn.evolved ? PALETTE.gold : l < wpn.level ? TOKENS.bone : rgba(TOKENS.bone, 0.18);
        ctx.fillRect(x + 4 + l * 5.5, y + size - 6, 3, 3);
      }
    });
  }

  /** 被动栏：武器栏下方一行小方格，图标 + 等级刻度（只显示已获得的被动） */
  private drawPassives(ctx: CanvasRenderingContext2D, world: World): void {
    const x0 = PAD + 14;
    const y = PASSIVE_ROW_Y;
    const size = PASSIVE_SLOT;
    let i = 0;
    for (const id of PASSIVE_IDS) {
      const lv = world.player.passiveLevels[id];
      if (lv <= 0) continue;
      const def = PASSIVE_DEFS[id];
      const x = x0 + i++ * (size + 5);
      ctx.fillStyle = rgba(TOKENS.ink, 0.6);
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.2);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      drawUpgradeIcon(ctx, id, x + size / 2, y + size / 2 - 2, 6.5, def.color);
      for (let l = 0; l < PASSIVE_MAX_LEVEL; l++) {
        ctx.fillStyle = l < lv ? def.color : rgba(TOKENS.bone, 0.18);
        ctx.fillRect(x + 3 + l * 4, y + size - 5, 2.5, 2.5);
      }
    }
  }

  /** 计时器下方：事件横幅（触发后 3 秒），之后血月潮持续期间显示剩余时间 */
  private drawEventStatus(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const ev = world.events;
    if (ev.banner) {
      this.drawEventBanner(ctx, ev.banner, w);
    } else if (ev.bloodMoonActive) {
      const label = `血月潮 · ${Math.ceil(ev.bloodMoonLeft)}s`;
      // 与 drawTag 内部同样的宽度算法，用于居中
      const tw = measureText(ctx, label, { size: 11, weight: 800, spacing: 0.06 }) + 11;
      drawTag(ctx, label, w / 2 - tw / 2, EVENT_BANNER_Y, { size: 11, bg: BLOOD_MOON_COLOR, color: TOKENS.bone, alpha: 0.9 });
    }
  }

  /** 事件横幅：彩色角标 + 字距标题 + 说明，上下细线，淡入淡出 */
  private drawEventBanner(ctx: CanvasRenderingContext2D, b: EventBanner, w: number): void {
    const alpha = Math.min(clamp(b.time / 0.2, 0, 1), clamp((b.duration - b.time) / 0.4, 0, 1));
    // 入场时字距由宽收紧
    const spacing = 0.2 + 0.3 * (1 - clamp(b.time / 0.3, 0, 1));
    const titleStyle: TextStyle = { size: 22, weight: 800, spacing, color: b.color, alpha, shadow: true };
    const subStyle: TextStyle = { size: 12, weight: 500, spacing: 0.08, color: TOKENS.bone, alpha, shadow: true };
    const y = EVENT_BANNER_Y + 6;
    drawText(ctx, b.title, w / 2, y, titleStyle);
    drawText(ctx, b.sub, w / 2, y + 24, subStyle);
    const rw = Math.max(measureText(ctx, b.title, titleStyle), measureText(ctx, b.sub, subStyle)) + 32;
    drawRule(ctx, w / 2 - rw / 2, y - 18, rw, b.color, alpha);
    drawRule(ctx, w / 2 - rw / 2, y + 38, rw, b.color, alpha);
  }

  /** 顶部中央：波次角标 + 等宽计时 */
  private drawTimer(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const wave = Math.max(0, world.spawner.wave) + 1;
    const next = world.spawner.nextBoss;
    const toBoss = next ? next.time - world.time : 0;
    const bossSoon = next !== null && toBoss > 0 && toBoss <= 30 && !world.boss;

    const tagText = `W${String(wave).padStart(2, '0')}`;
    const label = bossSoon && next ? `${next.name} ${Math.ceil(toBoss)} 秒后抵达` : '存活时间';
    const labelStyle: TextStyle = { ...LABEL, color: bossSoon ? PALETTE.boss : LABEL.color };
    const tagW = measureText(ctx, tagText, { size: 11, weight: 800, spacing: 0.06, mono: true }) + 11;
    const lw = measureText(ctx, label, labelStyle);
    const left = w / 2 - (tagW + 10 + lw) / 2;
    drawTag(ctx, tagText, left, 22, { size: 11, mono: true, bg: bossSoon ? PALETTE.boss : TOKENS.signal });
    drawText(ctx, label, left + tagW + 10, 22, labelStyle);

    drawText(ctx, formatTime(world.time), w / 2, 52, {
      size: 30,
      weight: 600,
      mono: true,
      spacing: 0.04,
      color: TOKENS.bone,
      shadow: true,
    });
  }

  /** 右上角：击杀角标 + 等宽计数 */
  private drawKills(ctx: CanvasRenderingContext2D, world: World, w: number): void {
    const right = w - PAD;
    const tagW = drawTag(ctx, '击杀', right, 22, { size: 11, bg: TOKENS.bone, align: 'right' });
    drawText(ctx, 'KILLS', right - tagW - 10, 22, { ...LABEL, align: 'right', color: TOKENS.steel });
    drawText(ctx, world.kills.toLocaleString('en-US'), right, 52, {
      size: 30,
      weight: 600,
      mono: true,
      align: 'right',
      color: TOKENS.bone,
      shadow: true,
    });
    drawRule(ctx, right - 72, 72, 72, TOKENS.signal);
  }

  /** 屏幕外宝箱 / 已落地补给箱的方位标记（参考 .h-wm：描边菱形 + 指向刻线） */
  private drawChestPointers(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const cam = world.camera;
    const crate = world.events.crate;
    const targets: readonly { x: number; y: number }[] =
      crate && crate.warn <= 0 ? [...world.chests, crate] : world.chests;
    for (const c of targets) {
      const sx = c.x - cam.x + w / 2;
      const sy = c.y - cam.y + h / 2;
      if (sx > 0 && sx < w && sy > 0 && sy < h) continue;
      const a = Math.atan2(sy - h / 2, sx - w / 2);
      const margin = 40;
      const px = clamp(sx, margin, w - margin);
      const py = clamp(sy, margin + 100, h - margin);
      const dist = Math.round(Math.hypot(c.x - world.player.x, c.y - world.player.y) / 10);
      ctx.save();
      ctx.translate(px, py);
      ctx.save();
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = rgba(TOKENS.ink, 0.5);
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
      ctx.rotate(a);
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(12, -4);
      ctx.lineTo(12, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      drawText(ctx, `${dist}m`, px, py + 17, { size: 10, mono: true, color: TOKENS.bone, shadow: true });
    }
  }

  /** 底部 Boss 血条：警报红角标 + 字距名称 + 细条 + 百分比 */
  private drawBossBar(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const boss = world.boss;
    if (!boss) return;
    const ratio = clamp(boss.hp / boss.maxHp, 0, 1);
    const bw = Math.min(560, w - 80);
    const x = Math.round((w - bw) / 2);
    const y = h - 34;
    const tw = drawTag(ctx, 'BOSS', x, y - 14, { size: 10, bg: PALETTE.boss, mono: true });
    drawText(ctx, boss.def.name, x + tw + 10, y - 14, { ...LABEL, size: 12, spacing: 0.34, color: TOKENS.bone });
    drawText(ctx, `${Math.ceil(ratio * 100)}%`, x + bw, y - 14, { size: 11, mono: true, align: 'right', color: PALETTE.boss, shadow: true });
    ctx.fillStyle = rgba(TOKENS.ink, 0.7);
    ctx.fillRect(x, y, bw, 6);
    ctx.fillStyle = boss.flash > 0 ? TOKENS.bone : PALETTE.boss;
    ctx.fillRect(x, y, bw * ratio, 6);
    ctx.strokeStyle = rgba(TOKENS.bone, 0.24);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, 5);
    // 25% 刻度
    ctx.fillStyle = rgba(TOKENS.ink, 0.9);
    for (let i = 1; i < 4; i++) ctx.fillRect(x + Math.round((bw * i) / 4), y, 1, 6);
  }

  /**
   * 无线电呼叫字幕（参考 .comms）：琥珀色呼叫方标签 + 底板上的骨白正文，正文逐字打出。
   * 带 warn 的重大事件额外在上方显示一条警报横幅（参考 .h-warn）。
   */
  private drawRadio(ctx: CanvasRenderingContext2D, b: Banner, w: number, h: number): void {
    const t = b.time;
    const alpha = Math.min(clamp(t / 0.25, 0, 1), clamp((b.duration - t) / 0.5, 0, 1));
    if (b.warn) this.drawWarn(ctx, b.warn, b.color, t, w, h);

    const cy = h * 0.78;
    // 呼叫方：信号格 + 字距标签
    const whoStyle: TextStyle = { size: 11, weight: 600, spacing: 0.34, color: b.color, shadow: true, alpha };
    const whoW = measureText(ctx, b.who, whoStyle);
    const iconW = 14;
    const left = w / 2 - (whoW + iconW + 8) / 2;
    this.drawSignalBars(ctx, left, cy - 30, b.color, t, alpha);
    drawText(ctx, b.who, left + iconW + 8, cy - 30, { ...whoStyle, align: 'left' });

    // 正文：逐字显示，打字中末尾带闪烁光标
    const chars = Array.from(b.line);
    const shown = clamp(Math.floor((t - TYPE_DELAY) * TYPE_CPS), 0, chars.length);
    const typing = shown < chars.length;
    const text = chars.slice(0, shown).join('');
    const bodyStyle: TextStyle = { size: 18, weight: 500, spacing: 0.02, align: 'left', color: TOKENS.bone, alpha };
    const fullW = Math.min(measureText(ctx, b.line, bodyStyle), w - 40);
    const tw = measureText(ctx, text, bodyStyle);
    const bx = Math.round(w / 2 - fullW / 2);
    // 底板按完整句宽度预留，避免逐字时左右抖动
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = rgba(TOKENS.ink, 0.6);
    ctx.fillRect(bx - 10, cy - 15, fullW + 20, 30);
    ctx.fillStyle = b.color;
    ctx.fillRect(bx - 10, cy - 15, 2, 30);
    ctx.restore();
    if (text) drawText(ctx, text, bx, cy + 1, bodyStyle);
    if (typing || Math.floor(t * 2.5) % 2 === 0) {
      ctx.save();
      ctx.globalAlpha = alpha * (typing ? 1 : 0.6);
      ctx.fillStyle = b.color;
      ctx.fillRect(bx + tw + 3, cy - 8, 8, 16);
      ctx.restore();
    }
  }

  /** 呼叫方标签前的信号格：通话中逐格跳动 */
  private drawSignalBars(ctx: CanvasRenderingContext2D, x: number, cy: number, color: string, t: number, alpha: number): void {
    const lit = 1 + (Math.floor(t * 8) % 3);
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const bh = 4 + i * 3;
      ctx.globalAlpha = alpha * (i < lit ? 1 : 0.25);
      ctx.fillStyle = color;
      ctx.fillRect(x + i * 5, cy + 5 - bh, 3, bh);
    }
    ctx.restore();
  }

  /** 警报横幅：字距由宽收紧入场 → 短暂闪烁 → 停留 → 淡出，上下各一道细线 */
  private drawWarn(ctx: CanvasRenderingContext2D, text: string, color: string, t: number, w: number, h: number): void {
    if (t >= WARN_DURATION) return;
    const k = t / WARN_DURATION;
    let alpha = 1;
    if (k < 0.08) alpha = k / 0.08;
    else if (k < 0.14) alpha = 0.35;
    else if (k > 0.82) alpha = 1 - (k - 0.82) / 0.18;
    const spacing = k < 0.08 ? 0.5 - (k / 0.08) * 0.26 : 0.24;
    const size = clamp(w * 0.036, 20, 38);
    const style: TextStyle = { size, weight: 700, spacing, color, alpha, shadow: true };
    const tw = measureText(ctx, text, style);
    const y = h * 0.21;
    drawText(ctx, text, w / 2, y, style);
    drawRule(ctx, w / 2 - tw / 2 - 12, y - size * 0.5 - 10, tw + 24, color, alpha);
    drawRule(ctx, w / 2 - tw / 2 - 12, y + size * 0.5 + 9, tw + 24, color, alpha);
  }

  /** 低血量时屏幕边缘警报红脉动 */
  private drawLowHpVignette(ctx: CanvasRenderingContext2D, w: number, h: number, ratio: number, time: number): void {
    if (ratio > 0.35) return;
    const intensity = (1 - ratio / 0.35) * (0.5 + 0.5 * Math.sin(time * 6));
    const r = Math.hypot(w, h) / 2;
    const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.5, w / 2, h / 2, r);
    grad.addColorStop(0, rgba(PALETTE.hp, 0));
    grad.addColorStop(1, rgba(PALETTE.hp, 0.3 * intensity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  reset(): void {
    this.displayHp = 1;
    this.lagHp = 1;
  }
}
