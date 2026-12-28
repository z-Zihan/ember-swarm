/**
 * 武器目录 v1.2 扩容（+400 把，子涵 2026-12-09：「武器种类还是太少，来来回回就那么几个」）。
 *
 * 两批数据，同一套引擎（GenericWeapon）与预算（balance.statsFromBudget）：
 *  - CODEX 批 200 把：Codex 生成的设计稿，行数据原样收录；
 *  - CC 批 200 把：13 个原型全覆盖、6 个流派（含「自由」）数量均衡，手感曲线取自 weapons.ts 同原型的范围。
 * id 接着已有目录往后排：g_<原型>_<序号>，序号 = 已有把数 + 1（Codex 批）→ 再接 CC 批，不与已有 id 冲突。
 * 每把带 pref（流派归属）：升级池里玩家选了该流派时，这张「新武器」卡权重 ×2（见 Upgrades.weaponPrefMul）。
 * v1.3：简介与出处（origin）和 v0.9 的 156 把一样由 buildCatalog 生成（describe.ts）；归不进幕的出处在 registry.ts 汇总时统一补齐。
 */
import { C, CD_DOWN, CNT, CNT_UP, LIN, buildCatalog, type CatalogRow, type CatalogWeapon } from './weapons';
import type { Archetype } from './GenericWeapon';

// ═══════════════════ Codex 批（200 把，设计稿数据原样） ═══════════════════

// ───────────────────────── bolt（直线弹）23 ─────────────────────────
const codex_bolt: CatalogRow[] = [
  { name: '盐壳钉弩', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: ['pierce'], cd: [0.96, 0.88, 0.8, 0.72, 0.64], cnt: [1, 1, 1, 1, 2], size: [300, 320, 340, 360, 380], speed: 560 },
  { name: '灰窑吹箭', archetype: 'bolt', rarity: 'common', pref: 'free', mods: [], cd: [0.78, 0.73, 0.68, 0.63, 0.58], cnt: [1, 1, 1, 1, 1], size: [280, 300, 320, 340, 360], speed: 590 },
  { name: '锈轨签弩', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: ['knock'], cd: [1.12, 1.04, 0.96, 0.88, 0.8], cnt: [1, 1, 1, 2, 2], size: [310, 330, 350, 370, 390], speed: 540 },
  { name: '碎瓷弹弓', archetype: 'bolt', rarity: 'common', pref: 'free', mods: [], cd: [0.92, 0.85, 0.78, 0.71, 0.64], cnt: [1, 1, 2, 2, 2], size: [240, 260, 280, 300, 320], speed: 480, spread: 12 },
  { name: '骨梭袖弩', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: ['pierce'], cd: [0.9, 0.83, 0.76, 0.69, 0.62], cnt: [1, 1, 1, 1, 1], size: [310, 335, 360, 385, 410], speed: 610 },
  { name: '炭笔弹筒', archetype: 'bolt', rarity: 'common', pref: 'free', mods: ['burn'], cd: [1.05, 0.98, 0.91, 0.84, 0.77], cnt: [1, 1, 1, 1, 2], size: [260, 280, 300, 320, 340], speed: 510 },
  { name: '环城哨弓', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: ['pierce'], cd: [0.88, 0.8, 0.72, 0.64, 0.56], cnt: [1, 1, 1, 1, 1], size: [320, 335, 350, 365, 380], speed: 570 }, // v1.7.9 加强：各级固定单发穿透，略缩升级后的冷却，让每箭都重新瞄准并能射到后排。
  { name: '税关封签铳', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['execute'], cd: [1.18, 1.09, 1.0, 0.91, 0.82], cnt: [1, 1, 1, 1, 2], size: [320, 345, 370, 395, 420],
    speed: 620, executeAt: 0.08 },
  { name: '冻瓷长弩', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['chill', 'pierce'], cd: [1.2, 1.1, 1.0, 0.9, 0.8], cnt: [1, 1, 1, 1, 1], size: [360, 380, 400, 420, 440],
    speed: 640 },
  { name: '焦糖黏珠弓', archetype: 'bolt', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [1.06, 0.98, 0.9, 0.82, 0.74], cnt: [1, 1, 1, 2, 2], size: [260, 280, 300, 320, 340], speed: 460 },
  { name: '烬纹对铳', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['burn'], cd: [1.1, 1.02, 0.94, 0.86, 0.78], cnt: [2, 2, 2, 2, 3], size: [280, 300, 320, 340, 360],
    speed: 550, spread: 15 },
  { name: '钟舌弹杆', archetype: 'bolt', rarity: 'uncommon', pref: 'free', mods: ['knock', 'pierce'], cd: [1.3, 1.2, 1.1, 1.0, 0.9], cnt: [1, 1, 1, 2, 2], size: [280, 300, 320, 340, 360], speed: 490 }, // v1.7.9 加强：击退弹加穿透，推开头一只虫后还能打到后排，保留原有重击节奏。
  { name: '琥珀透甲弓', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: [1.02, 0.94, 0.86, 0.78, 0.7], cnt: [1, 1, 1, 2, 2], size: [340, 365, 390, 415, 440], speed: 670 },
  { name: '虫蜕连珠筒', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: [], cd: [0.96, 0.89, 0.82, 0.75, 0.68], cnt: [2, 2, 2, 3, 3], size: [290, 310, 330, 350, 370],
    speed: 530, spread: 10 },
  { name: '盐脊贯城弩', archetype: 'bolt', rarity: 'rare', pref: 'ranged', mods: ['pierce', 'knock'], cd: [1.36, 1.24, 1.12, 1.0, 0.88], cnt: [1, 1, 1, 1, 2], size: [400, 425, 450, 475, 500],
    speed: 700 },
  { name: '霜花筹箭', archetype: 'bolt', rarity: 'rare', pref: 'free', mods: ['chill'], cd: [1.0, 0.92, 0.84, 0.76, 0.68], cnt: [1, 2, 2, 2, 3], size: [285, 305, 325, 345, 365],
    speed: 550, spread: 18 },
  { name: '赤髓吸血弩', archetype: 'bolt', rarity: 'rare', pref: 'ranged', mods: ['lifesteal'], cd: [1.14, 1.05, 0.96, 0.87, 0.78], cnt: [1, 1, 1, 2, 2], size: [320, 345, 370, 395, 420],
    speed: 600, lifesteal: 0.035 },
  { name: '烬邮穿门箭', archetype: 'bolt', rarity: 'rare', pref: 'free', mods: ['pierce', 'burn'], cd: [1.24, 1.14, 1.04, 0.94, 0.84], cnt: [1, 1, 1, 1, 2], size: [350, 375, 400, 425, 450],
    speed: 630 },
  { name: '黑瓷裁印铳', archetype: 'bolt', rarity: 'rare', pref: 'ranged', mods: ['execute'], cd: [1.4, 1.28, 1.16, 1.04, 0.92], cnt: [1, 1, 1, 2, 2], size: [370, 395, 420, 445, 470],
    speed: 690, executeAt: 0.12 },
  { name: '暮钟列阵弓', archetype: 'bolt', rarity: 'epic', pref: 'ranged', mods: ['knock', 'pierce'], cd: [1.48, 1.36, 1.24, 1.12, 1.0], cnt: [2, 2, 3, 3, 4], size: [340, 365, 390, 415, 440],
    speed: 630, spread: 16 },
  { name: '白霜赦令箭', archetype: 'bolt', rarity: 'epic', pref: 'free', mods: ['chill', 'execute'], cd: [1.2, 1.1, 1.0, 0.9, 0.8], cnt: [1, 1, 1, 2, 2], size: [360, 385, 410, 435, 460],
    speed: 650, executeAt: 0.1 },
  { name: '虫皇脊骨弩', archetype: 'bolt', rarity: 'epic', pref: 'ranged', mods: ['lifesteal', 'pierce'], cd: [1.16, 1.07, 0.98, 0.89, 0.8], cnt: [1, 1, 2, 2, 2], size: [380, 405, 430, 455, 480],
    speed: 680, lifesteal: 0.04 },
  { name: '落日贯环长弓', archetype: 'bolt', rarity: 'legendary', pref: 'ranged', mods: ['burn', 'pierce', 'execute'], cd: [1.55, 1.42, 1.29, 1.16, 1.03], cnt: [1, 1, 2, 2, 3], size: [450, 480, 510, 540, 570],
    speed: 760, executeAt: 0.12 },
];

// ───────────────────────── missile（追踪弹）13 ─────────────────────────
const codex_missile: CatalogRow[] = [
  { name: '灰雀寻路箭', archetype: 'missile', rarity: 'common', pref: 'ranged', mods: [], cd: [1.26, 1.17, 1.08, 0.99, 0.9], cnt: [1, 1, 1, 2, 2], size: [300, 320, 340, 360, 380],
    speed: 350, turnRate: 3.6 },
  { name: '骨铃追声丸', archetype: 'missile', rarity: 'common', pref: 'free', mods: ['knock'], cd: [1.46, 1.35, 1.24, 1.13, 1.02], cnt: [1, 1, 1, 1, 2], size: [280, 300, 320, 340, 360],
    speed: 320, turnRate: 4.2 },
  { name: '琥珀逐光针', archetype: 'missile', rarity: 'common', pref: 'ranged', mods: [], cd: [1.16, 1.08, 1.0, 0.92, 0.84], cnt: [1, 1, 1, 1, 2], size: [320, 340, 360, 380, 400],
    speed: 390, turnRate: 3.2 },
  { name: '盐蛾循迹弹', archetype: 'missile', rarity: 'common', pref: 'ranged', mods: [], cd: [1.38, 1.28, 1.18, 1.08, 0.98], cnt: [1, 1, 2, 2, 2], size: [270, 290, 310, 330, 350],
    speed: 300, turnRate: 5.0 },
  { name: '霜尾寻热箭', archetype: 'missile', rarity: 'uncommon', pref: 'ranged', mods: ['chill'], cd: [1.44, 1.33, 1.22, 1.11, 1.0], cnt: [1, 1, 1, 2, 2], size: [320, 345, 370, 395, 420],
    speed: 360, turnRate: 4.4 },
  { name: '焦糖引蚁珠', archetype: 'missile', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [1.68, 1.55, 1.42, 1.29, 1.16], cnt: [1, 1, 2, 2, 3], size: [245, 265, 285, 305, 325],
    speed: 280, turnRate: 5.5 },
  { name: '烬萤索敌弹', archetype: 'missile', rarity: 'uncommon', pref: 'ranged', mods: ['burn'], cd: [1.38, 1.28, 1.18, 1.08, 0.98], cnt: [1, 1, 2, 2, 2], size: [300, 320, 340, 360, 380],
    speed: 340, turnRate: 4.6 },
  { name: '虫角追风镞', archetype: 'missile', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: [1.52, 1.4, 1.28, 1.16, 1.04], cnt: [1, 1, 1, 2, 2], size: [340, 365, 390, 415, 440],
    speed: 400, turnRate: 3.5 },
  { name: '税吏催缴飞签', archetype: 'missile', rarity: 'rare', pref: 'free', mods: ['execute'], cd: [1.76, 1.63, 1.5, 1.37, 1.24], cnt: [1, 1, 2, 2, 2], size: [330, 355, 380, 405, 430],
    speed: 370, turnRate: 5.0, executeAt: 0.11 },
  { name: '血瓷索髓针', archetype: 'missile', rarity: 'rare', pref: 'ranged', mods: ['lifesteal'], cd: [1.48, 1.37, 1.26, 1.15, 1.04], cnt: [1, 1, 2, 2, 3], size: [300, 325, 350, 375, 400],
    speed: 380, turnRate: 4.9, lifesteal: 0.03 },
  { name: '盐燕折巷箭', archetype: 'missile', rarity: 'rare', pref: 'ranged', mods: ['pierce'], cd: [1.56, 1.44, 1.32, 1.2, 1.08], cnt: [1, 2, 2, 2, 3], size: [350, 375, 400, 425, 450],
    speed: 410, turnRate: 6.0 },
  { name: '丧钟循命弹', archetype: 'missile', rarity: 'epic', pref: 'ranged', mods: ['knock', 'execute'], cd: [1.88, 1.74, 1.6, 1.46, 1.32], cnt: [1, 1, 2, 2, 3], size: [380, 405, 430, 455, 480],
    speed: 390, turnRate: 5.6, executeAt: 0.13 },
  { name: '不熄群星追魂箭', archetype: 'missile', rarity: 'legendary', pref: 'ranged', mods: ['burn', 'pierce'], cd: [1.94, 1.8, 1.66, 1.52, 1.38], cnt: [2, 2, 3, 3, 4], size: [400, 430, 460, 490, 520],
    speed: 450, turnRate: 6.4 },
];

// ───────────────────────── orbit（环绕）15 ─────────────────────────
const codex_orbit: CatalogRow[] = [
  { name: '盐碟腰轮', archetype: 'orbit', rarity: 'common', pref: 'melee', mods: [], cd: [1.4, 1.3, 1.2, 1.1, 1.0], cnt: [1, 1, 2, 2, 2], size: [48, 52, 56, 60, 64] },
  { name: '锈钥护身环', archetype: 'orbit', rarity: 'common', pref: 'free', mods: ['knock'], cd: [1.68, 1.56, 1.44, 1.32, 1.2], cnt: [1, 1, 1, 2, 2], size: [45, 50, 55, 60, 65] },
  { name: '虫颚旋刀', archetype: 'orbit', rarity: 'common', pref: 'melee', mods: ['pierce'], cd: [1.5, 1.39, 1.28, 1.17, 1.06], cnt: [1, 1, 1, 2, 2], size: [52, 56, 60, 64, 68] },
  { name: '瓦沿转刃', archetype: 'orbit', rarity: 'common', pref: 'melee', mods: [], cd: [1.36, 1.27, 1.18, 1.09, 1.0], cnt: [1, 1, 2, 2, 3], size: [42, 46, 50, 54, 58] },
  { name: '灰绳绕骨锤', archetype: 'orbit', rarity: 'common', pref: 'melee', mods: ['knock'], cd: [1.8, 1.67, 1.54, 1.41, 1.28], cnt: [1, 1, 1, 1, 2], size: [55, 60, 65, 70, 75] },
  { name: '焦糖绕丝轮', archetype: 'orbit', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [1.7, 1.58, 1.46, 1.34, 1.22], cnt: [1, 1, 2, 2, 2], size: [50, 55, 60, 65, 70] },
  { name: '霜瓷双月轮', archetype: 'orbit', rarity: 'uncommon', pref: 'melee', mods: ['chill'], cd: [1.76, 1.63, 1.5, 1.37, 1.24], cnt: [2, 2, 2, 2, 3], size: [50, 54, 58, 62, 66] },
  { name: '烬铜悬刃', archetype: 'orbit', rarity: 'uncommon', pref: 'melee', mods: ['burn'], cd: [1.58, 1.47, 1.36, 1.25, 1.14], cnt: [1, 1, 2, 2, 3], size: [54, 59, 64, 69, 74] },
  { name: '盐关巡腰锁', archetype: 'orbit', rarity: 'uncommon', pref: 'melee', mods: ['knock'], cd: [1.84, 1.7, 1.56, 1.42, 1.28], cnt: [1, 1, 1, 2, 2], size: [62, 67, 72, 77, 82] },
  { name: '血珀缠身牙', archetype: 'orbit', rarity: 'rare', pref: 'melee', mods: ['lifesteal'], cd: [1.62, 1.5, 1.38, 1.26, 1.14], cnt: [1, 1, 2, 2, 3], size: [52, 57, 62, 67, 72], lifesteal: 0.025 },
  { name: '环城巡更钟摆', archetype: 'orbit', rarity: 'rare', pref: 'free', mods: ['knock'], cd: [2.0, 1.85, 1.7, 1.55, 1.4], cnt: [1, 1, 1, 2, 2], size: [70, 76, 82, 88, 94] },
  { name: '白骨绞盘刃', archetype: 'orbit', rarity: 'rare', pref: 'melee', mods: ['pierce', 'execute'], cd: [1.78, 1.65, 1.52, 1.39, 1.26], cnt: [1, 1, 2, 2, 3], size: [58, 63, 68, 73, 78],
    executeAt: 0.08 },
  { name: '灰冕七缺轮', archetype: 'orbit', rarity: 'epic', pref: 'melee', mods: ['pierce'], cd: [1.96, 1.82, 1.68, 1.54, 1.4], cnt: [2, 2, 3, 3, 4], size: [64, 70, 76, 82, 88] },
  { name: '冰窑环卫钺', archetype: 'orbit', rarity: 'epic', pref: 'melee', mods: ['chill', 'knock'], cd: [1.88, 1.74, 1.6, 1.46, 1.32], cnt: [1, 2, 2, 3, 3], size: [66, 72, 78, 84, 90] },
  { name: '末日晷影环刀', archetype: 'orbit', rarity: 'legendary', pref: 'melee', mods: ['burn', 'execute'], cd: [1.92, 1.78, 1.64, 1.5, 1.36], cnt: [2, 2, 3, 3, 4], size: [72, 79, 86, 93, 100],
    executeAt: 0.12 },
];

