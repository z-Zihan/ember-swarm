import { UI_FONT } from './color';

interface FloatText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  // v1.8.0：机关提前结束时不再画提示，保持环形缓冲原有的回收顺序。
  visible?: () => boolean;
  /** 合并伤害：归属的敌人（null 为普通飘字，不参与合并）、通道、累计值、变色阈值 */
  owner: object | null;
  // v1.8.0：合并窗口里只要有一次暴击，整条数字保留亮度。
  critical: boolean;
  channel: number;
  total: number;
  hotAt: number;
  hotColor: string;
}

const LIFE = 0.7;
/** 同一敌人同一通道在该时间窗内的伤害合并成一条累加显示 */
const MERGE_WINDOW = 0.1;
/** 伤害数字字符串缓存上限（常见伤害值都在此范围内） */
const NUM_CACHE = 2048;

/** 数字 → 字符串（小整数查表，避免每次命中都 String(dmg)） */
const numStrings: string[] = [];
function numText(n: number): string {
  if (n >= 0 && n < NUM_CACHE && Number.isInteger(n)) {
    let s = numStrings[n];
    if (s === undefined) {
      s = String(n);
      numStrings[n] = s;
    }
    return s;
  }
  return String(n);
}

/** 按字号缓存 font 串（飘字每条每帧都要设一次 font） */
const fontCache = new Map<number, string>();
function fontOf(size: number): string {
  let f = fontCache.get(size);
  if (f === undefined) {
    f = `bold ${size}px ${UI_FONT}`;
    fontCache.set(size, f);
  }
  return f;
}

/**
 * 飘字（伤害数字、回血提示等）。
 * 环形缓冲 + 预分配对象：超过上限时覆盖最旧的一条（等价于原来的 shift，但 O(1) 且不分配）。
 * 所有飘字寿命相同，因此过期顺序就是生成顺序，只需从队头弹出。
 */
export class FloatingTexts {
  private readonly ring: FloatText[];
  private head = 0;
  private size = 0;
  /** 合并索引：通道 → (敌人 → 该敌人最近一条可合并的飘字) */
  private readonly mergeIndex: Map<object, FloatText>[] = [];

  constructor(private readonly max: number) {
    this.ring = [];
    for (let i = 0; i < max; i++) {
      this.ring.push({
        x: 0,
        y: 0,
        vy: 0,
        text: '',
        color: '',
        size: 0,
        life: 0,
        maxLife: LIFE,
        owner: null, critical: false,
        channel: 0,
        total: 0,
        hotAt: Infinity,
        hotColor: '',
      });
    }
  }

  get count(): number {
    return this.size;
  }

  add(x: number, y: number, text: string, color: string, size = 13, visible?: () => boolean): void {
    const t = this.alloc();
    t.visible = visible;
    t.x = x + (Math.random() - 0.5) * 10;
    t.y = y;
    t.vy = -60;
    // v1.8.0：触发方已写明时机，原样保留道具名和武器名。
    t.text = text;
    t.color = color;
    t.size = size;
    t.life = LIFE;
    t.maxLife = LIFE;
  }

  /**
   * 伤害飘字：同一 owner 同一 channel 在 MERGE_WINDOW 内的数值累加进同一条。
   * 累计值达到 hotAt 时改用 hotColor（如重击高亮）。
   */
  addDamage(
    owner: object,
    channel: number,
    x: number,
    y: number,
    amount: number,
    color: string,
    size = 13,
    hotAt = Infinity,
    hotColor = color,
    window = MERGE_WINDOW,
    critical = false,
  ): void {
    const index = this.indexOf(channel);
    const prev = index.get(owner);
    if (prev && prev.owner === owner && prev.channel === channel && prev.maxLife - prev.life < window && prev.life > 0) {
      prev.critical ||= critical;
      prev.total += amount;
      prev.text = numText(prev.total);
      if (prev.total >= prev.hotAt) prev.color = prev.hotColor;
      return;
    }
    this.add(x, y, numText(amount), amount >= hotAt ? hotColor : color, size);
    // add 写入的是队尾那一条
    const t = this.ring[(this.head + this.size - 1) % this.max] as FloatText;
    t.owner = owner;
    t.critical = critical;
    t.channel = channel;
    t.total = amount;
    t.hotAt = hotAt;
    t.hotColor = hotColor;
    index.set(owner, t);
  }

