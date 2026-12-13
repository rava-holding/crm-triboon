import { describe, expect, it } from "vitest";
import { DEFAULT_SEO_TOOL_REGISTRY, diffSeoToolRegistryPatch, mergeSeoToolRegistryPatch, parseSeoToolRegistry } from "./seo-tool-registry";

describe("mergeSeoToolRegistryPatch", () => {
  const base = parseSeoToolRegistry({ ...DEFAULT_SEO_TOOL_REGISTRY, customized: true });

  it("merges independent tool toggles like two browser tabs", () => {
    let reg = base;
    reg = mergeSeoToolRegistryPatch(reg, { tools: { triboon_onpage: { enabled: false, priority: 1 } } });
    reg = mergeSeoToolRegistryPatch(reg, { tools: { open_pagerank: { enabled: true, priority: 2 } } });
    expect(reg.tools.triboon_onpage?.enabled).toBe(false);
    expect(reg.tools.open_pagerank?.enabled).toBe(true);
  });

  it("diff only includes changed tools", () => {
    const next = { ...base, tools: { ...base.tools, cheerio_parse: { enabled: false, priority: 1 } } };
    const patch = diffSeoToolRegistryPatch(base, next);
    expect(Object.keys(patch.tools ?? {})).toEqual(["cheerio_parse"]);
  });
});