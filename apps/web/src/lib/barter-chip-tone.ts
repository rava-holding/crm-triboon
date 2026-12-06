import type { BarterEligibilityStatus } from "@triboon/shared";

/** رنگ Chip صلاحیت تهاتر: مجاز سبز، مدیر نارنجی، غیرمجاز قرمز، نامشخص خاکستری */
export function barterChipTone(s: BarterEligibilityStatus): string {
  if (s === "allowed") return "mint";
  if (s === "manager_review") return "gold";
  if (s === "disallowed") return "rose";
  return "mist";
}