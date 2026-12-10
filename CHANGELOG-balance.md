# 数值与平衡修复改动说明（CHANGELOG-balance）

> 本文档整理工作区尚未提交的 28 个源码文件改动（来源：`tmp-balance/all.diff`、`REVIEW.md`、`tmp-balance/*.jsonl`；工作区无 `tmp-perf/` 输出）。

---

## 一、关键最终取值速查

| 机制 / 参数 | 改动前 | 改动后最终取值 | 所在文件 |
| --- | --- | --- | --- |
| 武器进化概率 `EVOLVE_CHANCE` | `0.10` | **`0.35`** | `src/systems/Upgrades.ts` |
| B 位内置被动占比 `B_BUILTIN_PASSIVE_SHARE` | `0.30`（占整 B 位 `12%`） | **`0.45`**（占整 B 位 `18%`，B 位被动类仍占 `40%`） | `src/systems/Upgrades.ts` |
| Boss 血量公式 | `round(baseHp × (1 + 0.15×wave) × d.enemyHpMul × d.bossHpMul)` | **`round(baseHp × (1 + 0.15×wave) × d.bossHpMul × dualBossMul)`**（去 `enemyHpMul` 叠乘；双 Boss 关 `dualBossMul = 0.75`，单 Boss 为 `1`） | `src/game/World.ts`、`src/systems/Spawner.ts` |
| 第 1 关 Boss 血量（`l01` 焰蛹，105s） | 普通 `8,280` / 困难 `12,420` / 噩梦 `19,872` | **普通 `1,898` / 困难 `2,277` / 噩梦 `2,846`**（`baseHp: 7200 → 1650`） | `src/entities/Enemy.ts`、`src/game/World.ts` |
| 第 15 关 Boss 血量（`l15` 封瓷祭主 60s + 烬神 120s） | 普通 `15,540 + 22,837 (= 38,377)` / 困难 `57,565` / 噩梦 `92,105` | **普通 `3,493 + 4,607 (= 8,100)` / 困难 `4,192 + 5,528 (= 9,720)` / 噩梦 `5,240 + 6,910 (= 12,150)`** | `src/entities/Enemy.ts`、`src/game/World.ts`、`src/systems/Levels.ts` |
| 第 25 关 Boss 血量（`l25` 秤腹仲裁者 60s + 铰冠帝蠊 120s） | 普通 `22,524 + 27,219 (= 49,743)` / 困难 `74,615` / 噩梦 `119,384` | **普通 `4,278 + 5,772 (= 10,050)` / 困难 `5,134 + 6,926 (= 12,060)` / 噩梦 `6,417 + 8,658 (= 15,075)`** | `src/entities/Enemy.ts`、`src/game/World.ts`、`src/systems/Levels.ts` |
| 关卡缩放系数 `levelScaling(index)` | `enemyHpMul: 1 + 0.06i`<br>`enemyDamageMul: 1 + 0.05i`<br>`bossHpMul: 1 + 0.016i` | **`enemyHpMul: 1 + 0.035i`**（第 25 关 `1.84×`）<br>**`enemyDamageMul: 1 + 0.025i`**（第 25 关 `1.60×`）<br>**`bossHpMul: 1 + 0.025i`**（第 25 关 `1.60×`） | `src/systems/Levels.ts` |
| `beam` 瞄准方式 | 朝玩家移动方向 `player.facing` 喷射 | **优先自动瞄准射程内最近敌人**（目录 `beam` 查 `range` 内最近敌并同步绘制角 `this.angle`；手写 `Flamethrower` 查 `200px` 内最近敌），**无目标时退回 `player.facing`** | `src/weapons/catalog/GenericWeapon.ts`、`src/weapons/Flamethrower.ts` |
| 各武器原型 DPS 带宽（Common Lv5 单体） | 原型均值 `12.3 ~ 201.5`（单把极值 `9.2 ~ 607.9`，极值比 `66×`） | 按 `balance.ts` 曲线 `[14, 22, 34, 47, 62]` 与物理口径推导：**`bolt`/`missile`/`orbit` `59.8 ~ 72.9`**；**`burst`/`nova`/`lob`/`beam`/`aura`/`boomerang`/`zone`/`summon`/`turret` `50.8 ~ 62.0`**；**`chain` `42.4 ~ 51.7`**（全 13 原型 Common Lv5 带宽 **`42.4 ~ 72.9`**，理论极值比 `~1.7×`；5 稀有度 `1.0×~1.6×` 全范围 **`42.4 ~ 116.7`**；`auditDps` 容差 `±25%`）；手写 `MagicMissile` Lv5 **`237.5 → 137.5`** | `src/weapons/catalog/balance.ts`、`src/weapons/catalog/GenericWeapon.ts`、`src/weapons/MagicMissile.ts` |
| 异变卡面信用点倍率显示 | 后端按档位 `+15% / +25% / +40%`，界面硬编码 `+25%` | `MutationCatalog.ts` 已新增 `mutationCreditBonus(id)`，**但异变卡面信用点倍率的界面接线仍待做**（`src/ui/MutationScreen.ts:455` 仍读取常量 `CREDIT_BONUS_PER_MUTATION`） | `src/systems/MutationCatalog.ts`（`src/ui/MutationScreen.ts` 未改） |

