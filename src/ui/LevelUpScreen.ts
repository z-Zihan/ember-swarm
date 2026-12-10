import { ACT_NAMES } from '../systems/Levels';
import { ITEM_BY_ID } from '../systems/Items';
import { RARITY_NAME, RARITY_COLOR } from '../systems/Rewards';
import { clamp, easeOutCubic } from '../game/math';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import type { UpgradeOption } from '../systems/Upgrades';
import { weaponOriginOf, weaponRarity } from '../weapons/registry';
import { drawItemArt, itemIcon } from '../systems/Items';
import { ITEM_KEY_PREFIX, isItemCard } from '../systems/Upgrades';
import type { World } from '../game/World';
import { drawUpgradeIcon } from './icons';
import { drawIconArt } from './iconArt';
import { contains, dimScreen, drawEmberButton, drawKey, drawKeyRow, drawRule, drawTag, drawText, fitTextStyle, measureText, MIN_TOUCH, RARITY_HEX, TAG_H, TYPE, wrapText, type Rect, type TextStyle } from './widgets';

/** 卡片基准尺寸（1280×800 下）；窄屏按可用宽度缩窄，矮屏按高度压缩 */
const CARD_W = 300;
const CARD_H = 396;
const CARD_GAP = 24;
/** 打开后短暂屏蔽输入：覆盖卡片入场动画（~0.5s），手指从摇杆上抬起时不至于点到卡片 */
const INPUT_DELAY = 0.6;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;
/** 协同提示在简介中的分隔标记（与 Upgrades.withSynergyHint 约定一致） */
const SYNERGY_MARK = '⚡ 协同 → ';

const PICK_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示 */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '直接选择'],
  [['←', '→'], '切换'],
  [['Enter'], '确认'],
];

/** 卡片品质：决定角标文字与描边颜色 */
interface Quality {
  label: string;
  color: string;
  /** 角标右侧再补的一枚小标（如新武器的「新武器」） */
  extra?: string;
}

/**
 * v1.3 武器卡的出处角标：「幕名 · 出处」（哪一幕的班组打的，见 describe.ts 的 origin）。
 * 只有武器卡（kind = weapon）且查得到出处时返回，稀有度仍由角标颜色表示。
 */
/** 幕名；通用件 / 查不到出处（-1）返回 '' */
function actName(act: number): string {
  return act >= 0 ? ACT_NAMES[act] ?? '' : '';
}

function weaponOriginLabel(opt: UpgradeOption): string {
  if (opt.kind !== 'weapon' || typeof opt.icon !== 'string') return '';
  const o = weaponOriginOf(opt.icon as never);
  const act = actName(o.act);
  return act && o.maker ? `${act} · ${o.maker}` : '';
}

/** 稀有度 I～V（与 RARITY_NAME 一起显示） */
const ROMAN: Readonly<Record<number, string>> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };
/** 目录武器稀有度字符串 → 1～5 */
const RARITY_OF: Readonly<Record<string, 1 | 2 | 3 | 4 | 5>> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

