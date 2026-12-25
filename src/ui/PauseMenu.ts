import { reducedMotion, toggleMotion } from '../render/motion';
import { ITEM_BY_ID, effectText, itemBonuses, type ItemEffectKey } from '../systems/Items';
import { hasBeneficiary, ITEM_EFFECT_NAME, NEEDS_BY_KEY } from '../systems/ItemBenefit';
import type { World } from '../game/World';

import { formatTime } from '../game/math';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { joystickRight, toggleJoystickRight, type Input } from '../systems/Input';
import { mutationDefOf } from '../systems/Mutations';
import { PASSIVE_DEFS, PASSIVE_IDS } from '../systems/Passives';
import { REWARD_BY_ID } from '../systems/Rewards';
import { weaponDefOf } from '../weapons/registry';
import { drawSpeakerIcon } from './icons';
import {
  MIN_TOUCH,
  MenuList,
  SHORT_H,
  TYPE,
  contains,
  dimScreen,
  drawActionButton,
  drawEmberButton,
  drawPanel,
  drawRule,
  drawText,
  fitTextStyle,
  isPressed,
  measureText,
  quickPickEnabled,
  shortScale,
  toggleQuickPick,
  type Rect,
  type TextStyle,
  wrapText,
} from './widgets';

export type PauseAction = 'resume' | 'quit' | 'mute';

const CARD_W = 430;
const PAD = 24;
const ROW_H = 30;
const MENU_H = 48;
const MENU_GAP = 10;
/** 手机（窄屏）版：更紧的边距与行高，按钮加高到 50 便于点按 */
const N_PAD = 14;
const N_ROW_H = 26;
const N_MENU_H = 50;
/** 弃局原地二次确认倒计时（秒） */
const QUIT_CONFIRM_SEC = 3;

/** 卡片小标签（参考 .m-k） */
const KICKER: TextStyle = { size: TYPE.note, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.steel };

/** 暂停菜单：细线卡片 + 静音开关 + 当前构筑一览 + 继续 / 危险弃局（3 秒二次确认） */
export class PauseMenu {
  private readonly menu = new MenuList<'resume' | 'quit'>([
    { label: '继续游戏', action: 'resume', hint: 'Esc', variant: 'primary' },
    { label: '返回标题', action: 'quit', variant: 'danger' },
  ]);
  private time = 0;
  private quitConfirmTimer = 0;
  /** 静音状态（由 main 同步 audio.muted） */
  muted = false;
  /** 标题行右端 44×44 静音按钮（虚拟坐标系下） */
  private muteRect: Rect = { x: 0, y: 0, w: MIN_TOUCH, h: MIN_TOUCH };
  /** v1.7.8 触屏专用开关，位于构筑滚动区与「继续游戏」之间。 */
  private rightRect: Rect | null = null;
  private quickPickRect: Rect | null = null;

  // v1.8.0：冻结期间道具不变，每次打开重新按实际等级合计，出身赠品也在里面。
  private motionRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private itemsRect: Rect | null = null;
  private expanded = false;
  private items: { name: string; effects: string[] }[] | null = null;

  // v1.8.0：暂停时背包冻结。每次打开重取持有内容，换行只随正文宽度变动。
  private itemRows: { name: string; lines: string[] }[] | null = null;
  // v1.8.0：奖励被动独立于逐件道具。只读当前已配齐的协同和联动，不把升级卡的候选当成持有。
  private extras: { title: string; rows: { name: string; lines: string[] }[] }[] | null = null;

  private extraRows(ctx: CanvasRenderingContext2D, world: World, width: number) {
    const wrap = (text: string) => wrapText(ctx, text, width - 6, 13);
    return [
      { title: '奖励被动', rows: [...world.rewards.owned].flatMap(id => {
        const def = REWARD_BY_ID.get(id);
        if (def?.kind !== 'passive') return [];
        const used = def.op === 'surviveLethal' && world.rewards.usedLethal;
        return [{ name: def.name + (used ? ' · 已用掉' : ''), lines: used ? [] : wrap(def.copy) }];
      }) },
      { title: '持续协同', rows: world.player.synergies.map(s => ({ name: s.name, lines: wrap(s.desc) })) },
      { title: '本局联动', rows: world.links.active.map(({def}) => ({
        name: `${def.name} · 生效 ${world.links.effectCount(def.id)} 次`, lines: [],
      })) },
    ].filter(group => group.rows.length);
  }
  private cachedLayout: {
    w: number; h: number; k: number; touch: boolean; perf: boolean;
    card: ReturnType<PauseMenu['layoutCard']>;
  } | null = null;