---

## 二、逐项改动明细

### 1. 武器 DPS 预算公式、物理结算口径与范围/冷却适配

- **问题**：
  1. `balance.ts` 的 `dpsOf` 漏写 `bolt`，走默认 `perHit / cd` 却实际连发 `cnt` 发，导致 `bolt` 实测 DPS 达预算 3.3~9.8 倍；`orbit` 分母写死 `0.35s` 而实际旋转周期约 `2.094s`，单体 DPS 仅 9.2~14.6；`missile` 对单 Boss 不复用锁定，与 `chain` 一并落至 ~30 DPS；`statsFromBudget` 手写 switch 易漏原型。
  2. 手写 `MagicMissile`（余烬飞弹）Lv5 单体 237.5 DPS 远超目录预算 62。
  3. 冷却加成 `cooldownMul` 对 `aura`/`orbit`/`beam`/`summon` 不生效；`orbit`/`aura`/`nova`/`beam` Lv1 范围过小且 `lob`/`zone` 索敌半径错误等于爆炸半径；`burst` 环形弹幕不瞄准最近敌人容易全打空；`orbit`/`aura` 绘制半径未乘 `meleeAreaMul`。
- **改法**：
  1. `balance.ts`：`dpsOf` 补 `case 'bolt': (perHit * cnt * 0.85) / cd`；`missile` 改为 `(perHit * cnt * 0.85) / cd`；`chain` 改为 `(perHit * Math.min(cnt, 1.2)) / cd`；`orbit` 改为按实际转速反解 `period = Math.max(0.35, 2π / (speed ?? 3))`，`(perHit * cnt * 0.85) / period`；`theoreticalDps` 与 `statsFromBudget` 统一透传 `speed` 并直接调用 `dpsOf(arch, 1, ...)` 消除漏写分支。
  2. `MagicMissile.ts`：`damage` 表 `[9, 10, 12, 15, 19] → [8, 9, 10, 10, 11]`（保留穿透清群优势）。
  3. `GenericWeapon.ts`：`missile` 目标不足 `cnt` 时用 `targets[i % targets.length]` 复用集火单目标；`burst` 优先以射程 `+80px` 内最近敌人为首发射角；`zone`/`lob` 索敌半径下限分别提至 `max(range, 240)` 与 `max(range, 260)`；`aura`/`beam`/`summon` 结算间隔乘 `cooldownMul`，`orbit` 转速除以 `max(0.25, cooldownMul)` 且单球命中冷却 `0.35 * cdMul`；`orbit`/`aura` 渲染半径同步乘 `meleeAreaMul`。
  4. `weapons.ts`：`buildCatalog` 透传 `speed: row.speed`，并将 Lv1 基础范围放宽：`orbit` `max(118, ×1.35)`、`aura` `max(126, ×1.35)`、`nova` `×1.45`、`beam` `×1.18`。
- **文件**：
  - `src/weapons/catalog/balance.ts`
  - `src/weapons/catalog/GenericWeapon.ts`
  - `src/weapons/catalog/weapons.ts`
  - `src/weapons/MagicMissile.ts`
- **前后数字**：
  - 改动前实测（`REVIEW.md`）：13 原型 Common Lv5 单体均值 `12.3 ~ 201.5`（`orbit` `12.3`、最低 `g_orbit_03` `9.2`；`missile`/`chain` `30.0~30.5`；`bolt` `201.5`、普通最高 `433.7`、史诗最高 `607.9`；极值比 `66×`）。
  - 改动后公式推导带宽（基准曲线 `DPS_CURVE = [14, 22, 34, 47, 62]`，稀有度 `1.0/1.12/1.25/1.4/1.6`，控制修饰 `0.82` 折）：
    - `bolt` / `missile` / `orbit`：Common Lv5 物理单体 `59.8 ~ 72.9`（Lv1 `13.5 ~ 16.5`）
    - `burst` / `nova` / `lob` / `beam` / `aura` / `boomerang` / `zone` / `summon` / `turret`：Common Lv5 物理单体 `50.8 ~ 62.0`（Lv1 `11.5 ~ 14.0`）
    - `chain`：Common Lv5 物理单体 `42.4 ~ 51.7`（清群可连跳）
    - 13 原型 Common Lv5 总带宽 `42.4 ~ 72.9`（理论极值比 `~1.7×`）；整库 556 把武器改后实测整表：**未复测**（`scripts/balance-report.ts` 未在本轮文档阶段重跑）。
  - 手写 `MagicMissile` 单体 DPS：Lv1 `16.4 → 14.5`，Lv5 `237.5 → 137.5`。
- **没验证什么**：
  - 556 把目录武器（含全部 5 稀有度）改动后的完整实测 DPS 报表与 `auditDps` 越界数量未复测；高冷却减免（如 `cooldownMul = 0.25`）下 `orbit` 高速旋转的穿透漏判与手感未在浏览器实测；`zone`/`lob` 扩大索敌后清怪效率变化未做独立对照。

