# Ember Swarm 独立冷审报告（Codex 视角）

> **审查对象**：`/Users/zihanz/Desktop/zzh/zzh/ember-swarm`（当前工作区真实源码，含 `v1.9` 精选构筑池与超构觉醒改动）  
> **审查方式**：全量静态阅读核心模块 + 实时 `tsc --noEmit` / `tsx` 运行时数据探针 + 回归脚本实测（未修改任何源码）  
> **审查维度与总评**：**6.0 / 10**（工程投入度与内容规模显著高于同类 Web 小游戏，双槽存档与 45 项回归门禁见真章；但围绕 `GenericWeapon`、`weaponSprites`、`Audio`、`SW`、战斗结算顺序与精选池合并存在一批**可复现的 P0/P1 真实缺陷**，且自动化测试未能拦截这些关键回归）

---

## 一、总览与分维度评分

| 维度 | 评分 | 核心亮点 | 核心短板 |
|---|---:|---|---|
| 1. 架构与模块边界 | **6.2 / 10** | `World` 已拆分 `world/*` 6 个子模块；`save.ts` 双槽 atomic 持久化与 `storageGuard.ts` 工程成熟度高 | **14 模块运行时循环依赖环（SCC）**；5 个超千行/近千行上帝文件；全局可变单例破坏多实例隔离 |
| 2. 性能、内存泄漏与热路径 GC | **5.8 / 10** | 主渲染热路径彻底清除实时 `shadowBlur`；空间哈希与 `scratch` 复用意识好 | `Audio.play()` 挂起态泄漏节点；`public/sw.js` 每次读图无条件发 `no-store` 回源；多处 `loadImage` 漏拼 `BASE_URL`；**`evo:` 武器贴图全线回退**；HUD 每帧跑高阶布局与预警分配 |
| 3. 模拟正确性与边界条件 | **5.6 / 10** | 固定子步防穿模；演化保联动 CD、自爆蛹 `dropLoot=false`、P11 满血灼烧等细节有回归保护 | 目录 `orbit`/`beam` 绘制与判定严重脱节；`meleeAreaMul` **双重相乘（平方）**；未归一化击退向量导致超音速弹飞；灼烧覆盖公式反向退化；受击前置副作用穿透闪避/无敌 |
| 4. 数值平衡与可重玩性 | **6.0 / 10** | 13 原型 × 5 稀有度统一 DPS 预算模型；20 角色差异化主动技 + 5 协同 + 20 联动 + 53 节点基地树 | 精选保留的 19 件 `CC_ROWS` 道具未缩放对齐，导致**史诗被普通严格碾压**；余烬飞弹进化后单体 DPS **倒退 -23.6%**；目录超构觉醒乘算膨胀至 235 DPS；角色强度严重断层 |
| 5. 测试套件与 CI 质量 | **6.3 / 10** | 45 个确定性无头脚本覆盖存档、SW、HUD、Boss、可玩性种子（单脚本 2,841 断言）与生产 SRI 校验 | `balance-report.ts` 正则读错拆分后文件，**每次 CI 都在误报 Boss 血量双倍 Bug**；`regress-v19-fixes.ts` 含 `assert.ok(true)` 空断言；45 脚本串行冷启 18 个 Vite 实例且缺像素/单测层 |

---

## 二、分维度深度缺陷清单（均附实测证据）

### 维度 1：架构与模块边界（6.2 / 10）

#### [P1-ARCH-1] 14 模块运行时强连通循环依赖（SCC）
- **位置**：`src/systems/PassiveHooks.ts:16, 90`、`src/systems/Combat.ts`、`src/systems/Rewards.ts`、`src/weapons/registry.ts`、`src/weapons/*.ts`、`src/weapons/catalog/GenericWeapon.ts`
- **事实证据**：对源码模块图做 Tarjan 强连通分量分析，存在一个跨度达 **14 个文件**的运行时环：`PassiveHooks` -> `weapons/registry` -> 10 个武器实现 + `GenericWeapon` -> `Combat` <-> `Rewards` <-> `PassiveHooks`。
- **根因**：
  1. `PassiveHooks.ts:16` 仅为了在 `PassiveHooks.ts:90`（F2 判定是否为 `missile`/`g_missile_*`）查一次 `CATALOG_MAP`，就将整个武器注册表拉入系统层，直接把全部 11 个武器实现拖进循环环。
  2. `Combat.ts`、`Rewards.ts`、`PassiveHooks.ts` 三方互相直接调用，没有事件总线或回调接口解耦。
- **失效场景**：任意跨层重构或测试时单独 import 武器/系统模块，都会触发 TDZ（`ReferenceError: Cannot access ... before initialization`）或整图强制加载。

#### [P2-ARCH-2] 核心编排与视图层仍残留 5 个超千行/近千行上帝文件
- **位置**：
  - `src/render/Renderer.ts`（2,048 行）
  - `src/ui/HUD.ts`（1,842 行）
  - `src/weapons/catalog/GenericWeapon.ts`（1,240 行，耦合并行处理 13 种武器原型 + 召唤物 AI + 炮台 + 弹体视觉 + Canvas 绘制）
  - `src/main.ts`（1,087 行，混杂 SW 更新流、跨标签页 `storage` 事件、快照缓存、动态 FPS 缩放、输入路由与主循环）
  - `src/game/save.ts`（1,059 行，相对合理地内聚了迁移/校验/双槽，但校验与 UI 导入/导出可再拆）
- **额外细节**：`src/main.ts:1076` 的 `drawDebug` 在调试模式下每帧（60Hz）调用 `baseTreeCheck()`，无节流/脏标记。

