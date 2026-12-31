# Shortlinku Cloudflare Live Migration, Cutover & Decommission Runbook

## 1. Inventaris Resource Cloudflare (Staging & Production Terpisah)
| Komponen | Staging | Production | Keterangan |
|---|---|---|---|
| Worker Name | `shortlinku-worker-staging` | `shortlinku-worker` | Deploy dari `wrangler.jsonc` |
| D1 Core | `shortlinku-core-staging` | `shortlinku-core` | 66 tabel domain + 9 governance, 128 indeks |
| D1 Analytics | `shortlinku-analytics-staging` | `shortlinku-analytics` | 10 tabel domain + 3 governance, 33 indeks |
| R2 Assets | `shortlinku-assets-staging` | `shortlinku-assets-prod` | Media video/banner publik |
| R2 KYC Private | `shortlinku-kyc-private-staging` | `shortlinku-kyc-private-prod` | Dokumen KYC terenkripsi + signed URL HMAC |
| Queue | `shortlinku-jobs-staging` | `shortlinku-jobs-prod` | Consumer `max_batch_size=25` |
| Durable Objects | `RealtimeHub`, `UserWalletDO`, `CampaignBudgetDO`, `PaymentOrderDO`, `SettlementCoordinatorDO` | Sama (terisolasi per env) | Migrations `v1` + `v2` SQLite-backed |
| Cron Triggers | opsional staging | `5 0 * * *` (settlement), `0 * * * *` (payload TTL 180d & CDC purge) | Terjadwal otomatis |

## 2. Daftar Secrets Per Environment (`wrangler secret put`)
Gunakan nilai acak berbeda antara **staging** dan **production** (dilarang reuse lintas role/env):
1. `USER_SESSION_SECRET` (>= 32 byte random)
2. `ADMIN_SESSION_SECRET` (>= 32 byte random, wajib terpisah dari `USER_SESSION_SECRET`)
3. `REALTIME_INTERNAL_SECRET` (>= 32 byte random)
4. `FIELD_CIPHER_ACTIVE_KID` (mis. `v1`)
5. `FIELD_CIPHER_KEYS_JSON` (`{"v1":"<64-hex-32-bytes>"}`)
6. `R2_SIGNING_SECRET` (>= 32 byte random)
7. `PAYMENT_WEBHOOK_SECRET` (HMAC secret Midtrans/Stripe)
8. `FIREBASE_WEB_API_KEY`
9. `RESEND_API_KEY`

## 3. Urutan Provisioning Tahap 3B (Belum Dijalankan — Membutuhkan Persetujuan & Token CF)
1. `npx wrangler d1 create shortlinku-core-staging` & `shortlinku-analytics-staging`
2. `npx wrangler d1 create shortlinku-core` & `shortlinku-analytics`
3. Perbarui `database_id` pada `wrangler.jsonc` untuk kedua environment.
4. `npx wrangler r2 bucket create shortlinku-assets-staging` / `shortlinku-kyc-private-staging` / `shortlinku-assets-prod` / `shortlinku-kyc-private-prod`
5. `npx wrangler queues create shortlinku-jobs-staging` & `shortlinku-jobs-prod`
6. `npx wrangler d1 migrations apply shortlinku-core-staging --env staging --remote` & `shortlinku-analytics-staging --env staging --remote`
7. `npx wrangler d1 migrations apply shortlinku-core --remote` & `shortlinku-analytics --remote`
8. Set seluruh secrets via `wrangler secret put ...` lalu `npx wrangler deploy --env staging`.

## 4. Prosedur Cutover & Zero-Data-Loss Rollback (Tahap 5 & 6)
1. **Backup Neon Lengkap**: `pg_dump --format=custom --no-owner "$NEON_DATABASE_URL" > neon_pre_cutover.dump`
2. **Restore Verification**: Restore ke database staging/temporary (`pg_restore`) dan validasi jumlah baris serta checksum saldo seluruh user.
3. **Initial Data Migration**: `npx tsx scripts/migrate-neon-to-d1.ts --mode=execute --checkpoint=.migrate-d1-checkpoint.json` (Tier `0 -> 3`, enkripsi PII AES-256-GCM, baseline pembukaan `opening_user_baselines`, rekonsiliasi `BigInt`).
4. **Writer Freeze Neon (Window 2-5 menit)**: Set mode read-only pada aplikasi Origin lama, habiskan antrean webhook/settlement berjalan, lalu jalankan delta sync terakhir ke D1.
5. **Final Reconciliation**: Verifikasi jumlah baris 76 tabel = 0 selisih dan `SUM` `BigInt` setiap kolom keuangan identik 100%.
6. **Traffic Cutover**: Aktifkan Cloudflare DNS / Worker routes tanpa `ORIGIN_API_URL` (setelah seluruh 389 route dipastikan terporting penuh).
7. **Production Smoke Tests**: `/healthz`, `/api/d1/status`, auth user & admin, shortlink redirect, topup webhook dry-run, withdrawal reservation, settlement batch.
8. **Monitoring Aktif**: Pantau error rate Worker, antrean Queue DLQ, alarm DO, dan `cdc_change_journal` lag.
9. **Prosedur Rollback Tanpa Kehilangan Transaksi**:
   - Panggil `POST /internal/d1/fence` dengan `mode = "d1_read_only_drain"` (memblokir semua tulis baru secara atomik di SQLite trigger).
   - Panggil `POST /internal/do/drain-all` hingga semua DO berstatus `DRAINED_CLEAN`.
   - Jalankan `scripts/cutover-orchestrator.ts` (`runRollbackSimulation` / CDC reverse-sync `replayCdcBatchToPgClient`) untuk mereplay seluruh `cdc_change_journal` pasca-cutover ke Neon dalam urutan FK DAG `Tier 0->3` & `DELETE Tier 3->0` dalam transaksi Neon tunggal.
   - Verifikasi paritas saldo Neon = D1, ubah fence ke `"neon_restored"`, lalu kembalikan DNS/route ke origin Neon.
10. **Masa Observasi >= 7 Hari**: Selama `rollback_window_closed = 0`, `cdc_change_journal` tidak boleh dihapus (`trg_cdc_retention_bd`).
11. **Decommission Vercel & Neon**: Hanya setelah >= 7 hari zero discrepancy, set `cdc_retention_state.rollback_window_closed = 1`, backup final Neon disimpan di R2/cold storage, baru nonaktifkan Vercel project & Neon compute.
