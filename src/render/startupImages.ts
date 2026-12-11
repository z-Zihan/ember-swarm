import { ASSET, loadImage, setImagePreloadQueue } from './assets';

/** v1.7.8：由入口最先导入，模块初始化和各屏构造时的预热也不能抢标题图的带宽。 */
const pending = new Set<string>();
setImagePreloadQueue(pending);
loadImage(ASSET.title);

type PreloadBatch = () => void;
let phase: 'boot' | 'idle' | 'done' = 'boot';
let nextBatch = 0;

/** v1.7.8：标题背后的公共底层不能把尚在排队的战斗图提前拉起。 */
export function beginTitleBackdrop(): void {
  if (phase !== 'done') setImagePreloadQueue(pending);
}

/** v1.7.8：实际页面绘制、出发预载都走原来的 loadImage，不用等后台队列。 */
export function allowScreenImages(): void {
  setImagePreloadQueue(null);
}

function drainImages(limit: number): void {
  for (const src of pending) {
    pending.delete(src);
    loadImage(src);
    if (--limit === 0) break;
  }
}

/** v1.7.8：在标题 draw 返回后调用。再跨一个 rAF 给首帧留出上屏机会，每次空闲最多发两张排队图。 */
export function afterTitleFrame(batches: readonly PreloadBatch[]): void {
  if (phase !== 'boot') return;
  phase = 'idle';

  const schedule = (): void => {
    if (phase !== 'idle') return;
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(step, { timeout: 500 });
    else window.setTimeout(step, 32);
  };
  const step = (): void => {
    if (phase !== 'idle') return;
    const batch = batches[nextBatch];
    if (batch) {
      nextBatch++;
      setImagePreloadQueue(pending);
      try {
        batch();
      } finally {
        allowScreenImages();
      }
    }
    drainImages(2);
    if (nextBatch < batches.length || pending.size > 0) schedule();
    else phase = 'done';
  };
  // v1.7.8：这里只订阅启动时已请求的标题图。解码前不排空闲回调，快速出发后也不重启后台队列。
  loadImage(ASSET.title, () => {
    if (phase === 'idle') requestAnimationFrame(schedule);
  });
}

/** v1.7.8：快速出发时接管剩余工作；已发出的图复用缓存，已排定的空闲回调自行退出。 */
export function finishStartupPreload(batches: readonly PreloadBatch[]): void {
  if (phase === 'done') return;
  phase = 'done';
  allowScreenImages();
  drainImages(Infinity);
  while (nextBatch < batches.length) batches[nextBatch++]?.();
}