// ───────────────────────── nova（脉冲）15 ─────────────────────────
const codex_nova: CatalogRow[] = [
  { name: '灰井踏震靴', archetype: 'nova', rarity: 'common', pref: 'melee', mods: ['knock'], cd: [2.2, 2.0, 1.8, 1.6, 1.4], cnt: [1, 1, 1, 1, 1], size: [90, 105, 120, 135, 150] },
  { name: '空瓷鸣盏', archetype: 'nova', rarity: 'common', pref: 'free', mods: [], cd: [1.95, 1.79, 1.63, 1.47, 1.31], cnt: [1, 1, 1, 1, 1], size: [74, 84, 94, 104, 114] },
  { name: '骨节顿杖', archetype: 'nova', rarity: 'common', pref: 'melee', mods: ['knock'], cd: [2.4, 2.2, 2.0, 1.8, 1.6], cnt: [1, 1, 1, 1, 1], size: [95, 107, 119, 131, 143] },
  { name: '盐砖震盾', archetype: 'nova', rarity: 'common', pref: 'melee', mods: [], cd: [2.06, 1.89, 1.72, 1.55, 1.38], cnt: [1, 1, 1, 1, 1], size: [84, 94, 104, 114, 124] },
  { name: '霜踵裂冰靴', archetype: 'nova', rarity: 'uncommon', pref: 'melee', mods: ['chill'], cd: [2.38, 2.18, 1.98, 1.78, 1.58], cnt: [1, 1, 1, 1, 1], size: [88, 100, 112, 124, 136] },
  { name: '烬袋迸灰扣', archetype: 'nova', rarity: 'uncommon', pref: 'free', mods: ['burn'], cd: [2.28, 2.1, 1.92, 1.74, 1.56], cnt: [1, 1, 1, 1, 1], size: [82, 94, 106, 118, 130] },
  { name: '虫壳裂鸣盾', archetype: 'nova', rarity: 'uncommon', pref: 'melee', mods: ['knock'], cd: [2.52, 2.32, 2.12, 1.92, 1.72], cnt: [1, 1, 1, 1, 2], size: [80, 90, 100, 110, 120] },
  { name: '关门落闩锤', archetype: 'nova', rarity: 'uncommon', pref: 'melee', mods: ['knock'], cd: [2.72, 2.5, 2.28, 2.06, 1.84], cnt: [1, 1, 1, 1, 1], size: [104, 117, 130, 143, 156] },
  { name: '裂纹醒钟', archetype: 'nova', rarity: 'uncommon', pref: 'free', mods: [], cd: [2.3, 2.12, 1.94, 1.76, 1.58], cnt: [1, 1, 1, 2, 2], size: [72, 82, 92, 102, 112] },
  { name: '血髓震腕', archetype: 'nova', rarity: 'rare', pref: 'melee', mods: ['lifesteal'], cd: [2.46, 2.26, 2.06, 1.86, 1.66], cnt: [1, 1, 1, 1, 1], size: [88, 100, 112, 124, 136],
    lifesteal: 0.025 },
  { name: '焦窑崩地槌', archetype: 'nova', rarity: 'rare', pref: 'melee', mods: ['burn', 'knock'], cd: [2.84, 2.62, 2.4, 2.18, 1.96], cnt: [1, 1, 1, 1, 1], size: [110, 124, 138, 152, 166] },
  { name: '琥珀蜕壳响佩', archetype: 'nova', rarity: 'rare', pref: 'free', mods: ['web'], cd: [2.68, 2.47, 2.26, 2.05, 1.84], cnt: [1, 1, 1, 1, 2], size: [82, 94, 106, 118, 130] },
  { name: '环城合闸震戟', archetype: 'nova', rarity: 'epic', pref: 'melee', mods: ['knock', 'execute'], cd: [2.92, 2.69, 2.46, 2.23, 2.0], cnt: [1, 1, 1, 1, 2], size: [98, 112, 126, 140, 154],
    executeAt: 0.09 },
  { name: '霜陵叩地骨杵', archetype: 'nova', rarity: 'epic', pref: 'melee', mods: ['chill', 'knock'], cd: [2.6, 2.4, 2.2, 2.0, 1.8], cnt: [1, 1, 1, 2, 2], size: [94, 107, 120, 133, 146] },
  { name: '万钟齐鸣战靴', archetype: 'nova', rarity: 'legendary', pref: 'melee', mods: ['knock', 'burn'], cd: [3.1, 2.86, 2.62, 2.38, 2.14], cnt: [1, 1, 2, 2, 3], size: [112, 128, 144, 160, 176] },
];

// ───────────────────────── chain（链式）14 ─────────────────────────
const codex_chain: CatalogRow[] = [
  { name: '炭丝跳弧', archetype: 'chain', rarity: 'common', pref: 'element', mods: ['burn'], cd: [1.6, 1.48, 1.36, 1.24, 1.12], cnt: [2, 2, 2, 3, 3], size: [95, 105, 115, 125, 135],
    chainFall: 0.68 },
  { name: '霜盐引电链', archetype: 'chain', rarity: 'common', pref: 'element', mods: ['chill'], cd: [1.74, 1.61, 1.48, 1.35, 1.22], cnt: [2, 2, 2, 2, 3], size: [105, 116, 127, 138, 149],
    chainFall: 0.72 },
  { name: '烬灯接火索', archetype: 'chain', rarity: 'common', pref: 'element', mods: ['burn'], cd: [1.84, 1.7, 1.56, 1.42, 1.28], cnt: [2, 2, 3, 3, 3], size: [90, 100, 110, 120, 130],
    chainFall: 0.74 },
  { name: '冻瓦串铃弧', archetype: 'chain', rarity: 'common', pref: 'element', mods: ['chill'], cd: [1.5, 1.39, 1.28, 1.17, 1.06], cnt: [2, 2, 2, 2, 3], size: [84, 94, 104, 114, 124],
    chainFall: 0.66 },
  { name: '红窑传焰链', archetype: 'chain', rarity: 'uncommon', pref: 'element', mods: ['burn'], cd: [1.92, 1.78, 1.64, 1.5, 1.36], cnt: [2, 2, 3, 3, 4], size: [94, 104, 114, 124, 134],
    chainFall: 0.76 },
  { name: '霜蚕连茧丝', archetype: 'chain', rarity: 'uncommon', pref: 'element', mods: ['chill', 'web'], cd: [2.12, 1.96, 1.8, 1.64, 1.48], cnt: [2, 2, 2, 3, 3], size: [100, 111, 122, 133, 144],
    chainFall: 0.68 },
  { name: '焦糖拔火丝', archetype: 'chain', rarity: 'uncommon', pref: 'element', mods: ['burn', 'web'], cd: [2.04, 1.89, 1.74, 1.59, 1.44], cnt: [2, 2, 3, 3, 3], size: [92, 103, 114, 125, 136],
    chainFall: 0.7 },
  { name: '冰釉渡电索', archetype: 'chain', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: [1.86, 1.72, 1.58, 1.44, 1.3], cnt: [2, 2, 3, 3, 4], size: [105, 117, 129, 141, 153],
    chainFall: 0.73 },
  { name: '灰脉递烬弧', archetype: 'chain', rarity: 'rare', pref: 'element', mods: ['burn', 'lifesteal'], cd: [2.2, 2.04, 1.88, 1.72, 1.56], cnt: [2, 2, 3, 3, 4], size: [96, 107, 118, 129, 140],
    chainFall: 0.75, lifesteal: 0.018 },
  { name: '白钟跨街霜链', archetype: 'chain', rarity: 'rare', pref: 'element', mods: ['chill'], cd: [2.28, 2.11, 1.94, 1.77, 1.6], cnt: [2, 3, 3, 4, 4], size: [120, 134, 148, 162, 176],
    chainFall: 0.72 },
  { name: '琥珀封雷焰索', archetype: 'chain', rarity: 'rare', pref: 'element', mods: ['burn', 'knock'], cd: [2.16, 2.0, 1.84, 1.68, 1.52], cnt: [2, 2, 3, 3, 4], size: [108, 120, 132, 144, 156],
    chainFall: 0.79 },
  { name: '霜契索命弧', archetype: 'chain', rarity: 'rare', pref: 'element', mods: ['chill', 'execute'], cd: [2.24, 2.07, 1.9, 1.73, 1.56], cnt: [2, 2, 3, 3, 4], size: [100, 112, 124, 136, 148],
    chainFall: 0.74, executeAt: 0.08 },
  { name: '环城烽台接焰链', archetype: 'chain', rarity: 'epic', pref: 'element', mods: ['burn'], cd: [2.4, 2.22, 2.04, 1.86, 1.68], cnt: [3, 3, 4, 4, 5], size: [118, 132, 146, 160, 174],
    chainFall: 0.84 },
  { name: '冬至十二响霜弧', archetype: 'chain', rarity: 'legendary', pref: 'element', mods: ['chill', 'knock'], cd: [2.72, 2.52, 2.32, 2.12, 1.92], cnt: [3, 4, 4, 5, 6], size: [122, 136, 150, 164, 178],
    chainFall: 0.88 },
];

// ───────────────────────── beam（锥形持续）14 ─────────────────────────
const codex_beam: CatalogRow[] = [
  { name: '炭眼聚光镜', archetype: 'beam', rarity: 'common', pref: 'element', mods: ['burn'], cd: [1.68, 1.55, 1.42, 1.29, 1.16], cnt: [1, 1, 1, 1, 1], size: [210, 230, 250, 270, 290],
    tick: 0.2, duration: [0.4, 0.44, 0.48, 0.52, 0.56] },
  { name: '冰釉照霜笔', archetype: 'beam', rarity: 'common', pref: 'element', mods: ['chill'], cd: [1.82, 1.68, 1.54, 1.4, 1.26], cnt: [1, 1, 1, 1, 1], size: [220, 240, 260, 280, 300],
    tick: 0.22, duration: [0.44, 0.48, 0.52, 0.56, 0.6] },
  { name: '盐窗取火棱', archetype: 'beam', rarity: 'common', pref: 'element', mods: ['burn'], cd: [2.0, 1.85, 1.7, 1.55, 1.4], cnt: [1, 1, 1, 1, 1], size: [245, 265, 285, 305, 325],
    tick: 0.24, duration: [0.48, 0.52, 0.56, 0.6, 0.64] },
  { name: '霜灯引线芯', archetype: 'beam', rarity: 'common', pref: 'element', mods: ['chill'], cd: [1.55, 1.44, 1.33, 1.22, 1.11], cnt: [1, 1, 1, 1, 1], size: [190, 208, 226, 244, 262],
    tick: 0.18, duration: [0.36, 0.4, 0.44, 0.48, 0.52] },
  { name: '琥珀透焰镜', archetype: 'beam', rarity: 'uncommon', pref: 'element', mods: ['burn', 'pierce'], cd: [2.12, 1.96, 1.8, 1.64, 1.48], cnt: [1, 1, 1, 1, 1], size: [260, 282, 304, 326, 348],
    tick: 0.22, duration: [0.44, 0.5, 0.56, 0.62, 0.68] },
  { name: '冻井投光轮', archetype: 'beam', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: [2.24, 2.07, 1.9, 1.73, 1.56], cnt: [1, 1, 1, 1, 2], size: [215, 235, 255, 275, 295],
    tick: 0.24, duration: [0.48, 0.53, 0.58, 0.63, 0.68] },
  { name: '虫眼分焰灯', archetype: 'beam', rarity: 'uncommon', pref: 'element', mods: ['burn'], cd: [2.36, 2.18, 2.0, 1.82, 1.64], cnt: [2, 2, 2, 2, 2], size: [180, 200, 220, 240, 260],
    spread: 24, tick: 0.25, duration: [0.5, 0.54, 0.58, 0.62, 0.66] },
  { name: '骨白凝霜棱', archetype: 'beam', rarity: 'uncommon', pref: 'element', mods: ['chill', 'pierce'], cd: [2.06, 1.9, 1.74, 1.58, 1.42], cnt: [1, 1, 1, 1, 1], size: [270, 294, 318, 342, 366],
    tick: 0.2, duration: [0.4, 0.46, 0.52, 0.58, 0.64] },
  { name: '赤髓灼线镜', archetype: 'beam', rarity: 'rare', pref: 'element', mods: ['burn', 'lifesteal'], cd: [2.3, 2.13, 1.96, 1.79, 1.62], cnt: [1, 1, 1, 1, 1], size: [245, 268, 291, 314, 337],
    tick: 0.22, duration: [0.55, 0.61, 0.67, 0.73, 0.79], lifesteal: 0.018 },
  { name: '税关验霜灯', archetype: 'beam', rarity: 'rare', pref: 'element', mods: ['chill', 'execute'], cd: [2.4, 2.22, 2.04, 1.86, 1.68], cnt: [1, 1, 1, 1, 2], size: [230, 252, 274, 296, 318],
    tick: 0.24, duration: [0.48, 0.54, 0.6, 0.66, 0.72], executeAt: 0.08 },
  { name: '熔金瓷塔镜', archetype: 'beam', rarity: 'rare', pref: 'element', mods: ['burn', 'pierce'], cd: [2.56, 2.37, 2.18, 1.99, 1.8], cnt: [1, 1, 1, 1, 1], size: [310, 335, 360, 385, 410],
    tick: 0.2, duration: [0.6, 0.66, 0.72, 0.78, 0.84] },
  { name: '环城霜界照壁', archetype: 'beam', rarity: 'epic', pref: 'element', mods: ['chill', 'knock'], cd: [2.72, 2.52, 2.32, 2.12, 1.92], cnt: [1, 1, 2, 2, 2], size: [260, 285, 310, 335, 360],
    spread: 30, tick: 0.24, duration: [0.6, 0.67, 0.74, 0.81, 0.88] },
  { name: '双窑合璧光棱', archetype: 'beam', rarity: 'epic', pref: 'element', mods: ['burn', 'chill'], cd: [2.64, 2.44, 2.24, 2.04, 1.84], cnt: [2, 2, 2, 2, 3], size: [225, 247, 269, 291, 313],
    spread: 18, tick: 0.22, duration: [0.44, 0.5, 0.56, 0.62, 0.68] },
  { name: '永昼烬海灯镜', archetype: 'beam', rarity: 'legendary', pref: 'element', mods: ['burn', 'pierce', 'execute'], cd: [2.96, 2.74, 2.52, 2.3, 2.08], cnt: [1, 1, 1, 2, 2], size: [330, 358, 386, 414, 442],
    tick: 0.2, duration: [0.7, 0.78, 0.86, 0.94, 1.02], executeAt: 0.1 },
];

