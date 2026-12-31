-- Shortlinku D1 ANALYTICS Security, Fence & CDC Triggers

CREATE TRIGGER IF NOT EXISTS trg_protect_fence_bi BEFORE INSERT ON db_writer_fence
BEGIN
  SELECT RAISE(ABORT, 'ERR_FENCE_SINGLETON_LOCKED') WHERE NEW.id <> 1 OR EXISTS (SELECT 1 FROM db_writer_fence WHERE id = 1);
END;
CREATE TRIGGER IF NOT EXISTS trg_protect_fence_bd BEFORE DELETE ON db_writer_fence
BEGIN
  SELECT RAISE(ABORT, 'ERR_FENCE_CANNOT_DELETE');
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_retention_bd BEFORE DELETE ON cdc_change_journal
BEGIN
  SELECT RAISE(ABORT, 'ERR_CDC_RETENTION_LOCKED')
  WHERE COALESCE((SELECT rollback_window_closed FROM cdc_retention_state WHERE id = 1), 0) = 0
     OR OLD.journal_seq > COALESCE((SELECT safe_purge_watermark FROM cdc_retention_state WHERE id = 1), 0);
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_link_clicks_bi BEFORE INSERT ON link_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_link_clicks_bu BEFORE UPDATE ON link_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_link_clicks_bd BEFORE DELETE ON link_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_link_clicks_ai AFTER INSERT ON link_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('link_clicks', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'link_id', NEW.link_id, 'link_type', NEW.link_type, 'owner_id', NEW.owner_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'browser', NEW.browser, 'os', NEW.os, 'referrer', NEW.referrer, 'is_valid', NEW.is_valid, 'is_bot', NEW.is_bot, 'fraud_reason', NEW.fraud_reason, 'cpm_rate_micro', NEW.cpm_rate_micro, 'earned_amount_micro', NEW.earned_amount_micro, 'credited', NEW.credited, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_link_clicks_au AFTER UPDATE ON link_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('link_clicks', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'link_id', NEW.link_id, 'link_type', NEW.link_type, 'owner_id', NEW.owner_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'browser', NEW.browser, 'os', NEW.os, 'referrer', NEW.referrer, 'is_valid', NEW.is_valid, 'is_bot', NEW.is_bot, 'fraud_reason', NEW.fraud_reason, 'cpm_rate_micro', NEW.cpm_rate_micro, 'earned_amount_micro', NEW.earned_amount_micro, 'credited', NEW.credited, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_link_clicks_ad AFTER DELETE ON link_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('link_clicks', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'link_id', OLD.link_id, 'link_type', OLD.link_type, 'owner_id', OLD.owner_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'browser', OLD.browser, 'os', OLD.os, 'referrer', OLD.referrer, 'is_valid', OLD.is_valid, 'is_bot', OLD.is_bot, 'fraud_reason', OLD.fraud_reason, 'cpm_rate_micro', OLD.cpm_rate_micro, 'earned_amount_micro', OLD.earned_amount_micro, 'credited', OLD.credited, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_logs_bi BEFORE INSERT ON email_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_logs_bu BEFORE UPDATE ON email_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_logs_bd BEFORE DELETE ON email_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_logs_ai AFTER INSERT ON email_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'template_type', NEW.template_type, 'recipient', NEW.recipient, 'subject', NEW.subject, 'status', NEW.status, 'data', NEW.data, 'timestamp_ms', NEW.timestamp_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_logs_au AFTER UPDATE ON email_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'template_type', NEW.template_type, 'recipient', NEW.recipient, 'subject', NEW.subject, 'status', NEW.status, 'data', NEW.data, 'timestamp_ms', NEW.timestamp_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_logs_ad AFTER DELETE ON email_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'template_type', OLD.template_type, 'recipient', OLD.recipient, 'subject', OLD.subject, 'status', OLD.status, 'data', OLD.data, 'timestamp_ms', OLD.timestamp_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_impressions_bi BEFORE INSERT ON ad_impressions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_impressions_bu BEFORE UPDATE ON ad_impressions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_impressions_bd BEFORE DELETE ON ad_impressions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_impressions_ai AFTER INSERT ON ad_impressions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_impressions', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'source_type', NEW.source_type, 'slot_position', NEW.slot_position, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'view_ms', NEW.view_ms, 'is_valid', NEW.is_valid, 'fraud_reason', NEW.fraud_reason, 'pricing_model', NEW.pricing_model, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'pub_share_micro', NEW.pub_share_micro, 'platform_profit_micro', NEW.platform_profit_micro, 'hourly_dedup_key', NEW.hourly_dedup_key, 'created_at_ms', NEW.created_at_ms, 'validation_status', NEW.validation_status, 'revenue_validation_id', NEW.revenue_validation_id, 'reconciliation_id', NEW.reconciliation_id, 'reconciliation_batch_id', NEW.reconciliation_batch_id, 'render_stage', NEW.render_stage, 'risk_score', NEW.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_impressions_au AFTER UPDATE ON ad_impressions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_impressions', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'source_type', NEW.source_type, 'slot_position', NEW.slot_position, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'view_ms', NEW.view_ms, 'is_valid', NEW.is_valid, 'fraud_reason', NEW.fraud_reason, 'pricing_model', NEW.pricing_model, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'pub_share_micro', NEW.pub_share_micro, 'platform_profit_micro', NEW.platform_profit_micro, 'hourly_dedup_key', NEW.hourly_dedup_key, 'created_at_ms', NEW.created_at_ms, 'validation_status', NEW.validation_status, 'revenue_validation_id', NEW.revenue_validation_id, 'reconciliation_id', NEW.reconciliation_id, 'reconciliation_batch_id', NEW.reconciliation_batch_id, 'render_stage', NEW.render_stage, 'risk_score', NEW.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_impressions_ad AFTER DELETE ON ad_impressions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_impressions', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'idempotency_key', OLD.idempotency_key, 'source_type', OLD.source_type, 'slot_position', OLD.slot_position, 'unit_id', OLD.unit_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'publisher_id', OLD.publisher_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'view_ms', OLD.view_ms, 'is_valid', OLD.is_valid, 'fraud_reason', OLD.fraud_reason, 'pricing_model', OLD.pricing_model, 'advertiser_cost_micro', OLD.advertiser_cost_micro, 'pub_share_micro', OLD.pub_share_micro, 'platform_profit_micro', OLD.platform_profit_micro, 'hourly_dedup_key', OLD.hourly_dedup_key, 'created_at_ms', OLD.created_at_ms, 'validation_status', OLD.validation_status, 'revenue_validation_id', OLD.revenue_validation_id, 'reconciliation_id', OLD.reconciliation_id, 'reconciliation_batch_id', OLD.reconciliation_batch_id, 'render_stage', OLD.render_stage, 'risk_score', OLD.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_clicks_bi BEFORE INSERT ON ad_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_clicks_bu BEFORE UPDATE ON ad_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_clicks_bd BEFORE DELETE ON ad_clicks
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_clicks_ai AFTER INSERT ON ad_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_clicks', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'source_type', NEW.source_type, 'slot_position', NEW.slot_position, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'is_valid', NEW.is_valid, 'fraud_reason', NEW.fraud_reason, 'pricing_model', NEW.pricing_model, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'pub_share_micro', NEW.pub_share_micro, 'platform_profit_micro', NEW.platform_profit_micro, 'hourly_dedup_key', NEW.hourly_dedup_key, 'created_at_ms', NEW.created_at_ms, 'validation_status', NEW.validation_status, 'revenue_validation_id', NEW.revenue_validation_id, 'reconciliation_id', NEW.reconciliation_id, 'reconciliation_batch_id', NEW.reconciliation_batch_id, 'render_stage', NEW.render_stage, 'risk_score', NEW.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_clicks_au AFTER UPDATE ON ad_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_clicks', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'source_type', NEW.source_type, 'slot_position', NEW.slot_position, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'is_valid', NEW.is_valid, 'fraud_reason', NEW.fraud_reason, 'pricing_model', NEW.pricing_model, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'pub_share_micro', NEW.pub_share_micro, 'platform_profit_micro', NEW.platform_profit_micro, 'hourly_dedup_key', NEW.hourly_dedup_key, 'created_at_ms', NEW.created_at_ms, 'validation_status', NEW.validation_status, 'revenue_validation_id', NEW.revenue_validation_id, 'reconciliation_id', NEW.reconciliation_id, 'reconciliation_batch_id', NEW.reconciliation_batch_id, 'render_stage', NEW.render_stage, 'risk_score', NEW.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_clicks_ad AFTER DELETE ON ad_clicks
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_clicks', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'idempotency_key', OLD.idempotency_key, 'source_type', OLD.source_type, 'slot_position', OLD.slot_position, 'unit_id', OLD.unit_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'publisher_id', OLD.publisher_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'is_valid', OLD.is_valid, 'fraud_reason', OLD.fraud_reason, 'pricing_model', OLD.pricing_model, 'advertiser_cost_micro', OLD.advertiser_cost_micro, 'pub_share_micro', OLD.pub_share_micro, 'platform_profit_micro', OLD.platform_profit_micro, 'hourly_dedup_key', OLD.hourly_dedup_key, 'created_at_ms', OLD.created_at_ms, 'validation_status', OLD.validation_status, 'revenue_validation_id', OLD.revenue_validation_id, 'reconciliation_id', OLD.reconciliation_id, 'reconciliation_batch_id', OLD.reconciliation_batch_id, 'render_stage', OLD.render_stage, 'risk_score', OLD.risk_score), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_sessions_bi BEFORE INSERT ON direct_link_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_sessions_bu BEFORE UPDATE ON direct_link_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_sessions_bd BEFORE DELETE ON direct_link_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_server_logs_bi BEFORE INSERT ON ad_server_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_server_logs_bu BEFORE UPDATE ON ad_server_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_server_logs_bd BEFORE DELETE ON ad_server_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_server_logs_ai AFTER INSERT ON ad_server_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_server_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'source_type', NEW.source_type, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'campaign_id', NEW.campaign_id, 'decision', NEW.decision, 'reason', NEW.reason, 'diagnostics_json', NEW.diagnostics_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_server_logs_au AFTER UPDATE ON ad_server_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_server_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'source_type', NEW.source_type, 'unit_id', NEW.unit_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'campaign_id', NEW.campaign_id, 'decision', NEW.decision, 'reason', NEW.reason, 'diagnostics_json', NEW.diagnostics_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_server_logs_ad AFTER DELETE ON ad_server_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_server_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'source_type', OLD.source_type, 'unit_id', OLD.unit_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'campaign_id', OLD.campaign_id, 'decision', OLD.decision, 'reason', OLD.reason, 'diagnostics_json', OLD.diagnostics_json, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_auth_security_logs_bi BEFORE INSERT ON auth_security_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_auth_security_logs_bu BEFORE UPDATE ON auth_security_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_auth_security_logs_bd BEFORE DELETE ON auth_security_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_auth_security_logs_ai AFTER INSERT ON auth_security_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('auth_security_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'username', NEW.username, 'email', NEW.email, 'role', NEW.role, 'event_type', NEW.event_type, 'method', NEW.method, 'status', NEW.status, 'ip_masked', NEW.ip_masked, 'device_info', NEW.device_info, 'details', NEW.details, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_auth_security_logs_au AFTER UPDATE ON auth_security_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('auth_security_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'username', NEW.username, 'email', NEW.email, 'role', NEW.role, 'event_type', NEW.event_type, 'method', NEW.method, 'status', NEW.status, 'ip_masked', NEW.ip_masked, 'device_info', NEW.device_info, 'details', NEW.details, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_auth_security_logs_ad AFTER DELETE ON auth_security_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('auth_security_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'username', OLD.username, 'email', OLD.email, 'role', OLD.role, 'event_type', OLD.event_type, 'method', OLD.method, 'status', OLD.status, 'ip_masked', OLD.ip_masked, 'device_info', OLD.device_info, 'details', OLD.details, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pageviews_bi BEFORE INSERT ON ad_pageviews
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pageviews_bu BEFORE UPDATE ON ad_pageviews
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pageviews_bd BEFORE DELETE ON ad_pageviews
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pageviews_ai AFTER INSERT ON ad_pageviews
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pageviews', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'ad_unit_id', NEW.ad_unit_id, 'page_url', NEW.page_url, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'is_valid', NEW.is_valid, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pageviews_au AFTER UPDATE ON ad_pageviews
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pageviews', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'ad_unit_id', NEW.ad_unit_id, 'page_url', NEW.page_url, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'is_valid', NEW.is_valid, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pageviews_ad AFTER DELETE ON ad_pageviews
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pageviews', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'idempotency_key', OLD.idempotency_key, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'ad_unit_id', OLD.ad_unit_id, 'page_url', OLD.page_url, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'is_valid', OLD.is_valid, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_video_ad_events_bi BEFORE INSERT ON video_ad_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_video_ad_events_bu BEFORE UPDATE ON video_ad_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_video_ad_events_bd BEFORE DELETE ON video_ad_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_video_ad_events_ai AFTER INSERT ON video_ad_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('video_ad_events', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'event_type', NEW.event_type, 'video_orientation', NEW.video_orientation, 'playback_sec', NEW.playback_sec, 'duration_sec', NEW.duration_sec, 'muted', NEW.muted, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'metadata_json', NEW.metadata_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_video_ad_events_au AFTER UPDATE ON video_ad_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('video_ad_events', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'event_type', NEW.event_type, 'video_orientation', NEW.video_orientation, 'playback_sec', NEW.playback_sec, 'duration_sec', NEW.duration_sec, 'muted', NEW.muted, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'metadata_json', NEW.metadata_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_video_ad_events_ad AFTER DELETE ON video_ad_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('video_ad_events', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'idempotency_key', OLD.idempotency_key, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'ad_unit_id', OLD.ad_unit_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'event_type', OLD.event_type, 'video_orientation', OLD.video_orientation, 'playback_sec', OLD.playback_sec, 'duration_sec', OLD.duration_sec, 'muted', OLD.muted, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'metadata_json', OLD.metadata_json, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pipeline_logs_bi BEFORE INSERT ON ad_pipeline_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pipeline_logs_bu BEFORE UPDATE ON ad_pipeline_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_pipeline_logs_bd BEFORE DELETE ON ad_pipeline_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pipeline_logs_ai AFTER INSERT ON ad_pipeline_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pipeline_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'stage', NEW.stage, 'status', NEW.status, 'event_type', NEW.event_type, 'unit_id', NEW.unit_id, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'request_id', NEW.request_id, 'idempotency_key', NEW.idempotency_key, 'risk_score', NEW.risk_score, 'amount_micro', NEW.amount_micro, 'message', NEW.message, 'payload_json', NEW.payload_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pipeline_logs_au AFTER UPDATE ON ad_pipeline_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pipeline_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'stage', NEW.stage, 'status', NEW.status, 'event_type', NEW.event_type, 'unit_id', NEW.unit_id, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'website_domain', NEW.website_domain, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'request_id', NEW.request_id, 'idempotency_key', NEW.idempotency_key, 'risk_score', NEW.risk_score, 'amount_micro', NEW.amount_micro, 'message', NEW.message, 'payload_json', NEW.payload_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_pipeline_logs_ad AFTER DELETE ON ad_pipeline_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_pipeline_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'stage', OLD.stage, 'status', OLD.status, 'event_type', OLD.event_type, 'unit_id', OLD.unit_id, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'website_domain', OLD.website_domain, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'request_id', OLD.request_id, 'idempotency_key', OLD.idempotency_key, 'risk_score', OLD.risk_score, 'amount_micro', OLD.amount_micro, 'message', OLD.message, 'payload_json', OLD.payload_json, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