---

### 2. `beam` 自动瞄准与文案同步

- **问题**：目录 `beam` 与手写 `Flamethrower` 均按玩家移动方向 `player.facing` 喷火，移动端单手摇杆边退边打（风筝）时输出几乎为 0，纵火者等角色开局极易暴毙。
- **改法**：
  - `GenericWeapon.ts`：`beam` 在 `update` 中每帧查找 `range` 内最近敌人计算 `fa`（无敌人时退回 `player.facing`）并写入 `this.angle`，`draw` 同步读取 `this.angle` 保证火焰锥视觉与判定一致。
  - `Flamethrower.ts`：每帧查 `200px` 内最近敌人作为 `baseAngle`（无目标时退回 `player.facing`）。
  - `describe.ts`、`registry.ts`：同步更新 `beam` 与 `Flamethrower` 的中文描述文案为「朝最近的虫持续喷」。
- **文件**：
  - `src/weapons/catalog/GenericWeapon.ts`
  - `src/weapons/Flamethrower.ts`
  - `src/weapons/catalog/describe.ts`
  - `src/weapons/registry.ts`
- **前后数字**：
  - 20 角色 `l01` 专项对照（纵火者等 `beam` 开局角色）：改前 `REVIEW.md` 实测纵火者 55~94s 内死于 Lv1~3；改后角色单测数据：**未复测**（工作区无 20 角色复测输出文件）。
  - `final-25.jsonl` 中携带目录 `beam` 或 `flamethrower` 的对局：`l02`（含 `g_beam_34@3`）杀 Boss Lv16、`l12`（含 `g_beam_21@3`）200s 存活 Lv16 1869 杀、`l17`（含 `g_beam_37@3`）杀 Boss 200s 存活 Lv19。
- **没验证什么**：
  - 纵火者单角色 20 角色对照回归；玩家想手动朝前路喷火突围却被身后近怪拉走朝向的操作手感（见 `REVIEW.md` 反方意见）。

---

### 3. Boss 血量去重复叠乘、数值重调与 `slam` 0.75s 预警圈

- **问题**：
  1. `World.spawnEnemy` 让 Boss 同时叠乘 `waveMul × d.enemyHpMul × d.bossHpMul`，叠加关卡顺序倒挂（第 1 关焰蛹 7200 HP 反而是第 5 关烬王 3600 HP 的 2 倍），导致 3 分钟内普遍打不死 Boss（25 关基线仅 2/25 杀 Boss，前 10 关 2/10）。
  2. 冰骸/骸甲的 `slam` 重击零前摇瞬发 24~34 伤害+减速，近战角色无法规避。
- **改法**：
  1. `World.ts`：Boss 血量改为只吃 `d.bossHpMul`，不再叠乘 `d.enemyHpMul`；双 Boss 幕终关（`this.level.bosses.length >= 2`）再乘 `dualBossMul = 0.75`。最终公式：`Boss HP = round(baseHp × (1 + 0.15 × wave) × d.bossHpMul × dualBossMul)`。
  2. `Enemy.ts`：16 名 Boss 基础血量与接触伤害按出场幕次全面重设：
     - 焰蛹 `emberbrood`：`7200 → 1650`（伤 `30→14`）
     - 折脊兽 `foldbeast`：`5200 → 1500`（伤 `26→20`）
     - 骸甲 `bonefort`：`6600 → 1750`（伤 `34→20`）
     - 烬之母 `broodmother`：`4200 → 1800`（伤 `32→18`）
     - 冰骸 `icegiant`：`5400 → 1950`（伤 `30→20`）
     - 雷冠 `thorncrown`：`4800 → 2000`（伤 `26→18`）
     - 烬王 `boss`：`3600 → 2300`（伤 `30→20`）；血侯 `bloodlord`：`6000 → 2300`（伤 `32→22`）；拾迹螟 `tracemoth`：`4800 → 2300`（伤 `24→20`）
     - 百叶圣甲 `louverbeetle`：`5600 → 2400`（伤 `28→22`）；环钥女爵 `keyduchess`：`5000 → 2600`（伤 `26→22`）；经纬寡妇 `weaverwidow`：`5400 → 2800`（伤 `26→22`）
     - 封瓷祭主 `sealpriest`：`6000 → 3000`（伤 `28→24`）；秤腹仲裁者 `scalearbiter`：`5800 → 3100`（伤 `28→24`）；烬神 `embergod`：`7800 → 3500`（伤 `38→24`）；铰冠帝蠊 `jawemperor`：`6200 → 3700`（伤 `30→26`）。
  3. `BossSystem.ts`：`slam` 改为推入 `rt.rain`（`t: 0.75, slow: move.slow ?? 1`），显示 0.75s 地面预警圈后结算，伤害入口传 `'blast'`（受护甲减免），并按 `r.slow` 区分重击粒子（40 颗）与震屏（0.6）。
- **文件**：
  - `src/game/World.ts`
  - `src/entities/Enemy.ts`
  - `src/systems/BossSystem.ts`