// ───────────────────────── zone（区域）17 ─────────────────────────
const codex_zone: CatalogRow[] = [
  { name: '盐壳滞足席', archetype: 'zone', rarity: 'common', pref: 'engineer', mods: ['slowzone'], cd: [3.8, 3.52, 3.24, 2.96, 2.68], cnt: [1, 1, 1, 1, 1], size: [48, 53, 58, 63, 68],
    tick: 0.6, duration: [1.8, 2.0, 2.2, 2.4, 2.6] },
  { name: '灰蚕铺丝茧', archetype: 'zone', rarity: 'common', pref: 'summon', mods: ['web'], cd: [4.2, 3.9, 3.6, 3.3, 3.0], cnt: [1, 1, 1, 1, 2], size: [38, 42, 46, 50, 54],
    tick: 0.7, duration: [1.6, 1.8, 2.0, 2.2, 2.4] },
  { name: '烬屑地毡', archetype: 'zone', rarity: 'common', pref: 'engineer', mods: ['burn'], cd: [3.6, 3.34, 3.08, 2.82, 2.56], cnt: [1, 1, 1, 1, 1], size: [42, 47, 52, 57, 62],
    tick: 0.5, duration: [1.5, 1.7, 1.9, 2.1, 2.3] },
  { name: '碎瓷浅坑', archetype: 'zone', rarity: 'common', pref: 'engineer', mods: [], cd: [3.4, 3.16, 2.92, 2.68, 2.44], cnt: [1, 1, 1, 1, 2], size: [36, 40, 44, 48, 52],
    tick: 0.45, duration: [1.35, 1.5, 1.65, 1.8, 1.95] },
  { name: '焦糖洼地', archetype: 'zone', rarity: 'common', pref: 'free', mods: ['slowzone'], cd: [4.0, 3.72, 3.44, 3.16, 2.88], cnt: [1, 1, 1, 1, 1], size: [52, 57, 62, 67, 72],
    tick: 0.7, duration: [1.8, 2.0, 2.2, 2.4, 2.6] },
  { name: '霜瓷漏水槽', archetype: 'zone', rarity: 'uncommon', pref: 'engineer', mods: ['chill', 'slowzone'], cd: [4.4, 4.08, 3.76, 3.44, 3.12], cnt: [1, 1, 1, 1, 1], size: [50, 56, 62, 68, 74],
    tick: 0.65, duration: [1.9, 2.1, 2.3, 2.5, 2.7] },
  { name: '盐蚁伏巢', archetype: 'zone', rarity: 'uncommon', pref: 'summon', mods: ['execute'], cd: [4.48, 4.16, 3.84, 3.52, 3.2], cnt: [1, 1, 1, 1, 2], size: [40, 45, 50, 55, 60],
    tick: 0.55, duration: [1.65, 1.85, 2.05, 2.25, 2.45], executeAt: 0.06 },
  { name: '灰关落网井', archetype: 'zone', rarity: 'uncommon', pref: 'engineer', mods: ['web'], cd: [4.6, 4.26, 3.92, 3.58, 3.24], cnt: [1, 1, 1, 2, 2], size: [38, 43, 48, 53, 58],
    tick: 0.8, duration: [1.6, 1.8, 2.0, 2.2, 2.4] },
  { name: '烬蛹暖床', archetype: 'zone', rarity: 'uncommon', pref: 'summon', mods: ['burn'], cd: [4.24, 3.94, 3.64, 3.34, 3.04], cnt: [1, 1, 1, 1, 2], size: [44, 49, 54, 59, 64],
    tick: 0.5, duration: [1.75, 1.95, 2.15, 2.35, 2.55] },
  { name: '锈泥沉轮坑', archetype: 'zone', rarity: 'uncommon', pref: 'engineer', mods: ['slowzone'], cd: [4.52, 4.2, 3.88, 3.56, 3.24], cnt: [1, 1, 1, 1, 1], size: [58, 64, 70, 76, 82],
    tick: 0.6, duration: [2.1, 2.3, 2.5, 2.7, 2.9] },
  { name: '琥珀凝足渠', archetype: 'zone', rarity: 'rare', pref: 'engineer', mods: ['web', 'slowzone'], cd: [4.96, 4.6, 4.24, 3.88, 3.52], cnt: [1, 1, 1, 1, 2], size: [48, 54, 60, 66, 72],
    tick: 0.7, duration: [2.1, 2.3, 2.5, 2.7, 2.9] },
  { name: '血蛭养骨池', archetype: 'zone', rarity: 'rare', pref: 'summon', mods: ['lifesteal'], cd: [4.84, 4.49, 4.14, 3.79, 3.44], cnt: [1, 1, 1, 1, 1], size: [50, 56, 62, 68, 74],
    tick: 0.6, duration: [1.8, 2.1, 2.4, 2.7, 3.0], lifesteal: 0.016 },
  { name: '赤瓷地暖阵', archetype: 'zone', rarity: 'rare', pref: 'engineer', mods: ['burn'], cd: [4.72, 4.38, 4.04, 3.7, 3.36], cnt: [1, 1, 1, 2, 2], size: [45, 50, 55, 60, 65],
    tick: 0.45, duration: [1.8, 2.0, 2.2, 2.4, 2.6] },
  { name: '霜税封街印', archetype: 'zone', rarity: 'rare', pref: 'engineer', mods: ['chill', 'execute'], cd: [5.04, 4.68, 4.32, 3.96, 3.6], cnt: [1, 1, 1, 1, 1], size: [60, 67, 74, 81, 88],
    tick: 0.7, duration: [2.1, 2.35, 2.6, 2.85, 3.1], executeAt: 0.08 },
  { name: '王蛛织城床', archetype: 'zone', rarity: 'epic', pref: 'summon', mods: ['web', 'execute'], cd: [5.4, 5.02, 4.64, 4.26, 3.88], cnt: [1, 1, 1, 2, 2], size: [54, 60, 66, 72, 78],
    tick: 0.65, duration: [2.0, 2.25, 2.5, 2.75, 3.0], executeAt: 0.09 },
  { name: '环城流火沟', archetype: 'zone', rarity: 'epic', pref: 'engineer', mods: ['burn', 'slowzone'], cd: [5.32, 4.94, 4.56, 4.18, 3.8], cnt: [1, 1, 1, 1, 2], size: [64, 71, 78, 85, 92],
    tick: 0.5, duration: [2.0, 2.25, 2.5, 2.75, 3.0] },
  { name: '末税永封冻土阵', archetype: 'zone', rarity: 'legendary', pref: 'engineer', mods: ['chill', 'slowzone', 'execute'], cd: [5.92, 5.5, 5.08, 4.66, 4.24], cnt: [1, 1, 2, 2, 2], size: [68, 76, 84, 92, 100],
    tick: 0.65, duration: [2.4, 2.7, 3.0, 3.3, 3.6], executeAt: 0.1 },
];

// ───────────────────────── lob（抛掷）13 ─────────────────────────
const codex_lob: CatalogRow[] = [
  { name: '灰陶抛罐', archetype: 'lob', rarity: 'common', pref: 'free', mods: [], cd: [1.9, 1.76, 1.62, 1.48, 1.34], cnt: [1, 1, 1, 1, 2], size: [180, 196, 212, 228, 244], radius: 44 },
  { name: '霜盐掷球', archetype: 'lob', rarity: 'common', pref: 'element', mods: ['chill'], cd: [2.12, 1.96, 1.8, 1.64, 1.48], cnt: [1, 1, 1, 1, 1], size: [190, 208, 226, 244, 262], radius: 54 },
  { name: '骨骰飞掷盒', archetype: 'lob', rarity: 'common', pref: 'free', mods: ['knock'], cd: [2.0, 1.85, 1.7, 1.55, 1.4], cnt: [1, 1, 1, 2, 2], size: [160, 176, 192, 208, 224], radius: 38 },
  { name: '盐砖投袋', archetype: 'lob', rarity: 'common', pref: 'free', mods: ['knock'], cd: [2.32, 2.15, 1.98, 1.81, 1.64], cnt: [1, 1, 1, 1, 1], size: [170, 188, 206, 224, 242], radius: 60 },
  { name: '红窑飞火瓮', archetype: 'lob', rarity: 'uncommon', pref: 'element', mods: ['burn'], cd: [2.44, 2.26, 2.08, 1.9, 1.72], cnt: [1, 1, 1, 1, 2], size: [200, 218, 236, 254, 272], radius: 51 },
  { name: '糖壳黏弹勺', archetype: 'lob', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [2.28, 2.11, 1.94, 1.77, 1.6], cnt: [1, 1, 1, 2, 2], size: [170, 186, 202, 218, 234], radius: 46 },
  { name: '税关抛秤砣', archetype: 'lob', rarity: 'uncommon', pref: 'free', mods: ['knock'], cd: [2.68, 2.48, 2.28, 2.08, 1.88], cnt: [1, 1, 1, 1, 1], size: [210, 230, 250, 270, 290], radius: 66 },
  { name: '冰蜕碎珠瓢', archetype: 'lob', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: [2.48, 2.3, 2.12, 1.94, 1.76], cnt: [2, 2, 2, 2, 3], size: [160, 178, 196, 214, 232], radius: 37 },
  { name: '琥珀埋星罐', archetype: 'lob', rarity: 'rare', pref: 'free', mods: ['web', 'pierce'], cd: [2.7, 2.5, 2.3, 2.1, 1.9], cnt: [1, 1, 1, 2, 2], size: [210, 230, 250, 270, 290],
    radius: 55, splinter: 3 },
  { name: '余烬投烽盏', archetype: 'lob', rarity: 'rare', pref: 'element', mods: ['burn', 'knock'], cd: [2.84, 2.63, 2.42, 2.21, 2.0], cnt: [1, 1, 1, 1, 2], size: [230, 252, 274, 296, 318],
    radius: 64 },
  { name: '枯钟掷响锤', archetype: 'lob', rarity: 'rare', pref: 'free', mods: ['knock', 'execute'], cd: [2.96, 2.74, 2.52, 2.3, 2.08], cnt: [1, 1, 1, 1, 2], size: [200, 220, 240, 260, 280],
    radius: 68, executeAt: 0.08 },
  { name: '霜陵散月瓮', archetype: 'lob', rarity: 'epic', pref: 'element', mods: ['chill', 'pierce'], cd: [3.12, 2.89, 2.66, 2.43, 2.2], cnt: [1, 1, 2, 2, 2], size: [220, 242, 264, 286, 308],
    radius: 57, splinter: 4 },
  { name: '环城抛印斗', archetype: 'lob', rarity: 'epic', pref: 'free', mods: ['knock', 'execute'], cd: [3.28, 3.04, 2.8, 2.56, 2.32], cnt: [1, 1, 1, 2, 2], size: [235, 258, 281, 304, 327],
    radius: 73, executeAt: 0.11 },
];

// ───────────────────────── boomerang（折返）13 ─────────────────────────
const codex_boomerang: CatalogRow[] = [
  { name: '盐壳返手梭', archetype: 'boomerang', rarity: 'common', pref: 'melee', mods: [], cd: [1.44, 1.33, 1.22, 1.11, 1.0], cnt: [1, 1, 1, 1, 2], size: [120, 132, 144, 156, 168], speed: 360 },
  { name: '灰枝回旋镖', archetype: 'boomerang', rarity: 'common', pref: 'free', mods: [], cd: [1.28, 1.19, 1.1, 1.01, 0.92], cnt: [1, 1, 1, 1, 1], size: [130, 143, 156, 169, 182], speed: 390 },
  { name: '骨钩归刃', archetype: 'boomerang', rarity: 'common', pref: 'melee', mods: ['pierce'], cd: [1.6, 1.48, 1.36, 1.24, 1.12], cnt: [1, 1, 1, 1, 1], size: [145, 159, 173, 187, 201],
    speed: 350 },
  { name: '瓷燕折返刀', archetype: 'boomerang', rarity: 'common', pref: 'melee', mods: [], cd: [1.52, 1.41, 1.3, 1.19, 1.08], cnt: [1, 1, 1, 2, 2], size: [112, 124, 136, 148, 160], speed: 380 },
  { name: '锈轴回身斧', archetype: 'boomerang', rarity: 'uncommon', pref: 'melee', mods: ['knock'], cd: [1.92, 1.78, 1.64, 1.5, 1.36], cnt: [1, 1, 1, 1, 2], size: [140, 155, 170, 185, 200],
    speed: 320 },
  { name: '焦糖牵丝飞盘', archetype: 'boomerang', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [1.76, 1.63, 1.5, 1.37, 1.24], cnt: [1, 1, 1, 2, 2], size: [122, 135, 148, 161, 174],
    speed: 340 },
  { name: '烬羽返锋镰', archetype: 'boomerang', rarity: 'uncommon', pref: 'melee', mods: ['burn'], cd: [1.7, 1.57, 1.44, 1.31, 1.18], cnt: [1, 1, 1, 1, 2], size: [145, 160, 175, 190, 205],
    speed: 385 },
  { name: '霜齿回投矛', archetype: 'boomerang', rarity: 'uncommon', pref: 'melee', mods: ['chill'], cd: [1.84, 1.7, 1.56, 1.42, 1.28], cnt: [1, 1, 1, 1, 2], size: [155, 171, 187, 203, 219],
    speed: 400 },
  { name: '琥珀血归牙', archetype: 'boomerang', rarity: 'rare', pref: 'melee', mods: ['lifesteal', 'pierce'], cd: [1.96, 1.81, 1.66, 1.51, 1.36], cnt: [1, 1, 1, 1, 2], size: [148, 164, 180, 196, 212],
    speed: 380, lifesteal: 0.025 },
  { name: '钟楼回摆钺', archetype: 'boomerang', rarity: 'rare', pref: 'melee', mods: ['knock'], cd: [2.16, 2.0, 1.84, 1.68, 1.52], cnt: [1, 1, 1, 2, 2], size: [160, 177, 194, 211, 228], speed: 330 },
  { name: '税关追印返刀', archetype: 'boomerang', rarity: 'rare', pref: 'melee', mods: ['execute'], cd: [1.9, 1.76, 1.62, 1.48, 1.34], cnt: [1, 1, 2, 2, 2], size: [145, 161, 177, 193, 209],
    speed: 410, executeAt: 0.09 },
  { name: '双闸归潮飞镰', archetype: 'boomerang', rarity: 'epic', pref: 'melee', mods: ['pierce', 'knock'], cd: [2.24, 2.07, 1.9, 1.73, 1.56], cnt: [2, 2, 2, 2, 3], size: [165, 183, 201, 219, 237],
    speed: 400, spread: 24 },
  { name: '白夜折月回轮', archetype: 'boomerang', rarity: 'epic', pref: 'melee', mods: ['chill', 'execute'], cd: [2.12, 1.96, 1.8, 1.64, 1.48], cnt: [1, 1, 2, 2, 2], size: [175, 193, 211, 229, 247],
    speed: 425, executeAt: 0.1 },
];

