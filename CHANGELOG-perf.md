# 移动端性能优化改动说明（CHANGELOG-perf）

> **说明口径**
> - 本文档基于未提交改动 `tmp-perf/all.diff`（31 个文件，`+1157 / -652`）、评审报告 `REVIEW.md` 与 `tmp-perf/` 现有脚本整理，**未改动任何源码，也未运行 tsc / build / 测量脚本**。
> - **关于「前后数字」**：改前基线取自 `REVIEW.md`（手机竖屏 390×844、DPR=2、zoom≈0.55、高压帧 322 敌 + 1 Boss + 6 武器 + 196 宝石 + 816 粒子 + 87 飘字 + 80 弹 Mock Canvas2D 口径）。由于 `tmp-perf/` 目录中只保留了测量脚本（`bench.mjs`、`profile-sim.mjs`）与 diff，**未留存改后脚本输出记录**，凡无现成改后实测日志的条目均如实标注「未复测」，仅对代码常量变更或现存构建产物可静态核对的数字予以标明。

---

## 一、优化改动明细

### 1. 移除战斗热路径与 UI 页面的 `shadowBlur`

- **问题**：飘字（`shadowBlur = 3`）、HUD 文字（`shadowBlur = 4`）、连杀数字（`shadowBlur = 18`）、技能键就绪发光（`shadowBlur = 16`）、血月条边框、按钮激活态及升级/异变选中卡片（`shadowBlur = 18~28`）高频开启高斯模糊，在 iOS Safari 与中低端安卓 Skia 2D 上每帧触发大量独立模糊缓冲甚至软件回退。
- **改法**：
  - `FloatingText.ts`：去掉 `shadowBlur = 3` / `shadowOffsetY = 1`，改为两遍 `fillText`（先以 `rgba(0,0,0,0.82)` 在 `y + 1` 处绘制阴影底，再按颜色绘制前景字）；空列表早退。
  - `widgets.ts`：`drawText` 移除 `shadowBlur`——`s.glow` 改用圆角半透明 `strokeText`（`alpha * 0.28`，`lineWidth = max(2, glowBlur * 0.25)`），`s.shadow` 改用 `rgba(0,0,0,0.78)` 偏移 `y + 1` 的 `fillText`；`drawEmberButton` 激活态 `shadowBlur = 20` 改为双层半透明描边（`lineWidth = 8` 与 `3`）。
  - `HUD.ts`：连杀 `×N` 与技能键就绪外发光由 `shadowBlur = 18 / 16` 改为 `lighter` 混合下绘制预渲染 `drawGlow()` 贴图；血月槽脉冲外发光改用双层不同透明度 `strokeRect`（`lineWidth = 5` 与 `1.5`）。
  - `LevelUpScreen.ts` / `MutationScreen.ts`：卡片选中态 `shadowBlur = 28 / 18~26` 改为双层半透明外框 `strokeRect`。
- **文件**：
  - `src/render/FloatingText.ts`
  - `src/ui/widgets.ts`
  - `src/ui/HUD.ts`
  - `src/ui/LevelUpScreen.ts`
  - `src/ui/MutationScreen.ts`
- **前后数字**：
  - 高压帧 `shadowDrawCalls`：改前 **99 次/帧**（飘字 87 + HUD 12） → 改后 **未复测**（代码中已移除全部 5 个文件的 `shadowBlur` 设置，预期降为 0；飘字 `fillText` 调用数因两遍绘制理论由 87 增至 174）。
- **没验证什么**：
  - 未跑 `tmp-perf/bench.mjs` 复核 `shadowDrawCalls` 与总 `drawCalls` 变化。
  - 未在真机/浏览器截图对比暗色地面与高密度弹幕下飘字、HUD、血月条、升级/异变卡片和按钮激活态的可读性与发光观感。

---

### 2. 修复地面瓦片 6.25× 过绘、缓存章节贴图引用与缩小暗角画布

- **问题**：`Background.drawBiome` 计算瓦片索引为 `Math.floor(l/T) - 1` 至 `Math.ceil(r/T) + 1`，竖屏 709×1535 可见区域在 `BIOME_TILE = 1500` 下本只需 ≤4 块，实际常态绘制 25 块、切章淡入绘制 50 块；同时每帧新建 `tile` 闭包、反复拼接章节贴图路径并在 `resize` 时重建全屏尺寸暗角离屏画布。
- **改法**：
  - 将 `tile` 闭包抽为类方法 `drawBiomeTiles`，索引收紧为 `[Math.floor(l / BIOME_TILE), Math.floor(r / BIOME_TILE)]`（`y` 轴同理），提前计算 `sw/sh/half/sx/cx`。
  - 模块顶层预拼 `BIOME_SRCS` 数组，实例内缓存 `curBiomeImg` / `curBiomeIdx` 避免每帧查表；`prev` 淡入增加 `prev.naturalWidth > 0` 判空。
  - `buildVignette()` 改为固定 `256×256` 离屏画布，全局只建一次，`resize` 时不再重建。
