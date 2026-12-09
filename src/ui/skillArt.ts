import { loadImage } from '../render/assets';
import { CHARACTERS } from '../systems/Characters';

/**
 * 角色主动技能图标（v1.3.x）：public/skills/<角色 id>.webp，与 public/weapons 的专属武器图同一规格
 * （128×128 透明底 WebP，白底生成后抠透明）。HUD 技能按钮与选角页详情面板的「技能」一行使用；
 * 图片没有加载好时 drawSkillArt 返回 false，调用处回落到原有画法。
 */
const base = import.meta.env.BASE_URL;

/** 角色 id → 图片路径 */
export const SKILL_ART: Readonly<Record<string, string>> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, `${base}skills/${c.id}.webp`]),
);

/**
 * 画某个角色的主动技能图标，中心在 (x, y)、半径 r。返回 false = 该角色没有图，或图片还没解码完成。
 */
export function drawSkillArt(ctx: CanvasRenderingContext2D, characterId: string, x: number, y: number, r: number): boolean {
  const src = SKILL_ART[characterId];
  if (!src) return false;
  const img = loadImage(src);
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  return true;
}
