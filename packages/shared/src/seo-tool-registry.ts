/** مرکز ابزار سئو — کاتالوگ، تنظیمات اجرا و سیاست انتخاب (بدون شبکه) */

export const SEO_TOOL_CATEGORIES = ["on_page", "off_page", "technical"] as const;
export type SeoToolCategory = (typeof SEO_TOOL_CATEGORIES)[number];

export const SEO_TOOL_CATEGORY_LABELS: Record<SeoToolCategory, string> = {
  on_page: "سئوی داخلی",
  off_page: "سئوی خارجی",
  technical: "سئوی تکنیکال",
};

export const SEO_ORCHESTRATOR_MODES = ["smart", "comprehensive", "manual"] as const;
export type SeoOrchestratorMode = (typeof SEO_ORCHESTRATOR_MODES)[number];

/** چگونه تحلیل سئو در نسخهٔ نهایی اجرا می‌شود — جدا از روشن بودن هر ابزار */
export const SEO_EXECUTION_MODES = ["on_demand", "automatic"] as const;
export type SeoExecutionMode = (typeof SEO_EXECUTION_MODES)[number];

export type SeoToolOperationalStatus = "ready" | "planned" | "blocked";

/** کلیدهای تنظیم کشف که تا customized نشدن همچنان اثر دارند */
export const SEO_LEGACY_SETTING_HINTS: { key: string; labelFa: string }[] = [
  { key: "discovery.seoInsightsPhase1", labelFa: "تحلیل تکمیلی سئو (فاز ۱)" },
  { key: "discovery.seoInsightsPhase2", labelFa: "امتیازدهی سئو/فرصت فروش (فاز ۲)" },
  { key: "discovery.seoPhase5", labelFa: "بهبود بک‌لینک (فاز ۵)" },
  { key: "seo.checkTop", labelFa: "بررسی بک‌لینک در کشف" },
  { key: "seo.insightsTop", labelFa: "سقف تحلیل تکمیلی" },
  { key: "seo.technicalEnhance", labelFa: "تکنیکال تکمیلی" },
  { key: "seo.multiPageOnPage", labelFa: "On-page چندصفحه" },
  { key: "seo.openPageScoreEnabled", labelFa: "OpenPageScore دستی" },
];

export const SEO_ANALYSIS_SITE_CAPS = [20, 50, 200] as const;
export type SeoAnalysisSiteCap = (typeof SEO_ANALYSIS_SITE_CAPS)[number];

export type SeoToolSignal =
  | "content"
  | "opr"
  | "ahrefs_dr"
  | "ops_profile"
  | "link_evidence"
  | "field_performance"
  | "technical_html";

export type SeoToolCostKind = "free" | "credit" | "quota";

export interface SeoToolCatalogEntry {
  id: string;
  category: SeoToolCategory;
  labelFa: string;
  purposeFa: string;
  signal: SeoToolSignal;
  costKind: SeoToolCostKind;
  costNoteFa: string;
  needsSecretKey?: string;
  docsUrl?: string;
  keyHelpUrl?: string;
  defaultEnabled: boolean;
  defaultPriority: number;
  /** ready = قابل استفاده در تحلیل درخواستی؛ blocked/planned در UI غیرقابل فعال‌سازی */
  operationalStatus: SeoToolOperationalStatus;
}

