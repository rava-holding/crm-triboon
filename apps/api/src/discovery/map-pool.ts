/** چند کار هم‌زمان، بدون شروع بیش از سقف. شکست یک کار بقیه را قطع نمی‌کند مگر fn خودش پرتاب کند. */
export async function mapPool<T>(
  concurrency: number,
  items: readonly T[],
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (!items.length || concurrency <= 0) return;
  let cursor = 0;
  const workers = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index];
      if (index >= items.length || item === undefined) return;
      await fn(item, index);
    }
  }));
}
