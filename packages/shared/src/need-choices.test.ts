import { it, expect } from "vitest";
import { requestChoices } from "./normalize";
it("clarifies bare families and leaves qualified titles alone", () => {
  for (const q of ["مبلمان", "خرید مبلمان", "اکانت", "گیفت کارت"]) expect(requestChoices(q).length).toBeGreaterThan(1);
  for (const q of ["مبلمان اداری", "اکانت هوش مصنوعی", "گیفت کارت اپل"]) expect(requestChoices(q)).toEqual([]);
});