export const SEO_TOOL_CATALOG: SeoToolCatalogEntry[] = [
  {
    id: "triboon_onpage",
    category: "on_page",
    labelFa: "موتور On-page تریبون",
    purposeFa: "عنوان، متا، هدینگ و لینک داخلی از HTML با safeFetch",
    signal: "content",
    costKind: "free",
    costNoteFa: "بدون API خارجی؛ فقط پهنای‌باند سرور",
    defaultEnabled: true,
    defaultPriority: 10,
    operationalStatus: "ready",
  },
  {
    id: "cheerio_parse",
    category: "on_page",
    labelFa: "Cheerio",
    purposeFa: "پارس دقیق‌تر HTML چندصفحه‌ای و کشف تکرار عنوان",
    signal: "content",
    costKind: "free",
    costNoteFa: "محلی روی سرور",
    defaultEnabled: true,
    defaultPriority: 20,
    operationalStatus: "ready",
  },
  {
    id: "crawlee_crawl",
    category: "on_page",
    labelFa: "خزش محدود داخلی",
    purposeFa: "خزش چندصفحه‌ای با safeFetch و Cheerio؛ کتابخانهٔ Crawlee نیست",
    signal: "content",
    costKind: "free",
    costNoteFa: "محلی؛ سقف صفحه از تنظیمات",
    defaultEnabled: false,
    defaultPriority: 30,
    operationalStatus: "ready",
  },
  {
    id: "playwright_render",
    category: "on_page",
    labelFa: "Playwright",
    purposeFa: "رندر JS فقط وقتی HTML ایستا کافی نیست (حداکثر ۲ هم‌زمان)",
    signal: "content",
    costKind: "free",
    costNoteFa: "سنگین؛ فقط پشتیبان",
    defaultEnabled: false,
    defaultPriority: 40,
    operationalStatus: "ready",
  },
  {
    id: "open_pagerank",
    category: "off_page",
    labelFa: "Open PageRank",
    purposeFa: "امتیاز اعتبار دامنه ۰–۱۰ (مستقل از DR و OPS)",
    signal: "opr",
    costKind: "quota",
    costNoteFa: "رایگان با کلید؛ سهمیه ماهانه",
    needsSecretKey: "seo.openPageRankKey",
    docsUrl: "https://keywordseverywhere.com/openpagerank/docs",
    keyHelpUrl: "https://keywordseverywhere.com/openpagerank",
    defaultEnabled: true,
    defaultPriority: 10,
    operationalStatus: "ready",
  },
  {
    id: "ahrefs_dr",
    category: "off_page",
    labelFa: "Ahrefs Domain Rating",
    purposeFa: "DR رسمی ۰–۱۰۰؛ جدا از PageRank و OpenPageScore",
    signal: "ahrefs_dr",
    costKind: "free",
    costNoteFa: "endpoint رایگان public؛ بدون مصرف واحد API",
    needsSecretKey: "seo.ahrefsApiKey",
    docsUrl: "https://docs.ahrefs.com/en/api/reference/public/post-domain-rating-free",
    defaultEnabled: true,
    defaultPriority: 20,
    operationalStatus: "ready",
  },
  {
    id: "openpagescore",
    category: "off_page",
    labelFa: "OpenPageScore",
    purposeFa: "پروفایل لینک از گراف Common Crawl (جدا از OPR و DR)",
    signal: "ops_profile",
    costKind: "quota",
    costNoteFa: "رایگان؛ محدودیت نرخ ۱۰/دقیقه",
    docsUrl: "https://openpagescore.com",
    defaultEnabled: true,
    defaultPriority: 30,
    operationalStatus: "ready",
  },
  {
    id: "serper_search",
    category: "off_page",
    labelFa: "Serper / جست‌وجوی وب",
    purposeFa: "بک‌لینک، رپورتاژ و SERP؛ کلید همان تنظیم کشف",
    signal: "link_evidence",
    costKind: "credit",
    costNoteFa: "اعتبار Serper/SerpAPI از تنظیمات کشف",
    needsSecretKey: "discovery.webSearchKey",
    defaultEnabled: true,
    defaultPriority: 10,
    operationalStatus: "ready",
  },
  {
    id: "triboon_technical",
    category: "technical",
    labelFa: "موتور Technical تریبون",
    purposeFa: "robots، sitemap، ریدایرکت، canonical و schema از HTML",
    signal: "technical_html",
    costKind: "free",
    costNoteFa: "بدون API خارجی",
    defaultEnabled: true,
    defaultPriority: 10,
    operationalStatus: "ready",
  },
  {
    id: "google_psi",
    category: "technical",
    labelFa: "Google PageSpeed Insights",
    purposeFa: "سرعت و Lighthouse از API رسمی PSI؛ اختیاری و بدون کلید بقیهٔ ابزارها را متوقف نمی‌کند",
    signal: "field_performance",
    costKind: "quota",
    costNoteFa: "کلید رایگان Google؛ فعلاً اختیاری",
    needsSecretKey: "seo.pageSpeedApiKey",
    docsUrl: "https://developers.google.com/speed/docs/insights/v5/get-started",
    defaultEnabled: false,
    defaultPriority: 20,
    operationalStatus: "ready",
  },
  {
    id: "google_lighthouse",
    category: "technical",
    labelFa: "Google Lighthouse (از PSI)",
    purposeFa: "دسته Lighthouse همان پاسخ PSI؛ باینری جدا نمی‌زند",
    signal: "field_performance",
    costKind: "quota",
    costNoteFa: "همراه PageSpeed Insights",
    needsSecretKey: "seo.pageSpeedApiKey",
    defaultEnabled: false,
    defaultPriority: 25,
    operationalStatus: "ready",
  },
  {
    id: "google_crux",
    category: "technical",
    labelFa: "Google CrUX",
    purposeFa: "دادهٔ میدانی Core Web Vitals در صورت وجود",
    signal: "field_performance",
    costKind: "quota",
    costNoteFa: "کلید CrUX API",
    needsSecretKey: "seo.cruxApiKey",
    docsUrl: "https://developer.chrome.com/docs/crux/api",
    defaultEnabled: false,
    defaultPriority: 30,
    operationalStatus: "ready",
  },
];

