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
