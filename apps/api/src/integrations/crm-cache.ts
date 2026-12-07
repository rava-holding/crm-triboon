type Entry<T> = { at: number; value: T };

/** کش حافظه‌ای با TTL — فقط برای نتایج CRM (بدون توکن). */
export class CrmMemoryCache<T> {
  private map = new Map<string, Entry<T>>();

  constructor(private ttlMs: number) {}

  get(key: string): T | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (Date.now() - e.at > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    return e.value;
  }

  set(key: string, value: T): void {
    this.map.set(key, { at: Date.now(), value });
  }

  clear(): void {
    this.map.clear();
  }
}