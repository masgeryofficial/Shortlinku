# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Preview Database Sync Isolation | `server.ts` | 1545 | When `DATABASE_URL_PREVIEW` was unset in `vercel-preview` mode on Vercel Serverless, auth precheck and user profile sync endpoints could fall through toward transient in-memory runtime state instead of failing closed. | High | Fixed | Added `requireDatabaseForAuthSyncOrReply()` across `/api/auth/register-precheck`, `/api/auth/register-credentials`, `/api/auth/login-precheck`, `/api/user/profile`, `/api/user/ensure`, and `/api/user/complete-profile` to return HTTP `503` (`DB_PREVIEW_NOT_CONFIGURED`) with explicit configuration diagnostics and zero fallback to Production DB. |
| Diagnostic Error Pass-Through | `src/lib/authErrors.ts` | 130 | Specific database availability and configuration error diagnostics were overwritten by generic sync-failure copy on the login/register form. | Medium | Fixed | Updated `formatAuthErrorMessage()` to preserve `db_preview_not_configured` and actionable backend availability diagnostics verbatim. |
| OAuth Redirect Error Retention | `src/context/AuthContext.tsx` | 751 | Startup `onAuthStateChanged(null)` cleared `getRedirectResult` failures (such as unauthorized Vercel domain errors) before users could read them. | Medium | Fixed | Added `redirectAuthErrorCaptured` tracking so redirect error messages remain visible until explicitly resolved or retried. |
| Serverless File Persistence | `server.ts` | 15169 | Uploaded account appeal evidence and custom theme thumbnails relied solely on local disk storage, which is ephemeral in Vercel Serverless Functions. | Medium | Fixed | Added Neon PostgreSQL persistence (`pgUpsertEmailAsset` / `pgGetEmailAsset` for `appeal_evidence` and `theme_thumbnail`) with local `/tmp` kept strictly as an optional read cache. |
| Admin Session Token Storage Alignment | `src/components/admin/AdminExtraTabs.tsx` | 346 | Audit log requests looked up the local fallback auth token in `localStorage` while `AuthContext` stored it in `sessionStorage`. | Low | Fixed | Switched token lookup in `AdminExtraTabs.tsx` to `window.sessionStorage`, matching `AuthContext.tsx`. |
| Transitive Package Advisories | `package.json` | — | Lockfile dependency scan flagged 18 transitive advisories in upstream `jspdf`, `firebase` / `firebase-admin` gRPC/XML/WebSocket subpackages, `@google/genai`, and dev-only `eslint`. | Low | Needs Follow-Up | Root dependencies already pin safe `ws@^8.23.0`; remaining transitive sub-dependencies require upstream `firebase-admin` / `jspdf` major version evaluation in a dedicated release window without breaking React 19 / Vite 8 compatibility. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Preview vs Production DB Isolation | `server/db.ts` | `SHORTLINKU_DEPLOYMENT_MODE=vercel-preview` restricts DB resolution strictly to `DATABASE_URL_PREVIEW`, never falls back to `DATABASE_URL` Production, rejects credential errors (`DB_AUTH_FAILED`) explicitly on Vercel/Production (`503`), and never exposes connection strings to clients. |
| Vercel Cold-Start Availability | `server.ts` | Exempts stateless runtime-config and public SDK routes (`/api/public/runtime-config`, `/sdk/*`, `/ads.js`, `/robots.txt`) from waiting on full 33-table store hydration so cold-start embedding responds immediately. |
| Ad Exchange Settlement & Dedup | `server/db.ts` | `txProcessAdExchangeSettlement()` locks advertiser and publisher rows in deterministic UID order (`FOR UPDATE`), verifies daily/total budget caps and advertiser balance before billing, enforces hourly visitor deduplication via `hourly_dedup_key`, and writes atomic ledger entries. |
| Strict Origin & CORS Control | `server.ts` | Admin and account APIs validate origins against `ALLOWED_ORIGINS`, `PUBLIC_APP_URL`, and `SITE_URL`, while public Publisher Ad SDK routes (`/sdk/*.js`, `/ads.js`, `/api/ad-unit/serve*`) intentionally allow cross-site embedding with `Cross-Origin-Resource-Policy: cross-origin`. |
| External Console Configuration | `Vercel Dashboard & Firebase Console` | Live `https://getshortlinku.vercel.app` already has `DATABASE_URL_PREVIEW`, `SHORTLINKU_DEPLOYMENT_MODE`, and `SDK_BASE_URL` active, and still requires setting `PUBLIC_APP_URL`, `SITE_URL`, `EMAIL_ASSET_BASE_URL`, and `ALLOWED_ORIGINS` in Vercel plus adding `getshortlinku.vercel.app` to Firebase Authorized Domains. |

## PoC Verification

### Unconfigured Preview Database Sync Guard

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Fail-Closed Database Guard During Vercel Preview Mode |
| Impact | High |
| Affected File | `server.ts:1545-1584` |
| Test Scenario | Sending `POST /api/auth/register-precheck` or `POST /api/user/profile` when `VERCEL=1`, `SHORTLINKU_DEPLOYMENT_MODE=vercel-preview`, and `DATABASE_URL_PREVIEW` is empty |

#### How It Was Fixed
Added `requireDatabaseForAuthSyncOrReply()` to verify active PostgreSQL availability whenever running on Vercel, in `vercel-preview` mode, or in `production` mode before reading or creating user profile/precheck records.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `POST /api/auth/register-precheck`, `POST /api/auth/login-precheck`, or `/api/user/profile` | Enters route handler in `server.ts` |
| 2 | Calls `requireDatabaseForAuthSyncOrReply()` (`server.ts:1545`) when `hasDatabaseUrl()` is `false` | Detects isolated preview/production mode without DB URL |
| 3 | Immediately responds with HTTP `503` and `code: 'DB_PREVIEW_NOT_CONFIGURED'` (`server.ts:1575`) without querying Production `DATABASE_URL` or creating transient in-memory profiles | **Handled Safely** |

#### Conclusion
**Fix Verified** - Missing `DATABASE_URL_PREVIEW` configuration on Vercel is rejected deterministically with HTTP `503` and surfaced directly to the UI without touching Production data or creating ephemeral accounts.

### Ephemeral Serverless Asset Persistence (Appeals & Theme Thumbnails)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Ephemeral Local Filesystem Dependency on Serverless Runtime |
| Impact | Medium |
| Affected File | `server.ts:15164-15241` & `server.ts:19603-19675` |
| Test Scenario | Uploading appeal evidence or theme thumbnail in one serverless invocation and fetching it later on a fresh cold-start container |

#### How It Was Fixed
Both upload routes store validated binary images in Neon PostgreSQL (`pgUpsertEmailAsset`) and read routes fall back seamlessly to `pgGetEmailAsset` when local `/tmp` does not contain the file.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated upload reaches `POST /api/account-appeals/evidence` or `POST /api/admin/themes/thumbnail` | Signature/MIME bytes validated (`server.ts:15149`, `19588`) |
| 2 | Binary asset persisted in PostgreSQL (`pgUpsertEmailAsset`) alongside optional `/tmp` cache write | Persisted across serverless containers |
| 3 | Subsequent `GET` check on cold container finds `/tmp` empty and queries `pgGetEmailAsset(safeName)` (`server.ts:15220`, `19660`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Appeal attachments and custom theme thumbnails remain accessible across Vercel serverless cold starts as soon as `DATABASE_URL_PREVIEW` (or `DATABASE_URL`) is configured.
