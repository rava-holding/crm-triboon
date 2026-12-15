import { DISCOVERY_STAGE_LABELS, DISCOVERY_STAGES, type DiscoveryStage } from "./progress";

/** ترتیب ثابت Progress کشف هوشمند — `insights` در UI نشان داده نمی‌شود */
export const DISCOVERY_SMART_PROGRESS_ORDER = [
  "history",
  "search",
  "merge",
  "sites",
  "enrich",
  "score",
  "seo",
  "save",
] as const satisfies readonly DiscoveryStage[];

export const DISCOVERY_SMART_STAGE_LABELS: Partial<Record<DiscoveryStage, string>> = {
  history: "درک نیاز",
  search: "جست‌وجو",
  merge: "پالایش",
  sites: "اعتبارسنجی محصول",
  enrich: "تحقیق شرکت",
  seo: "بک‌لینک و رپورتاژ",
  score: "امتیاز و رتبه‌بندی",
  save: "تکمیل کسری و ذخیره",
};

export function discoveryProgressStageOrder(smart: boolean): DiscoveryStage[] {
  if (smart) return [...DISCOVERY_SMART_PROGRESS_ORDER];
  return [...DISCOVERY_STAGES];
}

export function discoveryProgressStageLabel(stage: DiscoveryStage, smart: boolean): string {
  if (smart && DISCOVERY_SMART_STAGE_LABELS[stage]) return DISCOVERY_SMART_STAGE_LABELS[stage]!;
  return DISCOVERY_STAGE_LABELS[stage];
}