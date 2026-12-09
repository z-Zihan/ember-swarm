# 游戏外界面 UI 优化变更记录（CHANGELOG-ui）

依据 `REVIEW.md` 对 9 个游戏外界面及共用输入/控件模块完成缺陷修复与视觉风格统一（方向：**断电避难所的值班台终端**），未改动游戏数值、核心玩法逻辑、存档结构与 `public/` 资源。

---

## 一、总验收结果

- **类型检查**：`npx tsc --noEmit -p .` → **0 错误**
- **生产构建**：`npm run build` → **成功**（93 modules，`dist/assets/index-BlwKxfNX.js` 607.70 kB / gzip 197.95 kB）
- **自动化布局与交互自检**（临时脚本通过 Vite `ssrLoadModule` 加载 9 个界面与 `Input`，测完已删除）：
  - 视口：`390×844`、`360×700`、`1280×720`（3 种尺寸）
  - 覆盖屏幕实例：**27 / 27**（9 屏 × 3 视口）
  - 断言主要按钮/返回键/分段页签/静音键总数：**140 / 140**
  - 最小可点高度：**44px**（全部 `≥44pt`）
  - 重叠 / 越界数：**0**
  - 异变页返回键与出发按钮绘制矩形 = 点击判定矩形：**true**；触屏出发按钮为琥珀实底：**true**
  - `Input` 非战斗菜单技能热区不误吞点击 & `pointerDown` 按住/超容差清零：**true**
  - `PauseMenu` 静音键点击 & 弃局二次确认：**true**
- **静态扫描**：`src/ui/`（不含局内 `HUD.ts`）零 `size: 8/9/10` 过小字号，渲染层零裸系统 Emoji `🔒`/`⚡`。

---

## 二、逐项变更明细

### 1. 战斗技能热区在非战斗菜单误吞右下角点击 + 缺少按住态坐标（严重）
- **问题**：`Input.ts` 在 `pointerdown` 拦截右下角 `skillButtonRect` 时未判断 `joystickEnabled`，导致选关页「改装基地」与底部按钮右侧约 1/4 触屏点按失效；且未暴露按住坐标导致全站 0 按下态。
- **改法**：技能拦截增加 `if (this.joystickEnabled)` 守卫；新增 `get pointerDown(): Vec2 | null` 同时支持触屏与鼠标左键，在抬起、`pointercancel`、窗口失焦及触屏拖动超 `TAP_SLOP(14px)` 时立刻清零；`main.ts` 每帧通过 `setPointerDown(this.input.pointerDown)` 同步给 UI 控件层。
- **文件**：`src/systems/Input.ts`、`src/main.ts`、`src/ui/widgets.ts`
- **验收数字**：390×844 下 `joystickEnabled=false` 时点按 `(340, 780)` `skillPressed=false` 且正常产生点击，`pointerDown` 精确返回 `(340, 780)`；拖动 25px（`>14px`）后 `pointerDown=null`；`joystickEnabled=true` 时点按 `(340, 780)` 正常触发 `skillPressed=true`。
- **没验证什么**：未在真机 iOS Safari / Android Chrome / 微信内置浏览器上实测手势滑动回弹与多指并发触控。

### 2. 建立统一按钮体系、通用顶栏、底图与分段页签控件（严重 / 明显）
- **问题**：全站存在 6 种按钮画法、0 按下态、无禁用/危险态；返回键圆角 `r=3` 且与大标题贴死或重叠；描边角标半透明骑框线透线；`TYPE.note=10` 引发全站 `<11pt` 小字；多处使用系统 Emoji `🔒`/`⚡`。
- **改法**：
  - `color.ts`：补充 `TOKENS.ink3 (#1d2328)`、`TOKENS.muted (#6d767d)`（未解锁/禁用固定灰），微提亮 `TOKENS.boneDim (#a8a399)`。
  - `icons.ts`：新增单色矢量 `drawLockIcon`、`drawBoltIcon`、`drawSpeakerIcon`。
  - `widgets.ts`：`TYPE.note` 提至 `11`，`fitTextStyle` 默认下限提至 `10.5`，`wrapText` 支持 `weight` 参数；`drawEmberButton` 升级为 `primary / secondary / danger / disabled` 四变体 + 机械开关式按下态（下沉 `1px` + 压暗 16% + 顶内阴影），新增 `drawActionButton` 统一 `▶` 与居中文字间距；`backRectFor` 固定为 `(14, 8, 76, 44)`，`drawBackButton` 改 `6px` 左上斜切铭牌 + 按下态；新增 `drawPageHeader`（顶栏角标居中 `y=30`，大标题 `y=74`）、`drawScreenBackdrop`（极暗底图 `alpha 0.28` + 暗角）、`drawSegmentedTabs`（0px 硬朗直角 + 底 3px 激活条 + 按下态 + 矢量锁）；`drawTag` 描边底改为不透明混色 `mix(TOKENS.ink, bg, 0.14)`、圆角 `2` 并支持前置矢量图标 `lock`/`bolt`；`MenuList` 改居中对齐并接入 `variant` 与按下态。
