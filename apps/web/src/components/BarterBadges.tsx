import { Handshake } from "lucide-react";
import type { BarterOrg } from "@triboon/shared";
import { Chip } from "./ui";

/** نشان سابقهٔ تهاتر: تریبون، یکتانت یا هر دو. چیزی برای نمایش نبود، هیچ نمی‌سازد. */
export function BarterBadges({ barterWith, compact }: { barterWith: BarterOrg[]; compact?: boolean }) {
  if (!barterWith.length) return null;
  const both = barterWith.length > 1;
  const label = both ? "تهاتر با هر دو" : barterWith[0] === "triboon" ? "تهاتر با تریبون" : "تهاتر با یکتانت";
  const tip = both ? "قبلاً هم با تریبون و هم با یکتانت تهاتر شده است" : `قبلاً با ${barterWith[0] === "triboon" ? "تریبون" : "یکتانت"} تهاتر شده است`;
  return <span title={tip} className="inline-flex shrink-0"><Chip tone="growth"><Handshake size={compact ? 10 : 11} /> {label}</Chip></span>;
}