/** 由升级项推导品质（纯展示用）：进化 / 强化金卡 > 新武器 > 武器强化 > 被动 > 恢复 */
function qualityOf(opt: UpgradeOption): Quality {
  switch (opt.kind) {
    case 'evolve':
      return { label: '进化', color: PALETTE.gold };
    case 'boost':
      return { label: '强化', color: PALETTE.gold };
    case 'heal':
      return { label: '恢复', color: PALETTE.heal };
    case 'weapon':
      // v1.0.9（子涵：看不出物品级别）：武器卡角标带稀有度，颜色用稀有度色
      if (opt.kind === 'weapon' && opt.icon) {
        const r = weaponRarity(opt.icon as never);
        const lv = RARITY_OF[r];
        // v1.3：角标改写「幕名 · 出处」；新武器另补一枚描边小标
        const origin = weaponOriginLabel(opt);
        if (origin) return lv ? { label: origin, color: RARITY_COLOR[lv], extra: opt.tag === '新武器' ? '新武器' : undefined } : { label: origin, color: TOKENS.signal, extra: opt.tag === '新武器' ? '新武器' : undefined };
        if (lv) return opt.tag === '新武器' ? { label: `新武器 · ${RARITY_NAME[lv]}`, color: RARITY_COLOR[lv] } : { label: `${RARITY_NAME[lv]} ${ROMAN[lv]}`, color: RARITY_COLOR[lv] };
      }
      return opt.tag === '新武器' ? { label: '新武器', color: TOKENS.signal } : { label: '武器强化', color: TOKENS.bone };
    case 'passive':
      // v1.2 道具：角标 = 道具 · 稀有度 + 当前等级（新道具没有等级）
      if (isItemCard(opt)) {
        // 升级后的等级：新道具 = I，道具 Lv n → n+1 =罗马数字 n+1
        const next = opt.tag === '新道具' ? 1 : Number(/Lv (\d+)/.exec(opt.tag)?.[1] ?? 0) + 1;
        return opt.rarity ? { label: `道具 · ${RARITY_NAME[opt.rarity]} ${ROMAN[next] ?? ''}`, color: RARITY_COLOR[opt.rarity] } : { label: '道具', color: opt.color };
      }
      // v1.0.6（Codex）：稀有标签带 I～V 缺口印章数字
      return opt.rarity ? { label: `${RARITY_NAME[opt.rarity]} ${ROMAN[opt.rarity]}`, color: RARITY_COLOR[opt.rarity] } : { label: '被动', color: '#7fd8f0' };
    case 'supply':
      return { label: '补给', color: opt.color };
    case 'pact':
      return { label: '挑战', color: PALETTE.hp };
  }
}

/** 联动提示前缀（Upgrades.withSynergyHint 追加在简介末尾） */
const LINK_MARK = '联动 → ';

/** 稀有度色（角标用实底的判断）；原来是每张卡每帧 Object.values(RARITY_HEX) 一次 */
const RARITY_COLORS: ReadonlySet<string> = new Set(Object.values(RARITY_HEX));

/** 卡面上只取决于这张卡本身的文字：发牌后算一次并缓存（WeakMap 以卡为键），不再每帧重拼 */
interface CardText {
  q: Quality;
  body: string;
  synergy: string | null;
  links: string | null;
  /** 只有道具卡有：来历一句 + 底行「出处 · 受益」+「需要」标签（缺省 ''） */
  item?: { flavor: string; meta: string; need: string };
}
const CARD_TEXT = new WeakMap<UpgradeOption, CardText>();

function cardTextOf(opt: UpgradeOption): CardText {
  const hit = CARD_TEXT.get(opt);
  if (hit) return hit;
  const t: CardText = { q: qualityOf(opt), ...splitSynergy(opt.description) };
  if (isItemCard(opt)) {
    const def = ITEM_BY_ID.get(opt.key.slice(ITEM_KEY_PREFIX.length));
    if (def) {
      const origin = actName(def.homeAct) || '通用';
      // 「X部分需要：Y」（只缺一条效果的受益对象）自带说法，不再套「需要：」
      const need = opt.needs ? (opt.needs.includes('部分需要：') ? opt.needs : `需要：${opt.needs}`) : '';
      t.item = { flavor: def.flavor, meta: `${origin} · 受益：${def.benefit}`, need };
    }
  }
  CARD_TEXT.set(opt, t);
  return t;
}

/** 把简介拆成「正文」「协同提示」「联动提示」（若有）；多条联动去掉重复前缀，用「 / 」连接 */
function splitSynergy(description: string): { body: string; synergy: string | null; links: string | null } {
  const li = description.indexOf(LINK_MARK);
  const head = li >= 0 ? description.slice(0, li) : description;
  const links = li >= 0 ? description.slice(li).split(' / ').map((s) => s.replace(LINK_MARK, '').trim()).join(' / ') : null;
  const i = head.indexOf(SYNERGY_MARK);
  if (i < 0) return { body: head.trim(), synergy: null, links };
  return { body: head.slice(0, i).trim(), synergy: head.slice(i + SYNERGY_MARK.length).trim(), links };
}

/**
 * 简介「按 · 分段、每段一行」（土豆兄弟式的属性行），避免逐字换行把 0.55s→0.50s 这类数值切开；
 * 单段仍超宽时才退回逐字换行。
 */
