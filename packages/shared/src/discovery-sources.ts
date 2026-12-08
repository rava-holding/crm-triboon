import type { ScoringOverrides } from "./scoring";

/** کاربر در سفارشی‌سازی همین اجرا صریحاً google را خاموش کرده */
export function userExplicitlyDisabledGoogle(overrides?: ScoringOverrides | null): boolean {
  return overrides?.sources?.google === false;
}

/** کاربر در سفارشی‌سازی google را صریحاً تنظیم کرده (روشن یا خاموش) */
export function userExplicitlySetGoogle(overrides?: ScoringOverrides | null): boolean {
  return overrides?.sources != null && Object.prototype.hasOwnProperty.call(overrides.sources, "google");
}

export function userExplicitlyDisabledAiSearch(overrides?: ScoringOverrides | null): boolean {
  return overrides?.sources?.ai === false;
}