- **前后数字**：
  - **关键关卡 Boss 生成血量**（公式核对，其中普通 `l15` 封瓷祭主 `3,493` 与 `l25` 秤腹仲裁者 `4,278` 与 `final-25.jsonl` 的 `bossMaxHp` 完全吻合）：
    - 第 1 关 `l01`（焰蛹 @105s）：普通 `8,280 → 1,898`；困难 `12,420 → 2,277`；噩梦 `19,872 → 2,846`
    - 第 15 关 `l15`（封瓷祭主 @60s + 烬神 @120s）：普通 `15,540 + 22,837 (= 38,377) → 3,493 + 4,607 (= 8,100)`；困难 `57,565 → 4,192 + 5,528 (= 9,720)`；噩梦 `92,105 → 5,240 + 6,910 (= 12,150)`
    - 第 25 关 `l25`（秤腹仲裁者 @60s + 铰冠帝蠊 @120s）：普通 `22,524 + 27,219 (= 49,743) → 4,278 + 5,772 (= 10,050)`；困难 `74,615 → 5,134 + 6,926 (= 12,060)`；噩梦 `119,384 → 6,417 + 8,658 (= 15,075)`
  - **25 关无头试玩（`POLICY=balanced`，`baseline-25.jsonl` → `final-25.jsonl`）**：
    - 前 10 关 Boss 全杀率：`2/10 (20%)` → **`6/10 (60%)`**（达成目标 `40%~75%`；通关关为 `l01/l02/l03/l04/l05/l07`）
    - 全 25 关 Boss 全杀率：`2/25 (8%)` → **`7/25 (28%)`**
    - 迭代曲线（前 10 关 Boss 全杀率）：baseline `2/10` → iter1 `1/10` → iter2 `1/10` → iter3 `2/10` → iter4 `2/10` → iter5 `3/10` → iter6 `4/10` → iter7 `4/10` → iter8 `4/10` → final **`6/10`**
  - `slam` 预警圈：已纳入 `tmp-balance/verify-mechanics.ts` 断言（冰骸释放 `slam` 后产生半径 `≥150` 的预警圈且预警期不扣血）；脚本执行结果：**未复测**（本次未运行验证脚本）。
- **没验证什么**：
  - 困难 / 噩梦难度下、以及满基地树老玩家手操下的 Boss 击杀时长（是否过脆）；`l06/l08/l09/l10` 及第 11~25 关在人工操作或其他策略（`smart`）下的通关率；`slam` 与 `rain` 共用 `rt.rain` 渲染样式时，玩家能否一眼区分「大范围重击」和「小雨点」。

---

### 4. 关卡缩放、前期刷怪曲线与远程小怪压制

- **问题**：`l05` 起高血/护盾/远程/再生怪 0 秒入池，叠加旧 `levelScaling`（每关 +6% HP、+5% 伤害）与高频高伤远程弹幕，引发白板 Lv1 开局杀不动怪→吃不到经验的死锁（基线 `l23` 18.1s Lv1 暴毙，25 关均级仅 `6.88`）。
- **改法**：
  1. `Levels.ts`：
     - `levelScaling(index)` 改为 `{ enemyHpMul: 1 + 0.035 * index, enemyDamageMul: 1 + 0.025 * index, bossHpMul: 1 + 0.025 * index }`（原 `0.06 / 0.05 / 0.016`）。
     - `l05~l25` 中 `brute`/`spitter`/`sentry`/`weaver`/`shieldbearer`/`charger`/`slime`/`regen`/`phantom`/`carrier`/`bomber`/`screamer`/`healer` 等高威胁敌种最早入池时间 `from` 统一延后至 `25s~60s`（如 `l06`/`l21`/`l23` 的 `spitter`/`sentry` 延后并调低权重）。
     - `levelEnemyPool` 将 `swarmer` 基础权重从 `1` 提高到 `1.5`，保障稳定经验供给。
  2. `Enemy.ts`：下调 2 种远程小怪压制力：
     - `spitter`（荆棘炮）：`fireInterval 2.4 → 2.6`，`shotDamage 10 → 7`，`shotSpeed 240 → 230`。
     - `sentry`（哨戒晶）：`fireInterval 2.6 → 2.8`，`shotDamage 12 → 8`，`shotSpeed 300 → 280`。
- **文件**：
  - `src/systems/Levels.ts`
  - `src/entities/Enemy.ts`
- **前后数字**（`baseline-25.jsonl` → `final-25.jsonl`）：
  - 25 关平均存活等级：`6.88` → **`10.96`**（+4.08 级）
  - 25 关平均存活时长：`118.7s` → **`136.8s`**（+18.1s）
  - 25 关平均击杀数：`405` → **`476`**
  - 30 秒内暴毙关数：`1` 关（`l23` 18.1s Lv1；`l21` 30.0s Lv3）→ **`0` 关**（最短存活提升至 `l23` 71.1s Lv5、`l21` 86.5s Lv5）
  - 阵亡关数：`22/25` → `20/25`（满 200s 存活 5 关：`l01/l04/l11/l12/l17`）
