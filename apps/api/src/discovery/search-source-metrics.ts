/** سطل منبع برای معیار multi_source؛ چند عبارت گوگل یا serpapi/google یک منبع‌اند. */
export function discoverySourceBucket(source: string): string {
  if (source === "google" || source === "serpapi") return "google";
  if (source.startsWith("ai:")) return "ai";
  if (source.startsWith("agent:")) return "agent";
  return source;
}

/** تعداد گروه‌های منبعی که در این اجرا بدون خطا جواب دادند (نه فقط برنامه‌ریزی‌شده). */
export function countSuccessfulSearchGroups(
  tasks: readonly { key: string; group: string }[],
  outcomes: ReadonlyMap<string, string | null>,
): number {
  const ok = new Set<string>();
  for (const t of tasks) {
    if (outcomes.get(t.key) != null) continue;
    ok.add(t.group);
  }
  return ok.size;
}

/** منابع کاندید را برای شمارش multi_source یکتا می‌کند. */
export function uniqueDiscoverySourceBuckets(sources: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of sources) {
    const b = discoverySourceBucket(s);
    if (seen.has(b)) continue;
    seen.add(b);
    out.push(s);
  }
  return out;
}