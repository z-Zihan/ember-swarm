/** 可放入空间哈希的对象：圆形包围体 */
export interface Spatial {
  x: number;
  y: number;
  radius: number;
}

/**
 * 均匀网格空间哈希，用于大量敌人的近邻查询（碰撞、分离、索敌）。
 * 每帧 clear + 重新 insert；格子数组复用，避免 GC 抖动。
 * query 只做粗筛（返回可能相交的对象），精确判定由调用方完成。
 *
 * 大体型分离：半径 > cellSize/2 的个体（烬王 44 / 烬之母 50）不进网格、不参与 maxRadius 统计，
 * 单独存进 big 列表，查询时按包围盒追加。否则一只 Boss 就会把所有查询的扩展范围撑大约一倍。
 * 追加时按 (格 x, 格 y, 格内插入位置) 归并进格子遍历顺序，结果顺序与"Boss 也进网格"时完全一致
 * （投射物穿透、灵狼取首个候选等逻辑依赖这个顺序）。
 */
export class SpatialHash<T extends Spatial> {
  private readonly cells = new Map<number, T[]>();
  private readonly pool: T[][] = [];
  /** 已插入小个体中的最大半径，查询时据此扩展范围 */
  private maxRadius = 0;
  /**
   * 大体型个体、所在格，以及插入时该格已有的小个体数（即它在格内原本的位置）；
   * 按 (cx, cy, 插入先后) 升序排列
   */
  private readonly big: T[] = [];
  private readonly bigCx: number[] = [];
  private readonly bigCy: number[] = [];
  private readonly bigPos: number[] = [];
  /** 全部已插入对象（插入顺序），供大半径查询直接线性遍历 */
  readonly all: T[] = [];
  private readonly bigThreshold: number;

  constructor(private readonly cellSize: number) {
    this.bigThreshold = cellSize / 2;
  }

  clear(): void {
    for (const arr of this.cells.values()) {
      arr.length = 0;
      this.pool.push(arr);
    }
    this.cells.clear();
    this.maxRadius = 0;
    this.big.length = 0;
    this.bigCx.length = 0;
    this.bigCy.length = 0;
    this.bigPos.length = 0;
    this.all.length = 0;
  }

  insert(item: T): void {
    const cs = this.cellSize;
    const cx = Math.floor(item.x / cs);
    const cy = Math.floor(item.y / cs);
    const key = this.key(cx, cy);
    this.all.push(item);
    let cell = this.cells.get(key);
    if (item.radius > this.bigThreshold) {
      this.insertBig(item, cx, cy, cell ? cell.length : 0);
      return;
    }
    if (!cell) {
      cell = this.pool.pop() ?? [];
      this.cells.set(key, cell);
    }
    cell.push(item);
    if (item.radius > this.maxRadius) this.maxRadius = item.radius;
  }

  /** 大体型按 (cx, cy) 插入排序，同格保持插入先后（同屏最多两三只，开销可忽略） */
  private insertBig(item: T, cx: number, cy: number, pos: number): void {
    const { big, bigCx, bigCy, bigPos } = this;
    let i = big.length;
    big.push(item);
    bigCx.push(cx);
    bigCy.push(cy);
    bigPos.push(pos);
    while (i > 0) {
      const pcx = bigCx[i - 1] as number;
      const pcy = bigCy[i - 1] as number;
      if (pcx < cx || (pcx === cx && pcy <= cy)) break;
      big[i] = big[i - 1] as T;
      bigCx[i] = pcx;
      bigCy[i] = pcy;
      bigPos[i] = bigPos[i - 1] as number;
      i--;
    }
    big[i] = item;
    bigCx[i] = cx;
    bigCy[i] = cy;
    bigPos[i] = pos;
  }

  /** 查询与圆 (x, y, r) 可能相交的对象，结果写入 out（会先清空） */
  query(x: number, y: number, r: number, out: T[]): T[] {
    out.length = 0;
    const reach = r + this.maxRadius;
    const cs = this.cellSize;
    const minX = Math.floor((x - reach) / cs);
    const maxX = Math.floor((x + reach) / cs);
    const minY = Math.floor((y - reach) / cs);
    const maxY = Math.floor((y + reach) / cs);
    const big = this.big;
    const nb = big.length;
    if (nb === 0) {
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cy = minY; cy <= maxY; cy++) {
          const cell = this.cells.get(this.key(cx, cy));
          if (!cell) continue;
          for (const item of cell) out.push(item);
        }
      }
      return out;
    }

    // 有大体型：在格子遍历中按 (cx, cy, 格内位置) 归并插入
    const { bigCx, bigCy, bigPos } = this;
    let bi = 0;
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        // 先输出排在本格之前的大体型
        while (bi < nb) {
          const bcx = bigCx[bi] as number;
          if (bcx > cx || (bcx === cx && (bigCy[bi] as number) >= cy)) break;
          this.pushBig(bi++, x, y, r, out);
        }
        const cell = this.cells.get(this.key(cx, cy));
        if (bi < nb && bigCx[bi] === cx && bigCy[bi] === cy) {
          // 同格：大体型插回它在格内原本的位置（插入时该格已有 bigPos 个小个体）
          const len = cell ? cell.length : 0;
          for (let k = 0; k <= len; k++) {
            while (bi < nb && bigCx[bi] === cx && bigCy[bi] === cy && (bigPos[bi] as number) <= k) this.pushBig(bi++, x, y, r, out);
            if (k < len) out.push((cell as T[])[k] as T);
          }
        } else if (cell) {
          for (const item of cell) out.push(item);
        }
      }
    }
    while (bi < nb) this.pushBig(bi++, x, y, r, out);
    return out;
  }

  /** 大体型按包围盒粗筛后追加（精确判定仍由调用方完成） */
  private pushBig(i: number, x: number, y: number, r: number, out: T[]): void {
    const item = this.big[i] as T;
    const reach = r + item.radius;
    if (Math.abs(item.x - x) <= reach && Math.abs(item.y - y) <= reach) out.push(item);
  }

  /** 当前格子数（调试用） */
  get cellCount(): number {
    return this.cells.size;
  }

  /** 把格子坐标打包成整数 key（各取 16 位，足够覆盖实际游玩范围） */
  private key(cx: number, cy: number): number {
    return ((cx & 0xffff) << 16) | (cy & 0xffff);
  }
}