- **文件**：
  - `src/render/Background.ts`
- **前后数字**：
  - 常态地面瓦片 `drawImage`：改前 **25 块/帧** → 改后 **未复测**（按 `709×1535` 视口与 `1500` 瓦片推算为 ≤4 块）。
  - 切章双层淡入瓦片 `drawImage`：改前 **50 块/帧** → 改后 **未复测**（推算 ≤8 块）。
  - 暗角离屏画布尺寸：改前随视口宽高（手机 390×844）每次 `resize` 重建 → 改后常量固定 `256×256`（仅建一次）。
- **没验证什么**：
  - 未在浏览器移动镜头、边缘缩放（不同 `zoom`）和切章淡入过渡时实测检查是否有黑缝或裁切瑕疵。
  - 未验证 256×256 拉伸全屏暗角在竖屏高分屏上是否出现可见色带（banding）。

---

### 3. 移除开局 272 张同步离屏画布预热、改为按关异步预载与 `img.decode()` 门禁、统一图片入口及切局释放缓存

- **问题**：
  - `new World()` 同步执行 `prewarmCreatureLayers()`，在首帧一次性创建 272 张离屏画布（34.79 MB RGBA）并并发发起 24 张贴图请求（全套普通怪 + 全部 10 个 Boss），`NO_AFFIX_KINDS` 遗漏 14 个新 Boss 导致每个大 Boss 按词缀烘焙 5 份。
  - `assets.ts` 未调用 `img.decode()`，大图首帧上屏会阻塞主线程同步解码 20~60 ms。
  - 各类 `whiteCache` 与 `tintCache`（上限 240、原图最大 320×320）跨局只增不减；`Items.ts` 与 `summonSprites.ts` 各自维护独立图片缓存；`CharacterScreen.ts` 裁剪条件重复加减 `this.scroll` 导致视口外角色也被提前加载和绘制；触屏端矢量精灵超采样倍率 `SPRITE_RES` 仍锁死 3。
- **改法**：
  - 移除 `prewarmCreatureLayers()`，替换为 `preloadLevelSprites(enemyKinds, bossKinds)` + `preloadHeroSprite(id)`，在进入异变选卡屏（`main.ts`）与 `new World()` 时仅按当前关敌人池 + 本关 Boss + 当前主角异步预载；矢量怪改为首次登场时惰性 `buildLayer`；新增 `isNoAffixKind()` 按 `def.isBoss === true || kind === 'elite'` 判定。
  - `assets.ts` 引入 `decoded = new WeakSet<HTMLImageElement>()`，加载图片时调用 `img.decode()`，解码成功（或异常兜底 `load` 完成）后才对调用方返回 `img`；补充 `typeof Image === 'undefined'` 与 `BASE_URL` 防御。
  - `bossSprites.ts` / `enemySprites.ts` / `heroSprites.ts` / `weaponSprites.ts` 分别新增按需预载与 `clear*Cache()`（清空前主动将离屏 canvas `width = height = 0` 促发 Safari 显存回收），并在 `main.ts` 的 `startRun()` 与返回主菜单时统一调用。
  - `weaponSprites.ts` 将 `TINT_MAX` 由 240 降至 64、单张着色画布尺寸上限锁至 `TINT_SIZE = 96`（96×96），满上限时调用 `clearWeaponTintCache()`。
  - `spriteCache.ts` 根据触屏检测（`pointer: coarse` 或 `maxTouchPoints > 0`）将触屏端 `SPRITE_RES` 由 3 降至 2（像素量减少约 55.6%）。
  - `summonSprites.ts` 与 `Items.ts` 删除自建 `Map` 缓存，统一改走 `assets.ts` 的 `loadImage()`。
  - `CharacterScreen.ts` 修正滚动网格裁剪条件：使用 `gridTop = portrait ? 92 : 84` 并直接用屏幕坐标 `r.y + r.h < gridTop || r.y > gridTop + this.gridH` 过滤，避免加载/绘制视口外角色立绘。
- **文件**：
  - `src/game/World.ts`
  - `src/main.ts`
  - `src/render/creatures.ts`
  - `src/render/assets.ts`
  - `src/render/bossSprites.ts`
  - `src/render/enemySprites.ts`
  - `src/render/heroSprites.ts`
  - `src/render/spriteCache.ts`
  - `src/render/weaponSprites.ts`
  - `src/render/summonSprites.ts`
  - `src/systems/Items.ts`
  - `src/ui/CharacterScreen.ts`
