#!/usr/bin/env bash
set -euo pipefail
umask 077

# Shortlinku Tahap A — Prepare Configuration (Cloudflare Worker <-> Vercel).
# STRICTLY separates preparation from deployment:
# - NEVER calls `wrangler secret put` (which deploys immediately on Cloudflare).
# - Uses `wrangler versions secret put` ONLY (creates an undeployed Worker Version).
# - NEVER runs `wrangler deploy`, `wrangler versions deploy`, `vercel deploy`, or `vercel --prod`.
# - NEVER prints, logs, or saves any secret to disk or process argv.
# - Note: `unset` removes shell variable references; it does NOT physically zero kernel RAM.

PROD_WORKER_NAME="shortlinku-worker"
STAGING_WORKER_NAME="shortlinku-worker-staging"
PRIMARY_ORIGIN="https://getshortlinku.vercel.app"
WRANGLER_CONFIG_FILE="wrangler.jsonc"
MIN_WRANGLER_VERSION="3.73.0"
EXPECTED_VERCEL_PROJECT_ID="prj_GrV63nICEjQg7RWR3kyzC2HCoFp8"
EXPECTED_VERCEL_ORG_ID="team_d7sMKz3ue9z0k8RDCUwwrMy7"
VERCEL_PROJECT_FILE=".vercel/project.json"
PROBE_TARGET="user:__sl_connectivity_probe__"

WITH_STAGING="false"
ALLOW_PROD_CUSTOM_DOMAIN=""
ALLOW_STAGING_CUSTOM_DOMAIN=""

RT_SECRET=""
STAGING_RT_SECRET=""

# Explicit mutation tracking for partial-failure reporting.
CHANGES_STARTED="false"
REPORT_PRINTED="false"
INTERRUPTED_SIGNAL=""

PROD_WORKER_VERSION_PREPARED="false"
PROD_WORKER_VERSION_ID=""
PROD_VERCEL_URL_STATE="unchanged"
PROD_VERCEL_WS_STATE="unchanged"
PROD_VERCEL_SECRET_STATE="unchanged"

STAGING_WORKER_VERSION_PREPARED="false"
STAGING_WORKER_VERSION_ID=""
STAGING_VERCEL_URL_STATE="unchanged"
STAGING_VERCEL_WS_STATE="unchanged"
STAGING_VERCEL_SECRET_STATE="unchanged"

# Detected CLI capabilities (verified at runtime, never assumed).
WRANGLER_DETECTED_VERSION=""
VERCEL_CAPABILITY_CHECK_OK="false"
VERCEL_LS_HELP_OK="false"
VERCEL_LS_SUPPORTS_ENVIRONMENT_FLAG="false"
VERCEL_SUPPORTS_ENVIRONMENT_FLAG="false"
VERCEL_SUPPORTS_TYPE_FLAG="false"
VERCEL_SUPPORTS_TYPE_SECRET="false"
VERCEL_SUPPORTS_SENSITIVE="false"
VERCEL_SECRET_PROTECTION_MODE="none" # type-secret | sensitive | none
VERCEL_SUPPORTS_FORCE="false"
VERCEL_SUPPORTS_ADD_YES="false"
VERCEL_SUPPORTS_RM_YES="false"
WRANGLER_BIN=()

print_partial_state_report() {
  if [[ "$REPORT_PRINTED" == "true" ]]; then
    return 0
  fi
  REPORT_PRINTED="true"
  echo ""
  echo "=== LAPORAN STATE KONFIGURASI (TAHAP A — BELUM DIDEPLOY) ==="
  if [[ -n "$INTERRUPTED_SIGNAL" ]]; then
    echo "- Proses dihentikan oleh sinyal: $INTERRUPTED_SIGNAL"
  fi
  echo "- Worker production ($PROD_WORKER_NAME) version secret prepared : $PROD_WORKER_VERSION_PREPARED (versionId=${PROD_WORKER_VERSION_ID:-none}, deployed=false)"
  echo "- Vercel Production CLOUDFLARE_WORKER_URL                       : $PROD_VERCEL_URL_STATE"
  echo "- Vercel Production VITE_REALTIME_WS_URL                        : $PROD_VERCEL_WS_STATE"
  echo "- Vercel Production REALTIME_INTERNAL_SECRET                    : $PROD_VERCEL_SECRET_STATE"
  if [[ "$WITH_STAGING" == "true" ]]; then
    echo "- Worker staging ($STAGING_WORKER_NAME) version secret prepared : $STAGING_WORKER_VERSION_PREPARED (versionId=${STAGING_WORKER_VERSION_ID:-none}, deployed=false)"
    echo "- Vercel Preview CLOUDFLARE_WORKER_URL                          : $STAGING_VERCEL_URL_STATE"
    echo "- Vercel Preview VITE_REALTIME_WS_URL                           : $STAGING_VERCEL_WS_STATE"
    echo "- Vercel Preview REALTIME_INTERNAL_SECRET                       : $STAGING_VERCEL_SECRET_STATE"
  fi
  echo "- Status deployment otomatis                                    : TIDAK ADA (deployment hanya di Tahap B)"
  echo "Catatan pemulihan aman:"
  echo "  * Worker secret yang sudah disiapkan berada pada versi belum aktif; versi aktif produksi tidak berubah."
  echo "  * Jika ada resource Vercel berstatus 'removed-pending-add', segera tambahkan ulang via 'vercel env add'."
  echo "  * Jangan mengirim secret/token melalui chat."
}

on_exit() {
  local rc=$?
  # Removes shell variable references (does NOT physically zero kernel RAM).
  unset RT_SECRET STAGING_RT_SECRET 2>/dev/null || true
  if [[ $rc -ne 0 && "$CHANGES_STARTED" == "true" ]]; then
    print_partial_state_report
  fi
  return $rc
}

on_int() {
  INTERRUPTED_SIGNAL="SIGINT"
  echo "" >&2
  echo "[INTERRUPTED] Menerima SIGINT; membersihkan referensi secret shell dan menghentikan proses." >&2
  exit 130
}

on_term() {
  INTERRUPTED_SIGNAL="SIGTERM"
  echo "" >&2
  echo "[INTERRUPTED] Menerima SIGTERM; membersihkan referensi secret shell dan menghentikan proses." >&2
  exit 143
}

usage() {
  cat <<'EOF'
Penggunaan (Tahap A — Prepare Configuration ONLY, TANPA deployment):
  bash scripts/configure-cloudflare-vercel.sh [opsi]

Opsi yang diizinkan:
  --with-staging                         Siapkan juga versi secret Worker staging & Vercel Preview secara terpisah.
  --allow-custom-domain <hostname>       Allowlist eksplisit custom domain HTTPS untuk production.
  --allow-staging-custom-domain <host>   Allowlist eksplisit custom domain HTTPS untuk staging.
  -h, --help                             Tampilkan bantuan ini.

Semua argumen lain ditolak (fail-closed).
Skrip ini TIDAK pernah melakukan deployment Cloudflare Worker maupun Vercel.
EOF
}

