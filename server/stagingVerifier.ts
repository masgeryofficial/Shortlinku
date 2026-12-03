import crypto from 'crypto';
import { Pool } from 'pg';

export interface RedactedDbTarget {
  configured: boolean;
  envVarUsed: 'DATABASE_URL_STAGING' | 'STAGING_DATABASE_URL' | 'DATABASE_URL' | 'none';
  host: string;
  port: string;
  database: string;
  sslMode: string;
  sslEnabled: boolean;
  isNeonHost: boolean;
}

export interface StagingTableInspection {
  table: string;
  module: string;
  exists: boolean;
  columnCount: number;
  requiredColumns: string[];
  missingColumns: string[];
  hasPrimaryKey: boolean;
  foreignKeys: string[];
  uniqueConstraints: string[];
  indexes: string[];
  missingIndexes: string[];
  selectSmokeOk: boolean;
  selectSmokeError?: string;
  rowCount: number | null;
}

export interface StagingModuleAudit {
  module: string;
  tables: string[];
  existingCount: number;
  totalTables: number;
  missingTables: string[];
  missingColumnsCount: number;
  missingIndexesCount: number;
  ready: boolean;
}

export interface StagingMigrationPlanItem {
  id: string;
  table: string;
  module: string;
  reason: string;
  statementType: 'CREATE_TABLE_IF_NOT_EXISTS' | 'ADD_COLUMN_IF_NOT_EXISTS' | 'CREATE_INDEX_IF_NOT_EXISTS';
  sql: string;
}

export interface StagingMigrationExecutionItem {
  id: string;
  table: string;
  statementType: string;
  status: 'succeeded' | 'failed';
  error?: string;
}

export interface StagingInspectionResult {
  checkedAt: string;
  stagingTarget: RedactedDbTarget;
  productionTarget: RedactedDbTarget;
  isDistinctFromProduction: boolean;
  isolationMessage: string;
  select1Ok: boolean;
  select1Value: number | null;
  connectedDatabase: string | null;
  serverAddr: string | null;
  pgVersion: string | null;
  serverTime: string | null;
  totalExpectedTables: number;
  existingExpectedTables: number;
  allPublicTables: string[];
  unexpectedOrDuplicateTables: string[];
  schemaMigrationsTableExists: boolean;
  appliedSchemaMigrationsCount: number;
  tables: StagingTableInspection[];
  modules: StagingModuleAudit[];
  schemaReady: boolean;
  missingTables: string[];
  missingColumnsTotal: number;
  missingIndexesTotal: number;
  selectSmokePassedCount: number;
  selectSmokeFailedTables: Array<{ table: string; error: string }>;
  migrationPlan: StagingMigrationPlanItem[];
}

export interface StagingCrudStepResult {
  entity: string;
  insertOk: boolean;
  selectOk: boolean;
  updateOk: boolean;
  reconnectSelectOk: boolean;
  deleteOk: boolean;
  detail: string;
}

export interface StagingCrudVerificationResult {
  executedAt: string;
  runId: string;
  stagingTarget: RedactedDbTarget;
  productionTarget: RedactedDbTarget;
  isDistinctFromProduction: boolean;
  isolationMessage: string;
  schemaReadyBeforeCrud: boolean;
  schemaReadyAfterMigration: boolean;
  migrationExecuted: boolean;
  abortedNeedsApproval: boolean;
  migrationPlan: StagingMigrationPlanItem[];
  appliedMigrations: StagingMigrationExecutionItem[];
  failedMigrations: StagingMigrationExecutionItem[];
  inspectionAfter?: StagingInspectionResult;
  steps: StagingCrudStepResult[];
  reconnectPersistenceOk: boolean;
  cleanupOk: boolean;
  remainingDummyRows: number;
  overallPassed: boolean;
  error?: string;
}

interface IndexSpec {
  name: string;
  sql: string;
}

interface TableSpec {
  table: string;
  module: string;
  createSql: string;
  columns: Record<string, string>;
  indexes?: IndexSpec[];
}

function buildAlterSql(table: string, columns: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [col, def] of Object.entries(columns)) {
    out[col] = `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${def}`;
  }
  return out;
}