- **前后数字**：
  - `new World()` 同步离屏画布：改前 **272 张（34.79 MB RGBA）** → 改后 **未复测**（已删除同步预热，设计目标为 0）。
  - `new World()` 并发图片请求：改前 **24 张** → 改后 **未复测**（改为仅当前关敌人池 + 本关 Boss + 主角）。
  - `weaponSprites` `tintCache` 上限：配置常量由 `240 张 × 原图尺寸（最坏 320×320 ≈ 96 MB）` → `64 张 × 96×96（最坏 ≈ 2.25 MB）`。
  - 触屏 `SPRITE_RES`：配置常量由 `3` → `2`。
- **没验证什么**：
  - 未跑 `tmp-perf/bench.mjs` 核对 `startup.offscreenCanvases` / `startup.imageRequests`。
  - 未在弱网或 iOS Safari 真机验证 `img.decode()` 门禁是否导致新怪/Boss/选角图/道具图/召唤物首见闪烁或偶发不显示（尤其是 `decode()` reject 兜底路径）。
  - 未用 DevTools 内存快照验证连续开 3~5 局后白剪影与着色缓存显存是否真正释放、无阶梯上涨。
  - 注意：`creatures.ts` 新增导出的 `isNoAffixKind()` 当前未在仓库其他位置被调用，仅为清理旧 `NO_AFFIX_KINDS` 后的保留辅助函数。

---

### 4. 弹体立体精灵 LRU 缓存、消除逐弹 `clip()` / 渐变与合并 `lighter` 遍

- **问题**：玩家每颗子弹每帧执行 `ctx.save(); ctx.clip()` + 两次路径构建 + 4 次 fill/stroke；`streak` 与 `smoke` 尾迹每颗每帧 `createLinearGradient`；`smoke` / `sparkle` 弹头火花、冰缓怪冷光、尖叫蓄力光晕、`Frost` 冰锥、矢量怪 `glow()` 均逐实体切换 `lighter ↔ source-over`；且 `Renderer.ts` 存在空切 `lighter` 的冗余代码。
- **改法**：
  - `Renderer.ts` 新增 `bulletSpriteCache`（LRU 上限 64，`BULLET_SPRITE_RES = 2`，淘汰时归零 canvas 宽高），按 `shape|color|stretchQ|rBucket`（半径量化到 2px 档、最小 4，拉伸量化到 0.1 档、最小 5）将弹体 `clip`+明暗+高光+描边离屏烘焙一次，每帧仅单次 `drawImage`（0 次 `clip`；无 `document` 时回退 `drawBulletLegacy`）。
  - `streak` 尾迹由每弹 `createLinearGradient` 改为两段透明线段（alpha `0.45` / `0.16`）；`smoke` 火尾移除 `createLinearGradient`，与弹头火花一起抽到独立统一 `lighter` 遍 `drawProjectileGlow()`，用双层半透明三角形（`v.color` + `#ffd27a`）替代渐变。
  - 将 `e.chilled` 冰缓冷光与 `e.screamPhase === 'channel'` 尖叫蓄力光晕从 `drawEnemy` 移入 `drawEnemyGlow` 统一 `lighter` 遍。
  - 删除 `drawWorld` 中多余的连续 `globalCompositeOperation` 赋值，并对 `drawBossPropsOver`、`world.enemies`、`world.enemyProjectiles`、`world.gems` 增加非空判断后再切 `lighter`。
  - `Frost.ts` 将 `draw()` 拆为「全冰锥辉光+冷雾（单次 `lighter` 遍）」与「全冰锥锥身（`source-over` 遍）」两遍。
  - `creatures.ts` 矢量怪内部 `glow()` 移除 `lighter ↔ source-over` 切换，改为在 `source-over` 下直接叠径向亮色贴图。
- **文件**：
  - `src/render/Renderer.ts`
  - `src/weapons/Frost.ts`
  - `src/render/creatures.ts`
- **前后数字**：
  - 80 弹 `clip()`：改前 **80 次/帧** → 改后 **未复测**（热路径已无 `clip()`，仅离屏烘焙首次触发）。
  - 80 弹 `createLinearGradient`：改前 **40 次/帧** → 改后 **未复测**（预期 0）。
  - 高压帧 `gcoChanges`（混合模式切换）：改前 **178 次/帧**（80 弹占 132 次） → 改后 **未复测**。
- **没验证什么**：
  - 未跑 `tmp-perf/bench.mjs` 核实 `clipCalls`、`linearGrads`、`gcoChanges` 实际数值。
  - 未在浏览器逐一核对全部弹体造型（`needle/dart/shard/blob/star/leaf/disc/ring/spark`）与 4 种尾迹（`streak/smoke/sparkle/spiral`）的缩放锐度、颜色明暗和叠层顺序。
  - 未在低端安卓 WebView 实测多张小离屏弹体 canvas 切换纹理是否快于矢量直绘（参见 `REVIEW.md` 反方意见 #4）。
  - 未验证 `creatures.ts` `glow()` 改为 `source-over` 后，矢量怪眼部与光环的发光亮度是否明显变暗。

