/** v1.7.11：已处于持久模式时不再申请；不支持、被拒绝或出错均返回 false。 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage;
    if (typeof storage?.persisted !== 'function') return false;
    if (await storage.persisted()) return true;
    if (typeof storage.persist !== 'function') return false;
    return await storage.persist();
  } catch {
    return false;
  }
}

// v1.8.0：用独立消息通道接收离线缓存结果。旧版缓存程序不应让页面一直等待。
// v1.8.0：准备和提交携带同一凭据，下载超时不会自动切换版本。
type WorkerRequest = { type: 'image'; src: string } | { type: 'check' }
  | { type: 'prepare'; version: string; token: string; expires: number } | { type: 'commit'; token: string };
export function requestWorker(data: WorkerRequest): Promise<unknown> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (value: unknown): void => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(undefined), data.type === 'image' ? 8000 : 15000);
    channel.port1.onmessage = (e) => finish(e.data);
    try { worker.postMessage(data, [channel.port2]); }
    catch { finish(undefined); }
  });
}
