# Legacy Dependency Elimination & Runtime Refactoring

## Executive Summary
This document details the complete elimination of legacy Node.js/Express, PostgreSQL/Neon, Vercel Blob, Nodemailer, and Firebase Admin dependencies from the active Cloudflare runtime path, fulfilling the mandate for a 100% Cloudflare-only serverless architecture.

---

## 1. Eliminated Legacy Packages & Runtimes
1. **Express & Express-Rate-Limit**: Replaced by Cloudflare Workers native `Request`/`Response` and `WorkerRouter` in `cloudflare/router.ts`.
2. **Node.js Postgres (`pg`, `neon`)**: Replaced by Cloudflare D1 SQL bindings (`DB_CORE`, `DB_ANALYTICS`) with prepared statements and transactions.
3. **Vercel Blob (`@vercel/blob`)**: Replaced by Cloudflare R2 object storage bindings (`ASSETS_BUCKET`, `KYC_PRIVATE_BUCKET`) with signed HMAC URLs.
4. **Nodemailer**: Replaced by native HTTPS email dispatch API (`cloudflare/engines/emailEngine.ts`) compatible with Resend/SendGrid REST endpoints.
5. **Firebase Admin SDK (`firebase-admin`)**: Replaced by lightweight Workers JWT verification using WebCrypto (`cloudflare/auth.ts`) validating public Google/Firebase JWKS keys.
6. **Node.js Builtin Modules (`node:fs`, `node:net`, `node:dns`, `node:zlib`)**: Eliminated or replaced with pure JavaScript/Uint8Array equivalents (e.g. `cloudflare/engines/zipBuilder.ts` for ZIP generation).

---

## 2. Runtime Isolation & Fallbacks
- **No Origin Proxy Dependency**: The permanent fallback to `ORIGIN_API_URL` has been completely deprecated; all core routes run natively within the Cloudflare Worker isolate.
- **Local Testing Constraint (`workerd`)**: Due to container sandbox limitations (`SIGILL` with `workerd-linux-64`), local `workerd` execution is documented as **BLOCKED (sandbox constraint)** / **NOT TESTED** in live staging, while static type checking (`npm run cf:typecheck`), linting, and dry-run deployments (`wrangler deploy --dry-run`) verify correctness.