#### [P2-ARCH-3] 模块级可变全局单例与隐式 `window` 耦合
- **位置**：
  - `src/entities/Projectile.ts:7` + `src/entities/Player.ts:237-238`：`const PROJ_MOD = { speed: 1, size: 1 }` 作为模块级可变对象由 `Player` 每次同步覆盖，若同一进程/测试同时存在两个 `World` 实例（或 `Renderer`/回放并行），后构造或后 tick 的 `Player` 会污染另一局所有弹体的速度与体积。
  - `src/render/Renderer.ts:380` 与 `src/render/bossSprites.ts:77`：通过 `(window as unknown as { __emberZoom?: number }).__emberZoom` 隐式传参，绕过 RenderContext。
- **版本/元数据漂移**：`package.json:3` 版本号仍停留在 `"1.8.0"`，与 `.github/workflows/checks.yml:101`、`src/systems/Items.ts:570` 的 `v1.9.0` 发行特性不一致；多处代码注释滞后（如 `weaponSprites.ts:4` 写 `全部 550 把` 实际 `CATALOG_MAP.size = 167`；`weapons-v12.ts:762` 写 `39 把` 实际 `V12_WEAPONS.length = 43`；`weapons.ts:394` 在 `CURATED_CORE_WEAPON_IDS` 中列了不存在的 `'g_summon_13'`，核心召唤库仅 12 把）。

---

### 维度 2：性能、内存泄漏与热路径 GC（5.8 / 10）

#### [P0-PERF-1] `weaponSprites.ts` 未剥离 `evo:` 前缀，全部 167 把目录武器超构觉醒后失去专属贴图与 3D 模型
- **位置**：`src/render/weaponSprites.ts:30-39, 100-108`
- **精确代码行为**：
  - `weaponModelOf(id)` 直接查 `CATALOG_MAP.get(id)` / `CATALOG_SPRITE_IDS.has(id)`，传入 `'evo:g_missile_01'` 时查不到，全部回退为 `'bolt0'`！
  - `isWeaponIconId(id)` 同样不剥离 `'evo:'`，返回 `false`。
  - `drawWeaponSprite(ctx, id, ...)` 在 `line 100` 查不到图、在 `line 105` 回退画默认 `'bolt0'` 枪模。
- **失效场景**：玩家把任意目录武器升级为 `超构·xxx`（`evo:g_*`）后，军械栏、进化卡、升级卡与战斗中角色周身环绕的武器模型瞬间退化为默认小手枪 `'bolt0'` 或空白，严重破坏超构觉醒的正反馈体验。

#### [P1-PERF-2] `Audio.play()` 在 `ctx.state !== 'running'` 时不 `return`，导致挂起态节点泄漏与恢复时爆音
- **位置**：`src/systems/Audio.ts:112-114, 135-138`
- **事实证据**：`play()` 检测到 `this.ctx.state !== 'running'` 时，没有直接 `return`，而是执行 `this.voiceEnds.length = 0` 后**继续向下创建所有 `OscillatorNode` / `AudioBufferSourceNode` / `GainNode` 并调用 `.start(t)`**。
- **失效场景**：iOS Safari 切后台、锁屏或未解锁音频前（`suspended` / `interrupted`），游戏仍在运行或合成大量命中音效时：
  1. `AudioContext` 内部调度队列无限堆积节点造成内存/CPU 泄漏；
  2. 用户恢复音频的瞬间，堆积的节点状态导致音频异常或 `voiceEnds` 限流失效引发爆音。

#### [P1-PERF-3] `public/sw.js` 对所有命中缓存的图片无条件回源 `no-store` 重刷
- **位置**：`public/sw.js:255, 355-357`
- **事实证据**：无论走 `fetch` 事件还是页面预加载 `message` 路径，只要命中图片缓存（`cached`），SW 都会额外触发后台 `fetch(request, { cache: 'no-store' })` 并在成功后重新 `cache.put()`（`refreshImage`）。
- **失效场景**：精灵表与背景图文件名未带内容哈希，属于强不可变静态资源；玩家每打开一局游戏、每切换一次关卡/角色，都会对全部加载过的 `.webp` 重复发送绕过 HTTP 缓存的全量网络请求并重写 CacheStorage，显著增加移动端流量耗电与 IndexedDB/CacheStorage I/O 竞争。

#### [P1-PERF-4] 5 处 `loadImage()` 漏拼 `BASE_URL` 前缀，子路径部署时每帧触发 404 风暴
- **位置**：
  - `src/render/Renderer.ts:462`：`loadImage('fx/wall.webp')`（位于每帧渲染循环内！）
  - `src/render/Renderer.ts:1545`：`loadImage('fx/hotcoin.webp')`（位于热点渲染循环内！）
  - `src/ui/baseNodeArt.ts:21`：`loadImage(\`base/${key}.webp\`)`
  - `src/ui/SaveScreen.ts:978`：`loadImage(\`ach/${a.id}...\`)`
  - `src/ui/GameOverScreen.ts:841`：`loadImage(\`ach/${id}.webp\`)`
- **对比证据**：其余调用点（`heroSprites.ts:48`、`summonSprites.ts:11`、`pickupSprites.ts:12`、`Items.ts:916`、`LevelScreen.ts:379`）均已正确拼接 `${import.meta.env.BASE_URL}`。
- **失效场景**：部署到 GitHub Pages 子路径（如 `/ember-swarm/`）时，这 5 类资源全部 404；且由于 `Renderer.ts:462, 1545` 在 draw 循环内调用，若 `assets.ts` 对失败或不存在的 key 未永久熔断，会在渲染期每帧重试图片加载，且对应障碍物贴图/成就徽章永久缺失。

