-- Shortlinku D1 ANALYTICS Schema (Generated deterministically from server/*.ts)
-- Contains 10 domain tables + D1 security/governance tables
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS db_writer_fence (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  mode         TEXT NOT NULL CHECK (mode IN ('d1_active', 'd1_read_only_drain', 'neon_restored')),
  fence_epoch  INTEGER NOT NULL DEFAULT 1,
  fenced_by    TEXT NOT NULL DEFAULT 'migration_seed',
  fenced_at_ms INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO db_writer_fence (id, mode, fence_epoch, fenced_by, fenced_at_ms) VALUES (1, 'd1_active', 1, 'migration_seed', 0);

CREATE TABLE IF NOT EXISTS cdc_change_journal (
  journal_seq       INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name        TEXT NOT NULL,
  op                TEXT NOT NULL CHECK (op IN ('INSERT', 'UPDATE', 'DELETE')),
  pk_json           TEXT NOT NULL,
  row_snapshot_json TEXT NOT NULL,
  committed_at_ms   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cdc_journal_tbl ON cdc_change_journal(table_name, journal_seq);

CREATE TABLE IF NOT EXISTS cdc_retention_state (
  id                     INTEGER PRIMARY KEY CHECK (id = 1),
  safe_purge_watermark   INTEGER NOT NULL DEFAULT 0,
  rollback_window_closed INTEGER NOT NULL DEFAULT 0 CHECK (rollback_window_closed IN (0, 1))
);
INSERT OR IGNORE INTO cdc_retention_state (id, safe_purge_watermark, rollback_window_closed) VALUES (1, 0, 0);

-- Table: ad_clicks (Tier 0, 28 cols)
CREATE TABLE IF NOT EXISTS ad_clicks (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'publisher_slot',
  slot_position TEXT DEFAULT '',
  unit_id TEXT DEFAULT '',
  website_id TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  publisher_id TEXT DEFAULT '',
  campaign_id TEXT NOT NULL,
  advertiser_id TEXT DEFAULT '',
  session_id TEXT DEFAULT '',
  ip_hash TEXT DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  is_valid INTEGER NOT NULL DEFAULT 1 CHECK (is_valid IN (0, 1)),
  fraud_reason TEXT DEFAULT '',
  pricing_model TEXT NOT NULL DEFAULT 'cpc',
  advertiser_cost_micro INTEGER NOT NULL DEFAULT 0,
  pub_share_micro INTEGER NOT NULL DEFAULT 0,
  platform_profit_micro INTEGER NOT NULL DEFAULT 0,
  hourly_dedup_key TEXT,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  validation_status TEXT NOT NULL DEFAULT 'validated',
  revenue_validation_id TEXT DEFAULT '',
  reconciliation_id TEXT DEFAULT '',
  reconciliation_batch_id TEXT DEFAULT '',
  render_stage TEXT NOT NULL DEFAULT 'click',
  risk_score INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_clicks_campaign_id ON ad_clicks(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_clicks_advertiser_id ON ad_clicks(advertiser_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_clicks_publisher_id ON ad_clicks(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_clicks_website_domain ON ad_clicks(LOWER(website_domain));
CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_clicks_hourly_dedup ON ad_clicks(hourly_dedup_key) WHERE hourly_dedup_key IS NOT NULL AND hourly_dedup_key <> '';
CREATE INDEX IF NOT EXISTS idx_ad_clicks_pub_valid_created ON ad_clicks(publisher_id, is_valid, created_at_ms DESC);

-- Table: ad_impressions (Tier 0, 29 cols)
CREATE TABLE IF NOT EXISTS ad_impressions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'publisher_slot',
  slot_position TEXT DEFAULT '',
  unit_id TEXT DEFAULT '',
  website_id TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  publisher_id TEXT DEFAULT '',
  campaign_id TEXT NOT NULL,
  advertiser_id TEXT DEFAULT '',
  session_id TEXT DEFAULT '',
  ip_hash TEXT DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  view_ms INTEGER NOT NULL DEFAULT 0,
  is_valid INTEGER NOT NULL DEFAULT 1 CHECK (is_valid IN (0, 1)),
  fraud_reason TEXT DEFAULT '',
  pricing_model TEXT NOT NULL DEFAULT 'cpm',
  advertiser_cost_micro INTEGER NOT NULL DEFAULT 0,
  pub_share_micro INTEGER NOT NULL DEFAULT 0,
  platform_profit_micro INTEGER NOT NULL DEFAULT 0,
  hourly_dedup_key TEXT,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  validation_status TEXT NOT NULL DEFAULT 'validated',
  revenue_validation_id TEXT DEFAULT '',
  reconciliation_id TEXT DEFAULT '',
  reconciliation_batch_id TEXT DEFAULT '',
  render_stage TEXT NOT NULL DEFAULT 'viewable_impression',
  risk_score INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_impressions_campaign_id ON ad_impressions(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_impressions_advertiser_id ON ad_impressions(advertiser_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_impressions_publisher_id ON ad_impressions(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_impressions_website_domain ON ad_impressions(LOWER(website_domain));
CREATE INDEX IF NOT EXISTS idx_ad_impressions_unit_id ON ad_impressions(unit_id, created_at_ms DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_impressions_hourly_dedup ON ad_impressions(hourly_dedup_key) WHERE hourly_dedup_key IS NOT NULL AND hourly_dedup_key <> '';
CREATE INDEX IF NOT EXISTS idx_ad_impressions_pub_valid_created ON ad_impressions(publisher_id, is_valid, created_at_ms DESC);

-- Table: ad_pageviews (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS ad_pageviews (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  website_domain TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  page_url TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  is_valid INTEGER NOT NULL DEFAULT 1 CHECK (is_valid IN (0, 1)),
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_pageviews_pub_created ON ad_pageviews(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_pageviews_unit_created ON ad_pageviews(ad_unit_id, created_at_ms DESC);

-- Table: ad_pipeline_logs (Tier 0, 17 cols)
CREATE TABLE IF NOT EXISTS ad_pipeline_logs (
  id TEXT PRIMARY KEY,
  stage TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  event_type TEXT NOT NULL DEFAULT '',
  unit_id TEXT NOT NULL DEFAULT '',
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  website_domain TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  request_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL DEFAULT '',
  risk_score INTEGER NOT NULL DEFAULT 0,
  amount_micro INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_created ON ad_pipeline_logs(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_pub ON ad_pipeline_logs(publisher_id, stage, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_pipeline_logs_unit ON ad_pipeline_logs(unit_id, created_at_ms DESC);

-- Table: ad_server_logs (Tier 0, 10 cols)
CREATE TABLE IF NOT EXISTS ad_server_logs (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL DEFAULT 'publisher_slot',
  unit_id TEXT DEFAULT '',
  website_id TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  campaign_id TEXT DEFAULT '',
  decision TEXT NOT NULL DEFAULT 'filled',
  reason TEXT DEFAULT '',
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_server_logs_created_at ON ad_server_logs(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_ad_server_logs_unit_id ON ad_server_logs(unit_id, created_at_ms DESC);

-- Table: auth_security_logs (Tier 0, 12 cols)
CREATE TABLE IF NOT EXISTS auth_security_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'success',
  ip_masked TEXT NOT NULL DEFAULT '',
  device_info TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_auth_security_logs_created ON auth_security_logs(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_auth_security_logs_email ON auth_security_logs(LOWER(email), created_at_ms DESC);

-- Table: direct_link_sessions (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS direct_link_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  link_type TEXT NOT NULL DEFAULT 'short',
  link_id TEXT NOT NULL DEFAULT '',
  slug_or_code TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  status TEXT NOT NULL DEFAULT 'opened',
  completed_at_ms INTEGER,
  expires_at_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_direct_link_sessions_slug ON direct_link_sessions(slug_or_code, created_at_ms DESC);

-- Table: email_logs (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  template_type TEXT DEFAULT 'system',
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'success',
  data TEXT NOT NULL DEFAULT '{}',
  timestamp_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_email_logs_timestamp ON email_logs(timestamp_ms DESC);

-- Table: link_clicks (Tier 0, 18 cols)
CREATE TABLE IF NOT EXISTS link_clicks (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL,
  link_type TEXT NOT NULL DEFAULT 'short',
  owner_id TEXT NOT NULL,
  ip_hash TEXT DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  browser TEXT DEFAULT 'Other',
  os TEXT DEFAULT 'Other',
  referrer TEXT DEFAULT 'Direct',
  is_valid INTEGER NOT NULL DEFAULT 1 CHECK (is_valid IN (0, 1)),
  is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
  fraud_reason TEXT DEFAULT '',
  cpm_rate_micro INTEGER NOT NULL DEFAULT 0,
  earned_amount_micro INTEGER NOT NULL DEFAULT 0,
  credited INTEGER NOT NULL DEFAULT 0 CHECK (credited IN (0, 1)),
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_link_clicks_link_id ON link_clicks(link_id);
CREATE INDEX IF NOT EXISTS idx_link_clicks_owner_id ON link_clicks(owner_id);
CREATE INDEX IF NOT EXISTS idx_link_clicks_valid_country ON link_clicks(is_valid, is_bot, country);
CREATE INDEX IF NOT EXISTS idx_link_clicks_credited ON link_clicks(owner_id, credited) WHERE is_valid = 1;
CREATE INDEX IF NOT EXISTS idx_link_clicks_created_at ON link_clicks(created_at_ms DESC);

-- Table: video_ad_events (Tier 0, 19 cols)
CREATE TABLE IF NOT EXISTS video_ad_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  website_domain TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL,
  video_orientation TEXT NOT NULL DEFAULT 'portrait',
  playback_sec INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_video_ad_events_cmp_created ON video_ad_events(campaign_id, event_type, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_video_ad_events_pub_created ON video_ad_events(publisher_id, event_type, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_video_ad_events_unit_created ON video_ad_events(ad_unit_id, created_at_ms DESC);
