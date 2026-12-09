# 《余烬虫群》游戏外界面 UI 评审与统一方案

> 评审范围：`src/ui/*`（9 个游戏外界面及共用控件）、`src/render/color.ts`、`src/systems/Input.ts`、`src/main.ts`，对照手机竖屏截图 `v114/shots/*`（390×844，2x）。`BaseScreen` 与 `SaveScreen` 无截图，基于源码完整核查；所有结论均已按当前 `v1.3.0` HEAD 代码核实。

---

## 一、一句话总评与评分

**总评**：标题页插画与「深墨 + 骨白 + 琥珀」底色辨识度很好，但 9 个界面叠加了三代画法（电影海报、赛博符文卡、早期纯黑列表），叠加按钮缺少按下/禁用/危险态、触屏漏判与误吞点击、返回键普遍贴死大标题、全站遍布 `<11pt` 小字，移动端仍像“拼装原型”而非“同一套值班台终端”。

| 维度 | 评分 | 理由 |
| --- | :---: | --- |
| 1. 按钮体系 | **4.5 / 10** | 存在 6 种按钮画法；0 按下态、无禁用/危险态；异变页主按钮触屏永暗、返回键点击漏判；技能热区在菜单里误吞点击；宽度与对齐各屏分裂。 |
| 2. 视觉语言一致性 | **5.0 / 10** | 斜切/圆角/直角/正圆混用；`BaseScreen` 未接入 `widgets.ts` v1.3 规范；3 屏纯黑无底图割裂明显；系统彩色 Emoji（`🔒`/`⚡`）破坏暗调氛围。 |
| 3. 手机竖屏信息层级与可读性 | **5.0 / 10** | 主流程清楚，但 `TYPE.note=10` 引发全站 `8~10px` 过小文字；返回键与大标题仅隔 2px；选角撞立绘、暂停合约错位、结算新纪录被框线切穿；手机无静音开关。 |
| 4. 题材风格契合度 | **6.5 / 10** | 标题与战报卡贴合「断电避难所值班」；但异变/升级卡旋转六边形偏奇幻赛博，标题页浮在火狼背上的 3D Q 版立绘也削弱末世沉浸感。 |
| **综合** | **5.3 / 10** | 无需推翻重画，收敛 `widgets.ts` 控件并修复触屏交互硬伤，1 人日内即可拉齐到 7.5+。 |

---

## 二、问题清单

### 严重

1. **异变页 `< 返回` 触屏完全点不动** — `src/ui/MutationScreen.ts:126-140`、`177-178`
   - **现象**：`draw()` 画了 `drawBackButton(ctx, backRectFor(w), fade)`，但 `update()` 点击分支从未判定 `backRectFor(w)`。
   - **原因**：手机无 Esc 键，玩家进异变页后被锁死，只能强行开局再退。
   - **改法**：`layout()` 缓存 `backRect`，`update()` 点击首行判定命中即 `return 'back'`。

2. **战斗技能键热区在非战斗菜单误吞右下角点击** — `src/systems/Input.ts:193-199`
   - **现象**：`pointerdown` 拦截右下角 `skillButtonRect`（390×844 下为 `x:308..372, y:752..816`）时未判断 `this.joystickEnabled`，命中即 `tapDown = null; return;`。
   - **原因**：选关页「改装基地」（`y=756..800`）、升级/异变页底部按钮右侧约 1/4 区域点按失灵。
   - **改法**：技能拦截外加 `if (this.joystickEnabled && ...)`。

3. **异变页主出发按钮在手机上永远显示为暗色次按钮** — `src/ui/MutationScreen.ts:80`、`95`、`509`、`517`
   - **现象**：触屏 `focus` 初始 `-1`、点卡后为 `0..2`，`active = this.focus >= this.offer.length` 恒为 `false`，出发按钮被画成暗色次按钮（见 `mutation.png`）。
   - **原因**：触屏无键盘焦点概念，主 CTA 失去第一眼视觉重心。
   - **改法**：`drawButton` 在 `this.touch` 时恒用琥珀实底主态。