#### [P2-PERF-5] HUD 每帧高阶布局求解与对象分配
- **位置**：
  - `src/ui/HUD.ts:265-353` -> `drawRadio` -> `freeSpot`（`O(B^3)`）-> `planPointers` -> `freeSpot`（最坏 `O(B^5)`）每帧（60Hz）在无脏标记的情况下全量重算避让位置；
  - `src/ui/battleSignals.ts:349-430`：`groundWarnings()` 每帧新建 `Rect` 与风暴占位 `{ x: 0, y: 0 }`（line 382）；
  - `src/ui/HUD.ts:813, 1440`：`textBounds()` 每帧调用 `ctx.measureText` 且未做缓存；另 `HUD.ts:1482` 在 `if (narrow)` 分支漏掉 `if (!measure)` 守卫。

#### [P2-PERF-6] 多处未封顶模块级缓存与跨局残留
- **位置**：
  - `src/render/Renderer.ts:111`：`bulletSpriteCache`（容量 64 个离屏 Canvas）在 `releaseRun()` / 新开局时从未清理，长期切关/换武器会驻留旧局离屏画布显存；
  - `src/render/glow.ts:9`（`cache`）、`src/render/color.ts:6`（`tables`）、`src/render/bulletLook.ts:231`（`shadeCache`）、`src/render/spriteCache.ts:24`（`cache`）均为无容量上限的模块级 `Map`；
  - `src/systems/Levels.ts:318-334`：`levelEnemyPool` 用原始浮点 `world.time` 做第一级缓存 key，每帧 `time` 都在变，**缓存命中率接近 0%**，每 256 次刷怪就触发一次无意义的 `cache.clear()`（第二级按 `unlockBucket` 实际才是有效缓存）；
  - `src/weapons/MagicMissile.ts:143, 176`：每次发射子弹都调用一次 `resolveBulletLook()`，未像 `GenericWeapon.ts:720` 那样按武器实例缓存；
  - `src/weapons/registry.ts:291-306`：`weaponDefOf('evo:...')` 每次调用都动态拼字符串并分配全新 `WeaponDef` 对象（60Hz 战斗伤害归因热路径频繁调用）。

---

### 维度 3：模拟正确性与边界条件（5.6 / 10）

#### [P0-SIM-1] `GenericWeapon.draw()` 丢弃 `prime` 与 `areaMul`，目录环绕刃与光束视觉与判定严重脱节
- **位置**：`src/weapons/catalog/GenericWeapon.ts:312-313` vs `1074, 1139`
- **精确代码对比**：
  - **判定（`update`, lines 312-313）**：
    ```ts
    const range = levelValue(st.range, lv) * (this.prime ? 1.2 : 1);
    const area = levelValue(st.area, lv) * (this.prime ? 1.2 : 1) * p.mods.areaMul * (... ? p.mods.meleeAreaMul : 1);
    ```
  - **绘制（`draw`, line 1074 `orbit`）**：
    ```ts
    const outer = levelValue(s.stats.area, this.level) * p.mods.meleeAreaMul;
    ```
    丢弃了 `this.prime ? 1.2 : 1` 和 `p.mods.areaMul`！
  - **绘制（`draw`, line 1139 `beam`）**：
    ```ts
    const r = levelValue(s.stats.range, this.level);
    ```
    丢弃了 `this.prime ? 1.2 : 1`！
- **失效场景**：
  1. 任意目录 `orbit`（如 `g_orbit_01`）进化为 `evo:g_orbit_01` 后，实际环绕半径外扩 `20%`，但屏幕上刀刃仍画在旧半径上，出现大量「 invisible 空气刀」与「看得见却打不到」错位；
  2. 诗人开 `战歌`（`areaMul += 0.5`）时，目录 `orbit` 实际命中半径暴涨，绘制轨道纹丝不动；
  3. 任意目录 `beam`（如 `g_beam_01`）超构进化后，判定锥超出动画光锥 `20%`。

#### [P1-SIM-2] `GenericWeapon` 双重乘入 `items.meleeAreaMul`（范围按平方放大）
- **位置**：`src/systems/Passives.ts:228, 239` + `src/weapons/catalog/GenericWeapon.ts:313`
- **事实证据**：`Passives.ts:228` 明确把 `items.meleeAreaMul` 合并进了 `p.mods.areaMul`（`areaMul: synArea * items.meleeAreaMul`）。但 `GenericWeapon.ts:313` 先乘 `p.mods.areaMul`，再对 `orbit / nova / aura` **再乘一次 `p.mods.meleeAreaMul`**！与此同时，`rallyLeft`（诗人战歌）若通过 `areaMul` 还是 `meleeAreaMul` 叠加也会被耦合。
- **失效场景**：玩家叠 2 件 3 级近战范围道具（`meleeAreaMul ≈ 1.59`），目录 `orbit`/`nova`/`aura` 实际半径放大 `1.59² = 2.52×`，圆覆盖面积放大 **`6.37×`**，几乎半屏无缝覆盖，严重破坏近战平衡且与卡面文案完全不符。