export const seoToolById = (id: string) => SEO_TOOL_CATALOG.find((t) => t.id === id);

export interface SeoToolRegistryState {
  customized: boolean;
  executionMode: SeoExecutionMode;
  orchestratorMode: SeoOrchestratorMode;
  onPageMaxPages: number;
  analysisSiteCap: SeoAnalysisSiteCap;
  categories: Record<SeoToolCategory, boolean>;
  tools: Record<string, { enabled: boolean; priority: number }>;
  ahrefsDrVersion: "dr3" | "dr4";
}

export const DEFAULT_SEO_TOOL_REGISTRY: SeoToolRegistryState = {
  customized: false,
  executionMode: "on_demand",
  orchestratorMode: "smart",
  onPageMaxPages: 8,
  analysisSiteCap: 20,
  categories: { on_page: true, off_page: true, technical: true },
  tools: Object.fromEntries(
    SEO_TOOL_CATALOG.map((t) => [t.id, { enabled: t.defaultEnabled, priority: t.defaultPriority }]),
  ),
  ahrefsDrVersion: "dr3",
};

export function clampOnPageMaxPages(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SEO_TOOL_REGISTRY.onPageMaxPages;
  return Math.max(1, Math.min(20, Math.floor(n)));
}

/** ادغام patch روی رجیستری فعلی (برای ذخیرهٔ هم‌زمان چند تب / چند کلیک). */
export function mergeSeoToolRegistryPatch(
  current: SeoToolRegistryState,
  patch: Partial<SeoToolRegistryState>,
): SeoToolRegistryState {
  const tools = { ...current.tools };
  if (patch.tools && typeof patch.tools === "object") {
    for (const [id, row] of Object.entries(patch.tools)) {
      if (!seoToolById(id) || !row || typeof row !== "object") continue;
      const r = row as { enabled?: boolean; priority?: number };
      tools[id] = {
        enabled: r.enabled === true,
        priority: Number.isFinite(r.priority) ? Math.floor(r.priority!) : tools[id]?.priority ?? 50,
      };
    }
  }
  return parseSeoToolRegistry({
    ...current,
    customized: true,
    orchestratorMode: patch.orchestratorMode ?? current.orchestratorMode,
    onPageMaxPages: patch.onPageMaxPages ?? current.onPageMaxPages,
    analysisSiteCap: patch.analysisSiteCap ?? current.analysisSiteCap,
    ahrefsDrVersion: patch.ahrefsDrVersion ?? current.ahrefsDrVersion,
    executionMode: patch.executionMode ?? current.executionMode,
    categories: { ...current.categories, ...(patch.categories ?? {}) },
    tools,
  });
}

export function diffSeoToolRegistryPatch(
  base: SeoToolRegistryState,
  next: SeoToolRegistryState,
): Partial<SeoToolRegistryState> {
  const patch: Partial<SeoToolRegistryState> = {
    customized: true,
    executionMode: "on_demand",
  };
  const categories = { ...base.categories };
  let catChanged = false;
  for (const cat of SEO_TOOL_CATEGORIES) {
    if (base.categories[cat] !== next.categories[cat]) {
      (categories as Record<SeoToolCategory, boolean>)[cat] = next.categories[cat];
      catChanged = true;
    }
  }
  if (catChanged) patch.categories = categories;

  const tools: SeoToolRegistryState["tools"] = {};
  const ids = new Set([...Object.keys(base.tools), ...Object.keys(next.tools)]);
  for (const id of ids) {
    const b = base.tools[id];
    const n = next.tools[id];
    if ((b?.enabled === true) !== (n?.enabled === true) || (b?.priority ?? 50) !== (n?.priority ?? 50)) {
      tools[id] = { enabled: n?.enabled === true, priority: n?.priority ?? b?.priority ?? 50 };
    }
  }
  if (Object.keys(tools).length) patch.tools = tools;

  if (base.orchestratorMode !== next.orchestratorMode) patch.orchestratorMode = next.orchestratorMode;
  if (base.onPageMaxPages !== next.onPageMaxPages) patch.onPageMaxPages = next.onPageMaxPages;
  if (base.analysisSiteCap !== next.analysisSiteCap) patch.analysisSiteCap = next.analysisSiteCap;
  if (base.ahrefsDrVersion !== next.ahrefsDrVersion) patch.ahrefsDrVersion = next.ahrefsDrVersion;
  return patch;
}

