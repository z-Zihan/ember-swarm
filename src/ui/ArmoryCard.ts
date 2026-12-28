// v1.8.0：军械柜从碰到柜子到确认都用同一份预览。菜单仅遮住卡片，战斗照常推进。
import type { Vec2 } from '../game/math';
import type { ArmoryOffer, World } from '../game/World';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { pauseButtonRect, type Input, type PointerPoint } from '../systems/Input';
import { freeSpot, type Radio } from './battleSignals';
import { contains, drawEmberButton, drawKey, drawText, ellipsize, fitTextStyle, MIN_TOUCH, roundPath, type Rect } from './widgets';

interface GateField extends Vec2 { inner: number; outer: number; side: 0 | 1 }

// v1.8.0：以卡片上离圆心最近的一点判相交，圆的外接矩形四角仍可用。
function outside(r: Rect, field: GateField): boolean {
  const dx = Math.max(0, r.x - field.x, field.x - r.x - r.w);
  const dy = Math.max(0, r.y - field.y, field.y - r.y - r.h);
  return dx * dx + dy * dy >= field.outer ** 2;
}

// v1.8.0：实在放不下才按像素行累计圆内被挡的宽度。外侧口令只计圆环。
function covered(r: Rect, field: GateField, radius: number): number {
  let area = 0;
  for (let y = r.y + 0.5; y < r.y + r.h; y++) {
    const square = radius ** 2 - (y - field.y) ** 2;
    if (square <= 0) continue;
    const dx = Math.sqrt(square);
    area += Math.max(0, Math.min(r.x + r.w, field.x + dx) - Math.max(r.x, field.x - dx));
  }
  return area;
}

export class ArmoryCard {
  private offer: ArmoryOffer | null = null;
  private resolved: ArmoryOffer | null = null;
  private focus = false;
  private revision = 0;
  // v1.8.0：失效说明不占用内核的横幅槽，只扣实际整句画出的时间。
  private unread = 0;
  private readonly failure: Radio = {
    who: '军械柜', line: '武器已变，这次没换成', color: PALETTE.gold, time: 0, duration: 2, instant: true,
  };
  box: Rect | null = null;
  accept: Rect | null = null;
  decline: Rect | null = null;

  get pending(): boolean {
    return this.offer !== null;
  }

  hide(): void {
    this.box = this.accept = this.decline = null;
  }

  reset(): void {
    this.hide();
    this.offer = this.resolved = null;
    this.unread = 0;
    this.focus = false;
  }

  // v1.8.0：触柜和升级可能在同一子步。进菜单前就记住预览，回战斗再请内核复核。
  sync(world: World): void {
    const current = world.armoryOffer;
    if (this.offer && this.offer !== current) {
      world.resolveArmory(this.offer, false);
      this.unread = this.failure.duration;
      this.hide();
    }
    this.offer = current === this.resolved ? null : current;
    if (world.ended) this.reset();
  }

  get feedback(): Radio | null {
    return this.unread > 0 ? this.failure : null;
  }

  markRead(dt: number): void {
    this.unread = Math.max(0, this.unread - dt);
  }

  target(p: Vec2): string {
    if (!this.box || !contains(this.box, p)) return '';
    const action = this.accept && contains(this.accept, p) ? 'yes'
      : this.decline && contains(this.decline, p) ? 'no' : 'card';
    return action + this.revision;
  }

  update(world: World, input: Input, click: PointerPoint | null): void {
    const offer = this.offer;
    if (!offer || !this.box || world.ended) return;
    let choice: boolean | undefined;
    if (click?.target) {
      const button = click.target === 'yes' + this.revision ? this.accept
        : click.target === 'no' + this.revision ? this.decline : null;
      const bounds = click.bounds;
      if (button && (!bounds || (contains(button, bounds.min) && contains(button, bounds.max)))) choice = button === this.accept;
    } else {
      if (input.pressedAny('ArrowLeft', 'ArrowRight')) this.focus = !this.focus;
      if (input.pressedAny('Enter', 'NumpadEnter')) choice = this.focus;
    }
    if (choice === undefined) return;
    if (!world.resolveArmory(offer, choice)) this.unread = this.failure.duration;
    this.resolved = offer;
    this.offer = null;
    this.hide();
    input.clearClicks();
  }