#### [P1-SIM-3] 多处向 `damageEnemy()` 传递未归一化坐标差 `(e.x - x, e.y - y)`，导致万级像素/秒击退弹飞
- **位置**：
  - `src/systems/Combat.ts:166-168`（`damageEnemy` 直接用传入的 `(dirX, dirY)` 作为击退速度方向，要求为单位向量）
  - 违规调用方：`src/systems/SkillSystem.ts:228`（`bomb`）、`356`（`meteor`）、`506`（`bulwark` `thorn`）、`515`（`bulwark` `fortify`）、`src/systems/Links.ts:76`（`aoe`）、`87`（`strike`）
  - 反向错误：`src/systems/PassiveHooks.ts:253`（`P21` 换班哨传入 `(e.x - p.x) / 280`，除以 280 得到 `0.1~0.5` 的微弱向量，技能联动击退几乎为零）。
- **失效场景**：触发 `bomb`（噬灵）或 `meteor`（火雨）命中距离玩家 800px 的精英怪时，击退向量长度为 `800` 而非 `1`，敌人瞬间获得 `800 × knock`（数千至上万 `px/s`）速度，直接被弹出内环/视野甚至穿出障碍推挤逻辑；而 `P21` 的 20 联动击退几乎肉眼不可见。

#### [P1-SIM-4] 灼烧叠加公式反向退化：低 DPS 高频武器瞬间洗掉强灼烧
- **位置**：`src/systems/Combat.ts:220`
- **事实证据**：
  ```ts
  enemy.burnDps = Math.min(enemy.burnDps + dps, dps * BURN_MAX_STACKS);
  ```
  其中 `BURN_MAX_STACKS = 5`。
- **失效场景**：玩家火雨/熔渣喷射挂上 `burnDps = 50` 的高额灼烧；下一帧一把低单次伤害的火属性速射武器命中造成 `dps = 4`，公式计算 `Math.min(50 + 4, 4 * 5) = 20`——**一次轻击直接把正在燃烧的 Boss 灼烧 DPS 从 50 砸到 20**！正确语义应区分「叠层上限」与「取高保底」（如 `Math.max(enemy.burnDps, Math.min(enemy.burnDps + dps, dps * BURN_MAX_STACKS))` 或单独维护叠层与最大单源保底）。

#### [P1-SIM-5] 受击结算顺序错位：闪避/首击免疫/护盾前已清空连胜并触发联动与被动受击钩子
- **位置**：`src/game/world/combat.ts:142-152`
- **事实证据**：
  - `line 142-143` 在调用 `world.skill.onHurt()`（`dodge` / `firstHit` / `shieldLeft` / `fortify`）**之前**就清零了 `world.rewards.pickupStreak = 0` 与 `world.rewards.calmTime = 0`；
  - `line 146` 在确认伤害是否被免疫前就派发 `world.links.fire('shieldAbsorb', ...)`；
  - `line 147` 在 `skill.onHurt()` 前就调用 `rewardOnHurt()`，白白消耗 `phaseLeft` 或触发受击触发的协议副作用；
  - `line 149-151` 将所有 `amount <= 0` 统一弹出 `'闪避'` 飘字，导致骑士 `firstHit`、圣者 `shield`、壁垒 `fortify` 格挡全部误显 `'闪避'`，而刺客真正的 15% `dodge`（`SkillSystem.ts:501-503`）既不吃 `dodgeAdd` 也没有闪避粒子。

#### [P1-SIM-6] `Boomerang` 冷却在飞行期继续扣减，导致被动 `P01`（回程票）实质失效
- **位置**：`src/weapons/Boomerang.ts:89-94, 134`
- **事实证据**：回旋镖掷出后武器本体的 `this.cooldown` 立即归零并继续随 `dt` 递减。Lv5 `Boomerang` 冷却为 `1.15s`，而回旋镖单程飞行 + 悬停 + 回程命中通常在 `1.5~2.0s` 后触发 `onReturnHit`。此时 `refundCooldown` 读取剩余冷却已是 `0`，返还冷却几乎恒为 `0s`，导致 `P01` 回程票与回旋镖联动机制名存实亡。

#### [P1-SIM-7] `weapons-v12.ts` 角度/弧度单位混用（`spread` 写入度数 `24 / 68 / 78` 甚至 `10~30`）
- **位置**：`src/weapons/catalog/weapons-v12.ts:21, 31, 35, 39, 47, 175, 185, 187, 273, 384-402, 616, 617`
- **事实证据**：`WeaponSpec.spread` 是弧度制（核心库 `g_bolt_07` 为 `0.5 rad ≈ 28.6°`，`g_beam_*` 为 `0.3~0.8 rad`）。但 `weapons-v12.ts` 全表按**角度**填写了 `10~88`！
  - 当前由于 `v1.9` 的 `CURATED_V12_IDS` 过滤掉了一批高角度 `bolt`/`beam`/`aura`，仍有 **3 把线上在池的精选武器**携带弧度级错误值：`g_boomerang_24`（`spread: 24`）、`g_burst_22`（`spread: 78`）、`g_burst_25`（`spread: 68`）；
  - 一旦任意筛选放开或玩家/后续版本启用那些带 `spread: 10~30` 的 `bolt`/`beam` 武器，会直接出现**向后开枪（18 rad = 2.86 圈）**、**360° 全向光束 + `Math.tan(half)` 在 `drawEffectCone` 中发散翻转**等严重 P0 故障。

#### [P1-SIM-8] `save.ts` 对 `NaN` / `Infinity` 数值校验缺口
- **位置**：`src/game/save.ts:686, 716-717`
- **事实证据**：归一化字段时使用 `Math.max(0, Math.floor(credits))` 等表达式。如果篡改或损坏的存档/导入串传入 `credits: NaN`、`time: Infinity`、`kills: NaN`，`Math.max(0, Math.floor(NaN))` 结果仍为 `NaN`，最终触发整档校验失败（`validFields` 拒绝）而非安全钳制为 `0`。

