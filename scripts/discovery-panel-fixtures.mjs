/** دادهٔ Mock برای رندر واقعی صفحهٔ کشف در Playwright (بدون API واقعی). */

export const ME = { id: "1", username: "qa-visual", name: "بررسی بصری", role: "admin", organizationId: 1 };

const now = Date.now();
const ago = (min) => new Date(now - min * 60_000).toISOString();

export const LONG_QUERIES = [
  "خرید عمده کاغذ A4 هفتاد گرم",
  "تولیدکننده دفتر و نوشت‌افزار اداری",
  "پخش عمده لوازم تحریر فانتزی",
  "عمده‌فروشی خودکار و روان‌نویس",
  "تأمین کاغذ و کارتن بسته‌بندی",
  "فروش عمده دفتر مشق و کلاسور",
  "عمده فایل و پوشه اداری",
  "پخش لوازم هنری و مداد رنگی",
];

export const REQUEST_ITEM = {
  id: 252,
  code: "R-0252",
  title: "نیاز نمونه — پنل کشف تأمین‌کننده",
  organizationId: 1,
  organization: "تریبون",
  purpose: "internal_need",
  product: "کاغذ A4",
  category: "لوازم تحریر",
  quantity: "۵۰۰ بسته",
  products: [{ id: 1, name: "کاغذ A4" }],
  categoryId: 1,
  estimatedValue: 120_000_000,
  createdAt: ago(48),
  priority: "high",
  kind: "goods",
  archivedAt: null,
  dueDate: null,
  assigneeId: "1",
  assignee: "بررسی بصری",
  assignedAt: ago(24),
  status: "open",
  leads: { total: 2, active: 1, won: 0, lost: 0 },
  stages: {},
  discovery: { pendingCandidates: 3, discoveryRunning: false, discoveryCompleted: true },
};

export const REQUEST_DETAIL = {
  ...REQUEST_ITEM,
  description: "نیاز آزمایشی برای بررسی UI پنل کشف.",
  links: [],
  searchQueries: LONG_QUERIES,
  productId: 1,
  productIds: [1],
  attachments: [],
  canEdit: true,
  leadCards: null,
};

const stage = (state, detail = "انجام شد", extra = {}) => ({
  state,
  detail: state === "pending" ? undefined : detail,
  notes: state === "done" ? ["یادداشت مرحله"] : [],
  startedAt: now - 120_000,
  endedAt: state === "done" ? now - 60_000 : undefined,
  ...extra,
});

export function doneProgress(saved = 12, requested = 20) {
  return {
    stages: {
      history: stage("done", "۲ مورد داخلی"),
      search: stage("done", "جست‌وجو"),
      merge: stage("done", "ادغام"),
      sites: stage("done", "اعتبارسنجی"),
      seo: stage("done", "۳ بررسی"),
      enrich: stage("done", "۲ شرکت"),
      score: stage("done", "۴ مورد"),
      insights: stage("done", "تحلیل جامع سئو"),
      save: stage("done", "ذخیره"),
    },
    seoInsightTracks: {
      onPage: { state: "done", detail: "On-page — shop.ir", done: 3, total: 8 },
      technical: { state: "done", domain: "shop.ir" },
      offPage: { state: "done", detail: "Off-page از مرحلهٔ بک‌لینک" },
      backlinks: { state: "active", detail: "در حال بررسی بک‌لینک‌های example.com", domain: "example.com" },
      brandMention: { state: "disabled" },
      googleVisibility: { state: "done", done: 3, total: 5 },
      openPageScore: { state: "pending" },
      brokenLinks: { state: "skipped" },
    },
    counts: { found: 18, fresh: 15, ranked: 12, saved, requested },
    outcome: {
      requested,
      saved,
      shortageReason: saved < requested ? "به سقف تلاش تکمیلی رسیدیم" : null,
      stopCode: saved < requested ? "round_cap" : null,
    },
    adaptive: {
      ephemeralQueries: saved < requested ? ["واردکننده عمده صنعتی نمونه"] : [],
      complementCount: saved < requested ? 1 : 0,
      supplementRound: saved < requested ? 3 : 1,
      supplementMax: 5,
      stopCode: saved < requested ? "round_cap" : "target_met",
      stopMessage: saved < requested ? "به سقف تلاش تکمیلی رسیدیم؛ ۶ از ۱۵ ذخیره شد" : null,
    },
    recent: [],
    top: [{ name: "پارسی کاغذ", domain: "pars-kaghaz.ir", score: 84 }],
    costUsd: 0.0412,
    costDetail: {
      aiKnownUsd: 0.038,
      aiUnknownUsd: 0,
      aiUnknownTokens: 0,
      aiEstimatedUsd: 0.04,
      searchCredits: 22,
      searchCreditsDiscovery: 16,
      searchCreditsSeo: 6,
      searchUnattributedCredits: 0,
      searchProvider: "mock",
    },
    startedAt: now - 195_000,
    updatedAt: now,
  };
}