---

### 5. 重构三级性能降级策略（`perfLevel 0 / 1 / 2`）与动态粒子上限 / 动态 DPR

- **问题**：原有 `perfLevel 0 → 1` 仅使余烬密度减半（总绘制调用仅 -2.1%），到 2 档仍锁死 DPR=2（390×844 下 132 万像素）、粒子上限 1,800、辉光与弹尾全开，低端机帧率失守后无有效减负通道。
- **改法**：
  - `Renderer.ts` 重构三档：
    - `perfLevel = 0`：`background.density = 1`，全特效，`maxDpr = 2`。
    - `perfLevel = 1`：`background.density = 0` 且 `drawAtmosphere` 跳过余烬；跳过宝石辉光；`drawEnemyGlow` 跳过普通无状态小怪的底辉光（保留 Boss、词缀怪、`elite`、蓄力/自爆预警怪、灼烧怪，以及冰缓冷光与尖叫蓄力光晕）。
    - `perfLevel = 2`：`maxDpr()` 降至 `1.35`（跨入/退出 2 档时调用 `applyCanvasResolution()` 实时重设 `canvas.width/height`）；跳过世界地面网格 `drawGridWorld`；跳过玩家弹体尾迹（含 `smoke` 火尾）与子弹地面投影。
  - `Particles.ts` 新增 `setMax(limit)` 动态限制上限，且在上限下调、现存粒子超标时立即回收最旧的非 `ring` 粒子回池。
  - `main.ts` 新增 `syncPerfToWorld()` / `applyPerfLevel()`，按 `[CONFIG.render.maxParticles (1800), 600, 300]` 将粒子上限同步到 `world.particles`，并在 `startRun()` 与自动降级处调用。
- **文件**：
  - `src/render/Renderer.ts`
  - `src/render/Particles.ts`
  - `src/main.ts`
- **前后数字**：
  - `perfLevel 0 → 1` 绘制调用降幅：改前 **2,090 → 2,045（-2.1%）** → 改后 **未复测**。
  - `perfLevel 2` 画布像素（以 390×844、DPR=2 计算）：改前 `780×1688 = 1,316,640 px` → 改后 `floor(390×1.35) × floor(844×1.35) = 526×1139 = 599,114 px`（理论 **-54.5%**，未在真机复测帧率收益）。
  - 粒子上限配置：改前全档固定 `1,800` → 改后 `[1800, 600, 300]`。
- **没验证什么**：
  - 未跑 `bench.mjs` 验证 `level0 / level1 / level2` 三档实际绘制调用与像素数。
  - 未在真机验证降级到 `perfLevel 2` 动态改 `canvas.width/height` 时是否出现一帧黑屏闪烁、HUD/触控坐标错位或 DPR 1.35 下文字糊边。
  - 未验证“触屏首 0.5 秒自动落入 `perfLevel 1`”对高配手机（如高端 iPhone）视觉体验的影响。

---

### 6. 缓存战斗与菜单高频 `CanvasGradient` 及武器图标圆底贴图

- **问题**：焦土（`emberPatches`）、遮光板板影（`shadowGrad` 键里拼了已被 `rotate` 抵消的 `angle` 导致缓存失效）、撤离地面圈、撤离光柱、补给箱光柱、标题页主角光晕与遮罩渐变、以及 HUD 每把武器槽圆底均在每帧重复 `createLinearGradient` / `createRadialGradient`。
- **改法**：
  - `Renderer.ts`：在实例内分别缓存单位坐标/局部坐标渐变 `emberPatchGrad`、`boardShadowGrad`（删除原失效的模块级 `shadowGrad` Map）、`evacZoneGrad`、`evacBeamGrad`、`crateBeamGrad`，绘制时用 `translate` / `scale` / `globalAlpha` 复用。
  - `weaponSprites.ts`：将武器槽深色径向圆底预渲染至 `64×64` 离屏画布 `roundBgCanvas`（全局 1 次），替代 `drawWeaponSprite` 每次新建 `createRadialGradient`。
  - `TitleScreen.ts`：主角背后径向光晕改为调用预渲染 `drawGlow()`；阅读压暗两层线性渐变 `scrimGx / scrimGy` 按视口宽高 `(scrimW, scrimH)` 缓存。
- **文件**：
  - `src/render/Renderer.ts`
  - `src/render/weaponSprites.ts`
  - `src/ui/TitleScreen.ts`
- **前后数字**：
  - 手机 HUD 武器槽径向渐变：改前 **6 次/帧** → 改后 **未复测**（改为首帧建 1 次离屏画布，稳态理论为 0）。
  - 焦土 / 板影 / 撤离 / 补给 / 标题页渐变：改前随实体数每帧新建 → 改后 **未复测**（稳态理论每类 0 次新建）。