#### [P2-SIM-9] 其余已验证模拟缺陷与死配置汇总
1. **`GenericWeapon.ts:791-794`（`modChill` 绕过统一入口）**：直接赋值 `e.chillMul = this.spec.chillMul ?? 0.6`，未调用 `chillEnemy()`，导致：① 覆盖掉更强的冰缓减速（缺少 `Math.min`）；② 绕过 `P11`（灰烬病历对满血敌人的减速/控制增益）与 `items.chillMul` 道具加成。
2. **`GenericWeapon.ts:273, 928`（`lob` 飞行期提前灼烧）**：带 `modSlowzone + modBurn` 的抛投武器在 `t = 0`（弹药刚出手、还在空中飞的 `0.35s` 内）就生成 `zone` 并每帧以 60Hz 结算 `applyBurn`，落地前已把目标烧了一轮。
3. **`GenericWeapon.ts:606, 778-782` & `SkillSystem.ts:374-375`（链式跳跃上限被 6 硬截断）**：`nearestExcept(..., 6)` 每次只查最近 6 个敌人再找未访问者，周围怪密集时（全在 `visited` 里）直接断链，导致进化 `chain`（最高 12 跳）和雷役主动技 `天罚`（`power2: 12`）在怪堆中频繁提前中断。
4. **`GenericWeapon.ts:812-814`（`modExecute` 绕过武器归因且被护盾/护甲削减）**：执行伤害直接调用 `damageEnemy(world, e, e.hp + 1, ..., 0)`，既不传 `{ weapon: this.id }`（不计入结算武器伤害统计、不触发武器系吸血/词缀），又走常规伤害流程可能被盾兵格挡导致「斩杀失败」。
5. **`GenericWeapon.ts:288-298`（`splinter` 缺 `break` 且错传 `dmg`）**：分裂弹命中重叠的多个敌人时不 `break`，一帧穿透全杀；且调用 `this.hit(world, e, sp.dmg, ..., dmg)` 把完整母弹 `dmg` 当作 `baseDmg` 传入 `applyBurn`/`execute`。
6. **`OrbitBlades.ts:171`（Canvas 混合模式未恢复）**：循环内设为 `'lighter'`，某次绘制设为 `'source-over'` 后，下一个 `continue` 分支不会恢复混合模式。
7. **`Frost.ts:102-109` & `Flamethrower.ts:114-119`**：未先检查 `canHitEnemy(e)` 即消耗 `pierce` / 记录 `hit`，虚化的 `phantom` 会吃掉穿透次数；且 `Frost.ts` 穿透计数器与 `Projectile` 存在 1 次的 off-by-one 差异。
8. **`Thorns.ts:74`**：无条件 `e.snareMul = slowMul` 覆盖行者的 `slowTime`（0.3 强减速会被 0.6 覆盖）；且不吃 `cooldownMul` 与 `zoneAreaMul`。
9. **`Links.ts:64-68, 195`**：`hitBudget('evo:...')` 未剥离 `'evo:'` 前缀，目录超构武器在联动中全部跌落到默认保底值 `10`。
10. **`Rewards.ts:395-397`（`P08` 逆光布）**：玩家走出火圈哪怕 1 帧即重置 `rs.zoneTime = 0`，导致「-6 秒武器冷却」奖励极难稳定达成。
11. **`PassiveHooks.ts:238-256`（`P21` 换班哨）**：释放主动技能后只触发 `world.skill.passive.minions`，完全忽略 `beast` 的烬狼（`SpiritWolf`）、目录 `summon` 宠物和 `turret` 炮台，令召唤系角色拿 `P21` 几乎零收益。
12. **已证实 100% 死配置 / 死代码**：
    - `src/systems/Levels.ts:82, 91-92`：`DIFFICULTIES[1/2].rangedMixAdd`（`0.25` / `0.35`）从未被 `Spawner.ts:230` 读取，困难与噩梦的远程混编特性完全未生效；
    - `src/systems/Characters.ts:102`：`eliteBane` 无任何角色使用且无处理分支；
    - `src/systems/Passives.ts:146, 225`：`PlayerModifiers.armorAdd` 计算后从未被护甲公式读取（实际护甲只读 `items.playerArmorAdd` / `contactDamageMul`）；
    - `src/systems/SkillSystem.ts:589, 599`：`onEnemyKilledBySkill`、`executeEnemy` 无人调用；
    - `src/systems/Synergies.ts:115`：`sampleSynergyPartner` 无人调用且对非流派原型名（如 `'grenade'`/`'arc'`）逻辑失效；
    - `src/weapons/catalog/weapons.ts:324` 为 `nova` 生成 `cnt: [1, 2, 2, 2, 3]`，但 `GenericWeapon.ts:574-587` 完全不读 `cnt`（虽然 `describe.ts:132` 做了规避未展示 `cnt`，但数据表存在误导性冗余）。

---

### 维度 4：数值平衡与可重玩性（6.0 / 10）