export function parseSeoToolRegistry(raw: unknown): SeoToolRegistryState {
  const d = DEFAULT_SEO_TOOL_REGISTRY;
  if (!raw || typeof raw !== "object") return { ...d, tools: { ...d.tools } };
  const o = raw as Partial<SeoToolRegistryState>;
  const cap = SEO_ANALYSIS_SITE_CAPS.includes(o.analysisSiteCap as SeoAnalysisSiteCap)
    ? (o.analysisSiteCap as SeoAnalysisSiteCap)
    : d.analysisSiteCap;
  const mode = SEO_ORCHESTRATOR_MODES.includes(o.orchestratorMode as SeoOrchestratorMode)
    ? (o.orchestratorMode as SeoOrchestratorMode)
    : d.orchestratorMode;
  const executionMode = SEO_EXECUTION_MODES.includes(o.executionMode as SeoExecutionMode)
    ? (o.executionMode as SeoExecutionMode)
    : d.executionMode;
  const categories = { ...d.categories, ...(o.categories ?? {}) };
  const tools: SeoToolRegistryState["tools"] = { ...d.tools };
  if (o.tools && typeof o.tools === "object") {
    for (const [id, row] of Object.entries(o.tools)) {
      if (!seoToolById(id) || !row || typeof row !== "object") continue;
      const r = row as { enabled?: boolean; priority?: number };
      tools[id] = {
        enabled: r.enabled === true,
        priority: Number.isFinite(r.priority) ? Math.floor(r.priority!) : tools[id]?.priority ?? 50,
      };
    }
  }
  return {
    customized: o.customized === true,
    executionMode,
    orchestratorMode: mode,
    onPageMaxPages: clampOnPageMaxPages(o.onPageMaxPages ?? d.onPageMaxPages),
    analysisSiteCap: cap,
    categories,
    tools,
    ahrefsDrVersion: o.ahrefsDrVersion === "dr4" ? "dr4" : "dr3",
  };
}

export function isToolOperational(toolId: string): boolean {
  return seoToolById(toolId)?.operationalStatus === "ready";
}

export function isToolEnabled(registry: SeoToolRegistryState, toolId: string): boolean {
  const entry = seoToolById(toolId);
  const cat = entry?.category;
  if (!entry || !isToolOperational(toolId) || !cat || registry.categories[cat] !== true) return false;
  return registry.tools[toolId]?.enabled === true;
}

/** کشف هیچ‌وقت سئو را خودکار اجرا نمی‌کند؛ حتی اگر رجیستری روی automatic باشد. */
export function isAutomaticSeoExecution(_registry: SeoToolRegistryState): boolean {
  return false;
}

/** ابزارهای یک دسته که روشن‌اند، به ترتیب اولویت */
export function enabledToolsInCategory(registry: SeoToolRegistryState, category: SeoToolCategory): SeoToolCatalogEntry[] {
  if (registry.categories[category] !== true) return [];
  return SEO_TOOL_CATALOG.filter((t) => t.category === category && registry.tools[t.id]?.enabled === true).sort(
    (a, b) => (registry.tools[a.id]?.priority ?? 99) - (registry.tools[b.id]?.priority ?? 99),
  );
}

export interface SeoOrchestratorPlan {
  registry: SeoToolRegistryState;
  onPage: SeoToolCatalogEntry[];
  offPage: SeoToolCatalogEntry[];
  technical: SeoToolCatalogEntry[];
}

export function buildSeoOrchestratorPlan(registry: SeoToolRegistryState, mode: SeoOrchestratorMode): SeoOrchestratorPlan {
  const pick = (category: SeoToolCategory) => {
    const list = enabledToolsInCategory(registry, category);
    if (mode === "comprehensive") return list;
    if (mode === "manual") return list;
    return list;
  };
  return {
    registry,
    onPage: pick("on_page"),
    offPage: pick("off_page"),
    technical: pick("technical"),
  };
}

/** آیا این سیگنال در برنامهٔ off-page پوشش داده می‌شود؟ */
export function planHasOffpageSignal(plan: SeoOrchestratorPlan, signal: SeoToolSignal): boolean {
  return plan.offPage.some((t) => t.signal === signal);
}