  private indexOf(channel: number): Map<object, FloatText> {
    let m = this.mergeIndex[channel];
    if (!m) {
      m = new Map();
      this.mergeIndex[channel] = m;
    }
    return m;
  }

  /** 取一条可写的飘字：未满时追加到队尾，已满时覆盖最旧的一条 */
  private alloc(): FloatText {
    let t: FloatText;
    if (this.size < this.max) {
      t = this.ring[(this.head + this.size) % this.max] as FloatText;
      this.size++;
    } else {
      t = this.ring[this.head] as FloatText;
      this.release(t);
      this.head = (this.head + 1) % this.max;
      // 覆盖后它成为新的队尾
    }
    t.owner = null;
    t.channel = 0;
    t.hotAt = Infinity;
    return t;
  }

  /** 一条飘字离开队列：从合并索引里摘掉（只在索引仍指向它时） */
  private release(t: FloatText): void {
    const owner = t.owner;
    if (!owner) return;
    const index = this.mergeIndex[t.channel];
    if (index && index.get(owner) === t) index.delete(owner);
    t.owner = null;
  }

  update(dt: number): void {
    const decay = Math.exp(-4 * dt);
    for (let i = 0; i < this.size; i++) {
      const t = this.ring[(this.head + i) % this.max] as FloatText;
      t.life -= dt;
      t.y += t.vy * dt;
      t.vy *= decay;
    }
    // 寿命相同 → 过期的一定在队头
    while (this.size > 0) {
      const t = this.ring[this.head] as FloatText;
      if (t.life > 0) break;
      this.release(t);
      this.head = (this.head + 1) % this.max;
      this.size--;
    }
  }

  draw(ctx: CanvasRenderingContext2D, zoom = 1, px = Infinity, py = Infinity): void {
    if (this.size === 0) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 性能：彻底去掉 shadowBlur（手机/iOS 上每次触发独立高斯模糊缓冲），
    // 改用 1px 偏移深墨实底 fillText 垫底，两遍绘制减少 fillStyle 切换
    // v1.8.0：伤害合并通道都是对敌数字。普通文字包括自身受伤和烬烧，保底 12 屏幕像素。
    const near = (40 / zoom) ** 2;
    const damageMin = Math.ceil(11 / zoom);
    const messageMin = Math.ceil(12 / zoom);
    let lastFont = '';
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    for (let i = 0; i < this.size; i++) {
      const t = this.ring[(this.head + i) % this.max] as FloatText;
      if (t.visible && !t.visible()) continue;
      const k = t.life / t.maxLife;
      const pop = k > 0.8 ? 1 + (k - 0.8) * 2 : 1;
      ctx.globalAlpha = Math.min(1, k * 2.5) * (t.owner && !t.critical && (t.x - px) ** 2 + (t.y - py) ** 2 <= near ? 0.42 : 1);
      const f = fontOf(Math.max(t.owner ? damageMin : messageMin, Math.round((t.size * pop) / 2) * 2));
      if (f !== lastFont) {
        ctx.font = f;
        lastFont = f;
      }
      ctx.fillText(t.text, t.x, t.y + 1);
    }
    let lastColor = '';
    for (let i = 0; i < this.size; i++) {
      const t = this.ring[(this.head + i) % this.max] as FloatText;
      if (t.visible && !t.visible()) continue;
      const k = t.life / t.maxLife;
      // 出现时略微放大再回落，更有"弹"的感觉（量化到 2px）
      const pop = k > 0.8 ? 1 + (k - 0.8) * 2 : 1;
      ctx.globalAlpha = Math.min(1, k * 2.5) * (t.owner && !t.critical && (t.x - px) ** 2 + (t.y - py) ** 2 <= near ? 0.42 : 1);
      const f = fontOf(Math.max(t.owner ? damageMin : messageMin, Math.round((t.size * pop) / 2) * 2));
      if (f !== lastFont) {
        ctx.font = f;
        lastFont = f;
      }
      if (t.color !== lastColor) {
        ctx.fillStyle = t.color;
        lastColor = t.color;
      }
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}