- **没验证什么**：
  - 未在浏览器验证单位坐标缩放后的 `evacZoneGrad`、`evacBeamGrad`、`emberPatchGrad` 与原渐变在色阶和透明度乘积上是否视觉一致（例如 `evacZoneGrad` 原内圈未乘 `pulse`，现整圆统一乘 `globalAlpha = hot * pulse`）。
  - 未验证 `TitleScreen` 主角背后 `drawGlow` 的柔和程度与原 `createRadialGradient` 的差异。
  - 注：`REVIEW.md` 提到的 `LevelUpScreen.ts` 3 卡每帧 14 个渐变与 `widgets.ts` 按钮渐变本次未做缓存。

---

### 7. 补齐世界渲染视口剔除与循环外提

- **问题**：宝箱、空投补给箱、纸壳替身、电弧光波环与多项 Boss 场景物（棱镜、遮光板、板影、符印、暗点、纬线、剪颚）缺少视口剔除；`drawWeaponDrones` 在循环内重复判断玩家可见性与调用 `Math.hypot`。
- **改法**：
  - `Renderer.ts` 为 `decoy`、`chests`、`supplyCrate`、`arcRings` 及 Boss 场景物（棱镜、遮光板、板影、符印、暗点、纬线、剪颚）补齐 `this.visible(...)` 剔除。
  - `drawWeaponDrones` 将空列表/玩家可见性检查、`Math.hypot(p.facing.x, p.facing.y)` 后坐方向归一化与 `baseAngle` 全部提至循环外，并去掉连线绘制多余的 `ctx.save()/restore()`。
- **文件**：
  - `src/render/Renderer.ts`
- **前后数字**：
  - **未复测**（改前评审未单列该项独立帧耗时，改后未测）。
- **没验证什么**：
  - 未验证长线段/大特效（如纬线 `weftLines`、遮光板板影 220+w、空投高空补给箱 `CRATE_DROP_HEIGHT + 40`）的剔除半径是否足够宽松，是否存在物体刚进屏幕边缘被误裁、突然跳出的情况。

---

### 8. 消除模拟热路径短命对象与闭包分配（GC 优化）

- **问题**：高压模拟 60 步堆增长达 **17.3 MB/s（~295 KB/帧）**：`World.ts` 每子步 `{ ...player.mods }` 浅拷贝 30+ 字段、约 20 处 `removeWhere` 每步新建匿名谓词闭包、Boss 分火走 `.filter().sort()`；`Combat.ts` 每次命中重复调 `skill.frameMods(world)` 建新对象；`GenericWeapon.ts` 每步建 `has` 闭包与 6 处 `removeWhere` 闭包、每颗子弹建双层 `onHit` 闭包、召唤物溅射每击 `.slice()` 拷贝数组。
- **改法**：
  - `SkillSystem.ts`：新增复用字段 `cachedFrameMods`，`frameMods()` 原地写入返回；`Combat.ts` 每次命中直接读 `world.skill.cachedFrameMods.damageMul`。
  - `Passives.ts` / `World.ts`：将 `PlayerModifiers.cooldownMul` / `areaMul` 去掉 `readonly`，`World.update` 改为就地写入，消除每子步对象浅拷贝。
  - `World.ts` / `Frost.ts` / `GenericWeapon.ts`：将所有高频 `removeWhere` 谓词提取为模块级静态函数（`isDeadEntity`、`isLifeExpired`、`isTimeExpired`、`isSpikeDead`、`isDoneQueue`、`isExpiredT`、`isExpiredLife`），`GenericWeapon` 同时加 `length > 0` 守卫。
  - `World.ts`：Boss 优先选目标分支改用 top-k 插入法，消除 `.filter().sort()` 临时数组与比较器闭包。
  - `GenericWeapon.ts`：构造时预计算 8 个 modifier 布尔标志（`modBurn/modChill/modKnock/modLifesteal/modExecute/modSlowzone/modWeb/modPierce`），彻底删除热路径 `has()` 闭包与线性 `includes`；每把武器复用单一 `boundOnHit` 回调替代每弹 `onHit(dmg)` 双层闭包；新增 `splashScratch` 数组消除召唤物溅射 `.slice()`。
- **文件**：
  - `src/game/World.ts`
  - `src/systems/Combat.ts`
  - `src/systems/Passives.ts`
  - `src/systems/SkillSystem.ts`
  - `src/weapons/Frost.ts`
  - `src/weapons/catalog/GenericWeapon.ts`
- **前后数字**：
  - 高压模拟 60 步堆增长：改前 **17.3 MB/s（~295 KB/帧）** → 改后 **未复测**。
