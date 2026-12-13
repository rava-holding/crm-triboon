CREATE TABLE IF NOT EXISTS seo_tool_runs (
  id BIGSERIAL PRIMARY KEY,
  tool_id TEXT NOT NULL,
  domain TEXT,
  status TEXT NOT NULL,
  http_status INTEGER,
  error_code TEXT,
  message TEXT,
  duration_ms INTEGER,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS seo_tool_runs_tool_at_idx ON seo_tool_runs (tool_id, at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS seo_tool_runs_domain_idx ON seo_tool_runs (domain) WHERE domain IS NOT NULL;