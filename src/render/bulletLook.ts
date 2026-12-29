import { mix } from './color';

/**
 * 投射物外观表（v1.0.8）：决定「一把武器的子弹长什么样」。
 *
 * 背景：v1.0.7 及之前所有玩家投射物都画成「彩色光晕 + 白色拖尾 + 白芯」，叠在深色地面上
 * 远看全是一样的小白点，不同的武器看不出区别（子涵 2026-12-09 反馈）。
 * 现在：每把武器的子弹性状 / 主体颜色 / 拖尾样式 / 尺寸由这张表决定，并在飞行中带旋转、拉伸、闪烁。
 *
 * v1.2.0（子涵：「装备了 3 把武器射出的子弹是一样的」）：外观由「原型 + 修饰 + 武器 id」三者决定——
 *  - 形状：按原型定（针 / 珠 / 镖 / 刃 / 盘），元素修饰再改形状（灼烧成火团、冰缓成冰晶）；
 *  - 颜色：每个原型一个主色（BULLET_HUE），再按武器 id 哈希在 ±15° 色相内偏移，同原型的两把武器也不会撞色；
 *    修饰再染色（灼烧偏橙红、冰缓偏冰蓝、生命偷取偏红）；
 *  - 穿透修饰：弹体更细长；拖尾长度与大小也随 id 哈希微调，拉开同原型武器之间的辨识度。
 *  - 影印弹/分裂弹（PassiveHooks 复制出来的子弹）沿用源弹外观。
 */

/** 子弹性状：针 needle / 珠 spark / 镖 dart / 刃 leaf / 盘 disc / 环 ring，另有火团 blob、冰晶 shard、星 star */
export type BulletShape = 'spark' | 'needle' | 'dart' | 'shard' | 'ring' | 'blob' | 'star' | 'leaf' | 'disc';

/** 拖尾样式 */
export type BulletTail = 'none' | 'streak' | 'sparkle' | 'smoke' | 'spiral';

/** 一把武器的子弹外观（全部可选；缺省时按 archetype + 修饰 + id 推导） */
export interface BulletLook {
  /** 主色（弹体主色，通常 == 武器色） */
  readonly color?: string;
  /** 芯/高光色（缺省取主色向白色混合 45%） */
  readonly core?: string;
  /** 弹体形状 */
  readonly shape?: BulletShape;
  /** 拖尾样式 */
  readonly tail?: BulletTail;
  /** 拖尾长度（世界单位） */
  readonly tailLen?: number;
  /** 弹体在飞行方向上的拉伸倍率（>1 更像针） */
  readonly stretch?: number;
  /** 自转速度（弧度/秒） */
  readonly spin?: number;
}

/** 投射物外观的完整内部表示（由 resolveBulletLook 派生） */
export interface BulletVisual {
  readonly color: string;
  /** 芯/高光色：由主色向白色混合得到，替代原来所有子弹通用的白芯 */
  readonly core: string;
  readonly shape: BulletShape;
  readonly tail: BulletTail;
  readonly tailLen: number;
  readonly stretch: number;
  readonly spin: number;
  /** 弹体绘制倍率（碰撞半径不变）：不同原型 / 不同武器的子弹大小不同 */
  readonly size: number;
}

/** 每种弹体类别的默认拖尾 / 拉伸 / 自转 / 大小 */
const SHAPE_DEFAULTS: Readonly<Record<BulletShape, Pick<BulletVisual, 'tail' | 'tailLen' | 'stretch' | 'spin' | 'size'>>> = {
  spark: { tail: 'sparkle', tailLen: 40, stretch: 1, spin: 0, size: 1.2 },
  needle: { tail: 'streak', tailLen: 92, stretch: 2.6, spin: 0, size: 1.15 },
  dart: { tail: 'streak', tailLen: 74, stretch: 1.9, spin: 0, size: 1.4 },
  shard: { tail: 'sparkle', tailLen: 48, stretch: 1.5, spin: 9, size: 1.15 },
  ring: { tail: 'none', tailLen: 0, stretch: 1, spin: 0, size: 1 },
  blob: { tail: 'smoke', tailLen: 74, stretch: 1.3, spin: 0, size: 1.25 },
  star: { tail: 'sparkle', tailLen: 50, stretch: 1, spin: 5, size: 1.25 },
  leaf: { tail: 'spiral', tailLen: 64, stretch: 1.6, spin: 7, size: 1.2 },
  disc: { tail: 'streak', tailLen: 40, stretch: 1, spin: 14, size: 1.5 },
};

