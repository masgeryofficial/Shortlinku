export type AuthErrorContext = 'login' | 'register' | 'google' | 'reset';

export interface AuthErrorMeta {
  code: string;
  message: string;
  status: number;
  correlationId?: string;
  retryable: boolean;
}

const RETRYABLE_SYNC_CODES = new Set([
  'db_schema_not_ready',
  'db_connection_unavailable',
  'auth_verification_unavailable',
  'profile_sync_timeout',
  'profile_sync_failed',
  'profile_sync_non_json_response',
  'network_error',
]);

export function extractAuthErrorMeta(err: unknown): AuthErrorMeta {
  if (!err) return { code: '', message: '', status: 0, retryable: false };
  if (typeof err === 'string') return { code: '', message: err, status: 0, retryable: false };
  const anyErr = err as Record<string, any>;
  const rawCode = String(anyErr.code || anyErr?.error?.message || '').trim();
  const rawMessage = String(anyErr.message || '').trim();
  const parenCodeMatch = rawMessage.match(/\((auth\/[a-z0-9-]+)\)/i);
  const code = (rawCode || (parenCodeMatch ? parenCodeMatch[1] : '')).toLowerCase();
  const status = Number(anyErr.status || anyErr.statusCode || 0) || 0;
  const correlationId = anyErr.correlationId ? String(anyErr.correlationId) : undefined;
  const lowMsg = rawMessage.toLowerCase();
  const retryable = Boolean(
    anyErr.retryable === true ||
      RETRYABLE_SYNC_CODES.has(code) ||
      status >= 500 ||
      lowMsg.includes('failed to fetch') ||
      lowMsg.includes('networkerror') ||
      lowMsg.includes('gagal menyinkronkan profil')
  );

  return { code, message: rawMessage, status, correlationId, retryable };
}

export function isRetryableAuthSyncError(err: unknown): boolean {
  return extractAuthErrorMeta(err).retryable;
}