// ───────────────────────── summon（召唤）23 ─────────────────────────
const codex_summon: CatalogRow[] = [
  { name: '灰蹄虫哨', archetype: 'summon', rarity: 'common', pref: 'summon', mods: [], cd: [4.0, 3.62, 3.24, 2.86, 2.48], cnt: [1, 1, 2, 2, 3], size: [50, 53, 56, 59, 62], summonSpeed: 230 },
  { name: '盐背甲虫笼', archetype: 'summon', rarity: 'common', pref: 'summon', mods: ['knock'], cd: [4.32, 3.96, 3.6, 3.24, 2.88], cnt: [1, 1, 1, 2, 2], size: [55, 58, 61, 64, 67], summonSpeed: 195 },
  { name: '瓷脚跳蚤盒', archetype: 'summon', rarity: 'common', pref: 'summon', mods: [], cd: [3.52, 3.22, 2.92, 2.62, 2.32], cnt: [1, 1, 2, 2, 3], size: [37, 40, 43, 46, 49], summonSpeed: 275 },
  { name: '炭头蛾灯', archetype: 'summon', rarity: 'common', pref: 'summon', mods: ['burn'], cd: [4.16, 3.82, 3.48, 3.14, 2.8], cnt: [1, 1, 1, 2, 2], size: [45, 48, 51, 54, 57], summonSpeed: 245 },
  { name: '骨尾鼠铃', archetype: 'summon', rarity: 'common', pref: 'summon', mods: [], cd: [3.72, 3.4, 3.08, 2.76, 2.44], cnt: [1, 1, 2, 2, 2], size: [44, 47, 50, 53, 56], summonSpeed: 265 },
  { name: '霜须蛐笼', archetype: 'summon', rarity: 'common', pref: 'summon', mods: ['chill'], cd: [4.24, 3.89, 3.54, 3.19, 2.84], cnt: [1, 1, 1, 2, 2], size: [43, 46, 49, 52, 55], summonSpeed: 250 },
  { name: '锈足驮虫牌', archetype: 'summon', rarity: 'common', pref: 'summon', mods: ['knock'], cd: [4.56, 4.18, 3.8, 3.42, 3.04], cnt: [1, 1, 1, 1, 2], size: [60, 64, 68, 72, 76], summonSpeed: 180 },
  { name: '焦糖缚足蛛匣', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['web'], cd: [4.48, 4.11, 3.74, 3.37, 3.0], cnt: [1, 1, 2, 2, 2], size: [47, 50, 53, 56, 59],
    summonSpeed: 235 },
  { name: '烬鬃冲锋豕角', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['burn', 'knock'], cd: [5.0, 4.6, 4.2, 3.8, 3.4], cnt: [1, 1, 1, 1, 2], size: [58, 62, 66, 70, 74],
    summonSpeed: 250 },
  { name: '环城巡鸦笛', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['pierce'], cd: [4.2, 3.86, 3.52, 3.18, 2.84], cnt: [1, 1, 1, 2, 3], size: [40, 43, 46, 49, 52],
    summonSpeed: 310 },
  { name: '白瓷幼犀印', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['knock'], cd: [4.88, 4.48, 4.08, 3.68, 3.28], cnt: [1, 1, 1, 2, 2], size: [61, 65, 69, 73, 77],
    summonSpeed: 205 },
  { name: '霜翅双蛾盏', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['chill'], cd: [4.72, 4.34, 3.96, 3.58, 3.2], cnt: [2, 2, 2, 2, 3], size: [38, 41, 44, 47, 50],
    summonSpeed: 260 },
  { name: '盐关猎犬哨', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['execute'], cd: [4.64, 4.26, 3.88, 3.5, 3.12], cnt: [1, 1, 1, 2, 2], size: [48, 52, 56, 60, 64],
    executeAt: 0.07, summonSpeed: 285 },
  { name: '骨针蜂巢盒', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['pierce'], cd: [4.4, 4.04, 3.68, 3.32, 2.96], cnt: [1, 2, 2, 3, 3], size: [36, 39, 42, 45, 48],
    summonSpeed: 295 },
  { name: '血珀髓蛭盅', archetype: 'summon', rarity: 'rare', pref: 'summon', mods: ['lifesteal'], cd: [4.68, 4.3, 3.92, 3.54, 3.16], cnt: [1, 1, 2, 2, 3], size: [45, 49, 53, 57, 61],
    lifesteal: 0.03, summonSpeed: 225 },
  { name: '税印裁首螳笼', archetype: 'summon', rarity: 'rare', pref: 'summon', mods: ['execute', 'pierce'], cd: [5.04, 4.63, 4.22, 3.81, 3.4], cnt: [1, 1, 1, 2, 2], size: [52, 56, 60, 64, 68],
    executeAt: 0.1, summonSpeed: 285 },
  { name: '灰鲸撞钟槌', archetype: 'summon', rarity: 'rare', pref: 'summon', mods: ['knock'], cd: [5.48, 5.04, 4.6, 4.16, 3.72], cnt: [1, 1, 1, 1, 2], size: [74, 79, 84, 89, 94], summonSpeed: 190 },
  { name: '琥珀织冠蛛卵', archetype: 'summon', rarity: 'rare', pref: 'summon', mods: ['web', 'slowzone'], cd: [5.16, 4.74, 4.32, 3.9, 3.48], cnt: [1, 1, 2, 2, 2], size: [50, 54, 58, 62, 66],
    summonSpeed: 240 },
  { name: '红窑逐火蜥笛', archetype: 'summon', rarity: 'rare', pref: 'summon', mods: ['burn', 'pierce'], cd: [4.92, 4.52, 4.12, 3.72, 3.32], cnt: [1, 1, 2, 2, 3], size: [48, 52, 56, 60, 64],
    summonSpeed: 290 },
  { name: '霜陵挽车鹿铃', archetype: 'summon', rarity: 'epic', pref: 'summon', mods: ['chill', 'knock'], cd: [5.6, 5.15, 4.7, 4.25, 3.8], cnt: [1, 1, 2, 2, 2], size: [67, 72, 77, 82, 87],
    summonSpeed: 265 },
  { name: '烬海赤鳐旗', archetype: 'summon', rarity: 'epic', pref: 'summon', mods: ['burn', 'lifesteal'], cd: [5.44, 5.0, 4.56, 4.12, 3.68], cnt: [1, 1, 2, 2, 3], size: [54, 58, 62, 66, 70],
    lifesteal: 0.024, summonSpeed: 280 },
  { name: '白骨开城象印', archetype: 'summon', rarity: 'epic', pref: 'summon', mods: ['knock', 'pierce'], cd: [5.96, 5.48, 5.0, 4.52, 4.04], cnt: [1, 1, 1, 2, 2], size: [80, 86, 92, 98, 104],
    summonSpeed: 215 },
  { name: '万蜕虫后出巡辇', archetype: 'summon', rarity: 'legendary', pref: 'summon', mods: ['web', 'execute', 'pierce'], cd: [6.2, 5.7, 5.2, 4.7, 4.2], cnt: [1, 2, 2, 3, 3], size: [64, 70, 76, 82, 88],
    executeAt: 0.12, summonSpeed: 275 },
];

// ───────────────────────── turret（炮台）17 ─────────────────────────
const codex_turret: CatalogRow[] = [
  { name: '锈棚守门弩台', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: [], cd: [6.0, 5.5, 5.0, 4.5, 4.0], cnt: [1, 1, 1, 2, 2], size: [210, 220, 230, 240, 250],
    tick: 0.9, duration: [2.7, 2.9, 3.1, 3.3, 3.5] },
  { name: '盐瓮喷珠台', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: ['knock'], cd: [6.24, 5.74, 5.24, 4.74, 4.24], cnt: [1, 1, 1, 1, 2], size: [190, 202, 214, 226, 238],
    tick: 1.05, duration: [3.15, 3.35, 3.55, 3.75, 3.95] },
  { name: '灰巷短哨塔', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: [], cd: [5.36, 4.93, 4.5, 4.07, 3.64], cnt: [1, 1, 1, 1, 2], size: [165, 177, 189, 201, 213],
    tick: 0.72, duration: [2.16, 2.36, 2.56, 2.76, 2.96] },
  { name: '骨轴弹片座', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: ['pierce'], cd: [6.08, 5.59, 5.1, 4.61, 4.12], cnt: [1, 1, 1, 1, 2], size: [205, 217, 229, 241, 253],
    tick: 0.98, duration: [2.94, 3.14, 3.34, 3.54, 3.74] },
  { name: '炭炉火籽台', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: ['burn'], cd: [5.92, 5.44, 4.96, 4.48, 4.0], cnt: [1, 1, 1, 1, 2], size: [180, 192, 204, 216, 228],
    tick: 0.88, duration: [2.64, 2.84, 3.04, 3.24, 3.44] },
  { name: '霜檐滴针塔', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['chill'], cd: [6.32, 5.81, 5.3, 4.79, 4.28], cnt: [1, 1, 1, 1, 2], size: [202, 215, 228, 241, 254],
    tick: 0.84, duration: [2.52, 2.77, 3.02, 3.27, 3.52] },
  { name: '糖丝绊虫机座', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['web'], cd: [6.48, 5.96, 5.44, 4.92, 4.4], cnt: [1, 1, 1, 2, 2], size: [174, 186, 198, 210, 222],
    tick: 1.02, duration: [3.06, 3.26, 3.46, 3.66, 3.86] },
  { name: '黑瓷双眼弩塔', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['pierce'], cd: [6.6, 6.07, 5.54, 5.01, 4.48], cnt: [1, 1, 1, 1, 2], size: [224, 238, 252, 266, 280],
    tick: 0.8, duration: [2.4, 2.65, 2.9, 3.15, 3.4] },
  { name: '钟舌逐客炮座', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['knock'], cd: [6.76, 6.22, 5.68, 5.14, 4.6], cnt: [1, 1, 1, 1, 2], size: [210, 224, 238, 252, 266],
    tick: 1.18, duration: [3.54, 3.79, 4.04, 4.29, 4.54] },
  { name: '烬瓦巡火楼', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['burn'], cd: [6.4, 5.89, 5.38, 4.87, 4.36], cnt: [1, 1, 1, 2, 2], size: [186, 199, 212, 225, 238],
    tick: 0.86, duration: [2.58, 2.83, 3.08, 3.33, 3.58] },
  { name: '朱印核税哨台', archetype: 'turret', rarity: 'rare', pref: 'engineer', mods: ['execute'], cd: [6.96, 6.4, 5.84, 5.28, 4.72], cnt: [1, 1, 1, 1, 2], size: [245, 260, 275, 290, 305],
    tick: 1.1, duration: [3.3, 3.55, 3.8, 4.05, 4.3], executeAt: 0.1 },
  { name: '琥珀黏网转塔', archetype: 'turret', rarity: 'rare', pref: 'engineer', mods: ['web', 'slowzone'], cd: [7.08, 6.51, 5.94, 5.37, 4.8], cnt: [1, 1, 1, 2, 2], size: [195, 209, 223, 237, 251],
    tick: 1.04, duration: [3.12, 3.37, 3.62, 3.87, 4.12] },
  { name: '盐脊透甲长台', archetype: 'turret', rarity: 'rare', pref: 'engineer', mods: ['pierce', 'knock'], cd: [7.24, 6.66, 6.08, 5.5, 4.92], cnt: [1, 1, 1, 1, 2], size: [260, 276, 292, 308, 324],
    tick: 1.22, duration: [3.66, 3.91, 4.16, 4.41, 4.66] },
  { name: '冻钟报点塔', archetype: 'turret', rarity: 'rare', pref: 'engineer', mods: ['chill', 'pierce'], cd: [6.88, 6.33, 5.78, 5.23, 4.68], cnt: [1, 1, 1, 1, 2], size: [232, 247, 262, 277, 292],
    tick: 0.92, duration: [2.76, 3.06, 3.36, 3.66, 3.96] },
  { name: '环城四闸联弩楼', archetype: 'turret', rarity: 'epic', pref: 'engineer', mods: ['pierce'], cd: [7.48, 6.88, 6.28, 5.68, 5.08], cnt: [1, 1, 2, 2, 2], size: [242, 258, 274, 290, 306],
    tick: 0.68, duration: [2.72, 2.97, 3.22, 3.47, 3.72] },
  { name: '灰海焚帆灯塔', archetype: 'turret', rarity: 'epic', pref: 'engineer', mods: ['burn', 'knock'], cd: [7.64, 7.03, 6.42, 5.81, 5.2], cnt: [1, 1, 1, 1, 2], size: [270, 287, 304, 321, 338],
    tick: 1.08, duration: [3.24, 3.54, 3.84, 4.14, 4.44] },
  { name: '终税裁决钟楼', archetype: 'turret', rarity: 'legendary', pref: 'engineer', mods: ['pierce', 'execute', 'knock'], cd: [8.0, 7.36, 6.72, 6.08, 5.44], cnt: [1, 1, 1, 2, 2], size: [280, 298, 316, 334, 352],
    tick: 1.14, duration: [3.42, 3.77, 4.12, 4.47, 4.82], executeAt: 0.13 },
];

// ───────────────────────── aura（光环）10 ─────────────────────────
const codex_aura: CatalogRow[] = [
  { name: '灰蛾护灯罩', archetype: 'aura', rarity: 'common', pref: 'summon', mods: [], cd: [3.2, 2.96, 2.72, 2.48, 2.24], cnt: [1, 1, 1, 1, 1], size: [52, 58, 64, 70, 76],
    tick: 0.6, duration: [1.2, 1.4, 1.6, 1.8, 2.0] },
  { name: '盐雾腰炉', archetype: 'aura', rarity: 'common', pref: 'engineer', mods: ['slowzone'], cd: [3.52, 3.26, 3.0, 2.74, 2.48], cnt: [1, 1, 1, 1, 1], size: [50, 56, 62, 68, 74],
    tick: 0.7, duration: [1.4, 1.6, 1.8, 2.0, 2.2] },
  { name: '骨蜂随身帷', archetype: 'aura', rarity: 'common', pref: 'summon', mods: [], cd: [2.96, 2.74, 2.52, 2.3, 2.08], cnt: [1, 1, 1, 1, 1], size: [43, 48, 53, 58, 63],
    tick: 0.45, duration: [0.9, 1.1, 1.3, 1.5, 1.7] },
  { name: '霜瓷披肩灯', archetype: 'aura', rarity: 'uncommon', pref: 'engineer', mods: ['chill'], cd: [3.76, 3.48, 3.2, 2.92, 2.64], cnt: [1, 1, 1, 1, 1], size: [55, 62, 69, 76, 83],
    tick: 0.65, duration: [1.3, 1.55, 1.8, 2.05, 2.3] },
  { name: '琥珀蚕衣罩', archetype: 'aura', rarity: 'uncommon', pref: 'summon', mods: ['web'], cd: [3.88, 3.59, 3.3, 3.01, 2.72], cnt: [1, 1, 1, 1, 1], size: [52, 58, 64, 70, 76],
    tick: 0.75, duration: [1.5, 1.75, 2.0, 2.25, 2.5] },
  { name: '烬炭暖甲炉', archetype: 'aura', rarity: 'uncommon', pref: 'engineer', mods: ['burn'], cd: [3.64, 3.37, 3.1, 2.83, 2.56], cnt: [1, 1, 1, 1, 1], size: [49, 55, 61, 67, 73],
    tick: 0.5, duration: [1.25, 1.5, 1.75, 2.0, 2.25] },
  { name: '血翅归巢斗篷', archetype: 'aura', rarity: 'rare', pref: 'summon', mods: ['lifesteal'], cd: [4.08, 3.78, 3.48, 3.18, 2.88], cnt: [1, 1, 1, 1, 1], size: [53, 60, 67, 74, 81],
    tick: 0.6, duration: [1.5, 1.75, 2.0, 2.25, 2.5], lifesteal: 0.015 },
  { name: '巡钟拒潮背架', archetype: 'aura', rarity: 'rare', pref: 'engineer', mods: ['knock', 'slowzone'], cd: [4.24, 3.92, 3.6, 3.28, 2.96], cnt: [1, 1, 1, 1, 1], size: [63, 70, 77, 84, 91],
    tick: 0.8, duration: [1.6, 1.85, 2.1, 2.35, 2.6] },
  { name: '霜后六翼披风', archetype: 'aura', rarity: 'epic', pref: 'summon', mods: ['chill', 'web'], cd: [4.48, 4.15, 3.82, 3.49, 3.16], cnt: [1, 1, 1, 1, 1], size: [64, 72, 80, 88, 96],
    tick: 0.65, duration: [1.95, 2.2, 2.45, 2.7, 2.95] },
  { name: '不落环城护界仪', archetype: 'aura', rarity: 'legendary', pref: 'engineer', mods: ['burn', 'knock', 'execute'], cd: [4.88, 4.52, 4.16, 3.8, 3.44], cnt: [1, 1, 1, 1, 1], size: [72, 81, 90, 99, 108],
    tick: 0.7, duration: [2.1, 2.4, 2.7, 3.0, 3.3], executeAt: 0.08 },
];

