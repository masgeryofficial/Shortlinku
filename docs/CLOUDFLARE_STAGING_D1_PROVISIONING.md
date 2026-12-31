# Cloudflare Staging D1 Provisioning Guide (Phase 4C-1) — Shortlinku

## Executive Summary
This document provides the precise, step-by-step operational guide for provisioning the two D1 staging databases (`shortlinku-core-staging` and `shortlinku-analytics-staging`) for Shortlinku. All commands are strictly gated for manual operator execution with zero automatic mutation.

---

## 1. Cloudflare Account & Environment Re-Verification
- **Target Environment**: Staging (`--env staging`)
- **Worker Target Name**: `shortlinku-worker-staging`
- **Pre-requisite Command**: `wrangler login` `[MUTATING / AUTH]`
- **Identity Check Command**: `wrangler whoami` `[READ-ONLY]`

---

## 2. Staging Database Status Check
Before creating databases, operators should query existing remote D1 databases to confirm `shortlinku-core-staging` and `shortlinku-analytics-staging` do not yet exist:
- **Inspection Command**: `wrangler d1 list` `[READ-ONLY]`
- **Expected Outcome**: Verify that staging database names are absent, confirming a clean provisioning slate. Production databases (`shortlinku-core`, `shortlinku-analytics`) remain completely untouched.

---

## 3. D1 Database Creation Commands

### A. Create Core Staging Database
- **Command**: `wrangler d1 create shortlinku-core-staging` `[MUTATING]`
- **Impact**: Allocates a new remote SQLite database instance named `shortlinku-core-staging` on Cloudflare D1 and outputs a unique UUID `database_id`.

### B. Create Analytics Staging Database
- **Command**: `wrangler d1 create shortlinku-analytics-staging` `[MUTATING]`
- **Impact**: Allocates a new remote SQLite database instance named `shortlinku-analytics-staging` on Cloudflare D1 and outputs a unique UUID `database_id`.

---

## 4. Configuration Update Instructions (`wrangler.jsonc`)
Upon receiving the UUIDs from Step 3, operators must update **only** the `env.staging` block inside `/wrangler.jsonc`, leaving the production `d1_databases` block entirely unchanged:

```jsonc
"env": {
  "staging": {
    "d1_databases": [
      {
        "binding": "DB_CORE",
        "database_name": "shortlinku-core-staging",
        "database_id": "<GENERATED_CORE_UUID>",
        "migrations_dir": "cloudflare/d1/migrations/core"
      },
      {
        "binding": "DB_ANALYTICS",
        "database_name": "shortlinku-analytics-staging",
        "database_id": "<GENERATED_ANALYTICS_UUID>",
        "migrations_dir": "cloudflare/d1/migrations/analytics"
      }
    ]
  }
}
```

---

## 5. Post-Creation Verification
After updating `wrangler.jsonc`, verify connectivity and configuration validity using read-only info commands:
- `wrangler d1 info shortlinku-core-staging --env staging` `[READ-ONLY]`
- `wrangler d1 info shortlinku-analytics-staging --env staging` `[READ-ONLY]`

---

## 6. Zero Production Interference Guarantee
- All commands target the staging environment explicitly (`--env staging`) or create uniquely named staging assets (`shortlinku-core-staging`, `shortlinku-analytics-staging`).
- Production database bindings and database IDs (`00000000-0000-0000-0000-000000000001`, `00000000-0000-0000-0000-000000000002`) remain untouched.

---

## 7. Final Status
> **STATUS: READY**
> Awaiting operator review and approval to proceed with manual execution of Phase 4C-1 D1 staging provisioning.
