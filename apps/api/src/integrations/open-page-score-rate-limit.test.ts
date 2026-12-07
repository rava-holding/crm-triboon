import { describe, expect, it, beforeEach } from "vitest";
import {
  openPageScoreRateLimitCheck,
  recordOpenPageScore429,
  recordOpenPageScoreRequest,
  resetOpenPageScoreRateLimit,
} from "./open-page-score-rate-limit";
import { OPS_PROVIDER_MAX_PER_MINUTE } from "@triboon/shared";

describe("openPageScoreRateLimitCheck", () => {
  beforeEach(() => resetOpenPageScoreRateLimit());

  it("limits to provider max per minute", () => {
    const t0 = Date.now();
    for (let i = 0; i < OPS_PROVIDER_MAX_PER_MINUTE; i++) recordOpenPageScoreRequest(t0 + i);
    const gate = openPageScoreRateLimitCheck(t0 + OPS_PROVIDER_MAX_PER_MINUTE);
    expect(gate.allowed).toBe(false);
  });

  it("honors 429 cooldown", () => {
    recordOpenPageScore429(30);
    expect(openPageScoreRateLimitCheck().allowed).toBe(false);
  });
});