4. **全站 0 按下态，且缺少禁用态与危险态** — `src/systems/Input.ts:135`、`src/ui/widgets.ts:294-358`、`src/ui/LevelUpScreen.ts:397`、`src/ui/SaveScreen.ts:246`、`src/ui/PauseMenu.ts:30`
   - **现象**：`Input` 未暴露按住坐标；`drawEmberButton` 只有 `active: boolean` 两态。升级页不可点的「先点选一张卡」复用带亮琥珀竖条的次按钮（`levelup.png`）；覆盖存档「替换并导入」用主按钮；「返回标题」弃局无危险警示。
   - **原因**：手机无 hover，零按下反馈手感发“死”；禁用像可点、破坏性操作缺警示易误触。
   - **改法**：`Input` 暴露 `pointerDown: Vec2 | null`；`drawEmberButton` 扩展为 `variant: 'primary' | 'secondary' | 'danger' | 'disabled'` + `pressed`。

5. **返回键与大标题普遍贴死/重叠，基地页自成一派且不达 44pt** — `src/ui/widgets.ts:26-28`、`src/ui/LevelScreen.ts:163-168`、`src/ui/CharacterScreen.ts:140-144`、`src/ui/SaveScreen.ts:172-175`、`src/ui/MutationScreen.ts:173-180`、`src/ui/BaseScreen.ts:296-306`、`403`、`429`
   - **现象**：`backRectFor` 在 `x=8, y=6..50`，而选关/选角/仓库页 `titleY=66`（28px 字顶在 `52`，仅隔 2px，见 `level.png`/`character.png`），桌面选角页 `titleY=56` 直接重叠；异变页角标掉到 `y=70` 却仍右移（`mutation.png`）；基地页自绘直角返回键放右上角，手机高仅 **32px**，桌面为 `null`。
   - **原因**：跨屏顶栏锚点失统一，基地页违反最小触区标准。
   - **改法**：抽出 `drawPageHeader`，固定顶栏 `x=14, y=8..52`（角标/眉标居中于 `y=30`），标题下移至 `y=74`，全子页（含基地页全端）接入。

### 明显

6. **按钮体系分裂为 6 种画法，对齐、宽度与触区不一致** — `src/ui/widgets.ts:51-60`、`294-358`、`585-607`、`src/ui/TitleScreen.ts:234`、`251`、`src/ui/CharacterScreen.ts:122`、`248`、`src/ui/MutationScreen.ts:523-536`、`603`、`src/ui/SaveScreen.ts:183`
   - **现象**：同时存在斜切、圆角 `r=3`、直角框、正圆 `r=14`、纯文字链、整行卡 6 种形态；`MenuList` 左对齐而其余页居中，异变页窄屏 `▶` 与文字偏心；竖屏主按钮宽在 240~366px 间跳变，标题页更因 `x=24, mw=w-32` 呈**左 24px / 右 8px** 严重偏右（`title.png`）；`SaveScreen` 拿主按钮当页签；异变页打法偏好热区仅 **40px**（`<44pt`）。
   - **改法**：竖屏主按钮统一 `x=14, w=w-28, h=50`；`MenuList` 改居中并统一出发符画法；页签/分段控件统一走 `drawSegmentedTabs`；偏好热区补至 `44px`。

7. **3 屏纯黑无底图且未接入规范，像“另一个游戏”** — `src/ui/BaseScreen.ts:7`、`202-207`、`282`、`src/ui/CharacterScreen.ts:134-135`、`src/ui/SaveScreen.ts:155-156`
   - **现象**：`BaseScreen` 未导入 `TYPE`/`TAG_H`/`MIN_TOUCH`/`drawEmberButton`，标题硬编码 `30/40px`，与 `CharacterScreen`、`SaveScreen` 一样铺纯黑底；反观 `Mutation`/`LevelUp` 带旋转六边形与 `shadowBlur=26~28`，偏奇幻赛博。
   - **改法**：子页统一走 `drawScreenBackdrop` 极暗底图；`BaseScreen` 接入 `widgets.ts`；异变/升级图标外环改为静止刻度环并收敛发光。

