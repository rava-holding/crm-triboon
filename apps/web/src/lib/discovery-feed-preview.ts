import type { DiscoveryRunFeedItem } from "@triboon/shared";

/** نمونهٔ UI فهرست کشف — فقط DEV یا ?feedDemo=1 */
/** از جدید به قدیم (همان ترتیب فهرست زنده) */
export const DISCOVERY_FEED_PREVIEW_RUNS: DiscoveryRunFeedItem[] = [
  { jobId: -3, requestId: 0, title: "میز", at: "2026-12-11T20:00:00+03:30", startedByName: "هادی" },
  { jobId: -2, requestId: 0, title: "ساعت", at: "2026-12-11T12:00:00+03:30", startedByName: "محمد" },
  { jobId: -1, requestId: 271, title: "یخچال", at: "2026-12-10T16:00:00+03:30", startedByName: "امید" },
  { jobId: -4, requestId: 0, title: "پودر کراتین", at: "2026-12-09T11:00:00+03:30", startedByName: "هادی" },
];