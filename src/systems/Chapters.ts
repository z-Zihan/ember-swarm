import type { World } from '../game/World';
import { baseWeaponOf } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';
import type { EventBanner } from './Events';
import type { PassiveId } from './Passives';

/**
 * 章节制卡池：每 CHAPTER_DURATION 秒一章，升级池按章节「主推」加权。
 * 只动权重层——主推项权重放大，其余不变，池子永远包含全部合法选项；
 * 军械挑战金卡 / 进化卡 / 恢复卡的判定逻辑不受影响。
 */

/** 每章时长（秒） */
export const CHAPTER_DURATION = 300;
/** 主推武器：已持有时升级卡权重倍率 */
export const FEATURED_UPGRADE_MUL = 3;
/** 主推武器：未持有时作为「新武器」选项的权重倍率 */
export const FEATURED_NEW_MUL = 2;
/** 主推被动：权重倍率（新获得与升级同样生效） */
export const FEATURED_PASSIVE_MUL = 1.5;
/** 章节切换横幅时长（秒，与事件横幅一致） */
const CHAPTER_BANNER_DURATION = 3;

export interface ChapterDef {
  /** 横幅标题用的章节全名 */
  readonly name: string;
  /** 计时器旁的短字 */
  readonly short: string;
  readonly color: string;
  /** 横幅副标题：本章主推内容 */
  readonly sub: string;
  readonly weapons: readonly WeaponId[];
  readonly passives: readonly PassiveId[];
  /** 稀有度小加权：本章军械挑战成功时额外多给的强化金卡次数 */
  readonly armoryBonus: number;
}

/** 章节表：按顺序对应 0~5min / 5~10min / 10min+，最后一章持续到局终 */
export const CHAPTERS: readonly ChapterDef[] = [
  {
    name: '燃烧起始',
    short: '燃烧',
    color: '#ff8a3d',
    sub: '烬火喷射 · 破片榴弹 · 烬灭新星 · 余烬核心 / 冷却晶簇 更常出现',
    weapons: ['flamethrower', 'grenade', 'nova'],
    passives: ['power', 'cooldown'],
    armoryBonus: 0,
  },
  {
    name: '寒霜领域',
    short: '寒霜',
    color: '#8fd8ff',
    sub: '霜牙 · 荆棘领域 · 烬狼 · 甲壳 / 再生苔 更常出现',
    weapons: ['frost', 'thorns', 'wolf'],
    passives: ['armor', 'regen'],
    armoryBonus: 0,
  },
  {
    name: '风暴终局',
    short: '风暴',
    color: '#ffd36a',
    sub: '余烬飞弹 · 环绕刃 · 回旋镖 更常出现 · 军械挑战金卡 +1',
    weapons: ['missile', 'orbit', 'boomerang'],
    // 进化线所需被动：箭雨风暴 ← 余烬核心，剑刃风暴 ← 疾风之靴
    passives: ['power', 'swiftboots'],
    armoryBonus: 1,
  },
];

/** 某时刻所在章节的下标（0 起算） */
export function chapterIndexAt(time: number): number {
  return Math.min(CHAPTERS.length - 1, Math.floor(time / CHAPTER_DURATION));
}

/** 主推武器判定：进化形态按其基础武器归属 */
export function isFeaturedWeapon(chapter: ChapterDef, id: WeaponId): boolean {
  return chapter.weapons.includes(baseWeaponOf(id));
}

/**
 * 章节进度：每帧按游戏时间推进，跨章时弹出 HUD 横幅。
 * 横幅独立于 EventDirector（复用同一样式），不占事件轮换、也不会被事件横幅覆盖掉数据。
 */
export class ChapterTracker {
  index = -1;
  banner: EventBanner | null = null;
  /** v1.1.0 关卡主推（设置后章节横幅不再换主推，整局用关卡的） */
  override: ChapterDef | null = null;

  get current(): ChapterDef {
    if (this.override) return this.override;
    return CHAPTERS[Math.max(0, this.index)] ?? (CHAPTERS[0] as ChapterDef);
  }

  update(dt: number, world: World): void {
    if (this.banner) {
      this.banner.time += dt;
      if (this.banner.time >= this.banner.duration) this.banner = null;
    }
    const index = chapterIndexAt(world.time);
    if (index === this.index) return;
    this.index = index;
    const c = this.current;
    this.banner = {
      // v1.1.0 关卡模式：不按时间切章，横幅在开局播报一次「第 N 关 · 关卡名 · 难度」
      title: this.override ? `第 ${(world.levelIndex ?? 0) + 1} 关 · ${c.name}${world.difficultyTier ? ` · ${['', '困难', '噩梦'][world.difficultyTier]}` : ''}` : `第 ${index + 1} 章 · ${c.name}`,
      sub: c.sub,
      color: c.color,
      time: 0,
      duration: CHAPTER_BANNER_DURATION,
    };
    if (index > 0) world.audio.play('levelup');
  }
}