- **没验证什么**：
  - 未跑 `tmp-perf/bench.mjs` 与 `tmp-perf/profile-sim.mjs` 复核 `medianHeapMBPerSec`、`medianRetainedMB` 与分阶段堆增长。
  - 未通过自动化单测或实玩验证 `GenericWeapon` 的 `boundOnHit` 改传 `dealt`（替代原捕获的发射时 `baseDmg`）后，各类带 `burn` 词条的远程弹幕/炮台武器伤害数值是否符合预期。
  - 未验证 `World.ts` top-k 插入法在 `count = 1`、多 Boss 同时在场等边界条件下的选目标一致性。

---

### 9. 优化 `updateEnemies` 与粒子阻力更新（循环外提 `Math.exp`、限制分离邻居数）

- **问题**：`updateEnemies` 占模拟总耗时 80.7%；`Enemy.update` 对每只怪重复计算只依赖 `dt` 的 `Math.exp(-9 * dt)`；满潮时怪物堆叠导致内层邻居分离对每只怪遍历所有重叠邻居并反复开方；`Particles.update` 每颗粒子每帧重复算 `Math.exp(-p.drag * dt)`。
- **改法**：
  - `Enemy.ts` / `World.ts`：`Enemy.update` 新增可选参数 `knockDecay = Math.exp(-9 * dt)`，`World.updateEnemies` 在主循环和 Boss 循环外各计算一次后传入，并外提 `skipSep` / `hidden` / `decoy` 字段读取。
  - `World.ts`：单怪分离循环增加 `MAX_SEPARATION_NEIGHBORS = 8` 上限，推开前 8 个重叠邻居即 `break`。
  - `Particles.ts`：缓存上一颗粒子的 `lastDrag` 与 `lastDecay`（`drag === 0` 时直接为 1），命中相同阻尼常量时复用结果减少 `Math.exp` 调用。
- **文件**：
  - `src/entities/Enemy.ts`
  - `src/game/World.ts`
  - `src/render/Particles.ts`
- **前后数字**：
  - 模拟单步耗时：改前桌面 **0.17~0.25 ms/步**（`updateEnemies` 占 80.7%） → 改后 **未复测**。
- **没验证什么**：
  - 未跑 `bench.mjs` / `profile-sim.mjs` 复核单步耗时与 `rebuildGrid + updateEnemies` 耗时变化。
  - 未在后期 300+ 怪极端堆叠场景下实玩验证 `MAX_SEPARATION_NEIGHBORS = 8` 是否会让尸潮轻微重叠变密或影响推挤/走位手感。

---

### 10. 缓存文本测宽/换行结果并提升标点 `Set` 至模块顶层

- **问题**：手机 HUD 每帧触发 41 次 `measureText`，`wrapText` 每次调用都新建两个中文标点 `Set`（`NO_LINE_START`、`BREAK_AFTER`）与正则闭包 `isWord`。
- **改法**：
  - `widgets.ts` 新增 `measureCache`（key = `${font}|${sp}|${text}`，上限 512，满清空）与 `wrapCache`（key = `${scaled}|${Math.round(maxWidth)}|${text}`，上限 256，满清空）。
  - 将 `NO_LINE_START`、`BREAK_AFTER` 与 `WORD_CHAR_RE` 提至模块顶层常量。
- **文件**：
  - `src/ui/widgets.ts`
- **前后数字**：
  - 手机 HUD 稳态 `measureText`：改前 **41 次/帧** → 改后 **未复测**（目标 ≤4 次/帧）。
- **没验证什么**：
  - 未跑 `bench.mjs` 复核 `hudMeasureText`。
  - 未验证跨屏（不同 `fontScale` / `letterSpacing`）或网络字体异步加载完成后，缓存的测宽/换行结果是否会出现陈旧宽度导致的文本截断或错位。

---

### 11. 消除存档页 60Hz 同步 `localStorage` 读取与 `JSON.parse`

- **问题**：`SaveScreen.draw()` 每帧调用 `loadRecords()` 并 `ACHIEVEMENTS.filter(...)` 全量统计成就，造成 60Hz 同步读盘与 JSON 解析（每秒约 120 次 `localStorage.getItem` + 60 次 `JSON.parse`）。
- **改法**：
  - `SaveScreen.ts` 新增 `cachedRecords` 与 `cachedUnlockedCount` 快照字段，仅在 `open()` 和导入存档成功时调用 `refreshRecords()` 刷新一次；`draw()` 与成就计数直接读缓存快照。
- **文件**：
  - `src/ui/SaveScreen.ts`
- **前后数字**：
  - 存档页 5 秒（300 帧）`localStorage.getItem`：改前理论 **~600 次**（60Hz × 2 次 `getItem`） → 改后 **未复测**（稳态绘制期理论为 0）。