#### [P1-BAL-1] 精简后保留的 19 件 `CC_ROWS` 道具未重标数值，导致严重的稀有度倒挂与绝对下位陷阱
- **位置**：`src/systems/Items.ts:297-429, 601-610`
- **实测证据**：`CODEX_ROWS`（`i001~i200`）按 1~5 级稀有度设计（普通 ~6–16%、稀有 ~12–17%、史诗 ~15–23%），而 `CC_ROWS`（`i201~i400`）原本按 3.5× 缩尺设计（每级仅 ~1.5–4.8%）。`v1.9` 在 `CURATED_SECTOR_ITEM_IDS` 中保留了 **19 件 `CC_ROWS` 道具**（外加 `i200`）且未缩放数值，结果如下：
  - **全局池（`homeAct: -1`）史诗严格劣于普通**：
    - `i215`（**4 级史诗**）：`{ playerArmorAdd: 0.022 }` vs `i057`（**1 级普通**）：`{ playerArmorAdd: 0.03 }` —— 同池史诗比普通**弱 27% 且无任何副属性**！
    - `i331`（**3 级稀有**）：`{ playerPickupMul: 1.156 }` vs `i054`（**1 级普通**）：`{ playerPickupMul: 1.16 }` —— 同池稀有严格弱于普通！
    - `i394`（**4 级史诗**）：`{ playerDamageMul: 1.048, playerSpeedMul: 1.032 }` vs `i164`（**3 级稀有**）：`{ playerSpeedMul: 1.06, playerDamageMul: 1.07 }` —— 双词条均被更低稀有度的 `i164` 严格碾压！
    - `i230`（1 级普通）：`{ playerDamageMul: 1.04 }` 被 `i113`（2 级，`1.05` 另送 `creditMul: 1.08`）全面碾压；`i308`（3 级，`armor +1.6%, heal +4.6%`）沦为废卡。
  - **第 5 幕（`homeAct: 4`）塞入 6 张同质双词条低效卡**：`i330, i336, i342, i348, i334, i340` 全部是 `chestChanceMul (1.048~1.072) + xpGainMul (1.032~1.048)`，其双词条合计连 1 级普通的 `i059`（`chestChanceMul: 1.09`）和 `i055`（`xpGainMul: 1.06`）都不如。

#### [P1-BAL-2] 手写武器与进化曲线失衡：余烬飞弹进化后单体 DPS 倒退 -23.6%，核心武器差距高达 12.5×
- **实测数据对比**（基于 `src/weapons/*.ts` 与 `scripts/balance-report.ts` 物理口径）：
  1. **进化负提升（陷阱）**：`missile`（余烬飞弹）Lv5 = `4 × 11 / 0.32 = 137.5 DPS`（`pierce: 4`）；进化后 `missile_prime` 基础公式 = `9 × 7 / 0.60 = 105.0 DPS`（`pierce: 4`），**单体 Boss 战 DPS 反而下降 23.6%**（仅靠大范围溅射补群伤）。
  2. **进化零单体收益**：`orbit`（环绕刃）进化 `orbit_prime` 后，因多片刀刃共享同一敌人的 `nextHit (0.35s)` 冷却且伤害倍率未提升，对单 Boss 几乎零提升。
  3. **10 把手写武器 Lv5 单体 DPS 严重割裂**：
     - `flamethrower`：`100.0 DPS`（进化 `flamethrower_prime` 后高达 **`~225 DPS`**，远超 `DPS_CURVE[4] = 62`，而 Lv1 `damage: 3` 乘 1.1 向下取整又吃整数舍入亏）；
     - `wolf`：`73.3 DPS`、`orbit`：`70.0 DPS`；
     - 对比底端：`grenade` 单体 `20.8`、`nova` `25.3`、`frost` `26.3`、`thorns` **`18.0 DPS`**（与喷火器相差 **5.5×~12.5×**）。

#### [P1-BAL-3] 目录超构觉醒（`evo:<id>`）乘算失控，压垮前 4 幕 Boss 血量曲线
- **实测数据**：`GenericWeapon` 超构同时叠加 `1.4× dmg × (1/0.82) cd × (cnt+2)/cnt`（对 `missile`/`burst`/`orbit`/`chain`），直接产生 **`2.13× ~ 2.85×` 单体 DPS 跃升**：
  - `evo:g_bolt_36`（落日贯环长弓）：Lv5 `103.3` -> 超构 **`235.1 DPS`**（附 `burn+pierce+execute`）
  - `evo:g_bolt_13`（烬王狙击）：`234.9 DPS`（`pierce+execute`）
  - `evo:g_missile_22`（税吏催缴飞签，仅 `rare` 稀有度）：`79.9` -> **`227.3 DPS`（2.85×！）**（`execute`）
  - `evo:g_missile_01`（1 级普通火星飞镖）：`63.7` -> **`181.4 DPS`（2.85×！）**
- **失衡后果**：按 `world/enemies.ts:44` 的真实血量公式（`baseHp × waveMul × bossHpMul × dualMul`），第 1 幕关主普通血量约 `1,200~1,900`、第 2 幕约 `1,900~2,900`。一把普通超构飞弹 + 喷火器 + 角色增幅可在 4~8 秒内蒸发前两幕 Boss，令 105 秒关主战压缩为「站桩秒杀」，严重弱化 Boss 机制体验。

#### [P2-BAL-4] 20 位主角强度断层 & 技能伤害锚定失真
- **位置**：`src/systems/Characters.ts:176-378`、`src/systems/SkillSystem.ts`
- **实测问题**：
  - **绝对下位陷阱**：`frostwitch`（霜巫）带三项负面修正（`cd 1.1, dmg 0.95, speed 0.95`），被动仅对冰缓 `+15%`，综合 DPS 远低于基准线；
  - **无短板超模组**：`pyro`（`dmg 1.15, cd 0.9, 对灼烧 +25%` = `~1.60×` 伤害 + `6×1.6×` 火雨）、`bard` 与 `alchemist` 均**无任何负面属性修正**（违背 `Characters.ts:8`「属性修正总和为 0」的设计契约；且 `alchemist` 主动技 `pull` 把怪拉向自己极易自杀）；`witchdoctor`（`hp 1.1, xp 1.1` + 无限叠加回血）净正收益过高；
  - **技能伤害与真实武器脱钩**：`SkillSystem.averageWeaponDps()` 硬编码 `10 * w.level`，无论玩家拿的是 Lv5 荆棘（18 DPS）还是超构 `evo:g_bolt_36`（235 DPS），技能基础伤害完全一样，导致技能在强武器流派中存在感归零。