8. **全站遍布 `<11pt` 过小文字与低对比度暗字** — `src/ui/widgets.ts:18`、`src/ui/TitleScreen.ts:298`、`src/ui/LevelScreen.ts:235`、`247-259`、`src/ui/PauseMenu.ts:127-129`、`215`、`src/ui/GameOverScreen.ts:303`、`src/ui/SaveScreen.ts:304`、`src/ui/BaseScreen.ts:368`
   - **现象**：`TYPE.note=10` 且多处再缩至 `8~9.5px`（标题次按钮副标 `9px`、选关幕名 `9px`/规则 `8.5px`、结算倍率 `8px`）；未解锁项叠 `0.45~0.55` alpha 在 `steel` 上，对比度不足 3:1。
   - **改法**：`TYPE.note` 提至 `11`（`fitTextStyle` 下限 `10.5`）；次按钮副标改 `11px`；未解锁文字改用固定灰 `#6d767d` 替代低 alpha 叠暗。

9. **多处局部文字碰撞、错位与静默截断** — `src/ui/CharacterScreen.ts:286-289`、`303-305`、`src/ui/PauseMenu.ts:213-214`、`src/ui/GameOverScreen.ts:123`、`256`、`309-315`、`src/ui/LevelUpScreen.ts:564-603`、`src/ui/BaseScreen.ts:342-366`、`src/ui/SaveScreen.ts:327-331`
   - **现象**：① 选角 `tagRow` 用 `normal` 折行却用 `700` 粗体绘制，台词撞立绘圆（`character.png`），超底边直接静默裁掉；② 暂停合约名误写 `ROW_H/2`（+15）而同行用 `rowH/2`（窄屏 +12）下沉 3px（`pause.png`），描述无防撞；③ 结算 `[新纪录]` 透明骑框线被横线切穿（`gameover.png`），新成就 `+24px` 未入 `computeCardH()` 挤压底部；④ 升级武器卡 `wideTag` 下移后第 3 行简介（`y+130`）会压底行联动标；⑤ 基地行与成就行左右两列均无宽度防撞。
   - **改法**：`wrapText` 支持 `weight`；暂停行改 `rowH/2` 并限宽；`drawTag` 描边底改不透明 `mix(ink, bg, 0.14)`；`computeCardH` 计入新成就；升级卡有底行标时简介最多 2 行；基地/成就行按右侧实测宽扣减。

10. **手机端缺少静音开关** — `src/main.ts:163`、`541`、`src/ui/PauseMenu.ts:28-31`
    - **现象**：静音仅绑键盘 `M`，移动端无开关或音量入口。
    - **改法**：`PauseMenu` 标题行右端增设 44×44 矢量喇叭静音开关。

### 可改

11. **标题页主角立绘踩火狼且与主按钮重复** — `src/ui/TitleScreen.ts:263-285`：竖屏去掉悬浮大立绘（留给原画与主按钮内小立绘），并给 `levelLabel` 加 `fitTextStyle`。
12. **系统 Emoji 与角标实底漏洞** — `LevelScreen.ts:193,301`、`BaseScreen.ts:356,358`、`LevelUpScreen.ts:26,496,617`、`MutationScreen.ts:465`：用 `icons.ts` 单色矢量图标替代 `🔒`/`⚡`；升级卡实底按 `kind` 判定修复「补给」误变实底（`levelup-cards.png`）；`BaseScreen` 锁/满级标与 `MutationScreen` 信用点标统一走 `drawTag(..., variant: 'outline')`。
13. **选关页信息过载** — `LevelScreen.ts:218,235,249-256`：去掉 5 张同图上重复的 9px 幕名条，改印 `01~05` 编号；幕终标移至关名右侧，底行只留推荐标 + Boss 数避免触碰规则行。
14. **结算页旧圆点头像 & 升级卡角按钮硬编码字体** — `GameOverScreen.ts:207-219`、`LevelUpScreen.ts:383`：结算头像改 `drawHeroSprite`；「钉/封」改 4px 切角方牌并走 `drawText`。