- **没验证什么**：
  - 后半程 `l15~l25` 仅 1 关（`l17`）在 0 基地树 AI 下击杀 Boss，带基地树进度推进到第 4~5 幕的实际难度梯度未测；`swarmer` 权重提升后中后期同屏小怪数量与帧率影响未实机验证。

---

### 5. 角色技能核弹 Bug 修复、被动补全与续航/属性平衡

- **问题**：
  1. `SkillSystem.ts` 误把位移距离 `sk.power` 当伤害倍率，导致骑士 `dash`（`power=200`）与斥候 `blink`（`power=180`）出现 180~200× 武器 DPS 核弹 Bug。
  2. 枪手被动「对远处敌人伤害 +20%」未实现；驭兽者被动「随从攻击附带灼烧」只作用于技能狼，漏掉武器召唤物。
  3. 幸存者 `killHeal`（1 HP/杀，后期 8~10 HP/s）、巫医 `regenKill`（无上限无受伤停，后期 15~17 HP/s）、圣者圣盾（4s 回 100% 血）远超再生苔（0.3 HP/s）；8 名脆皮/短手角色开局生存偏弱。
- **改法**：
  1. `SkillSystem.ts`：
     - 骑士 `dash` 改用 `averageWeaponDps * (sk.power2 ?? 1.2)`。
     - 斥候 `blink` 灼烧改用 `averageWeaponDps * 0.6`。
     - 补全 `gunslinger` 远程增伤：`damageMulAgainst(enemy, world)` 在距玩家 `>200px` 时 `×1.2`（`Combat.ts` 同步传入 `world`）。
     - `survivor` `killHeal` 改为每 4 杀回 1 HP（`totalKills % 4 === 0`）；`witchdoctor` `regenKill` 封顶 `2.5 HP/s` 且遵守 `!player.regenHeld` 受伤停；`saint` 圣盾总回血从 `100%` 降至 `35%`。
  2. `GenericWeapon.ts`、`SpiritWolf.ts`：当 `world.character.id === 'beast'` 时，目录召唤物命中/溅射与手写烬狼命中均调用 `applyBurn(target, dmg * 0.3, world)`。
  3. `Characters.ts`：
     - 同步 `survivor`、`witchdoctor` 被动文案。
     - 枪手初始武器由 `g_burst_06`（爆裂珠）改为 `g_burst_05`（骨针环，6 发穿透、无控制折，契合「六发，六个」设定）。
     - 上调 8 名角色偏弱面板：`scout`（`hp 0.8→0.85`，去 `damage 0.9`）、`bulwark`（`damage 0.85→0.95`，去 `cooldown 1.1`）、`pyro`（`hp 0.75→0.85`）、`vampire`（`hp 0.7→0.85`）、`beast`（`hp 0.8→0.85, damage 0.9→0.95`，去 `cooldown 1.1`）、`bard`（去 `damage 0.9`）、`phantom`（`hp 0.7→0.8`）、`saint`（`damage 0.8→0.95`）。
- **文件**：
  - `src/systems/SkillSystem.ts`
  - `src/systems/Combat.ts`
  - `src/systems/Characters.ts`
  - `src/weapons/SpiritWolf.ts`
  - `src/weapons/catalog/GenericWeapon.ts`
- **前后数字**：
  - 骑士 `dash` 单次伤害：由 `~200× DPS`（约 `2000+`）修正为 `1.2× DPS`（Lv1 约 `12~20`）；斥候 `blink` 灼烧：由 `72× DPS`（约 `720`）修正为 `0.6× DPS`（Lv1 约 `8~10`）。
  - 幸存者回血：`1 HP/杀` → `0.25 HP/杀`；巫医击杀回血：无封顶/无受伤停 → `≤2.5 HP/s` + 受伤停；圣者圣盾回血：`100% maxHp` → `35% maxHp`。
  - 20 角色 `l01` 全量复测（改前仅 1/20 杀 Boss，6 名近战/喷火角色 Lv1~3 暴毙）：**未复测**（工作区无 20 角色复测结果文件；单点机制断言已写入 `verify-mechanics.ts` 但未重跑）。
- **没验证什么**：
  - 全部 20 个角色（含主动技能自动释放与不释放两种工况）在 `l01` 与中后期关卡的胜率分布与强度方差；幸存者回血削弱 75% 后新手第 1 关体感是否偏脆。

---

### 6. 护甲统一结算（修复远程/爆炸/区域穿透）

- **问题**：`contactDamageMul` 原只在 `updateContactDamage` 预乘，导致远程子弹、自爆蛹爆炸、Boss 弹幕与 `slam`/区域技能完全穿透护甲，与面板/道具/厚皮异变描述不符。
- **改法**：在 `World.hurtPlayer` 内统一执行 `if (amount > 0) amount = Math.max(1, Math.round(amount * player.mods.contactDamageMul))`，并移除 `updateContactDamage` 中的预乘（改为传 `hurtPlayer(e.damage, 'contact')`）；`burnPlayer` 烬环灼烧仍走独立路径保持真实伤害。
- **文件**：
  - `src/game/World.ts`