---

### 维度 5：测试套件与 CI 质量（6.3 / 10）

#### [P1-CI-1] `scripts/balance-report.ts` 读错重构后源码，每次 CI 都在打印假 Bug 与失真 Boss 血量表
- **位置**：`scripts/balance-report.ts:84-90, 153, 157, 178-179`
- **实测证据**：
  - 运行 `npx tsx scripts/balance-report.ts` 首行即输出：
    `(当前 World.spawnEnemy Boss 是否去除了 enemyHpMul 重复叠乘: 否)`
  - 原因是 `spawnEnemy` 已重构到 `src/game/world/enemies.ts:33-45`，而脚本仍在用字符串正则扫描旧的 `src/game/World.ts`！
  - 这导致两重问题：① 平衡报告里 25 关 Boss 血量全部错误叠乘了 `enemyHpMul`（偏高 20%~60%）；② 若未来有人把该断言接入 CI 门禁会直接误报，而当前作为纯打印脚本，这种「长期打红字/假告警」反而训练团队忽视报表异常。
  - 同时，脚本行 153/157 硬编码手雷冷却 `2.4` 与荆棘 tick `0.5`，不从武器定义读取。

#### [P1-CI-2] `scripts/regress-v19-fixes.ts` 存在「空断言」与严重覆盖盲区
- **位置**：`scripts/regress-v19-fixes.ts:152-203, 281-299`
- **实测证据**：
  1. **空断言剧场（lines 291-293）**：
     ```ts
     for (let i = 0; i < 600; i++) mix('#ff8a3d', '#9fdcff', i / 600);
     for (let i = 0; i < 400; i++) mix('#ff0000', '#0000ff', (i % 64) / 64);
     assert.ok(true);
     ```
     没有任何内存/容量上限断言，即便撤掉 `mix` 缓存封顶也能全绿通过！
  2. **音频泄漏漏测（lines 295-298）**：仅向私有字段 `voiceEnds` 手填 `[1,2,3]` 测试修剪，完全没测 `Audio.play()` 在 `ctx.state === 'suspended'` 时是否阻止节点创建（`P1-PERF-2`）。
  3. **超构觉醒视觉/联动漏测（lines 178-202）**：只验证 `id` 字符串与 `evolved === true`，从未测 `drawWeaponSprite('evo:...')`（漏掉 `P0-PERF-1`）、从未测 `GenericWeapon.draw()` 半径（漏掉 `P0-SIM-1`）、从未测 `Links.hitBudget('evo:...')`、从未测 `meleeAreaMul` 叠乘（漏掉 `P1-SIM-2`）。
  4. **远程混编漏测（lines 152-159）**：只断言 `l06.rangedMixAdd === 0.3`，既未跑 `Spawner` 实际出怪，也漏掉了 `DIFFICULTIES[1/2].rangedMixAdd` 全死的事实。

#### [P2-CI-3] CI 流水线执行效率低、过度耦合源码正则且缺失浏览器/单测层
- **位置**：`.github/workflows/checks.yml:1-102`、`scripts/regress-engineering.ts:8-10`
- **实测统计**：
  - 全部 47 个脚本中，45 个被**单 Job 串行执行**；其中 **18 个脚本**每次都从零启动一整套 Vite `createServer()` 做 SSR 模块加载；
  - `regress-engineering.ts:8-10` 同步连跑两次 `check-playability.ts`（单次实测 `4.47s`，仅这两行就白耗 ~9s）；
  - **6 个脚本**（`balance-report.ts`、`check-playability.ts`、`regress-battle-wiring.ts`、`regress-engineering.ts`、`regress-settings.ts`、`regress-sw.ts`）直接 `readFileSync` 正则匹配源码，重构文件位置或变量名即产生假阳性/假阴性；
  - 全仓库无标准化单元测试框架（如 `vitest` / `node:test`），也无任何 Playwright / 无头浏览器 Canvas 渲染回归测试，导致 `BASE_URL` 404、WebAudio 挂起、Canvas 贴图回退和画笔错位在 CI 中完全不可见。

---

## 三、优先级修复路线图（Actionable Recommendations）

### 第一优先级（立即修复，阻断线上功能损坏与数值事故）
1. **修 `src/render/weaponSprites.ts:30-39, 100-108`**：新增统一的 `stripEvoPrefix(id)`（或复用 `registry.ts` 的 `baseWeaponOf(id)`），让全部 `evo:g_*` 超构武器正确复用原型精灵、3D 武器模型与 HUD 卡面图标，并配合超构专属色溢/光效区分。
2. **修 `src/weapons/catalog/GenericWeapon.ts:1074, 1139` 与 `line 313`**：
   - 将 `draw()` 中的 `orbit` 外半径与 `beam` 射程改为直接读取 `update()` 同口径的 `area` / `range`（包含 `prime ? 1.2 : 1` 与 `p.mods.areaMul`）；
   - 厘清 `Passives.ts:228` 与 `GenericWeapon.ts:313` 的乘区职责，消除 `meleeAreaMul²` 双重相乘（建议 `p.mods.areaMul` 仅承载全局/战歌/协同，或由单一 helper 提供 `effectiveMeleeArea()`）。