  // v1.8.0：尽量把整卡放在圈外。空间不足时按钮并到文字右边，再让出顶栏第二行。
  // 顶栏从血量下沿到最矮屏的警报上沿，位于指针排版区之上，不靠覆盖警报兜底。
  layout(w: number, h: number, bottom: number, blocks: (Rect | null)[], field: GateField | null, fits: (r: Rect) => boolean,
    allowOverlap = true): Rect | null {
    const bounds = { x: 6, y: 106, w: w - 12, h: bottom - 106 };
    const width = Math.min(350, w - 24);
    const full = { x: Math.round((w - width) / 2), y: h - 264, w: width, h: 110 };
    const small = { x: 12, y: h - 128, w: Math.min(286, w - 12), h: MIN_TOUCH };
    const strip = { x: 6, y: 32, w: Math.min(350, pauseButtonRect(w, h).x - 10), h: MIN_TOUCH };
    const clear = (r: Rect) => (!field || outside(r, field)) && fits(r);
    const compact = w < 640 && h < 520;
    if (!compact) {
      const spot = (h >= 600 ? freeSpot(full, bounds, blocks, clear) : null)
        ?? freeSpot(small, bounds, blocks, clear);
      if (spot) return spot;
    }
    const row = { ...strip, w: w - 12 };
    const tight = { ...strip, w: 244 };
    const header = freeSpot(strip, row, blocks, clear) ?? freeSpot(tight, row, blocks, clear);
    if (header) return header;
    // v1.8.0：枚举上下左右、四角和各必须项边界的交点，紧凑卡也无法离圈时才比较亮区。
    // 仍须完整容纳指令和导航。全部受阻就保留预览，下帧重排，不在必须项上创建触区。
    const screen = { x: 6, y: 32, w: w - 12, h: bottom - 32 };
    const spot = freeSpot(tight, screen, blocks, clear);
    // v1.8.0：故事和技能教学还没让位时，不能为它们把卡片挤进女爵的圈。
    if (spot || !field || !allowOverlap) return spot;
    let best: Rect | null = null, least = Infinity, total = Infinity;
    freeSpot(tight, screen, blocks, r => {
      const inner = covered(r, field, field.inner);
      const outer = covered(r, field, field.outer);
      const bright = field.side ? outer - inner : inner;
      if ((bright < least || (bright === least && outer < total)) && fits(r)) {
        best = r;
        least = bright;
        total = outer;
      }
      return false;
    });
    return best;
  }

  draw(ctx: CanvasRenderingContext2D, box: Rect): void {
    const offer = this.offer;
    if (!offer) return;
    const old = this.box;
    const { x, y, w, h } = box;
    if (!old || old.x !== x || old.y !== y || old.w !== w || old.h !== h) this.revision++;
    this.box = box;
    const tight = h === MIN_TOUCH;
    const bw = tight ? Math.max(MIN_TOUCH, Math.min(64, Math.floor(w * 0.18))) : (w - 28) / 2;
    const by = tight ? y : y + h - MIN_TOUCH - 8;
    this.accept = { x: x + w - bw - (tight ? 2 : 10), y: by, w: bw, h: MIN_TOUCH };
    this.decline = { ...this.accept, x: this.accept.x - bw - (tight ? 4 : 8) };
    const left = x + (tight ? 6 : 12);
    const right = tight ? this.decline.x - 4 : x + w - 12;
    const title = y + (tight ? 8 : 16);
    ctx.save();
    roundPath(ctx, x, y, w, h, 8);
    // v1.8.0：卡片紧挨顶栏或口令时，按钮柔光和外框描边不能溢出已确认的卡位。
    ctx.clip();
    ctx.fillStyle = rgba(TOKENS.ink, tight ? 0.8 : 0.94);
    ctx.fill();
    ctx.strokeStyle = rgba(PALETTE.gold, 0.75);
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(ctx, '军械柜', left, title, { align: 'left', weight: 800, size: tight ? 14 : 16, color: PALETTE.gold });
    const keyX = right - drawKey(ctx, 'Enter', right, title + 2, { align: 'right' });
    drawKey(ctx, '← →', keyX - 4, title + 2, { align: 'right' });
    const from = `${offer.current.name} ${offer.current.level} 级`;
    const to = `→ ${offer.next.name} ${offer.next.level} 级`;
    const line = (text: string, cy: number, color: string) => {
      const style = fitTextStyle(ctx, text, right - left, { size: tight ? 13 : 16, weight: 700, align: 'left', color }, 12);
      const display = tight ? ellipsize(ctx, text, right - left, style) : text;
      drawText(ctx, display, left, cy, style);
    };
    if (tight) {
      line(from, y + 23, TOKENS.bone);
      line(to, y + 37, PALETTE.gold);
    } else line(from + ' ' + to, y + 40, TOKENS.bone);
    for (const button of [this.decline, this.accept]) {
      const accept = button === this.accept;
      const active = this.focus === accept;
      drawEmberButton(ctx, button, active ? 'primary' : 'secondary', 1);
      drawText(ctx, accept ? '换' : '不换', button.x + bw / 2, by + MIN_TOUCH / 2,
        { size: 16, weight: 800, color: active ? TOKENS.ink : TOKENS.bone });
    }
    ctx.restore();
  }
}