- **前后数字**：
  - 以壁垒（`armor = 0.7`，-30% 受伤）承受 20 点伤害为例：改前 `contact = 14 / bullet = 20 / blast = 20`；改后按逻辑 `contact = 14 / bullet = 14 / blast = 14`，10 点烬环真伤仍为 `10`（已写入 `verify-mechanics.ts` 断言，本轮未复跑）。
- **没验证什么**：
  - 高护甲构筑（壁垒 + 多件护甲道具 + 厚皮异变）叠加后的下限封顶是否会导致后期 Boss 弹幕只掉 1 血过肉。

---

### 7. 联动、流派偏好、升级池（进化率 / B 位被动 / 屏蔽前 2 升废卡）

- **问题**：
  1. `Links.ts:24` 把整个对象 `c` 推入标签数组而非 `c.archetype`，556 把目录武器原型联动全废。
  2. `BuildPrefs.ts` 只查旧 156 把 `CATALOG_BY_ID`，漏掉 400 把 v1.2 武器。
  3. `EVOLVE_CHANCE = 0.1` 且 B 位内置被动仅占 `0.3`（整 B 位 12%），45 局试玩 0 次进化、内置被动几乎抽不到；Lv1~2 首升可能抽到带「需要：X」的无受益废卡。
- **改法**：
  1. `Links.ts:24`：`out.push(c as unknown as LinkTag)` → `out.push(c.archetype as LinkTag)`。
  2. `BuildPrefs.ts`：合并 `CATALOG_BY_ID` 与 `V12_WEAPONS` 为 `ALL_CATALOG_BY_ID`，`weaponArchOf` 查合并表。
  3. `Upgrades.ts`：
     - `EVOLVE_CHANCE`: `0.1 → 0.35`。
     - `B_BUILTIN_PASSIVE_SHARE`: `0.3 → 0.45`（B 位中被动类占 40%，内置被动占其中 45% 即整 B 位 18%）。
     - `buildPool` 增加 `skipNeeds = world.levelUpCount < 2 && player.level <= 3`，前 2 次升级过滤带 `needs` 的道具卡。
- **文件**：
  - `src/systems/Links.ts`
  - `src/systems/BuildPrefs.ts`
  - `src/systems/Upgrades.ts`
- **前后数字**（`baseline-25.jsonl` → `final-25.jsonl`）：
  - B 位内置被动出卡次数：`9 / 441 张 (2.0%)` → **`28 / 747 张 (3.7%)`**；25 关实际拿到内置被动的局数：`0/25 局 (0 级)` → **`4/25 局 (共 12 级)`**。
  - 25 关 `balanced` 策略实际触发武器进化次数：`0/25` → **`0/25`**（原因：`balanced` 策略优先武器升阶与新道具，且 3 分钟内仅极少数局同时满足手写武器满 Lv5 + 对应内置被动 Lv3；单点达标抽样出现率设计为 `35%`，见 `verify-mechanics.ts`，本轮未复跑）。
  - 联动触发数 / 6 流派 9 局对照（改前元素流 0/9 通关）：**未复测**（`final-25.jsonl` 未记录局内联动触发次数，也未重跑 6 流派对照）。
- **没验证什么**：
  - 实际 3 分钟局内人类玩家刻意冲进化时的达成率（`0.35` 与 `B_BUILTIN_PASSIVE_SHARE = 0.45` 组合是否仍偏难，需结合实战观察）；提高内置被动占比后对 328 件道具新鲜度的挤压程度；556 把武器接入 `Links` 后高频触发联动特效的伤害占比与性能开销。

---

### 8. 召唤名额整数化与暴伤道具「需要：暴击率」标记

- **问题**：14 件召唤名额道具每级加 `0.34~0.44`，因 `Math.floor` 截断导致 Lv1~2 完全 0 收益；14 件纯 `critDamageMul` 道具对 17 个基础 0% 暴击角色 0 收益且无「需要」提示；`Player.addItem` 硬编码 `ITEM_MAX_LEVEL` 未尊重道具独立 `def.max`。
- **改法**：
  1. `Items.ts`：14 件召唤名额道具（`i025/i082/i088/i138/i142/i144/i174/i195/i253/i257/i259/i269/i271/i277`）全部改为 `summonCountAdd: 1`、`max: 2`，稀有度上调至 `3~5`（部分同步微调副属性）；`summonSlotsText` 适配整数格式（显示每级 `+1 只` 与升后累计）。
  2. `Player.ts`：`addItem` 改为按 `def.max` 判定上限（不再硬编码 `ITEM_MAX_LEVEL`）。
  3. `ItemBenefit.ts`：`NEEDS_BY_KEY` 新增 `critDamageMul: '暴击率'`，`hasBeneficiary` 检查 `(character.mods.crit + mods.critAdd) > 0`（无暴击时标「需要：暴击率」并降权，且前 2 次升级屏蔽）。
- **文件**：
  - `src/systems/Items.ts`
  - `src/entities/Player.ts`
  - `src/systems/ItemBenefit.ts`