---

## 三、风格方向与可执行优化方案（1 人日内）

### 风格方向：断电避难所的值班台终端

衔接现有琥珀插画与 `#0b0d0f`/`#e8e4da`/`#ffb347` 配色，确立「备用电源配电柜 × 金属铭牌」视觉语言：
- **配色收敛**：保留现有 Token，仅增抬升层 `ink3 (#1d2328)` 与微提亮次字 `boneDim (#a8a399)`；UI 强调色统一 `TOKENS.signal`（不再混用 `PALETTE.gold`）；稀有度五色仅限武器/道具。
- **形状二元化**：① 所有可点按钮（主/次/危险/禁用/返回）一律**左上斜切铭牌**（小 `cut=6`、常 `10`、大 `12`），取消返回键 `r=3` 圆角；② 卡片/面板/分段页签一律 **0px 硬朗直角** + `1px rgba(bone,0.2)` 细线 + **单侧色条**（列表卡左 3px、模态大框顶 3px）；③ 角标 `r=2`、`h=20`，描边用不透明深混色底。
- **材质与动效克制**：子页共用极暗底图（`alpha 0.28` + 暗角）消灭纯黑割裂；异变/升级圆盘改静止刻度环、`shadowBlur≤14`；补齐机械开关式按下态（下沉 `1px` + 压暗 12%），去 Emoji。

---

### 必做清单（预计 ~6.5 小时，1 名工程师 1 天内完成）

| # | 修改文件 | 修改内容 | 验收标准（脚本/截图） | 工时 |
| :-: | --- | --- | --- | :-: |
| B1 | `src/systems/Input.ts` | ① 技能拦截仅在 `joystickEnabled` 为真时生效；② 暴露 `pointerDown: Vec2 \| null`（拖动超 `TAP_SLOP` 或抬起时清零）。 | `tsc --noEmit` 0 错；选关页点「改装基地」右端（`340,780`）可正常进入；按住按钮能读到非空 `pointerDown`。 | 0.5h |
| B2 | `src/ui/widgets.ts`、`src/render/color.ts`、`src/ui/icons.ts` | ① 补 `ink3`、微提亮 `boneDim`、`TYPE.note=11`；② `drawEmberButton` 扩展四变体（`primary`/`secondary`/`danger`/`disabled`）+ `pressed`；③ `drawBackButton` 改 6px 左上切角，`backRectFor` 改 `x:14, y:8, w:76, h:44`；④ 新增 `drawPageHeader`、`drawScreenBackdrop`、`drawSegmentedTabs`；⑤ `drawTag` 描边底改不透明 `mix`；⑥ `wrapText` 支持 `weight`；⑦ `icons.ts` 加矢量锁/闪电/喇叭。 | `tsc --noEmit` 0 错；`rg` 核查 `src/ui` 无 `size: 9`/`size: 8` 及裸 Emoji `🔒`/`⚡`；截图确认描边标不透线、按下态可见。 | 1.8h |
| B3 | `src/ui/MutationScreen.ts` | ① 缓存 `backRect` 并在 `update()` 判定返回；② 触屏主按钮恒为 `primary`、宽 `w-28` 并修正 `▶` 居中；③ 接入 `drawPageHeader` 与 `drawSegmentedTabs`，偏好热区提至 `44px`；④ 信用点改 `drawTag`。 | 390×844 截图：顶栏返回与角标同行居中、底按钮醒目琥珀实底且与卡同宽；触屏点 `< 返回` 生效。 | 0.8h |
| B4 | `src/ui/BaseScreen.ts`、`src/ui/SaveScreen.ts` | ① 两屏接入 `drawScreenBackdrop` + `drawPageHeader`（基地页去掉右上 32px 返回键，桌面同样有返回键）；② 基地页接入 `TYPE`/`TAG_H`/矢量锁、行内左右防撞、锁/满级传 `outline`；③ 仓库页签改 `drawSegmentedTabs`、「替换并导入」改 `danger`、成就行限宽。 | 补拍 `base.png`、`save.png`（390×844）：返回键均在左上 44px 高、无纯黑割裂、无左右撞字、导入确认呈红警示。 | 1.2h |
| B5 | `src/ui/LevelScreen.ts`、`src/ui/CharacterScreen.ts` | ① 接入 `drawPageHeader` 消除返回键贴标题与桌面重叠；② 选角页接 `drawScreenBackdrop`、主按钮全宽 `w-28`、`tagRow` 按粗体折行防撞立绘；③ 选关页用矢量锁替 `🔒`、去缩略图幕名改编号 `01~05`、整理幕终卡防压线。 | 390×844 核对 `level.png`/`character.png`：返回键距标题 ≥16px、选角台词不碰立绘、选关无黄 Emoji 与压线。 | 1.0h |
| B6 | `src/ui/TitleScreen.ts`、`src/ui/PauseMenu.ts`、`src/ui/GameOverScreen.ts`、`src/ui/LevelUpScreen.ts` | ① 标题页修正对称边距 `x=14, mw=w-28`、副标 `11px`、竖屏去火狼上重复立绘、`levelLabel` 限宽；② 暂停页修合约 `rowH/2` 错位与防撞、右上加 44×44 静音键、「返回标题」改 `danger`；③ 结算页 `computeCardH` 含新成就、`MenuList` 居中、头像用 `drawHeroSprite`；④ 升级页禁用态去琥珀条、修「补给」误实底、有底行标时简介上限 2 行。 | 390×844 核对 `title`/`pause`/`gameover`/`levelup`：标题对称、暂停可静音且合约对齐、结算无穿透底挤、升级禁用态清晰。 | 1.2h |