- **文件**：`src/render/color.ts`、`src/ui/icons.ts`、`src/ui/widgets.ts`
- **验收数字**：`tsc --noEmit` 0 错误；全站 140 个主要按钮/页签最小高度 `44px`；非 HUD 界面 `size: 8/9/10` 与渲染层 Emoji 命中数为 `0`。
- **没验证什么**：未进行真实浏览器像素级截图对比，按下态在 60fps/120fps 实机上的主观触感未人工试按。

### 3. 异变页返回键触屏失效、主出发按钮永暗、宽度与热区不统一（严重 / 明显）
- **问题**：`MutationScreen.update()` 未判定 `backRect` 导致触屏被锁死；触屏 `focus=-1` 导致出发按钮恒暗；出发按钮窄屏 `▶` 偏心且宽度与卡片不齐；偏好热区仅 `40px`（`<44pt`）；旋转六边形偏奇幻赛博。
- **改法**：`layout()` 缓存 `this.backRect = backRectFor(w)` 并在 `update()` 点击首行判定返回；出发按钮统一为 `'primary'`（琥珀实底，一屏唯一）+ `drawActionButton` 居中 `▶`，竖屏宽 `w-28` 与卡片齐平；顶栏接入 `drawPageHeader`；偏好区接入 `drawSegmentedTabs` 且高度提至 `44px`；信用点标改 `drawTag(..., outline)`；图标外环改为静止 12 刻度仪表环、外发光 `shadowBlur ≤ 14`。
- **文件**：`src/ui/MutationScreen.ts`
- **验收数字**：390×844、360×700、1280×720 三视口下返回键（`76×44`）、6 个偏好分段（高 `44`）、出发按钮（高 `50`，390 宽下 `x=14, w=362`）均 0 重叠、0 越界；点击返回键中心返回 `'back'`，点击出发按钮中心返回 `'start'`；绘制斜切路径外接框与点击矩形误差 `≤1px`；触屏出发按钮渐变含 `#ffc977`。
- **没验证什么**：未实际截图核验超长合约文案在极窄屏（<360px）上的换行效果。

### 4. 基地改装页与仓库页并入统一体系（严重 / 明显）
- **问题**：`BaseScreen` 未接入 `widgets.ts` 规范，纯黑无底图，手机返回键在右上角且仅 `32px` 高、桌面无返回键，锁定/满级角标实底且含 `🔒`，节点行左右无防撞，效果正文 `10.5px`；`SaveScreen` 纯黑底、拿主按钮当页签、「替换并导入」用主按钮无危险警示、成就行低 alpha 叠暗且左右无防撞。
- **改法**：两屏统一接入 `drawScreenBackdrop` + `drawPageHeader`（基地页全端左上角统一 `76×44` 返回键）；两屏页签全部改走 `drawSegmentedTabs`（高度 `≥44`）；基地节点锁标改 `drawTag(..., variant:'outline', icon:'lock')`、满级改 `outline`、未解锁改 `TOKENS.muted` 固定灰、右侧实测宽扣减防撞、效果正文提至 `12px`；仓库「替换并导入」改 `'danger'` 红色警示按钮 + 顶部警报红条面板，成就行按右侧实测宽扣减防撞且未解锁改固定灰。
- **文件**：`src/ui/BaseScreen.ts`、`src/ui/SaveScreen.ts`
- **验收数字**：两屏在 390×844 / 360×700 / 1280×720 下返回键、全部页签、导出/导入与确认/取消按钮高度均 `≥44px`（其中行动按钮 `50px`），0 重叠、0 越界。
- **没验证什么**：未做 `BaseScreen` / `SaveScreen` 实机浏览器截图；未测试本地文件选择框导出/导入真实 `.json` 文件流程。