- **前后数字**：
  - 召唤名额道具单级生效值：`0.34~0.44`（Lv1~2 截断为 `0` 只）→ 整数 **`+1 只/级`**（上限 `2` 级即 `+2` 只）。
  - 召唤流派强度与暴伤废卡抽取率变化：**未复测**（单点断言见 `verify-mechanics.ts`，无前后流派对照日志）。
- **没验证什么**：
  - 多件 `+1` 召唤名额道具叠加后（如同时持 3 件满级 `+6` 只随从），召唤流对单 Boss 爆发与同屏实体数量/碰撞开销是否超标。

---

### 9. 异变纯增益补代价与信用点倍率导出（界面接线仍待做）

- **问题**：`keenEye`/`thickSkin`/`regenerator`/`lucky` 4 个异变纯增益还白送 +15% 信用点，破坏风险回报；且 `MutationScreen.ts:455` 硬编码 `CREDIT_BONUS_PER_MUTATION`（恒显 `+25%`），与 `mild +15% / normal +25% / hard +40%` 的实际结算不符。
- **改法**：
  1. `MutationCatalog.ts`：为 4 个纯增益异变补充对称代价：
     - `keenEye`（鹰眼）：暴击 `+10%` → **暴击 `+12%`，最大生命 `-15%`**（`playerHpMul: 0.85`）
     - `thickSkin`（厚皮）：受伤 `-15%` → **受伤 `-15%`，移速 `-10%`**（`playerSpeedMul: 0.9`）
     - `regenerator`（再生者）：回血 `+0.5/s` → **回血 `+0.6/s`，敌人生命 `+15%`**（`enemyHpMul: 1.15`）
     - `lucky`（幸运）：宝箱掉率 `+50%` → **宝箱掉率 `+50%`，刷怪数量 `+15%`**（`enemySpawnMul: 1.15`）
  2. `MutationCatalog.ts`：新增导出函数 `mutationCreditBonus(id)`（按档位返回 `0.15 / 0.25 / 0.40`）。
  3. **未完成项**：**异变卡面信用点倍率的界面接线仍待做**——`src/ui/MutationScreen.ts:455` 尚未改为调用 `mutationCreditBonus(def.id)`，目前卡面仍硬编码显示 `信用点 +25%`。
- **文件**：
  - `src/systems/MutationCatalog.ts`（`src/ui/MutationScreen.ts` 未修改）
- **前后数字**：
  - 4 个异变纯白嫖项：`4` 个 → **`0` 个**；`mutationCreditBonus` 返回值：`mild = 0.15 / normal = 0.25 / hard = 0.40`；UI 实际显示：仍为 `+25%`（**待接线**）。
- **没验证什么**：
  - 开启这 4 个异变后的实际难度增幅与通关率变化；`MutationScreen.ts` 接入 `mutationCreditBonus` 后的真机/窄屏文本排版。

---

### 10. 3 分钟关卡制适配：烬环、词缀精英、合约、结算评级与成就

- **问题**：多处系统仍残留 10~15 分钟无尽模式的参数——烬环 600s 才缩完、词缀精英 300s 才开、合约 `ringKeeper`（600s）与 `fullKit`（4 个内置被动各 Lv3）0% 可达、通关 3 分钟关卡却评为「初燃」、5 个时长成就（5~20 分钟）完全无法解锁。
- **改法**：
  1. `config.ts`：烬环 `initialRadius 2800 → 2100`、`shrinkInterval 60 → 45`（45s/90s/135s 缩 3 次）、`minRatio 0.3 → 0.682`（135s 触底至 ~1432px）、`outsideDpsRatio 0.06 → 0.04`；撤离刷怪倍率 `evac.spawnMul 1.5 → 1.25`。
  2. `Spawner.ts`：词缀精英触发时间由 `300s (6%) / 600s (12%)` 改为 **`45s (6%) / 105s (14%)`**。
  3. `Contracts.ts`：`ringKeeper` 改为「2:00 前或通关前（或烬环缩完前）从未踏出烬环」并补充秒数进度文案；`fullKit` 改为「持有 ≥5 件道具，或内置被动总等级 ≥8（二选一）」并动态展示接近完成的进度。
  4. `GameOverScreen.ts` + `main.ts`：`ratingOf` 改按通关/难度/无伤/时长综合评级——通关时普通=`坚守者`、困难=`老兵`、噩梦或无伤=`守夜班`；未通关时 `≥150s`=`坚守者`、`≥90s`=`初燃`、`<90s`=`余烬`；`main.ts` 透传 `difficultyTier`、`damageTaken`。
  5. `Achievements.ts` + `main.ts`：保留原 5 个成就 id（兼容旧档），判定改为 3 分钟关卡进度：`survive10`（通第 1 幕 `l05` 或 600s）、`survive15`（通第 3 幕 `l15` 或 900s）、`survive20`（通第 5 幕 `l25` 或 1200s）、`loneWolf`（单武器通关任意关）、`noDamage`（无伤通关任意关）；`main.ts` 透传 `clearedThisRun` 与本局更新后的 `levelProgress`。
- **文件**：
  - `src/game/config.ts`
  - `src/systems/Spawner.ts`
  - `src/systems/Contracts.ts`
  - `src/ui/GameOverScreen.ts`
  - `src/systems/Achievements.ts`
  - `src/main.ts`