export function runningProgress() {
  return {
    ...doneProgress(6, 20),
    stages: {
      ...doneProgress().stages,
      score: { state: "done", detail: "امتیازدهی", notes: [], startedAt: now - 30_000, endedAt: now - 10_000 },
      insights: { state: "active", detail: "در حال تحلیل shop.ir", notes: [], startedAt: now - 10_000, done: 1, total: 3 },
      save: { state: "pending", notes: [] },
    },
    counts: { found: 14, fresh: 12, ranked: 0, saved: 6, requested: 20 },
    outcome: undefined,
  };
}

/** دور تکمیلی: fresh صفر ولی found/ ranked بالا — شمارنده رادار نباید صفر شود. */
/** اوایل جست‌وجو: هنوز requested در progress نیست */
export function earlySearchNoTargetProgress() {
  return {
    stages: {
      history: stage("done"),
      search: { state: "active", detail: "جست‌وجو در منابع", notes: [], startedAt: now - 40_000, done: 1, total: 3 },
      merge: { state: "pending", notes: [] },
      sites: { state: "pending", notes: [] },
      seo: { state: "pending", notes: [] },
      enrich: { state: "pending", notes: [] },
      score: { state: "pending", notes: [] },
      save: { state: "pending", notes: [] },
    },
    counts: { found: 2, fresh: 2, ranked: 0 },
    recent: [{ name: "نمونه", domain: "sample.ir", source: "google" }],
    top: [],
    costUsd: 0.004,
    startedAt: now - 50_000,
    updatedAt: now,
  };
}

export function supplementSaveProgress() {
  return {
    ...doneProgress(8, 20),
    stages: {
      ...doneProgress(8, 20).stages,
      score: { state: "done", detail: "امتیازدهی", notes: [], startedAt: now - 120_000, endedAt: now - 90_000 },
      save: { state: "active", detail: "جست‌وجوی تکمیلی (۲ از ۵)", notes: ["دور تکمیلی"], startedAt: now - 45_000 },
      enrich: { state: "pending", notes: [] },
    },
    counts: { found: 22, fresh: 0, ranked: 14, saved: 8, requested: 20 },
    adaptive: {
      ephemeralQueries: ["عمده لوازم تحریر اداری"],
      complementCount: 1,
      supplementRound: 2,
      supplementMax: 5,
      stopCode: null,
      stopMessage: null,
    },
    recent: [
      { name: "پارسی کاغذ", domain: "pars-kaghaz.ir", source: "google" },
      { name: "تحریر نو", domain: "tahrir-no.ir", source: "ai:openai/gpt-5-mini" },
    ],
    top: [],
    outcome: undefined,
  };
}

function jobBase(extra) {
  return {
    id: 9001,
    kind: "builtin",
    query: LONG_QUERIES[0],
    log: ["شروع کشف", "ترب: ۵", "کشف تمام شد · ۱۲ تأمین‌کننده تازه"],
    aiScored: true,
    profileName: "پیش‌فرض",
    startedAt: ago(4),
    finishedAt: extra.status === "running" || extra.status === "queued" ? null : ago(0),
    partialRun: false,
    partialReason: null,
    planned: ["google", "ai:openai/gpt-5-mini", "torob"],
    runs: [
      { source: "google", found: 5, error: null },
      { source: "ai:openai/gpt-5-mini", found: 9, error: null },
      { source: "torob", found: 0, error: "ترب پاسخ ۴۰۳ داد" },
    ],
    estimate: { usdTypical: 0.039 },
    ...extra,
  };
}

