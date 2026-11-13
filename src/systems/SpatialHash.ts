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
 */
export class SpatialHash<T extends Spatial> {
  private readonly cells = new Map<number, T[]>();
  private readonly pool: T[][] = [];
  /** 已插入对象中的最大半径，查询时据此扩展范围 */
  private maxRadius = 0;

  constructor(private readonly cellSize: number) {}

  clear(): void {
    for (const arr of this.cells.values()) {
      arr.length = 0;
      this.pool.push(arr);
    }
    this.cells.clear();
    this.maxRadius = 0;
  }

  insert(item: T): void {
    const key = this.key(Math.floor(item.x / this.cellSize), Math.floor(item.y / this.cellSize));
    let cell = this.cells.get(key);
    if (!cell) {
      cell = this.pool.pop() ?? [];
      this.cells.set(key, cell);
    }
    cell.push(item);
    if (item.radius > this.maxRadius) this.maxRadius = item.radius;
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
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const cell = this.cells.get(this.key(cx, cy));
        if (!cell) continue;
        for (const item of cell) out.push(item);
      }
    }
    return out;
  }

  /** 把格子坐标打包成整数 key（各取 16 位，足够覆盖实际游玩范围） */
  private key(cx: number, cy: number): number {
    return ((cx & 0xffff) << 16) | (cy & 0xffff);
  }
}
