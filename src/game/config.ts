/**
 * 全局数值配置。
 * 与平衡性相关的"全局"常量集中在此；武器、敌人各自的数值表放在对应模块中，
 * 后续可整体迁移为 JSON 数据驱动。
 */
export const CONFIG = {
  /**
   * 单个模拟子步的最大时长（秒），帧时间较长时拆成多个子步，保证碰撞稳定。
   * 拆分时按 ceil(dt / maxSubstep - substepSlack) 计算子步数：rAF 的 dt 受 performance.now 0.1ms 精度影响，
   * 60Hz 下常见 16.7ms（略大于 1/60 ≈ 16.667ms），不留余量会被判成 2 子步，整套模拟白跑一遍。
   */
  maxSubstep: 1 / 60,
  /**
   * 子步数量化余量（以 maxSubstep 为单位）：dt ≤ maxSubstep × (1 + slack) 仍按 1 子步处理，
   * 即单子步最长约 17.0ms，碰撞稳定性与 1/60 无实质差别；60Hz 下（16.6~16.9ms 抖动）几乎恒为 1 子步。
   */
  substepSlack: 0.02,
  /**
   * 单帧最多拆多少个子步。v0.9.5：8 → 3。CC 审计：每个子步都完整跑网格重建+分离+全部武器，
   * 掉帧时子步数随 dt 反向放大（10fps → 8 步）形成正反馈，是「玩一会儿卡死」的主因。
   * 封顶 3 后最坏帧模拟成本 8× → 3×；超出的时间按 maxFrameTime 截断（已放宽到 0.25）。
   */
  maxSubsteps: 3,
  /**
   * 单帧可处理的最大时长，防止切后台回来后时间"爆炸"。
   * v0.8.5：0.1 → 0.25。手机发热降频到 10fps 以下时，0.1 的上限会让游戏时间比真实时间慢
   * （实测 6.7fps 下 2 秒真实时间只推进 1.3 秒游戏时间），表现为「越玩越慢」。
   * simulate 按 maxSubstep 拆子步，放宽到 0.25 不会穿模；超过 0.25 视为切后台，仍然截断。
   */
  maxFrameTime: 0.25,

  player: {
    radius: 13,
    maxHp: 100,
    speed: 165,
    pickupRange: 70,
    /** 受击后的无敌时间（v0.7 0.5 → 0.6：被围时多一口气） */
    invulnTime: 0.6,
  },

  /** 触屏（虚拟摇杆）移动：手机镜头是 0.55×，同样的世界速度在屏幕上显得慢，所以摇杆推力更激进 */
  touchMove: {
    /** 推满时的速度倍率（桌面 1）；v0.8.2 1.18 → 1.4（子涵反馈还是慢） */
    maxMul: 1.4,
    /** 推力曲线指数（<1 = 轻推就能接近全速；1 = 线性） */
    gamma: 0.5,
  },

  gem: {
    /** 吸附加速度 */
    magnetAccel: 1500,
    /** 场上宝石上限，超出后合并到已有宝石，避免性能问题 */
    maxCount: 350,
  },

  chest: {
    /** 宝箱回复比例（按最大生命）。v1.2.0：0.3 → 0.18（下调到原来的 60%，子涵：回血特别快） */
    healRatio: 0.18,
    radius: 14,
    /** 大宝箱（第二 Boss 掉落）：回复比例与半径（0.6 → 0.36） */
    bigHealRatio: 0.36,
    bigRadius: 22,
  },

  waves: {
    /** 每波时长（秒） */
    duration: 60,
    /** Boss 时间表（秒）：依次为烬王、烬之母，每个只触发一次 */
    /** v0.9：8 个 Boss，每 ~75 秒一个（5:00 起到 13:15）；撤离在 15:00 */
    /** v1.0：旧章 8 场（5:00~15:30）+ 外环远征 8 场（16:30~27:00）；15:30 旧终 Boss 死后可选继续 */
    bossTimes: [300, 390, 480, 570, 660, 750, 840, 930, 990, 1080, 1170, 1260, 1350, 1440, 1530, 1620],
    /** 场上敌人数量上限 */
    maxEnemies: 420,
    /** 刷怪点距离屏幕边缘的额外距离 */
    spawnMargin: 70,
  },

  /**
   * 风暴收缩圈（烬环）：以出生点 (0,0) 为圆心的安全区，按固定节拍乘法收缩。
   *
   * 平衡护栏（Boss 战必须在圈内打）：要求 300s / 600s Boss 出现时安全半径 ≥ 0.55 × 1500 = 825px。
   * 规格原定 R0 = 1500 时按 12%/分钟 收缩：300s 只剩 0.88^5 ≈ 0.528 R0 ≈ 792px，
   * 600s 已触底 0.30 R0 = 450px，两档都不够。保留「每分钟 12%、下限 0.30、约第 10 分钟到位」的节奏，
   * 改为放大 R0 = 2800：300s ≈ 0.528 × 2800 ≈ 1478px（≈0.99 × 1500），
   * 600s 触底 0.30 × 2800 = 840px（≈0.56 × 1500），两档均满足 ≥ 825px。
   */
  storm: {
    /** 初始安全半径（px）：3 分钟关卡由 2800 × 0.75 = 2100 */
    initialRadius: 2100,
    /** 收缩节拍（秒）：每 45 秒收缩一次（45s / 90s / 135s，共 3 次触底） */
    shrinkInterval: 45,
    /** 每次收缩后的半径比例（0.88 = 收缩 12%，乘法累计） */
    shrinkRatio: 0.88,
    /** 半径下限（相对 R0）：0.88^3 ≈ 0.6815 < 0.682，第 3 次（135s）触底至 ~1432px */
    minRatio: 0.682,
    /** 每次收缩的过渡时长（秒）：边界在此时间内缓动到新半径，避免瞬间吞没玩家 */
    shrinkDuration: 4,
    /** 圈外烬烧：每秒损失最大生命的比例（真实伤害，无视甲壳减免与无敌帧） */
    outsideDpsRatio: 0.04,
    /** 圈外烬烧跳伤间隔（秒）：每跳 = 最大生命 × 4% × 0.5 */
    outsideTick: 0.5,
    /** 刷怪 / 事件落点钳制时距边界的内缩量（px），保证落点完整处于圈内 */
    spawnInset: 48,
  },

  /**
   * 信用点（CREDIT）：跨局累积的元货币，每局结束结算一次。
   * credits = floor(本局累计经验 × xpRatio × 异变倍率 + 存活秒数 × perSecond)
   */
  credits: {
    /** 本局累计经验 → 信用点的折算比例（再乘异变信用点倍率） */
    xpRatio: 0.5,
    /** 每存活 1 秒获得的信用点（不吃异变倍率） */
    perSecond: 1,
    /** v1.0（Codex）：每击败一个不同 Boss 的奖励 */
    perBoss: 70,
    /** 有效局（存活 ≥60s 或击杀 ≥20）失败保底 */
    guaranteeRun: 90,
    /** 非有效局但正常战败的最低到账 */
    guaranteeShort: 20,
    /** 有效局判定：最短存活秒数 */
    validSeconds: 60,
    /** 有效局判定：最少击杀 */
    validKills: 20,
  },

  /**
   * 撤离（v0.6 胜利结局）：第 600s 的烬之母被击杀后在其尸体处部署撤离信标，坚守满时长即撤离成功。
   * 结算：floor((累计经验 × 0.5 × 异变倍率 + 存活秒数 + 合约奖励) × creditMul)，撤离倍率乘在总和上。
   */
  evac: {
    /** 坚守时长（秒）：玩家在信标圈内才累积，离圈暂停但不清零 */
    holdTime: 60,
    /** 信标圈半径（px） */
    radius: 130,
    /** 撤离阶段刷怪强度倍率（3 分钟关卡坚守 10 秒，由 1.5 调至 1.25 避免杀完 Boss 残血暴毙） */
    spawnMul: 1.25,
    /** 撤离成功的信用点倍率（与异变倍率乘算，乘在含合约奖励的总和上） */
    creditMul: 2,
    /** 撤离成功到进入结算的演出时长（秒） */
    outroTime: 1.8,
  },

  /**
   * 每局随机合约：开局（进异变屏时）从合约池抽 1 条，只影响本局，不写存档。
   * 达成奖励在撤离 ×2 之前加入信用点结算。
   */
  contract: {
    /** 达成奖励（信用点） */
    bonus: 100,
    /** 精英猎手：击杀精英数（普通精英 + 任意词缀精英都算，Boss 不算） */
    eliteKills: 3,
    /** 清道夫：累计击杀数 */
    totalKills: 300,
    // v1.8.0：首幕按不同被动与道具件数计，后四幕仍按道具件数或被动总等级计
    passiveCount: 4,
    fullKitItems: 5,
    fullKitPassiveLevels: 8,
  },

  /**
   * 基地改装树 v1：花信用点永久强化，等级写入存档。
   * 每个节点的最高等级 = prices 长度；效果只在 Passives.computeModifiers 中结算。
   */
  base: {
    /** 淬火核心：全局武器伤害 +5%/级，最高 5 级 */
    damage: {
      step: 0.05,
      prices: [150, 300, 600, 1000, 1600],
    },
    /** 扩容背包：被动栏位 6 → 7 → 8 → 9，最高 3 级 */
    slots: {
      /** 未改装时的被动栏位数 */
      baseSlots: 6,
      step: 1,
      prices: [200, 450, 900],
    },
    /** 开箱技巧：宝箱回血比例 +4.8%/级（普通宝箱 0.18 → 0.42 封顶），最高 5 级。
     * v1.2.0：与宝箱基础比例一起下调到原来的 60%（原 +8%/级、0.3 → 0.7） */
    chest: {
      step: 0.048,
      /** 普通宝箱回血比例上限 */
      cap: 0.42,
      /** 大宝箱同样吃加成，上限为原来的 60%（原上限是回满） */
      bigCap: 0.6,
      prices: [120, 240, 480, 800, 1300],
    },
  },

  render: {
    gridSize: 64,
    emberCount: 90,
    maxParticles: 1800,
    maxFloatTexts: 120,
  },
} as const;