3. **修 `src/systems/Audio.ts:112-114`**：当 `this.ctx.state !== 'running'` 时直接 `return`（可选轻量触发一次 `resume()`，但**禁止**在挂起态调度任何 oscillator/buffer 节点）。
4. **修 `src/render/Renderer.ts:462, 1545` + `baseNodeArt.ts:21` + `SaveScreen.ts:978` + `GameOverScreen.ts:841`**：统一通过 `assetUrl('fx/wall.webp')`（拼接 `import.meta.env.BASE_URL`）加载，并为 `assets.ts` 增加失败/404 负缓存避免子路径或离线状态下每帧重试。
5. **修 `src/systems/Combat.ts:166-168, 220` 与 `src/game/world/combat.ts:142-152`**：
   - 对 `damageEnemy` 传入的 `(dirX, dirY)` 统一归一化（或在 `Combat.ts` 入口防御 `len > 1.01` 时重归一化），并移除 `PassiveHooks.ts:253` 的 `/ 280` 误除；
   - 修正灼烧叠加公式，禁止低 DPS 覆盖高 `burnDps`；
   - 将 `skill.onHurt()` 的免疫判定前置（或在 `amount <= 0` 返回后再清 `pickupStreak`、`calmTime` 与触发 `shieldAbsorb` / `rewardOnHurt`），并区分 `dodge` 与 `firstHit`/`shield`/`fortify` 飘字。

### 第二优先级（下个补丁修复，显著改善体验与平衡）
6. **修 `src/weapons/Boomerang.ts` + `Rewards.ts`**：回旋镖冷却应在回程后（或按投掷数槽位管理）重置，使 `P01`（回程票）真实生效；为 `P08`（逆光布）增加 1~2 秒宽限时间避免单帧出界清零 `zoneTime`。
7. **清理 `src/weapons/catalog/weapons-v12.ts` 中的角度制 `spread`**：全文件将 `spread` 从度数转为弧度（`deg * Math.PI / 180`），并在 `check-card.ts` 增加 `assert(spec.spread <= Math.PI)` 不变量门禁。
8. **重构 `public/sw.js:255, 355-357`**：去掉缓存命中后的无条件 `no-store` 全量回源重刷，改为依赖 SW `CACHE_VERSION` 滚动更新或 HTTP `ETag`/`304` 协商。
9. **修复数值断层**：
   - 将 19 件留存 `CC_ROWS` 道具数值对齐 `CODEX_ROWS` 稀有度曲线（或直接替换为对应档位 `CODEX_ROWS`），消除第 5 幕 6 张同质低效卡与全局池史诗弱于普通的陷阱；
   - 调整 `missile_prime` 数值使其单体 DPS ≥ Lv5 余烬飞弹（如保留 `damage: 11` 或提高溅射/冷却缩减）；给 `orbit_prime` 增加伤害倍率或缩短单目标 `hitCd`；收敛 `evo:<id>` 的 `missile` 乘算（避免 2.85× 跳变）；回调 `frostwitch` 惩罚与 `pyro`/`bard`/`alchemist` 无短板超模项。
10. **修 `src/game/save.ts:686, 716`**：统一使用 `const safeInt = (v: unknown, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : min)` 防护 `NaN`/`Infinity`。

### 第三优先级（工程债务清理与 CI 升级）
11. **打破 14 模块循环依赖环**：将 `PassiveHooks.ts:16, 90` 对 `CATALOG_MAP` 的依赖改为读取 `weapon.archetype` 或从 `Weapon.ts` 类型/轻表查询，再通过事件回调接口解耦 `Combat <-> PassiveHooks <-> Rewards`。
12. **补全死配置与边缘正确性**：接入或删除 `DIFFICULTIES[1/2].rangedMixAdd`；修复 `GenericWeapon` 的 `modChill`、`lob` 飞行期灼烧、`nearestExcept` 链上限（至少 24）、`modExecute` 归因、`splinter` `break`、`P21` 覆盖烬狼/目录召唤物/`Links.hitBudget('evo:...')`、`Frost`/`Flamethrower` 虚化穿透、`Thorns` 覆盖 `slowTime`。
13. **性能与内存收尾**：`Renderer.releaseRun()` 清理 `bulletSpriteCache`；为 `glow`/`color`/`bulletLook`/`spriteCache` 加 LRU 上限；`levelEnemyPool` 缓存 key 改为按 `Math.floor(time / 10)` 分桶；`weaponDefOf('evo:...')` 记忆化缓存；HUD 布局按静态帧节流或缓存 `textBounds`。
14. **升级 CI 与测试可信度**：
    - 修复 `scripts/balance-report.ts:88-90` 对 `world/enemies.ts` 的错位正则检查，最好直接 `new World()` 实际生成 Boss 读取 `boss.maxHp` 做真实验证；
    - 将 `scripts/regress-v19-fixes.ts:293` 的 `assert.ok(true)` 替换为真实缓存上限断言，补齐 `Audio.play()` 挂起态、`evo:` 贴图与 `draw()` 半径、以及 `meleeAreaMul` 单次应用回归测试；
    - 在 `checks.yml` 启用并行 job 分片或合并共享 Vite 进程的单测运行器（如 Vitest），并补一条 Playwright 无头浏览器端到端冒烟校验零 404 与零 console error。