// ───────────────────────── burst（环形弹幕）13 ─────────────────────────
const codex_burst: CatalogRow[] = [
  { name: '碎盐撒珠扇', archetype: 'burst', rarity: 'common', pref: 'free', mods: [], cd: [1.5, 1.39, 1.28, 1.17, 1.06], cnt: [3, 3, 4, 4, 5], size: [120, 132, 144, 156, 168], spread: 65 },
  { name: '灰巷散羽弓', archetype: 'burst', rarity: 'common', pref: 'ranged', mods: [], cd: [1.68, 1.55, 1.42, 1.29, 1.16], cnt: [3, 3, 3, 4, 4], size: [155, 170, 185, 200, 215], spread: 42 },
  { name: '骨梳排针匣', archetype: 'burst', rarity: 'common', pref: 'ranged', mods: ['pierce'], cd: [1.84, 1.7, 1.56, 1.42, 1.28], cnt: [2, 2, 3, 3, 4], size: [145, 159, 173, 187, 201], spread: 36 },
  { name: '瓷屑扑面筛', archetype: 'burst', rarity: 'common', pref: 'free', mods: ['knock'], cd: [1.76, 1.63, 1.5, 1.37, 1.24], cnt: [3, 3, 4, 4, 4], size: [105, 117, 129, 141, 153], spread: 80 },
  { name: '霜尾开屏弩', archetype: 'burst', rarity: 'uncommon', pref: 'ranged', mods: ['chill'], cd: [1.98, 1.83, 1.68, 1.53, 1.38], cnt: [3, 3, 4, 4, 5], size: [145, 160, 175, 190, 205],
    spread: 58 },
  { name: '焦糖泼丝帚', archetype: 'burst', rarity: 'uncommon', pref: 'free', mods: ['web'], cd: [2.12, 1.96, 1.8, 1.64, 1.48], cnt: [3, 4, 4, 5, 5], size: [108, 121, 134, 147, 160], spread: 88 },
  { name: '烬羽列翎铳', archetype: 'burst', rarity: 'uncommon', pref: 'ranged', mods: ['burn'], cd: [1.92, 1.78, 1.64, 1.5, 1.36], cnt: [3, 3, 3, 4, 5], size: [155, 171, 187, 203, 219], spread: 48 },
  { name: '盐门横排弩', archetype: 'burst', rarity: 'uncommon', pref: 'ranged', mods: ['knock'], cd: [2.2, 2.04, 1.88, 1.72, 1.56], cnt: [3, 3, 4, 4, 5], size: [168, 185, 202, 219, 236], spread: 38 },
  { name: '琥珀飞鳞扇', archetype: 'burst', rarity: 'rare', pref: 'free', mods: ['web', 'pierce'], cd: [2.24, 2.07, 1.9, 1.73, 1.56], cnt: [3, 4, 4, 5, 6], size: [128, 142, 156, 170, 184],
    spread: 78 },
  { name: '税官分签匣', archetype: 'burst', rarity: 'rare', pref: 'ranged', mods: ['execute'], cd: [2.36, 2.18, 2.0, 1.82, 1.64], cnt: [3, 3, 4, 5, 5], size: [165, 182, 199, 216, 233],
    spread: 52, executeAt: 0.09 },
  { name: '血瓷散瓣弓', archetype: 'burst', rarity: 'rare', pref: 'ranged', mods: ['lifesteal'], cd: [2.16, 2.0, 1.84, 1.68, 1.52], cnt: [3, 3, 4, 4, 5], size: [152, 168, 184, 200, 216],
    spread: 60, lifesteal: 0.022 },
  { name: '环城百叶开闸弩', archetype: 'burst', rarity: 'epic', pref: 'ranged', mods: ['pierce', 'knock'], cd: [2.56, 2.37, 2.18, 1.99, 1.8], cnt: [4, 4, 5, 5, 6], size: [180, 198, 216, 234, 252],
    spread: 68 },
  { name: '落霞烬雀开屏铳', archetype: 'burst', rarity: 'epic', pref: 'ranged', mods: ['burn', 'execute'], cd: [2.48, 2.3, 2.12, 1.94, 1.76], cnt: [3, 4, 4, 5, 6], size: [164, 181, 198, 215, 232],
    spread: 74, executeAt: 0.1 },
];

const CODEX_RAW: readonly CatalogRow[] = [...codex_bolt, ...codex_missile, ...codex_orbit, ...codex_nova, ...codex_chain, ...codex_beam, ...codex_zone, ...codex_lob, ...codex_boomerang, ...codex_summon, ...codex_turret, ...codex_aura, ...codex_burst];

/**
 * Codex 的召唤行没有 duration（GenericWeapon 把它当召唤物存活时间，缺省会落到 1 秒，召唤物刚出场就消失）。
 * 这里按「存活略短于召唤冷却」补一条曲线：Lv1 = 冷却 ×0.8，Lv5 = 冷却 ×0.95，避免前后两批召唤物长期重叠而超出 DPS 预算。
 */
function withSummonLife(rows: readonly CatalogRow[]): CatalogRow[] {
  return rows.map((r) => (r.archetype === 'summon' && !r.duration ? { ...r, duration: LIN(+((r.cd[0] ?? 1) * 0.8).toFixed(2), +((r.cd[0] ?? 1) * 0.95).toFixed(2)) } : r));
}
const CODEX: readonly CatalogRow[] = withSummonLife(CODEX_RAW);


// ═══════════════════ CC 批（200 把，独立设计） ═══════════════════

// ───────────────────────── bolt（直线弹）16 ─────────────────────────
const cc_bolt: CatalogRow[] = [
  { name: '汽阀短铳', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: [], cd: CD_DOWN(0.7, 0.5), cnt: CNT(1, 2), size: LIN(300, 360), speed: 560 },
  { name: '松脂喷铳', archetype: 'bolt', rarity: 'common', pref: 'summon', mods: ['burn'], cd: CD_DOWN(0.9, 0.6), cnt: CNT_UP(1), size: LIN(320, 400), speed: 540, burnMul: 0.25 },
  { name: '锡箔镖筒', archetype: 'bolt', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(0.8, 0.55), cnt: CNT(1, 2), size: LIN(280, 340), speed: 500 },
  { name: '焦煤喷子', archetype: 'bolt', rarity: 'common', pref: 'free', mods: ['pierce'], cd: CD_DOWN(1.1, 0.8), cnt: CNT(3, 5), size: LIN(250, 310), speed: 480, spread: 0.28 }, // v1.7.9 加强：弹丸加穿透并将扇幅从 0.5 收到 0.28，让两侧弹丸更容易打进虫群而不丢掉喷射感。
  { name: '铆钉排枪', archetype: 'bolt', rarity: 'common', pref: 'ranged', mods: ['knock'], cd: CD_DOWN(1.2, 0.85), cnt: CNT(2, 3), size: LIN(270, 330), speed: 520, knock: 140 },
  { name: '云母长针', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(1.0, 0.7), cnt: CNT(1, 2), size: LIN(400, 480), speed: 740, radius: 3 },
  { name: '蛾翅连珠弩', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(0.5, 0.35), cnt: CNT(1, 2), size: LIN(300, 360), speed: 620 }, // v1.7.9 加强：每支弩箭加穿透，让快速连发能打进虫列深处，不再靠提速或加弹补输出。
  { name: '霜铁燧发', archetype: 'bolt', rarity: 'uncommon', pref: 'free', mods: ['chill'], cd: CD_DOWN(0.95, 0.65), cnt: CNT(1, 2), size: LIN(320, 380), speed: 520, chillMul: 0.65 },
  { name: '黑曜重矢', archetype: 'bolt', rarity: 'uncommon', pref: 'ranged', mods: ['knock'], cd: CD_DOWN(1.3, 0.9), cnt: CNT_UP(1), size: LIN(380, 440), speed: 600, radius: 5, knock: 200 },
  { name: '铜绿速射', archetype: 'bolt', rarity: 'rare', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(0.45, 0.3), cnt: CNT(1, 2), size: LIN(310, 370), speed: 660 },
  { name: '水银针管', archetype: 'bolt', rarity: 'rare', pref: 'summon', mods: ['burn'], cd: CD_DOWN(0.65, 0.45), cnt: CNT(2, 3), size: LIN(290, 350), speed: 560, burnMul: 0.4 },
  { name: '铅雨排铳', archetype: 'bolt', rarity: 'rare', pref: 'ranged', mods: ['knock'], cd: CD_DOWN(1.15, 0.8), cnt: CNT(3, 5), size: LIN(280, 340), speed: 540, knock: 140, spread: 0.5 },
  { name: '寒铁梭镖', archetype: 'bolt', rarity: 'rare', pref: 'free', mods: ['chill', 'pierce'], cd: CD_DOWN(0.85, 0.6), cnt: CNT(1, 2), size: LIN(360, 430), speed: 640, chillMul: 0.6 },
  { name: '朱漆三眼铳', archetype: 'bolt', rarity: 'epic', pref: 'summon', mods: ['burn'], cd: CD_DOWN(0.9, 0.6), cnt: CNT(3, 5), size: LIN(330, 400), speed: 580, spread: 0.3, burnMul: 0.3 },
  { name: '铬钢贯甲枪', archetype: 'bolt', rarity: 'epic', pref: 'ranged', mods: ['knock', 'pierce'], cd: CD_DOWN(1.35, 0.95), cnt: CNT(1, 2), size: LIN(400, 480),
    speed: 680, radius: 6, knock: 220 },
  { name: '星铁贯日弩', archetype: 'bolt', rarity: 'legendary', pref: 'ranged', mods: ['pierce', 'execute'], cd: CD_DOWN(2.0, 1.4), cnt: CNT_UP(1), size: LIN(600, 720),
    speed: 880, radius: 5, executeAt: 0.2 },
];

