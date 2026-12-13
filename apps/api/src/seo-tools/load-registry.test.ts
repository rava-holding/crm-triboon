import { describe, expect, it } from "vitest";
import { registryFromSettingValue } from "./load-registry";

describe("registryFromSettingValue", () => {
  it("parses json string from settings.value", () => {
    const raw = JSON.stringify({
      customized: true,
      orchestratorMode: "smart",
      onPageMaxPages: 8,
      analysisSiteCap: 20,
      categories: { on_page: true, off_page: true, technical: true },
      tools: { triboon_onpage: { enabled: true, priority: 1 } },
      ahrefsDrVersion: "dr3",
      executionMode: "on_demand",
    });
    const reg = registryFromSettingValue(raw);
    expect(reg?.customized).toBe(true);
    expect(reg?.tools.triboon_onpage?.enabled).toBe(true);
  });

  it("parses jsonb object directly", () => {
    const reg = registryFromSettingValue({
      customized: true,
      orchestratorMode: "comprehensive",
      onPageMaxPages: 6,
      analysisSiteCap: 50,
      categories: { on_page: true, off_page: false, technical: true },
      tools: { google_psi: { enabled: false, priority: 9 } },
      ahrefsDrVersion: "dr4",
      executionMode: "on_demand",
    });
    expect(reg?.orchestratorMode).toBe("comprehensive");
    expect(reg?.tools.google_psi?.enabled).toBe(false);
  });

  it("returns null for empty or invalid", () => {
    expect(registryFromSettingValue("")).toBeNull();
    expect(registryFromSettingValue("{not json")).toBeNull();
    expect(registryFromSettingValue(null)).toBeNull();
  });
});