- **前后数字**：
  - 烬环触底时间：`600s (840px)` → **`135s (~1432px)`**；圈外真伤：`6%/s` → **`4%/s`**。
  - 词缀精英生效窗口：`300s/600s`（3 分钟关出现率 `0%`）→ **`45s/105s`**（45s 后 6%、105s 后 14%）。
  - 合约/成就/结算评级 3 分钟达成率：**未复测**（`baseline-25.jsonl`/`final-25.jsonl` 未记录合约、词缀精英数量、评级与成就解锁；机制单元测试已写入 `verify-mechanics.ts` 但未重跑）。
- **没验证什么**：
  - 新旧存档迁移下 `Achievements.ts` 5 个重命名成就的展示兼容性；无尽/非关卡模式下 `ringKeeper`（120s 即达成）与烬环缩至 1432px 是否过宽；撤离 10 秒阶段（`evac.spawnMul = 1.25`）在真实对局中的残血逃生体验。

---

## 三、未纳入本批改动的遗留项（来自 `REVIEW.md`）

1. **异变卡面信用点倍率的界面接线仍待做**：`src/ui/MutationScreen.ts:455` 仍写死 `CREDIT_BONUS_PER_MUTATION`（`+25%`），需改为调用已导出的 `mutationCreditBonus(def.id)` 并在宽/窄屏核对显示。
2. **HUD 连杀与 Boss 登场横幅叠字**：`src/ui/HUD.ts` 未改动。
3. **协同表 `Synergies.ts` 放宽至原型匹配**、**基地树 `BaseTree.ts` 低阶数值翻倍与降价**、**20 角色分阶段解锁**：均未改动。

---

## 四、行为可能发生变化、需要在真机 / 浏览器确认的点

> 注：工作区无 `tmp-perf/` 性能基线目录；本批改动未修改画质档位、缓存策略或图片加载逻辑，但战斗密度、实体数量与特效触发频率已改变，需在真机与桌面浏览器完成以下确认：

1. **`beam` 自动锁敌的触屏手感**：目录 `beam` 与手写 `Flamethrower` 改为优先锁定射程内最近敌人后，确认单手虚拟摇杆逃跑/穿怪时是否顺手，是否出现「想烧前路突围却被身后 1 只残血怪吸走喷口」的违和感，以及火焰锥绘制方向（`this.angle`）与实际伤害扇形是否完全对齐。
2. **Boss `slam` 0.75s 预警圈的视觉可读性与粒子开销**：`slam` 复用 `rt.rain` 预警圈，且落地爆出 `40` 颗粒子 + `0.6` 震屏；需在手机端确认 0.75s 预警红圈在弹幕/火海叠加下是否足够醒目、是否有足够时间靠摇杆跑出半径，以及低画质档位下粒子数量是否会掉帧。
3. **词缀精英提前至 45s/105s 登场 + 召唤名额整数化带来的同屏渲染压力**：45s 起场上即有词缀精英特效，`swarmer` 基础权重从 `1 → 1.5`，叠加召唤流每级直接 `+1` 只随从；需在手机浏览器确认中后期同屏实体数、粒子数量上限、低功耗模式（`lowPower`）切换以及不同画质档位下的帧率稳定性。
4. **`orbit`/`aura`/`nova` 范围放大与 `meleeAreaMul` 绘制同步**：Lv1 范围放大 35%~45% 后，且 `orbit`/`aura` 渲染半径现已乘 `meleeAreaMul`，需确认贴图/光环视觉边界是否与实际伤害判定圈一致，是否遮挡地面弹幕与预警圈。
5. **烬环（Storm）3 分钟 3 次收缩的视野与压迫感**：半径改为 `2100 → ~1432px`、每 45s 收缩一次，需在手机竖屏（镜头 `0.55×`）下确认 45s/90s/135s 收缩动画、边缘提示与走位空间是否合理。
6. **结算屏新评级与成就弹窗**：在浏览器实打一局通关 `l01`（普通/困难/噩梦/无伤），确认 `GameOverScreen` 显示「坚守者 / 老兵 / 守夜班」而非「初燃」，且 `Achievements` 5 个改造后的幕进度/特殊成就能正常弹出与写入存档。
7. **异变屏卡面与升级屏前 2 升过滤**：在异变屏确认 4 个异变的新文案（带代价）在窄屏下不换行截断（同时跟进 `MutationScreen.ts:455` 信用点倍率接线）；在开局前 2 次升级确认不再出现带「需要：X」的废卡，且暴伤道具在 0 暴击角色身上正确标出「需要：暴击率」。
8. **画质档位、粒子数量、缓存策略与图片加载时机（通用真机回归）**：虽本批未直接改动渲染管线、静态层预热（`prewarmCreatureLayers`）与资源缓存策略，但开局高威胁敌种延后至 25~60s 登场、Boss 登场与预警圈触发更频繁，需在真机冷启动与弱网环境下确认贴图/图片首次加载时机无卡顿闪帧、离屏缓存未溢出、高/低画质档位下粒子数量与特效表现正常。
