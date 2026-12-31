# Cloudflare Final Cutover Readiness

## Executive Summary
This document defines the strict safety gates, pre-flight checks, and execution steps for transitioning Shortlinku from staging to production Cloudflare infrastructure.

---

## 1. Cutover Safety Gates
1. **Zero Downtime Migration**: D1 database migration executed with CDC change capture enabled.
2. **Durable Object Drain**: All active sessions drained cleanly via `/internal/do/drain-all`.
3. **Writer Fence Activation**: Neon DB placed in read-only mode while D1 is activated via `/internal/d1/fence`.
4. **DNS Switch**: Cloudflare DNS record pointing root and API domains to Worker script.

---

## 2. Rollback Plan
If critical anomalies occur post-cutover:
1. Activate D1 read-only fence (`d1_read_only_drain`).
2. Restore Neon database primary writer status.
3. Revert Worker router dispatch to legacy proxy if required.
