// v1.8.0：在建局或开牌前固定序列，离开当前作用域时还原，异常退出也不影响下一组。
export function seededRandom(seed: number) {
  const random = Math.random;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return { [Symbol.dispose]() { Math.random = random; } };
}

export function withSeed<T>(seed: number, run: () => T): T {
  using _sequence = seededRandom(seed);
  return run();
}

// v1.8.0：Input.ts 按 400 毫秒判定点按。用模拟的帧时刻，帧内保留键盘和触摸的先后顺序。
export function inputClock(frameTime: () => number) {
  const now = performance.now;
  let time = 0;
  performance.now = () => time = Math.max(time + 0.01, frameTime());
  return { [Symbol.dispose]() { performance.now = now; } };
}