parse_args() {
  WITH_STAGING="false"
  ALLOW_PROD_CUSTOM_DOMAIN=""
  ALLOW_STAGING_CUSTOM_DOMAIN=""

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --with-staging)
        WITH_STAGING="true"
        shift
        ;;
      --allow-custom-domain)
        if [[ $# -lt 2 || -z "${2:-}" || "${2:-}" == -* ]]; then
          echo "[ERROR] --allow-custom-domain membutuhkan satu nilai hostname." >&2
          return 2
        fi
        ALLOW_PROD_CUSTOM_DOMAIN="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')"
        shift 2
        ;;
      --allow-staging-custom-domain)
        if [[ $# -lt 2 || -z "${2:-}" || "${2:-}" == -* ]]; then
          echo "[ERROR] --allow-staging-custom-domain membutuhkan satu nilai hostname." >&2
          return 2
        fi
        ALLOW_STAGING_CUSTOM_DOMAIN="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')"
        shift 2
        ;;
      -h|--help)
        usage
        return 100
        ;;
      *)
        echo "[ERROR] Argumen CLI tidak dikenal: $1" >&2
        usage >&2
        return 2
        ;;
    esac
  done
  return 0
}

generate_secret_hex32() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32 | tr -d '\r\n'
  else
    node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
  fi
}

is_valid_secret_hex32() {
  local value="$1"
  [[ "$value" =~ ^[0-9a-f]{64}$ ]]
}

json_field() {
  local json_input="$1"
  local field="$2"
  node -e "
    try {
      const d = JSON.parse(process.argv[1]);
      const v = d?.[process.argv[2]];
      process.stdout.write(v === undefined || v === null ? '' : String(v));
    } catch {
      process.stdout.write('');
    }
  " "$json_input" "$field"
}