function wrapSegments(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number): string[] {
  const out: string[] = [];
  for (const seg of text.split(' · ')) {
    const s = seg.trim();
    if (!s) continue;
    if (measureText(ctx, s, { size }) <= maxWidth) out.push(s);
    else out.push(...wrapText(ctx, s, maxWidth, size));
  }
  return out;
}

/**
 * 升级选卡界面（v0.7.1 重做）：AI 概念图底 + 大卡片（图标辉光圆盘 / 品质色描边 / 选中取景框）、
 * 1/2/3、←→ + Enter 或点击选择。
 */
export class LevelUpScreen {
  private options: UpgradeOption[] = [];
  private rects: Rect[] = [];
  private selected = 0;
  private time = 0;
  /** 触屏设备：不画数字键帽（手机上没有 1/2/3 键） */
  private touch = false;

  /** 触屏：点卡片只预选（高亮），底部具名确认键提交（Codex：避免"同一目标点一次不执行"的困惑） */
  private tapped: UpgradeOption | null = null;
  /** 底部确认键（触屏） */
  private confirmRect: Rect | null = null;
  /** 当前世界（重掷次数 / 钉卡 / 封条都读它的 rewards） */
  private world: World | null = null;
  /** 重掷回调：返回新一轮选项（main.ts 设置为 rollUpgrades(world)） */
  onReroll: (() => UpgradeOption[]) | null = null;
  private rerollRect: Rect | null = null;
  /** 每张卡右上角的小按钮：钉（灰烬书签 P24）或 封（封条 U02） */
  private cornerRects: (Rect | null)[] = [];

  open(options: UpgradeOption[], world?: World | null): void {
    this.options = options;
    if (world !== undefined) this.world = world;
    this.selected = 0;
    this.time = 0;
    this.tapped = null;
  }

  /** 当前是「钉卡」还是「放逐」模式（两者互斥） */
  private cornerMode(): 'pin' | 'banish' | null {
    const w = this.world;
    if (!w) return null;
    if (w.banishPending && this.options.length > 1) return 'banish';
    if (w.rewards.owned.has('P24') && w.boss && (w.rewards.pinnedFrom !== w.boss || w.rewards.pinned)) return 'pin';
    return null;
  }
  private canReroll(): boolean {
    return !!this.world && this.world.rewards.rerolls > 0 && !!this.onReroll;
  }

  update(dt: number, input: Input, w: number, h: number): UpgradeOption | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    const n = this.options.length;
    if (n === 0) return null;

    if (input.mouseMoved && !this.touch) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.selected = (this.selected - 1 + n) % n;
    if (input.pressedAny('ArrowRight', 'KeyD')) this.selected = (this.selected + 1) % n;