- **没验证什么**：
  - 未跑 `bench.mjs` 核对 `saveScreen300FramesGets`。
  - 未在浏览器测试「导入存档 → 界面即时刷新」「导出存档」「清空/重置档后重开界面」等交互分支是否存在展示旧快照的问题。

---

### 12. 缓存触控画布 `DOMRect` 与限制 WebAudio 并发节点并显式 `disconnect()`

- **问题**：
  - `Input.ts` 每次 `pointermove` / `pointerdown` / `mousemove` 均调用 `target.getBoundingClientRect()`，在触屏高频滑动时易触发同步布局查询。
  - `Audio.ts` 无并发发声上限且发声节点未显式 `disconnect()`，高密度弹幕/击中场景下可能堆积音频节点引发爆音或音频线程抖动。
- **改法**：
  - `Input.ts` 缓存 `this.rect`，在 `resize` 与 `orientationchange` 事件时置空失效，所有坐标换算统一改走 `this.getRect()`。
  - `Audio.ts` 新增 `MAX_ACTIVE_VOICES = 14` 与 `activeVoices` 计数器，超限时直接跳过新音效；在 `osc.onended` / `src.onended` 中递减计数并显式 `disconnect()` 全部关联节点（`osc/src`、`filter`、`gain`）。
- **文件**：
  - `src/systems/Input.ts`
  - `src/systems/Audio.ts`
- **前后数字**：
  - **未复测**（`Audio` 并发上限由无上限改为常量 `14` 路；`Input` 稳态 `getBoundingClientRect` 理论降为 0）。
- **没验证什么**：
  - 未在 iOS Safari / 安卓浏览器验证地址栏自动收起/展开、横竖屏旋转、页面缩放或分屏时 `Input.rect` 缓存是否及时失效、摇杆与技能按钮点击区域是否精准。
  - 未在满屏混战实听验证 14 路并发上限是否导致关键音效（升级、Boss 预警、受击、技能释放）被普通命中音效挤占丢声。

---

### 13. 关闭生产构建 `sourcemap`

- **问题**：生产构建默认输出 2.21 MB `.js.map`，增加部署包体与静态传输负担。
- **改法**：
  - `vite.config.ts` 将 `build.sourcemap` 由 `true` 改为 `false`。
- **文件**：
  - `vite.config.ts`
- **前后数字**：
  - 生产 `.js.map` 体积：改前 **2.21 MB** → 改后 **0 B**（现存 `dist/assets/` 下仅见 `index-DFUJrJug.js` 594 KB，无 `.map` 文件；本轮未重新执行 `npm run build`）。
- **没验证什么**：
  - 未在本次重新执行打包与线上错误堆栈排查流程确认（关闭 `sourcemap` 后生产报错堆栈将不可直接映射 TS 源码行号）。

---

### 附：`REVIEW.md` 提及但本次未实施的项

- **未做离线压图**：`public/bosses/*`、`public/wmodels/*`、`public/keyart-*.jpg` 贴图资源未改动（全量解码仍为 ~156.5 MB 口径）。
- **未配置静态资源长缓存头**：`public/_headers` 未改动，仍仅含 `/index.html` 的 `no-cache`。
- **未做代码拆包（`import()`）**：首屏仍为单 JS 包（现存 `dist/assets/index-DFUJrJug.js` 约 594 KB）。
- **未缓存升级屏与按钮渐变**：`LevelUpScreen.ts` 3 张卡的卡片渐变、`widgets.ts` 按钮渐变未做缓存。
- **未提供画质锁定设置与自动回升机制**：`perfLevel` 仍只降不升，且无设置项允许高配手机用户强制锁定 `perfLevel 0`。

---

## 二、行为可能发生变化、需要在真机 / 浏览器确认的点

1. **画质档位与触屏默认降级策略（高优先级）**
   - `main.ts` 在触屏设备上运行 0.5 秒后会自动 `applyPerfLevel(1)`（且不会回升）。这意味**所有手机端默认就会关闭纯装饰余烬、宝石辉光与普通无状态小怪底辉光，且粒子上限从 1,800 降至 600**。需在真机确认视觉氛围是否变平、宝石与普通怪在暗色地面上的辨识度是否足够，以及是否需要给高配机提供「原画质 / 自动」开关或仅在掉帧后才降 1 档。
   - 连续 2 秒低于 45 FPS 切入 `perfLevel 2` 时，会实时将 `canvas.width/height` 降到 `DPR ≤ 1.35` 并隐藏地面世界网格、子弹尾迹（含火箭火尾）与子弹地面投影。需在真机确认**切换瞬间的画布重设是否造成一帧闪黑/跳动**，以及 DPR 1.35 下 HUD 小字与细弹体是否过糊。