  private inventory(world: World) {
    return Object.entries(world.player.items).flatMap(([id,level]) => {
      const def = ITEM_BY_ID.get(id);
      if (!def || level <= 0) return [];
      const totals = itemBonuses({ [id]: level });
      const effects = (Object.keys(def.effects) as ItemEffectKey[]).map(key => {
        const need = NEEDS_BY_KEY[key];
        const condition = need && !hasBeneficiary(world, key) ? `（需要${need}）` : '';
        const unit = key === 'summonCountAdd' ? ' 只' : '';
        return `${ITEM_EFFECT_NAME[key]} ${effectText(key, totals[key])}${unit}${condition}`;
      });
      return [{ name: `${def.name} · ${level} 级`, effects }];
    });
  }

  private scroll = 0;
  private maxScroll = 0;
  private buildRect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  /** v1.7.8：打开暂停页的首帧就要布局，不能等下一次 update 才区分触屏。 */
  private isTouch = false;

  open(isTouch = false): void {
    this.extras = null;
    this.isTouch = isTouch;
    this.items = null;
    this.itemRows = null;
    this.cachedLayout = null;
    this.itemsRect = null;
    this.expanded = false;
    this.scroll = 0;
    this.menu.selected = 0;
    this.time = 0;
    this.quitConfirmTimer = 0;
    this.menu.setLabel('quit', '返回标题');
  }

