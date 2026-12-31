-- Shortlinku D1 CORE Schema (Generated deterministically from server/*.ts)
-- Contains 66 domain tables + D1 security/governance tables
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

CREATE TABLE IF NOT EXISTS tx_idempotency_registry (
  idempotency_key  TEXT PRIMARY KEY,
  tx_type          TEXT NOT NULL,
  actor_uid        TEXT NOT NULL,
  amount_micro     INTEGER NOT NULL,
  amount_idr_minor INTEGER NOT NULL DEFAULT 0,
  reference_id     TEXT NOT NULL,
  payload_sha256   TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('committed', 'aborted_by_do')),
  precondition_ok  INTEGER NOT NULL CHECK (precondition_ok = 1),
  created_at_ms    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_idemp_reg_ref ON tx_idempotency_registry(tx_type, reference_id);

CREATE TABLE IF NOT EXISTS tx_idempotency_payloads (
  idempotency_key TEXT PRIMARY KEY REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT,
  http_status     INTEGER NOT NULL,
  response_json   TEXT NOT NULL,
  expires_at_ms   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_idemp_pay_exp ON tx_idempotency_payloads(expires_at_ms);

CREATE TABLE IF NOT EXISTS active_do_leases (
  do_ns               TEXT NOT NULL,
  do_name             TEXT NOT NULL,
  lease_expires_at_ms INTEGER NOT NULL,
  updated_at_ms       INTEGER NOT NULL,
  PRIMARY KEY (do_ns, do_name)
);

-- Table: ad_reports (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS ad_reports (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  reporter_user_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_reports_status ON ad_reports(status);

-- Table: advertiser_audience_presets (Tier 0, 11 cols)
CREATE TABLE IF NOT EXISTS advertiser_audience_presets (
  id TEXT PRIMARY KEY,
  advertiser_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  countries TEXT NOT NULL DEFAULT '[]',
  regions TEXT NOT NULL DEFAULT '[]',
  devices TEXT NOT NULL DEFAULT '[]',
  operating_systems TEXT NOT NULL DEFAULT '[]',
  browsers TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_advertiser_audience_presets_uid ON advertiser_audience_presets(advertiser_uid, updated_at_ms DESC);

-- Table: advertiser_video_assets (Tier 0, 23 cols)
CREATE TABLE IF NOT EXISTS advertiser_video_assets (
  id TEXT PRIMARY KEY,
  advertiser_uid TEXT NOT NULL,
  campaign_id TEXT NOT NULL DEFAULT '',
  blob_url TEXT NOT NULL,
  pathname TEXT NOT NULL DEFAULT '',
  original_filename TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'video/mp4',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_provider TEXT NOT NULL DEFAULT 'vercel_blob',
  status TEXT NOT NULL DEFAULT 'ready',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  duration_sec TEXT NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  aspect_ratio TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  asset_kind TEXT NOT NULL DEFAULT 'video',
  upload_status TEXT NOT NULL DEFAULT 'completed',
  processing_status TEXT NOT NULL DEFAULT 'ready',
  blob_delete_status TEXT NOT NULL DEFAULT 'active',
  blob_delete_error TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_advertiser_video_assets_blob_url ON advertiser_video_assets(blob_url);
CREATE INDEX IF NOT EXISTS idx_advertiser_video_assets_uid ON advertiser_video_assets(advertiser_uid, created_at_ms DESC);

-- Table: articles (Tier 0, 8 cols)
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  slug TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Berita',
  status TEXT NOT NULL DEFAULT 'published',
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status);

-- Table: audit_logs (Tier 0, 9 cols)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'admin',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  details TEXT DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at_ms DESC);

-- Table: blacklisted_ips (Tier 0, 6 cols)
CREATE TABLE IF NOT EXISTS blacklisted_ips (
  id TEXT PRIMARY KEY,
  ip TEXT DEFAULT '',
  ip_hash TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: blocked_ads (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS blocked_ads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  advertiser_id TEXT DEFAULT '',
  reason TEXT DEFAULT '',
  source_path TEXT DEFAULT '',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_blocked_ads_user_id ON blocked_ads(user_id);

-- Table: campaign_traffic_quality (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS campaign_traffic_quality (
  campaign_id TEXT PRIMARY KEY,
  advertiser_id TEXT NOT NULL DEFAULT '',
  total_events INTEGER NOT NULL DEFAULT 0,
  valid_impressions INTEGER NOT NULL DEFAULT 0,
  invalid_impressions INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  invalid_clicks INTEGER NOT NULL DEFAULT 0,
  suspicious_events INTEGER NOT NULL DEFAULT 0,
  quality_score INTEGER NOT NULL DEFAULT 100,
  protected_savings_micro INTEGER NOT NULL DEFAULT 0,
  adjusted_refund_micro INTEGER NOT NULL DEFAULT 0,
  last_event_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_campaign_tq_adv ON campaign_traffic_quality(advertiser_id, updated_at_ms DESC);

-- Table: country_cpm_rates (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS country_cpm_rates (
  country_code TEXT PRIMARY KEY,
  country_name TEXT NOT NULL,
  cpm_rate_micro INTEGER NOT NULL DEFAULT 500000,
  cpc_rate INTEGER NOT NULL DEFAULT 0.01,
  mobile_multiplier_bps INTEGER NOT NULL DEFAULT 10000,
  desktop_multiplier_bps INTEGER NOT NULL DEFAULT 10500,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: direct_link_ad_slot_settings (Tier 0, 3 cols)
CREATE TABLE IF NOT EXISTS direct_link_ad_slot_settings (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: email_activations (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS email_activations (
  uid TEXT PRIMARY KEY,
  email TEXT DEFAULT '',
  token_hash TEXT DEFAULT '',
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  used_at_ms INTEGER
);

-- Table: email_assets (Tier 0, 5 cols)
CREATE TABLE IF NOT EXISTS email_assets (
  filename TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  data_base64 TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'logo',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: email_branding_config (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS email_branding_config (
  id TEXT PRIMARY KEY,
  logo_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  header_bg_color TEXT NOT NULL DEFAULT '#eff6ff',
  footer_text TEXT NOT NULL DEFAULT '',
  apply_globally INTEGER NOT NULL DEFAULT 1 CHECK (apply_globally IN (0, 1)),
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: email_preferences (Tier 0, 5 cols)
CREATE TABLE IF NOT EXISTS email_preferences (
  email TEXT PRIMARY KEY,
  user_id TEXT DEFAULT '',
  promo_opt_out INTEGER NOT NULL DEFAULT 0 CHECK (promo_opt_out IN (0, 1)),
  weekly_digest_opt_out INTEGER NOT NULL DEFAULT 0 CHECK (weekly_digest_opt_out IN (0, 1)),
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_email_preferences_user_id ON email_preferences(user_id);

-- Table: email_queue (Tier 0, 14 cols)
CREATE TABLE IF NOT EXISTS email_queue (
  id TEXT PRIMARY KEY,
  template_key TEXT NOT NULL DEFAULT 'system',
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text_body TEXT NOT NULL DEFAULT '',
  dedup_key TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT DEFAULT '',
  next_attempt_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  sent_at_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_email_queue_status_next ON email_queue(status, next_attempt_at_ms ASC);
CREATE INDEX IF NOT EXISTS idx_email_queue_dedup ON email_queue(dedup_key, created_at_ms DESC);

-- Table: email_templates (Tier 0, 9 cols)
CREATE TABLE IF NOT EXISTS email_templates (
  template_key TEXT PRIMARY KEY,
  role_group TEXT NOT NULL DEFAULT 'publisher',
  category TEXT NOT NULL DEFAULT 'announcement',
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  design_config TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 2,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_email_templates_role_group ON email_templates(role_group);

-- Table: fraud_alerts (Tier 0, 12 cols)
CREATE TABLE IF NOT EXISTS fraud_alerts (
  id TEXT PRIMARY KEY,
  target_user_id TEXT DEFAULT '',
  ad_unit_id TEXT DEFAULT '',
  campaign_id TEXT DEFAULT '',
  severity TEXT DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  monetization_source TEXT NOT NULL DEFAULT 'website',
  revenue_validation_id TEXT NOT NULL DEFAULT '',
  held_amount_micro INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fraud_alerts_target_user ON fraud_alerts(target_user_id);
CREATE INDEX IF NOT EXISTS idx_fraud_alerts_rev_id ON fraud_alerts(revenue_validation_id) WHERE revenue_validation_id <> '';

-- Table: fraud_audit_logs (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS fraud_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT 'traffic',
  target_id TEXT NOT NULL DEFAULT '',
  publisher_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  amount_micro INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fraud_audit_logs_created ON fraud_audit_logs(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_audit_logs_target ON fraud_audit_logs(target_type, target_id);

-- Table: fraud_blacklist (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS fraud_blacklist (
  id TEXT PRIMARY KEY,
  entry_type TEXT NOT NULL DEFAULT 'ip_hash',
  value TEXT NOT NULL,
  normalized_value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'high',
  rule_pattern TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  expires_at_ms INTEGER,
  created_by TEXT NOT NULL DEFAULT 'system',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_blacklist_type_val ON fraud_blacklist(entry_type, normalized_value);
CREATE INDEX IF NOT EXISTS idx_fraud_blacklist_active_exp ON fraud_blacklist(active, expires_at_ms);

-- Table: fraud_investigations (Tier 0, 18 cols)
CREATE TABLE IF NOT EXISTS fraud_investigations (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL DEFAULT 'publisher',
  target_id TEXT NOT NULL,
  publisher_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  validation_id TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  resolution_action TEXT NOT NULL DEFAULT '',
  resolution_reason TEXT NOT NULL DEFAULT '',
  assigned_admin_id TEXT NOT NULL DEFAULT '',
  resolved_by TEXT NOT NULL DEFAULT '',
  resolved_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fraud_investigations_status ON fraud_investigations(status, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_investigations_pub ON fraud_investigations(publisher_id, created_at_ms DESC);

-- Table: fraud_rules (Tier 0, 17 cols)
CREATE TABLE IF NOT EXISTS fraud_rules (
  id TEXT PRIMARY KEY,
  rule_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'behavioral',
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  weight INTEGER NOT NULL DEFAULT 15,
  threshold INTEGER NOT NULL DEFAULT 1,
  rate_limit_window_sec INTEGER NOT NULL DEFAULT 60,
  rate_limit_max INTEGER NOT NULL DEFAULT 20,
  sensitivity TEXT NOT NULL DEFAULT 'balanced',
  priority INTEGER NOT NULL DEFAULT 100,
  action_on_match TEXT NOT NULL DEFAULT 'score',
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fraud_rules_enabled_priority ON fraud_rules(enabled, priority ASC);

-- Table: guest_links (Tier 0, 5 cols)
CREATE TABLE IF NOT EXISTS guest_links (
  slug TEXT PRIMARY KEY,
  original_url TEXT NOT NULL,
  redirect_mode TEXT NOT NULL DEFAULT 'direct',
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: help_articles (Tier 0, 8 cols)
CREATE TABLE IF NOT EXISTS help_articles (
  id TEXT PRIMARY KEY,
  slug TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Tutorial',
  status TEXT NOT NULL DEFAULT 'published',
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_help_articles_status ON help_articles(status);

-- Table: homepage_testimonials (Tier 0, 23 cols)
CREATE TABLE IF NOT EXISTS homepage_testimonials (
  id TEXT PRIMARY KEY,
  slot_index INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  media TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  avatar_source TEXT NOT NULL DEFAULT 'ai_generated_asset',
  rating INTEGER NOT NULL DEFAULT 5,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  verification_status TEXT NOT NULL DEFAULT 'ai_sample',
  publication_approved INTEGER NOT NULL DEFAULT 1 CHECK (publication_approved IN (0, 1)),
  is_sample_illustration INTEGER NOT NULL DEFAULT 1 CHECK (is_sample_illustration IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'pending_firebase',
  last_synced_neon_at_ms INTEGER NOT NULL DEFAULT 0,
  last_synced_firebase_at_ms INTEGER,
  sync_error TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT 'system',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_homepage_testimonials_slot_idx ON homepage_testimonials(slot_index ASC);

-- Table: live_chat_sessions (Tier 0, 21 cols)
CREATE TABLE IF NOT EXISTS live_chat_sessions (
  id TEXT PRIMARY KEY,
  session_code TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL DEFAULT '',
  user_email TEXT NOT NULL DEFAULT '',
  user_role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'waiting',
  assigned_admin_id TEXT DEFAULT '',
  assigned_admin_name TEXT DEFAULT '',
  user_presence TEXT NOT NULL DEFAULT 'offline',
  admin_presence TEXT NOT NULL DEFAULT 'offline',
  unread_for_admin INTEGER NOT NULL DEFAULT 0,
  unread_for_user INTEGER NOT NULL DEFAULT 0,
  last_message TEXT DEFAULT '',
  last_sender_role TEXT DEFAULT 'user',
  last_message_at_ms INTEGER NOT NULL DEFAULT 0,
  started_at_ms INTEGER NOT NULL DEFAULT 0,
  ended_at_ms INTEGER,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_user ON live_chat_sessions(user_id, updated_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_status ON live_chat_sessions(status, updated_at_ms DESC);

-- Table: notification_reads (Tier 0, 4 cols)
CREATE TABLE IF NOT EXISTS notification_reads (
  user_id TEXT NOT NULL,
  notification_id TEXT NOT NULL,
  role_context TEXT NOT NULL DEFAULT 'both',
  read_at_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, notification_id, role_context)
);

-- Table: notifications (Tier 0, 11 cols)
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'all',
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  role_context TEXT DEFAULT 'both',
  category TEXT DEFAULT 'system',
  target_tab TEXT DEFAULT '',
  related_id TEXT DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at_ms DESC);

-- Table: password_reset_tokens (Tier 0, 8 cols)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  used_at_ms INTEGER,
  created_ip TEXT DEFAULT '',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_email ON password_reset_tokens(LOWER(email), created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_uid ON password_reset_tokens(uid, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires ON password_reset_tokens(expires_at_ms);

-- Table: payment_webhook_logs (Tier 0, 13 cols)
CREATE TABLE IF NOT EXISTS payment_webhook_logs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  order_id TEXT NOT NULL DEFAULT '',
  transaction_id TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT '',
  http_status INTEGER NOT NULL DEFAULT 200,
  signature_valid INTEGER NOT NULL DEFAULT 0 CHECK (signature_valid IN (0, 1)),
  process_status TEXT NOT NULL DEFAULT 'received',
  error_message TEXT NOT NULL DEFAULT '',
  payload_summary TEXT NOT NULL DEFAULT '{}',
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_created ON payment_webhook_logs(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_order ON payment_webhook_logs(order_id, created_at_ms DESC);

-- Table: platform_state_kv (Tier 0, 3 cols)
CREATE TABLE IF NOT EXISTS platform_state_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '{}',
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: postgres_error_logs (Tier 0, 9 cols)
CREATE TABLE IF NOT EXISTS postgres_error_logs (
  id TEXT PRIMARY KEY,
  pg_code TEXT NOT NULL DEFAULT '',
  operation TEXT NOT NULL DEFAULT '',
  table_name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  context_json TEXT NOT NULL DEFAULT '{}',
  auto_healed INTEGER NOT NULL DEFAULT 0 CHECK (auto_healed IN (0, 1)),
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pg_error_logs_created ON postgres_error_logs(created_at_ms DESC);

-- Table: publisher_events (Tier 0, 23 cols)
CREATE TABLE IF NOT EXISTS publisher_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'general',
  reward_summary TEXT NOT NULL DEFAULT '',
  cpm_booster_value TEXT NOT NULL DEFAULT '',
  cpm_booster_rules TEXT NOT NULL DEFAULT '',
  rank_prizes TEXT NOT NULL DEFAULT '[]',
  start_at_ms INTEGER NOT NULL,
  end_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  target_type TEXT NOT NULL DEFAULT 'all',
  target_uids TEXT NOT NULL DEFAULT '[]',
  terms TEXT NOT NULL DEFAULT '',
  additional_info TEXT NOT NULL DEFAULT '',
  notification_sent INTEGER NOT NULL DEFAULT 0 CHECK (notification_sent IN (0, 1)),
  notification_id TEXT NOT NULL DEFAULT '',
  notification_sent_at_ms INTEGER,
  created_by TEXT NOT NULL DEFAULT 'admin',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_publisher_events_status ON publisher_events(status, start_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_publisher_events_dates ON publisher_events(start_at_ms, end_at_ms);

-- Table: publisher_traffic_quality (Tier 0, 29 cols)
CREATE TABLE IF NOT EXISTS publisher_traffic_quality (
  publisher_id TEXT PRIMARY KEY,
  total_events INTEGER NOT NULL DEFAULT 0,
  valid_events INTEGER NOT NULL DEFAULT 0,
  suspicious_events INTEGER NOT NULL DEFAULT 0,
  invalid_events INTEGER NOT NULL DEFAULT 0,
  valid_impressions INTEGER NOT NULL DEFAULT 0,
  invalid_impressions INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  invalid_clicks INTEGER NOT NULL DEFAULT 0,
  quality_score INTEGER NOT NULL DEFAULT 100,
  avg_risk_score INTEGER NOT NULL DEFAULT 0,
  pending_revenue_micro INTEGER NOT NULL DEFAULT 0,
  validated_revenue_micro INTEGER NOT NULL DEFAULT 0,
  rejected_revenue_micro INTEGER NOT NULL DEFAULT 0,
  throttled INTEGER NOT NULL DEFAULT 0 CHECK (throttled IN (0, 1)),
  throttle_reason TEXT NOT NULL DEFAULT '',
  throttled_until_ms INTEGER,
  last_event_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  shortlink_score INTEGER NOT NULL DEFAULT 100,
  website_score INTEGER NOT NULL DEFAULT 100,
  combined_score INTEGER NOT NULL DEFAULT 100,
  restored_points INTEGER NOT NULL DEFAULT 0,
  last_score_before INTEGER,
  last_score_after INTEGER,
  last_recovery_reason TEXT NOT NULL DEFAULT '',
  last_recovery_admin TEXT NOT NULL DEFAULT '',
  last_recovery_at_ms INTEGER,
  recovery_history_json TEXT NOT NULL DEFAULT '[]'
);

-- Table: revenue_settlement_batches (Tier 0, 30 cols)
CREATE TABLE IF NOT EXISTS revenue_settlement_batches (
  id TEXT PRIMARY KEY,
  batch_date TEXT NOT NULL UNIQUE,
  trigger_source TEXT NOT NULL DEFAULT 'auto',
  actor_id TEXT NOT NULL DEFAULT 'system',
  status TEXT NOT NULL DEFAULT 'completed',
  released_count INTEGER NOT NULL DEFAULT 0,
  released_pub_micro INTEGER NOT NULL DEFAULT 0,
  released_adv_micro INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  rejected_pub_micro INTEGER NOT NULL DEFAULT 0,
  total_advertiser_spend_micro INTEGER NOT NULL DEFAULT 0,
  total_publisher_net_micro INTEGER NOT NULL DEFAULT 0,
  total_platform_fee_micro INTEGER NOT NULL DEFAULT 0,
  reconciliation_diff_micro INTEGER NOT NULL DEFAULT 0,
  reconciliation_status TEXT NOT NULL DEFAULT 'matched',
  summary_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT NOT NULL DEFAULT '',
  started_at_ms INTEGER NOT NULL DEFAULT 0,
  completed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  owner_run_id TEXT NOT NULL DEFAULT '',
  cutoff_created_at_ms INTEGER NOT NULL DEFAULT 0,
  release_cutoff_ms INTEGER NOT NULL DEFAULT 0,
  reject_cutoff_ms INTEGER NOT NULL DEFAULT 0,
  cursor_created_at_ms INTEGER NOT NULL DEFAULT 0,
  cursor_id TEXT NOT NULL DEFAULT '',
  sweep_pass INTEGER NOT NULL DEFAULT 0,
  finalize_attempt_seq INTEGER NOT NULL DEFAULT 0 CHECK (finalize_attempt_seq >= 0),
  finalize_idempotency_key TEXT UNIQUE REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT,
  discrepancy_details_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_rev_batches_created ON revenue_settlement_batches(created_at_ms DESC);

-- Table: seo_redirects (Tier 0, 11 cols)
CREATE TABLE IF NOT EXISTS seo_redirects (
  id TEXT PRIMARY KEY,
  source_path TEXT NOT NULL,
  target_url TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  preserve_query INTEGER NOT NULL DEFAULT 1 CHECK (preserve_query IN (0, 1)),
  notes TEXT NOT NULL DEFAULT '',
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_hit_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_seo_redirects_source_lower ON seo_redirects(LOWER(source_path));
CREATE INDEX IF NOT EXISTS idx_seo_redirects_active ON seo_redirects(is_active, updated_at_ms DESC);

-- Table: settings (Tier 0, 8 cols)
CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  site_name TEXT NOT NULL DEFAULT 'SHORTLINKU',
  maintenance_mode INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_mode IN (0, 1)),
  publisher_revenue_share_pct INTEGER NOT NULL DEFAULT 70,
  min_withdrawal_idr INTEGER NOT NULL DEFAULT 50000,
  usd_to_idr_rate INTEGER NOT NULL DEFAULT 16000,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: support_tickets (Tier 0, 17 cols)
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'general',
  priority TEXT DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  ticket_code TEXT DEFAULT '',
  user_role TEXT DEFAULT 'user',
  user_name TEXT DEFAULT '',
  user_email TEXT DEFAULT '',
  assigned_to TEXT DEFAULT '',
  assigned_admin_name TEXT DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  closed_at_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_updated_at ON support_tickets(updated_at_ms DESC);

-- Table: testimonial_assets (Tier 0, 9 cols)
CREATE TABLE IF NOT EXISTS testimonial_assets (
  id TEXT PRIMARY KEY,
  slot_id TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  byte_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  data_base64 TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_testimonial_assets_slot ON testimonial_assets(slot_id, created_at_ms DESC);

-- Table: testimonial_sync_outbox (Tier 0, 14 cols)
CREATE TABLE IF NOT EXISTS testimonial_sync_outbox (
  id TEXT PRIMARY KEY,
  slot_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  target TEXT NOT NULL DEFAULT 'firebase',
  operation TEXT NOT NULL DEFAULT 'upsert',
  version INTEGER NOT NULL DEFAULT 1,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  next_retry_at_ms INTEGER NOT NULL DEFAULT 0,
  completed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_testimonial_sync_outbox_status ON testimonial_sync_outbox(status, next_retry_at_ms ASC);

-- Table: traffic_appeals (Tier 0, 14 cols)
CREATE TABLE IF NOT EXISTS traffic_appeals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  fraud_alert_id TEXT DEFAULT '',
  idempotency_key TEXT DEFAULT '',
  monetization_source TEXT NOT NULL DEFAULT 'website',
  revenue_validation_id TEXT NOT NULL DEFAULT '',
  refunded_micro INTEGER NOT NULL DEFAULT 0,
  score_before INTEGER,
  score_after INTEGER,
  score_delta INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_traffic_appeals_user_id ON traffic_appeals(user_id);
CREATE INDEX IF NOT EXISTS idx_traffic_appeals_alert_id ON traffic_appeals(fraud_alert_id) WHERE fraud_alert_id <> '';
CREATE INDEX IF NOT EXISTS idx_traffic_appeals_source ON traffic_appeals(user_id, monetization_source, status, created_at_ms DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_traffic_appeals_active_alert ON traffic_appeals(fraud_alert_id) WHERE COALESCE(fraud_alert_id, '') <> '' AND status IN ('pending', 'approved');

-- Table: traffic_validations (Tier 0, 26 cols)
CREATE TABLE IF NOT EXISTS traffic_validations (
  id TEXT PRIMARY KEY,
  nonce TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_scope TEXT NOT NULL DEFAULT 'ad_serve',
  traffic_source TEXT NOT NULL DEFAULT 'ad_unit',
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  link_id TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  device TEXT NOT NULL DEFAULT 'desktop',
  referrer_domain TEXT NOT NULL DEFAULT '',
  signature_valid INTEGER NOT NULL DEFAULT 1 CHECK (signature_valid IN (0, 1)),
  replay_blocked INTEGER NOT NULL DEFAULT 0 CHECK (replay_blocked IN (0, 1)),
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_category TEXT NOT NULL DEFAULT 'valid',
  validation_status TEXT NOT NULL DEFAULT 'validated',
  decision TEXT NOT NULL DEFAULT 'allow',
  detection_reasons TEXT NOT NULL DEFAULT '[]',
  metadata TEXT NOT NULL DEFAULT '{}',
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_traffic_validations_created ON traffic_validations(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_validations_pub_status ON traffic_validations(publisher_id, validation_status, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_validations_cmp ON traffic_validations(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_validations_expires ON traffic_validations(expires_at_ms);

-- Table: user_sessions (Tier 0, 6 cols)
CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  last_active_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_uid ON user_sessions(uid);

-- Table: users (Tier 0, 59 cols)
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'publisher',
  admin_sub_role TEXT,
  active_workspace TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  available_balance_micro INTEGER NOT NULL DEFAULT 0 CHECK (available_balance_micro BETWEEN 0 AND 1000000000000000),
  pending_balance_micro INTEGER NOT NULL DEFAULT 0 CHECK (pending_balance_micro BETWEEN 0 AND 1000000000000000),
  total_paid_micro INTEGER NOT NULL DEFAULT 0 CHECK (total_paid_micro BETWEEN 0 AND 1000000000000000),
  total_earnings_micro INTEGER NOT NULL DEFAULT 0 CHECK (total_earnings_micro BETWEEN 0 AND 1000000000000000),
  advertiser_balance_micro INTEGER NOT NULL DEFAULT 0 CHECK (advertiser_balance_micro BETWEEN 0 AND 1000000000000000),
  promo_credit_balance_micro INTEGER NOT NULL DEFAULT 0 CHECK (promo_credit_balance_micro BETWEEN 0 AND 1000000000000000),
  referral_code TEXT NOT NULL DEFAULT '',
  referred_by TEXT,
  country TEXT DEFAULT 'Indonesia',
  phone TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  avatar_data_url TEXT,
  custom_cpm_override_micro INTEGER DEFAULT 0,
  identity_verified INTEGER NOT NULL DEFAULT 0 CHECK (identity_verified IN (0, 1)),
  identity_verification_status TEXT DEFAULT 'unverified',
  identity_verified_at_ms INTEGER,
  identity_verification_id TEXT,
  identity_reviewed_by_type TEXT,
  identity_rejection_reason TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  deletion_status TEXT DEFAULT 'none',
  violation_count INTEGER NOT NULL DEFAULT 0,
  suspend_days INTEGER NOT NULL DEFAULT 0,
  suspended_until_ms INTEGER NOT NULL DEFAULT 0,
  ban_type TEXT DEFAULT '',
  moderation_reason TEXT DEFAULT '',
  session_epoch INTEGER NOT NULL DEFAULT 1,
  low_balance_threshold_micro INTEGER DEFAULT 10000000,
  low_balance_alert_enabled INTEGER DEFAULT 0 CHECK (low_balance_alert_enabled IN (0, 1)),
  premium_plan_id TEXT,
  premium_expires_at_ms INTEGER,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  email_verified_at_ms INTEGER,
  account_status TEXT NOT NULL DEFAULT 'active',
  deletion_requested_at_ms INTEGER,
  deletion_scheduled_at_ms INTEGER,
  deactivated_at_ms INTEGER,
  reactivated_at_ms INTEGER,
  deletion_cancelled_at_ms INTEGER,
  deleted_at_ms INTEGER,
  password_hash TEXT DEFAULT '',
  local_password_override INTEGER NOT NULL DEFAULT 0 CHECK (local_password_override IN (0, 1)),
  password_updated_at_ms INTEGER,
  profile_completed INTEGER NOT NULL DEFAULT 0 CHECK (profile_completed IN (0, 1)),
  profile_completed_at_ms INTEGER,
  auth_provider TEXT DEFAULT '',
  oauth_provider TEXT DEFAULT '',
  oauth_subject_id TEXT DEFAULT '',
  escrow_balance_micro INTEGER NOT NULL DEFAULT 0 CHECK (escrow_balance_micro BETWEEN 0 AND 1000000000000000)
);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email)) WHERE email <> '';
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) WHERE referral_code <> '';
CREATE INDEX IF NOT EXISTS idx_users_account_status ON users(account_status);
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users(LOWER(username)) WHERE username <> '';
CREATE INDEX IF NOT EXISTS idx_users_oauth_identity ON users(oauth_provider, oauth_subject_id) WHERE oauth_subject_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique_lower ON users(LOWER(username)) WHERE COALESCE(username, '') <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_oauth_subject_unique ON users(oauth_provider, oauth_subject_id) WHERE COALESCE(oauth_provider, '') <> '';

-- Table: wallet_ledger (Tier 0, 16 cols)
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role_context TEXT NOT NULL DEFAULT 'publisher',
  type TEXT NOT NULL,
  amount_micro INTEGER NOT NULL,
  platform_fee_micro INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_micro BETWEEN 0 AND 1000000000000000),
  balance_after_micro INTEGER NOT NULL DEFAULT 0,
  reference_id TEXT DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  reconciliation_id TEXT DEFAULT '',
  revenue_validation_id TEXT DEFAULT '',
  settlement_batch_id TEXT DEFAULT '',
  idempotency_key TEXT DEFAULT '' UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_id ON wallet_ledger(user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_role_type ON wallet_ledger(role_context, type);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reference_id ON wallet_ledger(reference_id) WHERE reference_id <> '';
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created_at ON wallet_ledger(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reconciliation ON wallet_ledger(reconciliation_id) WHERE reconciliation_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_ledger_idempotency_key ON wallet_ledger(idempotency_key) WHERE COALESCE(idempotency_key, '') <> '';

-- Table: website_themes (Tier 0, 7 cols)
CREATE TABLE IF NOT EXISTS website_themes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Minimalist',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);

-- Table: account_lifecycle_logs (Tier 1, 10 cols)
CREATE TABLE IF NOT EXISTS account_lifecycle_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT 'active',
  to_status TEXT NOT NULL,
  reason TEXT DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT 'user',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_account_lifecycle_user ON account_lifecycle_logs(user_id, created_at_ms DESC);

-- Table: account_sanctions (Tier 1, 14 cols)
CREATE TABLE IF NOT EXISTS account_sanctions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  sanction_type TEXT NOT NULL,
  sanction_status TEXT NOT NULL DEFAULT 'active',
  duration_days INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  violation_category TEXT DEFAULT '',
  evidence TEXT DEFAULT '',
  issued_by TEXT NOT NULL DEFAULT 'system',
  issued_source TEXT NOT NULL DEFAULT 'admin',
  started_at_ms INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_account_sanctions_user_status ON account_sanctions(user_id, sanction_status, created_at_ms DESC);

-- Table: ad_campaigns (Tier 1, 41 cols)
CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  advertiser_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  name TEXT NOT NULL,
  campaign_objective TEXT DEFAULT 'traffic',
  ad_type TEXT NOT NULL DEFAULT 'banner',
  banner_size TEXT DEFAULT 'responsive',
  pricing_model TEXT NOT NULL DEFAULT 'cpm',
  title TEXT NOT NULL DEFAULT '',
  description TEXT DEFAULT '',
  call_to_action TEXT DEFAULT '',
  destination_url TEXT NOT NULL DEFAULT '',
  image_url TEXT DEFAULT '',
  video_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review',
  rejection_reason TEXT DEFAULT '',
  bid_rate_micro INTEGER NOT NULL DEFAULT 1000000 CHECK (bid_rate_micro BETWEEN 0 AND 1000000000000000),
  max_bid_cap_micro INTEGER,
  daily_budget_micro INTEGER NOT NULL DEFAULT 0 CHECK (daily_budget_micro BETWEEN 0 AND 1000000000000000),
  total_budget_micro INTEGER NOT NULL DEFAULT 0 CHECK (total_budget_micro BETWEEN 0 AND 1000000000000000),
  spent_budget_micro INTEGER NOT NULL DEFAULT 0 CHECK (spent_budget_micro BETWEEN 0 AND 1000000000000000),
  impressions INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  invalid_impressions INTEGER NOT NULL DEFAULT 0,
  invalid_clicks INTEGER NOT NULL DEFAULT 0,
  conversions INTEGER NOT NULL DEFAULT 0,
  priority_weight INTEGER NOT NULL DEFAULT 1,
  quality_score INTEGER NOT NULL DEFAULT 80,
  geo_targeting_mode TEXT DEFAULT 'all',
  geo_target_countries TEXT NOT NULL DEFAULT '[]',
  start_date TEXT,
  end_date TEXT,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  video_orientation TEXT NOT NULL DEFAULT 'auto',
  video_width INTEGER NOT NULL DEFAULT 0,
  video_height INTEGER NOT NULL DEFAULT 0,
  video_duration_sec INTEGER NOT NULL DEFAULT 0,
  skip_after_seconds INTEGER NOT NULL DEFAULT 5,
  close_after_seconds INTEGER NOT NULL DEFAULT 0,
  allow_close_button INTEGER NOT NULL DEFAULT 1 CHECK (allow_close_button IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_advertiser_id ON ad_campaigns(advertiser_id);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON ad_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_ad_type ON ad_campaigns(ad_type);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_created_at ON ad_campaigns(created_at_ms DESC);

-- Table: adsense_integrations (Tier 1, 16 cols)
CREATE TABLE IF NOT EXISTS adsense_integrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  website_id TEXT DEFAULT '',
  website_url TEXT DEFAULT '',
  publisher_id TEXT NOT NULL DEFAULT '',
  client_id TEXT DEFAULT '',
  ad_unit_name TEXT NOT NULL DEFAULT '',
  ad_slot_id TEXT DEFAULT '',
  ad_placement TEXT DEFAULT 'display',
  status TEXT NOT NULL DEFAULT 'active',
  auto_ads INTEGER NOT NULL DEFAULT 0 CHECK (auto_ads IN (0, 1)),
  ad_code TEXT DEFAULT '',
  ads_txt_content TEXT DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_adsense_user_id ON adsense_integrations(user_id);

-- Table: advertiser_topups (Tier 1, 13 cols)
CREATE TABLE IF NOT EXISTS advertiser_topups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  amount_idr_minor INTEGER NOT NULL CHECK (amount_idr_minor BETWEEN 0 AND 1000000000000000),
  amount_micro INTEGER NOT NULL,
  method TEXT NOT NULL,
  channel TEXT NOT NULL,
  payment_code TEXT DEFAULT '',
  reference_code TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_advertiser_topups_user_id ON advertiser_topups(user_id);
CREATE INDEX IF NOT EXISTS idx_advertiser_topups_status ON advertiser_topups(status);
CREATE INDEX IF NOT EXISTS idx_advertiser_topups_created_at ON advertiser_topups(created_at_ms DESC);

-- Table: api_keys (Tier 1, 11 cols)
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL DEFAULT '',
  secret_hash TEXT NOT NULL DEFAULT '',
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  requests_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_status ON api_keys(status);

-- Table: click_validations (Tier 1, 20 cols)
CREATE TABLE IF NOT EXISTS click_validations (
  id TEXT PRIMARY KEY,
  validation_id TEXT REFERENCES traffic_validations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  click_scope TEXT NOT NULL DEFAULT 'ad_unit',
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  link_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  click_delay_ms INTEGER NOT NULL DEFAULT 0,
  risk_score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'validated',
  fraud_reason TEXT NOT NULL DEFAULT '',
  advertiser_cost_micro INTEGER NOT NULL DEFAULT 0,
  publisher_share_micro INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_clk_validations_pub ON click_validations(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_clk_validations_cmp ON click_validations(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_clk_validations_expires ON click_validations(expires_at_ms);

-- Table: direct_links (Tier 1, 15 cols)
CREATE TABLE IF NOT EXISTS direct_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  website_id TEXT,
  website_name TEXT DEFAULT '',
  destination_url TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'monetized',
  status TEXT NOT NULL DEFAULT 'active',
  total_clicks INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  earnings_micro INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_direct_links_user_id ON direct_links(user_id);
CREATE INDEX IF NOT EXISTS idx_direct_links_website_id ON direct_links(website_id);
CREATE INDEX IF NOT EXISTS idx_direct_links_status ON direct_links(status);

-- Table: fraud_events (Tier 1, 20 cols)
CREATE TABLE IF NOT EXISTS fraud_events (
  id TEXT PRIMARY KEY,
  validation_id TEXT REFERENCES traffic_validations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  signal_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  risk_score INTEGER NOT NULL DEFAULT 0,
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  traffic_source TEXT NOT NULL DEFAULT 'ad_unit',
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'ID',
  action_taken TEXT NOT NULL DEFAULT 'flagged',
  reason TEXT NOT NULL DEFAULT '',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  review_status TEXT NOT NULL DEFAULT 'open',
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fraud_events_created ON fraud_events(created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_events_pub ON fraud_events(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_events_cmp ON fraud_events(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_events_signal ON fraud_events(signal_type, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_events_expires ON fraud_events(expires_at_ms);

-- Table: identity_verifications (Tier 1, 20 cols)
CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  username TEXT DEFAULT '',
  email TEXT DEFAULT '',
  nik TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  birth_date TEXT DEFAULT '',
  address TEXT DEFAULT '',
  ktp_image_url TEXT DEFAULT '',
  selfie_image_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_type TEXT DEFAULT 'system',
  reviewed_by_id TEXT DEFAULT '',
  review_note TEXT DEFAULT '',
  system_score INTEGER,
  system_detected_summary TEXT DEFAULT '',
  face_matched INTEGER DEFAULT 0 CHECK (face_matched IN (0, 1)),
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_user_id ON identity_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_status ON identity_verifications(status);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_created_at ON identity_verifications(created_at_ms DESC);

-- Table: impression_validations (Tier 1, 21 cols)
CREATE TABLE IF NOT EXISTS impression_validations (
  id TEXT PRIMARY KEY,
  validation_id TEXT REFERENCES traffic_validations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  publisher_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  ad_format TEXT NOT NULL DEFAULT 'display_banner',
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  view_ms INTEGER NOT NULL DEFAULT 0,
  viewport_visible INTEGER NOT NULL DEFAULT 1 CHECK (viewport_visible IN (0, 1)),
  risk_score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'validated',
  fraud_reason TEXT NOT NULL DEFAULT '',
  advertiser_cost_micro INTEGER NOT NULL DEFAULT 0,
  publisher_share_micro INTEGER NOT NULL DEFAULT 0,
  is_fallback_ad INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback_ad IN (0, 1)),
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_imp_validations_pub ON impression_validations(publisher_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_imp_validations_cmp ON impression_validations(campaign_id, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_imp_validations_expires ON impression_validations(expires_at_ms);

-- Table: live_chat_messages (Tier 1, 10 cols)
CREATE TABLE IF NOT EXISTS live_chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES live_chat_sessions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_role TEXT NOT NULL DEFAULT 'user',
  message TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  read_by_admin INTEGER NOT NULL DEFAULT 0 CHECK (read_by_admin IN (0, 1)),
  read_by_user INTEGER NOT NULL DEFAULT 0 CHECK (read_by_user IN (0, 1)),
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session ON live_chat_messages(session_id, created_at_ms ASC);

-- Table: revenue_validations (Tier 1, 25 cols)
CREATE TABLE IF NOT EXISTS revenue_validations (
  id TEXT PRIMARY KEY,
  validation_id TEXT REFERENCES traffic_validations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  publisher_id TEXT NOT NULL DEFAULT '',
  advertiser_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  ad_unit_id TEXT NOT NULL DEFAULT '',
  link_id TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'ad_impression',
  gross_advertiser_micro INTEGER NOT NULL DEFAULT 0 CHECK (gross_advertiser_micro BETWEEN 0 AND 1000000000000000),
  publisher_amount_micro INTEGER NOT NULL DEFAULT 0 CHECK (publisher_amount_micro BETWEEN 0 AND 1000000000000000),
  platform_fee_micro INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_micro BETWEEN 0 AND 1000000000000000),
  risk_score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending_validation',
  reason TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  released_at_ms INTEGER,
  reversed_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  reconciliation_id TEXT DEFAULT '',
  settlement_batch_id TEXT DEFAULT '',
  hourly_dedup_key TEXT DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_revenue_validations_pub_status ON revenue_validations(publisher_id, status, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_revenue_validations_adv_cmp ON revenue_validations(advertiser_id, campaign_id, status, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_revenue_validations_reconciliation ON revenue_validations(reconciliation_id) WHERE reconciliation_id <> '';
CREATE INDEX IF NOT EXISTS idx_revenue_validations_batch ON revenue_validations(settlement_batch_id) WHERE settlement_batch_id <> '';

-- Table: short_links (Tier 1, 19 cols)
CREATE TABLE IF NOT EXISTS short_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  original_url TEXT NOT NULL,
  title TEXT DEFAULT '',
  redirect_mode TEXT NOT NULL DEFAULT 'monetized',
  status TEXT NOT NULL DEFAULT 'active',
  security_status TEXT NOT NULL DEFAULT 'safe',
  has_password INTEGER NOT NULL DEFAULT 0 CHECK (has_password IN (0, 1)),
  password_hash TEXT,
  total_clicks INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  earnings_micro INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER,
  country_rules TEXT,
  device_rules TEXT,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_short_links_user_id ON short_links(user_id);
CREATE INDEX IF NOT EXISTS idx_short_links_status ON short_links(status);
CREATE INDEX IF NOT EXISTS idx_short_links_created_at ON short_links(created_at_ms DESC);

-- Table: support_chat_messages (Tier 1, 10 cols)
CREATE TABLE IF NOT EXISTS support_chat_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  sender_id TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  sender_role TEXT NOT NULL DEFAULT 'user',
  message TEXT NOT NULL DEFAULT '',
  is_internal_note INTEGER NOT NULL DEFAULT 0 CHECK (is_internal_note IN (0, 1)),
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  attachments_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_support_chat_ticket_id ON support_chat_messages(ticket_id, created_at_ms ASC);

-- Table: traffic_risk_assessments (Tier 1, 15 cols)
CREATE TABLE IF NOT EXISTS traffic_risk_assessments (
  id TEXT PRIMARY KEY,
  validation_id TEXT NOT NULL REFERENCES traffic_validations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_category TEXT NOT NULL DEFAULT 'valid',
  matched_signals TEXT NOT NULL DEFAULT '[]',
  corroborated_signals INTEGER NOT NULL DEFAULT 0,
  vpn_or_proxy_flag INTEGER NOT NULL DEFAULT 0 CHECK (vpn_or_proxy_flag IN (0, 1)),
  datacenter_flag INTEGER NOT NULL DEFAULT 0 CHECK (datacenter_flag IN (0, 1)),
  headless_flag INTEGER NOT NULL DEFAULT 0 CHECK (headless_flag IN (0, 1)),
  bot_flag INTEGER NOT NULL DEFAULT 0 CHECK (bot_flag IN (0, 1)),
  throttled_unit INTEGER NOT NULL DEFAULT 0 CHECK (throttled_unit IN (0, 1)),
  session_id TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  expires_at_ms INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_val ON traffic_risk_assessments(validation_id);
CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_cat ON traffic_risk_assessments(risk_category, created_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_risk_assessments_expires ON traffic_risk_assessments(expires_at_ms);

-- Table: websites (Tier 1, 15 cols)
CREATE TABLE IF NOT EXISTS websites (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  name TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT DEFAULT '',
  verification_method TEXT NOT NULL DEFAULT 'meta',
  verification_token TEXT DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  rejection_reason TEXT DEFAULT '',
  tracking_enabled INTEGER NOT NULL DEFAULT 1 CHECK (tracking_enabled IN (0, 1)),
  webhook_url TEXT DEFAULT '',
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_websites_user_id ON websites(user_id);
CREATE INDEX IF NOT EXISTS idx_websites_domain ON websites(LOWER(domain));
CREATE INDEX IF NOT EXISTS idx_websites_status ON websites(verification_status);

-- Table: withdrawals (Tier 1, 17 cols)
CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  amount_micro INTEGER NOT NULL,
  amount_idr_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_idr_minor BETWEEN 0 AND 1000000000000000),
  method TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  balance_returned INTEGER NOT NULL DEFAULT 0 CHECK (balance_returned IN (0, 1)),
  receipt_url TEXT DEFAULT '',
  admin_note TEXT DEFAULT '',
  processed_by TEXT DEFAULT '',
  kyc_verification_id TEXT,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL UNIQUE REFERENCES tx_idempotency_registry(idempotency_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_id ON withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);
CREATE INDEX IF NOT EXISTS idx_withdrawals_created_at ON withdrawals(created_at_ms DESC);

-- Table: account_appeals (Tier 2, 17 cols)
CREATE TABLE IF NOT EXISTS account_appeals (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  sanction_id TEXT NOT NULL REFERENCES account_sanctions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  subject TEXT NOT NULL,
  appeal_reason TEXT NOT NULL,
  evidence_urls TEXT NOT NULL DEFAULT '[]',
  appeal_status TEXT NOT NULL DEFAULT 'pending',
  needs_more_info INTEGER NOT NULL DEFAULT 0 CHECK (needs_more_info IN (0, 1)),
  info_request_message TEXT DEFAULT '',
  publisher_reply TEXT DEFAULT '',
  publisher_reply_at_ms INTEGER,
  admin_notes TEXT DEFAULT '',
  reviewed_by TEXT DEFAULT '',
  submitted_at_ms INTEGER NOT NULL DEFAULT 0,
  reviewed_at_ms INTEGER,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_account_appeals_user ON account_appeals(user_id, submitted_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_account_appeals_status ON account_appeals(appeal_status, submitted_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_account_appeals_sanction ON account_appeals(sanction_id, appeal_status);

-- Table: ad_units (Tier 2, 34 cols)
CREATE TABLE IF NOT EXISTS ad_units (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT ON UPDATE RESTRICT,
  website_id TEXT REFERENCES websites(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  website_name TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'display_banner',
  size TEXT NOT NULL DEFAULT 'responsive',
  category TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  embed_token TEXT UNIQUE,
  code_version INTEGER NOT NULL DEFAULT 1,
  impressions INTEGER NOT NULL DEFAULT 0,
  valid_impressions INTEGER NOT NULL DEFAULT 0,
  invalid_impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  invalid_clicks INTEGER NOT NULL DEFAULT 0,
  fill_rate_pct INTEGER NOT NULL DEFAULT 100,
  earnings_micro INTEGER NOT NULL DEFAULT 0,
  extra_data TEXT NOT NULL DEFAULT '{}',
  created_at_ms INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'approved',
  requests_count INTEGER NOT NULL DEFAULT 0,
  served_count INTEGER NOT NULL DEFAULT 0,
  rendered_count INTEGER NOT NULL DEFAULT 0,
  viewable_impressions INTEGER NOT NULL DEFAULT 0,
  pageviews_count INTEGER NOT NULL DEFAULT 0,
  video_starts INTEGER NOT NULL DEFAULT 0,
  video_completions INTEGER NOT NULL DEFAULT 0,
  video_skips INTEGER NOT NULL DEFAULT 0,
  interstitial_closes INTEGER NOT NULL DEFAULT 0,
  native_engagements INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ad_units_user_id ON ad_units(user_id);
CREATE INDEX IF NOT EXISTS idx_ad_units_website_id ON ad_units(website_id);
CREATE INDEX IF NOT EXISTS idx_ad_units_status ON ad_units(status);

-- Table: account_appeal_history (Tier 3, 9 cols)
CREATE TABLE IF NOT EXISTS account_appeal_history (
  id TEXT PRIMARY KEY,
  appeal_id TEXT NOT NULL REFERENCES account_appeals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  action TEXT NOT NULL,
  from_status TEXT DEFAULT '',
  to_status TEXT DEFAULT '',
  note TEXT DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT 'system',
  created_at_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_account_appeal_history_appeal ON account_appeal_history(appeal_id, created_at_ms ASC);

CREATE TABLE IF NOT EXISTS opening_user_baselines (
  uid                           TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE RESTRICT,
  opening_available_micro       INTEGER NOT NULL CHECK (opening_available_micro BETWEEN 0 AND 1000000000000000),
  opening_pending_wd_micro      INTEGER NOT NULL CHECK (opening_pending_wd_micro BETWEEN 0 AND 1000000000000000),
  opening_escrow_micro          INTEGER NOT NULL CHECK (opening_escrow_micro BETWEEN 0 AND 1000000000000000),
  opening_rv_pending_micro      INTEGER NOT NULL CHECK (opening_rv_pending_micro BETWEEN 0 AND 1000000000000000),
  opening_unlinked_escrow_micro INTEGER NOT NULL,
  opening_adv_cash_micro        INTEGER NOT NULL CHECK (opening_adv_cash_micro BETWEEN 0 AND 1000000000000000),
  opening_adv_promo_micro       INTEGER NOT NULL CHECK (opening_adv_promo_micro BETWEEN 0 AND 1000000000000000),
  cutover_at_ms                 INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS escrow_journal (
  id                    TEXT PRIMARY KEY,
  idempotency_key       TEXT NOT NULL UNIQUE,
  user_id               TEXT NOT NULL REFERENCES users(uid) ON DELETE RESTRICT,
  source_bucket         TEXT NOT NULL CHECK (source_bucket IN (
    'rv_hold', 'rv_release', 'rv_reject', 'rv_fraud_reject', 'rv_admin_release',
    'rv_appeal_release', 'rv_appeal_partial_release',
    'appeal_unlinked_release', 'antifraud_hold', 'antifraud_release', 'admin_escrow_adjustment'
  )),
  delta_micro           INTEGER NOT NULL,
  escrow_after_micro    INTEGER NOT NULL CHECK (escrow_after_micro BETWEEN 0 AND 1000000000000000),
  revenue_validation_id TEXT REFERENCES revenue_validations(id) ON DELETE RESTRICT,
  reference_id          TEXT NOT NULL,
  created_at_ms         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_escrow_journal_uid ON escrow_journal(user_id, created_at_ms);

CREATE TABLE IF NOT EXISTS batch_campaign_deltas (
  batch_id           TEXT NOT NULL REFERENCES revenue_settlement_batches(id) ON DELETE RESTRICT,
  campaign_id        TEXT NOT NULL REFERENCES ad_campaigns(id) ON DELETE RESTRICT,
  delta_spent_micro  INTEGER NOT NULL DEFAULT 0 CHECK (delta_spent_micro >= 0),
  PRIMARY KEY (batch_id, campaign_id)
);
CREATE INDEX IF NOT EXISTS idx_rv_settle_scan ON revenue_validations(status, created_at_ms, id);