2. **粒子数量与截断回收行为**
   - 粒子上限改为按档位 `[1800, 600, 300]` 动态生效，降档瞬间会立刻把超出上限的最旧非 `ring` 粒子回收。需确认在 `perfLevel 1/2` 下爆炸、火焰喷射器、死亡碎裂等密集特效是否出现“粒子突然消失”或击杀反馈偏干瘪的问题。

3. **图片异步 `img.decode()` 门禁与按关预载时机**
   - `assets.ts` 新增 `decoded` `WeakSet` 门禁：图片即使 `complete === true`，在 `img.decode()` Promise 兑现前都会返回 `null`（触发矢量/色块回退）。需在真机（尤其弱网、iOS Safari、部分国产安卓 WebView）重点确认：
     - 开局/切章/新波次敌人/Boss/召唤物/道具卡是否出现明显的「先闪几帧矢量或色块再切贴图」；
     - `img.decode()` 意外 reject 时兜底逻辑是否都能正常显示贴图，不会出现永久黑块或永久回退；
     - 选角页（`CharacterScreen.ts`）修正裁剪后，**快速上下滚动时**新进入视口的角色立绘是否存在延迟弹出；
     - 切局清空 `whiteCache` / `tintCache` 后，新一局首次受击闪白或武器无人机渲染是否带来可感知的单帧抖动。

4. **缓存策略与内存/显示边界**
   - `bulletSpriteCache`（上限 64、LRU，半径按 2px 档量化、拉伸按 0.1 档量化，渲染分辨率 2×）：6 把武器混编 + 暴击/尺寸加成下需确认缓存是否频繁抖动淘汰，以及缩放后尖头/细针/冰晶/回旋镖等弹体边缘是否发虚或描边粗细失衡。
   - `weaponSprites.ts` `tintCache` 上限从 240 缩到 64、尺寸从原图压到 `96×96`：需在桌面大屏与武器图标放大展示处确认 96×96 是否有肉眼可见的清晰度下降；同时 `roundBgCanvas` 固定 `64×64` 需确认在大尺寸图标槽下边缘是否锯齿。
   - `widgets.ts` 的 `measureCache`（512）和 `wrapCache`（256）：**满上限直接全量 `clear()`**，且 `wrapText` 直接返回缓存数组引用（调用方不可修改）；若页面存在异步加载的自定义字体，字体加载完成前写入的宽度缓存不会自动失效，需在冷启动浏览器核对标题/HUD/卡牌换行是否准确。
   - `SaveScreen.ts` 改为快照缓存：需在浏览器实测导入、导出、删除/清空存档以及跨页签返回时，界面显示的成就数与记录是否总是与真实存储一致。

5. **视觉替代方案的观感差异**
   - 去 `shadowBlur` 后：飘字改为两遍 `fillText`（偏移 `y + 1` 深墨底）、HUD 文字 `glow` 改为半透明 `strokeText`、连杀/技能键改为 `drawGlow`、血月条/按钮/升级卡/异变卡改为双层半透明描边。需逐屏目检对比暗背景与亮背景下的对比度和层次感。
   - `creatures.ts` 矢量怪 `glow()` 取消 `lighter` 改为 `source-over`：矢量怪眼睛、核心光晕的发光强度会弱于改前。
   - `Background.ts` 地面瓦片收紧边界（无 `-1/+1` 余量）+ `256×256` 暗角：需在各种屏幕纵横比、镜头震动（screen shake）与最大缩放下确认四边绝不露出背景底色缝隙。
   - `Renderer.ts` 补齐多种实体与 Boss 场景物的视口剔除：需实玩 Boss 战确认棱镜光束、遮光板长板影、纬线、剪颚、高空空投箱在屏幕边缘进出时不会被提前裁掉。

6. **潜在数值与手感变化**
   - **`GenericWeapon.ts` 远程弹体 `burn` 等词条基数变化**：复用 `boundOnHit` 后，传给 `hit(..., baseDmg, ...)` 的 `baseDmg` 由原先发弹时捕获的原始 `dmg` 改为命中时实际结算伤害 `dealt`（包含了暴击、易伤、减伤或衰减等修正）。这可能导致带 `burn` 词条的 `bolt / missile / burst / boomerang / turret` 武器在暴击时灼烧更痛、打高减伤目标时灼烧变弱，需确认该数值变化是否可接受。
   - **`World.ts` 单怪分离限前 8 个重叠邻居**：极端满潮尸群下怪物推开力度上限下降，需实玩确认是否出现怪物叠罗汉过密或碰撞体积异常。
   - **`Audio.ts` 14 路并发上限**：需在后期高频武器（如电弧、散射、喷火器）满屏命中时确认是否出现重要提示音被吞。
   - **`Input.ts` 缓存 `DOMRect`**：需在真机测试 iOS Safari 地址栏伸缩、微信/内嵌 WebView 顶栏变化、竖屏切横屏后虚拟摇杆与技能按钮点击是否绝对对齐，不发生偏移。