export function formatAuthErrorMessage(err: unknown, context: AuthErrorContext = 'login'): string {
  const { code, message, status, correlationId, retryable } = extractAuthErrorMeta(err);
  const lowMsg = message.toLowerCase();

  // Application conflict & validation codes (respect server custom Admin validation messages when returned)
  if (code === 'username_taken') {
    return message || 'Username sudah digunakan oleh pengguna lain. Silakan pilih username lain.';
  }
  if (code === 'invalid_username') {
    return message || 'Username harus 3–30 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah (_), atau tanda hubung (-).';
  }
  if (code === 'invalid_fullname' || code === 'invalid_phone') {
    return message || 'Periksa kembali kolom yang Anda isi dan pastikan sudah memenuhi persyaratan.';
  }
  if (code === 'email_already_registered') {
    return 'Email ini sudah terdaftar di Shortlinku. Silakan masuk menggunakan email tersebut atau klik Lupa Kata Sandi.';
  }
  if (code === 'email_account_conflict') {
    return 'Email ini sudah terdaftar menggunakan metode masuk lain. Silakan masuk dengan metode awal Anda atau verifikasi email terlebih dahulu.';
  }
  if (code === 'oauth_identity_mismatch' || code === 'oauth_identity_conflict') {
    return 'Identitas akun Google tidak cocok atau sudah terhubung dengan profil Shortlinku lain.';
  }

  // Firebase Auth & Identity Toolkit error mapping
  if (code.includes('email-already-in-use') || code === 'email_exists' || lowMsg.includes('email_exists')) {
    return 'Email ini sudah terdaftar di Shortlinku. Silakan masuk menggunakan email tersebut atau klik Lupa Kata Sandi.';
  }
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found') ||
    code === 'invalid_login_credentials' ||
    code === 'invalid_password' ||
    code === 'email_not_found'
  ) {
    return 'Email/username atau kata sandi tidak sesuai. Silakan periksa kembali dan coba lagi.';
  }
  if (code.includes('invalid-email') || code === 'invalid_email') {
    return 'Format alamat email tidak valid. Masukkan email dengan format nama@domain.com.';
  }
  if (code.includes('weak-password') || code === 'weak_password') {
    return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter kombinasi huruf dan angka.';
  }
  if (code.includes('user-disabled') || code === 'user_disabled') {
    return 'Akun ini sedang dinonaktifkan. Hubungi tim dukungan Shortlinku untuk bantuan lebih lanjut.';
  }
  if (code.includes('too-many-requests') || code.includes('too_many_attempts_try_later')) {
    return 'Terlalu banyak percobaan gagal dalam waktu singkat. Mohon tunggu beberapa menit lalu coba kembali.';
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return 'Proses masuk dengan Google dibatalkan sebelum selesai. Silakan coba lagi.';
  }
  if (code.includes('popup-blocked')) {
    return 'Jendela login Google diblokir oleh browser Anda. Izinkan popup untuk situs ini atau masuk menggunakan email.';
  }
  if (code.includes('unauthorized-domain')) {
    const activeHost = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
    return `Domain ${activeHost} belum terdaftar pada Authorized Domains Firebase Authentication. Tambahkan domain tersebut di Firebase Console lalu coba kembali.`;
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'Email ini sudah terdaftar menggunakan metode masuk lain. Silakan masuk menggunakan email & kata sandi Anda.';
  }
  if (
    code.includes('auth_google_login_disabled') ||
    code.includes('auth_google_register_disabled') ||
    code.includes('auth_email_login_disabled') ||
    code.includes('auth_email_register_disabled') ||
    code.includes('auth_all_disabled')
  ) {
    return message || 'Metode autentikasi ini sedang dinonaktifkan oleh administrator.';
  }
  if (code.includes('operation-not-allowed')) {
    return context === 'register'
      ? 'Pendaftaran Email/Password belum diaktifkan. Gunakan tombol Google Login untuk daftar instan.'
      : 'Login Email/Password belum diaktifkan. Silakan gunakan tombol Google Login.';
  }
  if (code.includes('requires-recent-login')) {
    return 'Demi keamanan, silakan masuk ulang terlebih dahulu sebelum melanjutkan.';
  }

  // Explicit preview/database configuration & authentication errors (never mask behind generic sync copy)
  if (code === 'db_preview_not_configured' || code === 'db_auth_failed') {
    const baseMsg =
      message ||
      (code === 'db_auth_failed'
        ? 'Autentikasi database Neon PostgreSQL gagal. Perbarui password / connection string pada Environment Variables.'
        : 'Database pengujian (DATABASE_URL_PREVIEW) belum dikonfigurasi pada server Vercel.');
    return correlationId && !baseMsg.includes(correlationId)
      ? `${baseMsg} (Kode: ${correlationId})`
      : baseMsg;
  }

  // Transient DB / Sync / Network outages
  if (
    RETRYABLE_SYNC_CODES.has(code) ||
    retryable ||
    status >= 500 ||
    code.includes('network-request-failed') ||
    lowMsg.includes('failed to fetch') ||
    lowMsg.includes('networkerror')
  ) {
    const hasSpecificActionableMessage =
      Boolean(message) &&
      !message.startsWith('{') &&
      !lowMsg.includes('gagal menyinkronkan profil pengguna dengan database') &&
      !lowMsg.includes('internal server error') &&
      !lowMsg.includes('failed to fetch') &&
      !lowMsg.includes('networkerror') &&
      message.length <= 320;
    const baseMsg = hasSpecificActionableMessage
      ? message
      : 'Gagal menyinkronkan profil pengguna dengan database.';
    return correlationId && !baseMsg.includes(correlationId)
      ? `${baseMsg} (Kode: ${correlationId})`
      : baseMsg;
  }

  if (
    lowMsg.includes('missing or insufficient permissions') ||
    lowMsg.includes('permission-denied') ||
    code.includes('permission-denied') ||
    (message.startsWith('{') && lowMsg.includes('"operationtype"'))
  ) {
    return 'Terjadi kendala sinkronisasi profil akun. Silakan muat ulang halaman atau coba masuk kembali.';
  }

  if (lowMsg.includes('quota') || lowMsg.includes('resource-exhausted') || code.includes('resource-exhausted') || code.includes('53000') || lowMsg.includes('53000')) {
    return 'Gagal menyinkronkan profil: Kuota database Neon tercapai (Code 53000). Infrastruktur tetap dalam status Freeze Read-Only menunggu reset kuota atau pemindahan ke Hostinger.';
  }

  if (message && !message.startsWith('{') && message.length <= 240) {
    return message;
  }

  if (context === 'register') {
    return 'Pendaftaran akun gagal diproses. Periksa kembali data Anda lalu coba lagi.';
  }
  if (context === 'google') {
    return 'Gagal masuk menggunakan akun Google. Silakan coba kembali.';
  }
  if (context === 'reset') {
    return 'Gagal mengirim tautan reset kata sandi. Pastikan email terdaftar dan valid.';
  }
  return 'Gagal masuk ke akun Anda. Silakan periksa email dan kata sandi lalu coba kembali.';
}