export const SCENARIOS = {
  idle: () => ({
    ...baseDiscovery(null),
  }),
  done: () => {
    const progress = doneProgress();
    return baseDiscovery({
      ...jobBase({
        status: "done",
        progress,
        costUsd: 0.0412,
        cost: progress.costDetail,
        runs: [
          { source: "google", found: 5, error: null },
          { source: "ai:openai/gpt-5-mini", found: 9, error: null },
          { source: "torob", found: 3, error: null },
        ],
      }),
    });
  },
  running: () => {
    const progress = runningProgress();
    return baseDiscovery({
      ...jobBase({ status: "running", finishedAt: null, progress, costUsd: progress.costUsd, cost: progress.costDetail }),
    });
  },
  earlyNoTarget: () => {
    const progress = earlySearchNoTargetProgress();
    return baseDiscovery({
      ...jobBase({ status: "running", finishedAt: null, progress, costUsd: progress.costUsd, cost: null }),
    });
  },
  supplementRound: () => {
    const progress = supplementSaveProgress();
    return baseDiscovery({
      ...jobBase({ status: "running", finishedAt: null, progress, costUsd: progress.costUsd, cost: progress.costDetail, log: ["شروع کشف", "جست‌وجوی تکمیلی"] }),
    });
  },
  partial: () => {
    const progress = doneProgress(5, 20);
    return baseDiscovery({
      ...jobBase({
        status: "done",
        progress,
        partialRun: true,
        costUsd: 0.0412,
        cost: progress.costDetail,
        log: [...jobBase({ status: "done" }).log, "مهلت"],
      }),
    });
  },
  failed: () => {
    const progress = doneProgress(0, 20);
    progress.stages.search = { state: "failed", detail: "خطا", notes: ["منبع در دسترس نیست"], startedAt: now - 90_000, endedAt: now - 80_000 };
    return baseDiscovery({
      ...jobBase({
        status: "failed",
        progress,
        costUsd: 0.01,
        cost: { ...progress.costDetail, aiKnownUsd: 0.01, searchCredits: 0 },
        runs: [
          { source: "google", found: 0, error: "مهلت تمام شد" },
          { source: "ai:openai/gpt-5-mini", found: 0, error: "۴۰۳" },
        ],
      }),
    });
  },
  cancelled: () => {
    const progress = runningProgress();
    return baseDiscovery({
      ...jobBase({ status: "cancelled", progress, finishedAt: ago(0) }),
    });
  },
};

function baseDiscovery(job) {
  return {
    mode: "builtin",
    defaultQueryModel: null,
    searchQueries: LONG_QUERIES,
    effectiveQueries: LONG_QUERIES,
    groupCounts: { thisRun: 3, priorRun: 0, internal: 0, allPending: 3 },
    job,
    rejected: [],
    added: [],
    candidates: [],
  };
}

export const SCORING_PROFILE = {
  id: 1,
  name: "پیش‌فرض",
  description: null,
  isDefault: true,
  archived: false,
  version: 1,
  config: {
    criteria: [
      { id: "product_match", kind: "product_match", label: "تطابق محصول", enabled: true, mode: "bonus", weight: 40, unknownAs: 0.5, params: {} },
      { id: "ai_relevance", kind: "ai", label: "ارتباط هوشمند", enabled: true, mode: "bonus", weight: 25, unknownAs: 0.5, params: { prompt: "test" } },
    ],
    minScore: 0,
    maxResults: 60,
    excludeDomains: [],
    excludeKeywords: [],
    sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: ["openai/gpt-5-mini"] },
    extraQueries: [],
    fetchSites: true,
    requireProductMatch: true,
  },
};

export const CATALOG = {
  aiAvailable: true,
  sourcesAvailable: { torob: true, emalls: true, google: true, web: true, custom: true, ai: true },
};