    for (let i = 0; i < n; i++) {
      const keys = PICK_KEYS[i];
      if (keys && input.pressedAny(...keys)) return this.options[i] ?? null;
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.options[this.selected] ?? null;
    if (input.pressedAny('KeyR') && this.canReroll()) return this.doReroll() ? null : this.options[this.selected] ?? null;
    const click = input.consumeClick();
    if (click) {
      // 重掷（重签券 / 双栏账本）
      if (this.rerollRect && this.canReroll() && contains(this.rerollRect, click)) {
        this.doReroll();
        return null;
      }
      // 卡角小按钮：钉住 / 放逐
      const mode = this.cornerMode();
      if (mode) {
        const ci = this.cornerRects.findIndex((r) => r && contains(r, click));
        if (ci >= 0) {
          this.toggleCorner(mode, ci);
          return null;
        }
      }
      // 触屏：底部确认键提交
      if (this.touch && this.confirmRect && contains(this.confirmRect, click)) {
        if (this.tapped) return this.tapped;
        return null;
      }
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i < 0) return null;
      const opt = this.options[i] ?? null;
      if (!opt) return null;
      if (this.touch) {
        // 只预选：高亮 + 底部按钮亮起
        this.tapped = opt;
        this.selected = i;
        return null;
      }
      return opt;
    }
    return null;
  }

  /** 重掷：消耗 1 次，换一轮选项；返回是否成功 */
  private doReroll(): boolean {
    const w = this.world;
    if (!w || w.rewards.rerolls <= 0 || !this.onReroll) return false;
    w.rewards.rerolls--;
    w.rewards.rerollsUsed++;
    this.open(this.onReroll(), w);
    return true;
  }

  /** 卡角按钮：钉住（下次必出）/ 放逐（本局不再出，并从本轮移除） */
  private toggleCorner(mode: 'pin' | 'banish', i: number): void {
    const w = this.world;
    const opt = this.options[i];
    if (!w || !opt) return;
    if (mode === 'pin') {
      if (w.rewards.pinned?.key === opt.key) {
        w.rewards.pinned = null;
        w.rewards.pinnedFrom = null;
        return;
      }
      w.rewards.pinned = opt;
      w.rewards.pinnedFrom = w.boss;
      return;
    }
    w.banished.add(opt.key);
    w.banishPending = false;
    // E4 旧物置换：每局第一次放逐返信用点（不吃倍率）
    w.banishCount++;
    const e4 = w.base('E4');
    if (w.banishCount === 1 && e4 > 0) {
      w.baseBonus += 15 * e4;
      w.texts.add(w.player.x, w.player.y - 44, `旧物置换 +${15 * e4} 信用点`, '#ffd878', 13);
    }
    this.options.splice(i, 1);
    this.selected = Math.max(0, Math.min(this.selected, this.options.length - 1));
    this.tapped = null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, level: number): void {
    this.layout(w, h);
    const t = this.time;
    const fade = clamp(t / 0.3, 0, 1);

    // 底图：暗色战场概念图（cover）+ 压暗 + 四周暗角
    const img = loadImage(ASSET.levelup);
    if (img) {
      ctx.save();
      ctx.globalAlpha = fade * 0.7;
      drawCover(ctx, img, w, h, 1.04);
      ctx.restore();
    }
    dimScreen(ctx, w, h, fade * 0.62);
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(6,8,10,0)');
    vg.addColorStop(1, `rgba(6,8,10,${0.55 * fade})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    // 标题区：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    const tw = drawTag(ctx, `LV ${level}`, left, top - 100, { size: 11, variant: 'outline', h: TAG_H, alpha: fade });
    drawText(ctx, '幸存者等级提升', left + tw + 12, top - 100, {
      size: TYPE.note,
      weight: 600,
      spacing: 0.26,
      align: 'left',
      color: TOKENS.boneDim,
      alpha: fade,
    });
    drawText(ctx, '选择强化', left - 2, top - 54, {
      size: TYPE.title,
      weight: 900,
      spacing: 0.16,
      align: 'left',
      color: TOKENS.bone,
      alpha: fade,
      shadow: true,
      glow: 'rgba(0,0,0,0.5)',
      glowBlur: 18,
    });
    drawRule(ctx, left, top - 24, right - left, rgba(TOKENS.bone, 0.22), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, top - 25, 80, 3);
    ctx.restore();

    this.options.forEach((opt, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, opt, r, i);
    });
    // 卡角按钮：钉 / 封（入场动画结束后出现）
    const mode = this.time > INPUT_DELAY ? this.cornerMode() : null;
    if (mode) {
      const pinnedKey = this.world?.rewards.pinned?.key ?? null;
      this.options.forEach((opt, i) => {
        const r = this.cornerRects[i];
        if (!r) return;
        const on = mode === 'pin' && pinnedKey === opt.key;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = on ? PALETTE.gold : 'rgba(12,14,16,0.82)';
        ctx.strokeStyle = mode === 'banish' ? PALETTE.hp : PALETTE.gold;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, r.y + r.h / 2, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = mode === 'banish' ? PALETTE.hp : on ? TOKENS.ink : PALETTE.gold;
        ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(mode === 'banish' ? '封' : '钉', r.x + r.w / 2, r.y + r.h / 2 + 1);
        ctx.restore();
      });
    }

    drawKeyRow(ctx, w >= 640 && !this.touch ? KEY_HINTS : [], right, top - 54, { size: TYPE.note, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });
    // 触屏：底部具名确认键（Codex：点卡只预选，点按钮才提交）
    if (this.touch && this.confirmRect) {
      const c = this.confirmRect;
      const ready = this.tapped !== null;
      const label = ready ? `▶ 强化：${this.tapped?.title ?? ''}` : '先点选一张卡';
      drawEmberButton(ctx, c, ready, fade, { cut: 10 });
      drawText(ctx, label, c.x + c.w / 2, c.y + c.h / 2 + 1, { size: 15, weight: 700, spacing: 0.16, align: 'center', color: ready ? TOKENS.ink : TOKENS.boneDim, alpha: fade });
    }
    // 重掷按钮
    if (this.rerollRect && this.canReroll()) {
      const r = this.rerollRect;
      const n = this.world?.rewards.rerolls ?? 0;
      drawEmberButton(ctx, r, false, fade, { cut: 8 });
      drawText(ctx, `↻ 重掷 ${n}`, r.x + r.w / 2, r.y + r.h / 2 + 1, { size: 14, weight: 700, spacing: 0.1, align: 'center', color: TOKENS.bone, alpha: fade });
    }
    // 封条提示
    if (this.cornerMode() === 'banish') {
      drawText(ctx, '封条：点一张卡右上角的「封」放逐它（这班不再出现）', w / 2, (this.rects[0]?.y ?? h / 2) - 8, { size: 12, weight: 600, spacing: 0.08, align: 'center', color: PALETTE.hp, alpha: fade });
    }
  }

  private drawCard(ctx: CanvasRenderingContext2D, opt: UpgradeOption, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.selected && this.time >= INPUT_DELAY && !(this.touch && this.tapped === null);
    const text = cardTextOf(opt);
    const q = text.q;
    const evolve = opt.kind === 'evolve';
    // 进化卡与强化金卡共用金色描边视觉，靠角标文字（进化 / 强化）区分
    const golden = evolve || opt.kind === 'boost';
    // 自下而上滑入；选中项再抬起一点
    const x = Math.round(r.x);
    const y = Math.round(r.y + (1 - k) * 28 - (active ? 8 : 0));
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);
    const narrow = cw < CARD_W - 40 || ch < CARD_H - 40;
    const { body, synergy, links } = text;

    // ── 底板：竖向渐变 + 选中时的品质色外发光 ──
    ctx.save();
    ctx.globalAlpha = alpha;
    if (active) {
      // 替代 shadowBlur=28：双层半透明外框模拟柔和外发光
      ctx.strokeStyle = rgba(q.color, 0.14);
      ctx.lineWidth = 10;
      ctx.strokeRect(x - 1, y - 1, cw + 2, ch + 2);
      ctx.strokeStyle = rgba(q.color, 0.28);
      ctx.lineWidth = 4;
      ctx.strokeRect(x - 0.5, y - 0.5, cw + 1, ch + 1);
    }
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.97));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.97));
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, cw, ch);
    // 左侧品质色光柱（横版卡：从图标方向渐隐），让卡片有余烬"能量"感而不是素色块
    const beam = ctx.createLinearGradient(x, 0, x + Math.min(110, cw * 0.35), 0);
    beam.addColorStop(0, rgba(q.color, active ? 0.22 : 0.12));
    beam.addColorStop(1, rgba(q.color, 0));
    ctx.fillStyle = beam;
    ctx.fillRect(x, y, Math.min(110, cw * 0.35), ch);
    // 右侧几颗静止小火星
    ctx.fillStyle = rgba(q.color, active ? 0.45 : 0.25);
    for (const [ex, ey, er] of [[0.82, 0.28, 1.8], [0.9, 0.6, 1.3], [0.74, 0.78, 1.1]] as const) {
      ctx.beginPath();
      ctx.arc(x + cw * ex, y + ch * ey, er, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = active || golden ? q.color : rgba(TOKENS.bone, 0.22);
    ctx.lineWidth = active ? 1.5 : 1;
    ctx.strokeRect(x + 0.75, y + 0.75, cw - 1.5, ch - 1.5);
    // 左侧竖色条（品质身份色）
    ctx.fillStyle = q.color;
    ctx.fillRect(x, y + 3, 3, ch - 3);
    if (golden) {
      // 进化卡 / 强化金卡：常驻金色双描边，外圈呼吸闪烁
      ctx.globalAlpha = alpha * (0.45 + 0.35 * Math.sin(this.time * 4));
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 3, y - 3, cw + 6, ch + 6);
      ctx.globalAlpha = alpha;
    }
    // 顶部品质色条
    const barGrad = ctx.createLinearGradient(x, 0, x + cw, 0);
    barGrad.addColorStop(0, q.color);
    barGrad.addColorStop(1, rgba(q.color, 0.15));
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, cw, 4);
    // 选中时四角加取景框
    if (active) {
      const L = 14;
      const o = -7;
      ctx.fillStyle = q.color;
      for (const [cx, cy, sx, sy] of [
        [x + o, y + o, 1, 1],
        [x + cw - o, y + o, -1, 1],
        [x + o, y + ch - o, 1, -1],
        [x + cw - o, y + ch - o, -1, -1],
      ] as const) {
        ctx.fillRect(sx > 0 ? cx : cx - L, sy > 0 ? cy : cy - 2, L, 2);
        ctx.fillRect(sx > 0 ? cx : cx - 2, sy > 0 ? cy : cy - L, 2, L);
      }
    }
    ctx.restore();

    // ── 角标：左上品质，右上快捷键 ──
    // 角标：稀有度色与进化/强化金卡才用实底；恢复、被动、挑战等一律描边
    const solidTag = golden || evolve || RARITY_COLORS.has(q.color);
    const tagW = drawTag(ctx, q.label, x + 16, y + 26, { size: 11, bg: q.color, variant: solidTag ? 'solid' : 'outline', h: TAG_H, alpha });
    // v1.3 武器卡：出处角标后补一枚「新武器」小标（描边，不占琥珀实底）
    if (q.extra) drawTag(ctx, q.extra, x + 16 + tagW + 6, y + 26, { size: 11, bg: q.color, variant: 'outline', h: TAG_H, alpha });
    if (!this.touch) drawKey(ctx, String(i + 1), x + cw - 16, y + 26, { align: 'right', alpha, size: 11 });


    // ── 图标圆盘：品质色径向辉光 + 深色圆盘 + 细环 + 放大的几何图标 ──
    // 横版卡片（手机竖排）时图标放左侧、文字放右侧；竖版卡片时图标在上方居中
    const verticalCard = r.w > r.h * 1.25;
    const iy = verticalCard ? y + ch / 2 : y + (narrow ? 104 : 122);
    const pr = verticalCard ? (ch < 190 ? 36 : 44) : narrow ? 40 : 50;
    const cx = verticalCard ? x + 18 + pr : x + cw / 2;
    const tx = verticalCard ? x + 18 + pr * 2 + 14 : x + 18; // 文字区左边界
    const tw = verticalCard ? x + cw - 18 - tx : cw - 36; // 文字区宽度
    ctx.save();
    ctx.globalAlpha = alpha;
    const glowGrad = ctx.createRadialGradient(cx, iy, 4, cx, iy, pr * 2.2);
    const gA = active ? 0.75 : 0.4;
    glowGrad.addColorStop(0, rgba(opt.color, gA));
    glowGrad.addColorStop(0.45, rgba(opt.color, gA * 0.35));
    glowGrad.addColorStop(1, rgba(opt.color, 0));
    ctx.fillStyle = glowGrad;
    ctx.fillRect(cx - pr * 2.2, iy - pr * 2.2, pr * 4.4, pr * 4.4);
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(opt.color, active ? 0.9 : 0.5);
    ctx.lineWidth = active ? 2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.stroke();
    // 外圈六边形符文环缓慢旋转（与异变屏同一套语言），顶点带刻点
    const hexR = pr + 7;
    const spin = this.time * 0.35 + i * 0.6;
    ctx.strokeStyle = rgba(opt.color, active ? 0.75 : 0.3);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let v = 0; v < 6; v++) {
      const a0 = spin + (v / 6) * Math.PI * 2;
      const px = cx + Math.cos(a0) * hexR;
      const py = iy + Math.sin(a0) * hexR;
      if (v === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = rgba(opt.color, active ? 0.9 : 0.4);
    for (let v = 0; v < 6; v++) {
      const a0 = spin + (v / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a0) * hexR, iy + Math.sin(a0) * hexR, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isItemCard(opt)) {
      // v1.2 道具图标：统一走 itemIcon（优先类别物件图 + 稀有度角标，图没加载好时回退几何图标）
      ctx.save();
      ctx.translate(cx, iy);
      itemIcon(ctx, opt.icon.slice(ITEM_KEY_PREFIX.length), pr * 1.7);
      ctx.restore();
    } else if (opt.art && drawItemArt(ctx, opt.art, cx, iy, pr * 1.7, opt.color, opt.rarity ?? 1)) {
      // v1.2.0 奖励卡（消耗品 / 挑战卡 / 被动道具）：物件图 + 稀有度角标；没加载好时落到下面的线框
    } else if (!drawIconArt(ctx, opt.icon, cx, iy, pr * 1.7)) drawUpgradeIcon(ctx, opt.icon, cx, iy, narrow ? 24 : 30, opt.color);
    ctx.restore();

    // ── 标题 + 等级 / 形态标签 ──
    // v1.3 武器卡的出处角标（「烬土 · 哨站班组打的」）比原来的「稀有 II」宽，右缘伸进标题区时，标题及其下各行整体下移 10px，不让角标压住名字
    const tagRight = x + 16 + tagW + (q.extra ? measureText(ctx, q.extra, { size: 11, weight: 800, spacing: 0.06, mono: false, align: 'left' }) + 11 + 6 : 0);
    const wideTag = verticalCard && tagRight > tx - 4;
    const titleY = (verticalCard ? (ch < 190 ? y + 44 : y + 54) : y + (narrow ? 178 : 204)) + (wideTag ? 10 : 0);
    drawText(ctx, opt.title, tx, titleY, {
      size: TYPE.cardTitle,
      weight: 800,
      spacing: 0.1,
      align: 'left',
      color: TOKENS.bone,
      alpha,
      shadow: true,
    });
    if (opt.tag.startsWith('Lv')) {
      drawText(ctx, opt.tag.toUpperCase(), x + cw - 18, titleY + 1, { size: 11, mono: true, align: 'right', color: q.color, alpha });
      if (!evolve && golden) {
        drawText(ctx, '★ 双倍强化 ★', verticalCard ? x + cw - 18 : x + cw / 2, verticalCard ? titleY + 2 : titleY - 20, { size: 10, weight: 700, spacing: 0.3, color: q.color, alpha, align: verticalCard ? 'right' : 'center' });
      }
    } else if (evolve) {
      drawText(ctx, '超形态', x + cw - 18, titleY + 1, { size: 11, weight: 700, spacing: 0.2, align: 'right', color: q.color, alpha });
      drawText(ctx, '★ 武器觉醒 ★', verticalCard ? x + cw - 18 : x + cw / 2, verticalCard ? titleY - 22 : titleY - 20, { size: 10, weight: 700, spacing: 0.3, color: q.color, alpha, align: verticalCard ? 'right' : 'center' });
    }
    const ruleY = titleY + 22;
    drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);

    // ── 简介（协同提示单独做成底部胶囊）──
    const compact = verticalCard && ch < 190;
    const bodySize = TYPE.body;
    const lines = wrapSegments(ctx, body, tw, bodySize);
    const lh = compact ? 18 : 20;
    // v1.3 道具卡底部要多一行「出处 · 受益」，竖排矮卡里简介最多留 3 行，不压到底部那一行
    const maxLines = isItemCard(opt) && compact ? 3 : compact ? (wideTag ? 3 : 4) : 5;
    // v1.3 道具卡预选（手指点选 / 高亮）时，底行上面多给一行来历（flavor）；放不下时简介少显示一行，不压底行
    const flavor = active ? (text.item?.flavor ?? '') : '';
    const flavorY = flavor ? y + ch - 24 - lh : Number.POSITIVE_INFINITY;
    const firstLineY = ruleY + (compact ? 18 : 22);
    lines.slice(0, maxLines).forEach((line, li) => {
      const ly = firstLineY + li * lh;
      if (ly > flavorY - (lh - 4)) return;
      drawText(ctx, line, tx, ly, { size: bodySize, align: 'left', color: TOKENS.boneDim, alpha });
    });
    if (flavor) {
      drawText(ctx, flavor, tx, flavorY, fitTextStyle(ctx, flavor, tw, { size: 12, weight: 600, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha }));
    }
    // 协同 / 联动提示：卡片底部各一枚标签（v1.0.6：联动提示不再挤在简介末尾）
    let tagX = tx;
    // v1.3 道具卡：底部一行「出处 · 受益：X」；场上还没有东西接它的，再标「需要：X」（Upgrades.itemNeeds）
    const item = text.item;
    if (item) {
      const metaStyle: TextStyle = { size: TYPE.note, weight: 600, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha };
      drawText(ctx, item.meta, tx, y + ch - 24, metaStyle);
      tagX += measureText(ctx, item.meta, metaStyle) + 10;
      if (item.need) tagX += drawTag(ctx, item.need, tagX, y + ch - 24, { size: TYPE.note, bg: PALETTE.gold, variant: 'outline', h: TAG_H, alpha }) + 6;
    }
    if (synergy) tagX += drawTag(ctx, `⚡ 协同 → ${synergy}`, tagX, y + ch - 24, { size: 11, bg: '#ffe27a', variant: 'outline', h: TAG_H, alpha }) + 6;
    if (links && tagX < x + cw - 60) drawTag(ctx, `联动 → ${links}`, tagX, y + ch - 24, { size: 11, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha });
  }

  /**
   * 卡片排列：宽屏横向居中（窄屏按宽度缩窄）；手机竖屏（w < 640）改为竖排全宽卡片，
   * 每张「左图标右文字」，高度按剩余空间均分，保证中文描述不挤成 5 行。
   */
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.options.length);
    if (w < 640) {
      // 手机竖排：卡片高度上限 160，底部留 60 给确认键
      const gap = 10;
      const side = 12;
      const cw = w - side * 2;
      const confirmH = this.touch ? 64 : 0;
      // 底部重掷条（52 + 边距）触屏与非触屏都要留位：非触屏没有确认键，但重掷键仍在
      const reserve = Math.max(confirmH, 64);
      const ch = Math.min(160, (h - 118 - reserve - 20 - gap * (n - 1)) / n);
      const total = ch * n + gap * (n - 1);
      const y0 = Math.max(112, (h - reserve - total) / 2 + 8);
      this.rects = this.options.map((_, i) => ({ x: side, y: y0 + i * (ch + gap), w: cw, h: ch }));
      const hasReroll = this.canReroll();
      // 重掷放左下：右下角是技能键的区域，Input 会把那里的点按当成按技能而不是点击
      // v1.0.6 修复：非触屏窄窗（confirmH=0）时原来把「底边」当成了顶边，整条按钮落到屏幕外
      const barY = this.touch ? h - confirmH - 12 : h - 12 - 52;
      this.confirmRect = this.touch ? { x: side + (hasReroll ? 104 : 0), y: barY, w: hasReroll ? cw - 104 : cw, h: 52 } : null;
      this.rerollRect = hasReroll ? { x: side, y: barY, w: 96, h: 52 } : null;
      // 卡角按钮（钉 / 封）：热区 44×44，圆心位置不变
      this.cornerRects = this.rects.map((r) => ({ x: r.x + r.w - 48, y: r.y + 2, w: MIN_TOUCH, h: MIN_TOUCH }));
      return;
    }
    this.confirmRect = this.touch ? { x: w - 280, y: h - 70, w: 260, h: 52 } : null;
    this.rerollRect = this.canReroll() ? { x: w - 280, y: h - 134, w: 128, h: 52 } : null;
    this.cornerRects = this.rects.map((r) => ({ x: r.x + r.w - 48, y: r.y + 4, w: MIN_TOUCH, h: MIN_TOUCH }));
    const sidePad = 40;
    const cw = Math.min(CARD_W, (w - sidePad * 2 - CARD_GAP * (n - 1)) / n);
    // 顶部 130 给标题区，底部留 36；矮屏时卡片高度按剩余空间收缩
    const ch = Math.min(CARD_H, Math.max(260, h - 130 - 36));
    const total = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - total) / 2;
    const y = Math.max(124, (h - ch) / 2 + 26);
    this.rects = this.options.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: ch }));
  }
}