  /** 菜单与静音按钮布局（update 与 draw 共用，保证命中区与绘制一致） */
  private layoutCard(world: World, w: number, h: number): {
    narrow: boolean;
    pad: number;
    rowH: number;
    menuH: number;
    statCols: number;
    statRows: number;
    stats: readonly (typeof PASSIVE_IDS)[number][];
    cw: number;
    ch: number;
    cx: number;
    cy: number;
    ix: number;
    iw: number;
    menuY: number;
  } {
    // v1.8.0：更新和绘制共用排版，旋转、缩放、切换输入或性能信息时重算触区。
    const cached = this.cachedLayout;
    if (cached && cached.w === w && cached.h === h && cached.k === this.k
      && cached.touch === this.isTouch && cached.perf === !!this.perf) return cached.card;
    const narrow = w < 640 || h < 520;
    // v1.8.0：必留静音、两项设置和继续、返回。矮屏先压缩标题，清单使用剩余高度滚动。
    const compact = h < 480;
    const pad = compact ? 10 : narrow ? N_PAD : PAD;
    const rowH = narrow ? N_ROW_H : ROW_H;
    const menuH = compact ? Math.ceil(MIN_TOUCH / this.k) : narrow ? N_MENU_H : MENU_H;
    const stats = PASSIVE_IDS.filter((id) => world.player.passiveLevels[id] > 0);
    const statCols = narrow ? 1 : 2;
    const statRows = Math.max(1, Math.ceil(stats.length / statCols));
    const cw = Math.min(CARD_W, w - 28);
    const items = this.items ??= this.inventory(world);
    const itemH = 34 + items.slice(0, 2).reduce((sum, item) => sum + rowH + item.effects.length * 18 + 6, 0);
    const headH = narrow ? (this.perf ? 140 : 124) : 150;
    const gap = compact ? 6 : MENU_GAP;
    const preferredH = pad * 2 + headH + itemH + 4 * 34 + (world.weapons.length + statRows + 2) * rowH + 24;
    const ch = Math.min(h - 20, preferredH + (menuH + gap) * 3);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(10, (h - ch) / 2));
    const ix = cx + pad;
    const iw = cw - pad * 2;
    const menuY = cy + ch - pad - (menuH * 2 + gap);
    const settingsY = menuY - menuH - gap;
    // v1.8.0：触屏三项并排，状态另起一行，保留原高度及配置区。
    const quickW = Math.floor((iw - 12) * 0.29);
    this.rightRect = this.isTouch ? { x: ix + iw - quickW * 2 - 6, y: settingsY, w: quickW, h: menuH } : null;
    this.quickPickRect = this.isTouch ? { x: ix + iw - quickW, y: settingsY, w: quickW, h: menuH } : null;
    this.motionRect = { x: ix, y: settingsY, w: this.isTouch ? iw - quickW * 2 - 12 : iw, h: menuH };
    // 静音按钮放卡片右上角标题行右端（44×44，绝不压大标题与信息行）
    const muteSize = Math.ceil(MIN_TOUCH / this.k);
    this.muteRect = { x: ix + iw - muteSize, y: cy + pad + 4, w: muteSize, h: muteSize };
    this.menu.layout(ix + iw / 2, menuY, iw, menuH, gap);
    const card = { narrow, pad, rowH, menuH, statCols, statRows, stats, cw, ch, cx, cy, ix, iw, menuY };
    if (cached?.card.iw !== iw) this.itemRows = this.extras = null;
    this.cachedLayout = { w, h, k: this.k, touch: this.isTouch, perf: !!this.perf, card };
    return card;
  }

  /** 横屏矮屏（k<1）时按虚拟坐标布局，触点除以 k 再命中 */
  update(dt: number, input: Input, w: number, h: number, world: World): PauseAction | null {
    this.isTouch = input.isTouch;
    this.menu.showHints = input.showKeyHints;
    this.time += dt;
    if (this.quitConfirmTimer > 0) {
      this.quitConfirmTimer = Math.max(0, this.quitConfirmTimer - dt);
      if (this.quitConfirmTimer === 0) this.menu.setLabel('quit', '返回标题');
    }
    if (input.pressedAny('Escape')) return 'resume';
    this.k = this.scaleFor(w, h);
    this.layoutCard(world, w / this.k, h / this.k);
    const start = input.dragStart ?? input.mouse;
    if (contains(this.buildRect, { x: start.x / this.k, y: start.y / this.k })) {
      this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll + (input.wheelY - input.dragDY) / this.k));
    }

    // 先检查静音开关点击（不影响菜单其它点击）
    const peekClick = input.consumeClick();
    if (peekClick) {
      const pt = this.k === 1 ? peekClick : { x: peekClick.x / this.k, y: peekClick.y / this.k };
      if (contains(this.muteRect, pt)) return 'mute';
      if (contains(this.motionRect, pt)) {
        toggleMotion();
        world.camera.clearShake();
        return null;
      }
      if (this.itemsRect && contains(this.buildRect, pt) && contains(this.itemsRect, pt)) {
        this.expanded = !this.expanded;
        this.scroll = 0;
        return null;
      }
      if (this.rightRect && contains(this.rightRect, pt)) {
        toggleJoystickRight();
        // v1.8.0：只有换手才释放旧触点，让新侧立即接管，普通暂停继续保留摇杆。
        input.releaseJoystick();
        return null;
      }
      if (this.quickPickRect && contains(this.quickPickRect, pt)) {
        toggleQuickPick();
        return null;
      }
      const rects = this.menu.getRects();
      const idx = rects.findIndex((r) => contains(r, pt));
      if (idx >= 0) {
        this.menu.selected = idx;
        return this.handleMenuAction(idx === 0 ? 'resume' : 'quit');
      }
      return null;
    }

    const act = this.k === 1 ? this.menu.update(input) : this.menu.updateScaled(input, this.k);
    return act ? this.handleMenuAction(act) : null;
  }

  private handleMenuAction(act: 'resume' | 'quit'): PauseAction | null {
    if (act === 'resume') return 'resume';
    // 弃局原地 3 秒二次确认，防止手机误触直接丢进度
    if (this.quitConfirmTimer > 0) {
      this.quitConfirmTimer = 0;
      this.menu.setLabel('quit', '返回标题');
      return 'quit';
    }
    this.quitConfirmTimer = QUIT_CONFIRM_SEC;
    this.menu.setLabel('quit', '再次点击放弃本局');
    return null;
  }

  /** 列表按内容自然高度排版，只缩放横屏且不缩小实际按钮触区。 */
  private scaleFor(w: number, h: number): number {
    return Math.max(MIN_TOUCH / MENU_H, shortScale(w, h, SHORT_H));
  }

  /** 当前缩放（横屏矮屏 <1） */
  k = 1;

  /** 性能信息（由 main 传入）：当前帧率 / 本局最低帧率 */
  perf: { fps: number; minFps: number; perfLevel?: number } | null = null;
  private stackPerf = false;

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.66);
    const k = this.scaleFor(w, h);
    this.k = k;
    if (k < 1) {
      ctx.save();
      ctx.scale(k, k);
      this.drawCard(ctx, world, w / k, h / k);
      ctx.restore();
      return;
    }
    this.drawCard(ctx, world, w, h);
  }

  private drawCard(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const L = this.layoutCard(world, w, h);
    const { narrow, pad, rowH, statCols, statRows, stats, cw, ch, cx, cy, ix, iw } = L;
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, 1, 0.94);

    let y = cy + pad + 8;
    const compact = h < 480;
    if (!compact) {
      drawText(ctx, '撤入掩体 · 行动暂停', ix, y, KICKER);
      y += narrow ? 30 : 40;
      drawText(ctx, '已暂停', ix - 2, y, { size: TYPE.title, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });
    }
    // 右上 44×44 静音开关
    const mr = this.muteRect;
    const mPressed = isPressed(mr, this.k);
    drawEmberButton(ctx, mr, 'secondary', 1, { pressed: mPressed });
    drawSpeakerIcon(
      ctx,
      mr.x + mr.w / 2,
      mr.y + mr.h / 2 + (mPressed ? 1 : 0),
      9,
      this.muted,
      this.muted ? TOKENS.alarm : TOKENS.bone,
      1,
    );

    y += narrow ? 32 : 42;
    const wave = Math.max(0, world.spawner.wave) + 1;
    const lv = world.level ? `第 ${world.levelIndex + 1} 关 ${world.level.name}${world.difficultyTier ? ` · ${['', '困难', '噩梦'][world.difficultyTier]}` : ''} · ` : '';
    const waveText = `第 ${wave} 波`;
    const runText = `存活 ${formatTime(world.time)} · 击杀 ${world.kills} · LV ${world.player.level}`;
    const infoStyle = { size: TYPE.note, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel } as const;
    if (compact) {
      const label = `已暂停 · ${lv}${waveText}`;
      drawText(ctx, label, ix, cy + pad + 16, fitTextStyle(ctx, label, iw - mr.w - 8, { ...infoStyle, color: TOKENS.bone, size: 15 }, 11));
      drawText(ctx, runText, ix, cy + pad + 36, fitTextStyle(ctx, runText, iw - mr.w - 8, infoStyle, 11));
      y = cy + pad + mr.h + 12;
    } else if (narrow) {
      drawText(ctx, lv.replace(/ · $/, ''), ix, y, fitTextStyle(ctx, lv, iw, infoStyle, 10.5));
      y += 16;
      drawText(ctx, `${waveText} · ${runText}`, ix, y, fitTextStyle(ctx, `${waveText} · ${runText}`, iw, infoStyle, 10.5));
    } else {
      const info = `${lv}${waveText} · ${runText}`;
      const perfText = this.perf ? `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${(this.perf.perfLevel ?? 0) > 0 ? ` · 画质${this.perf.perfLevel}` : ''}` : '';
      const perfW = perfText ? measureText(ctx, perfText, { size: TYPE.note, mono: true, spacing: 0.06 }) + 16 : 0;
      this.stackPerf = !!perfText && measureText(ctx, info, { ...infoStyle, size: 10.5 }) + perfW > iw;
      drawText(ctx, info, ix, y, fitTextStyle(ctx, info, this.stackPerf ? iw : iw - perfW, infoStyle, 10.5));
    }
    if (this.perf && !compact) {
      const low = this.perf.minFps < 40;
      const plv = this.perf.perfLevel ?? 0;
      if (narrow || this.stackPerf) y += 16;
      const perfText = `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${plv > 0 ? ` · 画质${plv}` : ''}`;
      drawText(ctx, perfText, ix + iw, y, fitTextStyle(ctx, perfText, iw, {
        size: TYPE.note,
        mono: true,
        spacing: 0.06,
        align: 'right',
        color: low ? PALETTE.hp : TOKENS.steel,
      }, 10.5));
    }
    if (!compact) y += 28;

    this.buildRect = { x: ix, y, w: iw, h: this.motionRect.y - 8 - y };
    this.scroll = Math.min(this.scroll, this.maxScroll);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, y, iw, this.buildRect.h);
    ctx.clip();
    ctx.translate(0, -this.scroll);
    // v1.8.0：短清单直接读，长清单保留第一件和展开键。命中区也随清单滚动。
    const items = this.items ?? [];
    const fold = items.length > 2 || (items.length > 1 && this.buildRect.h < 180);
    const label = `已有道具 ${items.length}`;
    this.itemsRect = null;
    if (fold) {
      const height = Math.ceil(MIN_TOUCH / this.k);
      this.itemsRect = { x: ix, y: y - this.scroll, w: iw, h: height };
      drawActionButton(ctx, { ...this.itemsRect, y }, label + (this.expanded ? ' · 收起' : ' · 展开'), 'secondary', 1,
        { size: 14, pressed: isPressed(this.itemsRect, this.k) });
      y += height;
    } else y = this.section(ctx, label, ix, y, iw);
    // v1.8.0：不可见行只累计真实高度，不向画布提交文字或分隔线。
    const rows = this.itemRows ??= items.map(item => ({
      name: item.name, lines: item.effects.flatMap(effect => wrapText(ctx, effect, iw - 6, 13)),
    }));
    const first = this.buildRect.y + this.scroll;
    const last = first + this.buildRect.h;
    const count = fold && !this.expanded ? 1 : rows.length;
    // v1.8.0：逐件道具、奖励和组合说明都按实画行数推进，共用同一段裁剪。
    const drawRow = (row: typeof rows[number]) => {
      const end = y + rowH + row.lines.length * 18 + 6;
      if (end > first && y < last) {
        if (y + rowH > first) drawText(ctx, row.name, ix, y + rowH / 2, { size: 14, weight: 700, align: 'left', color: TOKENS.signal });
        let top = y + rowH;
        for (const line of row.lines) {
          if (top < last && top + 18 > first) drawText(ctx, line, ix + 4, top + 9, { size: 13, align: 'left', color: TOKENS.bone });
          top += 18;
        }
        if (end < last) drawRule(ctx, ix, end, iw);
      }
      y = end;
    };
    for (let i = 0; i < count; i++) drawRow(rows[i]!);
    y += 10;
    // 武器
    y = this.section(ctx, '武器', ix, y, iw);
    for (const wpn of world.weapons) {
      const def = weaponDefOf(wpn.id);
      ctx.fillStyle = def.color;
      ctx.fillRect(ix, y + rowH / 2 - 3, 6, 6);
      drawText(ctx, def.name, ix + 16, y + rowH / 2, { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
      // v1.8.0：试射与换装共用当前武器栏，试用身份跟随内核记录的编号。
      const status = (world.trialWeapon?.id === wpn.id ? '试用 · ' : '') + (wpn.evolved ? '武器进化' : `${wpn.level} 级`);
      drawText(ctx, status, ix + iw, y + rowH / 2, { size: 12, mono: true, align: 'right', color: TOKENS.bone });
      y += rowH;
      drawRule(ctx, ix, y, iw);
    }
    y += 10;

    // v1.8.0：与道具共用裁剪和滚动范围，不改变下方设置、继续和返回的触区。
    for (const group of this.extras ??= this.extraRows(ctx, world, iw)) {
      y = this.section(ctx, group.title, ix, y, iw);
      for (const row of group.rows) drawRow(row);
      y += 10;
    }

    // 升级被动 + 本局异变：两者都没有时合成一行，不让暂停页一半是「暂无 / 无」
    if (stats.length === 0 && world.mutations.length === 0) {
      y = this.section(ctx, '升级被动与异变', ix, y, iw);
      const tip = '还没有升级被动和异变。';
      const tipLines = wrapText(ctx, tip, iw, narrow ? 12 : 13);
      tipLines.slice(0, 3).forEach((tipLine, i) => drawText(ctx, tipLine, ix, y + rowH / 2 + i * 18, { size: narrow ? 12 : 13, align: 'left', color: TOKENS.boneDim }));
      y += rowH + (Math.min(3, tipLines.length) - 1) * 18;
      drawRule(ctx, ix, y, iw);
      y += 10;
    } else {
    // 升级被动
      y = this.section(ctx, `升级被动 ${stats.length}/${world.player.mods.passiveSlots}`, ix, y, iw);
      if (stats.length === 0) {
        drawText(ctx, '暂无', ix, y + rowH / 2, { size: 12, align: 'left', color: TOKENS.boneDim });
      }
      const colW = narrow ? iw : (iw - 20) / 2;
      stats.forEach((id, i) => {
        const def = PASSIVE_DEFS[id];
        const sx = ix + (i % statCols) * (colW + 20);
        const sy = y + Math.floor(i / statCols) * rowH + rowH / 2;
        ctx.fillStyle = def.color;
        ctx.fillRect(sx, sy - 3, 6, 6);
        drawText(ctx, def.name, sx + 16, sy, { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
        drawText(ctx, `${world.player.passiveLevels[id]} 级`, sx + colW, sy, { size: 12, mono: true, align: 'right', color: TOKENS.bone });
      });
      y += statRows * rowH;
      drawRule(ctx, ix, y, iw);
      y += 10;

      // 本局异变
      y = this.section(ctx, '本局异变', ix, y, iw);
      if (world.mutations.length === 0) {
        drawText(ctx, '无', ix, y + rowH / 2, { size: 12, align: 'left', color: TOKENS.boneDim });
      }
      let mx = ix;
      for (const id of world.mutations) {
        const def = mutationDefOf(id);
        const name = def.name;
        const width = 14 + measureText(ctx, name, { size: narrow ? 13 : 14, weight: 500, spacing: 0.08 });
        if (mx + width > ix + iw) { mx = ix; y += rowH; }
        ctx.fillStyle = def.color;
        ctx.fillRect(mx, y + rowH / 2 - 3, 6, 6);
        const style: TextStyle = { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
        drawText(ctx, name, mx + 14, y + rowH / 2, style);
        mx += width + 18;
      }
      y += rowH;
      drawRule(ctx, ix, y, iw);
      y += 10;
    }

    // 本局合约：修复 rowH/2 对齐，并按右侧状态宽度限宽防撞
    y = this.section(ctx, '本局合约', ix, y, iw);
    const contract = world.contract;
    const cdef = contract.def;
    const cyRow = y + rowH / 2;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(ix, cyRow - 3, 6, 6);
    const nameStyle: TextStyle = { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
    drawText(ctx, cdef.name, ix + 16, cyRow, nameStyle);
    const status = contract.done ? '已达成' : contract.failed ? '已失败' : cdef.progress(world) || '进行中';
    const statusStyle = {
      size: 12,
      mono: true,
      align: 'right' as const,
      color: contract.done ? TOKENS.signal : contract.failed ? TOKENS.steel : TOKENS.bone,
    };
    drawText(ctx, status, ix + iw, cyRow, statusStyle);
    y += rowH;
    for (const line of wrapText(ctx, cdef.description, iw - 6, 13)) {
      drawText(ctx, line, ix, y + 9, { size: 13, align: 'left', color: TOKENS.boneDim });
      y += 18;
    }
    ctx.restore();
    // v1.8.0：用实际换行后的底端算滚动范围，确保最后一条合约也能读全。
    const view = this.buildRect;
    this.maxScroll = Math.max(0, y + 6 - view.y - view.h);
    this.scroll = Math.min(this.scroll, this.maxScroll);
    if (this.maxScroll > 0) {
      const thumb = Math.max(12, view.h * view.h / (view.h + this.maxScroll));
      ctx.fillStyle = TOKENS.steel;
      ctx.fillRect(view.x + view.w + 4, view.y + (view.h - thumb) * this.scroll / this.maxScroll, 2, thumb);
    }
    if (this.quickPickRect && this.rightRect) {
      const setting = (r: Rect, label: string, on: boolean) => {
        drawEmberButton(ctx, r, 'secondary', 1, { scale: this.k });
        const x = r.x + r.w / 2, y = r.y + r.h / 2;
        drawText(ctx, label, x, y - 8, fitTextStyle(ctx, label, r.w - 8, { size: 14, weight: 600, color: TOKENS.bone }, 11));
        drawText(ctx, on ? '开' : '关', x, y + 9, { size: 13, weight: 700, color: on ? TOKENS.signal : TOKENS.steel });
      };
      setting(this.motionRect, '减少震动和闪光', reducedMotion);
      setting(this.rightRect, '摇杆在右', joystickRight());
      setting(this.quickPickRect, '快速选卡', quickPickEnabled());
    } else {
      drawActionButton(ctx, this.motionRect, `减少震动和闪光：${reducedMotion ? '开' : '关'}`, 'secondary', 1, { size: 14, spacing: 0, scale: this.k });
    }
    this.menu.draw(ctx, this.time, 1, this.k);
  }

  /** 分节标题：字距小标签 + 细线，返回下一行起点 */
  private section(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number): number {
    drawText(ctx, label, x, y + 12, { ...KICKER, color: rgba(TOKENS.bone, 0.65) });
    drawRule(ctx, x, y + 24, w);
    return y + 24;
  }
}