// Canonical schema matching server/db.ts MIGRATION_STATEMENTS & all backend SQL queries (50 tables across 18 modules)
const STAGING_TABLE_SPECS: TableSpec[] = [
  // 1. Users & Autentikasi (+ Publisher Earnings & Advertiser Balances)
  {
    table: 'users',
    module: '1. Users, Autentikasi & Saldo Publisher/Advertiser',
    createSql: `CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'publisher',
  admin_sub_role TEXT,
  active_workspace TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  available_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
  pending_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
  total_paid NUMERIC(18, 6) NOT NULL DEFAULT 0,
  total_earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
  advertiser_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
  promo_credit_balance NUMERIC(18, 6) NOT NULL DEFAULT 0,
  referral_code TEXT NOT NULL DEFAULT '',
  referred_by TEXT,
  country TEXT DEFAULT 'Indonesia',
  phone TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  avatar_data_url TEXT,
  custom_cpm_override NUMERIC(10, 4) DEFAULT 0,
  identity_verified BOOLEAN NOT NULL DEFAULT false,
  identity_verification_status TEXT DEFAULT 'unverified',
  identity_verified_at TIMESTAMPTZ,
  identity_verification_id TEXT,
  identity_reviewed_by_type TEXT,
  identity_rejection_reason TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  email_verified_at TIMESTAMPTZ,
  account_status TEXT NOT NULL DEFAULT 'active',
  deletion_status TEXT DEFAULT 'none',
  deletion_requested_at TIMESTAMPTZ,
  deletion_scheduled_at TIMESTAMPTZ,
  deactivated_at TIMESTAMPTZ,
  reactivated_at TIMESTAMPTZ,
  deletion_cancelled_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  violation_count INTEGER NOT NULL DEFAULT 0,
  suspend_days INTEGER NOT NULL DEFAULT 0,
  suspended_until_ms BIGINT NOT NULL DEFAULT 0,
  ban_type TEXT DEFAULT '',
  moderation_reason TEXT DEFAULT '',
  session_epoch INTEGER NOT NULL DEFAULT 1,
  low_balance_threshold NUMERIC(18, 2) DEFAULT 10,
  low_balance_alert_enabled BOOLEAN DEFAULT false,
  premium_plan_id TEXT,
  premium_expires_at TIMESTAMPTZ,
  password_hash TEXT DEFAULT '',
  local_password_override BOOLEAN NOT NULL DEFAULT false,
  password_updated_at TIMESTAMPTZ,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      uid: 'TEXT',
      username: `TEXT NOT NULL DEFAULT ''`,
      email: `TEXT NOT NULL DEFAULT ''`,
      full_name: `TEXT NOT NULL DEFAULT ''`,
      role: `TEXT NOT NULL DEFAULT 'publisher'`,
      admin_sub_role: 'TEXT',
      active_workspace: 'TEXT',
      status: `TEXT NOT NULL DEFAULT 'active'`,
      available_balance: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      pending_balance: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      total_paid: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      total_earnings: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      advertiser_balance: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      promo_credit_balance: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      referral_code: `TEXT NOT NULL DEFAULT ''`,
      referred_by: 'TEXT',
      country: `TEXT DEFAULT 'Indonesia'`,
      phone: `TEXT DEFAULT ''`,
      avatar_url: `TEXT DEFAULT ''`,
      avatar_data_url: 'TEXT',
      custom_cpm_override: 'NUMERIC(10, 4) DEFAULT 0',
      identity_verified: 'BOOLEAN NOT NULL DEFAULT false',
      identity_verification_status: `TEXT DEFAULT 'unverified'`,
      identity_verified_at: 'TIMESTAMPTZ',
      identity_verification_id: 'TEXT',
      identity_reviewed_by_type: 'TEXT',
      identity_rejection_reason: 'TEXT',
      email_verified: 'BOOLEAN NOT NULL DEFAULT false',
      email_verified_at: 'TIMESTAMPTZ',
      account_status: `TEXT NOT NULL DEFAULT 'active'`,
      deletion_status: `TEXT DEFAULT 'none'`,
      deletion_requested_at: 'TIMESTAMPTZ',
      deletion_scheduled_at: 'TIMESTAMPTZ',
      deactivated_at: 'TIMESTAMPTZ',
      reactivated_at: 'TIMESTAMPTZ',
      deletion_cancelled_at: 'TIMESTAMPTZ',
      deleted_at: 'TIMESTAMPTZ',
      violation_count: 'INTEGER NOT NULL DEFAULT 0',
      suspend_days: 'INTEGER NOT NULL DEFAULT 0',
      suspended_until_ms: 'BIGINT NOT NULL DEFAULT 0',
      ban_type: `TEXT DEFAULT ''`,
      moderation_reason: `TEXT DEFAULT ''`,
      session_epoch: 'INTEGER NOT NULL DEFAULT 1',
      low_balance_threshold: 'NUMERIC(18, 2) DEFAULT 10',
      low_balance_alert_enabled: 'BOOLEAN DEFAULT false',
      premium_plan_id: 'TEXT',
      premium_expires_at: 'TIMESTAMPTZ',
      password_hash: `TEXT DEFAULT ''`,
      local_password_override: 'BOOLEAN NOT NULL DEFAULT false',
      password_updated_at: 'TIMESTAMPTZ',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_users_email_lower', sql: `CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email)) WHERE email <> ''` },
      { name: 'idx_users_role', sql: `CREATE INDEX IF NOT EXISTS idx_users_role ON users (role)` },
      { name: 'idx_users_status', sql: `CREATE INDEX IF NOT EXISTS idx_users_status ON users (status)` },
      { name: 'idx_users_account_status', sql: `CREATE INDEX IF NOT EXISTS idx_users_account_status ON users (account_status)` },
      { name: 'idx_users_referral_code', sql: `CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users (referral_code) WHERE referral_code <> ''` },
    ],
  },
  {
    table: 'user_sessions',
    module: '1. Users, Autentikasi & Saldo Publisher/Advertiser',
    createSql: `CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT false,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      session_id: 'TEXT',
      uid: `TEXT NOT NULL DEFAULT ''`,
      revoked: 'BOOLEAN NOT NULL DEFAULT false',
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      last_active_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_user_sessions_uid', sql: `CREATE INDEX IF NOT EXISTS idx_user_sessions_uid ON user_sessions (uid)` }],
  },
  {
    table: 'email_activations',
    module: '1. Users, Autentikasi & Saldo Publisher/Advertiser',
    createSql: `CREATE TABLE IF NOT EXISTS email_activations (
  uid TEXT PRIMARY KEY,
  email TEXT DEFAULT '',
  token_hash TEXT DEFAULT '',
  expires_at_ms BIGINT NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      uid: 'TEXT',
      email: `TEXT DEFAULT ''`,
      token_hash: `TEXT DEFAULT ''`,
      expires_at_ms: 'BIGINT NOT NULL DEFAULT 0',
      used_at: 'TIMESTAMPTZ',
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },

  // 2. Password Reset Tokens
  {
    table: 'password_reset_tokens',
    module: '2. Password Reset Tokens',
    createSql: `CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_ip TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      token_hash: `TEXT NOT NULL DEFAULT ''`,
      uid: `TEXT NOT NULL DEFAULT ''`,
      email: `TEXT NOT NULL DEFAULT ''`,
      expires_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      used_at: 'TIMESTAMPTZ',
      created_ip: `TEXT DEFAULT ''`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_password_reset_tokens_email', sql: `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_email ON password_reset_tokens (LOWER(email), created_at DESC)` },
      { name: 'idx_password_reset_tokens_uid', sql: `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_uid ON password_reset_tokens (uid, created_at DESC)` },
      { name: 'idx_password_reset_tokens_expires', sql: `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires ON password_reset_tokens (expires_at)` },
    ],
  },

  // 3. Support Tickets
  {
    table: 'support_tickets',
    module: '3. Support Tickets',
    createSql: `CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_code TEXT DEFAULT '',
  user_id TEXT NOT NULL,
  user_name TEXT DEFAULT '',
  user_email TEXT DEFAULT '',
  user_role TEXT DEFAULT 'user',
  subject TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'general',
  priority TEXT DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  assigned_to TEXT DEFAULT '',
  assigned_admin_name TEXT DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  closed_at TIMESTAMPTZ,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      ticket_code: `TEXT DEFAULT ''`,
      user_id: `TEXT NOT NULL DEFAULT ''`,
      user_name: `TEXT DEFAULT ''`,
      user_email: `TEXT DEFAULT ''`,
      user_role: `TEXT DEFAULT 'user'`,
      subject: `TEXT NOT NULL DEFAULT ''`,
      category: `TEXT DEFAULT 'general'`,
      priority: `TEXT DEFAULT 'medium'`,
      status: `TEXT NOT NULL DEFAULT 'open'`,
      assigned_to: `TEXT DEFAULT ''`,
      assigned_admin_name: `TEXT DEFAULT ''`,
      attachments_json: `JSONB NOT NULL DEFAULT '[]'::jsonb`,
      closed_at: 'TIMESTAMPTZ',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_support_tickets_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets (user_id)` },
      { name: 'idx_support_tickets_status', sql: `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status)` },
      { name: 'idx_support_tickets_updated_at', sql: `CREATE INDEX IF NOT EXISTS idx_support_tickets_updated_at ON support_tickets (updated_at DESC)` },
    ],
  },

  // 4. Support Chat Messages & Live Chat
  {
    table: 'support_chat_messages',
    module: '4. Support Chat Messages & Live Chat',
    createSql: `CREATE TABLE IF NOT EXISTS support_chat_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  sender_role TEXT NOT NULL DEFAULT 'user',
  message TEXT NOT NULL DEFAULT '',
  is_internal_note BOOLEAN NOT NULL DEFAULT false,
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      ticket_id: `TEXT NOT NULL DEFAULT ''`,
      sender_id: `TEXT NOT NULL DEFAULT ''`,
      sender_name: `TEXT DEFAULT ''`,
      sender_role: `TEXT NOT NULL DEFAULT 'user'`,
      message: `TEXT NOT NULL DEFAULT ''`,
      is_internal_note: 'BOOLEAN NOT NULL DEFAULT false',
      attachments_json: `JSONB NOT NULL DEFAULT '[]'::jsonb`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_support_chat_ticket_id', sql: `CREATE INDEX IF NOT EXISTS idx_support_chat_ticket_id ON support_chat_messages (ticket_id, created_at ASC)` },
    ],
  },
  {
    table: 'live_chat_sessions',
    module: '4. Support Chat Messages & Live Chat',
    createSql: `CREATE TABLE IF NOT EXISTS live_chat_sessions (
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
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      session_code: `TEXT NOT NULL DEFAULT ''`,
      user_id: `TEXT NOT NULL DEFAULT ''`,
      user_name: `TEXT NOT NULL DEFAULT ''`,
      user_email: `TEXT NOT NULL DEFAULT ''`,
      user_role: `TEXT NOT NULL DEFAULT 'user'`,
      status: `TEXT NOT NULL DEFAULT 'waiting'`,
      assigned_admin_id: `TEXT DEFAULT ''`,
      assigned_admin_name: `TEXT DEFAULT ''`,
      user_presence: `TEXT NOT NULL DEFAULT 'offline'`,
      admin_presence: `TEXT NOT NULL DEFAULT 'offline'`,
      unread_for_admin: 'INTEGER NOT NULL DEFAULT 0',
      unread_for_user: 'INTEGER NOT NULL DEFAULT 0',
      last_message: `TEXT DEFAULT ''`,
      last_sender_role: `TEXT DEFAULT 'user'`,
      last_message_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      started_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      ended_at: 'TIMESTAMPTZ',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_live_chat_sessions_user', sql: `CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_user ON live_chat_sessions (user_id, updated_at DESC)` },
      { name: 'idx_live_chat_sessions_status', sql: `CREATE INDEX IF NOT EXISTS idx_live_chat_sessions_status ON live_chat_sessions (status, updated_at DESC)` },
    ],
  },
  {
    table: 'live_chat_messages',
    module: '4. Support Chat Messages & Live Chat',
    createSql: `CREATE TABLE IF NOT EXISTS live_chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES live_chat_sessions(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_role TEXT NOT NULL DEFAULT 'user',
  message TEXT NOT NULL DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  read_by_admin BOOLEAN NOT NULL DEFAULT false,
  read_by_user BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      session_id: `TEXT NOT NULL DEFAULT ''`,
      sender_id: `TEXT NOT NULL DEFAULT ''`,
      sender_name: `TEXT NOT NULL DEFAULT ''`,
      sender_role: `TEXT NOT NULL DEFAULT 'user'`,
      message: `TEXT NOT NULL DEFAULT ''`,
      attachments_json: `JSONB NOT NULL DEFAULT '[]'::jsonb`,
      read_by_admin: 'BOOLEAN NOT NULL DEFAULT false',
      read_by_user: 'BOOLEAN NOT NULL DEFAULT false',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_live_chat_messages_session', sql: `CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session ON live_chat_messages (session_id, created_at ASC)` },
    ],
  },

  // 5. Notifications (canonical server/db.ts schema: read flags stored in notification_reads & extra_data JSONB)
  {
    table: 'notifications',
    module: '5. Notifications',
    createSql: `CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'all',
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  role_context TEXT DEFAULT 'both',
  category TEXT DEFAULT 'system',
  target_tab TEXT DEFAULT '',
  related_id TEXT DEFAULT '',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT 'all'`,
      type: `TEXT NOT NULL DEFAULT 'system'`,
      title: `TEXT NOT NULL DEFAULT ''`,
      message: `TEXT NOT NULL DEFAULT ''`,
      role_context: `TEXT DEFAULT 'both'`,
      category: `TEXT DEFAULT 'system'`,
      target_tab: `TEXT DEFAULT ''`,
      related_id: `TEXT DEFAULT ''`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_notifications_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications (user_id)` },
      { name: 'idx_notifications_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC)` },
    ],
  },
  {
    table: 'notification_reads',
    module: '5. Notifications',
    createSql: `CREATE TABLE IF NOT EXISTS notification_reads (
  user_id TEXT NOT NULL,
  notification_id TEXT NOT NULL,
  role_context TEXT NOT NULL DEFAULT 'both',
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, notification_id, role_context)
)`,
    columns: {
      user_id: 'TEXT',
      notification_id: 'TEXT',
      role_context: `TEXT NOT NULL DEFAULT 'both'`,
      read_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },

  // 6. Email Templates & Delivery
  {
    table: 'email_templates',
    module: '6. Email Templates & Pengiriman Email',
    createSql: `CREATE TABLE IF NOT EXISTS email_templates (
  template_key TEXT PRIMARY KEY,
  role_group TEXT NOT NULL DEFAULT 'publisher',
  category TEXT NOT NULL DEFAULT 'announcement',
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  design_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 2,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      template_key: 'TEXT',
      role_group: `TEXT NOT NULL DEFAULT 'publisher'`,
      category: `TEXT NOT NULL DEFAULT 'announcement'`,
      subject: `TEXT NOT NULL DEFAULT ''`,
      html: `TEXT NOT NULL DEFAULT ''`,
      enabled: 'BOOLEAN NOT NULL DEFAULT true',
      design_config: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      version: 'INTEGER NOT NULL DEFAULT 2',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_email_templates_role_group', sql: `CREATE INDEX IF NOT EXISTS idx_email_templates_role_group ON email_templates (role_group)` },
    ],
  },
  {
    table: 'email_queue',
    module: '6. Email Templates & Pengiriman Email',
    createSql: `CREATE TABLE IF NOT EXISTS email_queue (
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
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
)`,
    columns: {
      id: 'TEXT',
      template_key: `TEXT NOT NULL DEFAULT 'system'`,
      recipient: `TEXT NOT NULL DEFAULT ''`,
      subject: `TEXT NOT NULL DEFAULT ''`,
      html: `TEXT NOT NULL DEFAULT ''`,
      text_body: `TEXT NOT NULL DEFAULT ''`,
      dedup_key: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending'`,
      attempts: 'INTEGER NOT NULL DEFAULT 0',
      max_attempts: 'INTEGER NOT NULL DEFAULT 3',
      last_error: `TEXT DEFAULT ''`,
      next_attempt_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      sent_at: 'TIMESTAMPTZ',
    },
    indexes: [
      { name: 'idx_email_queue_status_next', sql: `CREATE INDEX IF NOT EXISTS idx_email_queue_status_next ON email_queue (status, next_attempt_at ASC)` },
      { name: 'idx_email_queue_dedup', sql: `CREATE INDEX IF NOT EXISTS idx_email_queue_dedup ON email_queue (dedup_key, created_at DESC)` },
    ],
  },
  {
    table: 'email_logs',
    module: '6. Email Templates & Pengiriman Email',
    createSql: `CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  template_type TEXT DEFAULT 'system',
  recipient TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'success',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      template_type: `TEXT DEFAULT 'system'`,
      recipient: `TEXT NOT NULL DEFAULT ''`,
      subject: `TEXT NOT NULL DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'success'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      timestamp: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_email_logs_timestamp', sql: `CREATE INDEX IF NOT EXISTS idx_email_logs_timestamp ON email_logs (timestamp DESC)` }],
  },
  {
    table: 'email_preferences',
    module: '6. Email Templates & Pengiriman Email',
    createSql: `CREATE TABLE IF NOT EXISTS email_preferences (
  email TEXT PRIMARY KEY,
  user_id TEXT DEFAULT '',
  promo_opt_out BOOLEAN NOT NULL DEFAULT false,
  weekly_digest_opt_out BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      email: 'TEXT',
      user_id: `TEXT DEFAULT ''`,
      promo_opt_out: 'BOOLEAN NOT NULL DEFAULT false',
      weekly_digest_opt_out: 'BOOLEAN NOT NULL DEFAULT false',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_email_preferences_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_email_preferences_user_id ON email_preferences (user_id)` }],
  },

  // 7. Branding, Logo & Banner
  {
    table: 'email_branding_config',
    module: '7. Branding, Logo & Banner',
    createSql: `CREATE TABLE IF NOT EXISTS email_branding_config (
  id TEXT PRIMARY KEY,
  logo_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#2563eb',
  header_bg_color TEXT NOT NULL DEFAULT '#eff6ff',
  footer_text TEXT NOT NULL DEFAULT '',
  apply_globally BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      logo_url: `TEXT NOT NULL DEFAULT ''`,
      banner_url: `TEXT NOT NULL DEFAULT ''`,
      primary_color: `TEXT NOT NULL DEFAULT '#2563eb'`,
      header_bg_color: `TEXT NOT NULL DEFAULT '#eff6ff'`,
      footer_text: `TEXT NOT NULL DEFAULT ''`,
      apply_globally: 'BOOLEAN NOT NULL DEFAULT true',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
  {
    table: 'email_assets',
    module: '7. Branding, Logo & Banner',
    createSql: `CREATE TABLE IF NOT EXISTS email_assets (
  filename TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  data_base64 TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'logo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      filename: 'TEXT',
      mime_type: `TEXT NOT NULL DEFAULT 'image/png'`,
      data_base64: `TEXT NOT NULL DEFAULT ''`,
      asset_type: `TEXT NOT NULL DEFAULT 'logo'`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },

  // 8. Publisher Assets & Monetization
  {
    table: 'short_links',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS short_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  original_url TEXT NOT NULL,
  title TEXT DEFAULT '',
  redirect_mode TEXT NOT NULL DEFAULT 'monetized',
  status TEXT NOT NULL DEFAULT 'active',
  security_status TEXT NOT NULL DEFAULT 'safe',
  has_password BOOLEAN NOT NULL DEFAULT false,
  password_hash TEXT,
  total_clicks INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  country_rules TEXT,
  device_rules TEXT,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      slug: `TEXT NOT NULL DEFAULT ''`,
      original_url: `TEXT NOT NULL DEFAULT ''`,
      title: `TEXT DEFAULT ''`,
      redirect_mode: `TEXT NOT NULL DEFAULT 'monetized'`,
      status: `TEXT NOT NULL DEFAULT 'active'`,
      security_status: `TEXT NOT NULL DEFAULT 'safe'`,
      has_password: 'BOOLEAN NOT NULL DEFAULT false',
      password_hash: 'TEXT',
      total_clicks: 'INTEGER NOT NULL DEFAULT 0',
      valid_clicks: 'INTEGER NOT NULL DEFAULT 0',
      unique_visitors: 'INTEGER NOT NULL DEFAULT 0',
      earnings: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      expires_at: 'TIMESTAMPTZ',
      country_rules: 'TEXT',
      device_rules: 'TEXT',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_short_links_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_short_links_user_id ON short_links (user_id)` },
      { name: 'idx_short_links_status', sql: `CREATE INDEX IF NOT EXISTS idx_short_links_status ON short_links (status)` },
      { name: 'idx_short_links_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_short_links_created_at ON short_links (created_at DESC)` },
    ],
  },
  {
    table: 'direct_links',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS direct_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  website_id TEXT,
  website_name TEXT DEFAULT '',
  destination_url TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'monetized',
  status TEXT NOT NULL DEFAULT 'active',
  total_clicks INTEGER NOT NULL DEFAULT 0,
  valid_clicks INTEGER NOT NULL DEFAULT 0,
  earnings NUMERIC(18, 6) NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      code: `TEXT NOT NULL DEFAULT ''`,
      website_id: 'TEXT',
      website_name: `TEXT DEFAULT ''`,
      destination_url: `TEXT NOT NULL DEFAULT ''`,
      mode: `TEXT NOT NULL DEFAULT 'monetized'`,
      status: `TEXT NOT NULL DEFAULT 'active'`,
      total_clicks: 'INTEGER NOT NULL DEFAULT 0',
      valid_clicks: 'INTEGER NOT NULL DEFAULT 0',
      earnings: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      expires_at: 'TIMESTAMPTZ',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_direct_links_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_direct_links_user_id ON direct_links (user_id)` },
      { name: 'idx_direct_links_website_id', sql: `CREATE INDEX IF NOT EXISTS idx_direct_links_website_id ON direct_links (website_id)` },
      { name: 'idx_direct_links_status', sql: `CREATE INDEX IF NOT EXISTS idx_direct_links_status ON direct_links (status)` },
    ],
  },
  {
    table: 'websites',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS websites (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT DEFAULT '',
  verification_method TEXT NOT NULL DEFAULT 'meta',
  verification_token TEXT DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending',
  rejection_reason TEXT DEFAULT '',
  tracking_enabled BOOLEAN NOT NULL DEFAULT true,
  webhook_url TEXT DEFAULT '',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      name: `TEXT NOT NULL DEFAULT ''`,
      domain: `TEXT NOT NULL DEFAULT ''`,
      url: `TEXT NOT NULL DEFAULT ''`,
      category: `TEXT DEFAULT ''`,
      verification_method: `TEXT NOT NULL DEFAULT 'meta'`,
      verification_token: `TEXT DEFAULT ''`,
      verification_status: `TEXT NOT NULL DEFAULT 'pending'`,
      rejection_reason: `TEXT DEFAULT ''`,
      tracking_enabled: 'BOOLEAN NOT NULL DEFAULT true',
      webhook_url: `TEXT DEFAULT ''`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_websites_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_websites_user_id ON websites (user_id)` },
      { name: 'idx_websites_domain', sql: `CREATE INDEX IF NOT EXISTS idx_websites_domain ON websites (LOWER(domain))` },
      { name: 'idx_websites_status', sql: `CREATE INDEX IF NOT EXISTS idx_websites_status ON websites (verification_status)` },
    ],
  },
  {
    table: 'ad_units',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS ad_units (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  website_id TEXT REFERENCES websites(id) ON DELETE SET NULL,
  website_name TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'display_banner',
  size TEXT NOT NULL DEFAULT 'responsive',
  category TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  approval_status TEXT NOT NULL DEFAULT 'approved',
  embed_token TEXT UNIQUE,
  code_version INTEGER NOT NULL DEFAULT 1,
  impressions BIGINT NOT NULL DEFAULT 0,
  valid_impressions BIGINT NOT NULL DEFAULT 0,
  invalid_impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  valid_clicks BIGINT NOT NULL DEFAULT 0,
  invalid_clicks BIGINT NOT NULL DEFAULT 0,
  fill_rate_pct NUMERIC(6, 2) NOT NULL DEFAULT 100,
  earnings_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      website_id: 'TEXT',
      website_name: `TEXT DEFAULT ''`,
      website_domain: `TEXT DEFAULT ''`,
      name: `TEXT NOT NULL DEFAULT 'Ad Unit'`,
      format: `TEXT NOT NULL DEFAULT 'display_banner'`,
      size: `TEXT NOT NULL DEFAULT 'responsive'`,
      category: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'active'`,
      approval_status: `TEXT NOT NULL DEFAULT 'approved'`,
      embed_token: 'TEXT',
      code_version: 'INTEGER NOT NULL DEFAULT 1',
      impressions: 'BIGINT NOT NULL DEFAULT 0',
      valid_impressions: 'BIGINT NOT NULL DEFAULT 0',
      invalid_impressions: 'BIGINT NOT NULL DEFAULT 0',
      clicks: 'BIGINT NOT NULL DEFAULT 0',
      valid_clicks: 'BIGINT NOT NULL DEFAULT 0',
      invalid_clicks: 'BIGINT NOT NULL DEFAULT 0',
      fill_rate_pct: 'NUMERIC(6, 2) NOT NULL DEFAULT 100',
      earnings_usd: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_ad_units_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_units_user_id ON ad_units (user_id)` },
      { name: 'idx_ad_units_website_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_units_website_id ON ad_units (website_id)` },
      { name: 'idx_ad_units_status', sql: `CREATE INDEX IF NOT EXISTS idx_ad_units_status ON ad_units (status)` },
    ],
  },
  {
    table: 'adsense_integrations',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS adsense_integrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  website_id TEXT DEFAULT '',
  website_url TEXT DEFAULT '',
  publisher_id TEXT NOT NULL DEFAULT '',
  client_id TEXT DEFAULT '',
  ad_unit_name TEXT NOT NULL DEFAULT '',
  ad_slot_id TEXT DEFAULT '',
  ad_placement TEXT DEFAULT 'display',
  status TEXT NOT NULL DEFAULT 'active',
  auto_ads BOOLEAN NOT NULL DEFAULT false,
  ad_code TEXT DEFAULT '',
  ads_txt_content TEXT DEFAULT '',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      website_id: `TEXT DEFAULT ''`,
      website_url: `TEXT DEFAULT ''`,
      publisher_id: `TEXT NOT NULL DEFAULT ''`,
      client_id: `TEXT DEFAULT ''`,
      ad_unit_name: `TEXT NOT NULL DEFAULT ''`,
      ad_slot_id: `TEXT DEFAULT ''`,
      ad_placement: `TEXT DEFAULT 'display'`,
      status: `TEXT NOT NULL DEFAULT 'active'`,
      auto_ads: 'BOOLEAN NOT NULL DEFAULT false',
      ad_code: `TEXT DEFAULT ''`,
      ads_txt_content: `TEXT DEFAULT ''`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_adsense_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_adsense_user_id ON adsense_integrations (user_id)` }],
  },
  {
    table: 'api_keys',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  requests_count BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      name: `TEXT NOT NULL DEFAULT ''`,
      key_prefix: `TEXT NOT NULL DEFAULT ''`,
      key_hash: `TEXT NOT NULL DEFAULT ''`,
      secret_hash: `TEXT NOT NULL DEFAULT ''`,
      rate_limit_per_min: 'INTEGER NOT NULL DEFAULT 60',
      requests_count: 'BIGINT NOT NULL DEFAULT 0',
      status: `TEXT NOT NULL DEFAULT 'active'`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_api_keys_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys (user_id)` },
      { name: 'idx_api_keys_status', sql: `CREATE INDEX IF NOT EXISTS idx_api_keys_status ON api_keys (status)` },
    ],
  },
  {
    table: 'guest_links',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS guest_links (
  slug TEXT PRIMARY KEY,
  original_url TEXT NOT NULL,
  redirect_mode TEXT NOT NULL DEFAULT 'direct',
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      slug: 'TEXT',
      original_url: `TEXT NOT NULL DEFAULT ''`,
      redirect_mode: `TEXT NOT NULL DEFAULT 'direct'`,
      clicks: 'INTEGER NOT NULL DEFAULT 0',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
  {
    table: 'direct_link_ad_slot_settings',
    module: '8. Publisher (Shortlinks, Direct Links, Websites, Ad Units)',
    createSql: `CREATE TABLE IF NOT EXISTS direct_link_ad_slot_settings (
  id TEXT PRIMARY KEY,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      config_json: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },

  // 9. Advertiser Moderation / Quality Controls
  {
    table: 'blocked_ads',
    module: '9. Advertiser & Quality Controls',
    createSql: `CREATE TABLE IF NOT EXISTS blocked_ads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  advertiser_id TEXT DEFAULT '',
  reason TEXT DEFAULT '',
  source_path TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      campaign_id: `TEXT NOT NULL DEFAULT ''`,
      advertiser_id: `TEXT DEFAULT ''`,
      reason: `TEXT DEFAULT ''`,
      source_path: `TEXT DEFAULT ''`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_blocked_ads_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_blocked_ads_user_id ON blocked_ads (user_id)` }],
  },
  {
    table: 'ad_reports',
    module: '9. Advertiser & Quality Controls',
    createSql: `CREATE TABLE IF NOT EXISTS ad_reports (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  reporter_user_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      campaign_id: `TEXT NOT NULL DEFAULT ''`,
      reporter_user_id: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'open'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_ad_reports_status', sql: `CREATE INDEX IF NOT EXISTS idx_ad_reports_status ON ad_reports (status)` }],
  },

  // 10. Campaigns
  {
    table: 'ad_campaigns',
    module: '10. Campaigns',
    createSql: `CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  advertiser_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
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
  bid_rate NUMERIC(18, 6) NOT NULL DEFAULT 1,
  max_bid_cap NUMERIC(18, 6),
  daily_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
  total_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
  spent_budget NUMERIC(18, 6) NOT NULL DEFAULT 0,
  impressions BIGINT NOT NULL DEFAULT 0,
  valid_clicks BIGINT NOT NULL DEFAULT 0,
  invalid_impressions BIGINT NOT NULL DEFAULT 0,
  invalid_clicks BIGINT NOT NULL DEFAULT 0,
  conversions BIGINT NOT NULL DEFAULT 0,
  priority_weight NUMERIC(10, 2) NOT NULL DEFAULT 1,
  quality_score NUMERIC(10, 2) NOT NULL DEFAULT 80,
  geo_targeting_mode TEXT DEFAULT 'all',
  geo_target_countries JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_date TEXT,
  end_date TEXT,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      advertiser_id: `TEXT NOT NULL DEFAULT ''`,
      name: `TEXT NOT NULL DEFAULT 'Campaign'`,
      campaign_objective: `TEXT DEFAULT 'traffic'`,
      ad_type: `TEXT NOT NULL DEFAULT 'banner'`,
      banner_size: `TEXT DEFAULT 'responsive'`,
      pricing_model: `TEXT NOT NULL DEFAULT 'cpm'`,
      title: `TEXT NOT NULL DEFAULT ''`,
      description: `TEXT DEFAULT ''`,
      call_to_action: `TEXT DEFAULT ''`,
      destination_url: `TEXT NOT NULL DEFAULT ''`,
      image_url: `TEXT DEFAULT ''`,
      video_url: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending_review'`,
      rejection_reason: `TEXT DEFAULT ''`,
      bid_rate: 'NUMERIC(18, 6) NOT NULL DEFAULT 1',
      max_bid_cap: 'NUMERIC(18, 6)',
      daily_budget: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      total_budget: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      spent_budget: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      impressions: 'BIGINT NOT NULL DEFAULT 0',
      valid_clicks: 'BIGINT NOT NULL DEFAULT 0',
      invalid_impressions: 'BIGINT NOT NULL DEFAULT 0',
      invalid_clicks: 'BIGINT NOT NULL DEFAULT 0',
      conversions: 'BIGINT NOT NULL DEFAULT 0',
      priority_weight: 'NUMERIC(10, 2) NOT NULL DEFAULT 1',
      quality_score: 'NUMERIC(10, 2) NOT NULL DEFAULT 80',
      geo_targeting_mode: `TEXT DEFAULT 'all'`,
      geo_target_countries: `JSONB NOT NULL DEFAULT '[]'::jsonb`,
      start_date: 'TEXT',
      end_date: 'TEXT',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_ad_campaigns_advertiser_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_advertiser_id ON ad_campaigns (advertiser_id)` },
      { name: 'idx_ad_campaigns_status', sql: `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON ad_campaigns (status)` },
      { name: 'idx_ad_campaigns_ad_type', sql: `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_ad_type ON ad_campaigns (ad_type)` },
      { name: 'idx_ad_campaigns_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_ad_campaigns_created_at ON ad_campaigns (created_at DESC)` },
    ],
  },

  // 11. Ad Impressions, Ad Clicks & Link Clicks
  {
    table: 'ad_impressions',
    module: '11. Ad Impressions, Ad Clicks & Link Clicks',
    createSql: `CREATE TABLE IF NOT EXISTS ad_impressions (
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
  is_valid BOOLEAN NOT NULL DEFAULT true,
  fraud_reason TEXT DEFAULT '',
  pricing_model TEXT NOT NULL DEFAULT 'cpm',
  advertiser_cost NUMERIC(18, 6) NOT NULL DEFAULT 0,
  pub_share NUMERIC(18, 6) NOT NULL DEFAULT 0,
  platform_profit NUMERIC(18, 6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      idempotency_key: `TEXT NOT NULL DEFAULT ''`,
      source_type: `TEXT NOT NULL DEFAULT 'publisher_slot'`,
      slot_position: `TEXT DEFAULT ''`,
      unit_id: `TEXT DEFAULT ''`,
      website_id: `TEXT DEFAULT ''`,
      website_domain: `TEXT DEFAULT ''`,
      publisher_id: `TEXT DEFAULT ''`,
      campaign_id: `TEXT NOT NULL DEFAULT ''`,
      advertiser_id: `TEXT DEFAULT ''`,
      session_id: `TEXT DEFAULT ''`,
      ip_hash: `TEXT DEFAULT ''`,
      country: `TEXT NOT NULL DEFAULT 'ID'`,
      device: `TEXT NOT NULL DEFAULT 'desktop'`,
      view_ms: 'INTEGER NOT NULL DEFAULT 0',
      is_valid: 'BOOLEAN NOT NULL DEFAULT true',
      fraud_reason: `TEXT DEFAULT ''`,
      pricing_model: `TEXT NOT NULL DEFAULT 'cpm'`,
      advertiser_cost: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      pub_share: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      platform_profit: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_ad_impressions_campaign_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_impressions_campaign_id ON ad_impressions (campaign_id, created_at DESC)` },
      { name: 'idx_ad_impressions_advertiser_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_impressions_advertiser_id ON ad_impressions (advertiser_id, created_at DESC)` },
      { name: 'idx_ad_impressions_publisher_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_impressions_publisher_id ON ad_impressions (publisher_id, created_at DESC)` },
      { name: 'idx_ad_impressions_website_domain', sql: `CREATE INDEX IF NOT EXISTS idx_ad_impressions_website_domain ON ad_impressions (LOWER(website_domain))` },
      { name: 'idx_ad_impressions_unit_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_impressions_unit_id ON ad_impressions (unit_id, created_at DESC)` },
    ],
  },
  {
    table: 'ad_clicks',
    module: '11. Ad Impressions, Ad Clicks & Link Clicks',
    createSql: `CREATE TABLE IF NOT EXISTS ad_clicks (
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
  is_valid BOOLEAN NOT NULL DEFAULT true,
  fraud_reason TEXT DEFAULT '',
  pricing_model TEXT NOT NULL DEFAULT 'cpc',
  advertiser_cost NUMERIC(18, 6) NOT NULL DEFAULT 0,
  pub_share NUMERIC(18, 6) NOT NULL DEFAULT 0,
  platform_profit NUMERIC(18, 6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      idempotency_key: `TEXT NOT NULL DEFAULT ''`,
      source_type: `TEXT NOT NULL DEFAULT 'publisher_slot'`,
      slot_position: `TEXT DEFAULT ''`,
      unit_id: `TEXT DEFAULT ''`,
      website_id: `TEXT DEFAULT ''`,
      website_domain: `TEXT DEFAULT ''`,
      publisher_id: `TEXT DEFAULT ''`,
      campaign_id: `TEXT NOT NULL DEFAULT ''`,
      advertiser_id: `TEXT DEFAULT ''`,
      session_id: `TEXT DEFAULT ''`,
      ip_hash: `TEXT DEFAULT ''`,
      country: `TEXT NOT NULL DEFAULT 'ID'`,
      device: `TEXT NOT NULL DEFAULT 'desktop'`,
      is_valid: 'BOOLEAN NOT NULL DEFAULT true',
      fraud_reason: `TEXT DEFAULT ''`,
      pricing_model: `TEXT NOT NULL DEFAULT 'cpc'`,
      advertiser_cost: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      pub_share: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      platform_profit: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_ad_clicks_campaign_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_clicks_campaign_id ON ad_clicks (campaign_id, created_at DESC)` },
      { name: 'idx_ad_clicks_advertiser_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_clicks_advertiser_id ON ad_clicks (advertiser_id, created_at DESC)` },
      { name: 'idx_ad_clicks_publisher_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_clicks_publisher_id ON ad_clicks (publisher_id, created_at DESC)` },
      { name: 'idx_ad_clicks_website_domain', sql: `CREATE INDEX IF NOT EXISTS idx_ad_clicks_website_domain ON ad_clicks (LOWER(website_domain))` },
    ],
  },
  {
    table: 'link_clicks',
    module: '11. Ad Impressions, Ad Clicks & Link Clicks',
    createSql: `CREATE TABLE IF NOT EXISTS link_clicks (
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
  is_valid BOOLEAN NOT NULL DEFAULT true,
  is_bot BOOLEAN NOT NULL DEFAULT false,
  fraud_reason TEXT DEFAULT '',
  cpm_rate NUMERIC(12, 6) NOT NULL DEFAULT 0,
  earned_amount NUMERIC(18, 6) NOT NULL DEFAULT 0,
  credited BOOLEAN NOT NULL DEFAULT false,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      link_id: `TEXT NOT NULL DEFAULT ''`,
      link_type: `TEXT NOT NULL DEFAULT 'short'`,
      owner_id: `TEXT NOT NULL DEFAULT ''`,
      ip_hash: `TEXT DEFAULT ''`,
      country: `TEXT NOT NULL DEFAULT 'ID'`,
      device: `TEXT NOT NULL DEFAULT 'desktop'`,
      browser: `TEXT DEFAULT 'Other'`,
      os: `TEXT DEFAULT 'Other'`,
      referrer: `TEXT DEFAULT 'Direct'`,
      is_valid: 'BOOLEAN NOT NULL DEFAULT true',
      is_bot: 'BOOLEAN NOT NULL DEFAULT false',
      fraud_reason: `TEXT DEFAULT ''`,
      cpm_rate: 'NUMERIC(12, 6) NOT NULL DEFAULT 0',
      earned_amount: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      credited: 'BOOLEAN NOT NULL DEFAULT false',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_link_clicks_link_id', sql: `CREATE INDEX IF NOT EXISTS idx_link_clicks_link_id ON link_clicks (link_id)` },
      { name: 'idx_link_clicks_owner_id', sql: `CREATE INDEX IF NOT EXISTS idx_link_clicks_owner_id ON link_clicks (owner_id)` },
      { name: 'idx_link_clicks_valid_country', sql: `CREATE INDEX IF NOT EXISTS idx_link_clicks_valid_country ON link_clicks (is_valid, is_bot, country)` },
      { name: 'idx_link_clicks_credited', sql: `CREATE INDEX IF NOT EXISTS idx_link_clicks_credited ON link_clicks (owner_id, credited) WHERE is_valid = true` },
      { name: 'idx_link_clicks_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_link_clicks_created_at ON link_clicks (created_at DESC)` },
    ],
  },
  {
    table: 'direct_link_sessions',
    module: '11. Ad Impressions, Ad Clicks & Link Clicks',
    createSql: `CREATE TABLE IF NOT EXISTS direct_link_sessions (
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
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      token_hash: `TEXT NOT NULL DEFAULT ''`,
      link_type: `TEXT NOT NULL DEFAULT 'short'`,
      link_id: `TEXT NOT NULL DEFAULT ''`,
      slug_or_code: `TEXT NOT NULL DEFAULT ''`,
      owner_id: `TEXT NOT NULL DEFAULT ''`,
      ip_hash: `TEXT DEFAULT ''`,
      country: `TEXT NOT NULL DEFAULT 'ID'`,
      device: `TEXT NOT NULL DEFAULT 'desktop'`,
      status: `TEXT NOT NULL DEFAULT 'opened'`,
      completed_at: 'TIMESTAMPTZ',
      expires_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_direct_link_sessions_slug', sql: `CREATE INDEX IF NOT EXISTS idx_direct_link_sessions_slug ON direct_link_sessions (slug_or_code, created_at DESC)` }],
  },
  {
    table: 'ad_server_logs',
    module: '11. Ad Impressions, Ad Clicks & Link Clicks',
    createSql: `CREATE TABLE IF NOT EXISTS ad_server_logs (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL DEFAULT 'publisher_slot',
  unit_id TEXT DEFAULT '',
  website_id TEXT DEFAULT '',
  website_domain TEXT DEFAULT '',
  campaign_id TEXT DEFAULT '',
  decision TEXT NOT NULL DEFAULT 'filled',
  reason TEXT DEFAULT '',
  diagnostics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      source_type: `TEXT NOT NULL DEFAULT 'publisher_slot'`,
      unit_id: `TEXT DEFAULT ''`,
      website_id: `TEXT DEFAULT ''`,
      website_domain: `TEXT DEFAULT ''`,
      campaign_id: `TEXT DEFAULT ''`,
      decision: `TEXT NOT NULL DEFAULT 'filled'`,
      reason: `TEXT DEFAULT ''`,
      diagnostics_json: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_ad_server_logs_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_ad_server_logs_created_at ON ad_server_logs (created_at DESC)` },
      { name: 'idx_ad_server_logs_unit_id', sql: `CREATE INDEX IF NOT EXISTS idx_ad_server_logs_unit_id ON ad_server_logs (unit_id, created_at DESC)` },
    ],
  },

  // 12. Withdrawals & Payments
  {
    table: 'withdrawals',
    module: '12. Withdrawals & Payments',
    createSql: `CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  amount NUMERIC(18, 6) NOT NULL CHECK (amount > 0),
  amount_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  method TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  balance_returned BOOLEAN NOT NULL DEFAULT false,
  receipt_url TEXT DEFAULT '',
  admin_note TEXT DEFAULT '',
  processed_by TEXT DEFAULT '',
  kyc_verification_id TEXT,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      amount: 'NUMERIC(18, 6) NOT NULL DEFAULT 1',
      amount_idr: 'NUMERIC(18, 2) NOT NULL DEFAULT 0',
      method: `TEXT NOT NULL DEFAULT 'Bank'`,
      account_name: `TEXT NOT NULL DEFAULT ''`,
      account_number: `TEXT NOT NULL DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending'`,
      balance_returned: 'BOOLEAN NOT NULL DEFAULT false',
      receipt_url: `TEXT DEFAULT ''`,
      admin_note: `TEXT DEFAULT ''`,
      processed_by: `TEXT DEFAULT ''`,
      kyc_verification_id: 'TEXT',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_withdrawals_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_withdrawals_user_id ON withdrawals (user_id)` },
      { name: 'idx_withdrawals_status', sql: `CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals (status)` },
      { name: 'idx_withdrawals_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_withdrawals_created_at ON withdrawals (created_at DESC)` },
    ],
  },
  {
    table: 'advertiser_topups',
    module: '12. Withdrawals & Payments',
    createSql: `CREATE TABLE IF NOT EXISTS advertiser_topups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  amount_idr NUMERIC(18, 2) NOT NULL CHECK (amount_idr > 0),
  amount_usd NUMERIC(18, 6) NOT NULL CHECK (amount_usd > 0),
  method TEXT NOT NULL,
  channel TEXT NOT NULL,
  payment_code TEXT DEFAULT '',
  reference_code TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT DEFAULT '',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      amount_idr: 'NUMERIC(18, 2) NOT NULL DEFAULT 1',
      amount_usd: 'NUMERIC(18, 6) NOT NULL DEFAULT 1',
      method: `TEXT NOT NULL DEFAULT 'bank_transfer'`,
      channel: `TEXT NOT NULL DEFAULT ''`,
      payment_code: `TEXT DEFAULT ''`,
      reference_code: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending'`,
      admin_note: `TEXT DEFAULT ''`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_advertiser_topups_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_user_id ON advertiser_topups (user_id)` },
      { name: 'idx_advertiser_topups_status', sql: `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_status ON advertiser_topups (status)` },
      { name: 'idx_advertiser_topups_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_advertiser_topups_created_at ON advertiser_topups (created_at DESC)` },
    ],
  },

  // 13. Transactions & Financial Ledger
  {
    table: 'wallet_ledger',
    module: '13. Transactions & Financial Ledger',
    createSql: `CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role_context TEXT NOT NULL DEFAULT 'publisher',
  type TEXT NOT NULL,
  amount_usd NUMERIC(18, 6) NOT NULL,
  platform_fee_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
  balance_after_usd NUMERIC(18, 6) NOT NULL DEFAULT 0,
  reference_id TEXT DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      role_context: `TEXT NOT NULL DEFAULT 'publisher'`,
      type: `TEXT NOT NULL DEFAULT 'adjustment'`,
      amount_usd: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      platform_fee_usd: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      balance_after_usd: 'NUMERIC(18, 6) NOT NULL DEFAULT 0',
      reference_id: `TEXT DEFAULT ''`,
      description: `TEXT NOT NULL DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'completed'`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_wallet_ledger_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_id ON wallet_ledger (user_id)` },
      { name: 'idx_wallet_ledger_role_type', sql: `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_role_type ON wallet_ledger (role_context, type)` },
      { name: 'idx_wallet_ledger_reference_id', sql: `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reference_id ON wallet_ledger (reference_id) WHERE reference_id <> ''` },
      { name: 'idx_wallet_ledger_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created_at ON wallet_ledger (created_at DESC)` },
    ],
  },

  // 14. Identity Verification
  {
    table: 'identity_verifications',
    module: '14. Identity Verification (KYC)',
    createSql: `CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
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
  system_score NUMERIC(6, 2),
  system_detected_summary TEXT DEFAULT '',
  face_matched BOOLEAN DEFAULT false,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      username: `TEXT DEFAULT ''`,
      email: `TEXT DEFAULT ''`,
      nik: `TEXT NOT NULL DEFAULT ''`,
      full_name: `TEXT NOT NULL DEFAULT ''`,
      birth_date: `TEXT DEFAULT ''`,
      address: `TEXT DEFAULT ''`,
      ktp_image_url: `TEXT DEFAULT ''`,
      selfie_image_url: `TEXT DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending'`,
      reviewed_by_type: `TEXT DEFAULT 'system'`,
      reviewed_by_id: `TEXT DEFAULT ''`,
      review_note: `TEXT DEFAULT ''`,
      system_score: 'NUMERIC(6, 2)',
      system_detected_summary: `TEXT DEFAULT ''`,
      face_matched: 'BOOLEAN DEFAULT false',
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_identity_verifications_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_identity_verifications_user_id ON identity_verifications (user_id)` },
      { name: 'idx_identity_verifications_status', sql: `CREATE INDEX IF NOT EXISTS idx_identity_verifications_status ON identity_verifications (status)` },
      { name: 'idx_identity_verifications_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_identity_verifications_created_at ON identity_verifications (created_at DESC)` },
    ],
  },

  // 15. Account Suspension, Appeals, Fraud Alerts & Blacklist
  {
    table: 'account_sanctions',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS account_sanctions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  sanction_type TEXT NOT NULL,
  sanction_status TEXT NOT NULL DEFAULT 'active',
  duration_days INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  violation_category TEXT DEFAULT '',
  evidence TEXT DEFAULT '',
  issued_by TEXT NOT NULL DEFAULT 'system',
  issued_source TEXT NOT NULL DEFAULT 'admin',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      sanction_type: `TEXT NOT NULL DEFAULT 'suspend_temporary'`,
      sanction_status: `TEXT NOT NULL DEFAULT 'active'`,
      duration_days: 'INTEGER NOT NULL DEFAULT 0',
      reason: `TEXT NOT NULL DEFAULT ''`,
      violation_category: `TEXT DEFAULT ''`,
      evidence: `TEXT DEFAULT ''`,
      issued_by: `TEXT NOT NULL DEFAULT 'system'`,
      issued_source: `TEXT NOT NULL DEFAULT 'admin'`,
      started_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      expires_at: 'TIMESTAMPTZ',
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_account_sanctions_user_status', sql: `CREATE INDEX IF NOT EXISTS idx_account_sanctions_user_status ON account_sanctions (user_id, sanction_status, created_at DESC)` },
    ],
  },
  {
    table: 'account_appeals',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS account_appeals (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  sanction_id TEXT NOT NULL REFERENCES account_sanctions(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  appeal_reason TEXT NOT NULL,
  evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  appeal_status TEXT NOT NULL DEFAULT 'pending',
  needs_more_info BOOLEAN NOT NULL DEFAULT false,
  info_request_message TEXT DEFAULT '',
  publisher_reply TEXT DEFAULT '',
  publisher_reply_at TIMESTAMPTZ,
  admin_notes TEXT DEFAULT '',
  reviewed_by TEXT DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      ticket_number: `TEXT NOT NULL DEFAULT ''`,
      user_id: `TEXT NOT NULL DEFAULT ''`,
      sanction_id: `TEXT NOT NULL DEFAULT ''`,
      subject: `TEXT NOT NULL DEFAULT ''`,
      appeal_reason: `TEXT NOT NULL DEFAULT ''`,
      evidence_urls: `JSONB NOT NULL DEFAULT '[]'::jsonb`,
      appeal_status: `TEXT NOT NULL DEFAULT 'pending'`,
      needs_more_info: 'BOOLEAN NOT NULL DEFAULT false',
      info_request_message: `TEXT DEFAULT ''`,
      publisher_reply: `TEXT DEFAULT ''`,
      publisher_reply_at: 'TIMESTAMPTZ',
      admin_notes: `TEXT DEFAULT ''`,
      reviewed_by: `TEXT DEFAULT ''`,
      submitted_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      reviewed_at: 'TIMESTAMPTZ',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_account_appeals_user', sql: `CREATE INDEX IF NOT EXISTS idx_account_appeals_user ON account_appeals (user_id, submitted_at DESC)` },
      { name: 'idx_account_appeals_status', sql: `CREATE INDEX IF NOT EXISTS idx_account_appeals_status ON account_appeals (appeal_status, submitted_at DESC)` },
      { name: 'idx_account_appeals_sanction', sql: `CREATE INDEX IF NOT EXISTS idx_account_appeals_sanction ON account_appeals (sanction_id, appeal_status)` },
    ],
  },
  {
    table: 'account_appeal_history',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS account_appeal_history (
  id TEXT PRIMARY KEY,
  appeal_id TEXT NOT NULL REFERENCES account_appeals(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  from_status TEXT DEFAULT '',
  to_status TEXT DEFAULT '',
  note TEXT DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      appeal_id: `TEXT NOT NULL DEFAULT ''`,
      action: `TEXT NOT NULL DEFAULT ''`,
      from_status: `TEXT DEFAULT ''`,
      to_status: `TEXT DEFAULT ''`,
      note: `TEXT DEFAULT ''`,
      actor_id: `TEXT NOT NULL DEFAULT ''`,
      actor_role: `TEXT NOT NULL DEFAULT 'system'`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_account_appeal_history_appeal', sql: `CREATE INDEX IF NOT EXISTS idx_account_appeal_history_appeal ON account_appeal_history (appeal_id, created_at ASC)` },
    ],
  },
  {
    table: 'account_lifecycle_logs',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS account_lifecycle_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT 'active',
  to_status TEXT NOT NULL,
  reason TEXT DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT 'user',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      event_type: `TEXT NOT NULL DEFAULT ''`,
      from_status: `TEXT NOT NULL DEFAULT 'active'`,
      to_status: `TEXT NOT NULL DEFAULT ''`,
      reason: `TEXT DEFAULT ''`,
      actor_id: `TEXT NOT NULL DEFAULT ''`,
      actor_role: `TEXT NOT NULL DEFAULT 'user'`,
      metadata: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_account_lifecycle_user', sql: `CREATE INDEX IF NOT EXISTS idx_account_lifecycle_user ON account_lifecycle_logs (user_id, created_at DESC)` }],
  },
  {
    table: 'traffic_appeals',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS traffic_appeals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      user_id: `TEXT NOT NULL DEFAULT ''`,
      status: `TEXT NOT NULL DEFAULT 'pending'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_traffic_appeals_user_id', sql: `CREATE INDEX IF NOT EXISTS idx_traffic_appeals_user_id ON traffic_appeals (user_id)` }],
  },
  {
    table: 'fraud_alerts',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS fraud_alerts (
  id TEXT PRIMARY KEY,
  target_user_id TEXT DEFAULT '',
  ad_unit_id TEXT DEFAULT '',
  campaign_id TEXT DEFAULT '',
  severity TEXT DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      target_user_id: `TEXT DEFAULT ''`,
      ad_unit_id: `TEXT DEFAULT ''`,
      campaign_id: `TEXT DEFAULT ''`,
      severity: `TEXT DEFAULT 'medium'`,
      status: `TEXT NOT NULL DEFAULT 'open'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_fraud_alerts_target_user', sql: `CREATE INDEX IF NOT EXISTS idx_fraud_alerts_target_user ON fraud_alerts (target_user_id)` }],
  },
  {
    table: 'blacklisted_ips',
    module: '15. Account Suspension, Appeals & Anti-Fraud',
    createSql: `CREATE TABLE IF NOT EXISTS blacklisted_ips (
  id TEXT PRIMARY KEY,
  ip TEXT DEFAULT '',
  ip_hash TEXT DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      ip: `TEXT DEFAULT ''`,
      ip_hash: `TEXT DEFAULT ''`,
      active: 'BOOLEAN NOT NULL DEFAULT true',
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },

  // 16. Admin Settings, Content & Audit Logs
  {
    table: 'settings',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  site_name TEXT NOT NULL DEFAULT 'SHORTLINKU',
  maintenance_mode BOOLEAN NOT NULL DEFAULT false,
  publisher_revenue_share_pct NUMERIC(6, 2) NOT NULL DEFAULT 70,
  min_withdrawal_idr NUMERIC(18, 2) NOT NULL DEFAULT 50000,
  usd_to_idr_rate NUMERIC(14, 2) NOT NULL DEFAULT 16000,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      site_name: `TEXT NOT NULL DEFAULT 'SHORTLINKU'`,
      maintenance_mode: 'BOOLEAN NOT NULL DEFAULT false',
      publisher_revenue_share_pct: 'NUMERIC(6, 2) NOT NULL DEFAULT 70',
      min_withdrawal_idr: 'NUMERIC(18, 2) NOT NULL DEFAULT 50000',
      usd_to_idr_rate: 'NUMERIC(14, 2) NOT NULL DEFAULT 16000',
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
  {
    table: 'audit_logs',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'admin',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  details TEXT DEFAULT '',
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      actor_id: `TEXT NOT NULL DEFAULT 'system'`,
      actor_role: `TEXT NOT NULL DEFAULT 'admin'`,
      action: `TEXT NOT NULL DEFAULT ''`,
      target_type: `TEXT NOT NULL DEFAULT ''`,
      target_id: `TEXT NOT NULL DEFAULT ''`,
      details: `TEXT DEFAULT ''`,
      extra_data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [
      { name: 'idx_audit_logs_actor_id', sql: `CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs (actor_id)` },
      { name: 'idx_audit_logs_action', sql: `CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action)` },
      { name: 'idx_audit_logs_created_at', sql: `CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC)` },
    ],
  },
  {
    table: 'country_cpm_rates',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS country_cpm_rates (
  country_code TEXT PRIMARY KEY,
  country_name TEXT NOT NULL,
  cpm_rate NUMERIC(12, 4) NOT NULL DEFAULT 0.5,
  cpc_rate NUMERIC(12, 4) NOT NULL DEFAULT 0.01,
  mobile_multiplier NUMERIC(8, 4) NOT NULL DEFAULT 1,
  desktop_multiplier NUMERIC(8, 4) NOT NULL DEFAULT 1.05,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      country_code: 'TEXT',
      country_name: `TEXT NOT NULL DEFAULT ''`,
      cpm_rate: 'NUMERIC(12, 4) NOT NULL DEFAULT 0.5',
      cpc_rate: 'NUMERIC(12, 4) NOT NULL DEFAULT 0.01',
      mobile_multiplier: 'NUMERIC(8, 4) NOT NULL DEFAULT 1',
      desktop_multiplier: 'NUMERIC(8, 4) NOT NULL DEFAULT 1.05',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
  {
    table: 'articles',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  slug TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Berita',
  status TEXT NOT NULL DEFAULT 'published',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      slug: `TEXT DEFAULT ''`,
      title: `TEXT NOT NULL DEFAULT ''`,
      category: `TEXT DEFAULT 'Berita'`,
      status: `TEXT NOT NULL DEFAULT 'published'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_articles_status', sql: `CREATE INDEX IF NOT EXISTS idx_articles_status ON articles (status)` }],
  },
  {
    table: 'help_articles',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS help_articles (
  id TEXT PRIMARY KEY,
  slug TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Tutorial',
  status TEXT NOT NULL DEFAULT 'published',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      slug: `TEXT DEFAULT ''`,
      title: `TEXT NOT NULL DEFAULT ''`,
      category: `TEXT DEFAULT 'Tutorial'`,
      status: `TEXT NOT NULL DEFAULT 'published'`,
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
    indexes: [{ name: 'idx_help_articles_status', sql: `CREATE INDEX IF NOT EXISTS idx_help_articles_status ON help_articles (status)` }],
  },
  {
    table: 'website_themes',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS website_themes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  category TEXT DEFAULT 'Minimalist',
  is_default BOOLEAN NOT NULL DEFAULT false,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      id: 'TEXT',
      name: `TEXT NOT NULL DEFAULT ''`,
      category: `TEXT DEFAULT 'Minimalist'`,
      is_default: 'BOOLEAN NOT NULL DEFAULT false',
      data: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      created_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
  {
    table: 'platform_state_kv',
    module: '16. Admin Settings, Konten & Audit Logs',
    createSql: `CREATE TABLE IF NOT EXISTS platform_state_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    columns: {
      key: 'TEXT',
      value: `JSONB NOT NULL DEFAULT '{}'::jsonb`,
      updated_at: 'TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    },
  },
];

export function resolveStagingConnectionRaw(): {
  rawUrl: string;
  envVarUsed: 'DATABASE_URL_STAGING' | 'STAGING_DATABASE_URL' | 'none';
} {
  const primary = String(process.env.DATABASE_URL_STAGING || '').trim();
  if (primary) {
    return { rawUrl: primary, envVarUsed: 'DATABASE_URL_STAGING' };
  }
  const alias = String(process.env.STAGING_DATABASE_URL || '').trim();
  if (alias) {
    return { rawUrl: alias, envVarUsed: 'STAGING_DATABASE_URL' };
  }
  return { rawUrl: '', envVarUsed: 'none' };
}

export function redactPostgresTarget(
  rawUrl: string,
  envVarUsed: RedactedDbTarget['envVarUsed']
): RedactedDbTarget {
  const clean = String(rawUrl || '').trim();
  if (!clean) {
    return {
      configured: false,
      envVarUsed: 'none',
      host: '',
      port: '',
      database: '',
      sslMode: '',
      sslEnabled: false,
      isNeonHost: false,
    };
  }
  const isLocal =
    clean.includes('localhost') ||
    clean.includes('127.0.0.1') ||
    clean.includes('sslmode=disable');
  try {
    const parsed = new URL(clean);
    const sslMode = parsed.searchParams.get('sslmode') || (isLocal ? 'disable' : 'default-tls');
    return {
      configured: true,
      envVarUsed,
      host: parsed.hostname || '',
      port: parsed.port || '5432',
      database: parsed.pathname.replace(/^\/+/, '') || 'neondb',
      sslMode,
      sslEnabled: !isLocal,
      isNeonHost: parsed.hostname.toLowerCase().includes('neon.tech'),
    };
  } catch {
    return {
      configured: true,
      envVarUsed,
      host: 'invalid-url-format',
      port: '',
      database: '',
      sslMode: isLocal ? 'disable' : 'unknown',
      sslEnabled: !isLocal,
      isNeonHost: false,
    };
  }
}

export function evaluateStagingIsolation(): {
  ok: boolean;
  stagingRaw: string;
  stagingTarget: RedactedDbTarget;
  productionTarget: RedactedDbTarget;
  isDistinctFromProduction: boolean;
  message: string;
} {
  const { rawUrl: stagingRaw, envVarUsed } = resolveStagingConnectionRaw();
  const prodRaw = String(process.env.DATABASE_URL || '').trim();
  const stagingTarget = redactPostgresTarget(stagingRaw, envVarUsed);
  const productionTarget = redactPostgresTarget(prodRaw, prodRaw ? 'DATABASE_URL' : 'none');

  if (!stagingRaw) {
    return {
      ok: false,
      stagingRaw: '',
      stagingTarget,
      productionTarget,
      isDistinctFromProduction: false,
      message: 'Secret DATABASE_URL_STAGING belum terbaca pada runtime server.',
    };
  }

  if (!stagingTarget.host || stagingTarget.host === 'invalid-url-format') {
    return {
      ok: false,
      stagingRaw,
      stagingTarget,
      productionTarget,
      isDistinctFromProduction: false,
      message: 'Format connection string DATABASE_URL_STAGING tidak valid.',
    };
  }

  if (prodRaw) {
    const exactMatch = stagingRaw === prodRaw;
    const sameHostAndDb =
      Boolean(productionTarget.host) &&
      stagingTarget.host.toLowerCase() === productionTarget.host.toLowerCase() &&
      stagingTarget.database.toLowerCase() === productionTarget.database.toLowerCase();

    if (exactMatch || sameHostAndDb) {
      return {
        ok: false,
        stagingRaw,
        stagingTarget,
        productionTarget,
        isDistinctFromProduction: false,
        message: `DIBLOKIR OLEH ISOLATION GUARD: Host dan database DATABASE_URL_STAGING (${stagingTarget.host}/${stagingTarget.database}) identik dengan DATABASE_URL produksi. Pengujian dibatalkan demi keamanan data produksi.`,
      };
    }
  }

  return {
    ok: true,
    stagingRaw,
    stagingTarget,
    productionTarget,
    isDistinctFromProduction: true,
    message: productionTarget.configured
      ? `Terisolasi aman: endpoint staging (${stagingTarget.host}/${stagingTarget.database}) berbeda dari endpoint produksi (${productionTarget.host}/${productionTarget.database}).`
      : `Terhubung ke target staging terisolasi (${stagingTarget.host}/${stagingTarget.database}).`,
  };
}

function buildStagingPool(connectionString: string): Pool {
  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('sslmode=disable');
  return new Pool({
    connectionString,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 3,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 15_000,
  });
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export function getExpectedTableSpecsSummary() {
  return STAGING_TABLE_SPECS.map((s) => ({
    table: s.table,
    module: s.module,
    columnCount: Object.keys(s.columns).length,
    indexCount: s.indexes?.length || 0,
  }));
}

export interface StagingAvailabilityStatus {
  configured: boolean;
  isolatedFromProduction: boolean;
  reachable: boolean;
  available: boolean;
  reason: 'available' | 'not_configured' | 'blocked_or_invalid' | 'unreachable_or_expired';
  message: string;
}

export async function probeStagingAvailability(timeoutMs = 3500): Promise<StagingAvailabilityStatus> {
  const iso = evaluateStagingIsolation();
  if (!iso.stagingTarget.configured) {
    return {
      configured: false,
      isolatedFromProduction: false,
      reachable: false,
      available: false,
      reason: 'not_configured',
      message: 'Konfigurasi DATABASE_URL_STAGING tidak tersedia.',
    };
  }
  if (!iso.ok) {
    return {
      configured: true,
      isolatedFromProduction: iso.isDistinctFromProduction,
      reachable: false,
      available: false,
      reason: 'blocked_or_invalid',
      message: iso.message,
    };
  }

  const isLocal =
    iso.stagingRaw.includes('localhost') ||
    iso.stagingRaw.includes('127.0.0.1') ||
    iso.stagingRaw.includes('sslmode=disable');
  const pool = new Pool({
    connectionString: iso.stagingRaw,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
    max: 1,
    idleTimeoutMillis: timeoutMs,
    connectionTimeoutMillis: timeoutMs,
  });
  try {
    const res = await pool.query<{ ok: number }>('SELECT 1 AS ok');
    const ok = Number(res.rows[0]?.ok) === 1;
    if (!ok) {
      return {
        configured: true,
        isolatedFromProduction: true,
        reachable: false,
        available: false,
        reason: 'unreachable_or_expired',
        message: 'Branch staging tidak merespons SELECT 1.',
      };
    }
    return {
      configured: true,
      isolatedFromProduction: true,
      reachable: true,
      available: true,
      reason: 'available',
      message: 'Endpoint staging terisolasi aktif dan siap digunakan.',
    };
  } catch {
    return {
      configured: true,
      isolatedFromProduction: true,
      reachable: false,
      available: false,
      reason: 'unreachable_or_expired',
      message:
        'Secret DATABASE_URL_STAGING masih terpasang, tetapi branch staging sudah tidak tersedia/kedaluwarsa.',
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function inspectStagingDatabaseReadOnly(): Promise<StagingInspectionResult> {
  const iso = evaluateStagingIsolation();
  if (!iso.ok) {
    throw new Error(iso.message);
  }

  const pool = buildStagingPool(iso.stagingRaw);
  try {
    const probeRes = await pool.query<{
      select_one: number;
      database: string;
      pg_version: string;
      server_addr: string | null;
      server_time: string;
    }>(
      `SELECT 1 AS select_one,
              current_database() AS database,
              version() AS pg_version,
              inet_server_addr()::text AS server_addr,
              NOW()::text AS server_time`
    );
    const probe = probeRes.rows[0];

    const allTablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`
    );
    const allPublicTables = allTablesRes.rows.map((r) => String(r.table_name));
    const existingSet = new Set(allPublicTables);

    const expectedSet = new Set(STAGING_TABLE_SPECS.map((s) => s.table));
    const unexpectedOrDuplicateTables = allPublicTables.filter(
      (t) => !expectedSet.has(t) && t !== 'schema_migrations'
    );
    const schemaMigrationsTableExists = existingSet.has('schema_migrations');
    let appliedSchemaMigrationsCount = 0;
    if (schemaMigrationsTableExists) {
      try {
        const smRes = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM schema_migrations`);
        appliedSchemaMigrationsCount = Number(smRes.rows[0]?.cnt || 0);
      } catch {
        appliedSchemaMigrationsCount = 0;
      }
    }

    const expectedTableNames = STAGING_TABLE_SPECS.map((t) => t.table);

    const [colsRes, constraintsRes, indexesRes] = await Promise.all([
      pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [expectedTableNames]
      ),
      pool.query<{ table_name: string; contype: string; conname: string; condef: string }>(
        `SELECT cls.relname AS table_name, con.contype::text AS contype, con.conname, pg_get_constraintdef(con.oid) AS condef
         FROM pg_constraint con
         JOIN pg_class cls ON cls.oid = con.conrelid
         JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
         WHERE nsp.nspname = 'public' AND cls.relname = ANY($1::text[])`,
        [expectedTableNames]
      ),
      pool.query<{ tablename: string; indexname: string }>(
        `SELECT tablename, indexname
         FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
        [expectedTableNames]
      ),
    ]);

    const colsByTable = new Map<string, Set<string>>();
    for (const r of colsRes.rows) {
      const tbl = String(r.table_name);
      if (!colsByTable.has(tbl)) colsByTable.set(tbl, new Set());
      colsByTable.get(tbl)!.add(String(r.column_name));
    }

    const pkByTable = new Map<string, boolean>();
    const fkByTable = new Map<string, string[]>();
    const uniqByTable = new Map<string, string[]>();
    for (const r of constraintsRes.rows) {
      const tbl = String(r.table_name);
      if (r.contype === 'p') {
        pkByTable.set(tbl, true);
      } else if (r.contype === 'f') {
        const list = fkByTable.get(tbl) || [];
        list.push(`${r.conname}: ${r.condef}`);
        fkByTable.set(tbl, list);
      } else if (r.contype === 'u') {
        const list = uniqByTable.get(tbl) || [];
        list.push(String(r.conname));
        uniqByTable.set(tbl, list);
      }
    }

    const indexesByTable = new Map<string, Set<string>>();
    for (const r of indexesRes.rows) {
      const tbl = String(r.tablename);
      if (!indexesByTable.has(tbl)) indexesByTable.set(tbl, new Set());
      indexesByTable.get(tbl)!.add(String(r.indexname));
    }

    const tables: StagingTableInspection[] = [];
    const missingTables: string[] = [];
    const migrationPlan: StagingMigrationPlanItem[] = [];
    const selectSmokeFailedTables: Array<{ table: string; error: string }> = [];
    let missingColumnsTotal = 0;
    let missingIndexesTotal = 0;
    let selectSmokePassedCount = 0;

    for (const spec of STAGING_TABLE_SPECS) {
      const exists = existingSet.has(spec.table);
      const requiredColumns = Object.keys(spec.columns);
      const alterMap = buildAlterSql(spec.table, spec.columns);
      const presentCols = colsByTable.get(spec.table) || new Set<string>();
      const missingCols = exists ? requiredColumns.filter((c) => !presentCols.has(c)) : [...requiredColumns];

      const presentIndexes = indexesByTable.get(spec.table) || new Set<string>();
      const specIndexes = spec.indexes || [];
      const missingIdxSpecs = exists ? specIndexes.filter((idx) => !presentIndexes.has(idx.name)) : specIndexes;

      let rowCount: number | null = null;
      let selectSmokeOk = false;
      let selectSmokeError: string | undefined;

      if (exists) {
        try {
          const selectCols = requiredColumns.filter((c) => presentCols.has(c));
          const colList = selectCols.length > 0 ? selectCols.map((c) => `"${c}"`).join(', ') : '*';
          await pool.query(`SELECT ${colList} FROM "${spec.table}" LIMIT 1`);
          selectSmokeOk = true;
          selectSmokePassedCount += 1;
        } catch (err: any) {
          selectSmokeOk = false;
          const smokeErrMsg = String(err?.message || 'SELECT smoke check gagal.');
          selectSmokeError = smokeErrMsg;
          selectSmokeFailedTables.push({ table: spec.table, error: smokeErrMsg });
        }

        try {
          const cntRes = await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${spec.table}"`);
          rowCount = Number(cntRes.rows[0]?.cnt || 0);
        } catch {
          rowCount = null;
        }
      }

      if (!exists) {
        missingTables.push(spec.table);
        migrationPlan.push({
          id: `create_table:${spec.table}`,
          table: spec.table,
          module: spec.module,
          reason: `Tabel ${spec.table} belum ada di branch staging.`,
          statementType: 'CREATE_TABLE_IF_NOT_EXISTS',
          sql: spec.createSql,
        });
        for (const idx of specIndexes) {
          migrationPlan.push({
            id: `create_index:${spec.table}:${idx.name}`,
            table: spec.table,
            module: spec.module,
            reason: `Index ${idx.name} diperlukan untuk query ${spec.table}.`,
            statementType: 'CREATE_INDEX_IF_NOT_EXISTS',
            sql: idx.sql,
          });
        }
      } else {
        if (missingCols.length > 0) {
          missingColumnsTotal += missingCols.length;
          for (const col of missingCols) {
            migrationPlan.push({
              id: `add_col:${spec.table}:${col}`,
              table: spec.table,
              module: spec.module,
              reason: `Kolom ${spec.table}.${col} belum ada di branch staging.`,
              statementType: 'ADD_COLUMN_IF_NOT_EXISTS',
              sql: alterMap[col],
            });
          }
        }
        if (missingIdxSpecs.length > 0) {
          missingIndexesTotal += missingIdxSpecs.length;
          for (const idx of missingIdxSpecs) {
            migrationPlan.push({
              id: `create_index:${spec.table}:${idx.name}`,
              table: spec.table,
              module: spec.module,
              reason: `Index ${idx.name} belum ada pada tabel ${spec.table}.`,
              statementType: 'CREATE_INDEX_IF_NOT_EXISTS',
              sql: idx.sql,
            });
          }
        }
      }

      tables.push({
        table: spec.table,
        module: spec.module,
        exists,
        columnCount: presentCols.size,
        requiredColumns,
        missingColumns: missingCols,
        hasPrimaryKey: Boolean(pkByTable.get(spec.table)),
        foreignKeys: fkByTable.get(spec.table) || [],
        uniqueConstraints: uniqByTable.get(spec.table) || [],
        indexes: Array.from(presentIndexes).sort(),
        missingIndexes: missingIdxSpecs.map((i) => i.name),
        selectSmokeOk,
        ...(selectSmokeError ? { selectSmokeError } : {}),
        rowCount,
      });
    }

    const moduleMap = new Map<string, StagingTableInspection[]>();
    for (const t of tables) {
      if (!moduleMap.has(t.module)) moduleMap.set(t.module, []);
      moduleMap.get(t.module)!.push(t);
    }
    const modules: StagingModuleAudit[] = Array.from(moduleMap.entries()).map(([moduleName, list]) => {
      const mMissingTables = list.filter((x) => !x.exists).map((x) => x.table);
      const mMissingCols = list.reduce((sum, x) => sum + (x.exists ? x.missingColumns.length : 0), 0);
      const mMissingIdxs = list.reduce((sum, x) => sum + (x.exists ? x.missingIndexes.length : 0), 0);
      return {
        module: moduleName,
        tables: list.map((x) => x.table),
        existingCount: list.filter((x) => x.exists).length,
        totalTables: list.length,
        missingTables: mMissingTables,
        missingColumnsCount: mMissingCols,
        missingIndexesCount: mMissingIdxs,
        ready: mMissingTables.length === 0 && mMissingCols === 0 && mMissingIdxs === 0,
      };
    });

    return {
      checkedAt: new Date().toISOString(),
      stagingTarget: iso.stagingTarget,
      productionTarget: iso.productionTarget,
      isDistinctFromProduction: iso.isDistinctFromProduction,
      isolationMessage: iso.message,
      select1Ok: Number(probe?.select_one) === 1,
      select1Value: probe?.select_one !== undefined ? Number(probe.select_one) : null,
      connectedDatabase: probe?.database ? String(probe.database) : null,
      serverAddr: probe?.server_addr ? String(probe.server_addr) : null,
      pgVersion: probe?.pg_version ? String(probe.pg_version).split(',')[0] : null,
      serverTime: probe?.server_time ? String(probe.server_time) : null,
      totalExpectedTables: STAGING_TABLE_SPECS.length,
      existingExpectedTables: STAGING_TABLE_SPECS.length - missingTables.length,
      allPublicTables,
      unexpectedOrDuplicateTables,
      schemaMigrationsTableExists,
      appliedSchemaMigrationsCount,
      tables,
      modules,
      schemaReady: missingTables.length === 0 && missingColumnsTotal === 0 && missingIndexesTotal === 0,
      missingTables,
      missingColumnsTotal,
      missingIndexesTotal,
      selectSmokePassedCount,
      selectSmokeFailedTables,
      migrationPlan,
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

export async function runStagingCrudVerification(options?: {
  approveNonDestructiveMigration?: boolean;
}): Promise<StagingCrudVerificationResult> {
  const iso = evaluateStagingIsolation();
  const runId = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  if (!iso.ok) {
    return {
      executedAt: new Date().toISOString(),
      runId,
      stagingTarget: iso.stagingTarget,
      productionTarget: iso.productionTarget,
      isDistinctFromProduction: iso.isDistinctFromProduction,
      isolationMessage: iso.message,
      schemaReadyBeforeCrud: false,
      schemaReadyAfterMigration: false,
      migrationExecuted: false,
      abortedNeedsApproval: false,
      migrationPlan: [],
      appliedMigrations: [],
      failedMigrations: [],
      steps: [],
      reconnectPersistenceOk: false,
      cleanupOk: false,
      remainingDummyRows: -1,
      overallPassed: false,
      error: iso.message,
    };
  }

  let inspection = await inspectStagingDatabaseReadOnly();
  const schemaReadyBeforeCrud = inspection.schemaReady;
  let migrationExecuted = false;
  const appliedMigrations: StagingMigrationExecutionItem[] = [];
  const failedMigrations: StagingMigrationExecutionItem[] = [];

  if (!inspection.schemaReady) {
    if (!options?.approveNonDestructiveMigration) {
      return {
        executedAt: new Date().toISOString(),
        runId,
        stagingTarget: iso.stagingTarget,
        productionTarget: iso.productionTarget,
        isDistinctFromProduction: iso.isDistinctFromProduction,
        isolationMessage: iso.message,
        schemaReadyBeforeCrud: false,
        schemaReadyAfterMigration: false,
        migrationExecuted: false,
        abortedNeedsApproval: true,
        migrationPlan: inspection.migrationPlan,
        appliedMigrations: [],
        failedMigrations: [],
        inspectionAfter: inspection,
        steps: [],
        reconnectPersistenceOk: false,
        cleanupOk: true,
        remainingDummyRows: 0,
        overallPassed: false,
        error: 'Struktur tabel/kolom/index staging belum lengkap. Mohon tinjau dan setujui rencana migrasi non-destruktif terlebih dahulu.',
      };
    }

    const migPool = buildStagingPool(iso.stagingRaw);
    try {
      await migPool.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          id TEXT PRIMARY KEY,
          table_name TEXT NOT NULL,
          statement_type TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          checksum TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      // Order statements: CREATE TABLE first, then ADD COLUMN, then CREATE INDEX
      const orderedPlan = [
        ...inspection.migrationPlan.filter((m) => m.statementType === 'CREATE_TABLE_IF_NOT_EXISTS'),
        ...inspection.migrationPlan.filter((m) => m.statementType === 'ADD_COLUMN_IF_NOT_EXISTS'),
        ...inspection.migrationPlan.filter((m) => m.statementType === 'CREATE_INDEX_IF_NOT_EXISTS'),
      ];

      for (const item of orderedPlan) {
        try {
          await migPool.query(item.sql);
          const checksum = crypto.createHash('sha256').update(item.sql).digest('hex').slice(0, 16);
          await migPool.query(
            `INSERT INTO schema_migrations (id, table_name, statement_type, description, checksum, applied_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (id) DO UPDATE SET checksum = EXCLUDED.checksum, applied_at = NOW()`,
            [item.id, item.table, item.statementType, item.reason, checksum]
          );
          appliedMigrations.push({
            id: item.id,
            table: item.table,
            statementType: item.statementType,
            status: 'succeeded',
          });
        } catch (err: any) {
          failedMigrations.push({
            id: item.id,
            table: item.table,
            statementType: item.statementType,
            status: 'failed',
            error: err?.message || 'Gagal mengeksekusi DDL migrasi.',
          });
        }
      }
      migrationExecuted = true;
    } finally {
      await migPool.end().catch(() => {});
    }

    inspection = await inspectStagingDatabaseReadOnly();
    if (!inspection.schemaReady || failedMigrations.length > 0) {
      const missingList = [
        ...inspection.missingTables.map((t) => `table:${t}`),
        ...inspection.tables.filter((t) => t.exists && t.missingColumns.length > 0).map((t) => `${t.table}(${t.missingColumns.join(',')})`),
        ...inspection.tables.filter((t) => t.exists && t.missingIndexes.length > 0).map((t) => `${t.table}[idx:${t.missingIndexes.join(',')}]`),
      ];
      return {
        executedAt: new Date().toISOString(),
        runId,
        stagingTarget: iso.stagingTarget,
        productionTarget: iso.productionTarget,
        isDistinctFromProduction: iso.isDistinctFromProduction,
        isolationMessage: iso.message,
        schemaReadyBeforeCrud,
        schemaReadyAfterMigration: inspection.schemaReady,
        migrationExecuted,
        abortedNeedsApproval: false,
        migrationPlan: inspection.migrationPlan,
        appliedMigrations,
        failedMigrations,
        inspectionAfter: inspection,
        steps: [],
        reconnectPersistenceOk: false,
        cleanupOk: true,
        remainingDummyRows: 0,
        overallPassed: false,
        error: `Struktur tabel staging masih belum lengkap setelah migrasi non-destruktif: ${missingList.join('; ')}`,
      };
    }
  }

  const prefix = `__staging_audit_${runId}`;
  const testUid = `${prefix}_usr`;
  const testEmail = `${prefix}@staging-audit.invalid`;
  const testUsername = `stg_${runId.slice(0, 14)}`;
  const testTokenId = `${prefix}_prt`;
  const testTokenHash = crypto.createHash('sha256').update(`${prefix}_raw_tok`).digest('hex');
  const testTicketId = `${prefix}_tkt`;
  const testTicketMsgId = `${prefix}_tmsg`;
  const testNotifId = `${prefix}_ntf`;
  const testTplKey = `${prefix}_tpl`;
  const testBrandId = `${prefix}_brand`;
  const testAssetFile = `${prefix}_logo.png`;
  const testChatSessionId = `${prefix}_lcs`;
  const testChatMsgId = `${prefix}_lcm`;
  const testWebsiteId = `${prefix}_web`;
  const testShortLinkId = `${prefix}_sl`;
  const testShortSlug = `stg_${runId.slice(-8)}`;
  const testCampaignId = `${prefix}_cmp`;
  const testWithdrawalId = `${prefix}_wd`;
  const testTopupId = `${prefix}_top`;
  const testLedgerId = `${prefix}_tx`;
  const testKycId = `${prefix}_kyc`;

  const stepState: Record<
    string,
    {
      insertOk: boolean;
      selectOk: boolean;
      updateOk: boolean;
      reconnectSelectOk: boolean;
      deleteOk: boolean;
      detail: string;
    }
  > = {
    users: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    password_reset_tokens: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    support_tickets: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    support_chat_messages: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    notifications: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    notification_reads: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    email_templates: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    email_branding_config: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    email_assets: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    live_chat_sessions: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    live_chat_messages: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    websites: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    short_links: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    ad_campaigns: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    withdrawals: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    advertiser_topups: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    wallet_ledger: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
    identity_verifications: { insertOk: false, selectOk: false, updateOk: false, reconnectSelectOk: false, deleteOk: false, detail: '' },
  };

  let pool1: Pool | null = buildStagingPool(iso.stagingRaw);
  let pool2: Pool | null = null;
  let reconnectPersistenceOk = false;
  let cleanupOk = false;
  let remainingDummyRows = -1;
  let errorMsg: string | undefined;

  try {
    // 1. USERS CRUD
    await pool1.query(
      `INSERT INTO users (uid, email, username, full_name, role, status, account_status, available_balance, advertiser_balance, password_hash, local_password_override, session_epoch, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'both','active','active',12.500000,25.000000,'',false,1,NOW(),NOW())`,
      [testUid, testEmail, testUsername, 'Dummy Staging Initial']
    );
    stepState.users.insertOk = true;
    const uSel1 = await pool1.query(`SELECT full_name FROM users WHERE uid = $1`, [testUid]);
    assert(uSel1.rows[0]?.full_name === 'Dummy Staging Initial', 'SELECT users setelah INSERT gagal.');
    stepState.users.selectOk = true;
    await pool1.query(
      `UPDATE users SET full_name = $2, local_password_override = true, session_epoch = session_epoch + 1, updated_at = NOW() WHERE uid = $1`,
      [testUid, 'Dummy Staging Updated']
    );
    const uUpd1 = await pool1.query(`SELECT full_name, session_epoch FROM users WHERE uid = $1`, [testUid]);
    assert(
      uUpd1.rows[0]?.full_name === 'Dummy Staging Updated' && Number(uUpd1.rows[0]?.session_epoch) === 2,
      'UPDATE users gagal.'
    );
    stepState.users.updateOk = true;
    stepState.users.detail = `uid=${testUid}`;

    // 2. PASSWORD RESET TOKENS CRUD
    await pool1.query(
      `INSERT INTO password_reset_tokens (id, token_hash, uid, email, expires_at, created_ip, created_at)
       VALUES ($1,$2,$3,$4,NOW() + INTERVAL '1 hour','127.0.0.1',NOW())`,
      [testTokenId, testTokenHash, testUid, testEmail]
    );
    stepState.password_reset_tokens.insertOk = true;
    const prtSel = await pool1.query(
      `SELECT uid, used_at FROM password_reset_tokens WHERE token_hash = $1`,
      [testTokenHash]
    );
    assert(prtSel.rows[0]?.uid === testUid && prtSel.rows[0]?.used_at === null, 'SELECT password_reset_tokens gagal.');
    stepState.password_reset_tokens.selectOk = true;
    await pool1.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE token_hash = $1`, [testTokenHash]);
    const prtUpd = await pool1.query(`SELECT used_at FROM password_reset_tokens WHERE token_hash = $1`, [testTokenHash]);
    assert(Boolean(prtUpd.rows[0]?.used_at), 'UPDATE password_reset_tokens (single-use) gagal.');
    stepState.password_reset_tokens.updateOk = true;
    stepState.password_reset_tokens.detail = `id=${testTokenId}`;

    // 3. SUPPORT TICKETS CRUD
    await pool1.query(
      `INSERT INTO support_tickets (id, ticket_code, user_id, user_name, user_email, user_role, subject, category, priority, status, extra_data, created_at, updated_at)
       VALUES ($1,$2,$3,'Dummy Staging Updated',$4,'publisher','Uji CRUD Staging Ticket','Umum','medium','open','{"source":"staging-audit"}'::jsonb,NOW(),NOW())`,
      [testTicketId, `STG-${runId.slice(-4).toUpperCase()}`, testUid, testEmail]
    );
    stepState.support_tickets.insertOk = true;
    const tktSel = await pool1.query(`SELECT status FROM support_tickets WHERE id = $1`, [testTicketId]);
    assert(tktSel.rows[0]?.status === 'open', 'SELECT support_tickets gagal.');
    stepState.support_tickets.selectOk = true;
    await pool1.query(
      `UPDATE support_tickets SET status = 'waiting_user', priority = 'high', updated_at = NOW() WHERE id = $1`,
      [testTicketId]
    );
    const tktUpd = await pool1.query(`SELECT status, priority FROM support_tickets WHERE id = $1`, [testTicketId]);
    assert(tktUpd.rows[0]?.status === 'waiting_user' && tktUpd.rows[0]?.priority === 'high', 'UPDATE support_tickets gagal.');
    stepState.support_tickets.updateOk = true;
    stepState.support_tickets.detail = `id=${testTicketId}`;

    // 4. SUPPORT CHAT MESSAGES CRUD
    await pool1.query(
      `INSERT INTO support_chat_messages (id, ticket_id, sender_id, sender_name, sender_role, message, is_internal_note, attachments_json, extra_data, created_at)
       VALUES ($1,$2,'admin_staging','Admin Staging','admin','Pesan balasan staging awal',false,'[]'::jsonb,'{}'::jsonb,NOW())`,
      [testTicketMsgId, testTicketId]
    );
    stepState.support_chat_messages.insertOk = true;
    const tmsgSel = await pool1.query(`SELECT message FROM support_chat_messages WHERE id = $1`, [testTicketMsgId]);
    assert(tmsgSel.rows[0]?.message === 'Pesan balasan staging awal', 'SELECT support_chat_messages gagal.');
    stepState.support_chat_messages.selectOk = true;
    await pool1.query(
      `UPDATE support_chat_messages SET message = 'Pesan balasan staging diperbarui' WHERE id = $1`,
      [testTicketMsgId]
    );
    const tmsgUpd = await pool1.query(`SELECT message FROM support_chat_messages WHERE id = $1`, [testTicketMsgId]);
    assert(tmsgUpd.rows[0]?.message === 'Pesan balasan staging diperbarui', 'UPDATE support_chat_messages gagal.');
    stepState.support_chat_messages.updateOk = true;
    stepState.support_chat_messages.detail = `id=${testTicketMsgId}`;

    // 5. NOTIFICATIONS & NOTIFICATION READS CRUD (aligned with canonical server/db.ts schema!)
    await pool1.query(
      `INSERT INTO notifications (id, user_id, type, title, message, role_context, category, target_tab, related_id, extra_data, created_at)
       VALUES ($1,$2,'system','Judul Notif Staging','Isi notifikasi staging','publisher','system','support',$3,'{"source":"staging-audit"}'::jsonb,NOW())`,
      [testNotifId, testUid, testTicketId]
    );
    stepState.notifications.insertOk = true;
    const ntfSel = await pool1.query(`SELECT title, category FROM notifications WHERE id = $1`, [testNotifId]);
    assert(ntfSel.rows[0]?.title === 'Judul Notif Staging', 'SELECT notifications gagal.');
    stepState.notifications.selectOk = true;
    await pool1.query(
      `UPDATE notifications SET title = 'Judul Notif Diperbarui', extra_data = extra_data || '{"updatedBy":"staging"}'::jsonb WHERE id = $1`,
      [testNotifId]
    );
    const ntfUpd = await pool1.query(`SELECT title, extra_data FROM notifications WHERE id = $1`, [testNotifId]);
    assert(ntfUpd.rows[0]?.title === 'Judul Notif Diperbarui' && ntfUpd.rows[0]?.extra_data?.updatedBy === 'staging', 'UPDATE notifications gagal.');
    stepState.notifications.updateOk = true;
    stepState.notifications.detail = `id=${testNotifId}`;

    await pool1.query(
      `INSERT INTO notification_reads (user_id, notification_id, role_context, read_at)
       VALUES ($1,$2,'publisher',NOW())`,
      [testUid, testNotifId]
    );
    stepState.notification_reads.insertOk = true;
    const nrSel = await pool1.query(
      `SELECT role_context FROM notification_reads WHERE user_id = $1 AND notification_id = $2`,
      [testUid, testNotifId]
    );
    assert(nrSel.rows[0]?.role_context === 'publisher', 'SELECT notification_reads gagal.');
    stepState.notification_reads.selectOk = true;
    await pool1.query(
      `UPDATE notification_reads SET read_at = NOW() WHERE user_id = $1 AND notification_id = $2`,
      [testUid, testNotifId]
    );
    stepState.notification_reads.updateOk = true;
    stepState.notification_reads.detail = `notification_id=${testNotifId}`;

    // 6. EMAIL TEMPLATES CRUD
    await pool1.query(
      `INSERT INTO email_templates (template_key, role_group, category, subject, html, enabled, design_config, version, updated_at)
       VALUES ($1,'publisher','system','Subjek Staging Awal','<p>HTML Staging</p>',true,'{"primaryColor":"#2563eb"}'::jsonb,2,NOW())`,
      [testTplKey]
    );
    stepState.email_templates.insertOk = true;
    const tplSel = await pool1.query(`SELECT subject FROM email_templates WHERE template_key = $1`, [testTplKey]);
    assert(tplSel.rows[0]?.subject === 'Subjek Staging Awal', 'SELECT email_templates gagal.');
    stepState.email_templates.selectOk = true;
    await pool1.query(
      `UPDATE email_templates SET subject = 'Subjek Staging Diperbarui', version = 3, updated_at = NOW() WHERE template_key = $1`,
      [testTplKey]
    );
    const tplUpd = await pool1.query(`SELECT subject, version FROM email_templates WHERE template_key = $1`, [testTplKey]);
    assert(
      tplUpd.rows[0]?.subject === 'Subjek Staging Diperbarui' && Number(tplUpd.rows[0]?.version) === 3,
      'UPDATE email_templates gagal.'
    );
    stepState.email_templates.updateOk = true;
    stepState.email_templates.detail = `template_key=${testTplKey}`;

    // 7. EMAIL BRANDING CONFIG & EMAIL ASSETS CRUD
    await pool1.query(
      `INSERT INTO email_branding_config (id, logo_url, banner_url, primary_color, header_bg_color, footer_text, apply_globally, updated_at)
       VALUES ($1,'https://shortlinku.app/logo-staging.png','https://shortlinku.app/banner-staging.png','#2563eb','#0f172a','Staging Footer',false,NOW())`,
      [testBrandId]
    );
    stepState.email_branding_config.insertOk = true;
    const brSel = await pool1.query(`SELECT primary_color FROM email_branding_config WHERE id = $1`, [testBrandId]);
    assert(brSel.rows[0]?.primary_color === '#2563eb', 'SELECT email_branding_config gagal.');
    stepState.email_branding_config.selectOk = true;
    await pool1.query(
      `UPDATE email_branding_config SET primary_color = '#1d4ed8', updated_at = NOW() WHERE id = $1`,
      [testBrandId]
    );
    const brUpd = await pool1.query(`SELECT primary_color FROM email_branding_config WHERE id = $1`, [testBrandId]);
    assert(brUpd.rows[0]?.primary_color === '#1d4ed8', 'UPDATE email_branding_config gagal.');
    stepState.email_branding_config.updateOk = true;
    stepState.email_branding_config.detail = `id=${testBrandId}`;

    await pool1.query(
      `INSERT INTO email_assets (filename, mime_type, data_base64, asset_type, created_at)
       VALUES ($1,'image/png','iVBORw0KGgo=','logo',NOW())`,
      [testAssetFile]
    );
    stepState.email_assets.insertOk = true;
    const astSel = await pool1.query(`SELECT asset_type FROM email_assets WHERE filename = $1`, [testAssetFile]);
    assert(astSel.rows[0]?.asset_type === 'logo', 'SELECT email_assets gagal.');
    stepState.email_assets.selectOk = true;
    await pool1.query(`UPDATE email_assets SET asset_type = 'banner' WHERE filename = $1`, [testAssetFile]);
    const astUpd = await pool1.query(`SELECT asset_type FROM email_assets WHERE filename = $1`, [testAssetFile]);
    assert(astUpd.rows[0]?.asset_type === 'banner', 'UPDATE email_assets gagal.');
    stepState.email_assets.updateOk = true;
    stepState.email_assets.detail = `filename=${testAssetFile}`;

    // 8. LIVE CHAT SESSIONS & MESSAGES CRUD
    await pool1.query(
      `INSERT INTO live_chat_sessions (id, session_code, user_id, user_name, user_email, user_role, status, unread_for_admin, unread_for_user, last_message, created_at, updated_at)
       VALUES ($1,$2,$3,'Dummy Staging Updated',$4,'publisher','waiting',1,0,'Halo live chat staging',NOW(),NOW())`,
      [testChatSessionId, `LC-${runId.slice(-4).toUpperCase()}`, testUid, testEmail]
    );
    stepState.live_chat_sessions.insertOk = true;
    const lcsSel = await pool1.query(`SELECT status FROM live_chat_sessions WHERE id = $1`, [testChatSessionId]);
    assert(lcsSel.rows[0]?.status === 'waiting', 'SELECT live_chat_sessions gagal.');
    stepState.live_chat_sessions.selectOk = true;
    await pool1.query(
      `UPDATE live_chat_sessions SET status = 'closed', unread_for_admin = 0, ended_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [testChatSessionId]
    );
    const lcsUpd = await pool1.query(`SELECT status FROM live_chat_sessions WHERE id = $1`, [testChatSessionId]);
    assert(lcsUpd.rows[0]?.status === 'closed', 'UPDATE live_chat_sessions gagal.');
    stepState.live_chat_sessions.updateOk = true;
    stepState.live_chat_sessions.detail = `id=${testChatSessionId}`;

    await pool1.query(
      `INSERT INTO live_chat_messages (id, session_id, sender_id, sender_name, sender_role, message, created_at)
       VALUES ($1,$2,$3,'Dummy Staging Updated','user','Pesan live chat staging',NOW())`,
      [testChatMsgId, testChatSessionId, testUid]
    );
    stepState.live_chat_messages.insertOk = true;
    const lcmSel = await pool1.query(`SELECT message FROM live_chat_messages WHERE id = $1`, [testChatMsgId]);
    assert(lcmSel.rows[0]?.message === 'Pesan live chat staging', 'SELECT live_chat_messages gagal.');
    stepState.live_chat_messages.selectOk = true;
    await pool1.query(
      `UPDATE live_chat_messages SET message = 'Pesan live chat diperbarui', read_by_admin = true WHERE id = $1`,
      [testChatMsgId]
    );
    const lcmUpd = await pool1.query(`SELECT message, read_by_admin FROM live_chat_messages WHERE id = $1`, [testChatMsgId]);
    assert(
      lcmUpd.rows[0]?.message === 'Pesan live chat diperbarui' && lcmUpd.rows[0]?.read_by_admin === true,
      'UPDATE live_chat_messages gagal.'
    );
    stepState.live_chat_messages.updateOk = true;
    stepState.live_chat_messages.detail = `id=${testChatMsgId}`;

    // 9. PUBLISHER WEBSITES & SHORT LINKS CRUD
    await pool1.query(
      `INSERT INTO websites (id, user_id, name, domain, url, category, verification_method, verification_status, created_at, updated_at)
       VALUES ($1,$2,'Staging Site','staging-audit.invalid','https://staging-audit.invalid','Tech','meta','pending',NOW(),NOW())`,
      [testWebsiteId, testUid]
    );
    stepState.websites.insertOk = true;
    const webSel = await pool1.query(`SELECT verification_status FROM websites WHERE id = $1`, [testWebsiteId]);
    assert(webSel.rows[0]?.verification_status === 'pending', 'SELECT websites gagal.');
    stepState.websites.selectOk = true;
    await pool1.query(`UPDATE websites SET verification_status = 'verified', updated_at = NOW() WHERE id = $1`, [testWebsiteId]);
    const webUpd = await pool1.query(`SELECT verification_status FROM websites WHERE id = $1`, [testWebsiteId]);
    assert(webUpd.rows[0]?.verification_status === 'verified', 'UPDATE websites gagal.');
    stepState.websites.updateOk = true;
    stepState.websites.detail = `id=${testWebsiteId}`;

    await pool1.query(
      `INSERT INTO short_links (id, user_id, slug, original_url, title, redirect_mode, status, created_at, updated_at)
       VALUES ($1,$2,$3,'https://example.com/staging','Staging Link','monetized','active',NOW(),NOW())`,
      [testShortLinkId, testUid, testShortSlug]
    );
    stepState.short_links.insertOk = true;
    const slSel = await pool1.query(`SELECT status FROM short_links WHERE id = $1`, [testShortLinkId]);
    assert(slSel.rows[0]?.status === 'active', 'SELECT short_links gagal.');
    stepState.short_links.selectOk = true;
    await pool1.query(`UPDATE short_links SET total_clicks = 1, valid_clicks = 1, updated_at = NOW() WHERE id = $1`, [testShortLinkId]);
    const slUpd = await pool1.query(`SELECT valid_clicks FROM short_links WHERE id = $1`, [testShortLinkId]);
    assert(Number(slUpd.rows[0]?.valid_clicks) === 1, 'UPDATE short_links gagal.');
    stepState.short_links.updateOk = true;
    stepState.short_links.detail = `id=${testShortLinkId}`;

    // 10. ADVERTISER CAMPAIGNS CRUD
    await pool1.query(
      `INSERT INTO ad_campaigns (id, advertiser_id, name, ad_type, pricing_model, title, destination_url, status, bid_rate, daily_budget, total_budget, created_at, updated_at)
       VALUES ($1,$2,'Campaign Staging','banner','cpm','Judul Iklan Staging','https://example.com','pending_review',1.500000,10.000000,50.000000,NOW(),NOW())`,
      [testCampaignId, testUid]
    );
    stepState.ad_campaigns.insertOk = true;
    const cmpSel = await pool1.query(`SELECT status FROM ad_campaigns WHERE id = $1`, [testCampaignId]);
    assert(cmpSel.rows[0]?.status === 'pending_review', 'SELECT ad_campaigns gagal.');
    stepState.ad_campaigns.selectOk = true;
    await pool1.query(`UPDATE ad_campaigns SET status = 'active', updated_at = NOW() WHERE id = $1`, [testCampaignId]);
    const cmpUpd = await pool1.query(`SELECT status FROM ad_campaigns WHERE id = $1`, [testCampaignId]);
    assert(cmpUpd.rows[0]?.status === 'active', 'UPDATE ad_campaigns gagal.');
    stepState.ad_campaigns.updateOk = true;
    stepState.ad_campaigns.detail = `id=${testCampaignId}`;

    // 11. FINANCIAL MODULES (WITHDRAWALS, ADVERTISER TOPUPS, WALLET LEDGER) & KYC CRUD
    await pool1.query(
      `INSERT INTO withdrawals (id, user_id, amount, amount_idr, method, account_name, account_number, status, created_at, updated_at)
       VALUES ($1,$2,5.000000,80000,'BCA','Dummy Staging','0001234567','pending',NOW(),NOW())`,
      [testWithdrawalId, testUid]
    );
    stepState.withdrawals.insertOk = true;
    const wdSel = await pool1.query(`SELECT status FROM withdrawals WHERE id = $1`, [testWithdrawalId]);
    assert(wdSel.rows[0]?.status === 'pending', 'SELECT withdrawals gagal.');
    stepState.withdrawals.selectOk = true;
    await pool1.query(`UPDATE withdrawals SET status = 'approved', updated_at = NOW() WHERE id = $1`, [testWithdrawalId]);
    const wdUpd = await pool1.query(`SELECT status FROM withdrawals WHERE id = $1`, [testWithdrawalId]);
    assert(wdUpd.rows[0]?.status === 'approved', 'UPDATE withdrawals gagal.');
    stepState.withdrawals.updateOk = true;
    stepState.withdrawals.detail = `id=${testWithdrawalId}`;

    await pool1.query(
      `INSERT INTO advertiser_topups (id, user_id, amount_idr, amount_usd, method, channel, status, created_at, updated_at)
       VALUES ($1,$2,160000,10.000000,'qris','QRIS','pending',NOW(),NOW())`,
      [testTopupId, testUid]
    );
    stepState.advertiser_topups.insertOk = true;
    const topSel = await pool1.query(`SELECT status FROM advertiser_topups WHERE id = $1`, [testTopupId]);
    assert(topSel.rows[0]?.status === 'pending', 'SELECT advertiser_topups gagal.');
    stepState.advertiser_topups.selectOk = true;
    await pool1.query(`UPDATE advertiser_topups SET status = 'paid', updated_at = NOW() WHERE id = $1`, [testTopupId]);
    const topUpd = await pool1.query(`SELECT status FROM advertiser_topups WHERE id = $1`, [testTopupId]);
    assert(topUpd.rows[0]?.status === 'paid', 'UPDATE advertiser_topups gagal.');
    stepState.advertiser_topups.updateOk = true;
    stepState.advertiser_topups.detail = `id=${testTopupId}`;

    await pool1.query(
      `INSERT INTO wallet_ledger (id, user_id, role_context, type, amount_usd, platform_fee_usd, balance_after_usd, reference_id, description, status, created_at)
       VALUES ($1,$2,'advertiser','deposit',10.000000,0,35.000000,$3,'Topup staging audit','pending',NOW())`,
      [testLedgerId, testUid, testTopupId]
    );
    stepState.wallet_ledger.insertOk = true;
    const ldgSel = await pool1.query(`SELECT status FROM wallet_ledger WHERE id = $1`, [testLedgerId]);
    assert(ldgSel.rows[0]?.status === 'pending', 'SELECT wallet_ledger gagal.');
    stepState.wallet_ledger.selectOk = true;
    await pool1.query(`UPDATE wallet_ledger SET status = 'completed' WHERE id = $1`, [testLedgerId]);
    const ldgUpd = await pool1.query(`SELECT status FROM wallet_ledger WHERE id = $1`, [testLedgerId]);
    assert(ldgUpd.rows[0]?.status === 'completed', 'UPDATE wallet_ledger gagal.');
    stepState.wallet_ledger.updateOk = true;
    stepState.wallet_ledger.detail = `id=${testLedgerId}`;

    await pool1.query(
      `INSERT INTO identity_verifications (id, user_id, username, email, nik, full_name, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'3201010101010001','Dummy Staging Updated','pending',NOW(),NOW())`,
      [testKycId, testUid, testUsername, testEmail]
    );
    stepState.identity_verifications.insertOk = true;
    const kycSel = await pool1.query(`SELECT status FROM identity_verifications WHERE id = $1`, [testKycId]);
    assert(kycSel.rows[0]?.status === 'pending', 'SELECT identity_verifications gagal.');
    stepState.identity_verifications.selectOk = true;
    await pool1.query(`UPDATE identity_verifications SET status = 'approved', updated_at = NOW() WHERE id = $1`, [testKycId]);
    const kycUpd = await pool1.query(`SELECT status FROM identity_verifications WHERE id = $1`, [testKycId]);
    assert(kycUpd.rows[0]?.status === 'approved', 'UPDATE identity_verifications gagal.');
    stepState.identity_verifications.updateOk = true;
    stepState.identity_verifications.detail = `id=${testKycId}`;

    // Close Pool 1 completely and open a brand-new Pool 2 to prove PostgreSQL persistence across reconnect
    await pool1.end();
    pool1 = null;
    pool2 = buildStagingPool(iso.stagingRaw);

    const [
      reUser,
      reToken,
      reTicket,
      reTicketMsg,
      reNotif,
      reNotifRead,
      reTpl,
      reBrand,
      reAsset,
      reLcs,
      reLcm,
      reWeb,
      reSl,
      reCmp,
      reWd,
      reTop,
      reLdg,
      reKyc,
    ] = await Promise.all([
      pool2.query(`SELECT full_name FROM users WHERE uid = $1`, [testUid]),
      pool2.query(`SELECT used_at FROM password_reset_tokens WHERE token_hash = $1`, [testTokenHash]),
      pool2.query(`SELECT status FROM support_tickets WHERE id = $1`, [testTicketId]),
      pool2.query(`SELECT message FROM support_chat_messages WHERE id = $1`, [testTicketMsgId]),
      pool2.query(`SELECT title, extra_data FROM notifications WHERE id = $1`, [testNotifId]),
      pool2.query(`SELECT role_context FROM notification_reads WHERE user_id = $1 AND notification_id = $2`, [testUid, testNotifId]),
      pool2.query(`SELECT subject, version FROM email_templates WHERE template_key = $1`, [testTplKey]),
      pool2.query(`SELECT primary_color FROM email_branding_config WHERE id = $1`, [testBrandId]),
      pool2.query(`SELECT asset_type FROM email_assets WHERE filename = $1`, [testAssetFile]),
      pool2.query(`SELECT status FROM live_chat_sessions WHERE id = $1`, [testChatSessionId]),
      pool2.query(`SELECT message FROM live_chat_messages WHERE id = $1`, [testChatMsgId]),
      pool2.query(`SELECT verification_status FROM websites WHERE id = $1`, [testWebsiteId]),
      pool2.query(`SELECT valid_clicks FROM short_links WHERE id = $1`, [testShortLinkId]),
      pool2.query(`SELECT status FROM ad_campaigns WHERE id = $1`, [testCampaignId]),
      pool2.query(`SELECT status FROM withdrawals WHERE id = $1`, [testWithdrawalId]),
      pool2.query(`SELECT status FROM advertiser_topups WHERE id = $1`, [testTopupId]),
      pool2.query(`SELECT status FROM wallet_ledger WHERE id = $1`, [testLedgerId]),
      pool2.query(`SELECT status FROM identity_verifications WHERE id = $1`, [testKycId]),
    ]);

    stepState.users.reconnectSelectOk = reUser.rows[0]?.full_name === 'Dummy Staging Updated';
    stepState.password_reset_tokens.reconnectSelectOk = Boolean(reToken.rows[0]?.used_at);
    stepState.support_tickets.reconnectSelectOk = reTicket.rows[0]?.status === 'waiting_user';
    stepState.support_chat_messages.reconnectSelectOk = reTicketMsg.rows[0]?.message === 'Pesan balasan staging diperbarui';
    stepState.notifications.reconnectSelectOk =
      reNotif.rows[0]?.title === 'Judul Notif Diperbarui' && reNotif.rows[0]?.extra_data?.updatedBy === 'staging';
    stepState.notification_reads.reconnectSelectOk = reNotifRead.rows[0]?.role_context === 'publisher';
    stepState.email_templates.reconnectSelectOk = reTpl.rows[0]?.subject === 'Subjek Staging Diperbarui' && Number(reTpl.rows[0]?.version) === 3;
    stepState.email_branding_config.reconnectSelectOk = reBrand.rows[0]?.primary_color === '#1d4ed8';
    stepState.email_assets.reconnectSelectOk = reAsset.rows[0]?.asset_type === 'banner';
    stepState.live_chat_sessions.reconnectSelectOk = reLcs.rows[0]?.status === 'closed';
    stepState.live_chat_messages.reconnectSelectOk = reLcm.rows[0]?.message === 'Pesan live chat diperbarui';
    stepState.websites.reconnectSelectOk = reWeb.rows[0]?.verification_status === 'verified';
    stepState.short_links.reconnectSelectOk = Number(reSl.rows[0]?.valid_clicks) === 1;
    stepState.ad_campaigns.reconnectSelectOk = reCmp.rows[0]?.status === 'active';
    stepState.withdrawals.reconnectSelectOk = reWd.rows[0]?.status === 'approved';
    stepState.advertiser_topups.reconnectSelectOk = reTop.rows[0]?.status === 'paid';
    stepState.wallet_ledger.reconnectSelectOk = reLdg.rows[0]?.status === 'completed';
    stepState.identity_verifications.reconnectSelectOk = reKyc.rows[0]?.status === 'approved';

    reconnectPersistenceOk = Object.values(stepState).every((s) => s.reconnectSelectOk);
    assert(reconnectPersistenceOk, 'Salah satu entitas gagal verifikasi persistensi setelah koneksi ulang.');
  } catch (err: any) {
    errorMsg = err?.message || 'Gagal menjalankan verifikasi CRUD staging.';
  } finally {
    // Ensure all __staging_* dummy records are cleaned up on staging Pool in safe child -> parent order
    const cleanupPool = pool2 || pool1 || buildStagingPool(iso.stagingRaw);
    try {
      await cleanupPool.query(`DELETE FROM live_chat_messages WHERE id = $1`, [testChatMsgId]);
      stepState.live_chat_messages.deleteOk = true;
      await cleanupPool.query(`DELETE FROM live_chat_sessions WHERE id = $1`, [testChatSessionId]);
      stepState.live_chat_sessions.deleteOk = true;
      await cleanupPool.query(`DELETE FROM notification_reads WHERE user_id = $1`, [testUid]);
      stepState.notification_reads.deleteOk = true;
      await cleanupPool.query(`DELETE FROM notifications WHERE id = $1`, [testNotifId]);
      stepState.notifications.deleteOk = true;
      await cleanupPool.query(`DELETE FROM support_chat_messages WHERE id = $1`, [testTicketMsgId]);
      stepState.support_chat_messages.deleteOk = true;
      await cleanupPool.query(`DELETE FROM support_tickets WHERE id = $1`, [testTicketId]);
      stepState.support_tickets.deleteOk = true;
      await cleanupPool.query(`DELETE FROM email_templates WHERE template_key = $1`, [testTplKey]);
      stepState.email_templates.deleteOk = true;
      await cleanupPool.query(`DELETE FROM email_branding_config WHERE id = $1`, [testBrandId]);
      stepState.email_branding_config.deleteOk = true;
      await cleanupPool.query(`DELETE FROM email_assets WHERE filename = $1`, [testAssetFile]);
      stepState.email_assets.deleteOk = true;
      await cleanupPool.query(`DELETE FROM password_reset_tokens WHERE id = $1`, [testTokenId]);
      stepState.password_reset_tokens.deleteOk = true;
      await cleanupPool.query(`DELETE FROM wallet_ledger WHERE id = $1`, [testLedgerId]);
      stepState.wallet_ledger.deleteOk = true;
      await cleanupPool.query(`DELETE FROM withdrawals WHERE id = $1`, [testWithdrawalId]);
      stepState.withdrawals.deleteOk = true;
      await cleanupPool.query(`DELETE FROM advertiser_topups WHERE id = $1`, [testTopupId]);
      stepState.advertiser_topups.deleteOk = true;
      await cleanupPool.query(`DELETE FROM identity_verifications WHERE id = $1`, [testKycId]);
      stepState.identity_verifications.deleteOk = true;
      await cleanupPool.query(`DELETE FROM ad_campaigns WHERE id = $1`, [testCampaignId]);
      stepState.ad_campaigns.deleteOk = true;
      await cleanupPool.query(`DELETE FROM short_links WHERE id = $1`, [testShortLinkId]);
      stepState.short_links.deleteOk = true;
      await cleanupPool.query(`DELETE FROM websites WHERE id = $1`, [testWebsiteId]);
      stepState.websites.deleteOk = true;
      await cleanupPool.query(`DELETE FROM users WHERE uid = $1`, [testUid]);
      stepState.users.deleteOk = true;

      const likePattern = `${prefix}%`;
      const remRes = await cleanupPool.query<{ total: number }>(
        `SELECT (
          (SELECT COUNT(*)::int FROM users WHERE uid LIKE $1) +
          (SELECT COUNT(*)::int FROM password_reset_tokens WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM support_tickets WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM support_chat_messages WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM notifications WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM notification_reads WHERE user_id LIKE $1) +
          (SELECT COUNT(*)::int FROM email_templates WHERE template_key LIKE $1) +
          (SELECT COUNT(*)::int FROM email_branding_config WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM email_assets WHERE filename LIKE $1) +
          (SELECT COUNT(*)::int FROM live_chat_sessions WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM live_chat_messages WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM websites WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM short_links WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM ad_campaigns WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM withdrawals WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM advertiser_topups WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM wallet_ledger WHERE id LIKE $1) +
          (SELECT COUNT(*)::int FROM identity_verifications WHERE id LIKE $1)
        )::int AS total`,
        [likePattern]
      );
      remainingDummyRows = Number(remRes.rows[0]?.total ?? -1);
      cleanupOk = remainingDummyRows === 0;
    } catch {
      cleanupOk = false;
    } finally {
      if (pool1) await pool1.end().catch(() => {});
      if (pool2) await pool2.end().catch(() => {});
      if (cleanupPool !== pool1 && cleanupPool !== pool2) {
        await cleanupPool.end().catch(() => {});
      }
    }
  }

  const steps: StagingCrudStepResult[] = Object.entries(stepState).map(([entity, st]) => ({
    entity,
    ...st,
  }));

  const overallPassed =
    !errorMsg &&
    steps.every((s) => s.insertOk && s.selectOk && s.updateOk && s.reconnectSelectOk && s.deleteOk) &&
    reconnectPersistenceOk &&
    cleanupOk;

  return {
    executedAt: new Date().toISOString(),
    runId,
    stagingTarget: iso.stagingTarget,
    productionTarget: iso.productionTarget,
    isDistinctFromProduction: iso.isDistinctFromProduction,
    isolationMessage: iso.message,
    schemaReadyBeforeCrud,
    schemaReadyAfterMigration: inspection.schemaReady,
    migrationExecuted,
    abortedNeedsApproval: false,
    migrationPlan: inspection.migrationPlan,
    appliedMigrations,
    failedMigrations,
    inspectionAfter: inspection,
    steps,
    reconnectPersistenceOk,
    cleanupOk,
    remainingDummyRows,
    overallPassed,
    ...(errorMsg ? { error: errorMsg } : {}),
  };
}
