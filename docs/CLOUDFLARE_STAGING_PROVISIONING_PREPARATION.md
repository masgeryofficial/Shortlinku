# Staging Provisioning Preparation Report — Shortlinku Cloudflare-Only

## Executive Summary
This document provides the concrete checklist and step-by-step provisioning sequence for Shortlinku's Cloudflare Staging environment (`--env staging`). In accordance with safety rules, every operation is explicitly labeled as either `[MUTATING]` (creates or modifies cloud resources) or `[READ-ONLY]` (inspects status or configuration). No provisioning commands are executed automatically.

---

## 1. Provisioning Checklist & Execution Order

### Step 1: D1 Staging Databases & Migrations (`[MUTATING]`)
- **Databases Required**:
  1. `shortlinku-core-staging` (Core domain tables, users, wallets, shortlinks, campaigns, ledger)
  2. `shortlinku-analytics-staging` (Analytics event logs, click streams)
- **Commands**:
  - `wrangler d1 create shortlinku-core-staging` `[MUTATING]`
  - `wrangler d1 create shortlinku-analytics-staging` `[MUTATING]`
  - Update `wrangler.jsonc` with the generated database IDs for `env.staging`.
- **Migration Application Sequence**:
  - Core migrations: `wrangler d1 execute shortlinku-core-staging --env staging --file=cloudflare/d1/migrations/core/0001_initial_schema.sql` `[MUTATING]`
  - Analytics migrations: `wrangler d1 execute shortlinku-analytics-staging --env staging --file=cloudflare/d1/migrations/analytics/0001_analytics_schema.sql` `[MUTATING]`

### Step 2: R2 Staging Buckets (`[MUTATING]`)
- **Buckets Required**:
  1. `shortlinku-assets-staging` (Public assets and uploads)
  2. `shortlinku-kyc-private-staging` (Encrypted KYC documents and sensitive ID images)
- **Commands**:
  - `wrangler r2 bucket create shortlinku-assets-staging` `[MUTATING]`
  - `wrangler r2 bucket create shortlinku-kyc-private-staging` `[MUTATING]`

### Step 3: Queues Staging (`[MUTATING]`)
- **Queue Required**:
  - `shortlinku-jobs-staging` (Asynchronous event processing, analytics dispatch, notification delivery)
- **Commands**:
  - `wrangler queues create shortlinku-jobs-staging` `[MUTATING]`

### Step 4: Durable Objects Staging (`[READ-ONLY]` / Automatic)
- **Classes Required**:
  1. `RealtimeHub` (Migration tag `v1`)
  2. `UserWalletDO` (Migration tag `v2`)
  3. `CampaignBudgetDO` (Migration tag `v2`)
  4. `PaymentOrderDO` (Migration tag `v2`)
  5. `SettlementCoordinatorDO` (Migration tag `v2`)
- **Inspection Command**:
  - `wrangler durable-objects list --env staging` `[READ-ONLY]`
  *(Note: Durable Object SQLite storage classes and SQL migrations are automatically provisioned and migrated upon worker deployment via `wrangler.jsonc` migrations configuration).*

### Step 5: Secrets Staging Provisioning (`[MUTATING]`)
- **Secrets Required**:
  1. `RESEND_API_KEY`: API key for HTTPS email engine dispatch. (Source: Resend / email provider dashboard).
  2. `R2_SIGNING_SECRET`: HMAC secret for signing private R2 KYC URLs. (Source: Generated secure random 256-bit hex string).
  3. `PAYMENT_WEBHOOK_SECRET`: HMAC signature secret for verifying payment gateway top-up webhooks. (Source: Payment gateway configuration).
  4. `REALTIME_INTERNAL_SECRET`: Internal bearer secret for WebSocket hub authentication and service-to-service calls. (Source: Generated secure random string).
  5. `FIELD_CIPHER_KEYS_JSON`: AES-256-GCM active key ring JSON for field-level PII encryption (NIK, KTP, bank accounts). (Source: Key management key ring).
- **Commands**:
  - `wrangler secret put --env staging RESEND_API_KEY` `[MUTATING]`
  - `wrangler secret put --env staging R2_SIGNING_SECRET` `[MUTATING]`
  - `wrangler secret put --env staging PAYMENT_WEBHOOK_SECRET` `[MUTATING]`
  - `wrangler secret put --env staging REALTIME_INTERNAL_SECRET` `[MUTATING]`
  - `wrangler secret put --env staging FIELD_CIPHER_KEYS_JSON` `[MUTATING]`

### Step 6: GitHub Actions CI Runner Setup (`[READ-ONLY]` / Configuration)
- **Runner Requirements**: GitHub-hosted runner (`ubuntu-latest`) or Cloudflare Pages CI.
- **Workflow Permissions**: Repository secrets configured (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- **Inspection Command**:
  - `wrangler whoami` `[READ-ONLY]`

### Step 7: Environment Isolation Verification (`[READ-ONLY]`)
- **Verification Audit**:
  - Hyperdrive is explicitly set to `[]` in staging (`wrangler.jsonc`), preventing any connection to production Neon Postgres.
  - All staging resource names end with `-staging`.
  - Staging worker name is `shortlinku-worker-staging`.
- **Inspection Command**:
  - `wrangler dev --env staging --test-scheduled` `[READ-ONLY]`

---

## 2. Manual Execution Order for Operators

Operators must execute the following ordered sequence manually before attempting staging deployment:

1. **Authentication**: Run `wrangler login` to authenticate with the Cloudflare account. `[MUTATING]`
2. **Provision D1 Databases**:
   - Run `wrangler d1 create shortlinku-core-staging` `[MUTATING]`
   - Run `wrangler d1 create shortlinku-analytics-staging` `[MUTATING]`
   - Update `database_id` fields in `wrangler.jsonc` under `env.staging`.
3. **Run D1 Migrations**:
   - Execute core schema migration SQL files against `shortlinku-core-staging`. `[MUTATING]`
   - Execute analytics schema migration SQL files against `shortlinku-analytics-staging`. `[MUTATING]`
4. **Provision R2 Buckets**:
   - Run `wrangler r2 bucket create shortlinku-assets-staging` `[MUTATING]`
   - Run `wrangler r2 bucket create shortlinku-kyc-private-staging` `[MUTATING]`
5. **Provision Queues**:
   - Run `wrangler queues create shortlinku-jobs-staging` `[MUTATING]`
6. **Set Secrets**:
   - Execute `wrangler secret put --env staging <SECRET_NAME>` for each of the 5 required secrets. `[MUTATING]`
7. **Verify Readiness**:
   - Run `wrangler deploy --env staging --dry-run` to validate bundle construction and bindings. `[READ-ONLY]`
