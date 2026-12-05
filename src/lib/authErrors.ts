export type AuthErrorContext = 'login' | 'register' | 'google' | 'reset';

function extractErrorCodeAndMessage(err: unknown): { code: string; message: string } {
  if (!err) return { code: '', message: '' };
  if (typeof err === 'string') return { code: '', message: err };
  const anyErr = err as Record<string, any>;
  const rawCode = String(anyErr.code || anyErr?.error?.message || '').trim();
  const rawMessage = String(anyErr.message || '').trim();

  // Check if message contains a Firebase Auth error code like "(auth/email-already-in-use)"
  const parenCodeMatch = rawMessage.match(/\((auth\/[a-z0-9-]+)\)/i);
  const code = rawCode || (parenCodeMatch ? parenCodeMatch[1] : '');

  return { code: code.toLowerCase(), message: rawMessage };
}

export function formatAuthErrorMessage(err: unknown, context: AuthErrorContext = 'login'): string {
  const { code, message } = extractErrorCodeAndMessage(err);
  const lowMsg = message.toLowerCase();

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
    return 'Email atau kata sandi tidak sesuai. Silakan periksa kembali dan coba lagi.';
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
  if (code.includes('network-request-failed') || lowMsg.includes('failed to fetch') || lowMsg.includes('networkerror')) {
    return 'Koneksi jaringan terganggu. Pastikan internet Anda aktif lalu coba lagi.';
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return 'Proses masuk dengan Google dibatalkan sebelum selesai. Silakan coba lagi.';
  }
  if (code.includes('popup-blocked')) {
    return 'Jendela login Google diblokir oleh browser Anda. Izinkan popup untuk situs ini atau masuk menggunakan email.';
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

  // Raw Firestore JSON error sanitization (never expose raw Firestore JSON stack/authInfo to user)
  if (
    lowMsg.includes('missing or insufficient permissions') ||
    lowMsg.includes('permission-denied') ||
    code.includes('permission-denied') ||
    (message.startsWith('{') && lowMsg.includes('"operationtype"'))
  ) {
    return 'Terjadi kendala sinkronisasi profil akun. Silakan muat ulang halaman atau coba masuk kembali.';
  }

  if (lowMsg.includes('quota') || lowMsg.includes('resource-exhausted') || code.includes('resource-exhausted')) {
    return 'Layanan database sedang padat sementara. Mohon tunggu beberapa saat lalu coba kembali.';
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
