import { mix } from './color';

/**
 * 投射物外观表（v1.0.8）：决定「一把武器的子弹长什么样」。
 *
 * 背景：v1.0.7 及之前所有玩家投射物都画成「彩色光晕 + 白色拖尾 + 白芯」，叠在深色地面上
 * 远看全是一样的小白点，不同的武器看不出区别（子涵 2026-12-09 反馈）。
 * 现在：每把武器的子弹性状 / 主体颜色 / 拖尾样式 / 尺寸由这张表决定，并在飞行中带旋转、拉伸、闪烁。
 *
 * 配色规则：
 *  - 有元素修饰的武器（灼烧/冰缓/连锁/生命偷取/处决）优先用元素色；
 *  - 没有元素修饰的武器按原型配色；
 *  - 影印弹/分裂弹（PassiveHooks 复制出来的子弹）保持源弹颜色，避免一屏同色。
 */

/** 子弹性状 */
export type BulletShape = 'spark' | 'needle' | 'dart' | 'shard' | 'ring' | 'blob' | 'star' | 'leaf';

/** 拖尾样式 */
export type BulletTail = 'none' | 'streak' | 'sparkle' | 'smoke' | 'spiral';

/** 一把武器的子弹外观（全部可选；缺省时按 archetype + 修饰推导） */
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
}

/** 每种弹体类别的默认拖尾 / 拉伸 / 自转 */
const SHAPE_DEFAULTS: Readonly<Record<BulletShape, Pick<BulletVisual, 'tail' | 'tailLen' | 'stretch' | 'spin'>>> = {
  spark: { tail: 'sparkle', tailLen: 48, stretch: 1, spin: 0 },
  needle: { tail: 'streak', tailLen: 64, stretch: 2.6, spin: 0 },
  dart: { tail: 'streak', tailLen: 56, stretch: 1.9, spin: 0 },
  shard: { tail: 'sparkle', tailLen: 44, stretch: 1.5, spin: 9 },
  ring: { tail: 'none', tailLen: 0, stretch: 1, spin: 0 },
  blob: { tail: 'smoke', tailLen: 70, stretch: 1.3, spin: 0 },
  star: { tail: 'sparkle', tailLen: 50, stretch: 1, spin: 5 },
  leaf: { tail: 'spiral', tailLen: 60, stretch: 1.6, spin: 7 },
};

/** 弹体类别推导：只看会发射投射物的原型和元素修饰 */
export function bulletShapeOf(archetype: string, mods: readonly string[]): BulletShape {
  if (mods.includes('chill')) return 'shard';
  if (mods.includes('burn')) return 'blob';
  if (archetype === 'boomerang') return 'leaf';
  if (archetype === 'missile') return 'dart';
  if (archetype === 'bolt') return 'needle';
  return 'spark';
}

/** 元素色：有元素修饰的子弹优先用元素色，同一屏里能按颜色分辨武器 */
export function bulletColorOf(color: string, mods: readonly string[]): string {
  if (mods.includes('chill')) return '#5fb8e8';
  if (mods.includes('burn')) return '#ff7a3c';
  if (mods.includes('lifesteal')) return '#ff5f7a';
  if (mods.includes('execute')) return '#ffe066';
  return color;
}

/** 把武器规格解析成完整外观；未指定时按原型 + 修饰推导 */
export function resolveBulletLook(
  color: string,
  archetype: string,
  mods: readonly string[],
  look?: BulletLook,
): BulletVisual {
  const shape = look?.shape ?? bulletShapeOf(archetype, mods);
  const d = SHAPE_DEFAULTS[shape];
  return {
    color: look?.color ?? bulletColorOf(color, mods),
    core: look?.core ?? mix(look?.color ?? bulletColorOf(color, mods), '#ffffff', 0.3),
    shape,
    tail: look?.tail ?? d.tail,
    tailLen: look?.tailLen ?? d.tailLen,
    stretch: look?.stretch ?? d.stretch,
    spin: look?.spin ?? d.spin,
  };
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