/**
 * 每个原型一个主色相（度）。会发射投射物的原型之间拉开色相：直线弹青、追踪弹琥珀、环弹品红、回旋镖绿、炮台黄绿；
 * 不发射投射物的原型沿用武器目录的色相，保持同一套观感。
 */
const BULLET_HUE: Readonly<Record<string, number>> = {
  bolt: 175,
  missile: 35,
  orbit: 190,
  nova: 0,
  chain: 268,
  beam: 12,
  zone: 95,
  lob: 48,
  boomerang: 140,
  summon: 300,
  turret: 68,
  aura: 215,
  burst: 320,
};

/** 按 id 哈希的色相偏移上限（度）：同原型两把武器最多相差 30° */
const HUE_JITTER = 15;

/** FNV-1a：把武器 id 映射到 [0, 1)；salt 区分「色相 / 大小 / 拖尾」三条互不相关的随机序列 */
function hash01(id: string, salt: number): number {
  let h = (2166136261 ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10007) / 10007;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((((h % 360) + 360) % 360) / 360) * 12;
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  const a = ss * Math.min(ll, 1 - ll);
  const k0 = hh % 12;
  const k8 = (hh + 8) % 12;
  const k4 = (hh + 4) % 12;
  const r = Math.round((ll - a * Math.max(-1, Math.min(k0 - 3, 9 - k0, 1))) * 255);
  const g = Math.round((ll - a * Math.max(-1, Math.min(k8 - 3, 9 - k8, 1))) * 255);
  const b = Math.round((ll - a * Math.max(-1, Math.min(k4 - 3, 9 - k4, 1))) * 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** 弹体类别推导：先看元素修饰（改形状），再看原型 */
export function bulletShapeOf(archetype: string, mods: readonly string[]): BulletShape {
  if (mods.includes('chill')) return 'shard';
  if (mods.includes('burn')) return 'blob';
  if (archetype === 'boomerang') return 'leaf';
  if (archetype === 'missile') return 'dart';
  if (archetype === 'bolt') return 'needle';
  if (archetype === 'burst') return 'disc';
  return 'spark';
}

/** 元素染色的目标色相（度）与强度：把弹体/特效直接定到高辨识度元素主色，避免青→橙或绿→冰途经脏色 */
const TINT_HUE: Readonly<Record<string, readonly [number, number]>> = {
  burn: [18, 1],
  chill: [202, 1],
  lifesteal: [350, 1],
  execute: [46, 0.45],
};

/** 把色相 h 朝 target 转 strength（沿色环上较短的一段） */
function turnHue(h: number, target: number, strength: number): number {
  let d = ((target - h) % 360 + 540) % 360 - 180;
  return (h + d * strength + 360) % 360;
}

const BULLET_COLOR_CACHE_MAX = 256;
const bulletColorCache = new Map<string, string>();

/**
 * 弹体颜色：原型主色 + 武器 id 哈希 ±15° 色相；饱和度 / 亮度沿用武器自己的颜色（稀有度越高越鲜艳），
 * 但钳在深色地面上看得清的范围内。没有原型主色的未知原型直接用武器色。
 */
export function bulletColorOf(color: string, mods: readonly string[], archetype = '', id = ''): string {
  const ck = mods.length ? `${color}|${archetype}|${id}|${mods.join(',')}` : `${color}|${archetype}|${id}`;
  const hit = bulletColorCache.get(ck);
  if (hit !== undefined) return hit;
  const baseHue = BULLET_HUE[archetype];
  let out = color;
  if (baseHue !== undefined) {
    const own = hexToHsl(color);
    const shift = (hash01(id, 1) * 2 - 1) * HUE_JITTER;
    let h = baseHue + shift;
    let s = Math.max(0.55, Math.min(0.95, own.s));
    const l = Math.max(0.58, Math.min(0.72, own.l));
    // 元素修饰染色：灼烧偏橙红、冰缓偏冰蓝、生命偷取偏红（处决只轻微偏金）。
    // 第一个元素修饰直接把色相定到元素色（否则青色转到橙会经过黄绿、琥珀转到冰蓝会经过绿色，反而不像元素色），
    // 后续元素修饰再朝自己的色相偏转。
    let elemental = false;
    for (const m of mods) {
      const t = TINT_HUE[m];
      if (!t) continue;
      h = elemental ? turnHue(h, t[0], t[1]) : turnHue(h, t[0], t[1] >= 0.5 ? 1 : t[1]);
      elemental = true;
      if (m === 'burn') s = Math.max(s, 0.9);
      else if (m === 'chill') s = Math.max(s, 0.86);
      else if (m === 'lifesteal') s = Math.max(s, 0.86);
      else s = Math.max(s, 0.72);
    }
    out = hslToHex(h, s, l);
  } else {
    // 未知原型：退回混色
    if (mods.includes('burn')) out = mix(out, '#ff7a3c', 0.5);
    if (mods.includes('chill')) out = mix(out, '#6cc4f0', 0.55);
    if (mods.includes('lifesteal')) out = mix(out, '#ff4f6a', 0.5);
    if (mods.includes('execute')) out = mix(out, '#ffe066', 0.25);
  }
  if (bulletColorCache.size >= BULLET_COLOR_CACHE_MAX) {
    const oldest = bulletColorCache.keys().next().value;
    if (oldest !== undefined) bulletColorCache.delete(oldest);
  }
  bulletColorCache.set(ck, out);
  return out;
}

/** 把武器规格解析成完整外观；未指定时按原型 + 修饰 + 武器 id 推导 */
export function resolveBulletLook(
  color: string,
  archetype: string,
  mods: readonly string[],
  look?: BulletLook,
  id = '',
): BulletVisual {
  const shape = look?.shape ?? bulletShapeOf(archetype, mods);
  const d = SHAPE_DEFAULTS[shape];
  const main = look?.color ?? bulletColorOf(color, mods, archetype, id);
  // 穿透：弹体更细长；其余按 id 哈希在 ±10% / ±15% 内微调大小与拖尾
  const pierce = mods.includes('pierce');
  return {
    color: main,
    core: look?.core ?? mix(main, '#ffffff', 0.3),
    shape,
    tail: look?.tail ?? d.tail,
    tailLen: (look?.tailLen ?? d.tailLen) * (pierce ? 1.25 : 0.85 + 0.3 * hash01(id, 3)),
    stretch: (look?.stretch ?? d.stretch) * (pierce ? 1.4 : 1),
    spin: look?.spin ?? d.spin,
    size: (d.size ?? 1) * (pierce ? 0.85 : 0.92 + 0.16 * hash01(id, 2)),
  };
}

/** 技能弹/炮台弹/镜面反击弹的轻量缓存外观表，消除战场中无样式的退化纯色小球 */
const skillVisualCache = new Map<string, BulletVisual>();
export function skillBulletVisual(color: string, shape: BulletShape = 'dart', tail?: BulletTail): BulletVisual {
  const k = `${color}|${shape}|${tail ?? ''}`;
  let v = skillVisualCache.get(k);
  if (!v) {
    const base = SHAPE_DEFAULTS[shape];
    v = {
      color,
      core: mix(color, '#ffffff', 0.48),
      shape,
      tail: tail ?? base.tail,
      tailLen: base.tailLen,
      stretch: base.stretch,
      spin: base.spin,
      size: base.size,
    };
    if (skillVisualCache.size < 128) skillVisualCache.set(k, v);
  }
  return v;
}

/** 弹体的立体着色色：暗边 / 受光面（由主色派生，带缓存） */
export interface BulletShade { readonly dark: string; readonly light: string }
const shadeCache = new Map<string, BulletShade>();
export function bulletShade(hex: string): BulletShade {
  let s = shadeCache.get(hex);
  if (!s) {
    s = { dark: mix(hex, '#000000', 0.55), light: mix(hex, '#ffffff', 0.55) };
    shadeCache.set(hex, s);
  }
  return s;
}