### 可做（有余力再做）

- 异变/升级图标外环去掉旋转六边形改静止刻度环、`shadowBlur≤14`（`MutationScreen.ts:403-424`、`LevelUpScreen.ts:530-550`）。
- 暂停页「返回标题」增加原地 3 秒二次确认，防误触弃局。
- 选角详情卡在矮屏支持内部轻滑或精简字段，消除静默截断。

### 不做

- 不引入 DOM 叠加层或 UI 框架，保持纯 Canvas 2D 零依赖。
- 不重绘任何插画/立绘/武器图标资产；不改动 `HUD.ts` 与 `ember-swarm.records.v1` 存档结构。
- 不手搓 Canvas 音量滑条，移动端用静音开关（后续可扩展三档点按切换）更稳。

---

## 四、最强反方意见（方案最可能在哪里失败）

1. **「字号 ≥11pt + 顶栏多让 10px」在 360×780 或微信内置浏览器极易触发连锁溢出**：选关（5 卡 + 难度 + 双按钮）、异变（3 卡 + 6 偏好 + 出发 + 合约）在 390×844 已逼近像素极限，纯 Canvas 手算坐标无自动流式布局，微信顶部吃掉 ~88px 后可能把底部按钮挤出视口。**对策**：必须将 `360×700` 纳入必测视口，列表区高度严格由剩余空间反算。
2. **过度克制可能削弱升级选卡的爽感**：值班台气质偏冷静，但升级选卡是肉鸽核心多巴胺峰值，若金卡/进化卡与战报卡同样素净，会显得反馈平淡。**对策**：普通卡克制、仪表格调，进化/传说卡保留明显高一档的光效与脉冲对比。
3. **改动 `Input.ts` 技能拦截与新增 `pointerDown` 暗藏手感回归**：若列表拖动超过 `TAP_SLOP` 后未及时清零 `pointerDown`，滑动基地/选角列表时手指下的行会闪烁按下态；状态机切换 `joystickEnabled` 若慢一帧，回战斗首帧技能可能失灵。**对策**：严格在 `dragDY` 触发即清空 `pointerDown`，并核查 `main.ts` 状态切换顺序。
4. **缺少 `BaseScreen`/`SaveScreen` 截图基线易漏测**：现有截图漏了改动最大的基地与仓库页，而 Canvas 排版问题 `tsc` 检不出来，必须补齐全部 9 屏双视口（390×844 与 360×700）实机截图验收。
