-- Shortlinku D1 CORE Security, Fence & CDC Triggers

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

CREATE TRIGGER IF NOT EXISTS trg_batch_complete_requires_guard
BEFORE UPDATE ON revenue_settlement_batches
WHEN NEW.status = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'ERR_BATCH_NOT_RUNNING_OR_REOPENED') WHERE OLD.status <> 'running';
  SELECT RAISE(ABORT, 'ERR_BATCH_MISSING_STABLE_KEY')
  WHERE NEW.finalize_idempotency_key IS NULL
     OR NEW.finalize_idempotency_key <> ('batch_close:' || NEW.id || ':v' || NEW.finalize_attempt_seq);
  SELECT RAISE(ABORT, 'ERR_BATCH_MISSING_COMMITTED_REGISTRY')
  WHERE NOT EXISTS (
    SELECT 1 FROM tx_idempotency_registry r
    WHERE r.idempotency_key = NEW.finalize_idempotency_key
      AND r.tx_type = 'settlement_close'
      AND r.status = 'committed'
      AND r.precondition_ok = 1
      AND r.reference_id = NEW.id
      AND r.actor_uid = NEW.owner_run_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_payload_requires_valid_commit
BEFORE INSERT ON tx_idempotency_payloads
BEGIN
  SELECT RAISE(ABORT, 'ERR_PAYLOAD_WITHOUT_REGISTRY')
  WHERE NOT EXISTS (
    SELECT 1 FROM tx_idempotency_registry r
    WHERE r.idempotency_key = NEW.idempotency_key AND r.status = 'committed'
  );
  SELECT RAISE(ABORT, 'ERR_SETTLEMENT_PAYLOAD_WITHOUT_COMPLETED_BATCH')
  WHERE EXISTS (
    SELECT 1 FROM tx_idempotency_registry r
    WHERE r.idempotency_key = NEW.idempotency_key AND r.tx_type = 'settlement_close'
  ) AND NOT EXISTS (
    SELECT 1 FROM revenue_settlement_batches b
    WHERE b.finalize_idempotency_key = NEW.idempotency_key AND b.status = 'completed'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_escrow_journal_no_upd BEFORE UPDATE ON escrow_journal
BEGIN SELECT RAISE(ABORT, 'ERR_ESCROW_JOURNAL_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS trg_escrow_journal_no_del BEFORE DELETE ON escrow_journal
BEGIN SELECT RAISE(ABORT, 'ERR_ESCROW_JOURNAL_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS trg_users_escrow_requires_journal
AFTER UPDATE OF escrow_balance_micro ON users
WHEN NEW.escrow_balance_micro <> OLD.escrow_balance_micro
BEGIN
  SELECT RAISE(ABORT, 'ERR_ESCROW_MUTATION_WITHOUT_JOURNAL')
  WHERE NOT EXISTS (
    SELECT 1 FROM escrow_journal ej
    WHERE ej.user_id = NEW.uid
      AND ej.delta_micro = (NEW.escrow_balance_micro - OLD.escrow_balance_micro)
      AND ej.escrow_after_micro = NEW.escrow_balance_micro
      AND ej.created_at_ms = NEW.updated_at_ms
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_users_bi BEFORE INSERT ON users
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_users_bu BEFORE UPDATE ON users
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_users_bd BEFORE DELETE ON users
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_users_ai AFTER INSERT ON users
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('users', 'INSERT', json_object('uid', NEW.uid), json_object('__cdc_v', 2, '__chunks', json_array(json_object('uid', NEW.uid, 'username', NEW.username, 'email', NEW.email, 'full_name', NEW.full_name, 'role', NEW.role, 'admin_sub_role', NEW.admin_sub_role, 'active_workspace', NEW.active_workspace, 'status', NEW.status, 'available_balance_micro', NEW.available_balance_micro, 'pending_balance_micro', NEW.pending_balance_micro, 'total_paid_micro', NEW.total_paid_micro, 'total_earnings_micro', NEW.total_earnings_micro, 'advertiser_balance_micro', NEW.advertiser_balance_micro, 'promo_credit_balance_micro', NEW.promo_credit_balance_micro, 'referral_code', NEW.referral_code, 'referred_by', NEW.referred_by, 'country', NEW.country, 'phone', NEW.phone, 'avatar_url', NEW.avatar_url, 'custom_cpm_override_micro', NEW.custom_cpm_override_micro, 'identity_verified', NEW.identity_verified, 'identity_verification_status', NEW.identity_verification_status, 'identity_verified_at_ms', NEW.identity_verified_at_ms, 'identity_verification_id', NEW.identity_verification_id, 'identity_reviewed_by_type', NEW.identity_reviewed_by_type), json_object('identity_rejection_reason', NEW.identity_rejection_reason, 'email_verified', NEW.email_verified, 'deletion_status', NEW.deletion_status, 'violation_count', NEW.violation_count, 'suspend_days', NEW.suspend_days, 'suspended_until_ms', NEW.suspended_until_ms, 'ban_type', NEW.ban_type, 'moderation_reason', NEW.moderation_reason, 'session_epoch', NEW.session_epoch, 'low_balance_threshold_micro', NEW.low_balance_threshold_micro, 'low_balance_alert_enabled', NEW.low_balance_alert_enabled, 'premium_plan_id', NEW.premium_plan_id, 'premium_expires_at_ms', NEW.premium_expires_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'email_verified_at_ms', NEW.email_verified_at_ms, 'account_status', NEW.account_status, 'deletion_requested_at_ms', NEW.deletion_requested_at_ms, 'deletion_scheduled_at_ms', NEW.deletion_scheduled_at_ms, 'deactivated_at_ms', NEW.deactivated_at_ms, 'reactivated_at_ms', NEW.reactivated_at_ms, 'deletion_cancelled_at_ms', NEW.deletion_cancelled_at_ms, 'deleted_at_ms', NEW.deleted_at_ms, 'profile_completed', NEW.profile_completed), json_object('profile_completed_at_ms', NEW.profile_completed_at_ms, 'auth_provider', NEW.auth_provider, 'oauth_provider', NEW.oauth_provider, 'escrow_balance_micro', NEW.escrow_balance_micro))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_users_au AFTER UPDATE ON users
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('users', 'UPDATE', json_object('uid', NEW.uid), json_object('__cdc_v', 2, '__chunks', json_array(json_object('uid', NEW.uid, 'username', NEW.username, 'email', NEW.email, 'full_name', NEW.full_name, 'role', NEW.role, 'admin_sub_role', NEW.admin_sub_role, 'active_workspace', NEW.active_workspace, 'status', NEW.status, 'available_balance_micro', NEW.available_balance_micro, 'pending_balance_micro', NEW.pending_balance_micro, 'total_paid_micro', NEW.total_paid_micro, 'total_earnings_micro', NEW.total_earnings_micro, 'advertiser_balance_micro', NEW.advertiser_balance_micro, 'promo_credit_balance_micro', NEW.promo_credit_balance_micro, 'referral_code', NEW.referral_code, 'referred_by', NEW.referred_by, 'country', NEW.country, 'phone', NEW.phone, 'avatar_url', NEW.avatar_url, 'custom_cpm_override_micro', NEW.custom_cpm_override_micro, 'identity_verified', NEW.identity_verified, 'identity_verification_status', NEW.identity_verification_status, 'identity_verified_at_ms', NEW.identity_verified_at_ms, 'identity_verification_id', NEW.identity_verification_id, 'identity_reviewed_by_type', NEW.identity_reviewed_by_type), json_object('identity_rejection_reason', NEW.identity_rejection_reason, 'email_verified', NEW.email_verified, 'deletion_status', NEW.deletion_status, 'violation_count', NEW.violation_count, 'suspend_days', NEW.suspend_days, 'suspended_until_ms', NEW.suspended_until_ms, 'ban_type', NEW.ban_type, 'moderation_reason', NEW.moderation_reason, 'session_epoch', NEW.session_epoch, 'low_balance_threshold_micro', NEW.low_balance_threshold_micro, 'low_balance_alert_enabled', NEW.low_balance_alert_enabled, 'premium_plan_id', NEW.premium_plan_id, 'premium_expires_at_ms', NEW.premium_expires_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'email_verified_at_ms', NEW.email_verified_at_ms, 'account_status', NEW.account_status, 'deletion_requested_at_ms', NEW.deletion_requested_at_ms, 'deletion_scheduled_at_ms', NEW.deletion_scheduled_at_ms, 'deactivated_at_ms', NEW.deactivated_at_ms, 'reactivated_at_ms', NEW.reactivated_at_ms, 'deletion_cancelled_at_ms', NEW.deletion_cancelled_at_ms, 'deleted_at_ms', NEW.deleted_at_ms, 'profile_completed', NEW.profile_completed), json_object('profile_completed_at_ms', NEW.profile_completed_at_ms, 'auth_provider', NEW.auth_provider, 'oauth_provider', NEW.oauth_provider, 'escrow_balance_micro', NEW.escrow_balance_micro))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_users_ad AFTER DELETE ON users
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('users', 'DELETE', json_object('uid', OLD.uid), json_object('__cdc_v', 2, '__chunks', json_array(json_object('uid', OLD.uid, 'username', OLD.username, 'email', OLD.email, 'full_name', OLD.full_name, 'role', OLD.role, 'admin_sub_role', OLD.admin_sub_role, 'active_workspace', OLD.active_workspace, 'status', OLD.status, 'available_balance_micro', OLD.available_balance_micro, 'pending_balance_micro', OLD.pending_balance_micro, 'total_paid_micro', OLD.total_paid_micro, 'total_earnings_micro', OLD.total_earnings_micro, 'advertiser_balance_micro', OLD.advertiser_balance_micro, 'promo_credit_balance_micro', OLD.promo_credit_balance_micro, 'referral_code', OLD.referral_code, 'referred_by', OLD.referred_by, 'country', OLD.country, 'phone', OLD.phone, 'avatar_url', OLD.avatar_url, 'custom_cpm_override_micro', OLD.custom_cpm_override_micro, 'identity_verified', OLD.identity_verified, 'identity_verification_status', OLD.identity_verification_status, 'identity_verified_at_ms', OLD.identity_verified_at_ms, 'identity_verification_id', OLD.identity_verification_id, 'identity_reviewed_by_type', OLD.identity_reviewed_by_type), json_object('identity_rejection_reason', OLD.identity_rejection_reason, 'email_verified', OLD.email_verified, 'deletion_status', OLD.deletion_status, 'violation_count', OLD.violation_count, 'suspend_days', OLD.suspend_days, 'suspended_until_ms', OLD.suspended_until_ms, 'ban_type', OLD.ban_type, 'moderation_reason', OLD.moderation_reason, 'session_epoch', OLD.session_epoch, 'low_balance_threshold_micro', OLD.low_balance_threshold_micro, 'low_balance_alert_enabled', OLD.low_balance_alert_enabled, 'premium_plan_id', OLD.premium_plan_id, 'premium_expires_at_ms', OLD.premium_expires_at_ms, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'email_verified_at_ms', OLD.email_verified_at_ms, 'account_status', OLD.account_status, 'deletion_requested_at_ms', OLD.deletion_requested_at_ms, 'deletion_scheduled_at_ms', OLD.deletion_scheduled_at_ms, 'deactivated_at_ms', OLD.deactivated_at_ms, 'reactivated_at_ms', OLD.reactivated_at_ms, 'deletion_cancelled_at_ms', OLD.deletion_cancelled_at_ms, 'deleted_at_ms', OLD.deleted_at_ms, 'profile_completed', OLD.profile_completed), json_object('profile_completed_at_ms', OLD.profile_completed_at_ms, 'auth_provider', OLD.auth_provider, 'oauth_provider', OLD.oauth_provider, 'escrow_balance_micro', OLD.escrow_balance_micro))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_short_links_bi BEFORE INSERT ON short_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_short_links_bu BEFORE UPDATE ON short_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_short_links_bd BEFORE DELETE ON short_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_short_links_ai AFTER INSERT ON short_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('short_links', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'slug', NEW.slug, 'original_url', NEW.original_url, 'title', NEW.title, 'redirect_mode', NEW.redirect_mode, 'status', NEW.status, 'security_status', NEW.security_status, 'has_password', NEW.has_password, 'password_hash', NEW.password_hash, 'total_clicks', NEW.total_clicks, 'valid_clicks', NEW.valid_clicks, 'earnings_micro', NEW.earnings_micro, 'expires_at_ms', NEW.expires_at_ms, 'country_rules', NEW.country_rules, 'device_rules', NEW.device_rules, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_short_links_au AFTER UPDATE ON short_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('short_links', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'slug', NEW.slug, 'original_url', NEW.original_url, 'title', NEW.title, 'redirect_mode', NEW.redirect_mode, 'status', NEW.status, 'security_status', NEW.security_status, 'has_password', NEW.has_password, 'password_hash', NEW.password_hash, 'total_clicks', NEW.total_clicks, 'valid_clicks', NEW.valid_clicks, 'earnings_micro', NEW.earnings_micro, 'expires_at_ms', NEW.expires_at_ms, 'country_rules', NEW.country_rules, 'device_rules', NEW.device_rules, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_short_links_ad AFTER DELETE ON short_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('short_links', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'slug', OLD.slug, 'original_url', OLD.original_url, 'title', OLD.title, 'redirect_mode', OLD.redirect_mode, 'status', OLD.status, 'security_status', OLD.security_status, 'has_password', OLD.has_password, 'password_hash', OLD.password_hash, 'total_clicks', OLD.total_clicks, 'valid_clicks', OLD.valid_clicks, 'earnings_micro', OLD.earnings_micro, 'expires_at_ms', OLD.expires_at_ms, 'country_rules', OLD.country_rules, 'device_rules', OLD.device_rules, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_direct_links_bi BEFORE INSERT ON direct_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_links_bu BEFORE UPDATE ON direct_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_links_bd BEFORE DELETE ON direct_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_links_ai AFTER INSERT ON direct_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_links', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'code', NEW.code, 'website_id', NEW.website_id, 'website_name', NEW.website_name, 'destination_url', NEW.destination_url, 'mode', NEW.mode, 'status', NEW.status, 'total_clicks', NEW.total_clicks, 'valid_clicks', NEW.valid_clicks, 'earnings_micro', NEW.earnings_micro, 'expires_at_ms', NEW.expires_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_links_au AFTER UPDATE ON direct_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_links', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'code', NEW.code, 'website_id', NEW.website_id, 'website_name', NEW.website_name, 'destination_url', NEW.destination_url, 'mode', NEW.mode, 'status', NEW.status, 'total_clicks', NEW.total_clicks, 'valid_clicks', NEW.valid_clicks, 'earnings_micro', NEW.earnings_micro, 'expires_at_ms', NEW.expires_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_links_ad AFTER DELETE ON direct_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_links', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'code', OLD.code, 'website_id', OLD.website_id, 'website_name', OLD.website_name, 'destination_url', OLD.destination_url, 'mode', OLD.mode, 'status', OLD.status, 'total_clicks', OLD.total_clicks, 'valid_clicks', OLD.valid_clicks, 'earnings_micro', OLD.earnings_micro, 'expires_at_ms', OLD.expires_at_ms, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_websites_bi BEFORE INSERT ON websites
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_websites_bu BEFORE UPDATE ON websites
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_websites_bd BEFORE DELETE ON websites
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_websites_ai AFTER INSERT ON websites
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('websites', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'name', NEW.name, 'domain', NEW.domain, 'url', NEW.url, 'category', NEW.category, 'verification_method', NEW.verification_method, 'verification_status', NEW.verification_status, 'rejection_reason', NEW.rejection_reason, 'tracking_enabled', NEW.tracking_enabled, 'webhook_url', NEW.webhook_url, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_websites_au AFTER UPDATE ON websites
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('websites', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'name', NEW.name, 'domain', NEW.domain, 'url', NEW.url, 'category', NEW.category, 'verification_method', NEW.verification_method, 'verification_status', NEW.verification_status, 'rejection_reason', NEW.rejection_reason, 'tracking_enabled', NEW.tracking_enabled, 'webhook_url', NEW.webhook_url, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_websites_ad AFTER DELETE ON websites
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('websites', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'name', OLD.name, 'domain', OLD.domain, 'url', OLD.url, 'category', OLD.category, 'verification_method', OLD.verification_method, 'verification_status', OLD.verification_status, 'rejection_reason', OLD.rejection_reason, 'tracking_enabled', OLD.tracking_enabled, 'webhook_url', OLD.webhook_url, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_units_bi BEFORE INSERT ON ad_units
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_units_bu BEFORE UPDATE ON ad_units
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_units_bd BEFORE DELETE ON ad_units
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_units_ai AFTER INSERT ON ad_units
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_units', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'website_id', NEW.website_id, 'website_name', NEW.website_name, 'website_domain', NEW.website_domain, 'name', NEW.name, 'format', NEW.format, 'size', NEW.size, 'category', NEW.category, 'status', NEW.status, 'code_version', NEW.code_version, 'impressions', NEW.impressions, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'clicks', NEW.clicks, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'fill_rate_pct', NEW.fill_rate_pct, 'earnings_micro', NEW.earnings_micro, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'approval_status', NEW.approval_status, 'requests_count', NEW.requests_count, 'served_count', NEW.served_count, 'rendered_count', NEW.rendered_count, 'viewable_impressions', NEW.viewable_impressions, 'pageviews_count', NEW.pageviews_count, 'video_starts', NEW.video_starts, 'video_completions', NEW.video_completions, 'video_skips', NEW.video_skips, 'interstitial_closes', NEW.interstitial_closes, 'native_engagements', NEW.native_engagements), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_units_au AFTER UPDATE ON ad_units
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_units', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'website_id', NEW.website_id, 'website_name', NEW.website_name, 'website_domain', NEW.website_domain, 'name', NEW.name, 'format', NEW.format, 'size', NEW.size, 'category', NEW.category, 'status', NEW.status, 'code_version', NEW.code_version, 'impressions', NEW.impressions, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'clicks', NEW.clicks, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'fill_rate_pct', NEW.fill_rate_pct, 'earnings_micro', NEW.earnings_micro, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'approval_status', NEW.approval_status, 'requests_count', NEW.requests_count, 'served_count', NEW.served_count, 'rendered_count', NEW.rendered_count, 'viewable_impressions', NEW.viewable_impressions, 'pageviews_count', NEW.pageviews_count, 'video_starts', NEW.video_starts, 'video_completions', NEW.video_completions, 'video_skips', NEW.video_skips, 'interstitial_closes', NEW.interstitial_closes, 'native_engagements', NEW.native_engagements), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_units_ad AFTER DELETE ON ad_units
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_units', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'website_id', OLD.website_id, 'website_name', OLD.website_name, 'website_domain', OLD.website_domain, 'name', OLD.name, 'format', OLD.format, 'size', OLD.size, 'category', OLD.category, 'status', OLD.status, 'code_version', OLD.code_version, 'impressions', OLD.impressions, 'valid_impressions', OLD.valid_impressions, 'invalid_impressions', OLD.invalid_impressions, 'clicks', OLD.clicks, 'valid_clicks', OLD.valid_clicks, 'invalid_clicks', OLD.invalid_clicks, 'fill_rate_pct', OLD.fill_rate_pct, 'earnings_micro', OLD.earnings_micro, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'approval_status', OLD.approval_status, 'requests_count', OLD.requests_count, 'served_count', OLD.served_count, 'rendered_count', OLD.rendered_count, 'viewable_impressions', OLD.viewable_impressions, 'pageviews_count', OLD.pageviews_count, 'video_starts', OLD.video_starts, 'video_completions', OLD.video_completions, 'video_skips', OLD.video_skips, 'interstitial_closes', OLD.interstitial_closes, 'native_engagements', OLD.native_engagements), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_campaigns_bi BEFORE INSERT ON ad_campaigns
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_campaigns_bu BEFORE UPDATE ON ad_campaigns
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_campaigns_bd BEFORE DELETE ON ad_campaigns
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_campaigns_ai AFTER INSERT ON ad_campaigns
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_campaigns', 'INSERT', json_object('id', NEW.id), json_object('__cdc_v', 2, '__chunks', json_array(json_object('id', NEW.id, 'advertiser_id', NEW.advertiser_id, 'name', NEW.name, 'campaign_objective', NEW.campaign_objective, 'ad_type', NEW.ad_type, 'banner_size', NEW.banner_size, 'pricing_model', NEW.pricing_model, 'title', NEW.title, 'description', NEW.description, 'call_to_action', NEW.call_to_action, 'destination_url', NEW.destination_url, 'image_url', NEW.image_url, 'video_url', NEW.video_url, 'status', NEW.status, 'rejection_reason', NEW.rejection_reason, 'bid_rate_micro', NEW.bid_rate_micro, 'max_bid_cap_micro', NEW.max_bid_cap_micro, 'daily_budget_micro', NEW.daily_budget_micro, 'total_budget_micro', NEW.total_budget_micro, 'spent_budget_micro', NEW.spent_budget_micro, 'impressions', NEW.impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_impressions', NEW.invalid_impressions, 'invalid_clicks', NEW.invalid_clicks, 'conversions', NEW.conversions), json_object('priority_weight', NEW.priority_weight, 'quality_score', NEW.quality_score, 'geo_targeting_mode', NEW.geo_targeting_mode, 'geo_target_countries', NEW.geo_target_countries, 'start_date', NEW.start_date, 'end_date', NEW.end_date, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'video_orientation', NEW.video_orientation, 'video_width', NEW.video_width, 'video_height', NEW.video_height, 'video_duration_sec', NEW.video_duration_sec, 'skip_after_seconds', NEW.skip_after_seconds, 'close_after_seconds', NEW.close_after_seconds, 'allow_close_button', NEW.allow_close_button))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_campaigns_au AFTER UPDATE ON ad_campaigns
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_campaigns', 'UPDATE', json_object('id', NEW.id), json_object('__cdc_v', 2, '__chunks', json_array(json_object('id', NEW.id, 'advertiser_id', NEW.advertiser_id, 'name', NEW.name, 'campaign_objective', NEW.campaign_objective, 'ad_type', NEW.ad_type, 'banner_size', NEW.banner_size, 'pricing_model', NEW.pricing_model, 'title', NEW.title, 'description', NEW.description, 'call_to_action', NEW.call_to_action, 'destination_url', NEW.destination_url, 'image_url', NEW.image_url, 'video_url', NEW.video_url, 'status', NEW.status, 'rejection_reason', NEW.rejection_reason, 'bid_rate_micro', NEW.bid_rate_micro, 'max_bid_cap_micro', NEW.max_bid_cap_micro, 'daily_budget_micro', NEW.daily_budget_micro, 'total_budget_micro', NEW.total_budget_micro, 'spent_budget_micro', NEW.spent_budget_micro, 'impressions', NEW.impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_impressions', NEW.invalid_impressions, 'invalid_clicks', NEW.invalid_clicks, 'conversions', NEW.conversions), json_object('priority_weight', NEW.priority_weight, 'quality_score', NEW.quality_score, 'geo_targeting_mode', NEW.geo_targeting_mode, 'geo_target_countries', NEW.geo_target_countries, 'start_date', NEW.start_date, 'end_date', NEW.end_date, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'video_orientation', NEW.video_orientation, 'video_width', NEW.video_width, 'video_height', NEW.video_height, 'video_duration_sec', NEW.video_duration_sec, 'skip_after_seconds', NEW.skip_after_seconds, 'close_after_seconds', NEW.close_after_seconds, 'allow_close_button', NEW.allow_close_button))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_campaigns_ad AFTER DELETE ON ad_campaigns
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_campaigns', 'DELETE', json_object('id', OLD.id), json_object('__cdc_v', 2, '__chunks', json_array(json_object('id', OLD.id, 'advertiser_id', OLD.advertiser_id, 'name', OLD.name, 'campaign_objective', OLD.campaign_objective, 'ad_type', OLD.ad_type, 'banner_size', OLD.banner_size, 'pricing_model', OLD.pricing_model, 'title', OLD.title, 'description', OLD.description, 'call_to_action', OLD.call_to_action, 'destination_url', OLD.destination_url, 'image_url', OLD.image_url, 'video_url', OLD.video_url, 'status', OLD.status, 'rejection_reason', OLD.rejection_reason, 'bid_rate_micro', OLD.bid_rate_micro, 'max_bid_cap_micro', OLD.max_bid_cap_micro, 'daily_budget_micro', OLD.daily_budget_micro, 'total_budget_micro', OLD.total_budget_micro, 'spent_budget_micro', OLD.spent_budget_micro, 'impressions', OLD.impressions, 'valid_clicks', OLD.valid_clicks, 'invalid_impressions', OLD.invalid_impressions, 'invalid_clicks', OLD.invalid_clicks, 'conversions', OLD.conversions), json_object('priority_weight', OLD.priority_weight, 'quality_score', OLD.quality_score, 'geo_targeting_mode', OLD.geo_targeting_mode, 'geo_target_countries', OLD.geo_target_countries, 'start_date', OLD.start_date, 'end_date', OLD.end_date, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'video_orientation', OLD.video_orientation, 'video_width', OLD.video_width, 'video_height', OLD.video_height, 'video_duration_sec', OLD.video_duration_sec, 'skip_after_seconds', OLD.skip_after_seconds, 'close_after_seconds', OLD.close_after_seconds, 'allow_close_button', OLD.allow_close_button))), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_withdrawals_bi BEFORE INSERT ON withdrawals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_withdrawals_bu BEFORE UPDATE ON withdrawals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_withdrawals_bd BEFORE DELETE ON withdrawals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_withdrawals_ai AFTER INSERT ON withdrawals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('withdrawals', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'amount_micro', NEW.amount_micro, 'amount_idr_minor', NEW.amount_idr_minor, 'method', NEW.method, 'account_name', NEW.account_name, 'account_number', NEW.account_number, 'status', NEW.status, 'balance_returned', NEW.balance_returned, 'receipt_url', NEW.receipt_url, 'admin_note', NEW.admin_note, 'processed_by', NEW.processed_by, 'kyc_verification_id', NEW.kyc_verification_id, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'idempotency_key', NEW.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_withdrawals_au AFTER UPDATE ON withdrawals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('withdrawals', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'amount_micro', NEW.amount_micro, 'amount_idr_minor', NEW.amount_idr_minor, 'method', NEW.method, 'account_name', NEW.account_name, 'account_number', NEW.account_number, 'status', NEW.status, 'balance_returned', NEW.balance_returned, 'receipt_url', NEW.receipt_url, 'admin_note', NEW.admin_note, 'processed_by', NEW.processed_by, 'kyc_verification_id', NEW.kyc_verification_id, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'idempotency_key', NEW.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_withdrawals_ad AFTER DELETE ON withdrawals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('withdrawals', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'amount_micro', OLD.amount_micro, 'amount_idr_minor', OLD.amount_idr_minor, 'method', OLD.method, 'account_name', OLD.account_name, 'account_number', OLD.account_number, 'status', OLD.status, 'balance_returned', OLD.balance_returned, 'receipt_url', OLD.receipt_url, 'admin_note', OLD.admin_note, 'processed_by', OLD.processed_by, 'kyc_verification_id', OLD.kyc_verification_id, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'idempotency_key', OLD.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_topups_bi BEFORE INSERT ON advertiser_topups
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_topups_bu BEFORE UPDATE ON advertiser_topups
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_topups_bd BEFORE DELETE ON advertiser_topups
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_topups_ai AFTER INSERT ON advertiser_topups
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_topups', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'amount_idr_minor', NEW.amount_idr_minor, 'amount_micro', NEW.amount_micro, 'method', NEW.method, 'channel', NEW.channel, 'payment_code', NEW.payment_code, 'reference_code', NEW.reference_code, 'status', NEW.status, 'admin_note', NEW.admin_note, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_topups_au AFTER UPDATE ON advertiser_topups
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_topups', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'amount_idr_minor', NEW.amount_idr_minor, 'amount_micro', NEW.amount_micro, 'method', NEW.method, 'channel', NEW.channel, 'payment_code', NEW.payment_code, 'reference_code', NEW.reference_code, 'status', NEW.status, 'admin_note', NEW.admin_note, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_topups_ad AFTER DELETE ON advertiser_topups
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_topups', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'amount_idr_minor', OLD.amount_idr_minor, 'amount_micro', OLD.amount_micro, 'method', OLD.method, 'channel', OLD.channel, 'payment_code', OLD.payment_code, 'reference_code', OLD.reference_code, 'status', OLD.status, 'admin_note', OLD.admin_note, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_wallet_ledger_bi BEFORE INSERT ON wallet_ledger
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_wallet_ledger_bu BEFORE UPDATE ON wallet_ledger
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_wallet_ledger_bd BEFORE DELETE ON wallet_ledger
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_wallet_ledger_ai AFTER INSERT ON wallet_ledger
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('wallet_ledger', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'role_context', NEW.role_context, 'type', NEW.type, 'amount_micro', NEW.amount_micro, 'platform_fee_micro', NEW.platform_fee_micro, 'balance_after_micro', NEW.balance_after_micro, 'reference_id', NEW.reference_id, 'description', NEW.description, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'reconciliation_id', NEW.reconciliation_id, 'revenue_validation_id', NEW.revenue_validation_id, 'settlement_batch_id', NEW.settlement_batch_id, 'idempotency_key', NEW.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_wallet_ledger_au AFTER UPDATE ON wallet_ledger
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('wallet_ledger', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'role_context', NEW.role_context, 'type', NEW.type, 'amount_micro', NEW.amount_micro, 'platform_fee_micro', NEW.platform_fee_micro, 'balance_after_micro', NEW.balance_after_micro, 'reference_id', NEW.reference_id, 'description', NEW.description, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'reconciliation_id', NEW.reconciliation_id, 'revenue_validation_id', NEW.revenue_validation_id, 'settlement_batch_id', NEW.settlement_batch_id, 'idempotency_key', NEW.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_wallet_ledger_ad AFTER DELETE ON wallet_ledger
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('wallet_ledger', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'role_context', OLD.role_context, 'type', OLD.type, 'amount_micro', OLD.amount_micro, 'platform_fee_micro', OLD.platform_fee_micro, 'balance_after_micro', OLD.balance_after_micro, 'reference_id', OLD.reference_id, 'description', OLD.description, 'status', OLD.status, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'reconciliation_id', OLD.reconciliation_id, 'revenue_validation_id', OLD.revenue_validation_id, 'settlement_batch_id', OLD.settlement_batch_id, 'idempotency_key', OLD.idempotency_key), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_identity_verifications_bi BEFORE INSERT ON identity_verifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_identity_verifications_bu BEFORE UPDATE ON identity_verifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_identity_verifications_bd BEFORE DELETE ON identity_verifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_identity_verifications_ai AFTER INSERT ON identity_verifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('identity_verifications', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'username', NEW.username, 'email', NEW.email, 'nik', NEW.nik, 'full_name', NEW.full_name, 'birth_date', NEW.birth_date, 'address', NEW.address, 'ktp_image_url', NEW.ktp_image_url, 'selfie_image_url', NEW.selfie_image_url, 'status', NEW.status, 'reviewed_by_type', NEW.reviewed_by_type, 'reviewed_by_id', NEW.reviewed_by_id, 'review_note', NEW.review_note, 'system_score', NEW.system_score, 'system_detected_summary', NEW.system_detected_summary, 'face_matched', NEW.face_matched, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_identity_verifications_au AFTER UPDATE ON identity_verifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('identity_verifications', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'username', NEW.username, 'email', NEW.email, 'nik', NEW.nik, 'full_name', NEW.full_name, 'birth_date', NEW.birth_date, 'address', NEW.address, 'ktp_image_url', NEW.ktp_image_url, 'selfie_image_url', NEW.selfie_image_url, 'status', NEW.status, 'reviewed_by_type', NEW.reviewed_by_type, 'reviewed_by_id', NEW.reviewed_by_id, 'review_note', NEW.review_note, 'system_score', NEW.system_score, 'system_detected_summary', NEW.system_detected_summary, 'face_matched', NEW.face_matched, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_identity_verifications_ad AFTER DELETE ON identity_verifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('identity_verifications', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'username', OLD.username, 'email', OLD.email, 'nik', OLD.nik, 'full_name', OLD.full_name, 'birth_date', OLD.birth_date, 'address', OLD.address, 'ktp_image_url', OLD.ktp_image_url, 'selfie_image_url', OLD.selfie_image_url, 'status', OLD.status, 'reviewed_by_type', OLD.reviewed_by_type, 'reviewed_by_id', OLD.reviewed_by_id, 'review_note', OLD.review_note, 'system_score', OLD.system_score, 'system_detected_summary', OLD.system_detected_summary, 'face_matched', OLD.face_matched, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_notifications_bi BEFORE INSERT ON notifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_notifications_bu BEFORE UPDATE ON notifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_notifications_bd BEFORE DELETE ON notifications
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notifications_ai AFTER INSERT ON notifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notifications', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'type', NEW.type, 'title', NEW.title, 'message', NEW.message, 'role_context', NEW.role_context, 'category', NEW.category, 'target_tab', NEW.target_tab, 'related_id', NEW.related_id, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notifications_au AFTER UPDATE ON notifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notifications', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'type', NEW.type, 'title', NEW.title, 'message', NEW.message, 'role_context', NEW.role_context, 'category', NEW.category, 'target_tab', NEW.target_tab, 'related_id', NEW.related_id, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notifications_ad AFTER DELETE ON notifications
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notifications', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'type', OLD.type, 'title', OLD.title, 'message', OLD.message, 'role_context', OLD.role_context, 'category', OLD.category, 'target_tab', OLD.target_tab, 'related_id', OLD.related_id, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_audit_logs_bi BEFORE INSERT ON audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_audit_logs_bu BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_audit_logs_bd BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_audit_logs_ai AFTER INSERT ON audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('audit_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'action', NEW.action, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'details', NEW.details, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_audit_logs_au AFTER UPDATE ON audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('audit_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'action', NEW.action, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'details', NEW.details, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_audit_logs_ad AFTER DELETE ON audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('audit_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'actor_id', OLD.actor_id, 'actor_role', OLD.actor_role, 'action', OLD.action, 'target_type', OLD.target_type, 'target_id', OLD.target_id, 'details', OLD.details, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_settings_bi BEFORE INSERT ON settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_settings_bu BEFORE UPDATE ON settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_settings_bd BEFORE DELETE ON settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_settings_ai AFTER INSERT ON settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('settings', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'site_name', NEW.site_name, 'maintenance_mode', NEW.maintenance_mode, 'publisher_revenue_share_pct', NEW.publisher_revenue_share_pct, 'min_withdrawal_idr', NEW.min_withdrawal_idr, 'usd_to_idr_rate', NEW.usd_to_idr_rate, 'data', NEW.data, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_settings_au AFTER UPDATE ON settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('settings', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'site_name', NEW.site_name, 'maintenance_mode', NEW.maintenance_mode, 'publisher_revenue_share_pct', NEW.publisher_revenue_share_pct, 'min_withdrawal_idr', NEW.min_withdrawal_idr, 'usd_to_idr_rate', NEW.usd_to_idr_rate, 'data', NEW.data, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_settings_ad AFTER DELETE ON settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('settings', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'site_name', OLD.site_name, 'maintenance_mode', OLD.maintenance_mode, 'publisher_revenue_share_pct', OLD.publisher_revenue_share_pct, 'min_withdrawal_idr', OLD.min_withdrawal_idr, 'usd_to_idr_rate', OLD.usd_to_idr_rate, 'data', OLD.data, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_adsense_integrations_bi BEFORE INSERT ON adsense_integrations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_adsense_integrations_bu BEFORE UPDATE ON adsense_integrations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_adsense_integrations_bd BEFORE DELETE ON adsense_integrations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_adsense_integrations_ai AFTER INSERT ON adsense_integrations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('adsense_integrations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'website_id', NEW.website_id, 'website_url', NEW.website_url, 'publisher_id', NEW.publisher_id, 'client_id', NEW.client_id, 'ad_unit_name', NEW.ad_unit_name, 'ad_slot_id', NEW.ad_slot_id, 'ad_placement', NEW.ad_placement, 'status', NEW.status, 'auto_ads', NEW.auto_ads, 'ad_code', NEW.ad_code, 'ads_txt_content', NEW.ads_txt_content, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_adsense_integrations_au AFTER UPDATE ON adsense_integrations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('adsense_integrations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'website_id', NEW.website_id, 'website_url', NEW.website_url, 'publisher_id', NEW.publisher_id, 'client_id', NEW.client_id, 'ad_unit_name', NEW.ad_unit_name, 'ad_slot_id', NEW.ad_slot_id, 'ad_placement', NEW.ad_placement, 'status', NEW.status, 'auto_ads', NEW.auto_ads, 'ad_code', NEW.ad_code, 'ads_txt_content', NEW.ads_txt_content, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_adsense_integrations_ad AFTER DELETE ON adsense_integrations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('adsense_integrations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'website_id', OLD.website_id, 'website_url', OLD.website_url, 'publisher_id', OLD.publisher_id, 'client_id', OLD.client_id, 'ad_unit_name', OLD.ad_unit_name, 'ad_slot_id', OLD.ad_slot_id, 'ad_placement', OLD.ad_placement, 'status', OLD.status, 'auto_ads', OLD.auto_ads, 'ad_code', OLD.ad_code, 'ads_txt_content', OLD.ads_txt_content, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_api_keys_bi BEFORE INSERT ON api_keys
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_api_keys_bu BEFORE UPDATE ON api_keys
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_api_keys_bd BEFORE DELETE ON api_keys
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_api_keys_ai AFTER INSERT ON api_keys
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('api_keys', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'name', NEW.name, 'key_prefix', NEW.key_prefix, 'rate_limit_per_min', NEW.rate_limit_per_min, 'requests_count', NEW.requests_count, 'status', NEW.status, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_api_keys_au AFTER UPDATE ON api_keys
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('api_keys', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'name', NEW.name, 'key_prefix', NEW.key_prefix, 'rate_limit_per_min', NEW.rate_limit_per_min, 'requests_count', NEW.requests_count, 'status', NEW.status, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_api_keys_ad AFTER DELETE ON api_keys
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('api_keys', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'name', OLD.name, 'key_prefix', OLD.key_prefix, 'rate_limit_per_min', OLD.rate_limit_per_min, 'requests_count', OLD.requests_count, 'status', OLD.status, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_country_cpm_rates_bi BEFORE INSERT ON country_cpm_rates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_country_cpm_rates_bu BEFORE UPDATE ON country_cpm_rates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_country_cpm_rates_bd BEFORE DELETE ON country_cpm_rates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_country_cpm_rates_ai AFTER INSERT ON country_cpm_rates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('country_cpm_rates', 'INSERT', json_object('country_code', NEW.country_code), json_object('country_code', NEW.country_code, 'country_name', NEW.country_name, 'cpm_rate_micro', NEW.cpm_rate_micro, 'cpc_rate', NEW.cpc_rate, 'mobile_multiplier_bps', NEW.mobile_multiplier_bps, 'desktop_multiplier_bps', NEW.desktop_multiplier_bps, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_country_cpm_rates_au AFTER UPDATE ON country_cpm_rates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('country_cpm_rates', 'UPDATE', json_object('country_code', NEW.country_code), json_object('country_code', NEW.country_code, 'country_name', NEW.country_name, 'cpm_rate_micro', NEW.cpm_rate_micro, 'cpc_rate', NEW.cpc_rate, 'mobile_multiplier_bps', NEW.mobile_multiplier_bps, 'desktop_multiplier_bps', NEW.desktop_multiplier_bps, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_country_cpm_rates_ad AFTER DELETE ON country_cpm_rates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('country_cpm_rates', 'DELETE', json_object('country_code', OLD.country_code), json_object('country_code', OLD.country_code, 'country_name', OLD.country_name, 'cpm_rate_micro', OLD.cpm_rate_micro, 'cpc_rate', OLD.cpc_rate, 'mobile_multiplier_bps', OLD.mobile_multiplier_bps, 'desktop_multiplier_bps', OLD.desktop_multiplier_bps, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_support_tickets_bi BEFORE INSERT ON support_tickets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_support_tickets_bu BEFORE UPDATE ON support_tickets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_support_tickets_bd BEFORE DELETE ON support_tickets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_tickets_ai AFTER INSERT ON support_tickets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_tickets', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'subject', NEW.subject, 'category', NEW.category, 'priority', NEW.priority, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'ticket_code', NEW.ticket_code, 'user_role', NEW.user_role, 'user_name', NEW.user_name, 'user_email', NEW.user_email, 'assigned_to', NEW.assigned_to, 'assigned_admin_name', NEW.assigned_admin_name, 'attachments_json', NEW.attachments_json, 'closed_at_ms', NEW.closed_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_tickets_au AFTER UPDATE ON support_tickets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_tickets', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'subject', NEW.subject, 'category', NEW.category, 'priority', NEW.priority, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'ticket_code', NEW.ticket_code, 'user_role', NEW.user_role, 'user_name', NEW.user_name, 'user_email', NEW.user_email, 'assigned_to', NEW.assigned_to, 'assigned_admin_name', NEW.assigned_admin_name, 'attachments_json', NEW.attachments_json, 'closed_at_ms', NEW.closed_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_tickets_ad AFTER DELETE ON support_tickets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_tickets', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'subject', OLD.subject, 'category', OLD.category, 'priority', OLD.priority, 'status', OLD.status, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'ticket_code', OLD.ticket_code, 'user_role', OLD.user_role, 'user_name', OLD.user_name, 'user_email', OLD.user_email, 'assigned_to', OLD.assigned_to, 'assigned_admin_name', OLD.assigned_admin_name, 'attachments_json', OLD.attachments_json, 'closed_at_ms', OLD.closed_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_support_chat_messages_bi BEFORE INSERT ON support_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_support_chat_messages_bu BEFORE UPDATE ON support_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_support_chat_messages_bd BEFORE DELETE ON support_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_chat_messages_ai AFTER INSERT ON support_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_chat_messages', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'ticket_id', NEW.ticket_id, 'sender_id', NEW.sender_id, 'sender_name', NEW.sender_name, 'sender_role', NEW.sender_role, 'message', NEW.message, 'is_internal_note', NEW.is_internal_note, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'attachments_json', NEW.attachments_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_chat_messages_au AFTER UPDATE ON support_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_chat_messages', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'ticket_id', NEW.ticket_id, 'sender_id', NEW.sender_id, 'sender_name', NEW.sender_name, 'sender_role', NEW.sender_role, 'message', NEW.message, 'is_internal_note', NEW.is_internal_note, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'attachments_json', NEW.attachments_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_support_chat_messages_ad AFTER DELETE ON support_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('support_chat_messages', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'ticket_id', OLD.ticket_id, 'sender_id', OLD.sender_id, 'sender_name', OLD.sender_name, 'sender_role', OLD.sender_role, 'message', OLD.message, 'is_internal_note', OLD.is_internal_note, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'attachments_json', OLD.attachments_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_articles_bi BEFORE INSERT ON articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_articles_bu BEFORE UPDATE ON articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_articles_bd BEFORE DELETE ON articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_articles_ai AFTER INSERT ON articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('articles', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'slug', NEW.slug, 'title', NEW.title, 'category', NEW.category, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_articles_au AFTER UPDATE ON articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('articles', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'slug', NEW.slug, 'title', NEW.title, 'category', NEW.category, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_articles_ad AFTER DELETE ON articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('articles', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'slug', OLD.slug, 'title', OLD.title, 'category', OLD.category, 'status', OLD.status, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_help_articles_bi BEFORE INSERT ON help_articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_help_articles_bu BEFORE UPDATE ON help_articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_help_articles_bd BEFORE DELETE ON help_articles
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_help_articles_ai AFTER INSERT ON help_articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('help_articles', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'slug', NEW.slug, 'title', NEW.title, 'category', NEW.category, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_help_articles_au AFTER UPDATE ON help_articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('help_articles', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'slug', NEW.slug, 'title', NEW.title, 'category', NEW.category, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_help_articles_ad AFTER DELETE ON help_articles
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('help_articles', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'slug', OLD.slug, 'title', OLD.title, 'category', OLD.category, 'status', OLD.status, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_website_themes_bi BEFORE INSERT ON website_themes
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_website_themes_bu BEFORE UPDATE ON website_themes
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_website_themes_bd BEFORE DELETE ON website_themes
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_website_themes_ai AFTER INSERT ON website_themes
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('website_themes', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'name', NEW.name, 'category', NEW.category, 'is_default', NEW.is_default, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_website_themes_au AFTER UPDATE ON website_themes
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('website_themes', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'name', NEW.name, 'category', NEW.category, 'is_default', NEW.is_default, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_website_themes_ad AFTER DELETE ON website_themes
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('website_themes', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'name', OLD.name, 'category', OLD.category, 'is_default', OLD.is_default, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_guest_links_bi BEFORE INSERT ON guest_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_guest_links_bu BEFORE UPDATE ON guest_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_guest_links_bd BEFORE DELETE ON guest_links
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_guest_links_ai AFTER INSERT ON guest_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('guest_links', 'INSERT', json_object('slug', NEW.slug), json_object('slug', NEW.slug, 'original_url', NEW.original_url, 'redirect_mode', NEW.redirect_mode, 'clicks', NEW.clicks, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_guest_links_au AFTER UPDATE ON guest_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('guest_links', 'UPDATE', json_object('slug', NEW.slug), json_object('slug', NEW.slug, 'original_url', NEW.original_url, 'redirect_mode', NEW.redirect_mode, 'clicks', NEW.clicks, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_guest_links_ad AFTER DELETE ON guest_links
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('guest_links', 'DELETE', json_object('slug', OLD.slug), json_object('slug', OLD.slug, 'original_url', OLD.original_url, 'redirect_mode', OLD.redirect_mode, 'clicks', OLD.clicks, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_blocked_ads_bi BEFORE INSERT ON blocked_ads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_blocked_ads_bu BEFORE UPDATE ON blocked_ads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_blocked_ads_bd BEFORE DELETE ON blocked_ads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blocked_ads_ai AFTER INSERT ON blocked_ads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blocked_ads', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'reason', NEW.reason, 'source_path', NEW.source_path, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blocked_ads_au AFTER UPDATE ON blocked_ads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blocked_ads', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'reason', NEW.reason, 'source_path', NEW.source_path, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blocked_ads_ad AFTER DELETE ON blocked_ads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blocked_ads', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'reason', OLD.reason, 'source_path', OLD.source_path, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_ad_reports_bi BEFORE INSERT ON ad_reports
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_reports_bu BEFORE UPDATE ON ad_reports
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_ad_reports_bd BEFORE DELETE ON ad_reports
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_reports_ai AFTER INSERT ON ad_reports
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_reports', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'campaign_id', NEW.campaign_id, 'reporter_user_id', NEW.reporter_user_id, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_reports_au AFTER UPDATE ON ad_reports
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_reports', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'campaign_id', NEW.campaign_id, 'reporter_user_id', NEW.reporter_user_id, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_ad_reports_ad AFTER DELETE ON ad_reports
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('ad_reports', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'campaign_id', OLD.campaign_id, 'reporter_user_id', OLD.reporter_user_id, 'status', OLD.status, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_alerts_bi BEFORE INSERT ON fraud_alerts
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_alerts_bu BEFORE UPDATE ON fraud_alerts
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_alerts_bd BEFORE DELETE ON fraud_alerts
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_alerts_ai AFTER INSERT ON fraud_alerts
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_alerts', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'target_user_id', NEW.target_user_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'severity', NEW.severity, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'monetization_source', NEW.monetization_source, 'revenue_validation_id', NEW.revenue_validation_id, 'held_amount_micro', NEW.held_amount_micro), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_alerts_au AFTER UPDATE ON fraud_alerts
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_alerts', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'target_user_id', NEW.target_user_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'severity', NEW.severity, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'monetization_source', NEW.monetization_source, 'revenue_validation_id', NEW.revenue_validation_id, 'held_amount_micro', NEW.held_amount_micro), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_alerts_ad AFTER DELETE ON fraud_alerts
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_alerts', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'target_user_id', OLD.target_user_id, 'ad_unit_id', OLD.ad_unit_id, 'campaign_id', OLD.campaign_id, 'severity', OLD.severity, 'status', OLD.status, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'monetization_source', OLD.monetization_source, 'revenue_validation_id', OLD.revenue_validation_id, 'held_amount_micro', OLD.held_amount_micro), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_appeals_bi BEFORE INSERT ON traffic_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_appeals_bu BEFORE UPDATE ON traffic_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_appeals_bd BEFORE DELETE ON traffic_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_appeals_ai AFTER INSERT ON traffic_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_appeals', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'fraud_alert_id', NEW.fraud_alert_id, 'idempotency_key', NEW.idempotency_key, 'monetization_source', NEW.monetization_source, 'revenue_validation_id', NEW.revenue_validation_id, 'refunded_micro', NEW.refunded_micro, 'score_before', NEW.score_before, 'score_after', NEW.score_after, 'score_delta', NEW.score_delta), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_appeals_au AFTER UPDATE ON traffic_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_appeals', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'status', NEW.status, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'fraud_alert_id', NEW.fraud_alert_id, 'idempotency_key', NEW.idempotency_key, 'monetization_source', NEW.monetization_source, 'revenue_validation_id', NEW.revenue_validation_id, 'refunded_micro', NEW.refunded_micro, 'score_before', NEW.score_before, 'score_after', NEW.score_after, 'score_delta', NEW.score_delta), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_appeals_ad AFTER DELETE ON traffic_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_appeals', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'status', OLD.status, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'fraud_alert_id', OLD.fraud_alert_id, 'idempotency_key', OLD.idempotency_key, 'monetization_source', OLD.monetization_source, 'revenue_validation_id', OLD.revenue_validation_id, 'refunded_micro', OLD.refunded_micro, 'score_before', OLD.score_before, 'score_after', OLD.score_after, 'score_delta', OLD.score_delta), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_blacklisted_ips_bi BEFORE INSERT ON blacklisted_ips
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_blacklisted_ips_bu BEFORE UPDATE ON blacklisted_ips
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_blacklisted_ips_bd BEFORE DELETE ON blacklisted_ips
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blacklisted_ips_ai AFTER INSERT ON blacklisted_ips
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blacklisted_ips', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'ip', NEW.ip, 'ip_hash', NEW.ip_hash, 'active', NEW.active, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blacklisted_ips_au AFTER UPDATE ON blacklisted_ips
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blacklisted_ips', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'ip', NEW.ip, 'ip_hash', NEW.ip_hash, 'active', NEW.active, 'data', NEW.data, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_blacklisted_ips_ad AFTER DELETE ON blacklisted_ips
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('blacklisted_ips', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'ip', OLD.ip, 'ip_hash', OLD.ip_hash, 'active', OLD.active, 'data', OLD.data, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_user_sessions_bi BEFORE INSERT ON user_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_user_sessions_bu BEFORE UPDATE ON user_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_user_sessions_bd BEFORE DELETE ON user_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_activations_bi BEFORE INSERT ON email_activations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_activations_bu BEFORE UPDATE ON email_activations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_activations_bd BEFORE DELETE ON email_activations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;

CREATE TRIGGER IF NOT EXISTS trg_fence_notification_reads_bi BEFORE INSERT ON notification_reads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_notification_reads_bu BEFORE UPDATE ON notification_reads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_notification_reads_bd BEFORE DELETE ON notification_reads
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notification_reads_ai AFTER INSERT ON notification_reads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notification_reads', 'INSERT', json_object('user_id', NEW.user_id, 'notification_id', NEW.notification_id, 'role_context', NEW.role_context), json_object('user_id', NEW.user_id, 'notification_id', NEW.notification_id, 'role_context', NEW.role_context, 'read_at_ms', NEW.read_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notification_reads_au AFTER UPDATE ON notification_reads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notification_reads', 'UPDATE', json_object('user_id', NEW.user_id, 'notification_id', NEW.notification_id, 'role_context', NEW.role_context), json_object('user_id', NEW.user_id, 'notification_id', NEW.notification_id, 'role_context', NEW.role_context, 'read_at_ms', NEW.read_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_notification_reads_ad AFTER DELETE ON notification_reads
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('notification_reads', 'DELETE', json_object('user_id', OLD.user_id, 'notification_id', OLD.notification_id, 'role_context', OLD.role_context), json_object('user_id', OLD.user_id, 'notification_id', OLD.notification_id, 'role_context', OLD.role_context, 'read_at_ms', OLD.read_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_platform_state_kv_bi BEFORE INSERT ON platform_state_kv
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_platform_state_kv_bu BEFORE UPDATE ON platform_state_kv
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_platform_state_kv_bd BEFORE DELETE ON platform_state_kv
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_platform_state_kv_ai AFTER INSERT ON platform_state_kv
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('platform_state_kv', 'INSERT', json_object('key', NEW.key), json_object('key', NEW.key, 'value', NEW.value, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_platform_state_kv_au AFTER UPDATE ON platform_state_kv
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('platform_state_kv', 'UPDATE', json_object('key', NEW.key), json_object('key', NEW.key, 'value', NEW.value, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_platform_state_kv_ad AFTER DELETE ON platform_state_kv
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('platform_state_kv', 'DELETE', json_object('key', OLD.key), json_object('key', OLD.key, 'value', OLD.value, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_templates_bi BEFORE INSERT ON email_templates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_templates_bu BEFORE UPDATE ON email_templates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_templates_bd BEFORE DELETE ON email_templates
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_templates_ai AFTER INSERT ON email_templates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_templates', 'INSERT', json_object('template_key', NEW.template_key), json_object('template_key', NEW.template_key, 'role_group', NEW.role_group, 'category', NEW.category, 'subject', NEW.subject, 'html', NEW.html, 'enabled', NEW.enabled, 'design_config', NEW.design_config, 'version', NEW.version, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_templates_au AFTER UPDATE ON email_templates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_templates', 'UPDATE', json_object('template_key', NEW.template_key), json_object('template_key', NEW.template_key, 'role_group', NEW.role_group, 'category', NEW.category, 'subject', NEW.subject, 'html', NEW.html, 'enabled', NEW.enabled, 'design_config', NEW.design_config, 'version', NEW.version, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_templates_ad AFTER DELETE ON email_templates
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_templates', 'DELETE', json_object('template_key', OLD.template_key), json_object('template_key', OLD.template_key, 'role_group', OLD.role_group, 'category', OLD.category, 'subject', OLD.subject, 'html', OLD.html, 'enabled', OLD.enabled, 'design_config', OLD.design_config, 'version', OLD.version, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_queue_bi BEFORE INSERT ON email_queue
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_queue_bu BEFORE UPDATE ON email_queue
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_queue_bd BEFORE DELETE ON email_queue
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_queue_ai AFTER INSERT ON email_queue
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_queue', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'template_key', NEW.template_key, 'recipient', NEW.recipient, 'subject', NEW.subject, 'html', NEW.html, 'text_body', NEW.text_body, 'dedup_key', NEW.dedup_key, 'status', NEW.status, 'attempts', NEW.attempts, 'max_attempts', NEW.max_attempts, 'last_error', NEW.last_error, 'next_attempt_at_ms', NEW.next_attempt_at_ms, 'created_at_ms', NEW.created_at_ms, 'sent_at_ms', NEW.sent_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_queue_au AFTER UPDATE ON email_queue
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_queue', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'template_key', NEW.template_key, 'recipient', NEW.recipient, 'subject', NEW.subject, 'html', NEW.html, 'text_body', NEW.text_body, 'dedup_key', NEW.dedup_key, 'status', NEW.status, 'attempts', NEW.attempts, 'max_attempts', NEW.max_attempts, 'last_error', NEW.last_error, 'next_attempt_at_ms', NEW.next_attempt_at_ms, 'created_at_ms', NEW.created_at_ms, 'sent_at_ms', NEW.sent_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_queue_ad AFTER DELETE ON email_queue
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_queue', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'template_key', OLD.template_key, 'recipient', OLD.recipient, 'subject', OLD.subject, 'html', OLD.html, 'text_body', OLD.text_body, 'dedup_key', OLD.dedup_key, 'status', OLD.status, 'attempts', OLD.attempts, 'max_attempts', OLD.max_attempts, 'last_error', OLD.last_error, 'next_attempt_at_ms', OLD.next_attempt_at_ms, 'created_at_ms', OLD.created_at_ms, 'sent_at_ms', OLD.sent_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_preferences_bi BEFORE INSERT ON email_preferences
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_preferences_bu BEFORE UPDATE ON email_preferences
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_preferences_bd BEFORE DELETE ON email_preferences
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_preferences_ai AFTER INSERT ON email_preferences
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_preferences', 'INSERT', json_object('email', NEW.email), json_object('email', NEW.email, 'user_id', NEW.user_id, 'promo_opt_out', NEW.promo_opt_out, 'weekly_digest_opt_out', NEW.weekly_digest_opt_out, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_preferences_au AFTER UPDATE ON email_preferences
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_preferences', 'UPDATE', json_object('email', NEW.email), json_object('email', NEW.email, 'user_id', NEW.user_id, 'promo_opt_out', NEW.promo_opt_out, 'weekly_digest_opt_out', NEW.weekly_digest_opt_out, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_preferences_ad AFTER DELETE ON email_preferences
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_preferences', 'DELETE', json_object('email', OLD.email), json_object('email', OLD.email, 'user_id', OLD.user_id, 'promo_opt_out', OLD.promo_opt_out, 'weekly_digest_opt_out', OLD.weekly_digest_opt_out, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_account_lifecycle_logs_bi BEFORE INSERT ON account_lifecycle_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_lifecycle_logs_bu BEFORE UPDATE ON account_lifecycle_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_lifecycle_logs_bd BEFORE DELETE ON account_lifecycle_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_lifecycle_logs_ai AFTER INSERT ON account_lifecycle_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_lifecycle_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'event_type', NEW.event_type, 'from_status', NEW.from_status, 'to_status', NEW.to_status, 'reason', NEW.reason, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'metadata', NEW.metadata, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_lifecycle_logs_au AFTER UPDATE ON account_lifecycle_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_lifecycle_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'event_type', NEW.event_type, 'from_status', NEW.from_status, 'to_status', NEW.to_status, 'reason', NEW.reason, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'metadata', NEW.metadata, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_lifecycle_logs_ad AFTER DELETE ON account_lifecycle_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_lifecycle_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'event_type', OLD.event_type, 'from_status', OLD.from_status, 'to_status', OLD.to_status, 'reason', OLD.reason, 'actor_id', OLD.actor_id, 'actor_role', OLD.actor_role, 'metadata', OLD.metadata, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_account_sanctions_bi BEFORE INSERT ON account_sanctions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_sanctions_bu BEFORE UPDATE ON account_sanctions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_sanctions_bd BEFORE DELETE ON account_sanctions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_sanctions_ai AFTER INSERT ON account_sanctions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_sanctions', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'sanction_type', NEW.sanction_type, 'sanction_status', NEW.sanction_status, 'duration_days', NEW.duration_days, 'reason', NEW.reason, 'violation_category', NEW.violation_category, 'evidence', NEW.evidence, 'issued_by', NEW.issued_by, 'issued_source', NEW.issued_source, 'started_at_ms', NEW.started_at_ms, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_sanctions_au AFTER UPDATE ON account_sanctions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_sanctions', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'sanction_type', NEW.sanction_type, 'sanction_status', NEW.sanction_status, 'duration_days', NEW.duration_days, 'reason', NEW.reason, 'violation_category', NEW.violation_category, 'evidence', NEW.evidence, 'issued_by', NEW.issued_by, 'issued_source', NEW.issued_source, 'started_at_ms', NEW.started_at_ms, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_sanctions_ad AFTER DELETE ON account_sanctions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_sanctions', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'sanction_type', OLD.sanction_type, 'sanction_status', OLD.sanction_status, 'duration_days', OLD.duration_days, 'reason', OLD.reason, 'violation_category', OLD.violation_category, 'evidence', OLD.evidence, 'issued_by', OLD.issued_by, 'issued_source', OLD.issued_source, 'started_at_ms', OLD.started_at_ms, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeals_bi BEFORE INSERT ON account_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeals_bu BEFORE UPDATE ON account_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeals_bd BEFORE DELETE ON account_appeals
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeals_ai AFTER INSERT ON account_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeals', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'ticket_number', NEW.ticket_number, 'user_id', NEW.user_id, 'sanction_id', NEW.sanction_id, 'subject', NEW.subject, 'appeal_reason', NEW.appeal_reason, 'evidence_urls', NEW.evidence_urls, 'appeal_status', NEW.appeal_status, 'needs_more_info', NEW.needs_more_info, 'info_request_message', NEW.info_request_message, 'publisher_reply', NEW.publisher_reply, 'publisher_reply_at_ms', NEW.publisher_reply_at_ms, 'admin_notes', NEW.admin_notes, 'reviewed_by', NEW.reviewed_by, 'submitted_at_ms', NEW.submitted_at_ms, 'reviewed_at_ms', NEW.reviewed_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeals_au AFTER UPDATE ON account_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeals', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'ticket_number', NEW.ticket_number, 'user_id', NEW.user_id, 'sanction_id', NEW.sanction_id, 'subject', NEW.subject, 'appeal_reason', NEW.appeal_reason, 'evidence_urls', NEW.evidence_urls, 'appeal_status', NEW.appeal_status, 'needs_more_info', NEW.needs_more_info, 'info_request_message', NEW.info_request_message, 'publisher_reply', NEW.publisher_reply, 'publisher_reply_at_ms', NEW.publisher_reply_at_ms, 'admin_notes', NEW.admin_notes, 'reviewed_by', NEW.reviewed_by, 'submitted_at_ms', NEW.submitted_at_ms, 'reviewed_at_ms', NEW.reviewed_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeals_ad AFTER DELETE ON account_appeals
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeals', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'ticket_number', OLD.ticket_number, 'user_id', OLD.user_id, 'sanction_id', OLD.sanction_id, 'subject', OLD.subject, 'appeal_reason', OLD.appeal_reason, 'evidence_urls', OLD.evidence_urls, 'appeal_status', OLD.appeal_status, 'needs_more_info', OLD.needs_more_info, 'info_request_message', OLD.info_request_message, 'publisher_reply', OLD.publisher_reply, 'publisher_reply_at_ms', OLD.publisher_reply_at_ms, 'admin_notes', OLD.admin_notes, 'reviewed_by', OLD.reviewed_by, 'submitted_at_ms', OLD.submitted_at_ms, 'reviewed_at_ms', OLD.reviewed_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeal_history_bi BEFORE INSERT ON account_appeal_history
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeal_history_bu BEFORE UPDATE ON account_appeal_history
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_account_appeal_history_bd BEFORE DELETE ON account_appeal_history
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeal_history_ai AFTER INSERT ON account_appeal_history
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeal_history', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'appeal_id', NEW.appeal_id, 'action', NEW.action, 'from_status', NEW.from_status, 'to_status', NEW.to_status, 'note', NEW.note, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeal_history_au AFTER UPDATE ON account_appeal_history
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeal_history', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'appeal_id', NEW.appeal_id, 'action', NEW.action, 'from_status', NEW.from_status, 'to_status', NEW.to_status, 'note', NEW.note, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_account_appeal_history_ad AFTER DELETE ON account_appeal_history
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('account_appeal_history', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'appeal_id', OLD.appeal_id, 'action', OLD.action, 'from_status', OLD.from_status, 'to_status', OLD.to_status, 'note', OLD.note, 'actor_id', OLD.actor_id, 'actor_role', OLD.actor_role, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_password_reset_tokens_bi BEFORE INSERT ON password_reset_tokens
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_password_reset_tokens_bu BEFORE UPDATE ON password_reset_tokens
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_password_reset_tokens_bd BEFORE DELETE ON password_reset_tokens
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_branding_config_bi BEFORE INSERT ON email_branding_config
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_branding_config_bu BEFORE UPDATE ON email_branding_config
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_branding_config_bd BEFORE DELETE ON email_branding_config
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_branding_config_ai AFTER INSERT ON email_branding_config
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_branding_config', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'logo_url', NEW.logo_url, 'banner_url', NEW.banner_url, 'header_bg_color', NEW.header_bg_color, 'footer_text', NEW.footer_text, 'apply_globally', NEW.apply_globally, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_branding_config_au AFTER UPDATE ON email_branding_config
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_branding_config', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'logo_url', NEW.logo_url, 'banner_url', NEW.banner_url, 'header_bg_color', NEW.header_bg_color, 'footer_text', NEW.footer_text, 'apply_globally', NEW.apply_globally, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_branding_config_ad AFTER DELETE ON email_branding_config
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_branding_config', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'logo_url', OLD.logo_url, 'banner_url', OLD.banner_url, 'header_bg_color', OLD.header_bg_color, 'footer_text', OLD.footer_text, 'apply_globally', OLD.apply_globally, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_email_assets_bi BEFORE INSERT ON email_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_assets_bu BEFORE UPDATE ON email_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_email_assets_bd BEFORE DELETE ON email_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_assets_ai AFTER INSERT ON email_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_assets', 'INSERT', json_object('filename', NEW.filename), json_object('filename', NEW.filename, 'mime_type', NEW.mime_type, 'data_base64', NEW.data_base64, 'asset_type', NEW.asset_type, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_assets_au AFTER UPDATE ON email_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_assets', 'UPDATE', json_object('filename', NEW.filename), json_object('filename', NEW.filename, 'mime_type', NEW.mime_type, 'data_base64', NEW.data_base64, 'asset_type', NEW.asset_type, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_email_assets_ad AFTER DELETE ON email_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('email_assets', 'DELETE', json_object('filename', OLD.filename), json_object('filename', OLD.filename, 'mime_type', OLD.mime_type, 'data_base64', OLD.data_base64, 'asset_type', OLD.asset_type, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_sessions_bi BEFORE INSERT ON live_chat_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_sessions_bu BEFORE UPDATE ON live_chat_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_sessions_bd BEFORE DELETE ON live_chat_sessions
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_sessions_ai AFTER INSERT ON live_chat_sessions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_sessions', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'user_name', NEW.user_name, 'user_email', NEW.user_email, 'user_role', NEW.user_role, 'status', NEW.status, 'assigned_admin_id', NEW.assigned_admin_id, 'assigned_admin_name', NEW.assigned_admin_name, 'user_presence', NEW.user_presence, 'admin_presence', NEW.admin_presence, 'unread_for_admin', NEW.unread_for_admin, 'unread_for_user', NEW.unread_for_user, 'last_message', NEW.last_message, 'last_sender_role', NEW.last_sender_role, 'last_message_at_ms', NEW.last_message_at_ms, 'started_at_ms', NEW.started_at_ms, 'ended_at_ms', NEW.ended_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_sessions_au AFTER UPDATE ON live_chat_sessions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_sessions', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'user_id', NEW.user_id, 'user_name', NEW.user_name, 'user_email', NEW.user_email, 'user_role', NEW.user_role, 'status', NEW.status, 'assigned_admin_id', NEW.assigned_admin_id, 'assigned_admin_name', NEW.assigned_admin_name, 'user_presence', NEW.user_presence, 'admin_presence', NEW.admin_presence, 'unread_for_admin', NEW.unread_for_admin, 'unread_for_user', NEW.unread_for_user, 'last_message', NEW.last_message, 'last_sender_role', NEW.last_sender_role, 'last_message_at_ms', NEW.last_message_at_ms, 'started_at_ms', NEW.started_at_ms, 'ended_at_ms', NEW.ended_at_ms, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_sessions_ad AFTER DELETE ON live_chat_sessions
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_sessions', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'user_id', OLD.user_id, 'user_name', OLD.user_name, 'user_email', OLD.user_email, 'user_role', OLD.user_role, 'status', OLD.status, 'assigned_admin_id', OLD.assigned_admin_id, 'assigned_admin_name', OLD.assigned_admin_name, 'user_presence', OLD.user_presence, 'admin_presence', OLD.admin_presence, 'unread_for_admin', OLD.unread_for_admin, 'unread_for_user', OLD.unread_for_user, 'last_message', OLD.last_message, 'last_sender_role', OLD.last_sender_role, 'last_message_at_ms', OLD.last_message_at_ms, 'started_at_ms', OLD.started_at_ms, 'ended_at_ms', OLD.ended_at_ms, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_messages_bi BEFORE INSERT ON live_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_messages_bu BEFORE UPDATE ON live_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_live_chat_messages_bd BEFORE DELETE ON live_chat_messages
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_messages_ai AFTER INSERT ON live_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_messages', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'session_id', NEW.session_id, 'sender_id', NEW.sender_id, 'sender_name', NEW.sender_name, 'sender_role', NEW.sender_role, 'message', NEW.message, 'attachments_json', NEW.attachments_json, 'read_by_admin', NEW.read_by_admin, 'read_by_user', NEW.read_by_user, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_messages_au AFTER UPDATE ON live_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_messages', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'session_id', NEW.session_id, 'sender_id', NEW.sender_id, 'sender_name', NEW.sender_name, 'sender_role', NEW.sender_role, 'message', NEW.message, 'attachments_json', NEW.attachments_json, 'read_by_admin', NEW.read_by_admin, 'read_by_user', NEW.read_by_user, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_live_chat_messages_ad AFTER DELETE ON live_chat_messages
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('live_chat_messages', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'session_id', OLD.session_id, 'sender_id', OLD.sender_id, 'sender_name', OLD.sender_name, 'sender_role', OLD.sender_role, 'message', OLD.message, 'attachments_json', OLD.attachments_json, 'read_by_admin', OLD.read_by_admin, 'read_by_user', OLD.read_by_user, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_ad_slot_settings_bi BEFORE INSERT ON direct_link_ad_slot_settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_ad_slot_settings_bu BEFORE UPDATE ON direct_link_ad_slot_settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_direct_link_ad_slot_settings_bd BEFORE DELETE ON direct_link_ad_slot_settings
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_link_ad_slot_settings_ai AFTER INSERT ON direct_link_ad_slot_settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_link_ad_slot_settings', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'config_json', NEW.config_json, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_link_ad_slot_settings_au AFTER UPDATE ON direct_link_ad_slot_settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_link_ad_slot_settings', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'config_json', NEW.config_json, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_direct_link_ad_slot_settings_ad AFTER DELETE ON direct_link_ad_slot_settings
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('direct_link_ad_slot_settings', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'config_json', OLD.config_json, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_seo_redirects_bi BEFORE INSERT ON seo_redirects
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_seo_redirects_bu BEFORE UPDATE ON seo_redirects
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_seo_redirects_bd BEFORE DELETE ON seo_redirects
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_seo_redirects_ai AFTER INSERT ON seo_redirects
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('seo_redirects', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'source_path', NEW.source_path, 'target_url', NEW.target_url, 'status_code', NEW.status_code, 'is_active', NEW.is_active, 'preserve_query', NEW.preserve_query, 'notes', NEW.notes, 'hit_count', NEW.hit_count, 'last_hit_at_ms', NEW.last_hit_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_seo_redirects_au AFTER UPDATE ON seo_redirects
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('seo_redirects', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'source_path', NEW.source_path, 'target_url', NEW.target_url, 'status_code', NEW.status_code, 'is_active', NEW.is_active, 'preserve_query', NEW.preserve_query, 'notes', NEW.notes, 'hit_count', NEW.hit_count, 'last_hit_at_ms', NEW.last_hit_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_seo_redirects_ad AFTER DELETE ON seo_redirects
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('seo_redirects', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'source_path', OLD.source_path, 'target_url', OLD.target_url, 'status_code', OLD.status_code, 'is_active', OLD.is_active, 'preserve_query', OLD.preserve_query, 'notes', OLD.notes, 'hit_count', OLD.hit_count, 'last_hit_at_ms', OLD.last_hit_at_ms, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_payment_webhook_logs_bi BEFORE INSERT ON payment_webhook_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_payment_webhook_logs_bu BEFORE UPDATE ON payment_webhook_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_payment_webhook_logs_bd BEFORE DELETE ON payment_webhook_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_payment_webhook_logs_ai AFTER INSERT ON payment_webhook_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('payment_webhook_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'provider', NEW.provider, 'order_id', NEW.order_id, 'transaction_id', NEW.transaction_id, 'event_type', NEW.event_type, 'http_status', NEW.http_status, 'signature_valid', NEW.signature_valid, 'process_status', NEW.process_status, 'error_message', NEW.error_message, 'payload_summary', NEW.payload_summary, 'retry_count', NEW.retry_count, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_payment_webhook_logs_au AFTER UPDATE ON payment_webhook_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('payment_webhook_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'provider', NEW.provider, 'order_id', NEW.order_id, 'transaction_id', NEW.transaction_id, 'event_type', NEW.event_type, 'http_status', NEW.http_status, 'signature_valid', NEW.signature_valid, 'process_status', NEW.process_status, 'error_message', NEW.error_message, 'payload_summary', NEW.payload_summary, 'retry_count', NEW.retry_count, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_payment_webhook_logs_ad AFTER DELETE ON payment_webhook_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('payment_webhook_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'provider', OLD.provider, 'order_id', OLD.order_id, 'transaction_id', OLD.transaction_id, 'event_type', OLD.event_type, 'http_status', OLD.http_status, 'signature_valid', OLD.signature_valid, 'process_status', OLD.process_status, 'error_message', OLD.error_message, 'payload_summary', OLD.payload_summary, 'retry_count', OLD.retry_count, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_events_bi BEFORE INSERT ON publisher_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_events_bu BEFORE UPDATE ON publisher_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_events_bd BEFORE DELETE ON publisher_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_events_ai AFTER INSERT ON publisher_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_events', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'title', NEW.title, 'description', NEW.description, 'banner_url', NEW.banner_url, 'event_type', NEW.event_type, 'reward_summary', NEW.reward_summary, 'cpm_booster_value', NEW.cpm_booster_value, 'cpm_booster_rules', NEW.cpm_booster_rules, 'rank_prizes', NEW.rank_prizes, 'start_at_ms', NEW.start_at_ms, 'end_at_ms', NEW.end_at_ms, 'status', NEW.status, 'target_type', NEW.target_type, 'target_uids', NEW.target_uids, 'terms', NEW.terms, 'additional_info', NEW.additional_info, 'notification_sent', NEW.notification_sent, 'notification_id', NEW.notification_id, 'notification_sent_at_ms', NEW.notification_sent_at_ms, 'created_by', NEW.created_by, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_events_au AFTER UPDATE ON publisher_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_events', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'title', NEW.title, 'description', NEW.description, 'banner_url', NEW.banner_url, 'event_type', NEW.event_type, 'reward_summary', NEW.reward_summary, 'cpm_booster_value', NEW.cpm_booster_value, 'cpm_booster_rules', NEW.cpm_booster_rules, 'rank_prizes', NEW.rank_prizes, 'start_at_ms', NEW.start_at_ms, 'end_at_ms', NEW.end_at_ms, 'status', NEW.status, 'target_type', NEW.target_type, 'target_uids', NEW.target_uids, 'terms', NEW.terms, 'additional_info', NEW.additional_info, 'notification_sent', NEW.notification_sent, 'notification_id', NEW.notification_id, 'notification_sent_at_ms', NEW.notification_sent_at_ms, 'created_by', NEW.created_by, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_events_ad AFTER DELETE ON publisher_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_events', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'title', OLD.title, 'description', OLD.description, 'banner_url', OLD.banner_url, 'event_type', OLD.event_type, 'reward_summary', OLD.reward_summary, 'cpm_booster_value', OLD.cpm_booster_value, 'cpm_booster_rules', OLD.cpm_booster_rules, 'rank_prizes', OLD.rank_prizes, 'start_at_ms', OLD.start_at_ms, 'end_at_ms', OLD.end_at_ms, 'status', OLD.status, 'target_type', OLD.target_type, 'target_uids', OLD.target_uids, 'terms', OLD.terms, 'additional_info', OLD.additional_info, 'notification_sent', OLD.notification_sent, 'notification_id', OLD.notification_id, 'notification_sent_at_ms', OLD.notification_sent_at_ms, 'created_by', OLD.created_by, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_video_assets_bi BEFORE INSERT ON advertiser_video_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_video_assets_bu BEFORE UPDATE ON advertiser_video_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_video_assets_bd BEFORE DELETE ON advertiser_video_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_video_assets_ai AFTER INSERT ON advertiser_video_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_video_assets', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'advertiser_uid', NEW.advertiser_uid, 'campaign_id', NEW.campaign_id, 'blob_url', NEW.blob_url, 'pathname', NEW.pathname, 'original_filename', NEW.original_filename, 'content_type', NEW.content_type, 'size_bytes', NEW.size_bytes, 'storage_provider', NEW.storage_provider, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'duration_sec', NEW.duration_sec, 'width', NEW.width, 'height', NEW.height, 'aspect_ratio', NEW.aspect_ratio, 'thumbnail_url', NEW.thumbnail_url, 'asset_kind', NEW.asset_kind, 'upload_status', NEW.upload_status, 'processing_status', NEW.processing_status, 'blob_delete_status', NEW.blob_delete_status, 'blob_delete_error', NEW.blob_delete_error), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_video_assets_au AFTER UPDATE ON advertiser_video_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_video_assets', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'advertiser_uid', NEW.advertiser_uid, 'campaign_id', NEW.campaign_id, 'blob_url', NEW.blob_url, 'pathname', NEW.pathname, 'original_filename', NEW.original_filename, 'content_type', NEW.content_type, 'size_bytes', NEW.size_bytes, 'storage_provider', NEW.storage_provider, 'status', NEW.status, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'duration_sec', NEW.duration_sec, 'width', NEW.width, 'height', NEW.height, 'aspect_ratio', NEW.aspect_ratio, 'thumbnail_url', NEW.thumbnail_url, 'asset_kind', NEW.asset_kind, 'upload_status', NEW.upload_status, 'processing_status', NEW.processing_status, 'blob_delete_status', NEW.blob_delete_status, 'blob_delete_error', NEW.blob_delete_error), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_video_assets_ad AFTER DELETE ON advertiser_video_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_video_assets', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'advertiser_uid', OLD.advertiser_uid, 'campaign_id', OLD.campaign_id, 'blob_url', OLD.blob_url, 'pathname', OLD.pathname, 'original_filename', OLD.original_filename, 'content_type', OLD.content_type, 'size_bytes', OLD.size_bytes, 'storage_provider', OLD.storage_provider, 'status', OLD.status, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'duration_sec', OLD.duration_sec, 'width', OLD.width, 'height', OLD.height, 'aspect_ratio', OLD.aspect_ratio, 'thumbnail_url', OLD.thumbnail_url, 'asset_kind', OLD.asset_kind, 'upload_status', OLD.upload_status, 'processing_status', OLD.processing_status, 'blob_delete_status', OLD.blob_delete_status, 'blob_delete_error', OLD.blob_delete_error), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_audience_presets_bi BEFORE INSERT ON advertiser_audience_presets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_audience_presets_bu BEFORE UPDATE ON advertiser_audience_presets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_advertiser_audience_presets_bd BEFORE DELETE ON advertiser_audience_presets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_audience_presets_ai AFTER INSERT ON advertiser_audience_presets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_audience_presets', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'advertiser_uid', NEW.advertiser_uid, 'name', NEW.name, 'countries', NEW.countries, 'regions', NEW.regions, 'devices', NEW.devices, 'operating_systems', NEW.operating_systems, 'browsers', NEW.browsers, 'notes', NEW.notes, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_audience_presets_au AFTER UPDATE ON advertiser_audience_presets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_audience_presets', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'advertiser_uid', NEW.advertiser_uid, 'name', NEW.name, 'countries', NEW.countries, 'regions', NEW.regions, 'devices', NEW.devices, 'operating_systems', NEW.operating_systems, 'browsers', NEW.browsers, 'notes', NEW.notes, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_advertiser_audience_presets_ad AFTER DELETE ON advertiser_audience_presets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('advertiser_audience_presets', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'advertiser_uid', OLD.advertiser_uid, 'name', OLD.name, 'countries', OLD.countries, 'regions', OLD.regions, 'devices', OLD.devices, 'operating_systems', OLD.operating_systems, 'browsers', OLD.browsers, 'notes', OLD.notes, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_homepage_testimonials_bi BEFORE INSERT ON homepage_testimonials
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_homepage_testimonials_bu BEFORE UPDATE ON homepage_testimonials
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_homepage_testimonials_bd BEFORE DELETE ON homepage_testimonials
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_homepage_testimonials_ai AFTER INSERT ON homepage_testimonials
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('homepage_testimonials', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_index', NEW.slot_index, 'name', NEW.name, 'role', NEW.role, 'media', NEW.media, 'company', NEW.company, 'quote', NEW.quote, 'avatar_url', NEW.avatar_url, 'avatar_source', NEW.avatar_source, 'rating', NEW.rating, 'enabled', NEW.enabled, 'verification_status', NEW.verification_status, 'publication_approved', NEW.publication_approved, 'is_sample_illustration', NEW.is_sample_illustration, 'version', NEW.version, 'sync_status', NEW.sync_status, 'last_synced_neon_at_ms', NEW.last_synced_neon_at_ms, 'last_synced_firebase_at_ms', NEW.last_synced_firebase_at_ms, 'sync_error', NEW.sync_error, 'updated_by', NEW.updated_by, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_homepage_testimonials_au AFTER UPDATE ON homepage_testimonials
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('homepage_testimonials', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_index', NEW.slot_index, 'name', NEW.name, 'role', NEW.role, 'media', NEW.media, 'company', NEW.company, 'quote', NEW.quote, 'avatar_url', NEW.avatar_url, 'avatar_source', NEW.avatar_source, 'rating', NEW.rating, 'enabled', NEW.enabled, 'verification_status', NEW.verification_status, 'publication_approved', NEW.publication_approved, 'is_sample_illustration', NEW.is_sample_illustration, 'version', NEW.version, 'sync_status', NEW.sync_status, 'last_synced_neon_at_ms', NEW.last_synced_neon_at_ms, 'last_synced_firebase_at_ms', NEW.last_synced_firebase_at_ms, 'sync_error', NEW.sync_error, 'updated_by', NEW.updated_by, 'extra_data', NEW.extra_data, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_homepage_testimonials_ad AFTER DELETE ON homepage_testimonials
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('homepage_testimonials', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'slot_index', OLD.slot_index, 'name', OLD.name, 'role', OLD.role, 'media', OLD.media, 'company', OLD.company, 'quote', OLD.quote, 'avatar_url', OLD.avatar_url, 'avatar_source', OLD.avatar_source, 'rating', OLD.rating, 'enabled', OLD.enabled, 'verification_status', OLD.verification_status, 'publication_approved', OLD.publication_approved, 'is_sample_illustration', OLD.is_sample_illustration, 'version', OLD.version, 'sync_status', OLD.sync_status, 'last_synced_neon_at_ms', OLD.last_synced_neon_at_ms, 'last_synced_firebase_at_ms', OLD.last_synced_firebase_at_ms, 'sync_error', OLD.sync_error, 'updated_by', OLD.updated_by, 'extra_data', OLD.extra_data, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_assets_bi BEFORE INSERT ON testimonial_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_assets_bu BEFORE UPDATE ON testimonial_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_assets_bd BEFORE DELETE ON testimonial_assets
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_assets_ai AFTER INSERT ON testimonial_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_assets', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_id', NEW.slot_id, 'mime_type', NEW.mime_type, 'byte_size', NEW.byte_size, 'sha256', NEW.sha256, 'data_base64', NEW.data_base64, 'created_by', NEW.created_by, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_assets_au AFTER UPDATE ON testimonial_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_assets', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_id', NEW.slot_id, 'mime_type', NEW.mime_type, 'byte_size', NEW.byte_size, 'sha256', NEW.sha256, 'data_base64', NEW.data_base64, 'created_by', NEW.created_by, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_assets_ad AFTER DELETE ON testimonial_assets
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_assets', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'slot_id', OLD.slot_id, 'mime_type', OLD.mime_type, 'byte_size', OLD.byte_size, 'sha256', OLD.sha256, 'data_base64', OLD.data_base64, 'created_by', OLD.created_by, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_sync_outbox_bi BEFORE INSERT ON testimonial_sync_outbox
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_sync_outbox_bu BEFORE UPDATE ON testimonial_sync_outbox
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_testimonial_sync_outbox_bd BEFORE DELETE ON testimonial_sync_outbox
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_sync_outbox_ai AFTER INSERT ON testimonial_sync_outbox
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_sync_outbox', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_id', NEW.slot_id, 'idempotency_key', NEW.idempotency_key, 'target', NEW.target, 'operation', NEW.operation, 'version', NEW.version, 'payload', NEW.payload, 'status', NEW.status, 'attempts', NEW.attempts, 'last_error', NEW.last_error, 'next_retry_at_ms', NEW.next_retry_at_ms, 'completed_at_ms', NEW.completed_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_sync_outbox_au AFTER UPDATE ON testimonial_sync_outbox
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_sync_outbox', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'slot_id', NEW.slot_id, 'idempotency_key', NEW.idempotency_key, 'target', NEW.target, 'operation', NEW.operation, 'version', NEW.version, 'payload', NEW.payload, 'status', NEW.status, 'attempts', NEW.attempts, 'last_error', NEW.last_error, 'next_retry_at_ms', NEW.next_retry_at_ms, 'completed_at_ms', NEW.completed_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_testimonial_sync_outbox_ad AFTER DELETE ON testimonial_sync_outbox
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('testimonial_sync_outbox', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'slot_id', OLD.slot_id, 'idempotency_key', OLD.idempotency_key, 'target', OLD.target, 'operation', OLD.operation, 'version', OLD.version, 'payload', OLD.payload, 'status', OLD.status, 'attempts', OLD.attempts, 'last_error', OLD.last_error, 'next_retry_at_ms', OLD.next_retry_at_ms, 'completed_at_ms', OLD.completed_at_ms, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_events_bi BEFORE INSERT ON fraud_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_events_bu BEFORE UPDATE ON fraud_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_events_bd BEFORE DELETE ON fraud_events
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_events_ai AFTER INSERT ON fraud_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_events', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'signal_type', NEW.signal_type, 'severity', NEW.severity, 'risk_score', NEW.risk_score, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'traffic_source', NEW.traffic_source, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'action_taken', NEW.action_taken, 'reason', NEW.reason, 'evidence_json', NEW.evidence_json, 'review_status', NEW.review_status, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_events_au AFTER UPDATE ON fraud_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_events', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'signal_type', NEW.signal_type, 'severity', NEW.severity, 'risk_score', NEW.risk_score, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'traffic_source', NEW.traffic_source, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'action_taken', NEW.action_taken, 'reason', NEW.reason, 'evidence_json', NEW.evidence_json, 'review_status', NEW.review_status, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_events_ad AFTER DELETE ON fraud_events
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_events', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'validation_id', OLD.validation_id, 'signal_type', OLD.signal_type, 'severity', OLD.severity, 'risk_score', OLD.risk_score, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'ad_unit_id', OLD.ad_unit_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'traffic_source', OLD.traffic_source, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'action_taken', OLD.action_taken, 'reason', OLD.reason, 'evidence_json', OLD.evidence_json, 'review_status', OLD.review_status, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_risk_assessments_bi BEFORE INSERT ON traffic_risk_assessments
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_risk_assessments_bu BEFORE UPDATE ON traffic_risk_assessments
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_risk_assessments_bd BEFORE DELETE ON traffic_risk_assessments
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_risk_assessments_ai AFTER INSERT ON traffic_risk_assessments
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_risk_assessments', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'risk_score', NEW.risk_score, 'risk_category', NEW.risk_category, 'matched_signals', NEW.matched_signals, 'corroborated_signals', NEW.corroborated_signals, 'vpn_or_proxy_flag', NEW.vpn_or_proxy_flag, 'datacenter_flag', NEW.datacenter_flag, 'headless_flag', NEW.headless_flag, 'bot_flag', NEW.bot_flag, 'throttled_unit', NEW.throttled_unit, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_risk_assessments_au AFTER UPDATE ON traffic_risk_assessments
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_risk_assessments', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'risk_score', NEW.risk_score, 'risk_category', NEW.risk_category, 'matched_signals', NEW.matched_signals, 'corroborated_signals', NEW.corroborated_signals, 'vpn_or_proxy_flag', NEW.vpn_or_proxy_flag, 'datacenter_flag', NEW.datacenter_flag, 'headless_flag', NEW.headless_flag, 'bot_flag', NEW.bot_flag, 'throttled_unit', NEW.throttled_unit, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_risk_assessments_ad AFTER DELETE ON traffic_risk_assessments
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_risk_assessments', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'validation_id', OLD.validation_id, 'risk_score', OLD.risk_score, 'risk_category', OLD.risk_category, 'matched_signals', OLD.matched_signals, 'corroborated_signals', OLD.corroborated_signals, 'vpn_or_proxy_flag', OLD.vpn_or_proxy_flag, 'datacenter_flag', OLD.datacenter_flag, 'headless_flag', OLD.headless_flag, 'bot_flag', OLD.bot_flag, 'throttled_unit', OLD.throttled_unit, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_validations_bi BEFORE INSERT ON traffic_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_validations_bu BEFORE UPDATE ON traffic_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_traffic_validations_bd BEFORE DELETE ON traffic_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_validations_ai AFTER INSERT ON traffic_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_validations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'nonce', NEW.nonce, 'idempotency_key', NEW.idempotency_key, 'event_scope', NEW.event_scope, 'traffic_source', NEW.traffic_source, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'link_id', NEW.link_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'referrer_domain', NEW.referrer_domain, 'signature_valid', NEW.signature_valid, 'replay_blocked', NEW.replay_blocked, 'risk_score', NEW.risk_score, 'risk_category', NEW.risk_category, 'validation_status', NEW.validation_status, 'decision', NEW.decision, 'detection_reasons', NEW.detection_reasons, 'metadata', NEW.metadata, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_validations_au AFTER UPDATE ON traffic_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_validations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'nonce', NEW.nonce, 'idempotency_key', NEW.idempotency_key, 'event_scope', NEW.event_scope, 'traffic_source', NEW.traffic_source, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'link_id', NEW.link_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'country', NEW.country, 'device', NEW.device, 'referrer_domain', NEW.referrer_domain, 'signature_valid', NEW.signature_valid, 'replay_blocked', NEW.replay_blocked, 'risk_score', NEW.risk_score, 'risk_category', NEW.risk_category, 'validation_status', NEW.validation_status, 'decision', NEW.decision, 'detection_reasons', NEW.detection_reasons, 'metadata', NEW.metadata, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_traffic_validations_ad AFTER DELETE ON traffic_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('traffic_validations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'nonce', OLD.nonce, 'idempotency_key', OLD.idempotency_key, 'event_scope', OLD.event_scope, 'traffic_source', OLD.traffic_source, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'ad_unit_id', OLD.ad_unit_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'link_id', OLD.link_id, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'country', OLD.country, 'device', OLD.device, 'referrer_domain', OLD.referrer_domain, 'signature_valid', OLD.signature_valid, 'replay_blocked', OLD.replay_blocked, 'risk_score', OLD.risk_score, 'risk_category', OLD.risk_category, 'validation_status', OLD.validation_status, 'decision', OLD.decision, 'detection_reasons', OLD.detection_reasons, 'metadata', OLD.metadata, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_impression_validations_bi BEFORE INSERT ON impression_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_impression_validations_bu BEFORE UPDATE ON impression_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_impression_validations_bd BEFORE DELETE ON impression_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_impression_validations_ai AFTER INSERT ON impression_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('impression_validations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'ad_format', NEW.ad_format, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'view_ms', NEW.view_ms, 'viewport_visible', NEW.viewport_visible, 'risk_score', NEW.risk_score, 'status', NEW.status, 'fraud_reason', NEW.fraud_reason, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'publisher_share_micro', NEW.publisher_share_micro, 'is_fallback_ad', NEW.is_fallback_ad, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_impression_validations_au AFTER UPDATE ON impression_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('impression_validations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'ad_format', NEW.ad_format, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'view_ms', NEW.view_ms, 'viewport_visible', NEW.viewport_visible, 'risk_score', NEW.risk_score, 'status', NEW.status, 'fraud_reason', NEW.fraud_reason, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'publisher_share_micro', NEW.publisher_share_micro, 'is_fallback_ad', NEW.is_fallback_ad, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_impression_validations_ad AFTER DELETE ON impression_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('impression_validations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'validation_id', OLD.validation_id, 'idempotency_key', OLD.idempotency_key, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'ad_unit_id', OLD.ad_unit_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'ad_format', OLD.ad_format, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'view_ms', OLD.view_ms, 'viewport_visible', OLD.viewport_visible, 'risk_score', OLD.risk_score, 'status', OLD.status, 'fraud_reason', OLD.fraud_reason, 'advertiser_cost_micro', OLD.advertiser_cost_micro, 'publisher_share_micro', OLD.publisher_share_micro, 'is_fallback_ad', OLD.is_fallback_ad, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_click_validations_bi BEFORE INSERT ON click_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_click_validations_bu BEFORE UPDATE ON click_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_click_validations_bd BEFORE DELETE ON click_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_click_validations_ai AFTER INSERT ON click_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('click_validations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'click_scope', NEW.click_scope, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'link_id', NEW.link_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'click_delay_ms', NEW.click_delay_ms, 'risk_score', NEW.risk_score, 'status', NEW.status, 'fraud_reason', NEW.fraud_reason, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'publisher_share_micro', NEW.publisher_share_micro, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_click_validations_au AFTER UPDATE ON click_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('click_validations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'click_scope', NEW.click_scope, 'publisher_id', NEW.publisher_id, 'website_id', NEW.website_id, 'ad_unit_id', NEW.ad_unit_id, 'link_id', NEW.link_id, 'campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'session_id', NEW.session_id, 'ip_hash', NEW.ip_hash, 'click_delay_ms', NEW.click_delay_ms, 'risk_score', NEW.risk_score, 'status', NEW.status, 'fraud_reason', NEW.fraud_reason, 'advertiser_cost_micro', NEW.advertiser_cost_micro, 'publisher_share_micro', NEW.publisher_share_micro, 'expires_at_ms', NEW.expires_at_ms, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_click_validations_ad AFTER DELETE ON click_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('click_validations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'validation_id', OLD.validation_id, 'idempotency_key', OLD.idempotency_key, 'click_scope', OLD.click_scope, 'publisher_id', OLD.publisher_id, 'website_id', OLD.website_id, 'ad_unit_id', OLD.ad_unit_id, 'link_id', OLD.link_id, 'campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'session_id', OLD.session_id, 'ip_hash', OLD.ip_hash, 'click_delay_ms', OLD.click_delay_ms, 'risk_score', OLD.risk_score, 'status', OLD.status, 'fraud_reason', OLD.fraud_reason, 'advertiser_cost_micro', OLD.advertiser_cost_micro, 'publisher_share_micro', OLD.publisher_share_micro, 'expires_at_ms', OLD.expires_at_ms, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_validations_bi BEFORE INSERT ON revenue_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_validations_bu BEFORE UPDATE ON revenue_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_validations_bd BEFORE DELETE ON revenue_validations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_validations_ai AFTER INSERT ON revenue_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_validations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'advertiser_id', NEW.advertiser_id, 'campaign_id', NEW.campaign_id, 'ad_unit_id', NEW.ad_unit_id, 'link_id', NEW.link_id, 'source_type', NEW.source_type, 'gross_advertiser_micro', NEW.gross_advertiser_micro, 'publisher_amount_micro', NEW.publisher_amount_micro, 'platform_fee_micro', NEW.platform_fee_micro, 'risk_score', NEW.risk_score, 'status', NEW.status, 'reason', NEW.reason, 'reviewed_by', NEW.reviewed_by, 'review_note', NEW.review_note, 'released_at_ms', NEW.released_at_ms, 'reversed_at_ms', NEW.reversed_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'reconciliation_id', NEW.reconciliation_id, 'settlement_batch_id', NEW.settlement_batch_id, 'hourly_dedup_key', NEW.hourly_dedup_key, 'version', NEW.version), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_validations_au AFTER UPDATE ON revenue_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_validations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'validation_id', NEW.validation_id, 'idempotency_key', NEW.idempotency_key, 'publisher_id', NEW.publisher_id, 'advertiser_id', NEW.advertiser_id, 'campaign_id', NEW.campaign_id, 'ad_unit_id', NEW.ad_unit_id, 'link_id', NEW.link_id, 'source_type', NEW.source_type, 'gross_advertiser_micro', NEW.gross_advertiser_micro, 'publisher_amount_micro', NEW.publisher_amount_micro, 'platform_fee_micro', NEW.platform_fee_micro, 'risk_score', NEW.risk_score, 'status', NEW.status, 'reason', NEW.reason, 'reviewed_by', NEW.reviewed_by, 'review_note', NEW.review_note, 'released_at_ms', NEW.released_at_ms, 'reversed_at_ms', NEW.reversed_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'reconciliation_id', NEW.reconciliation_id, 'settlement_batch_id', NEW.settlement_batch_id, 'hourly_dedup_key', NEW.hourly_dedup_key, 'version', NEW.version), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_validations_ad AFTER DELETE ON revenue_validations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_validations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'validation_id', OLD.validation_id, 'idempotency_key', OLD.idempotency_key, 'publisher_id', OLD.publisher_id, 'advertiser_id', OLD.advertiser_id, 'campaign_id', OLD.campaign_id, 'ad_unit_id', OLD.ad_unit_id, 'link_id', OLD.link_id, 'source_type', OLD.source_type, 'gross_advertiser_micro', OLD.gross_advertiser_micro, 'publisher_amount_micro', OLD.publisher_amount_micro, 'platform_fee_micro', OLD.platform_fee_micro, 'risk_score', OLD.risk_score, 'status', OLD.status, 'reason', OLD.reason, 'reviewed_by', OLD.reviewed_by, 'review_note', OLD.review_note, 'released_at_ms', OLD.released_at_ms, 'reversed_at_ms', OLD.reversed_at_ms, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'reconciliation_id', OLD.reconciliation_id, 'settlement_batch_id', OLD.settlement_batch_id, 'hourly_dedup_key', OLD.hourly_dedup_key, 'version', OLD.version), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_traffic_quality_bi BEFORE INSERT ON publisher_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_traffic_quality_bu BEFORE UPDATE ON publisher_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_publisher_traffic_quality_bd BEFORE DELETE ON publisher_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_traffic_quality_ai AFTER INSERT ON publisher_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_traffic_quality', 'INSERT', json_object('publisher_id', NEW.publisher_id), json_object('publisher_id', NEW.publisher_id, 'total_events', NEW.total_events, 'valid_events', NEW.valid_events, 'suspicious_events', NEW.suspicious_events, 'invalid_events', NEW.invalid_events, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'quality_score', NEW.quality_score, 'avg_risk_score', NEW.avg_risk_score, 'pending_revenue_micro', NEW.pending_revenue_micro, 'validated_revenue_micro', NEW.validated_revenue_micro, 'rejected_revenue_micro', NEW.rejected_revenue_micro, 'throttled', NEW.throttled, 'throttle_reason', NEW.throttle_reason, 'throttled_until_ms', NEW.throttled_until_ms, 'last_event_at_ms', NEW.last_event_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'shortlink_score', NEW.shortlink_score, 'website_score', NEW.website_score, 'combined_score', NEW.combined_score, 'restored_points', NEW.restored_points, 'last_score_before', NEW.last_score_before, 'last_score_after', NEW.last_score_after, 'last_recovery_reason', NEW.last_recovery_reason, 'last_recovery_admin', NEW.last_recovery_admin, 'last_recovery_at_ms', NEW.last_recovery_at_ms, 'recovery_history_json', NEW.recovery_history_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_traffic_quality_au AFTER UPDATE ON publisher_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_traffic_quality', 'UPDATE', json_object('publisher_id', NEW.publisher_id), json_object('publisher_id', NEW.publisher_id, 'total_events', NEW.total_events, 'valid_events', NEW.valid_events, 'suspicious_events', NEW.suspicious_events, 'invalid_events', NEW.invalid_events, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'quality_score', NEW.quality_score, 'avg_risk_score', NEW.avg_risk_score, 'pending_revenue_micro', NEW.pending_revenue_micro, 'validated_revenue_micro', NEW.validated_revenue_micro, 'rejected_revenue_micro', NEW.rejected_revenue_micro, 'throttled', NEW.throttled, 'throttle_reason', NEW.throttle_reason, 'throttled_until_ms', NEW.throttled_until_ms, 'last_event_at_ms', NEW.last_event_at_ms, 'updated_at_ms', NEW.updated_at_ms, 'shortlink_score', NEW.shortlink_score, 'website_score', NEW.website_score, 'combined_score', NEW.combined_score, 'restored_points', NEW.restored_points, 'last_score_before', NEW.last_score_before, 'last_score_after', NEW.last_score_after, 'last_recovery_reason', NEW.last_recovery_reason, 'last_recovery_admin', NEW.last_recovery_admin, 'last_recovery_at_ms', NEW.last_recovery_at_ms, 'recovery_history_json', NEW.recovery_history_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_publisher_traffic_quality_ad AFTER DELETE ON publisher_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('publisher_traffic_quality', 'DELETE', json_object('publisher_id', OLD.publisher_id), json_object('publisher_id', OLD.publisher_id, 'total_events', OLD.total_events, 'valid_events', OLD.valid_events, 'suspicious_events', OLD.suspicious_events, 'invalid_events', OLD.invalid_events, 'valid_impressions', OLD.valid_impressions, 'invalid_impressions', OLD.invalid_impressions, 'valid_clicks', OLD.valid_clicks, 'invalid_clicks', OLD.invalid_clicks, 'quality_score', OLD.quality_score, 'avg_risk_score', OLD.avg_risk_score, 'pending_revenue_micro', OLD.pending_revenue_micro, 'validated_revenue_micro', OLD.validated_revenue_micro, 'rejected_revenue_micro', OLD.rejected_revenue_micro, 'throttled', OLD.throttled, 'throttle_reason', OLD.throttle_reason, 'throttled_until_ms', OLD.throttled_until_ms, 'last_event_at_ms', OLD.last_event_at_ms, 'updated_at_ms', OLD.updated_at_ms, 'shortlink_score', OLD.shortlink_score, 'website_score', OLD.website_score, 'combined_score', OLD.combined_score, 'restored_points', OLD.restored_points, 'last_score_before', OLD.last_score_before, 'last_score_after', OLD.last_score_after, 'last_recovery_reason', OLD.last_recovery_reason, 'last_recovery_admin', OLD.last_recovery_admin, 'last_recovery_at_ms', OLD.last_recovery_at_ms, 'recovery_history_json', OLD.recovery_history_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_campaign_traffic_quality_bi BEFORE INSERT ON campaign_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_campaign_traffic_quality_bu BEFORE UPDATE ON campaign_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_campaign_traffic_quality_bd BEFORE DELETE ON campaign_traffic_quality
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_campaign_traffic_quality_ai AFTER INSERT ON campaign_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('campaign_traffic_quality', 'INSERT', json_object('campaign_id', NEW.campaign_id), json_object('campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'total_events', NEW.total_events, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'suspicious_events', NEW.suspicious_events, 'quality_score', NEW.quality_score, 'protected_savings_micro', NEW.protected_savings_micro, 'adjusted_refund_micro', NEW.adjusted_refund_micro, 'last_event_at_ms', NEW.last_event_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_campaign_traffic_quality_au AFTER UPDATE ON campaign_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('campaign_traffic_quality', 'UPDATE', json_object('campaign_id', NEW.campaign_id), json_object('campaign_id', NEW.campaign_id, 'advertiser_id', NEW.advertiser_id, 'total_events', NEW.total_events, 'valid_impressions', NEW.valid_impressions, 'invalid_impressions', NEW.invalid_impressions, 'valid_clicks', NEW.valid_clicks, 'invalid_clicks', NEW.invalid_clicks, 'suspicious_events', NEW.suspicious_events, 'quality_score', NEW.quality_score, 'protected_savings_micro', NEW.protected_savings_micro, 'adjusted_refund_micro', NEW.adjusted_refund_micro, 'last_event_at_ms', NEW.last_event_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_campaign_traffic_quality_ad AFTER DELETE ON campaign_traffic_quality
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('campaign_traffic_quality', 'DELETE', json_object('campaign_id', OLD.campaign_id), json_object('campaign_id', OLD.campaign_id, 'advertiser_id', OLD.advertiser_id, 'total_events', OLD.total_events, 'valid_impressions', OLD.valid_impressions, 'invalid_impressions', OLD.invalid_impressions, 'valid_clicks', OLD.valid_clicks, 'invalid_clicks', OLD.invalid_clicks, 'suspicious_events', OLD.suspicious_events, 'quality_score', OLD.quality_score, 'protected_savings_micro', OLD.protected_savings_micro, 'adjusted_refund_micro', OLD.adjusted_refund_micro, 'last_event_at_ms', OLD.last_event_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_rules_bi BEFORE INSERT ON fraud_rules
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_rules_bu BEFORE UPDATE ON fraud_rules
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_rules_bd BEFORE DELETE ON fraud_rules
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_rules_ai AFTER INSERT ON fraud_rules
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_rules', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'rule_key', NEW.rule_key, 'name', NEW.name, 'category', NEW.category, 'description', NEW.description, 'enabled', NEW.enabled, 'weight', NEW.weight, 'threshold', NEW.threshold, 'rate_limit_window_sec', NEW.rate_limit_window_sec, 'rate_limit_max', NEW.rate_limit_max, 'sensitivity', NEW.sensitivity, 'priority', NEW.priority, 'action_on_match', NEW.action_on_match, 'config_json', NEW.config_json, 'updated_by', NEW.updated_by, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_rules_au AFTER UPDATE ON fraud_rules
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_rules', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'rule_key', NEW.rule_key, 'name', NEW.name, 'category', NEW.category, 'description', NEW.description, 'enabled', NEW.enabled, 'weight', NEW.weight, 'threshold', NEW.threshold, 'rate_limit_window_sec', NEW.rate_limit_window_sec, 'rate_limit_max', NEW.rate_limit_max, 'sensitivity', NEW.sensitivity, 'priority', NEW.priority, 'action_on_match', NEW.action_on_match, 'config_json', NEW.config_json, 'updated_by', NEW.updated_by, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_rules_ad AFTER DELETE ON fraud_rules
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_rules', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'rule_key', OLD.rule_key, 'name', OLD.name, 'category', OLD.category, 'description', OLD.description, 'enabled', OLD.enabled, 'weight', OLD.weight, 'threshold', OLD.threshold, 'rate_limit_window_sec', OLD.rate_limit_window_sec, 'rate_limit_max', OLD.rate_limit_max, 'sensitivity', OLD.sensitivity, 'priority', OLD.priority, 'action_on_match', OLD.action_on_match, 'config_json', OLD.config_json, 'updated_by', OLD.updated_by, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_blacklist_bi BEFORE INSERT ON fraud_blacklist
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_blacklist_bu BEFORE UPDATE ON fraud_blacklist
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_blacklist_bd BEFORE DELETE ON fraud_blacklist
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_blacklist_ai AFTER INSERT ON fraud_blacklist
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_blacklist', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'entry_type', NEW.entry_type, 'value', NEW.value, 'normalized_value', NEW.normalized_value, 'reason', NEW.reason, 'severity', NEW.severity, 'rule_pattern', NEW.rule_pattern, 'active', NEW.active, 'expires_at_ms', NEW.expires_at_ms, 'created_by', NEW.created_by, 'metadata', NEW.metadata, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_blacklist_au AFTER UPDATE ON fraud_blacklist
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_blacklist', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'entry_type', NEW.entry_type, 'value', NEW.value, 'normalized_value', NEW.normalized_value, 'reason', NEW.reason, 'severity', NEW.severity, 'rule_pattern', NEW.rule_pattern, 'active', NEW.active, 'expires_at_ms', NEW.expires_at_ms, 'created_by', NEW.created_by, 'metadata', NEW.metadata, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_blacklist_ad AFTER DELETE ON fraud_blacklist
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_blacklist', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'entry_type', OLD.entry_type, 'value', OLD.value, 'normalized_value', OLD.normalized_value, 'reason', OLD.reason, 'severity', OLD.severity, 'rule_pattern', OLD.rule_pattern, 'active', OLD.active, 'expires_at_ms', OLD.expires_at_ms, 'created_by', OLD.created_by, 'metadata', OLD.metadata, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_investigations_bi BEFORE INSERT ON fraud_investigations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_investigations_bu BEFORE UPDATE ON fraud_investigations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_investigations_bd BEFORE DELETE ON fraud_investigations
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_investigations_ai AFTER INSERT ON fraud_investigations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_investigations', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'validation_id', NEW.validation_id, 'severity', NEW.severity, 'status', NEW.status, 'title', NEW.title, 'summary', NEW.summary, 'evidence_json', NEW.evidence_json, 'resolution_action', NEW.resolution_action, 'resolution_reason', NEW.resolution_reason, 'assigned_admin_id', NEW.assigned_admin_id, 'resolved_by', NEW.resolved_by, 'resolved_at_ms', NEW.resolved_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_investigations_au AFTER UPDATE ON fraud_investigations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_investigations', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'publisher_id', NEW.publisher_id, 'campaign_id', NEW.campaign_id, 'validation_id', NEW.validation_id, 'severity', NEW.severity, 'status', NEW.status, 'title', NEW.title, 'summary', NEW.summary, 'evidence_json', NEW.evidence_json, 'resolution_action', NEW.resolution_action, 'resolution_reason', NEW.resolution_reason, 'assigned_admin_id', NEW.assigned_admin_id, 'resolved_by', NEW.resolved_by, 'resolved_at_ms', NEW.resolved_at_ms, 'created_at_ms', NEW.created_at_ms, 'updated_at_ms', NEW.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_investigations_ad AFTER DELETE ON fraud_investigations
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_investigations', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'target_type', OLD.target_type, 'target_id', OLD.target_id, 'publisher_id', OLD.publisher_id, 'campaign_id', OLD.campaign_id, 'validation_id', OLD.validation_id, 'severity', OLD.severity, 'status', OLD.status, 'title', OLD.title, 'summary', OLD.summary, 'evidence_json', OLD.evidence_json, 'resolution_action', OLD.resolution_action, 'resolution_reason', OLD.resolution_reason, 'assigned_admin_id', OLD.assigned_admin_id, 'resolved_by', OLD.resolved_by, 'resolved_at_ms', OLD.resolved_at_ms, 'created_at_ms', OLD.created_at_ms, 'updated_at_ms', OLD.updated_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_audit_logs_bi BEFORE INSERT ON fraud_audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_audit_logs_bu BEFORE UPDATE ON fraud_audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_fraud_audit_logs_bd BEFORE DELETE ON fraud_audit_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_audit_logs_ai AFTER INSERT ON fraud_audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_audit_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'action', NEW.action, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'publisher_id', NEW.publisher_id, 'advertiser_id', NEW.advertiser_id, 'campaign_id', NEW.campaign_id, 'reason', NEW.reason, 'amount_micro', NEW.amount_micro, 'details_json', NEW.details_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_audit_logs_au AFTER UPDATE ON fraud_audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_audit_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'actor_id', NEW.actor_id, 'actor_role', NEW.actor_role, 'action', NEW.action, 'target_type', NEW.target_type, 'target_id', NEW.target_id, 'publisher_id', NEW.publisher_id, 'advertiser_id', NEW.advertiser_id, 'campaign_id', NEW.campaign_id, 'reason', NEW.reason, 'amount_micro', NEW.amount_micro, 'details_json', NEW.details_json, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_fraud_audit_logs_ad AFTER DELETE ON fraud_audit_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('fraud_audit_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'actor_id', OLD.actor_id, 'actor_role', OLD.actor_role, 'action', OLD.action, 'target_type', OLD.target_type, 'target_id', OLD.target_id, 'publisher_id', OLD.publisher_id, 'advertiser_id', OLD.advertiser_id, 'campaign_id', OLD.campaign_id, 'reason', OLD.reason, 'amount_micro', OLD.amount_micro, 'details_json', OLD.details_json, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_settlement_batches_bi BEFORE INSERT ON revenue_settlement_batches
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_settlement_batches_bu BEFORE UPDATE ON revenue_settlement_batches
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_revenue_settlement_batches_bd BEFORE DELETE ON revenue_settlement_batches
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_settlement_batches_ai AFTER INSERT ON revenue_settlement_batches
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_settlement_batches', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'batch_date', NEW.batch_date, 'trigger_source', NEW.trigger_source, 'actor_id', NEW.actor_id, 'status', NEW.status, 'released_count', NEW.released_count, 'released_pub_micro', NEW.released_pub_micro, 'released_adv_micro', NEW.released_adv_micro, 'rejected_count', NEW.rejected_count, 'rejected_pub_micro', NEW.rejected_pub_micro, 'total_advertiser_spend_micro', NEW.total_advertiser_spend_micro, 'total_publisher_net_micro', NEW.total_publisher_net_micro, 'total_platform_fee_micro', NEW.total_platform_fee_micro, 'reconciliation_diff_micro', NEW.reconciliation_diff_micro, 'reconciliation_status', NEW.reconciliation_status, 'summary_json', NEW.summary_json, 'error_message', NEW.error_message, 'started_at_ms', NEW.started_at_ms, 'completed_at_ms', NEW.completed_at_ms, 'created_at_ms', NEW.created_at_ms, 'owner_run_id', NEW.owner_run_id, 'cutoff_created_at_ms', NEW.cutoff_created_at_ms, 'release_cutoff_ms', NEW.release_cutoff_ms, 'reject_cutoff_ms', NEW.reject_cutoff_ms, 'cursor_created_at_ms', NEW.cursor_created_at_ms, 'cursor_id', NEW.cursor_id, 'sweep_pass', NEW.sweep_pass, 'finalize_attempt_seq', NEW.finalize_attempt_seq, 'finalize_idempotency_key', NEW.finalize_idempotency_key, 'discrepancy_details_json', NEW.discrepancy_details_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_settlement_batches_au AFTER UPDATE ON revenue_settlement_batches
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_settlement_batches', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'batch_date', NEW.batch_date, 'trigger_source', NEW.trigger_source, 'actor_id', NEW.actor_id, 'status', NEW.status, 'released_count', NEW.released_count, 'released_pub_micro', NEW.released_pub_micro, 'released_adv_micro', NEW.released_adv_micro, 'rejected_count', NEW.rejected_count, 'rejected_pub_micro', NEW.rejected_pub_micro, 'total_advertiser_spend_micro', NEW.total_advertiser_spend_micro, 'total_publisher_net_micro', NEW.total_publisher_net_micro, 'total_platform_fee_micro', NEW.total_platform_fee_micro, 'reconciliation_diff_micro', NEW.reconciliation_diff_micro, 'reconciliation_status', NEW.reconciliation_status, 'summary_json', NEW.summary_json, 'error_message', NEW.error_message, 'started_at_ms', NEW.started_at_ms, 'completed_at_ms', NEW.completed_at_ms, 'created_at_ms', NEW.created_at_ms, 'owner_run_id', NEW.owner_run_id, 'cutoff_created_at_ms', NEW.cutoff_created_at_ms, 'release_cutoff_ms', NEW.release_cutoff_ms, 'reject_cutoff_ms', NEW.reject_cutoff_ms, 'cursor_created_at_ms', NEW.cursor_created_at_ms, 'cursor_id', NEW.cursor_id, 'sweep_pass', NEW.sweep_pass, 'finalize_attempt_seq', NEW.finalize_attempt_seq, 'finalize_idempotency_key', NEW.finalize_idempotency_key, 'discrepancy_details_json', NEW.discrepancy_details_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_revenue_settlement_batches_ad AFTER DELETE ON revenue_settlement_batches
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('revenue_settlement_batches', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'batch_date', OLD.batch_date, 'trigger_source', OLD.trigger_source, 'actor_id', OLD.actor_id, 'status', OLD.status, 'released_count', OLD.released_count, 'released_pub_micro', OLD.released_pub_micro, 'released_adv_micro', OLD.released_adv_micro, 'rejected_count', OLD.rejected_count, 'rejected_pub_micro', OLD.rejected_pub_micro, 'total_advertiser_spend_micro', OLD.total_advertiser_spend_micro, 'total_publisher_net_micro', OLD.total_publisher_net_micro, 'total_platform_fee_micro', OLD.total_platform_fee_micro, 'reconciliation_diff_micro', OLD.reconciliation_diff_micro, 'reconciliation_status', OLD.reconciliation_status, 'summary_json', OLD.summary_json, 'error_message', OLD.error_message, 'started_at_ms', OLD.started_at_ms, 'completed_at_ms', OLD.completed_at_ms, 'created_at_ms', OLD.created_at_ms, 'owner_run_id', OLD.owner_run_id, 'cutoff_created_at_ms', OLD.cutoff_created_at_ms, 'release_cutoff_ms', OLD.release_cutoff_ms, 'reject_cutoff_ms', OLD.reject_cutoff_ms, 'cursor_created_at_ms', OLD.cursor_created_at_ms, 'cursor_id', OLD.cursor_id, 'sweep_pass', OLD.sweep_pass, 'finalize_attempt_seq', OLD.finalize_attempt_seq, 'finalize_idempotency_key', OLD.finalize_idempotency_key, 'discrepancy_details_json', OLD.discrepancy_details_json), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS trg_fence_postgres_error_logs_bi BEFORE INSERT ON postgres_error_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_postgres_error_logs_bu BEFORE UPDATE ON postgres_error_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_fence_postgres_error_logs_bd BEFORE DELETE ON postgres_error_logs
BEGIN SELECT RAISE(ABORT, 'ERR_D1_READ_ONLY_FENCED') WHERE COALESCE((SELECT mode FROM db_writer_fence WHERE id = 1), 'd1_read_only_drain') <> 'd1_active'; END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_postgres_error_logs_ai AFTER INSERT ON postgres_error_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('postgres_error_logs', 'INSERT', json_object('id', NEW.id), json_object('id', NEW.id, 'pg_code', NEW.pg_code, 'operation', NEW.operation, 'table_name', NEW.table_name, 'message', NEW.message, 'detail', NEW.detail, 'context_json', NEW.context_json, 'auto_healed', NEW.auto_healed, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_postgres_error_logs_au AFTER UPDATE ON postgres_error_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('postgres_error_logs', 'UPDATE', json_object('id', NEW.id), json_object('id', NEW.id, 'pg_code', NEW.pg_code, 'operation', NEW.operation, 'table_name', NEW.table_name, 'message', NEW.message, 'detail', NEW.detail, 'context_json', NEW.context_json, 'auto_healed', NEW.auto_healed, 'created_at_ms', NEW.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS trg_cdc_postgres_error_logs_ad AFTER DELETE ON postgres_error_logs
BEGIN
  INSERT INTO cdc_change_journal (table_name, op, pk_json, row_snapshot_json, committed_at_ms)
  VALUES ('postgres_error_logs', 'DELETE', json_object('id', OLD.id), json_object('id', OLD.id, 'pg_code', OLD.pg_code, 'operation', OLD.operation, 'table_name', OLD.table_name, 'message', OLD.message, 'detail', OLD.detail, 'context_json', OLD.context_json, 'auto_healed', OLD.auto_healed, 'created_at_ms', OLD.created_at_ms), CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