// ───────────────────────── missile（追踪弹）15 ─────────────────────────
const cc_missile: CatalogRow[] = [
  { name: '竹哨纸鸢', archetype: 'missile', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(1.0, 0.7), cnt: CNT(1, 2), size: LIN(330, 400), speed: 360, turnRate: 6 },
  { name: '白蜡飞镖', archetype: 'missile', rarity: 'common', pref: 'ranged', mods: [], cd: CD_DOWN(0.85, 0.6), cnt: CNT_UP(1), size: LIN(310, 360), speed: 320, turnRate: 9 },
  { name: '铜线蜂针', archetype: 'missile', rarity: 'common', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(1.25, 0.9), cnt: CNT(3, 4), size: LIN(300, 360), speed: 330, radius: 3, turnRate: 10 },
  { name: '煤烟灯蛾', archetype: 'missile', rarity: 'common', pref: 'free', mods: ['burn'], cd: CD_DOWN(1.1, 0.75), cnt: CNT(1, 2), size: LIN(360, 420), speed: 380, turnRate: 6, burnMul: 0.3 },
  { name: '硫磺小火箭', archetype: 'missile', rarity: 'uncommon', pref: 'summon', mods: ['burn', 'knock'], cd: CD_DOWN(1.5, 1.0), cnt: CNT(1, 2), size: LIN(400, 460),
    speed: 400, knock: 160, turnRate: 5, burnMul: 0.35 },
  { name: '冰壳灯蛾', archetype: 'missile', rarity: 'uncommon', pref: 'free', mods: ['chill'], cd: CD_DOWN(0.95, 0.65), cnt: CNT(2, 3), size: LIN(330, 390),
    speed: 340, turnRate: 7, chillMul: 0.6 },
  { name: '锡铃追雀', archetype: 'missile', rarity: 'uncommon', pref: 'ranged', mods: ['knock'], cd: CD_DOWN(1.2, 0.85), cnt: CNT(2, 4), size: LIN(340, 400), speed: 380, knock: 100, turnRate: 8 },
  { name: '沥青火鸢', archetype: 'missile', rarity: 'rare', pref: 'summon', mods: ['burn'], cd: CD_DOWN(1.3, 0.9), cnt: CNT(2, 4), size: LIN(360, 420), speed: 380, turnRate: 7, burnMul: 0.35 },
  { name: '硝石群蝇', archetype: 'missile', rarity: 'rare', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(1.1, 0.8), cnt: CNT(3, 5), size: LIN(320, 380), speed: 350, turnRate: 9 },
  { name: '水银飞蜥', archetype: 'missile', rarity: 'rare', pref: 'ranged', mods: ['lifesteal'], cd: CD_DOWN(1.0, 0.7), cnt: CNT(2, 4), size: LIN(330, 390),
    speed: 370, turnRate: 8, lifesteal: 0.08 },
  { name: '松脂流星', archetype: 'missile', rarity: 'rare', pref: 'free', mods: ['burn'], cd: CD_DOWN(1.15, 0.8), cnt: CNT(2, 4), size: LIN(360, 420), speed: 420, turnRate: 6, burnMul: 0.3 },
  { name: '蜡翅蝠群', archetype: 'missile', rarity: 'epic', pref: 'summon', mods: ['lifesteal', 'burn'], cd: CD_DOWN(1.2, 0.85), cnt: CNT(3, 6), size: LIN(350, 420),
    speed: 360, turnRate: 8, burnMul: 0.25, lifesteal: 0.06 },
  { name: '朱漆天灯', archetype: 'missile', rarity: 'epic', pref: 'summon', mods: ['burn', 'knock'], cd: CD_DOWN(1.6, 1.1), cnt: CNT(4, 7), size: LIN(370, 440),
    speed: 380, knock: 100, turnRate: 7, burnMul: 0.3 },
  { name: '赤铜风隼', archetype: 'missile', rarity: 'epic', pref: 'free', mods: ['chill', 'pierce'], cd: CD_DOWN(1.05, 0.75), cnt: CNT(3, 5), size: LIN(350, 420),
    speed: 420, turnRate: 9, chillMul: 0.55 },
  { name: '星陨纸鹤', archetype: 'missile', rarity: 'legendary', pref: 'ranged', mods: ['knock', 'execute'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(2, 4), size: LIN(520, 620),
    speed: 440, radius: 8, knock: 260, turnRate: 4, executeAt: 0.15 },
];

// ───────────────────────── orbit（环绕）16 ─────────────────────────
const cc_orbit: CatalogRow[] = [
  { name: '陶片腰轮', archetype: 'orbit', rarity: 'common', pref: 'free', mods: [], cd: C(1, 1, 0), cnt: CNT(2, 3), size: LIN(58, 68), speed: 2.4, radius: 7 },
  { name: '铜环磨盘', archetype: 'orbit', rarity: 'common', pref: 'free', mods: [], cd: C(1, 1, 0), cnt: CNT(3, 4), size: LIN(54, 62), speed: 3.2, radius: 6 },
  { name: '牛角尖环', archetype: 'orbit', rarity: 'common', pref: 'free', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(2), size: LIN(70, 84), speed: 2.0, radius: 9 },
  { name: '蜡珠串环', archetype: 'orbit', rarity: 'common', pref: 'summon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT(3, 4), size: LIN(62, 72), speed: 2.8, radius: 8, burnMul: 0.25 },
  { name: '锡盖小轮', archetype: 'orbit', rarity: 'common', pref: 'melee', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT(3, 4), size: LIN(56, 66), speed: 3.6, radius: 7, knock: 120 },
  { name: '沥青滴环', archetype: 'orbit', rarity: 'uncommon', pref: 'free', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT(2, 4), size: LIN(64, 76), speed: 2.2, radius: 8, burnMul: 0.35 },
  { name: '铜绿齿环', archetype: 'orbit', rarity: 'uncommon', pref: 'melee', mods: ['pierce'], cd: C(1, 1, 0), cnt: CNT(4, 5), size: LIN(66, 80), speed: 2.6, radius: 8 },
  { name: '冰釉耳环', archetype: 'orbit', rarity: 'uncommon', pref: 'summon', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT(3, 5), size: LIN(72, 88), speed: 3.0, radius: 8, chillMul: 0.65 },
  { name: '松脂刺轮', archetype: 'orbit', rarity: 'rare', pref: 'free', mods: ['knock', 'chill'], cd: C(1, 1, 0), cnt: CNT(3, 5), size: LIN(78, 94),
    speed: 4.0, radius: 7, knock: 90, chillMul: 0.75 },
  { name: '白蜡环刃', archetype: 'orbit', rarity: 'rare', pref: 'melee', mods: ['lifesteal'], cd: C(1, 1, 0), cnt: CNT(4, 6), size: LIN(70, 84), speed: 3.2, radius: 9, lifesteal: 0.06 },
  { name: '铬钢双环', archetype: 'orbit', rarity: 'epic', pref: 'melee', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT(6, 8), size: LIN(84, 100), speed: 3.8, radius: 7, knock: 140 },
  { name: '黑曜浮石环', archetype: 'orbit', rarity: 'epic', pref: 'summon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT(4, 5), size: LIN(76, 92), speed: 2.6, radius: 9, burnMul: 0.4 },
  { name: '发条轮刃', archetype: 'orbit', rarity: 'epic', pref: 'engineer', mods: ['pierce', 'knock'], cd: C(1, 1, 0), cnt: CNT(4, 6), size: LIN(88, 104), speed: 3.4, radius: 8, knock: 120 },
  { name: '蛛丝缠环', archetype: 'orbit', rarity: 'rare', pref: 'melee', mods: ['web'], cd: C(1, 1, 0), cnt: CNT(3, 5), size: LIN(74, 90), speed: 3.0, radius: 7 },
  { name: '蛾翅光轮', archetype: 'orbit', rarity: 'rare', pref: 'summon', mods: [], cd: C(1, 1, 0), cnt: CNT(4, 6), size: LIN(80, 96), speed: 3.6, radius: 6 },
  { name: '陨铁冕环', archetype: 'orbit', rarity: 'legendary', pref: 'melee', mods: ['burn', 'execute'], cd: C(1, 1, 0), cnt: CNT(5, 7), size: LIN(90, 108),
    speed: 3.4, radius: 10, burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── nova（脉冲）15 ─────────────────────────
const cc_nova: CatalogRow[] = [
  { name: '空罐闷响', archetype: 'nova', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(2.0, 1.5), cnt: CNT_UP(1), size: LIN(100, 126) },
  { name: '铜锣震', archetype: 'nova', rarity: 'common', pref: 'melee', mods: ['knock'], cd: CD_DOWN(2.5, 1.85), cnt: CNT_UP(1), size: LIN(104, 130), knock: 160 },
  { name: '陶瓮迸裂', archetype: 'nova', rarity: 'common', pref: 'melee', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT_UP(1), size: LIN(86, 108) },
  { name: '汽阀泄压', archetype: 'nova', rarity: 'common', pref: 'engineer', mods: ['burn'], cd: CD_DOWN(2.3, 1.7), cnt: CNT_UP(1), size: LIN(116, 146), burnMul: 0.3 },
  { name: '冰壳炸瓮', archetype: 'nova', rarity: 'uncommon', pref: 'summon', mods: ['chill'], cd: CD_DOWN(2.1, 1.55), cnt: CNT_UP(1), size: LIN(110, 138), chillMul: 0.55 },
  { name: '皮鼓共鸣', archetype: 'nova', rarity: 'uncommon', pref: 'melee', mods: ['knock'], cd: CD_DOWN(1.9, 1.4), cnt: CNT_UP(1), size: LIN(128, 160), knock: 180 },
  { name: '沥青爆池', archetype: 'nova', rarity: 'rare', pref: 'engineer', mods: ['knock', 'burn'], cd: CD_DOWN(2.8, 2.1), cnt: CNT_UP(1), size: LIN(134, 168), knock: 200, burnMul: 0.25 },
  { name: '寒铁惊堂', archetype: 'nova', rarity: 'rare', pref: 'element', mods: ['chill'], cd: CD_DOWN(1.7, 1.25), cnt: CNT_UP(1), size: LIN(118, 148), chillMul: 0.6 },
  { name: '铅坠斥力锤', archetype: 'nova', rarity: 'rare', pref: 'melee', mods: ['knock'], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(148, 184), knock: 260 },
  { name: '铜钟心跳', archetype: 'nova', rarity: 'rare', pref: 'melee', mods: ['knock'], cd: CD_DOWN(2.2, 1.6), cnt: CNT_UP(1), size: LIN(126, 158), knock: 170 },
  { name: '蛛囊迸裂', archetype: 'nova', rarity: 'rare', pref: 'melee', mods: ['web'], cd: CD_DOWN(2.6, 1.9), cnt: CNT_UP(1), size: LIN(120, 150) },
  { name: '松脂爆环', archetype: 'nova', rarity: 'epic', pref: 'element', mods: ['burn', 'knock'], cd: CD_DOWN(2.2, 1.6), cnt: CNT_UP(1), size: LIN(130, 164), knock: 150, burnMul: 0.35 },
  { name: '霜火汽爆', archetype: 'nova', rarity: 'epic', pref: 'element', mods: ['burn', 'chill'], cd: CD_DOWN(2.4, 1.75), cnt: CNT_UP(1), size: LIN(124, 156), burnMul: 0.3, chillMul: 0.6 },
  { name: '水银坍缩珠', archetype: 'nova', rarity: 'epic', pref: 'melee', mods: ['knock', 'execute'], cd: CD_DOWN(3.2, 2.4), cnt: CNT_UP(1), size: LIN(160, 200), knock: 200, executeAt: 0.1 },
  { name: '陨星震荡冕', archetype: 'nova', rarity: 'legendary', pref: 'melee', mods: ['burn', 'knock', 'lifesteal'], cd: CD_DOWN(2.0, 1.5), cnt: CNT_UP(1), size: LIN(150, 190),
    knock: 160, burnMul: 0.4, lifesteal: 0.04 },
];

// ───────────────────────── chain（链式）16 ─────────────────────────
const cc_chain: CatalogRow[] = [
  { name: '铜线串铃', archetype: 'chain', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(1.6, 1.15), cnt: CNT(2, 3), size: LIN(190, 230), chainFall: 0.8 },
  { name: '锡箔跳针', archetype: 'chain', rarity: 'common', pref: 'ranged', mods: [], cd: CD_DOWN(1.4, 1.0), cnt: CNT(2, 3), size: LIN(200, 240), chainFall: 0.85 },
  { name: '炭末飞弧', archetype: 'chain', rarity: 'common', pref: 'summon', mods: ['burn'], cd: CD_DOWN(1.8, 1.25), cnt: CNT(3, 4), size: LIN(190, 230), burnMul: 0.3, chainFall: 0.8 },
  { name: '松脂引线', archetype: 'chain', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(2.0, 1.4), cnt: CNT(3, 4), size: LIN(170, 210), chainFall: 0.75 },
  { name: '冰釉串珠', archetype: 'chain', rarity: 'uncommon', pref: 'free', mods: ['chill'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(3, 4), size: LIN(185, 225), chillMul: 0.65, chainFall: 0.78 },
  { name: '铜绿锯齿', archetype: 'chain', rarity: 'uncommon', pref: 'ranged', mods: ['knock'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(3, 5), size: LIN(205, 245), knock: 90, chainFall: 0.82 },
  { name: '发条跳片', archetype: 'chain', rarity: 'uncommon', pref: 'engineer', mods: [], cd: CD_DOWN(1.75, 1.25), cnt: CNT(3, 5), size: LIN(200, 240), chainFall: 0.8 },
  { name: '水银游丝', archetype: 'chain', rarity: 'rare', pref: 'summon', mods: ['burn', 'pierce'], cd: CD_DOWN(1.5, 1.05), cnt: CNT(4, 6), size: LIN(215, 255), burnMul: 0.25, chainFall: 0.8 },
  { name: '蛛丝传电', archetype: 'chain', rarity: 'rare', pref: 'melee', mods: ['web'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(3, 5), size: LIN(195, 235), chainFall: 0.85 },
  { name: '云母裂光', archetype: 'chain', rarity: 'rare', pref: 'free', mods: ['chill'], cd: CD_DOWN(1.6, 1.1), cnt: CNT(4, 6), size: LIN(210, 250), chillMul: 0.6, chainFall: 0.8 },
  { name: '铅丝雷网', archetype: 'chain', rarity: 'rare', pref: 'ranged', mods: ['chill', 'knock'], cd: CD_DOWN(2.3, 1.65), cnt: CNT(4, 6), size: LIN(205, 245),
    knock: 80, chillMul: 0.7, chainFall: 0.78 },
  { name: '蛾翅引雷', archetype: 'chain', rarity: 'rare', pref: 'summon', mods: ['burn'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(4, 6), size: LIN(200, 240), burnMul: 0.25, chainFall: 0.8 },
  { name: '朱漆电索', archetype: 'chain', rarity: 'epic', pref: 'ranged', mods: ['pierce', 'execute'], cd: CD_DOWN(1.9, 1.35), cnt: CNT(4, 7), size: LIN(225, 265),
    chainFall: 0.82, executeAt: 0.12 },
  { name: '蜡芯血雷', archetype: 'chain', rarity: 'epic', pref: 'summon', mods: ['lifesteal', 'burn'], cd: CD_DOWN(1.6, 1.1), cnt: CNT(4, 6), size: LIN(215, 255),
    burnMul: 0.25, chainFall: 0.8, lifesteal: 0.06 },
  { name: '黑曜连闪', archetype: 'chain', rarity: 'epic', pref: 'ranged', mods: ['burn', 'knock'], cd: CD_DOWN(2.2, 1.55), cnt: CNT(5, 8), size: LIN(235, 275),
    knock: 100, burnMul: 0.3, chainFall: 0.8 },
  { name: '陨铁天梯链', archetype: 'chain', rarity: 'legendary', pref: 'free', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(6, 10), size: LIN(260, 310),
    knock: 100, burnMul: 0.3, chainFall: 0.85, executeAt: 0.1 },
];

// ───────────────────────── beam（锥形持续）15 ─────────────────────────
const cc_beam: CatalogRow[] = [
  { name: '汽阀喷嘴', archetype: 'beam', rarity: 'common', pref: 'free', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(170, 210), spread: 0.5, tick: 0.12 },
  { name: '松脂喷枪', archetype: 'beam', rarity: 'common', pref: 'free', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(160, 200), spread: 0.55, tick: 0.13, burnMul: 0.45 },
  { name: '煤烟喷筒', archetype: 'beam', rarity: 'common', pref: 'ranged', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(150, 190), spread: 0.6, tick: 0.14 },
  { name: '冰壳雾嘴', archetype: 'beam', rarity: 'uncommon', pref: 'summon', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(170, 210), spread: 0.6, tick: 0.13, chillMul: 0.6 },
  { name: '铜绿腐蚀喷', archetype: 'beam', rarity: 'uncommon', pref: 'free', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(155, 195), spread: 0.6, tick: 0.14, burnMul: 0.45 },
  { name: '沥青喷注', archetype: 'beam', rarity: 'uncommon', pref: 'engineer', mods: ['burn', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(190, 230),
    knock: 40, spread: 0.5, tick: 0.12, burnMul: 0.4 },
  { name: '白蜡虹吸', archetype: 'beam', rarity: 'uncommon', pref: 'ranged', mods: ['lifesteal'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(165, 205), spread: 0.55, tick: 0.14, lifesteal: 0.05 },
  { name: '硫磺焚风管', archetype: 'beam', rarity: 'rare', pref: 'summon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(210, 255), spread: 0.65, tick: 0.11, burnMul: 0.55 },
  { name: '寒铁冷光', archetype: 'beam', rarity: 'rare', pref: 'free', mods: ['chill', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(200, 245),
    knock: 50, spread: 0.6, tick: 0.12, chillMul: 0.5 },
  { name: '云母准直管', archetype: 'beam', rarity: 'rare', pref: 'ranged', mods: ['pierce'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(250, 300), spread: 0.3, tick: 0.1 },
  { name: '锡箔聚光', archetype: 'beam', rarity: 'rare', pref: 'summon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(190, 230), spread: 0.4, tick: 0.1, burnMul: 0.5 },
  { name: '水银吞光管', archetype: 'beam', rarity: 'epic', pref: 'ranged', mods: ['lifesteal', 'burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(205, 250),
    spread: 0.5, tick: 0.11, burnMul: 0.4, lifesteal: 0.08 },
  { name: '朱漆吐息', archetype: 'beam', rarity: 'epic', pref: 'free', mods: ['burn', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(230, 280),
    knock: 60, spread: 0.7, tick: 0.1, burnMul: 0.6 },
  { name: '黑曜烛龙息', archetype: 'beam', rarity: 'epic', pref: 'summon', mods: ['burn', 'chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(215, 260),
    spread: 0.65, tick: 0.11, burnMul: 0.45, chillMul: 0.55 },
  { name: '陨铁昼灯', archetype: 'beam', rarity: 'legendary', pref: 'free', mods: ['burn', 'knock', 'execute'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(280, 330),
    knock: 80, spread: 0.8, tick: 0.09, burnMul: 0.7, executeAt: 0.1 },
];

// ───────────────────────── zone（区域）15 ─────────────────────────
const cc_zone: CatalogRow[] = [
  { name: '沥青洼', archetype: 'zone', rarity: 'common', pref: 'engineer', mods: [], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(64, 78), duration: LIN(2.5, 3.5) },
  { name: '碎玻璃垫', archetype: 'zone', rarity: 'common', pref: 'engineer', mods: ['slowzone'], cd: CD_DOWN(3.2, 2.4), cnt: CNT_UP(1), size: LIN(66, 80), duration: LIN(2.5, 3.5) },
  { name: '煤渣堆', archetype: 'zone', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(2.8, 2.0), cnt: CNT_UP(1), size: LIN(60, 74), duration: LIN(2.0, 3.0) },
  { name: '松脂燃洼', archetype: 'zone', rarity: 'uncommon', pref: 'element', mods: ['burn'], cd: CD_DOWN(3.3, 2.45), cnt: CNT_UP(1), size: LIN(72, 88), duration: LIN(3.0, 4.0), burnMul: 0.3 },
  { name: '寒铁冷雾', archetype: 'zone', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: CD_DOWN(3.0, 2.2), cnt: CNT_UP(1), size: LIN(76, 92), duration: LIN(3.0, 4.0), chillMul: 0.55 },
  { name: '兽筋绊索', archetype: 'zone', rarity: 'uncommon', pref: 'melee', mods: ['web'], cd: CD_DOWN(3.5, 2.6), cnt: CNT_UP(1), size: LIN(78, 94), duration: LIN(3.0, 4.0) },
  { name: '铜绿蚀潭', archetype: 'zone', rarity: 'rare', pref: 'engineer', mods: ['burn', 'knock'], cd: CD_DOWN(3.2, 2.35), cnt: CNT(1, 2), size: LIN(76, 92),
    knock: 40, duration: LIN(3.0, 4.0), burnMul: 0.35 },
  { name: '硫磺雨', archetype: 'zone', rarity: 'rare', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.8, 2.0), cnt: CNT(1, 2), size: LIN(84, 102), duration: LIN(3.0, 4.5), burnMul: 0.4 },
  { name: '水银泻地', archetype: 'zone', rarity: 'rare', pref: 'element', mods: ['chill', 'knock'], cd: CD_DOWN(3.4, 2.5), cnt: CNT(1, 2), size: LIN(88, 106),
    knock: 60, duration: LIN(3.0, 4.0), chillMul: 0.6 },
  { name: '蛛丝绊网', archetype: 'zone', rarity: 'rare', pref: 'melee', mods: ['web', 'knock'], cd: CD_DOWN(3.1, 2.3), cnt: CNT(1, 2), size: LIN(80, 96), knock: 50, duration: LIN(3.0, 4.0) },
  { name: '蜂蜡封地阵', archetype: 'zone', rarity: 'rare', pref: 'summon', mods: ['slowzone'], cd: CD_DOWN(3.3, 2.45), cnt: CNT_UP(1), size: LIN(74, 90), duration: LIN(3.0, 4.0) },
  { name: '焦煤火沟', archetype: 'zone', rarity: 'epic', pref: 'engineer', mods: ['burn', 'slowzone'], cd: CD_DOWN(3.0, 2.2), cnt: CNT(1, 3), size: LIN(86, 104),
    duration: LIN(3.5, 5.0), burnMul: 0.35 },
  { name: '白蜡凝霜坑', archetype: 'zone', rarity: 'epic', pref: 'element', mods: ['chill', 'web'], cd: CD_DOWN(3.2, 2.35), cnt: CNT(1, 3), size: LIN(90, 108),
    duration: LIN(3.5, 5.0), chillMul: 0.5 },
  { name: '蜡油沸池', archetype: 'zone', rarity: 'epic', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.9, 2.1), cnt: CNT(1, 3), size: LIN(96, 116), duration: LIN(4.0, 5.5), burnMul: 0.45 },
  { name: '不夜陨铁阵', archetype: 'zone', rarity: 'legendary', pref: 'engineer', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(3.0, 2.2), cnt: CNT(2, 4), size: LIN(105, 126),
    knock: 80, duration: LIN(4.0, 6.0), burnMul: 0.5, executeAt: 0.1 },
];

// ───────────────────────── lob（抛掷）15 ─────────────────────────
const cc_lob: CatalogRow[] = [
  { name: '陶片飞罐', archetype: 'lob', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(2.5, 1.85), cnt: CNT_UP(1), size: LIN(78, 96) },
  { name: '硫磺瓶', archetype: 'lob', rarity: 'common', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.6, 1.9), cnt: CNT_UP(1), size: LIN(84, 104), burnMul: 0.3 },
  { name: '碎玻璃袋', archetype: 'lob', rarity: 'common', pref: 'engineer', mods: ['slowzone'], cd: CD_DOWN(2.8, 2.0), cnt: CNT_UP(1), size: LIN(80, 98), duration: LIN(2.0, 3.0) },
  { name: '冰釉瓶', archetype: 'lob', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: CD_DOWN(2.5, 1.8), cnt: CNT(1, 2), size: LIN(86, 106), chillMul: 0.55 },
  { name: '铅皮雷管', archetype: 'lob', rarity: 'uncommon', pref: 'engineer', mods: ['knock'], cd: CD_DOWN(2.7, 1.95), cnt: CNT(1, 2), size: LIN(90, 110), knock: 180 },
  { name: '锡壳爆珠', archetype: 'lob', rarity: 'uncommon', pref: 'free', mods: [], cd: CD_DOWN(3.0, 2.2), cnt: CNT(1, 3), size: LIN(76, 94), splinter: 4 },
  { name: '沥青粘弹', archetype: 'lob', rarity: 'rare', pref: 'engineer', mods: ['burn', 'slowzone'], cd: CD_DOWN(3.2, 2.35), cnt: CNT(1, 2), size: LIN(90, 110),
    duration: LIN(2.5, 3.5), burnMul: 0.35 },
  { name: '水银粘球', archetype: 'lob', rarity: 'rare', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.6, 1.9), cnt: CNT(2, 3), size: LIN(82, 100), burnMul: 0.4 },
  { name: '皮筋投石兜', archetype: 'lob', rarity: 'rare', pref: 'engineer', mods: ['knock'], cd: CD_DOWN(2.9, 2.1), cnt: CNT(1, 3), size: LIN(94, 114), knock: 220 },
  { name: '云母散花弹', archetype: 'lob', rarity: 'rare', pref: 'free', mods: [], cd: CD_DOWN(2.7, 1.95), cnt: CNT(1, 3), size: LIN(80, 98), splinter: 4 },
  { name: '黑曜捣锤', archetype: 'lob', rarity: 'rare', pref: 'melee', mods: ['knock'], cd: CD_DOWN(3.1, 2.25), cnt: CNT_UP(1), size: LIN(96, 116), knock: 240 },
  { name: '蜡壳集束弹', archetype: 'lob', rarity: 'epic', pref: 'engineer', mods: ['knock'], cd: CD_DOWN(3.4, 2.5), cnt: CNT(2, 4), size: LIN(92, 112), knock: 160, splinter: 6 },
  { name: '凝霜雹囊', archetype: 'lob', rarity: 'epic', pref: 'element', mods: ['burn', 'chill'], cd: CD_DOWN(3.0, 2.2), cnt: CNT(2, 4), size: LIN(88, 108), burnMul: 0.3, chillMul: 0.6 },
  { name: '朱漆万花筒', archetype: 'lob', rarity: 'epic', pref: 'ranged', mods: ['knock', 'pierce'], cd: CD_DOWN(3.2, 2.35), cnt: CNT(2, 4), size: LIN(96, 116), knock: 160 },
  { name: '陨铁坠星', archetype: 'lob', rarity: 'legendary', pref: 'engineer', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(3.6, 2.6), cnt: CNT(2, 4), size: LIN(120, 144),
    knock: 240, executeAt: 0.12 },
];

// ───────────────────────── boomerang（折返）16 ─────────────────────────
const cc_boomerang: CatalogRow[] = [
  { name: '焦木回刃', archetype: 'boomerang', rarity: 'common', pref: 'melee', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT_UP(1), size: LIN(210, 260), speed: 420, radius: 8 },
  { name: '锡镰', archetype: 'boomerang', rarity: 'common', pref: 'melee', mods: ['knock'], cd: CD_DOWN(2.0, 1.4), cnt: CNT_UP(1), size: LIN(230, 280), speed: 440, radius: 9, knock: 100 },
  { name: '竹片回旋', archetype: 'boomerang', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(1.6, 1.2), cnt: CNT(1, 2), size: LIN(200, 250), speed: 480, radius: 7 },
  { name: '牛角弯刀', archetype: 'boomerang', rarity: 'uncommon', pref: 'melee', mods: ['burn'], cd: CD_DOWN(1.9, 1.35), cnt: CNT(1, 2), size: LIN(215, 265), speed: 440, radius: 9, burnMul: 0.3 },
  { name: '冰壳环刀', archetype: 'boomerang', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(1, 3), size: LIN(205, 255),
    speed: 460, radius: 8, chillMul: 0.6 },
  { name: '铜镜飞盘', archetype: 'boomerang', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(2, 3), size: LIN(235, 285), speed: 420, radius: 10 },
  { name: '链锯飞轮', archetype: 'boomerang', rarity: 'rare', pref: 'engineer', mods: ['knock'], cd: CD_DOWN(1.8, 1.3), cnt: CNT(2, 4), size: LIN(245, 295), speed: 480, radius: 9, knock: 120 },
  { name: '赤蜡回旋', archetype: 'boomerang', rarity: 'rare', pref: 'melee', mods: ['lifesteal'], cd: CD_DOWN(1.9, 1.35), cnt: CNT(2, 3), size: LIN(225, 275),
    speed: 440, radius: 9, lifesteal: 0.06 },
  { name: '松脂雷盘', archetype: 'boomerang', rarity: 'rare', pref: 'element', mods: ['burn', 'knock'], cd: CD_DOWN(2.2, 1.55), cnt: CNT(2, 4), size: LIN(255, 305),
    speed: 500, radius: 9, knock: 110, burnMul: 0.3 },
  { name: '云母回旋镜', archetype: 'boomerang', rarity: 'rare', pref: 'ranged', mods: [], cd: CD_DOWN(1.75, 1.25), cnt: CNT(2, 3), size: LIN(240, 290), speed: 470, radius: 8 },
  { name: '蛛丝缠斧', archetype: 'boomerang', rarity: 'rare', pref: 'melee', mods: ['web'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(1, 3), size: LIN(230, 280), speed: 430, radius: 9 },
  { name: '蛾翅旋刀', archetype: 'boomerang', rarity: 'rare', pref: 'summon', mods: ['chill'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(2, 4), size: LIN(220, 270), speed: 450, radius: 8, chillMul: 0.65 },
  { name: '黑曜双镰', archetype: 'boomerang', rarity: 'epic', pref: 'melee', mods: ['pierce', 'knock'], cd: CD_DOWN(1.7, 1.2), cnt: CNT(3, 5), size: LIN(270, 320),
    speed: 520, radius: 10, knock: 140 },
  { name: '霜蜡飞轮', archetype: 'boomerang', rarity: 'epic', pref: 'element', mods: ['burn', 'chill'], cd: CD_DOWN(1.9, 1.35), cnt: CNT(2, 4), size: LIN(245, 295),
    speed: 480, radius: 10, burnMul: 0.3, chillMul: 0.6 },
  { name: '发条回力斧', archetype: 'boomerang', rarity: 'epic', pref: 'engineer', mods: ['knock', 'pierce'], cd: CD_DOWN(1.8, 1.3), cnt: CNT(2, 4), size: LIN(260, 310),
    speed: 500, radius: 10, knock: 130 },
  { name: '陨铁折月刃', archetype: 'boomerang', rarity: 'legendary', pref: 'melee', mods: ['burn', 'execute'], cd: CD_DOWN(1.8, 1.3), cnt: CNT(3, 6), size: LIN(305, 365),
    speed: 540, radius: 12, burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── summon（召唤）16 ─────────────────────────
const cc_summon: CatalogRow[] = [
  { name: '黄铜哨犬', archetype: 'summon', rarity: 'common', pref: 'summon', mods: [], cd: CD_DOWN(6.0, 4.5), cnt: CNT_UP(1), size: LIN(0, 0), duration: LIN(5.0, 6.0), summonSpeed: 200 },
  { name: '油纸鸦', archetype: 'summon', rarity: 'common', pref: 'summon', mods: [], cd: CD_DOWN(5.0, 4.0), cnt: CNT(1, 2), size: LIN(0, 0), duration: LIN(4.0, 5.0), summonSpeed: 240 },
  { name: '硫磺蜥', archetype: 'summon', rarity: 'common', pref: 'element', mods: ['burn'], cd: CD_DOWN(6.5, 5.0), cnt: CNT_UP(1), size: LIN(0, 0),
    duration: LIN(5.0, 6.0), burnMul: 0.3, summonSpeed: 180 },
  { name: '锡皮甲虫', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: ['knock'], cd: CD_DOWN(7.0, 5.5), cnt: CNT_UP(1), size: LIN(0, 0),
    knock: 120, duration: LIN(6.0, 7.0), summonSpeed: 160 },
  { name: '冰釉狐', archetype: 'summon', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: CD_DOWN(5.5, 4.2), cnt: CNT(1, 2), size: LIN(0, 0),
    duration: LIN(5.0, 6.0), chillMul: 0.6, summonSpeed: 230 },
  { name: '蜡壳蟾蜍', archetype: 'summon', rarity: 'uncommon', pref: 'summon', mods: [], cd: CD_DOWN(5.0, 3.8), cnt: CNT(2, 3), size: LIN(0, 0), duration: LIN(4.0, 5.0), summonSpeed: 220 },
  { name: '沥青傀儡', archetype: 'summon', rarity: 'rare', pref: 'engineer', mods: ['burn'], cd: CD_DOWN(6.5, 5.0), cnt: CNT(1, 2), size: LIN(0, 0),
    duration: LIN(6.0, 7.0), burnMul: 0.35, summonSpeed: 200 },
  { name: '云母雷蛛', archetype: 'summon', rarity: 'rare', pref: 'element', mods: ['knock'], cd: CD_DOWN(5.5, 4.2), cnt: CNT(2, 3), size: LIN(0, 0),
    knock: 100, duration: LIN(5.0, 6.0), summonSpeed: 280 },
  { name: '水银蛭', archetype: 'summon', rarity: 'rare', pref: 'ranged', mods: ['lifesteal'], cd: CD_DOWN(5.0, 3.8), cnt: CNT(2, 4), size: LIN(0, 0),
    duration: LIN(4.0, 5.0), lifesteal: 0.06, summonSpeed: 240 },
  { name: '革甲蟑卫', archetype: 'summon', rarity: 'rare', pref: 'melee', mods: ['knock', 'burn'], cd: CD_DOWN(7.5, 6.0), cnt: CNT(1, 3), size: LIN(0, 0),
    knock: 160, duration: LIN(7.0, 8.0), burnMul: 0.3, summonSpeed: 150 },
  { name: '霜壳螳螂', archetype: 'summon', rarity: 'epic', pref: 'element', mods: ['chill', 'knock'], cd: CD_DOWN(6.0, 4.5), cnt: CNT(2, 4), size: LIN(0, 0),
    knock: 90, duration: LIN(6.0, 7.0), chillMul: 0.55, summonSpeed: 220 },
  { name: '皮甲蜈蚣', archetype: 'summon', rarity: 'epic', pref: 'engineer', mods: ['knock', 'pierce'], cd: CD_DOWN(7.2, 5.6), cnt: CNT(1, 3), size: LIN(0, 0),
    knock: 150, duration: LIN(7.0, 8.0), summonSpeed: 170 },
  { name: '赤铜工蜂', archetype: 'summon', rarity: 'epic', pref: 'summon', mods: [], cd: CD_DOWN(4.8, 3.6), cnt: CNT(2, 4), size: LIN(0, 0), duration: LIN(4.0, 5.0), summonSpeed: 260 },
  { name: '蜡翅夜枭', archetype: 'summon', rarity: 'epic', pref: 'ranged', mods: ['burn', 'pierce'], cd: CD_DOWN(5.8, 4.4), cnt: CNT(2, 4), size: LIN(0, 0),
    duration: LIN(5.0, 6.0), burnMul: 0.3, summonSpeed: 280 },
  { name: '铅壳盾蟹', archetype: 'summon', rarity: 'epic', pref: 'melee', mods: ['knock', 'chill'], cd: CD_DOWN(7.4, 5.8), cnt: CNT(1, 2), size: LIN(0, 0),
    knock: 170, duration: LIN(7.0, 8.0), chillMul: 0.6, summonSpeed: 150 },
  { name: '万翎陨雀', archetype: 'summon', rarity: 'legendary', pref: 'summon', mods: ['burn', 'execute'], cd: CD_DOWN(7.0, 5.5), cnt: CNT(2, 4), size: LIN(0, 0),
    duration: LIN(8.0, 9.0), burnMul: 0.4, executeAt: 0.12, summonSpeed: 210 },
];

// ───────────────────────── turret（炮台）15 ─────────────────────────
const cc_turret: CatalogRow[] = [
  { name: '铜管哨枪', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: [], cd: LIN(3.2, 3.2), cnt: CNT_UP(1), size: LIN(240, 252), speed: 520, radius: 4, duration: LIN(6.0, 7.0) },
  { name: '汽阀速射台', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: [], cd: LIN(3.0, 3.0), cnt: CNT_UP(1), size: LIN(236, 248), speed: 540, radius: 4, duration: LIN(6.0, 7.0) },
  { name: '松脂火哨', archetype: 'turret', rarity: 'common', pref: 'engineer', mods: ['burn'], cd: LIN(3.4, 3.4), cnt: CNT_UP(1), size: LIN(250, 262),
    speed: 520, radius: 4, duration: LIN(6.5, 7.5), burnMul: 0.3 },
  { name: '沥青胶炮', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['slowzone'], cd: LIN(3.3, 3.3), cnt: CNT_UP(1), size: LIN(244, 256),
    speed: 500, radius: 5, duration: LIN(6.0, 7.0) },
  { name: '冰釉针塔', archetype: 'turret', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: LIN(3.0, 3.0), cnt: CNT_UP(1), size: LIN(240, 252),
    speed: 540, radius: 4, duration: LIN(6.0, 7.0), chillMul: 0.6 },
  { name: '锡壳双管台', archetype: 'turret', rarity: 'uncommon', pref: 'engineer', mods: ['knock'], cd: LIN(3.6, 3.6), cnt: CNT(1, 2), size: LIN(254, 266),
    speed: 540, radius: 4, knock: 130, duration: LIN(7.0, 8.0) },
  { name: '铆钉重机枪', archetype: 'turret', rarity: 'rare', pref: 'engineer', mods: ['pierce'], cd: LIN(3.2, 3.2), cnt: CNT(1, 2), size: LIN(264, 276),
    speed: 560, radius: 4, duration: LIN(7.0, 8.0) },
  { name: '蛛丝缚枪台', archetype: 'turret', rarity: 'rare', pref: 'melee', mods: ['web'], cd: LIN(3.5, 3.5), cnt: CNT(1, 2), size: LIN(258, 270), speed: 520, radius: 4, duration: LIN(6.5, 7.5) },
  { name: '水银毒液台', archetype: 'turret', rarity: 'rare', pref: 'element', mods: ['burn'], cd: LIN(3.4, 3.4), cnt: CNT(1, 2), size: LIN(260, 272),
    speed: 540, radius: 5, duration: LIN(7.0, 8.0), burnMul: 0.4 },
  { name: '蛾群引导塔', archetype: 'turret', rarity: 'rare', pref: 'summon', mods: [], cd: LIN(3.1, 3.1), cnt: CNT(1, 2), size: LIN(246, 258), speed: 520, radius: 4, duration: LIN(6.5, 7.5) },
  { name: '朱漆连珠楼', archetype: 'turret', rarity: 'epic', pref: 'engineer', mods: ['knock', 'burn'], cd: LIN(3.6, 3.6), cnt: CNT(1, 2), size: LIN(276, 288),
    speed: 560, radius: 5, knock: 110, duration: LIN(7.5, 8.5), burnMul: 0.3 },
  { name: '铬钢雷矛台', archetype: 'turret', rarity: 'epic', pref: 'engineer', mods: ['knock', 'pierce'], cd: LIN(3.4, 3.4), cnt: CNT(1, 2), size: LIN(280, 292),
    speed: 560, radius: 5, knock: 110, duration: LIN(7.0, 8.0) },
  { name: '霜火轮转塔', archetype: 'turret', rarity: 'epic', pref: 'element', mods: ['burn', 'chill'], cd: LIN(3.3, 3.3), cnt: CNT(1, 2), size: LIN(270, 282),
    speed: 560, radius: 5, duration: LIN(7.0, 8.0), burnMul: 0.3, chillMul: 0.6 },
  { name: '蜡壳工蜂巢', archetype: 'turret', rarity: 'epic', pref: 'summon', mods: ['pierce', 'lifesteal'], cd: LIN(3.5, 3.5), cnt: CNT(1, 2), size: LIN(272, 284),
    speed: 560, radius: 5, duration: LIN(7.0, 8.0), lifesteal: 0.05 },
  { name: '陨铁要塞', archetype: 'turret', rarity: 'legendary', pref: 'engineer', mods: ['burn', 'execute'], cd: LIN(3.8, 3.8), cnt: CNT(1, 3), size: LIN(300, 314),
    speed: 560, radius: 5, duration: LIN(8.0, 9.0), burnMul: 0.4, executeAt: 0.12 },
];

// ───────────────────────── aura（光环）15 ─────────────────────────
const cc_aura: CatalogRow[] = [
  { name: '炉渣暖圈', archetype: 'aura', rarity: 'common', pref: 'melee', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(70, 90), tick: 0.5, burnMul: 0.3 },
  { name: '冰壳凉气', archetype: 'aura', rarity: 'common', pref: 'element', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(66, 84), tick: 0.5, chillMul: 0.65 },
  { name: '锡箔静电', archetype: 'aura', rarity: 'common', pref: 'free', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(60, 76), tick: 0.45 },
  { name: '蜡油暖息', archetype: 'aura', rarity: 'uncommon', pref: 'element', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(80, 100), tick: 0.4, burnMul: 0.35 },
  { name: '汽阀排气场', archetype: 'aura', rarity: 'uncommon', pref: 'engineer', mods: ['knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(74, 94), knock: 110, tick: 0.5 },
  { name: '沥青浊云', archetype: 'aura', rarity: 'uncommon', pref: 'engineer', mods: ['burn', 'slowzone'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(76, 96), tick: 0.5, burnMul: 0.3 },
  { name: '寒铁霜幕', archetype: 'aura', rarity: 'rare', pref: 'element', mods: ['chill'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(86, 108), tick: 0.4, chillMul: 0.55 },
  { name: '铜绿熔炉', archetype: 'aura', rarity: 'rare', pref: 'engineer', mods: ['burn', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(82, 104), knock: 50, tick: 0.45, burnMul: 0.4 },
  { name: '白蜡回春圈', archetype: 'aura', rarity: 'rare', pref: 'melee', mods: ['lifesteal'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(70, 90), tick: 0.4, lifesteal: 0.05 },
  { name: '松脂雷暴圈', archetype: 'aura', rarity: 'epic', pref: 'element', mods: ['knock', 'burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(92, 116), knock: 90, tick: 0.38, burnMul: 0.35 },
  { name: '云母永冻', archetype: 'aura', rarity: 'epic', pref: 'element', mods: ['chill', 'web'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(90, 112), tick: 0.4, chillMul: 0.45 },
  { name: '蛾群护帷', archetype: 'aura', rarity: 'epic', pref: 'summon', mods: [], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(94, 118), tick: 0.4 },
  { name: '蛛丝禁行圈', archetype: 'aura', rarity: 'rare', pref: 'melee', mods: ['web', 'knock'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(84, 106), knock: 80, tick: 0.45 },
  { name: '蜡屑蛾幕', archetype: 'aura', rarity: 'epic', pref: 'summon', mods: ['burn'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(88, 110), tick: 0.4, burnMul: 0.35 },
  { name: '陨铁威压', archetype: 'aura', rarity: 'legendary', pref: 'melee', mods: ['burn', 'knock', 'execute'], cd: C(1, 1, 0), cnt: CNT_UP(1), size: LIN(100, 126),
    knock: 120, tick: 0.35, burnMul: 0.45, executeAt: 0.1 },
];

// ───────────────────────── burst（环形弹幕）15 ─────────────────────────
const cc_burst: CatalogRow[] = [
  { name: '陶珠喷泉', archetype: 'burst', rarity: 'common', pref: 'free', mods: [], cd: CD_DOWN(2.0, 1.5), cnt: CNT(4, 6), size: LIN(200, 240), speed: 420 },
  { name: '蜡屑火花环', archetype: 'burst', rarity: 'common', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.2, 1.6), cnt: CNT(4, 6), size: LIN(190, 230), speed: 400, burnMul: 0.25 },
  { name: '铆钉喷泉', archetype: 'burst', rarity: 'common', pref: 'ranged', mods: [], cd: CD_DOWN(1.8, 1.3), cnt: CNT(6, 8), size: LIN(180, 220), speed: 460, radius: 3 },
  { name: '冰釉屑轮', archetype: 'burst', rarity: 'uncommon', pref: 'element', mods: ['chill'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(6, 8), size: LIN(200, 240), speed: 420, chillMul: 0.6 },
  { name: '云母针环', archetype: 'burst', rarity: 'uncommon', pref: 'ranged', mods: ['pierce'], cd: CD_DOWN(1.9, 1.4), cnt: CNT(6, 9), size: LIN(210, 250), speed: 440 },
  { name: '锡壳爆珠环', archetype: 'burst', rarity: 'uncommon', pref: 'engineer', mods: ['knock'], cd: CD_DOWN(2.4, 1.7), cnt: CNT(4, 6), size: LIN(190, 230), speed: 380, knock: 120 },
  { name: '松脂烈焰轮', archetype: 'burst', rarity: 'rare', pref: 'element', mods: ['burn'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(8, 12), size: LIN(220, 260), speed: 400, burnMul: 0.3 },
  { name: '铜绿雷球环', archetype: 'burst', rarity: 'rare', pref: 'element', mods: ['knock', 'burn'], cd: CD_DOWN(2.3, 1.6), cnt: CNT(6, 10), size: LIN(210, 250),
    speed: 420, knock: 100, burnMul: 0.25 },
  { name: '霜蜡轮', archetype: 'burst', rarity: 'rare', pref: 'element', mods: ['burn', 'chill'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(6, 10), size: LIN(220, 260),
    speed: 410, burnMul: 0.25, chillMul: 0.6 },
  { name: '锡箔流星雨', archetype: 'burst', rarity: 'epic', pref: 'element', mods: ['burn'], cd: CD_DOWN(1.9, 1.3), cnt: CNT(10, 16), size: LIN(240, 290), speed: 440, burnMul: 0.3 },
  { name: '黑曜虚空环', archetype: 'burst', rarity: 'epic', pref: 'ranged', mods: ['pierce', 'knock'], cd: CD_DOWN(2.2, 1.5), cnt: CNT(8, 12), size: LIN(250, 300), speed: 460, knock: 130 },
  { name: '赤蜡血月轮', archetype: 'burst', rarity: 'epic', pref: 'melee', mods: ['lifesteal', 'burn'], cd: CD_DOWN(2.0, 1.4), cnt: CNT(8, 14), size: LIN(230, 280),
    speed: 420, burnMul: 0.25, lifesteal: 0.05 },
  { name: '蜡翅蛾潮', archetype: 'burst', rarity: 'epic', pref: 'summon', mods: ['chill'], cd: CD_DOWN(2.1, 1.5), cnt: CNT(8, 12), size: LIN(226, 274), speed: 410, chillMul: 0.6 },
  { name: '云母花火', archetype: 'burst', rarity: 'rare', pref: 'free', mods: [], cd: CD_DOWN(1.95, 1.4), cnt: CNT(8, 12), size: LIN(210, 256), speed: 430 },
  { name: '陨铁万花轮', archetype: 'burst', rarity: 'legendary', pref: 'ranged', mods: ['burn', 'knock', 'execute'], cd: CD_DOWN(1.8, 1.2), cnt: CNT(12, 18), size: LIN(260, 320),
    speed: 460, knock: 110, burnMul: 0.3, executeAt: 0.1 },
];

const CC: readonly CatalogRow[] = [...cc_bolt, ...cc_missile, ...cc_orbit, ...cc_nova, ...cc_chain, ...cc_beam, ...cc_zone, ...cc_lob, ...cc_boomerang, ...cc_summon, ...cc_turret, ...cc_aura, ...cc_burst];

/** 已有目录武器（weapons.ts，v0.9 起 156 把）各原型的把数：新 id 从其后接着排 */
const EXISTING_COUNT: Readonly<Record<Archetype, number>> = {
  bolt: 13,
  missile: 13,
  orbit: 12,
  nova: 13,
  chain: 12,
  beam: 13,
  zone: 13,
  lob: 12,
  boomerang: 12,
  summon: 12,
  turret: 6,
  aura: 12,
  burst: 13
};
/** 把一批行数据按原型计数 */
function countByArch(rows: readonly CatalogRow[]): Map<Archetype, number> {
  const m = new Map<Archetype, number>();
  for (const r of rows) m.set(r.archetype, (m.get(r.archetype) ?? 0) + 1);
  return m;
}
const ORDER: readonly Archetype[] = ['bolt', 'missile', 'orbit', 'nova', 'chain', 'beam', 'zone', 'lob', 'boomerang', 'summon', 'turret', 'aura', 'burst'];
const codexCount = countByArch(CODEX);
/** v1.9 扩展精选：保留拥有独立修饰组合、双词条与剧情标志的 39 把扩展精造武器（从原 400 把中剔除同质化数值克隆） */
const CURATED_V12_IDS: ReadonlySet<string> = new Set([
  'g_bolt_18','g_bolt_19','g_bolt_22','g_bolt_25','g_bolt_30','g_bolt_36','g_missile_22','g_missile_25','g_orbit_24','g_orbit_26','g_nova_24','g_nova_26',
  'g_chain_18','g_chain_19','g_chain_25','g_beam_18','g_beam_21','g_zone_19','g_zone_24','g_zone_30','g_lob_21','g_lob_22',
  'g_boomerang_21','g_boomerang_24','g_summon_13','g_summon_21','g_summon_28','g_summon_30','g_summon_35','g_turret_18','g_turret_19',
  'g_turret_20','g_turret_23','g_aura_20','g_aura_21','g_burst_22','g_burst_25','g_missile_41','g_beam_31','g_lob_35',
  'g_boomerang_39','g_summon_49','g_turret_26',
]);

/** Codex 批各原型的起始序号 = 已有把数 + 1 */
const codexFirst = new Map<Archetype, number>(ORDER.map((a) => [a, EXISTING_COUNT[a] + 1]));
/** CC 批各原型的起始序号 = 已有把数 + Codex 把数 + 1 */
const ccFirst = new Map<Archetype, number>(ORDER.map((a) => [a, EXISTING_COUNT[a] + (codexCount.get(a) ?? 0) + 1]));
export const V12_CODEX_WEAPONS: readonly CatalogWeapon[] = buildCatalog(CODEX, codexFirst).filter((w) => CURATED_V12_IDS.has(w.id));
export const V12_CC_WEAPONS: readonly CatalogWeapon[] = buildCatalog(CC, ccFirst).filter((w) => CURATED_V12_IDS.has(w.id));
/** v1.9 精选扩展目录武器（39 把独立机制精造） */
export const V12_WEAPONS: readonly CatalogWeapon[] = [...V12_CODEX_WEAPONS, ...V12_CC_WEAPONS];