### 5. 选关页与选角页顶栏、触区、折行与信息整理（严重 / 明显 / 可改）
- **问题**：两屏返回键贴死标题（桌面选角 `titleY=56` 直接重叠）；选关页含 `🔒` Emoji、5 张缩略图重复 `9px` 幕名条、规则字缩至 `8.5px`、幕终卡底行双标压线；选角页纯黑底、主按钮 240px 不对称、`tagRow` 按 `normal` 折行却以 `700` 绘制导致台词撞立绘。
- **改法**：两屏统一接入 `drawScreenBackdrop` + `drawPageHeader`（标题 `y=74` 距返回键底边 `52` 留足间距）；选关页幕与难度接入 `drawSegmentedTabs`（高 `44` + 矢量锁），缩略图改等宽编号 `01~05`，幕终小标移至关名右侧、底行只留推荐标与时长/Boss，故事正文 `12px`、规则 `11px`（下限 `10.5`），未解锁改固定灰，双按钮走 `drawActionButton`；选角页竖屏主按钮全宽 `w-28`（`h=50`），`tagRow` 传 `weight=700` 给 `wrapText` 并将立绘安全间距扩至 `ps+12`，越过立绘底边后放宽至整卡内宽。
- **文件**：`src/ui/LevelScreen.ts`、`src/ui/CharacterScreen.ts`
- **验收数字**：两屏在 390×844 / 360×700 / 1280×720 下全部返回键、5 幕、3 难度、主/次按钮高度 `≥44px`，5 张关卡卡与详情卡同按钮 0 重叠、0 越界。
- **没验证什么**：未逐一肉眼核查全部 20 名主角的台词/被动在 360×700 竖屏下的浏览器渲染结果。

### 6. 标题页、暂停页、结算页与升级页缺陷修复与视觉统一（严重 / 明显 / 可改）
- **问题**：标题页竖屏 `x=24, w=w-32` 严重偏右、次按钮副标 `9px`、竖屏大立绘踩火狼且与主按钮重复、`levelLabel` 无防撞、`helpRect` 上沿与次按钮底边重叠 3px；暂停页手机无静音入口、合约名 `ROW_H/2` 错位 3px 且无防撞、「返回标题」无危险警示；结算页 `[新纪录]` 透线、新成就未入 `computeCardH` 致底部挤压、头像用旧圆点、倍率字缩至 `8px`；升级页禁用态误用带亮琥珀条的次按钮、「补给」误变实底、含 `⚡` Emoji、`wideTag` 简介压底行联动标、角按钮正圆且硬编码字体。
- **改法**：
  - `TitleScreen.ts`：竖屏对称边距 `left=14, mw=w-28`，竖屏去掉火狼上方重复大立绘，`levelLabel` 走 `fitTextStyle`，次按钮副标提至 `11px`，修正 `helpRect` 不与次按钮重叠，全部接入按下态。
  - `PauseMenu.ts` + `main.ts`：标题行右端增设 `44×44` 矢量喇叭静音按钮；修复合约行 `rowH/2` 对齐并按右侧状态宽限宽；「返回标题」改 `'danger'` 并加 3 秒原地二次确认（「再次点击确认弃局」）。
  - `GameOverScreen.ts`：`computeCardH` 计入新成就高度 `+26`，主角头像优先用 `drawHeroSprite`，倍率下限 `10.5`，`MenuList` 居中 + 按下态，描边 `[新纪录]` 随 `drawTag` 改为不透明混色底不再透线。
  - `LevelUpScreen.ts`：未选卡确认键改 `'disabled'` 哑光无亮条、选卡后切 `'primary'`；`solidTag` 按 `opt.kind` 判定修复「补给」误实底；协同标改用矢量 `icon:'bolt'`；有底行标时简介压至 2 行并加底边预算硬拦截；「钉/封」改 `4px` 斜切方牌走 `drawText`；普通卡收敛发光、改静止刻度环，进化/金卡保留高一档光效对比。
- **文件**：`src/ui/TitleScreen.ts`、`src/ui/PauseMenu.ts`、`src/ui/GameOverScreen.ts`、`src/ui/LevelUpScreen.ts`、`src/main.ts`
- **验收数字**：标题页 390×844 下主按钮左右边距严格对称（`14px / 14px`），与次按钮、`helpRect` 0 重叠；暂停页 `muteRect`（`44×44`）点击返回 `'mute'`，弃局首击返回 `null`、次击返回 `'quit'`；升级页未选卡确认按钮非琥珀实底，角按钮热区 `44×44`；结算页含 2 项新成就时按钮全在屏内且高度 `≥48px`。
- **没验证什么**：未在真实浏览器中截图目视检查 9 屏最终像素效果与动画过渡帧。