/** v1.6：越级出征补给——关卡序号每满 6 关，初始武器开局多 1 级（最多 2 级；前 6 关不加） */
export function startWeaponBonusLevels(levelIndex: number): number {
  return Math.min(2, Math.floor(Math.max(0, levelIndex) / 6));
}

/**
 * v1.6：近战 / 光环开局的额外补给。第 11~25 关试玩里，60 秒内死的局集中在环绕（骑士、吸血鬼）和新星（壁垒）开局，
 * 受伤来源过半是远程小怪的弹——够不着。从第 7 关起，这类初始武器再多升 1 级，先把逼近的怪清掉。
 */
export function startWeaponMeleeBonus(levelIndex: number, startWeaponId: string): number {
  return levelIndex >= 6 && isShortRangeStartWeapon(startWeaponId) ? 1 : 0;
}

/** 初始武器是否「贴身才打得到」：环绕、新星、光环三个原型（回旋镖能扔出去，不算） */
export function isShortRangeStartWeapon(id: string): boolean {
  return /^(g_)?(orbit|nova|aura)/.test(id);
}

/** v1.6：关卡经验系数——敌人血量按每关 +3.5% 变厚，经验也按同幅度补回，否则中后期升级越来越慢 */
export function levelXpMul(levelIndex: number): number {
  return 1 + 0.035 * Math.max(0, levelIndex);
}

export function xpToNextLevel(level: number): number {
  const n = level - 1;
  return Math.floor(5 + n * 6 + Math.pow(n, 1.6) * 1.5);
}