is_valid_uuid() {
  local value="$1"
  [[ "$value" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]
}

extract_version_id() {
  local text="$1"
  local clean_text
  clean_text="$(printf '%s\n' "$text" | tr -d '\r' | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g')"

  local matches=()
  local line=""
  while IFS= read -r line; do
    if [[ "$line" == *"Created version "* ]]; then
      matches+=("$line")
    fi
  done <<< "$clean_text"

  if [[ ${#matches[@]} -eq 0 ]]; then
    echo "[BLOCKED] Output Wrangler tidak memuat baris eksplisit 'Created version <UUID>'." >&2
    return 1
  fi
  if [[ ${#matches[@]} -gt 1 ]]; then
    echo "[BLOCKED] Output Wrangler memuat lebih dari satu baris 'Created version' (${#matches[@]} baris); ditolak demi keamanan." >&2
    return 1
  fi

  local candidate=""
  candidate="$(printf '%s\n' "${matches[0]}" | sed -nE 's/.*Created version[[:space:]]+([^[:space:]]+).*/\1/p')"
  candidate="${candidate%.}"

  if [[ -z "$candidate" ]] || ! is_valid_uuid "$candidate"; then
    echo "[BLOCKED] Token setelah 'Created version' kosong atau bukan UUID valid." >&2
    return 1
  fi

  printf '%s\n' "$candidate"
  return 0
}

is_ipv4_literal() {
  local host="$1"
  [[ "$host" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]
}

is_blocked_common_host() {
  local host="$1"
  if [[ -z "$host" ]]; then
    return 0
  fi
  if [[ "$host" == "localhost" || "$host" == *.localhost ]]; then
    return 0
  fi
  if [[ "$host" == *:* || "$host" == \[* || "$host" == *\] ]]; then
    return 0
  fi
  if is_ipv4_literal "$host"; then
    return 0
  fi
  if [[ "$host" == .* || "$host" == *. || "$host" == *..* ]]; then
    return 0
  fi
  if [[ "$host" != *.* ]]; then
    return 0
  fi
  if [[ "$host" == "vercel.app" || "$host" == *.vercel.app ]]; then
    return 0
  fi
  if [[ "$host" == "local" || "$host" == *.local || "$host" == *.internal || "$host" == *.home.arpa ]]; then
    return 0
  fi
  return 1
}

validate_https_worker_url() {
  local raw="$1"
  local expected_mode="$2" # production | staging
  local custom_allowlist="${3:-}"

  local trimmed
  trimmed="$(printf '%s' "$raw" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
  local no_slash="${trimmed%/}"
  local lower
  lower="$(printf '%s' "$no_slash" | tr '[:upper:]' '[:lower:]')"

  if [[ "$lower" == *"/"* && "$lower" != https://* ]]; then
    echo "[ERROR] Format URL tidak valid." >&2
    return 1
  fi
  if [[ ! "$lower" =~ ^https://[a-z0-9.-]+$ ]]; then
    echo "[ERROR] URL wajib berformat https://HOST (tanpa port custom, userinfo, path, query, atau fragment)." >&2
    return 1
  fi

  local host="${lower#https://}"
  if is_blocked_common_host "$host"; then
    echo "[ERROR] Hostname ditolak (localhost, IP literal, trailing/double dot, atau *.vercel.app self-loop): $host" >&2
    return 1
  fi

  local custom_lc
  custom_lc="$(printf '%s' "$custom_allowlist" | tr '[:upper:]' '[:lower:]')"
  if [[ "$expected_mode" == "production" ]]; then
    if [[ "$host" == *"shortlinku-worker-staging"* ]]; then
      echo "[ERROR] Worker staging ($host) DILARANG digunakan sebagai Worker production." >&2
      return 1
    fi
    if [[ "$host" =~ ^shortlinku-worker\.[a-z0-9]([a-z0-9-]*[a-z0-9])?\.workers\.dev$ ]]; then
      printf '%s\n' "https://$host"
      return 0
    fi
    if [[ -n "$custom_lc" && "$host" == "$custom_lc" ]]; then
      printf '%s\n' "https://$host"
      return 0
    fi
    echo "[ERROR] Hostname production wajib shortlinku-worker.<account-subdomain>.workers.dev (atau allowlist eksplisit --allow-custom-domain)." >&2
    return 1
  fi

  if [[ "$expected_mode" == "staging" ]]; then
    if [[ "$host" =~ ^shortlinku-worker\.[a-z0-9]([a-z0-9-]*[a-z0-9])?\.workers\.dev$ ]]; then
      echo "[ERROR] Worker production ($host) DILARANG digunakan sebagai Worker staging." >&2
      return 1
    fi
    if [[ "$host" =~ ^shortlinku-worker-staging\.[a-z0-9]([a-z0-9-]*[a-z0-9])?\.workers\.dev$ ]]; then
      printf '%s\n' "https://$host"
      return 0
    fi
    if [[ -n "$custom_lc" && "$host" == "$custom_lc" ]]; then
      printf '%s\n' "https://$host"
      return 0
    fi
    echo "[ERROR] Hostname staging wajib shortlinku-worker-staging.<account-subdomain>.workers.dev (atau allowlist eksplisit --allow-staging-custom-domain)." >&2
    return 1
  fi

  echo "[ERROR] Mode validasi tidak valid: $expected_mode" >&2
  return 1
}

verify_vercel_project_identity() {
  local project_file="${1:-$VERCEL_PROJECT_FILE}"
  if [[ -L "$project_file" ]]; then
    echo "[BLOCKED] File $project_file adalah symlink dan ditolak demi keamanan." >&2
    return 1
  fi
  if [[ ! -f "$project_file" ]]; then
    echo "[BLOCKED] File $project_file tidak ditemukan. Jalankan: vercel link (pilih project Shortlinku)." >&2
    return 1
  fi

  local check_out=""
  if ! check_out="$(node -e "
    const fs = require('fs');
    const path = process.argv[1];
    let st;
    try {
      st = fs.lstatSync(path);
    } catch {
      console.error('[BLOCKED] Gagal membaca metadata file project Vercel.');
      process.exit(1);
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      console.error('[BLOCKED] File project Vercel bukan file reguler (symlink/tipe tidak valid ditolak).');
      process.exit(1);
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(path, 'utf8'));
    } catch {
      console.error('[FAIL] File project Vercel tidak berisi JSON valid.');
      process.exit(1);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      console.error('[FAIL] Struktur JSON project Vercel tidak valid.');
      process.exit(1);
    }
    if (typeof parsed.projectId !== 'string' || parsed.projectId !== process.argv[2]) {
      console.error('[FAIL] projectId Vercel tidak cocok dengan project Shortlinku yang diharapkan.');
      process.exit(1);
    }
    if (typeof parsed.orgId !== 'string' || parsed.orgId !== process.argv[3]) {
      console.error('[FAIL] orgId Vercel tidak cocok dengan team Shortlinku yang diharapkan.');
      process.exit(1);
    }
  " "$project_file" "$EXPECTED_VERCEL_PROJECT_ID" "$EXPECTED_VERCEL_ORG_ID" 2>&1)"; then
    printf '%s\n' "$check_out" >&2
    return 1
  fi
  echo "[OK] Identitas project Vercel terverifikasi (file reguler, projectId & orgId sesuai Shortlinku)."
  return 0
}

is_version_gte() {
  local current="$1"
  local minimum="$2"
  node -e "
    const parse = (v) => {
      const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    const a = parse(process.argv[1]);
    const b = parse(process.argv[2]);
    if (!a || !b) process.exit(2);
    for (let i = 0; i < 3; i++) {
      if (a[i] > b[i]) process.exit(0);
      if (a[i] < b[i]) process.exit(1);
    }
    process.exit(0);
  " "$current" "$minimum"
}

verify_wrangler_version() {
  local ver_out=""
  if ! ver_out="$("${WRANGLER_BIN[@]}" --version 2>&1)"; then
    echo "[BLOCKED] Gagal membaca versi Wrangler CLI." >&2
    return 1
  fi
  local clean_ver=""
  clean_ver="$(printf '%s\n' "$ver_out" | tr -d '\r' | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | tail -n 1 || true)"
  if [[ -z "$clean_ver" ]]; then
    echo "[BLOCKED] Versi Wrangler tidak dapat diparse secara ketat. Wajib >= $MIN_WRANGLER_VERSION untuk 'versions secret put' stabil." >&2
    return 1
  fi
  if ! is_version_gte "$clean_ver" "$MIN_WRANGLER_VERSION"; then
    echo "[BLOCKED] Versi Wrangler ($clean_ver) lebih rendah dari minimum yang dibutuhkan ($MIN_WRANGLER_VERSION) untuk 'versions secret put' stabil. Upgrade Wrangler terlebih dahulu." >&2
    return 1
  fi
  WRANGLER_DETECTED_VERSION="$clean_ver"
  echo "[OK] Versi Wrangler terverifikasi: $WRANGLER_DETECTED_VERSION (>= $MIN_WRANGLER_VERSION)"
  return 0
}

detect_wrangler_versions_secret_support() {
  local help_out=""
  if ! help_out="$("${WRANGLER_BIN[@]}" versions secret put --help 2>&1)"; then
    echo "[BLOCKED] Versi Wrangler saat ini tidak mendukung 'wrangler versions secret put'. Dihentikan tanpa fallback ke 'wrangler secret put'." >&2
    return 1
  fi
  if ! printf '%s' "$help_out" | grep -q 'versions secret put'; then
    echo "[BLOCKED] Output bantuan Wrangler tidak mengonfirmasi dukungan 'versions secret put'. Dihentikan tanpa fallback." >&2
    return 1
  fi
  return 0
}

classify_cli_error() {
  local err_text="$1"
  local lower
  lower="$(printf '%s' "$err_text" | tr '[:upper:]' '[:lower:]')"
  if [[ "$lower" =~ (unauthor|not logged|invalid token|forbidden|401|403|expired|auth) ]]; then
    echo "auth"
  elif [[ "$lower" =~ (econnreset|etimedout|enotfound|network|fetch failed|socket|timed out|502|503|504) ]]; then
    echo "network"
  elif [[ "$lower" =~ (unknown option|unexpected flag|unrecognized|invalid option|unknown flag|no such option) ]]; then
    echo "unsupported_option"
  elif [[ "$lower" =~ (already exists|conflict|duplicate|already been added) ]]; then
    echo "conflict"
  else
    echo "other"
  fi
}

sanitize_cli_error() {
  local err_text="$1"
  local secret_to_mask="${2:-}"
  local out="$err_text"
  if [[ -n "$secret_to_mask" ]]; then
    out="${out//$secret_to_mask/[REDACTED]}"
  fi
  printf '%s' "$out" | head -n 3
}

detect_vercel_capabilities() {
  VERCEL_CAPABILITY_CHECK_OK="false"
  VERCEL_LS_HELP_OK="false"
  VERCEL_LS_SUPPORTS_ENVIRONMENT_FLAG="false"
  VERCEL_SUPPORTS_ENVIRONMENT_FLAG="false"
  VERCEL_SUPPORTS_TYPE_FLAG="false"
  VERCEL_SUPPORTS_TYPE_SECRET="false"
  VERCEL_SUPPORTS_SENSITIVE="false"
  VERCEL_SECRET_PROTECTION_MODE="none"
  VERCEL_SUPPORTS_FORCE="false"
  VERCEL_SUPPORTS_ADD_YES="false"
  VERCEL_SUPPORTS_RM_YES="false"

  local help_out=""
  if ! help_out="$(vercel env add --help 2>&1)"; then
    echo "[BLOCKED] Gagal membaca 'vercel env add --help'. Tidak dapat memverifikasi perlindungan tipe Secret maupun mode non-interaktif." >&2
    return 1
  fi
  help_out="$(printf '%s\n' "$help_out" | tr -d '\r' | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g')"
  if [[ -z "${help_out//[[:space:]]/}" ]]; then
    echo "[BLOCKED] Output 'vercel env add --help' kosong/tidak terbaca." >&2
    return 1
  fi
  if ! printf '%s\n' "$help_out" | grep -qiE '(env[[:space:]]+add|add.*environment|environment variable)'; then
    echo "[BLOCKED] Output 'vercel env add --help' tidak dikenali." >&2
    return 1
  fi

  if printf '%s\n' "$help_out" | grep -qE -- '--environment([^a-zA-Z0-9-]|$)'; then
    VERCEL_SUPPORTS_ENVIRONMENT_FLAG="true"
  fi
  if printf '%s\n' "$help_out" | grep -qE -- '--type([^a-zA-Z0-9-]|$)'; then
    VERCEL_SUPPORTS_TYPE_FLAG="true"
    if printf '%s\n' "$help_out" | grep -qE '\bsecret\b'; then
      VERCEL_SUPPORTS_TYPE_SECRET="true"
    fi
  fi
  if printf '%s\n' "$help_out" | grep -qE -- '--sensitive([^a-zA-Z0-9-]|$)'; then
    VERCEL_SUPPORTS_SENSITIVE="true"
  fi
  if [[ "$VERCEL_SUPPORTS_TYPE_SECRET" == "true" ]]; then
    VERCEL_SECRET_PROTECTION_MODE="type-secret"
  elif [[ "$VERCEL_SUPPORTS_SENSITIVE" == "true" ]]; then
    VERCEL_SECRET_PROTECTION_MODE="sensitive"
  else
    VERCEL_SECRET_PROTECTION_MODE="none"
  fi
  if printf '%s\n' "$help_out" | grep -qE -- '--force([^a-zA-Z0-9-]|$)'; then
    VERCEL_SUPPORTS_FORCE="true"
  fi
  if printf '%s\n' "$help_out" | grep -qE -- '--yes([^a-zA-Z0-9-]|$)'; then
    VERCEL_SUPPORTS_ADD_YES="true"
  fi

  local rm_help=""
  if rm_help="$(vercel env rm --help 2>&1)"; then
    rm_help="$(printf '%s\n' "$rm_help" | tr -d '\r' | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g')"
    if printf '%s\n' "$rm_help" | grep -qE -- '--yes([^a-zA-Z0-9-]|$)'; then
      VERCEL_SUPPORTS_RM_YES="true"
    fi
  fi

  local ls_help=""
  if ls_help="$(vercel env ls --help 2>&1)"; then
    ls_help="$(printf '%s\n' "$ls_help" | tr -d '\r' | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g')"
    if [[ -n "${ls_help//[[:space:]]/}" ]]; then
      VERCEL_LS_HELP_OK="true"
      if printf '%s\n' "$ls_help" | grep -qE -- '--environment([^a-zA-Z0-9-]|$)'; then
        VERCEL_LS_SUPPORTS_ENVIRONMENT_FLAG="true"
      fi
    fi
  fi

  VERCEL_CAPABILITY_CHECK_OK="true"
  return 0
}

verify_vercel_secret_protection_capability() {
  if [[ "$VERCEL_CAPABILITY_CHECK_OK" != "true" ]]; then
    echo "[BLOCKED] Kemampuan Vercel CLI belum terverifikasi. Dihentikan sebelum operasi env apa pun." >&2
    return 1
  fi
  if [[ "$VERCEL_SECRET_PROTECTION_MODE" != "type-secret" && "$VERCEL_SECRET_PROTECTION_MODE" != "sensitive" ]]; then
    echo "[BLOCKED] Vercel CLI lokal tidak mengonfirmasi dukungan '--type secret' maupun '--sensitive'. Dihentikan (fail-closed) tanpa mengubah/menghapus REALTIME_INTERNAL_SECRET." >&2
    return 1
  fi
  return 0
}

verify_vercel_noninteractive_capability() {
  if [[ "$VERCEL_CAPABILITY_CHECK_OK" != "true" ]]; then
    echo "[BLOCKED] Kemampuan Vercel CLI belum terverifikasi. Dihentikan sebelum operasi env apa pun." >&2
    return 1
  fi
  if [[ "$VERCEL_SUPPORTS_ADD_YES" != "true" && "$VERCEL_SUPPORTS_FORCE" != "true" ]]; then
    echo "[BLOCKED] Vercel CLI lokal tidak mengonfirmasi opsi non-interaktif ('--yes' atau '--force') pada 'vercel env add'. Untuk mencegah hang pada prompt interaktif, lakukan penambahan manual via Vercel Dashboard atau CLI terbaru ('npm i -g vercel@latest'), lalu jalankan ulang Tahap A." >&2
    return 1
  fi
  return 0
}

vercel_var_exists() {
  local var_name="$1"
  local scope="$2"

  if [[ "$VERCEL_LS_HELP_OK" != "true" ]]; then
    echo "[BLOCKED] Tidak dapat memverifikasi flag 'vercel env ls' (output help tidak terbaca)." >&2
    return 2
  fi

  local ls_args=("env" "ls")
  if [[ "$VERCEL_LS_SUPPORTS_ENVIRONMENT_FLAG" == "true" ]]; then
    ls_args+=("--environment" "$scope")
  else
    ls_args+=("$scope")
  fi

  local ls_out=""
  if ! ls_out="$(vercel "${ls_args[@]}" 2>&1)"; then
    local kind
    kind="$(classify_cli_error "$ls_out")"
    echo "[BLOCKED] Gagal membaca daftar env Vercel ($scope) [kategori: $kind]." >&2
    sanitize_cli_error "$ls_out" >&2
    return 2
  fi

  local parse_rc=0
  node -e "
    const raw = process.argv[1].replace(/\r/g, '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    const target = process.argv[2];
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      process.exit(2); // empty/ambiguous output -> BLOCKED
    }

    // Explicit empty-state recognition.
    const joined = lines.join(' ').toLowerCase();
    if (/no environment variables? found|0 environment variables?|no vars? found/.test(joined) && lines.length <= 4) {
      process.exit(1);
    }

    // Find recognizable table header containing 'name' plus at least one known Vercel env ls column.
    let headerIdx = -1;
    let nameColIdx = -1;
    let headerCols = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^>|^Vercel CLI\b|^Retrieving project\b|^Found \d+|^Environment Variables?\b/i.test(line)) {
        continue;
      }
      const cols = line.split(/\s{2,}|\t+/).map(c => c.trim().toLowerCase()).filter(Boolean);
      const nIdx = cols.indexOf('name');
      const hasKnownSibling = cols.some(c => ['value', 'type', 'environments', 'environment', 'created', 'target'].includes(c));
      if (nIdx !== -1 && hasKnownSibling) {
        headerIdx = i;
        nameColIdx = nIdx;
        headerCols = cols;
        break;
      }
    }

    if (headerIdx === -1) {
      // Fallback: only accept JSON array with string 'key' or 'name' fields.
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const found = parsed.some(item => item && (item.key === target || item.name === target));
          process.exit(found ? 0 : 1);
        }
      } catch {
        // unrecognized format
      }
      process.exit(2);
    }

    let validRows = 0;
    const foundNames = new Set();
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^[-─═\s]+$/.test(line)) continue;
      if (/^(Common next commands|To |Run |Vercel CLI|Retrieving )/i.test(line)) break;
      const cols = line.split(/\s{2,}|\t+/).map(c => c.trim());
      if (cols.length < Math.max(2, nameColIdx + 1)) {
        process.exit(2);
      }
      const name = cols[nameColIdx];
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        process.exit(2);
      }
      validRows++;
      foundNames.add(name);
    }

    if (validRows === 0) {
      process.exit(2);
    }
    process.exit(foundNames.has(target) ? 0 : 1);
  " "$ls_out" "$var_name" || parse_rc=$?

  if [[ $parse_rc -eq 0 ]]; then
    return 0
  elif [[ $parse_rc -eq 1 ]]; then
    return 1
  else
    echo "[BLOCKED] Format output 'vercel env ls' ($scope) tidak dikenali; dihentikan agar tidak salah menganggap variabel belum ada." >&2
    return 2
  fi
}

set_vercel_env_var() {
  local var_name="$1"
  local scope="$2"
  local value="$3"
  local is_secret="$4" # true | false
  local existed="$5"   # true | false
  local state_var_name="$6"

  if [[ "$scope" != "production" && "$scope" != "preview" ]]; then
    echo "[FAIL] Scope Vercel tidak valid: $scope" >&2
    return 1
  fi
  if [[ "$scope" == "preview" && "$WITH_STAGING" != "true" ]]; then
    echo "[FAIL] Scope preview ditolak karena --with-staging tidak aktif." >&2
    return 1
  fi

  # Fail-closed security gates BEFORE any prompt, rm, or add operation.
  verify_vercel_noninteractive_capability || return 1
  if [[ "$is_secret" == "true" ]]; then
    verify_vercel_secret_protection_capability || return 1
  fi

  local add_args=("env" "add" "$var_name")
  if [[ "$VERCEL_SUPPORTS_ENVIRONMENT_FLAG" == "true" ]]; then
    add_args+=("--environment" "$scope")
  else
    add_args+=("$scope")
  fi

  if [[ "$is_secret" == "true" ]]; then
    if [[ "$VERCEL_SECRET_PROTECTION_MODE" == "type-secret" ]]; then
      add_args+=("--type" "secret")
    elif [[ "$VERCEL_SECRET_PROTECTION_MODE" == "sensitive" ]]; then
      add_args+=("--sensitive")
    else
      echo "[BLOCKED] Tidak ada opsi perlindungan Secret Vercel yang terverifikasi untuk $var_name." >&2
      return 1
    fi
  else
    if [[ "$VERCEL_SUPPORTS_TYPE_FLAG" == "true" ]]; then
      add_args+=("--type" "config")
    fi
  fi

  if [[ "$VERCEL_SUPPORTS_FORCE" == "true" ]]; then
    add_args+=("--force")
  fi
  if [[ "$VERCEL_SUPPORTS_ADD_YES" == "true" ]]; then
    add_args+=("--yes")
  fi

  # Case A: CLI supports --force OR variable does not exist yet -> never remove first.
  if [[ "$VERCEL_SUPPORTS_FORCE" == "true" || "$existed" == "false" ]]; then
    local out=""
    if out="$(printf '%s' "$value" | vercel "${add_args[@]}" 2>&1)"; then
      printf -v "$state_var_name" '%s' "saved-pending-redeploy"
      echo "[OK] Vercel ($scope): $var_name disimpan (memerlukan redeploy di Tahap B)"
      return 0
    fi
    local kind
    kind="$(classify_cli_error "$out")"
    echo "[FAIL] Gagal memasang Vercel ($scope) $var_name [kategori: $kind]." >&2
    if [[ "$kind" == "unsupported_option" && "$is_secret" == "true" ]]; then
      echo "[BLOCKED] Opsi CLI secret/type/force/yes tidak didukung. Dihentikan tanpa menurunkan keamanan secret secara diam-diam." >&2
    fi
    sanitize_cli_error "$out" "$value" >&2
    return 1
  fi

  # Case B: CLI does NOT support --force and variable ALREADY exists.
  echo "[PERINGATAN] Vercel CLI lokal tidak mendukung '--force'. Mengganti $var_name ($scope) bersifat non-atomik (remove lalu add)."
  local confirm_replace=""
  read -r -p "Ketik 'GANTI' untuk menghapus sementara lalu menambahkan ulang $var_name ($scope): " confirm_replace
  if [[ "$confirm_replace" != "GANTI" ]]; then
    echo "[DIBATALKAN] Penggantian $var_name ($scope) dibatalkan; nilai lama tetap utuh." >&2
    return 1
  fi

  local rm_args=("env" "rm" "$var_name")
  if [[ "$VERCEL_SUPPORTS_ENVIRONMENT_FLAG" == "true" ]]; then
    rm_args+=("--environment" "$scope")
  else
    rm_args+=("$scope")
  fi
  if [[ "$VERCEL_SUPPORTS_RM_YES" == "true" ]]; then
    rm_args+=("--yes")
  fi

  local rm_out=""
  if ! rm_out="$(vercel "${rm_args[@]}" 2>&1)"; then
    local rm_kind
    rm_kind="$(classify_cli_error "$rm_out")"
    echo "[FAIL] Gagal menghapus nilai lama $var_name ($scope) [kategori: $rm_kind]. Nilai lama tidak diubah." >&2
    sanitize_cli_error "$rm_out" "$value" >&2
    return 1
  fi
  printf -v "$state_var_name" '%s' "removed-pending-add"

  local add_out=""
  if ! add_out="$(printf '%s' "$value" | vercel "${add_args[@]}" 2>&1)"; then
    local add_kind
    add_kind="$(classify_cli_error "$add_out")"
    echo "[FAIL] Nilai lama $var_name ($scope) SUDAH terhapus, tetapi penambahan nilai baru gagal [kategori: $add_kind]." >&2
    echo "[PERLU PEMULIHAN] Jalankan ulang penambahan $var_name ($scope) secara aman melalui Vercel CLI/Dashboard." >&2
    sanitize_cli_error "$add_out" "$value" >&2
    return 1
  fi

  printf -v "$state_var_name" '%s' "saved-pending-redeploy"
  echo "[OK] Vercel ($scope): $var_name diganti (memerlukan redeploy di Tahap B)"
  return 0
}

verify_wrangler_config() {
  if [[ ! -f "$WRANGLER_CONFIG_FILE" ]]; then
    echo "[BLOCKED] File $WRANGLER_CONFIG_FILE tidak ditemukan." >&2
    return 1
  fi
  node -e "
    const fs = require('fs');
    const raw = fs.readFileSync(process.argv[1], 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const cfg = JSON.parse(raw);
    if (cfg.name !== process.argv[2]) {
      console.error('[FAIL] Top-level name wrangler.jsonc tidak sesuai: ' + cfg.name);
      process.exit(1);
    }
    if (process.argv[4] === 'true') {
      const s = cfg.env && cfg.env.staging;
      if (!s || s.name !== process.argv[3]) {
        console.error('[FAIL] env.staging.name wrangler.jsonc tidak sesuai.');
        process.exit(1);
      }
    }
  " "$WRANGLER_CONFIG_FILE" "$PROD_WORKER_NAME" "$STAGING_WORKER_NAME" "$WITH_STAGING"
}

prepare_worker_secret_version() {
  local mode="$1" # production | staging
  local secret_value="$2"
  local out_var_id_name="$3"
  local out_flag_name="$4"

  # Ensure target state remains unset until command succeeds AND versionId is strictly validated.
  printf -v "$out_flag_name" '%s' "false"
  printf -v "$out_var_id_name" '%s' ""

  local cmd_args=("versions" "secret" "put" "REALTIME_INTERNAL_SECRET")
  if [[ "$mode" == "production" ]]; then
    cmd_args+=("--env=" "--name" "$PROD_WORKER_NAME" "--tag" "prepare-realtime-prod" "--message" "Prepare REALTIME_INTERNAL_SECRET (not deployed)")
  elif [[ "$mode" == "staging" ]]; then
    cmd_args+=("--env" "staging" "--tag" "prepare-realtime-staging" "--message" "Prepare staging REALTIME_INTERNAL_SECRET (not deployed)")
  else
    echo "[FAIL] Mode Worker tidak valid: $mode" >&2
    return 1
  fi

  local out=""
  if ! out="$(printf '%s' "$secret_value" | "${WRANGLER_BIN[@]}" "${cmd_args[@]}" 2>&1)"; then
    local kind
    kind="$(classify_cli_error "$out")"
    echo "[BLOCKED] Gagal menyiapkan versi secret Worker ($mode) [kategori: $kind]." >&2
    sanitize_cli_error "$out" "$secret_value" >&2
    return 1
  fi

  local version_id=""
  if ! version_id="$(extract_version_id "$out")"; then
    echo "[BLOCKED] Versi secret Worker ($mode) TIDAK dapat diverifikasi karena versionId gagal divalidasi secara ketat. Proses dihentikan tanpa melanjutkan ke Vercel." >&2
    echo "[TINDAKAN MANUAL] Periksa apakah versi baru terlanjur tercatat melalui: npx wrangler versions list $( [[ "$mode" == "production" ]] && printf '%s' "--env=\"\" --name $PROD_WORKER_NAME" || printf '%s' "--env staging" )" >&2
    return 1
  fi

  if ! is_valid_uuid "$version_id"; then
    echo "[BLOCKED] versionId Worker ($mode) tidak lolos validasi UUID ketat. Proses dihentikan." >&2
    return 1
  fi

  printf -v "$out_flag_name" '%s' "true"
  printf -v "$out_var_id_name" '%s' "$version_id"
  echo "[OK] Worker ($mode): versi baru secret disiapkan TANPA deployment (versionId=$version_id)"
  return 0
}

check_baseline_reachability() {
  local label="$1"       # production | staging
  local base_url="$2"
  local expect_cors="$3" # exact | deny
  local failures=0

  echo "  --- Pemeriksaan Baseline Read-Only $label ($base_url) ---"
  local health_body=""
  health_body="$(curl -sf --max-time 10 "$base_url/healthz" || true)"
  local h_service h_env h_cors
  h_service="$(json_field "$health_body" "service")"
  h_env="$(json_field "$health_body" "environment")"
  h_cors="$(json_field "$health_body" "corsConfigured")"
  echo "  /healthz -> service=$h_service environment=$h_env corsConfigured=$h_cors"
  if [[ "$h_service" != "shortlinku-cloudflare-worker" || "$h_env" != "$label" ]]; then
    echo "  [FAIL] Baseline /healthz $label tidak sesuai."
    failures=$((failures + 1))
  else
    echo "  [PASS] Baseline /healthz $label sesuai"
  fi

  local cors_val=""
  cors_val="$(curl -sS -o /dev/null -D - --max-time 10 -X OPTIONS \
    -H "Origin: $PRIMARY_ORIGIN" \
    -H "Access-Control-Request-Method: GET" \
    "$base_url/healthz" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}' | tail -n 1 || true)"

  if [[ "$expect_cors" == "exact" ]]; then
    if [[ "$cors_val" == "$PRIMARY_ORIGIN" ]]; then
      echo "  [PASS] Baseline CORS preflight tepat: $cors_val"
    else
      echo "  [INFO/PENDING] Baseline CORS preflight belum '$PRIMARY_ORIGIN' (diterima: '${cors_val:-kosong}') — selesaikan deployment di Tahap B bila Worker belum terbaru."
    fi
  else
    if [[ -z "$cors_val" ]]; then
      echo "  [PASS] Baseline CORS staging fail-closed"
    else
      echo "  [FAIL] Baseline CORS staging mengembalikan ACAO untuk origin production: '$cors_val'"
      failures=$((failures + 1))
    fi
  fi

  local ws_code=""
  ws_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$base_url/ws?channel=public" || echo "000")"
  if [[ "$ws_code" == "426" ]]; then
    echo "  [PASS] Baseline routing /ws aktif (HTTP 426). Catatan: 426 BUKAN bukti handshake WebSocket 101 ke Durable Object."
  else
    echo "  [INFO/PENDING] Baseline /ws mengembalikan HTTP $ws_code (ekspektasi 426 setelah Worker terbaru aktif)."
  fi

  return "$failures"
}

print_stage_b_instructions() {
  local prod_url="$1"
  local staging_url="${2:-}"

  if [[ "$PROD_WORKER_VERSION_PREPARED" != "true" ]] || ! is_valid_uuid "$PROD_WORKER_VERSION_ID"; then
    echo "[BLOCKED] Tidak mencetak instruksi Tahap B karena versionId Worker production belum terverifikasi atau bukan UUID valid." >&2
    return 1
  fi
  if [[ "$WITH_STAGING" == "true" ]]; then
    if [[ "$STAGING_WORKER_VERSION_PREPARED" != "true" ]] || ! is_valid_uuid "$STAGING_WORKER_VERSION_ID"; then
      echo "[BLOCKED] Tidak mencetak instruksi Tahap B karena versionId Worker staging belum terverifikasi atau bukan UUID valid." >&2
      return 1
    fi
  fi

  echo ""
  echo "=== RINGKASAN TAHAP A (PREPARE CONFIGURATION) ==="
  echo "- Worker production ($PROD_WORKER_NAME)           : versionId=$PROD_WORKER_VERSION_ID (BELUM DIDEPLOY)"
  echo "- Vercel Production CLOUDFLARE_WORKER_URL         : $PROD_VERCEL_URL_STATE (BELUM REDEPLOY)"
  echo "- Vercel Production VITE_REALTIME_WS_URL          : $PROD_VERCEL_WS_STATE (BELUM REDEPLOY)"
  echo "- Vercel Production REALTIME_INTERNAL_SECRET      : $PROD_VERCEL_SECRET_STATE (BELUM REDEPLOY)"
  if [[ "$WITH_STAGING" == "true" ]]; then
    echo "- Worker staging ($STAGING_WORKER_NAME)   : versionId=$STAGING_WORKER_VERSION_ID (BELUM DIDEPLOY)"
    echo "- Vercel Preview CLOUDFLARE_WORKER_URL            : $STAGING_VERCEL_URL_STATE (BELUM REDEPLOY)"
    echo "- Vercel Preview VITE_REALTIME_WS_URL             : $STAGING_VERCEL_WS_STATE (BELUM REDEPLOY)"
    echo "- Vercel Preview REALTIME_INTERNAL_SECRET         : $STAGING_VERCEL_SECRET_STATE (BELUM REDEPLOY)"
  fi
  echo "- Status Realtime runtime                         : BELUM AKTIF / PENDING DEPLOYMENT (TAHAP B)"
  echo ""
  echo "=== TAHAP B — DEPLOYMENT & VERIFIKASI RUNTIME (TERPISAH, PERLU PERSETUJUAN EKSPLISIT) ==="
  echo "Skrip ini TIDAK menjalankan deployment apa pun. Setelah Anda menyetujui Tahap B secara terpisah:"
  local step=1
  echo "  ${step}. Tinjau versi Worker production:"
  echo "       npx wrangler versions view $PROD_WORKER_VERSION_ID --env=\"\" --name $PROD_WORKER_NAME"
  step=$((step + 1))
  echo "  ${step}. Aktifkan versi Worker production:"
  echo "       npx wrangler versions deploy ${PROD_WORKER_VERSION_ID}@100% --env=\"\" --name $PROD_WORKER_NAME"
  step=$((step + 1))
  if [[ "$WITH_STAGING" == "true" ]]; then
    echo "  ${step}. Tinjau & aktifkan versi Worker staging:"
    echo "       npx wrangler versions view $STAGING_WORKER_VERSION_ID --env staging"
    echo "       npx wrangler versions deploy ${STAGING_WORKER_VERSION_ID}@100% --env staging"
    step=$((step + 1))
  fi
  echo "  ${step}. Redeploy Vercel Production agar env var & VITE_REALTIME_WS_URL aktif:"
  echo "       vercel --prod"
  step=$((step + 1))
  echo "  ${step}. Verifikasi runtime pasca-deployment (gunakan target terisolasi $PROBE_TARGET, jangan broadcast ke listener nyata):"
  echo "       - Cek GET $prod_url/healthz -> realtimeConfigured=true, corsConfigured=true"
  echo "       - Cek OPTIONS $prod_url/healthz -> Access-Control-Allow-Origin: $PRIMARY_ORIGIN"
  echo "       - Cek POST $prod_url/internal/realtime/broadcast (secret salah -> 401; secret valid -> 200 pada target $PROBE_TARGET)"
  echo "       - Cek handshake WebSocket 101 ke wss://${prod_url#https://}/ws?channel=public"
  echo "       - Cek admin endpoint: GET $PRIMARY_ORIGIN/api/admin/cloudflare-connectivity"
  if [[ -n "$staging_url" ]]; then
    echo "       - Cek staging $staging_url/healthz -> environment=staging, realtimeConfigured=true"
  fi
}

main() {
  trap on_exit EXIT
  trap on_int INT
  trap on_term TERM

  local parse_rc=0
  parse_args "$@" || parse_rc=$?
  if [[ $parse_rc -eq 100 ]]; then
    exit 0
  elif [[ $parse_rc -ne 0 ]]; then
    exit "$parse_rc"
  fi

  echo "=== Shortlinku Tahap A: Prepare Configuration (TANPA DEPLOYMENT) ==="

  for cmd in node curl npx; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      echo "[BLOCKED] Perintah '$cmd' tidak tersedia." >&2
      exit 1
    fi
  done

  if ! command -v vercel >/dev/null 2>&1; then
    echo "[BLOCKED] Vercel CLI belum terpasang. Jalankan: npm i -g vercel" >&2
    exit 1
  fi

  if npx --no-install wrangler --version >/dev/null 2>&1; then
    WRANGLER_BIN=(npx --no-install wrangler)
  elif command -v wrangler >/dev/null 2>&1; then
    WRANGLER_BIN=(wrangler)
  else
    echo "[BLOCKED] Wrangler CLI lokal tidak ditemukan. Pastikan dependencies terpasang (npm install)." >&2
    exit 1
  fi

  # Run ALL local security & capability checks before ANY cloud/auth call or mutation.
  verify_wrangler_config
  verify_wrangler_version
  detect_wrangler_versions_secret_support
  verify_vercel_project_identity "$VERCEL_PROJECT_FILE"
  detect_vercel_capabilities
  verify_vercel_secret_protection_capability
  verify_vercel_noninteractive_capability
  echo "[INFO] Kemampuan Vercel CLI: ls--env=$VERCEL_LS_SUPPORTS_ENVIRONMENT_FLAG, add--env=$VERCEL_SUPPORTS_ENVIRONMENT_FLAG, secretMode=$VERCEL_SECRET_PROTECTION_MODE, --force=$VERCEL_SUPPORTS_FORCE, add--yes=$VERCEL_SUPPORTS_ADD_YES, rm--yes=$VERCEL_SUPPORTS_RM_YES"

  echo "[1/5] Memeriksa autentikasi Cloudflare Wrangler & Vercel CLI..."
  if ! "${WRANGLER_BIN[@]}" whoami >/dev/null 2>&1; then
    echo "[BLOCKED] Belum login ke Cloudflare Wrangler. Jalankan: npx wrangler login" >&2
    exit 1
  fi
  if ! vercel whoami >/dev/null 2>&1; then
    echo "[BLOCKED] Belum login ke Vercel CLI. Jalankan: vercel login" >&2
    exit 1
  fi

  echo "[2/5] Identifikasi & validasi ketat URL publik Worker..."
  local raw_prod_url=""
  read -r -p "Masukkan URL publik HTTPS Worker production ($PROD_WORKER_NAME): " raw_prod_url
  local prod_worker_url=""
  if ! prod_worker_url="$(validate_https_worker_url "$raw_prod_url" "production" "$ALLOW_PROD_CUSTOM_DOMAIN")"; then
    exit 1
  fi
  local prod_host="${prod_worker_url#https://}"
  if [[ -n "$ALLOW_PROD_CUSTOM_DOMAIN" && "$prod_host" == "$ALLOW_PROD_CUSTOM_DOMAIN" && ! "$prod_host" =~ ^shortlinku-worker\.[^.]+\.workers\.dev$ ]]; then
    local custom_confirm=""
    read -r -p "Anda menggunakan custom domain allowlist '$prod_host'. Ketik 'CUSTOM' untuk konfirmasi: " custom_confirm
    if [[ "$custom_confirm" != "CUSTOM" ]]; then
      echo "Dibatalkan." >&2
      exit 1
    fi
  fi
  local prod_ws_url="wss://${prod_host}/ws"

  local health_body=""
  health_body="$(curl -sf --max-time 10 "$prod_worker_url/healthz" || true)"
  if [[ -z "$health_body" ]]; then
    echo "[FAIL] Tidak dapat menjangkau $prod_worker_url/healthz. Tidak ada perubahan dilakukan." >&2
    exit 1
  fi
  local health_service health_env
  health_service="$(json_field "$health_body" "service")"
  health_env="$(json_field "$health_body" "environment")"
  if [[ "$health_service" != "shortlinku-cloudflare-worker" ]]; then
    echo "[FAIL] Respons /healthz bukan dari shortlinku-cloudflare-worker. Dibatalkan." >&2
    exit 1
  fi
  if [[ "$health_env" != "production" ]]; then
    echo "[FAIL] /healthz mengembalikan environment='${health_env:-kosong}', bukan 'production'. Dibatalkan (fail-closed)." >&2
    exit 1
  fi

  local staging_worker_url=""
  local staging_ws_url=""
  if [[ "$WITH_STAGING" == "true" ]]; then
    local raw_staging_url=""
    read -r -p "Masukkan URL publik HTTPS Worker staging ($STAGING_WORKER_NAME): " raw_staging_url
    if ! staging_worker_url="$(validate_https_worker_url "$raw_staging_url" "staging" "$ALLOW_STAGING_CUSTOM_DOMAIN")"; then
      exit 1
    fi
    if [[ "$staging_worker_url" == "$prod_worker_url" ]]; then
      echo "[FAIL] URL staging tidak boleh sama dengan URL production." >&2
      exit 1
    fi
    local staging_host="${staging_worker_url#https://}"
    if [[ -n "$ALLOW_STAGING_CUSTOM_DOMAIN" && "$staging_host" == "$ALLOW_STAGING_CUSTOM_DOMAIN" && ! "$staging_host" =~ ^shortlinku-worker-staging\.[^.]+\.workers\.dev$ ]]; then
      local s_custom_confirm=""
      read -r -p "Anda menggunakan custom domain staging '$staging_host'. Ketik 'CUSTOM' untuk konfirmasi: " s_custom_confirm
      if [[ "$s_custom_confirm" != "CUSTOM" ]]; then
        echo "Dibatalkan." >&2
        exit 1
      fi
    fi
    local staging_health s_service s_env
    staging_health="$(curl -sf --max-time 10 "$staging_worker_url/healthz" || true)"
    s_service="$(json_field "$staging_health" "service")"
    s_env="$(json_field "$staging_health" "environment")"
    if [[ "$s_service" != "shortlinku-cloudflare-worker" || "$s_env" != "staging" ]]; then
      echo "[FAIL] /healthz staging tidak valid (service='${s_service:-kosong}', environment='${s_env:-kosong}'). Dibatalkan." >&2
      exit 1
    fi
    staging_ws_url="wss://${staging_host}/ws"
  fi

  # Check existing Vercel variables before modifying anything.
  local p_url_existed="false" p_ws_existed="false" p_sec_existed="false"
  local rc=0
  rc=0; vercel_var_exists "CLOUDFLARE_WORKER_URL" "production" || rc=$?
  [[ $rc -eq 0 ]] && p_url_existed="true"
  [[ $rc -eq 2 ]] && exit 1

  rc=0; vercel_var_exists "VITE_REALTIME_WS_URL" "production" || rc=$?
  [[ $rc -eq 0 ]] && p_ws_existed="true"
  [[ $rc -eq 2 ]] && exit 1

  rc=0; vercel_var_exists "REALTIME_INTERNAL_SECRET" "production" || rc=$?
  [[ $rc -eq 0 ]] && p_sec_existed="true"
  [[ $rc -eq 2 ]] && exit 1

  local s_url_existed="false" s_ws_existed="false" s_sec_existed="false"
  if [[ "$WITH_STAGING" == "true" ]]; then
    rc=0; vercel_var_exists "CLOUDFLARE_WORKER_URL" "preview" || rc=$?
    [[ $rc -eq 0 ]] && s_url_existed="true"
    [[ $rc -eq 2 ]] && exit 1

    rc=0; vercel_var_exists "VITE_REALTIME_WS_URL" "preview" || rc=$?
    [[ $rc -eq 0 ]] && s_ws_existed="true"
    [[ $rc -eq 2 ]] && exit 1

    rc=0; vercel_var_exists "REALTIME_INTERNAL_SECRET" "preview" || rc=$?
    [[ $rc -eq 0 ]] && s_sec_existed="true"
    [[ $rc -eq 2 ]] && exit 1
  fi

  echo ""
  echo "=== RINGKASAN DAMPAK TAHAP A (PREPARE ONLY — TANPA DEPLOYMENT) ==="
  echo "- Project Vercel    : $EXPECTED_VERCEL_PROJECT_ID (team: $EXPECTED_VERCEL_ORG_ID)"
  echo "- Worker production : $PROD_WORKER_NAME (--env=\"\", versions secret put — TIDAK langsung aktif)"
  echo "- Vercel Production :"
  echo "  -> CLOUDFLARE_WORKER_URL    (sudah ada: $p_url_existed) = $prod_worker_url"
  echo "  -> VITE_REALTIME_WS_URL     (sudah ada: $p_ws_existed) = $prod_ws_url"
  echo "  -> REALTIME_INTERNAL_SECRET (sudah ada: $p_sec_existed) = <identik versi Worker production, TIDAK ditampilkan>"
  if [[ "$WITH_STAGING" == "true" ]]; then
    echo "- Worker staging    : $STAGING_WORKER_NAME (--env staging, versions secret put — TIDAK langsung aktif)"
    echo "- Vercel Preview    :"
    echo "  -> CLOUDFLARE_WORKER_URL    (sudah ada: $s_url_existed) = $staging_worker_url"
    echo "  -> VITE_REALTIME_WS_URL     (sudah ada: $s_ws_existed) = $staging_ws_url"
    echo "  -> REALTIME_INTERNAL_SECRET (sudah ada: $s_sec_existed) = <identik versi Worker staging, TIDAK ditampilkan>"
  else
    echo "- Staging/Preview   : TIDAK diubah (gunakan --with-staging bila staging sudah siap)"
  fi
  echo "- Tidak disentuh    : Firebase production, Neon DB, Hyperdrive, domain utama, UI, Git."
  echo "- Tidak dijalankan  : deployment Worker maupun deployment Vercel."
  echo ""

  local confirm=""
  read -r -p "Ketik 'YA' untuk menjalankan Tahap A (Prepare Configuration): " confirm
  if [[ "$confirm" != "YA" ]]; then
    echo "Dibatalkan oleh pengguna. Tidak ada perubahan dilakukan."
    exit 0
  fi

  echo "[3/5] Membuat & memvalidasi REALTIME_INTERNAL_SECRET (CSPRNG 32 byte, strict hex)..."
  RT_SECRET="$(generate_secret_hex32)"
  if ! is_valid_secret_hex32 "$RT_SECRET"; then
    echo "[FAIL] Secret production tidak memenuhi pola ^[0-9a-f]{64}$. Dihentikan sebelum perubahan apa pun." >&2
    exit 1
  fi

  if [[ "$WITH_STAGING" == "true" ]]; then
    STAGING_RT_SECRET="$(generate_secret_hex32)"
    if ! is_valid_secret_hex32 "$STAGING_RT_SECRET" || [[ "$STAGING_RT_SECRET" == "$RT_SECRET" ]]; then
      echo "[FAIL] Secret staging tidak valid atau bertabrakan dengan production. Dihentikan sebelum perubahan apa pun." >&2
      exit 1
    fi
  fi

  CHANGES_STARTED="true"
  prepare_worker_secret_version "production" "$RT_SECRET" "PROD_WORKER_VERSION_ID" "PROD_WORKER_VERSION_PREPARED"

  echo "[4/5] Menyimpan environment variable ke Vercel Production (belum redeploy)..."
  set_vercel_env_var "CLOUDFLARE_WORKER_URL" "production" "$prod_worker_url" "false" "$p_url_existed" "PROD_VERCEL_URL_STATE"
  set_vercel_env_var "VITE_REALTIME_WS_URL" "production" "$prod_ws_url" "false" "$p_ws_existed" "PROD_VERCEL_WS_STATE"
  set_vercel_env_var "REALTIME_INTERNAL_SECRET" "production" "$RT_SECRET" "true" "$p_sec_existed" "PROD_VERCEL_SECRET_STATE"

  if [[ "$WITH_STAGING" == "true" ]]; then
    prepare_worker_secret_version "staging" "$STAGING_RT_SECRET" "STAGING_WORKER_VERSION_ID" "STAGING_WORKER_VERSION_PREPARED"
    set_vercel_env_var "CLOUDFLARE_WORKER_URL" "preview" "$staging_worker_url" "false" "$s_url_existed" "STAGING_VERCEL_URL_STATE"
    set_vercel_env_var "VITE_REALTIME_WS_URL" "preview" "$staging_ws_url" "false" "$s_ws_existed" "STAGING_VERCEL_WS_STATE"
    set_vercel_env_var "REALTIME_INTERNAL_SECRET" "preview" "$STAGING_RT_SECRET" "true" "$s_sec_existed" "STAGING_VERCEL_SECRET_STATE"
  fi

  echo "[5/5] Memeriksa baseline endpoint read-only (BUKAN uji secret baru karena belum dideploy)..."
  local baseline_failures=0
  local brc=0
  check_baseline_reachability "production" "$prod_worker_url" "exact" || brc=$?
  baseline_failures=$((baseline_failures + brc))

  if [[ "$WITH_STAGING" == "true" ]]; then
    brc=0
    check_baseline_reachability "staging" "$staging_worker_url" "deny" || brc=$?
    baseline_failures=$((baseline_failures + brc))
  fi

  print_stage_b_instructions "$prod_worker_url" "$staging_worker_url"

  if [[ $baseline_failures -gt 0 ]]; then
    echo ""
    echo "[FAIL] Baseline read-only memiliki $baseline_failures kegagalan." >&2
    exit 1
  fi
}

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  main "$@"
fi
