import { reducedMotion } from './motion';
import { damp } from '../game/math';

/** 震动最大偏移（像素） */
const MAX_SHAKE = 16;
/** 震动强度每秒衰减量 */
const TRAUMA_DECAY = 1.6;

/**
 * 跟随相机 + 屏幕震动。
 * 震动采用 trauma 模型：强度叠加后按时间衰减，实际偏移与 trauma² 成正比，
 * 小震动很轻、大震动很猛，层次感更好。
 */
export class Camera {
  x = 0;
  y = 0;
  offsetX = 0;
  offsetY = 0;
  private trauma = 0;

  snap(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  follow(tx: number, ty: number, dt: number): void {
    this.x = damp(this.x, tx, 12, dt);
    this.y = damp(this.y, ty, 12, dt);
  }

  // v1.8.0：暂停切换时立即清掉顿帧留下的偏移，世界和方向标记都读到同一位置。
  clearShake(): void {
    this.trauma = this.offsetX = this.offsetY = 0;
  }

  /** 叠加震动强度（0~1） */
  shake(amount: number): void {
    if (reducedMotion) return this.clearShake();
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY * dt);
    const s = this.trauma * this.trauma * MAX_SHAKE;
    // 保持随机数消耗顺序，不让画面设置影响后续抽取。
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2 - 1;
    if (reducedMotion) return this.clearShake();
    this.offsetX = x * s;
    this.offsetY = y * s;
  }
}
