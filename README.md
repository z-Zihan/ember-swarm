# Ember Swarm · 余烬虫群

> 手机竖屏优先的幸存者类游戏，用 TypeScript 和 Canvas 2D 开发，零运行时依赖。

## 玩法

首局从标题页点「立即开战」，直接进入第 1 关。左半屏按住拖动，武器会自动攻击，右下角的技能亮了就能用。靠近虫群掉落的绿色经验石，经验条满了就暂停选卡。

- **通关**　全程 5 幕，每幕 5 关，共 25 关，每关约 3 分钟。击破全部关主就算通关，幕终关要连副将一起打倒。通关可解锁下一关。本关过了普通解锁困难，过了困难解锁噩梦。
- **撤离**　进信标绿圈累计守满 10 秒，撤离成功另得信用点加成。离圈只暂停计时，守圈时倒下仍算通关。
- **选卡**　通常三选一，有额外候选时四选一。触屏默认点卡立即选，第一次升级可打开「先预览」，以后可在暂停页切换「快速选卡」。
- **出发前准备**　20 位主角各有出身幕、初始武器和主动技能。异变协议可以选 0～3 项，增加风险换取信用点加成。
- **改装与成就**　信用点可用于改装基地。53 个节点分属火工、生存、经济、技工、感知和运气 6 个分支。「仓库 → 成就」可查 26 项成就的进度。
- **声音与画面**　标题和暂停页都能静音。暂停页可开关「减少震动和闪光」，没有保存过选择时跟随系统的「减少动态效果」。

键盘用 WASD 或方向键移动，Q 或空格放技能，Esc 暂停或继续，M 切换静音，F3 查看性能信息。升级时按 1 / 2 / 3 / 4 直接选卡，或用左右键切换、Enter 确认。

## 世界观

从第七避难所出发，穿过烬土、盐与铁、霜与瓷、炉火、环城，合上总闸，点亮烬环。文案多写眼前的物件，用口语，不用玄幻词。

## 存档与备份

换网址或设备前，在旧网址的「仓库 → 存档」点「导出备份」，再到新网址点「导入备份」。确认后文件里的进度会替换本机进度。结算时若提示没存好，先别刷新，按画面提示重试保存或导出本局。

`src/game/save.ts` 使用当前网站的 localStorage。本机记录版本为 `SAVE_VERSION = 4`，沿用旧版的键名。

| 键 | 用途 |
|---|---|
| `ember-swarm.records.v1` | 主档，能正常读取时优先使用 |
| `ember-swarm.records.v1.bak` | 备档，主档缺失或无法解析为有效记录时尝试读取 |
| `ember-swarm.records.v1.corrupt` | 主备均无有效记录但仍有原文，或写后核对发现难度奖凭据受损时，尝试留存主备原文 |
| `ember-swarm.records.v1.pre-import` | 导入前的本机进度，写入或读回核对失败就停止替换 |

普通备份是 JSON 文件，格式版本为 `EXPORT_VERSION = 11`。顶层有 `app`（`ember-swarm`）、`version`（文件版本）、`exportedAt`（导出时间）、`records`（进度）和 `digest`（进度的 SHA-256 摘要）。

- 为兼容 v1.7.13，普通备份里的 `records.version` 仍写 `3`。
- `bestTime`、`bestKills`、`runs`、`evacs` 记录最佳时间、最高击杀、局数和成功撤离次数。`levelProgress` 记录每关已通过的最高难度，`charRuns` 记录主角局数和各关难度奖领取情况。
- `credits` 是余额，`base` 是基地改装等级，`evolutions` 是解锁过的进化武器，`achievements` 是成就解锁时间，可选的 `daily` 是上次领取每日首场奖励的日期。
- `totalKills`、`totalBosses`、`totalCredits` 分别统计累计击杀、击破关主和获得的信用点。

**新版存档只读。** 本机主档或备档任一份的记录版本高于 4 时，标题会提示更新，结算、基地改装和导入都不会覆盖本机进度。仓库可「导出存档原文」，按存储键保留新版记录的原始文本。选中的备份文件若格式高于 11 或记录版本高于 4，只能预览能识别的统计。仓库暂时无法核实进度时，导入和导出都会停用，点「重新核对」再试。

**本机偏好与限制。** 静音（`ember-swarm.muted`）、快速选卡（`ember.quickPick`）、减少震动和闪光（`ember.reducedMotion`）和改装目标（`ember.baseTarget`）单独保存，不随备份迁移。保存时分别尝试写主档和备档，再读回核对整份记录。多个标签页或新旧版本同时操作同一份存档时，一致性保证与 v1.7.13 相同，仍可能互相覆盖，建议只开一个页面操作。

## 开发与检查

界面优先按 390×844 手机竖屏检查，兼顾小屏、横屏和桌面。通用触区按 `src/ui/widgets.ts` 的 `MIN_TOUCH`（44）设计。

入口在 `src/main.ts`，世界和存档在 `src/game/`，实体在 `src/entities/`，画面与镜头在 `src/render/`，界面与通用控件在 `src/ui/`。关卡、主角、基地和成就见 `src/systems/`，武器目录见 `src/weapons/catalog/`。标题页的版本号由 `vite.config.ts` 从 `package.json` 读取并注入。

锁定的 Vite 要求 Node.js `^20.19.0 || >=22.12.0`。本次本地验证使用 Node 24.18.0。[自动检查](.github/workflows/checks.yml) 指定 `>=22.12.0 <23`，[Pages 发布](.github/workflows/pages.yml) 先复用自动检查，构建任务指定 `22`。开发依赖有 Vite、TypeScript、tsx 和提供 Node 类型声明的 `@types/node`。

```bash
npm ci
npm run dev               # 启动开发服务器
npm run typecheck         # 检查 src 和 vite.config.ts
npm run typecheck:scripts # 用 tsconfig.scripts.json 一并检查 scripts
npm run build             # 先做项目类型检查，再构建到 dist/
```

单独检查菜单和设置可运行 `node_modules/.bin/tsx scripts/regress-settings.ts`。要在本地按自动检查的顺序跑完全部脚本，先通过上面两项类型检查，再从仓库根目录执行以下命令。

```bash
sed -n 's|^.*tsx \(scripts/.*\.ts\)$|\1|p' .github/workflows/checks.yml |
  while read -r script; do
    node_modules/.bin/tsx "$script" || exit 1
  done
```

## 离线与更新

生产构建首次联网打开时会尝试缓存入口和主脚本。战斗图片按需缓存，缺图时部分敌人会用轮廓代替。更新在标题页确认，对局中延后提示。新入口和主脚本核对完整后才切换，保留上一份完整版本供回退。

验证离线时，先用静态服务打开生产构建，等缓存写完，停掉静态服务后重新打开同一地址。检查能否进入标题和战场、能否看见敌人，再恢复服务检查补图。
