import {
  EMAIL_WELCOME_LOGO_FILE,
  EMAIL_GLOBAL_BANNER_FILE,
  EMAIL_TEMPLATE_META_LIST,
  EMAIL_TEMPLATE_META_MAP,
  EMAIL_TEMPLATE_KEYS,
  getDefaultPasswordResetCtaUrl,
  isPasswordResetTemplateKey,
  type EmailTemplateConfig,
  type EmailTemplateDesignConfig,
  type EmailTemplateType,
} from '../src/lib/emailTemplateMeta.ts';

export type AdminEmailTemplatesConfig = Record<EmailTemplateType, EmailTemplateConfig>;

interface TemplateContentSpec {
  subject: string;
  roleTag: string;
  heroTitle: string;
  heroSubtitle: string;
  greeting: string;
  introHtml: string;
  rows?: Array<{ label: string; value: string; highlight?: boolean; mono?: boolean }>;
  bullets?: Array<{ title: string; detail: string }>;
  highlightTitle?: string;
  callout?: { tone: 'info' | 'success' | 'warning' | 'danger'; title: string; text: string };
  ctaText?: string;
  ctaUrl?: string;
  secondaryNote?: string;
}

export function buildGlobalEmailHeaderHtml(roleTag = 'Official Notification'): string {
  return `  <!-- Header Brand Resmi Shortlinku (GlobalEmailHeader) -->
  <tr>
    <td data-global-brand-header="1" data-welcome-brand-header="1" style="background-color:#ffffff;padding:16px 24px;border-bottom:1px solid #e2e8f0;">
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="vertical-align:middle;padding-right:12px;">
            <img src="{{logoUrl}}" alt="{{siteName}}" width="168" border="0" style="display:block;max-height:40px;width:auto;max-width:176px;height:auto;border:0;outline:none;text-decoration:none;" />
          </td>
          <td style="vertical-align:middle;text-align:right;">
            <span style="display:inline-block;padding:5px 11px;border-radius:6px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;white-space:nowrap;">${roleTag}</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}

export function buildGlobalEmailHeroBannerHtml(altText = '{{siteName}}'): string {
  return `  <!-- Banner Hero Resmi Shortlinku (GlobalEmailHeroBanner) -->
  <tr>
    <td data-global-hero-banner="1" style="background-color:#0f172a;padding:0;margin:0;line-height:0;">
      <img src="{{bannerUrl}}" alt="${altText}" width="600" border="0" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;" />
    </td>
  </tr>`;
}

export function stripHeroBannerFromHtml(html: string): string {
  return String(html || '')
    .replace(
      /\s*(?:<!--\s*Banner Hero Resmi Shortlinku \(GlobalEmailHeroBanner\)\s*-->\s*)?<tr>\s*<td[^>]*data-global-hero-banner="1"[^>]*>[\s\S]*?<\/td>\s*<\/tr>/gi,
      ''
    )
    .trim();
}

export function buildGlobalEmailFooterHtml(isPromotional = false): string {
  const promoFooterLine = isPromotional
    ? `<p style="margin:8px 0 0 0;font-size:11px;color:#64748b;">
         Tidak ingin menerima email pengumuman atau promo? <a href="{{unsubscribeUrl}}" style="color:{{primaryColor}};text-decoration:underline;">Berhenti berlangganan email promo</a>.
       </p>`
    : `<p style="margin:8px 0 0 0;font-size:11px;color:#94a3b8;">
         Email transaksional &amp; keamanan ini dikirim otomatis oleh sistem {{siteName}}. Mohon tidak membalas email ini secara langsung.
       </p>`;
  return `  <!-- Footer Resmi Shortlinku (GlobalEmailFooter) -->
  <tr>
    <td data-global-email-footer="1" style="background-color:#f8fafc;padding:20px 26px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;line-height:1.55;color:#64748b;">
      <p style="margin:0 0 6px 0;font-weight:700;color:#0f172a;">{{footerText}}</p>
      <p style="margin:0;">
        <a href="{{helpUrl}}" style="color:{{primaryColor}};text-decoration:none;margin:0 6px;">Pusat Bantuan</a> ·
        <a href="{{privacyUrl}}" style="color:{{primaryColor}};text-decoration:none;margin:0 6px;">Kebijakan Privasi</a> ·
        <a href="{{termsUrl}}" style="color:{{primaryColor}};text-decoration:none;margin:0 6px;">Syarat &amp; Ketentuan</a> ·
        <a href="{{preferencesUrl}}" style="color:{{primaryColor}};text-decoration:none;margin:0 6px;">Preferensi Email</a>
      </p>
      ${promoFooterLine}
    </td>
  </tr>`;
}

export function buildFallbackBrandedEmailHtml(opts: {
  innerHtml: string;
  siteName: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  footerText: string;
  helpUrl: string;
  privacyUrl: string;
  termsUrl: string;
  preferencesUrl: string;
  unsubscribeUrl: string;
}): string {
  const replaceTokenMap = (tpl: string) =>
    tpl
      .replace(/\{\{logoUrl\}\}/g, opts.logoUrl)
      .replace(/\{\{bannerUrl\}\}/g, opts.bannerUrl)
      .replace(/\{\{siteName\}\}/g, opts.siteName)
      .replace(/\{\{primaryColor\}\}/g, opts.primaryColor)
      .replace(/\{\{footerText\}\}/g, opts.footerText)
      .replace(/\{\{helpUrl\}\}/g, opts.helpUrl)
      .replace(/\{\{privacyUrl\}\}/g, opts.privacyUrl)
      .replace(/\{\{termsUrl\}\}/g, opts.termsUrl)
      .replace(/\{\{preferencesUrl\}\}/g, opts.preferencesUrl)
      .replace(/\{\{unsubscribeUrl\}\}/g, opts.unsubscribeUrl);

  const header = replaceTokenMap(buildGlobalEmailHeaderHtml('Official Notification'));
  const banner = replaceTokenMap(buildGlobalEmailHeroBannerHtml(opts.siteName));
  const footer = replaceTokenMap(buildGlobalEmailFooterHtml(false));

  return `<table data-shortlinku-template-v2="1" data-template-key="system_fallback" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
${header}
${banner}
  <tr>
    <td style="padding:26px;background-color:#ffffff;font-size:14px;line-height:1.65;color:#334155;">
      ${opts.innerHtml}
    </td>
  </tr>
${footer}
</table>`;
}

export function buildShortlinkuEmailHtml(spec: {
  templateKey: EmailTemplateType;
  roleTag: string;
  heroTitle: string;
  heroSubtitle: string;
  greeting: string;
  introHtml: string;
  rows?: Array<{ label: string; value: string; highlight?: boolean; mono?: boolean }>;
  bullets?: Array<{ title: string; detail: string }>;
  highlightTitle?: string;
  callout?: { tone: 'info' | 'success' | 'warning' | 'danger'; title: string; text: string };
  ctaText: string;
  ctaUrl: string;
  secondaryNote?: string;
  isPromotional?: boolean;
}): string {
  const tonePalette: Record<'info' | 'success' | 'warning' | 'danger', { bg: string; border: string; title: string; text: string }> = {
    info: { bg: '#eff6ff', border: '#bfdbfe', title: '#1e40af', text: '#1e3a8a' },
    success: { bg: '#ecfdf5', border: '#a7f3d0', title: '#065f46', text: '#047857' },
    warning: { bg: '#fffbeb', border: '#fde68a', title: '#92400e', text: '#78350f' },
    danger: { bg: '#fef2f2', border: '#fecaca', title: '#991b1b', text: '#7f1d1d' },
  };

  const rowsHtml =
    spec.rows && spec.rows.length > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin:0 0 22px 0;">
          ${spec.rows
            .map((r, idx) => {
              const borderBottom = idx < spec.rows!.length - 1 ? 'border-bottom:1px solid #e2e8f0;' : '';
              const valueColor = r.highlight ? '{{primaryColor}}' : '#0f172a';
              const fontFamily = r.mono
                ? "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
                : "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
              return `<tr>
                <td style="padding:11px 14px;font-size:13px;color:#475569;${borderBottom}vertical-align:top;">${r.label}</td>
                <td style="padding:11px 14px;font-size:13px;font-weight:700;color:${valueColor};text-align:right;font-family:${fontFamily};${borderBottom}word-break:break-word;vertical-align:top;">${r.value}</td>
              </tr>`;
            })
            .join('')}
        </table>`
      : '';

  const bulletsHtml =
    spec.bullets && spec.bullets.length > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin:0 0 22px 0;">
          <tr>
            <td style="padding:16px 18px 8px 18px;">
              <p style="margin:0 0 10px 0;font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:{{primaryColor}};">${spec.highlightTitle || 'Keuntungan & Sorotan Utama'}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
                ${spec.bullets
                  .map(
                    (b) => `<tr>
                      <td style="padding:5px 0;width:22px;vertical-align:top;font-size:13px;font-weight:800;color:{{primaryColor}};">✓</td>
                      <td style="padding:5px 0;font-size:13px;line-height:1.55;color:#334155;"><strong>${b.title}:</strong> ${b.detail}</td>
                    </tr>`
                  )
                  .join('')}
              </table>
            </td>
          </tr>
        </table>`
      : '';

  const calloutHtml = spec.callout
    ? (() => {
        const pal = tonePalette[spec.callout.tone];
        return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;background-color:${pal.bg};border:1px solid ${pal.border};border-radius:10px;margin:0 0 22px 0;">
          <tr>
            <td style="padding:13px 16px;font-size:12.5px;line-height:1.55;color:${pal.text};">
              <strong style="display:block;margin:0 0 3px 0;color:${pal.title};">${spec.callout.title}</strong>
              ${spec.callout.text}
            </td>
          </tr>
        </table>`;
      })()
    : '';

  const headerRowHtml = buildGlobalEmailHeaderHtml(spec.roleTag);
  const heroBannerHtml = buildGlobalEmailHeroBannerHtml(spec.heroTitle);
  const footerHtml = buildGlobalEmailFooterHtml(Boolean(spec.isPromotional));

  return `<table data-shortlinku-template-v2="1" data-template-key="${spec.templateKey}" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
${headerRowHtml}

${heroBannerHtml}

  <!-- Hero Title Bar -->
  <tr>
    <td style="background-color:{{primaryColor}};padding:22px 26px;color:#ffffff;">
      <h1 style="margin:0 0 6px 0;font-size:20px;line-height:1.3;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">${spec.heroTitle}</h1>
      <p style="margin:0;font-size:13.5px;line-height:1.5;color:#f1f5f9;">${spec.heroSubtitle}</p>
    </td>
  </tr>

  <!-- Konten Utama (GlobalEmailContent & GlobalEmailCTA) -->
  <tr>
    <td style="padding:28px 26px 24px 26px;background-color:#ffffff;font-size:14px;line-height:1.65;color:#334155;">
      <p style="margin:0 0 14px 0;font-size:15px;font-weight:700;color:#0f172a;">${spec.greeting}</p>
      <div style="margin:0 0 20px 0;color:#334155;">${spec.introHtml}</div>

      ${rowsHtml}
      ${bulletsHtml}
      ${calloutHtml}

      <!-- Tombol CTA Modern -->
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;margin:6px 0 20px 0;">
        <tr>
          <td align="center">
            <a href="${spec.ctaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:{{primaryColor}};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;line-height:1.2;padding:13px 28px;border-radius:9px;">
              ${spec.ctaText}
            </a>
          </td>
        </tr>
      </table>

      ${
        spec.secondaryNote
          ? `<p style="margin:0 0 12px 0;font-size:12.5px;line-height:1.55;color:#64748b;text-align:center;">${spec.secondaryNote}</p>`
          : ''
      }
      <p style="margin:0;font-size:12.5px;color:#64748b;text-align:center;">
        Butuh bantuan? Tim support kami siap membantu melalui <a href="mailto:{{contactEmail}}" style="color:{{primaryColor}};text-decoration:underline;">{{contactEmail}}</a>.
      </p>
    </td>
  </tr>

${footerHtml}
</table>`;
}

const TEMPLATE_SPECS: Record<EmailTemplateType, TemplateContentSpec> = {
  // =========================================================================
  // PUBLISHER (23) — A. Registrasi & Keamanan (9)
  // =========================================================================
  welcome: {
    subject: 'Selamat Datang di {{siteName}} — Akun Publisher Anda Siap Digunakan!',
    roleTag: 'Publisher Network',
    heroTitle: 'Selamat Datang di {{siteName}}!',
    heroSubtitle: 'Platform monetisasi tautan dan trafik web modern dengan tarif CPM kompetitif dan pencairan cepat.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Terima kasih telah bergabung bersama <strong>{{siteName}}</strong> sebagai <strong>Publisher</strong>. Akun Anda (<strong>{{email}}</strong>) kini telah aktif dan siap digunakan untuk mulai menghasilkan pendapatan setiap hari.',
    highlightTitle: 'Keuntungan Eksklusif Publisher {{siteName}}',
    bullets: [
      { title: 'Tarif CPM Global Kompetitif', detail: 'Monetisasi setiap kunjungan valid dari desktop maupun mobile secara otomatis.' },
      { title: 'Statistik Real-Time Akurat', detail: 'Pantau klik, negara asal, perangkat, dan estimasi pendapatan langsung dari dashboard.' },
      { title: 'Pencairan Fleksibel & Cepat', detail: 'Tarik pendapatan kapan saja melalui Transfer Bank, e-Wallet, atau metode resmi lainnya.' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{loginUrl}}',
    secondaryNote: 'Tips: Mulailah dengan memendekkan tautan pertama Anda atau verifikasi website Anda untuk unit iklan.',
  },
  pub_email_verification: {
    subject: 'Verifikasi Alamat Email Akun Publisher — {{siteName}}',
    roleTag: 'Publisher Verification',
    heroTitle: 'Konfirmasi Alamat Email Anda',
    heroSubtitle: 'Satu langkah lagi untuk mengaktifkan akun Publisher {{siteName}} secara penuh.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Terima kasih telah mendaftar di <strong>{{siteName}}</strong> menggunakan email <strong>{{email}}</strong>. Silakan klik tombol di bawah ini untuk memverifikasi email dan mengaktifkan akses dashboard Publisher Anda.',
    rows: [
      { label: 'Username Akun', value: '@{{username}}', mono: true },
      { label: 'Email Terdaftar', value: '{{email}}' },
      { label: 'Masa Berlaku Tautan', value: '{{expiresHours}} Jam', highlight: true },
    ],
    callout: {
      tone: 'info',
      title: 'Tautan Cadangan',
      text: 'Jika tombol di bawah tidak berfungsi, salin tautan ini ke browser Anda: {{activationUrl}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{activationUrl}}',
    secondaryNote: 'Jika Anda tidak merasa membuat akun di {{siteName}}, abaikan email ini dengan aman.',
  },
  pub_email_verified: {
    subject: 'Email Publisher Berhasil Diverifikasi — {{siteName}}',
    roleTag: 'Publisher Verified',
    heroTitle: 'Verifikasi Email Berhasil!',
    heroSubtitle: 'Akun Publisher Anda telah terverifikasi dan siap menghasilkan pendapatan.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Selamat! Alamat email <strong>{{email}}</strong> telah berhasil diverifikasi pada sistem kami. Seluruh fitur pembuatan shortlink, direct link, dan pengajuan penarikan saldo kini tersedia untuk Anda.',
    rows: [
      { label: 'Status Email', value: 'Terverifikasi', highlight: true },
      { label: 'Waktu Verifikasi', value: '{{verifiedAt}}' },
      { label: 'Role Aktif', value: 'PUBLISHER' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{dashboardUrl}}',
  },
  password_reset: {
    subject: 'Permintaan Reset Kata Sandi Akun — {{siteName}}',
    roleTag: 'Publisher Security',
    heroTitle: 'Permintaan Reset Kata Sandi',
    heroSubtitle: 'Kami menerima permintaan pengaturan ulang kata sandi untuk akun Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kami menerima permintaan reset kata sandi untuk akun <strong>{{siteName}}</strong> dengan alamat email <strong>{{email}}</strong>. Klik tombol di bawah ini untuk langsung menuju halaman Buat Kata Sandi Baru (tautan unik berlaku 60 menit dan hanya dapat digunakan satu kali).',
    rows: [
      { label: 'Email Akun', value: '{{email}}' },
      { label: 'Waktu Permintaan', value: '{{requestedAt}}' },
      { label: 'Alamat IP Permintaan', value: '{{ipMasked}}', mono: true },
    ],
    callout: {
      tone: 'warning',
      title: 'Peringatan Keamanan',
      text: 'Demi keamanan akun, {{siteName}} tidak pernah mengirimkan kata sandi dalam bentuk teks biasa. Tautan ini bersifat rahasia dan hanya berlaku satu kali. Jika Anda tidak merasa meminta reset ini, abaikan email ini.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
    secondaryNote: 'Jika tombol tidak dapat diklik, salin dan buka tautan berikut di browser Anda: {{ctaUrl}}',
  },
  pub_password_changed: {
    subject: 'Kata Sandi Akun Publisher Berhasil Diubah — {{siteName}}',
    roleTag: 'Publisher Security',
    heroTitle: 'Kata Sandi Berhasil Diperbarui',
    heroSubtitle: 'Perubahan kata sandi akun Anda telah tersimpan dengan aman.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kata sandi untuk akun Publisher <strong>{{email}}</strong> telah berhasil diperbarui. Anda kini dapat masuk menggunakan kata sandi baru Anda.',
    rows: [
      { label: 'Waktu Perubahan', value: '{{changedAt}}' },
      { label: 'Perangkat', value: '{{deviceInfo}}' },
      { label: 'Alamat IP', value: '{{ipMasked}}', mono: true },
    ],
    callout: {
      tone: 'warning',
      title: 'Informasi Keamanan Akun',
      text: 'Email ini hanya bersifat pemberitahuan keamanan dan tidak berisi tautan ubah kata sandi. Jika Anda tidak merasa melakukan perubahan kata sandi ini, segera hubungi tim dukungan Shortlinku.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  suspicious_login: {
    subject: 'Notifikasi Login Baru Terdeteksi ({{country}}) — {{siteName}}',
    roleTag: 'Login Alert',
    heroTitle: 'Aktivitas Login Baru Terdeteksi',
    heroSubtitle: 'Akun Publisher Anda baru saja diakses dari perangkat atau lokasi yang belum dikenal.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Sistem keamanan kami mencatat login baru pada akun <strong>{{email}}</strong>. Periksa rincian perangkat dan lokasi di bawah ini untuk memastikan aktivitas tersebut dilakukan oleh Anda.',
    rows: [
      { label: 'Perangkat & OS', value: '{{deviceInfo}} · {{os}}' },
      { label: 'Browser', value: '{{browser}}' },
      { label: 'Alamat IP & Negara', value: '{{ipMasked}} · {{country}}', mono: true },
      { label: 'Waktu Login', value: '{{loginAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Bukan Aktivitas Anda?',
      text: 'Segera ubah kata sandi, aktifkan autentikasi dua faktor (2FA), dan cabut sesi login yang tidak dikenal.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{securityUrl}}',
  },
  password_email_change: {
    subject: 'Pemberitahuan Perubahan Informasi Akun ({{changeType}}) — {{siteName}}',
    roleTag: 'Account Update',
    heroTitle: 'Informasi Akun Diperbarui',
    heroSubtitle: 'Terdapat pembaruan informasi penting pada akun Publisher {{siteName}} Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kami mengonfirmasi adanya perubahan <strong>{{changeType}}</strong> pada akun Publisher Anda (<strong>{{email}}</strong>).',
    rows: [
      { label: 'Jenis Perubahan', value: '{{changeType}}', highlight: true },
      { label: 'Email Terkait', value: '{{newEmail}}' },
      { label: 'Perangkat & IP', value: '{{deviceInfo}} ({{ipMasked}})' },
      { label: 'Waktu Pembaruan', value: '{{changedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Verifikasi Keamanan',
      text: 'Jika pembaruan ini dilakukan oleh Anda, tidak ada tindakan tambahan yang diperlukan.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{securityUrl}}',
  },
  suspicious_device: {
    subject: 'Peringatan Aktivitas Mencurigakan pada Akun — {{siteName}}',
    roleTag: 'Anti-Fraud Guard',
    heroTitle: 'Peringatan Aktivitas Mencurigakan',
    heroSubtitle: 'Sistem perlindungan kami mendeteksi pola trafik atau perangkat yang tidak wajar.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Tim keamanan dan Anti-Fraud <strong>{{siteName}}</strong> mendeteksi aktivitas mencurigakan yang terkait dengan akun atau tautan Publisher Anda.',
    rows: [
      { label: 'Perangkat Terdeteksi', value: '{{deviceInfo}}' },
      { label: 'IP & Lokasi', value: '{{ipMasked}} · {{country}}', mono: true },
      { label: 'Waktu Deteksi', value: '{{detectedAt}}' },
    ],
    callout: {
      tone: 'warning',
      title: 'Detail Deteksi Sistem',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{securityUrl}}',
  },
  account_suspension: {
    subject: 'Pemberitahuan Status Akun ({{accountStatus}}) — {{siteName}}',
    roleTag: 'Account Status',
    heroTitle: 'Pembaruan Status Akun Anda',
    heroSubtitle: 'Informasi resmi terkait status akses dan moderasi akun {{siteName}} Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kami ingin memberitahukan bahwa status akun <strong>{{siteName}}</strong> Anda (<strong>{{email}}</strong>) telah diperbarui oleh sistem moderasi kami.',
    rows: [
      { label: 'Status Akun Saat Ini', value: '{{accountStatus}}', highlight: true },
      { label: 'Durasi Penangguhan', value: '{{suspendDays}} Hari' },
      { label: 'Berakhir Pada', value: '{{suspendedUntil}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Keterangan / Alasan Status',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // PUBLISHER (23) — B. Pendapatan & Pembayaran (9)
  // =========================================================================
  pub_balance_credited: {
    subject: 'Saldo Publisher Bertambah {{amountUsd}} — {{siteName}}',
    roleTag: 'Publisher Wallet',
    heroTitle: 'Saldo Anda Bertambah!',
    heroSubtitle: 'Pendapatan baru telah dikreditkan ke saldo tersedia Publisher Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kabar baik! Pendapatan baru sebesar <strong>{{amountUsd}}</strong> telah berhasil masuk ke saldo Publisher Anda.',
    rows: [
      { label: 'Jumlah Penambahan', value: '+{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Saldo Tersedia Terbaru', value: '{{newBalanceUsd}}' },
      { label: 'Sumber Pendapatan', value: '{{sourceDetail}}' },
      { label: 'Waktu Dikreditkan', value: '{{creditedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_daily_earnings: {
    subject: 'Laporan Pendapatan Harian Publisher ({{earningsUsd}}) — {{siteName}}',
    roleTag: 'Daily Earnings',
    heroTitle: 'Ringkasan Pendapatan Harian',
    heroSubtitle: 'Rekap statistik klik valid dan penghasilan Anda hari ini di {{siteName}}.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Berikut adalah ringkasan performa dan pendapatan Publisher Anda untuk periode <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Total Klik Valid', value: '{{validClicks}}' },
      { label: 'Rata-rata CPM', value: '{{avgCpm}}' },
      { label: 'Pendapatan Periode Ini', value: '{{earningsUsd}} ({{earningsIdr}})', highlight: true },
      { label: 'Saldo Tersedia Saat Ini', value: '{{availableBalanceUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_weekly_earnings: {
    subject: 'Laporan Pendapatan Mingguan Publisher ({{earningsUsd}}) — {{siteName}}',
    roleTag: 'Weekly Digest',
    heroTitle: 'Laporan Pendapatan Mingguan',
    heroSubtitle: 'Evaluasi performa tautan dan total penghasilan mingguan Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Terima kasih terus berbagi tautan bersama <strong>{{siteName}}</strong>. Berikut hasil pencapaian Publisher Anda selama <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Klik Valid Mingguan', value: '{{validClicks}}' },
      { label: 'eCPM Rata-rata', value: '{{avgCpm}}' },
      { label: 'Total Pendapatan', value: '{{earningsUsd}} ({{earningsIdr}})', highlight: true },
      { label: 'Tautan Paling Populer', value: '/{{topLinkSlug}}', mono: true },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_monthly_earnings: {
    subject: 'Laporan Pendapatan Bulanan Publisher ({{earningsUsd}}) — {{siteName}}',
    roleTag: 'Monthly Report',
    heroTitle: 'Ringkasan Pendapatan Bulanan',
    heroSubtitle: 'Rekap penghasilan penuh dan total penarikan dana selama bulan berjalan.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Berikut adalah ikhtisar kinerja Publisher Anda untuk periode <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Total Klik Valid', value: '{{validClicks}}' },
      { label: 'eCPM Bulanan', value: '{{avgCpm}}' },
      { label: 'Pendapatan Bulan Ini', value: '{{earningsUsd}} ({{earningsIdr}})', highlight: true },
      { label: 'Akumulasi Sudah Dibayarkan', value: '{{totalPaidUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_withdraw_submitted: {
    subject: 'Permintaan Withdraw #{{withdrawalId}} Berhasil Diajukan — {{siteName}}',
    roleTag: 'Withdraw Request',
    heroTitle: 'Permintaan Withdraw Diterima',
    heroSubtitle: 'Pengajuan penarikan saldo Anda telah tercatat dan masuk antrean verifikasi.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kami telah menerima permintaan penarikan dana Publisher Anda. Tim keuangan akan segera memverifikasi pengajuan ini.',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal Diajukan', value: '{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Metode Pembayaran', value: '{{method}}' },
      { label: 'Rekening Tujuan', value: '{{accountName}} ({{accountNumber}})' },
      { label: 'Waktu Pengajuan', value: '{{submittedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Status Verifikasi',
      text: 'Anda akan menerima email pembaruan saat penarikan mulai diproses dan setelah dana berhasil ditransfer.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_withdraw_processing: {
    subject: 'Withdraw #{{withdrawalId}} Disetujui & Sedang Diproses — {{siteName}}',
    roleTag: 'Withdraw Processing',
    heroTitle: 'Penarikan Dana Sedang Diproses',
    heroSubtitle: 'Pengajuan penarikan Anda telah disetujui dan dijadwalkan untuk transfer.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Permintaan penarikan saldo Publisher <strong>#{{withdrawalId}}</strong> telah disetujui oleh Admin dan sedang dalam tahap pencairan ke rekening tujuan Anda.',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal Pencairan', value: '{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Metode & Tujuan', value: '{{method}} · {{accountName}} ({{accountNumber}})' },
      { label: 'Waktu Diproses', value: '{{processedAt}}' },
      { label: 'Catatan Admin', value: '{{adminNote}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  publisher_payout_proof: {
    subject: 'Withdraw #{{withdrawalId}} Berhasil Dibayarkan — {{siteName}}',
    roleTag: 'Payout Receipt',
    heroTitle: 'Bukti Pembayaran Withdraw Lunas',
    heroSubtitle: 'Dana penarikan Publisher Anda telah berhasil ditransfer.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Selamat! Penarikan dana Publisher Anda telah <strong>berhasil dibayarkan</strong> oleh tim keuangan <strong>{{siteName}}</strong>. Simpan email ini sebagai bukti transaksi resmi Anda.',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal Dibayarkan', value: '{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Metode & Rekening', value: '{{method}} · {{accountName}} ({{accountNumber}})' },
      { label: 'Tanggal Dibayar', value: '{{paidAt}}' },
      { label: 'Referensi Bukti', value: '{{receiptUrl}}' },
    ],
    callout: {
      tone: 'success',
      title: 'Catatan Tim Keuangan',
      text: '{{adminNote}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_withdraw_rejected: {
    subject: 'Permintaan Withdraw #{{withdrawalId}} Ditolak — {{siteName}}',
    roleTag: 'Withdraw Rejected',
    heroTitle: 'Permintaan Withdraw Belum Dapat Diproses',
    heroSubtitle: 'Silakan periksa alasan penolakan dari tim keuangan kami.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Mohon maaf, permintaan penarikan saldo <strong>#{{withdrawalId}}</strong> sebesar <strong>{{amountUsd}} ({{amountIdr}})</strong> melalui <strong>{{method}}</strong> belum dapat kami proses.',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal', value: '{{amountUsd}} ({{amountIdr}})' },
      { label: 'Waktu Keputusan', value: '{{rejectedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Alasan Penolakan',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_balance_refunded: {
    subject: 'Saldo Withdraw #{{withdrawalId}} Dikembalikan ke Akun Anda — {{siteName}}',
    roleTag: 'Balance Refunded',
    heroTitle: 'Pengembalian Saldo Berhasil',
    heroSubtitle: 'Dana penarikan telah dikembalikan sepenuhnya ke saldo tersedia Publisher Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Dana dari transaksi penarikan <strong>#{{withdrawalId}}</strong> telah kami kembalikan ke saldo tersedia akun Anda sehingga dapat diajukan ulang.',
    rows: [
      { label: 'ID Transaksi', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal Dikembalikan', value: '+{{refundAmountUsd}} ({{refundAmountIdr}})', highlight: true },
      { label: 'Saldo Tersedia Kini', value: '{{newBalanceUsd}}' },
      { label: 'Waktu Pengembalian', value: '{{refundedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Keterangan Pengembalian',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // PUBLISHER (23) — C. Shortlink & Statistik (5)
  // =========================================================================
  pub_shortlink_created: {
    subject: 'Shortlink Baru /{{slug}} Siap Dibagikan — {{siteName}}',
    roleTag: 'Shortlink Created',
    heroTitle: 'Shortlink Berhasil Dibuat',
    heroSubtitle: 'Tautan pendek Anda aktif dan siap menghasilkan pendapatan CPM.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Shortlink baru Anda telah aktif di sistem <strong>{{siteName}}</strong>. Bagikan tautan di bawah ini ke audiens Anda:',
    rows: [
      { label: 'Tautan Shortlink', value: '{{shortUrl}}', highlight: true, mono: true },
      { label: 'URL Tujuan', value: '{{originalUrl}}' },
      { label: 'Mode Monetisasi', value: '{{redirectMode}}' },
      { label: 'Waktu Dibuat', value: '{{createdAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_link_stats_report: {
    subject: 'Laporan Statistik Shortlink ({{validClicks}} Klik Valid) — {{siteName}}',
    roleTag: 'Link Analytics',
    heroTitle: 'Laporan Statistik Shortlink',
    heroSubtitle: 'Ringkasan performa seluruh tautan aktif Anda pada periode {{periodLabel}}.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Berikut laporan analitik singkat performa shortlink dan direct link Anda di <strong>{{siteName}}</strong>:',
    rows: [
      { label: 'Jumlah Link Aktif', value: '{{activeLinksCount}}' },
      { label: 'Total Klik / Klik Valid', value: '{{totalClicks}} / {{validClicks}}' },
      { label: 'Negara Trafik Teratas', value: '{{topCountry}}' },
      { label: 'Estimasi Pendapatan', value: '{{estimatedEarningsUsd}}', highlight: true },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_link_performance: {
    subject: 'Pencapaian Performa Link /{{slug}} ({{milestoneLabel}}) — {{siteName}}',
    roleTag: 'Traffic Milestone',
    heroTitle: 'Performa Tautan Meningkat Pesat!',
    heroSubtitle: 'Salah satu tautan Anda mencapai tonggak klik baru di {{siteName}}.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Selamat! Tautan <strong>{{shortUrl}}</strong> menunjukkan performa luar biasa dan baru saja menembus pencapaian <strong>{{milestoneLabel}}</strong>.',
    rows: [
      { label: 'Shortlink', value: '{{shortUrl}}', mono: true },
      { label: 'Pencapaian', value: '{{milestoneLabel}}', highlight: true },
      { label: 'Total Klik Valid', value: '{{validClicks}}' },
      { label: 'Total Penghasilan Link', value: '{{earningsUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_new_features: {
    subject: 'Fitur Baru Publisher: {{announcementTitle}} — {{siteName}}',
    roleTag: 'Publisher Update',
    heroTitle: '{{announcementTitle}}',
    heroSubtitle: 'Pembaruan fitur terbaru untuk membantu memaksimalkan pendapatan Publisher Anda.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml: '{{announcementBody}}',
    callout: {
      tone: 'info',
      title: 'Yang Baru di Dashboard Publisher',
      text: '{{highlightPoints}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  pub_policy_update: {
    subject: 'Informasi Perubahan Kebijakan Publisher ({{policyTitle}}) — {{siteName}}',
    roleTag: 'Policy Notice',
    heroTitle: '{{policyTitle}}',
    heroSubtitle: 'Pembaruan aturan penggunaan & kualitas trafik bagi seluruh Publisher {{siteName}}.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Untuk menjaga ekosistem monetisasi yang sehat dan kepercayaan jaringan pengiklan, kami memperbarui kebijakan Publisher yang mulai berlaku efektif pada <strong>{{effectiveDate}}</strong>.',
    rows: [
      { label: 'Judul Kebijakan', value: '{{policyTitle}}' },
      { label: 'Tanggal Berlaku', value: '{{effectiveDate}}', highlight: true },
    ],
    callout: {
      tone: 'warning',
      title: 'Ringkasan Kebijakan',
      text: '{{policySummary}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // ADVERTISER (30) — A. Registrasi & Keamanan (7)
  // =========================================================================
  pub_website_monetization_status: {
    subject: 'Pembaruan Status Monetisasi Website {{siteName}}',
    roleTag: 'Publisher · Website Monetization',
    heroTitle: 'Status Monetisasi Website Diperbarui',
    heroSubtitle: 'Tim Shortlinku telah memperbarui hasil peninjauan website Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml: 'Status monetisasi website <strong>{{siteName}}</strong> telah diperbarui menjadi <strong>{{status}}</strong>.',
    rows: [
      { label: 'Website', value: '{{siteName}}', highlight: true },
      { label: 'Status Monetisasi', value: '{{status}}', highlight: true },
      { label: 'Catatan Admin', value: '{{reason}}' },
      { label: 'Waktu Pemindaian', value: '{{scannedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Informasi Moderasi',
      text: 'Silakan periksa catatan Admin dan lakukan perbaikan yang diperlukan sebelum mengajukan peninjauan kembali.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_welcome: {
    subject: 'Selamat Datang di {{siteName}} Ads — Akun Advertiser Siap Diluncurkan!',
    roleTag: 'Advertiser Network',
    heroTitle: 'Selamat Datang di {{siteName}} Ads!',
    heroSubtitle: 'Jangkau ribuan audiens tertarget dengan sistem bidding CPM/CPC transparan dan real-time.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Terima kasih telah bergabung dengan jaringan periklanan <strong>{{siteName}}</strong> sebagai <strong>Advertiser</strong>. Akun Anda (<strong>{{email}}</strong>) siap digunakan untuk membuat kampanye dan mengisi saldo iklan.',
    highlightTitle: 'Keunggulan Beriklan di {{siteName}}',
    bullets: [
      { title: 'Targeting Presisi', detail: 'Targetkan audiens berdasarkan negara, perangkat, OS, browser, dan kategori website.' },
      { title: 'Proteksi Anti-Fraud', detail: 'Hanya bayar untuk tayangan dan klik valid yang lolos penyaringan bot otomatis.' },
      { title: 'Pembayaran Lengkap', detail: 'Top-up saldo instan via Midtrans, Xendit, PayPal, dan Transfer Bank.' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{loginUrl}}',
  },
  adv_email_verification: {
    subject: 'Verifikasi Email Akun Advertiser — {{siteName}}',
    roleTag: 'Advertiser Verification',
    heroTitle: 'Verifikasi Email Advertiser',
    heroSubtitle: 'Aktifkan akun Advertiser Anda untuk mulai menjalankan kampanye iklan.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Silakan klik tombol verifikasi di bawah ini untuk mengonfirmasi alamat email <strong>{{email}}</strong> pada akun Advertiser {{siteName}} Anda.',
    rows: [
      { label: 'Username Akun', value: '@{{username}}', mono: true },
      { label: 'Email Terdaftar', value: '{{email}}' },
      { label: 'Berlaku Selama', value: '{{expiresHours}} Jam', highlight: true },
    ],
    callout: {
      tone: 'info',
      title: 'Tautan Verifikasi Alternatif',
      text: 'Salin tautan berikut bila tombol tidak bekerja: {{activationUrl}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{activationUrl}}',
  },
  adv_email_verified: {
    subject: 'Verifikasi Email Advertiser Berhasil — {{siteName}}',
    roleTag: 'Advertiser Verified',
    heroTitle: 'Email Advertiser Terverifikasi!',
    heroSubtitle: 'Akun periklanan Anda kini aktif dan siap membuat kampanye pertama.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Alamat email <strong>{{email}}</strong> telah berhasil diverifikasi. Anda kini dapat mengakses Advertiser Billing dan manajer kampanye secara penuh.',
    rows: [
      { label: 'Status Akun', value: 'Aktif & Terverifikasi', highlight: true },
      { label: 'Waktu Verifikasi', value: '{{verifiedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{dashboardUrl}}',
  },
  adv_password_reset: {
    subject: 'Permintaan Reset Password Akun Advertiser — {{siteName}}',
    roleTag: 'Advertiser Security',
    heroTitle: 'Reset Kata Sandi Advertiser',
    heroSubtitle: 'Kami menerima permintaan pengaturan ulang kata sandi untuk akun Advertiser Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kami menerima permintaan pemulihan kata sandi untuk akun Advertiser <strong>{{email}}</strong>. Klik tombol di bawah ini untuk langsung menuju halaman Buat Kata Sandi Baru (tautan unik berlaku 60 menit dan hanya dapat digunakan satu kali).',
    rows: [
      { label: 'Email Advertiser', value: '{{email}}' },
      { label: 'Waktu Permintaan', value: '{{requestedAt}}' },
      { label: 'Alamat IP', value: '{{ipMasked}}', mono: true },
    ],
    callout: {
      tone: 'warning',
      title: 'Keamanan Akun',
      text: 'Tautan reset ini bersifat unik, rahasia, dan hanya berlaku satu kali. Jika Anda tidak mengajukan permintaan ini, abaikan email ini.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
    secondaryNote: 'Jika tombol tidak dapat diklik, salin dan buka tautan berikut di browser Anda: {{ctaUrl}}',
  },
  adv_password_changed: {
    subject: 'Password Akun Advertiser Berhasil Diubah — {{siteName}}',
    roleTag: 'Advertiser Security',
    heroTitle: 'Password Advertiser Diperbarui',
    heroSubtitle: 'Kata sandi akun periklanan Anda telah berhasil diperbarui.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kata sandi akun Advertiser <strong>{{email}}</strong> telah berhasil diperbarui. Anda kini dapat masuk menggunakan kata sandi baru Anda.',
    rows: [
      { label: 'Waktu Perubahan', value: '{{changedAt}}' },
      { label: 'Perangkat', value: '{{deviceInfo}}' },
      { label: 'Alamat IP', value: '{{ipMasked}}', mono: true },
    ],
    callout: {
      tone: 'warning',
      title: 'Informasi Keamanan Akun',
      text: 'Email ini hanya bersifat pemberitahuan keamanan dan tidak berisi tautan ubah kata sandi. Jika Anda tidak merasa melakukan perubahan kata sandi ini, segera hubungi tim dukungan Shortlinku.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_new_login: {
    subject: 'Notifikasi Login Baru Akun Advertiser ({{country}}) — {{siteName}}',
    roleTag: 'Advertiser Login Alert',
    heroTitle: 'Login Baru pada Akun Advertiser',
    heroSubtitle: 'Terdeteksi akses baru dari perangkat atau lokasi yang belum tercatat sebelumnya.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kami mendeteksi aktivitas masuk baru pada akun Advertiser <strong>{{email}}</strong>. Tinjau detail berikut demi keamanan saldo dan kampanye Anda:',
    rows: [
      { label: 'Perangkat & OS', value: '{{deviceInfo}} · {{os}}' },
      { label: 'Browser', value: '{{browser}}' },
      { label: 'IP & Lokasi', value: '{{ipMasked}} · {{country}}', mono: true },
      { label: 'Waktu Login', value: '{{loginAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Lindungi Saldo Iklan Anda',
      text: 'Jika bukan Anda yang masuk, segera cabut seluruh sesi perangkat dan ubah kata sandi Anda.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{securityUrl}}',
  },
  adv_account_updated: {
    subject: 'Pemberitahuan Perubahan Akun Advertiser ({{changeType}}) — {{siteName}}',
    roleTag: 'Advertiser Profile',
    heroTitle: 'Informasi Akun Advertiser Diperbarui',
    heroSubtitle: 'Perubahan informasi akun atau kredensial Advertiser telah disimpan.',
    greeting: 'Halo {{fullName}} (@{{username}}),',
    introHtml:
      'Kami mencatat adanya pembaruan <strong>{{changeType}}</strong> pada akun Advertiser Anda (<strong>{{email}}</strong>).',
    rows: [
      { label: 'Jenis Perubahan', value: '{{changeType}}', highlight: true },
      { label: 'Email Terkait', value: '{{newEmail}}' },
      { label: 'Perangkat & IP', value: '{{deviceInfo}} ({{ipMasked}})' },
      { label: 'Waktu Pembaruan', value: '{{changedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{securityUrl}}',
  },

  // =========================================================================
  // ADVERTISER (30) — B. Kampanye Iklan (10)
  // =========================================================================
  adv_campaign_created: {
    subject: 'Kampanye "{{campaignName}}" Berhasil Dibuat — {{siteName}}',
    roleTag: 'Campaign Created',
    heroTitle: 'Kampanye Iklan Berhasil Dibuat',
    heroSubtitle: 'Konfigurasi materi iklan dan anggaran Anda telah tersimpan di {{siteName}}.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye baru Anda <strong>{{campaignName}}</strong> telah berhasil dibuat dengan rincian sebagai berikut:',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Model Harga', value: '{{pricingModel}}' },
      { label: 'Anggaran Total / Harian', value: '{{totalBudgetUsd}} / {{dailyBudgetUsd}}' },
      { label: 'Status Awal', value: '{{campaignStatus}}', highlight: true },
      { label: 'Waktu Dibuat', value: '{{createdAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_pending: {
    subject: 'Kampanye "{{campaignName}}" Menunggu Persetujuan Admin — {{siteName}}',
    roleTag: 'Pending Review',
    heroTitle: 'Kampanye Menunggu Tinjauan',
    heroSubtitle: 'Tim moderasi kami sedang meninjau materi iklan dan URL tujuan Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> saat ini berstatus <strong>Menunggu Persetujuan (Pending Review)</strong>. Kami akan segera mengirimkan notifikasi begitu peninjauan selesai.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Nama Kampanye', value: '{{campaignName}}' },
      { label: 'Model & Anggaran', value: '{{pricingModel}} · {{totalBudgetUsd}}' },
      { label: 'Waktu Diajukan', value: '{{submittedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_approved: {
    subject: 'Kampanye "{{campaignName}}" Disetujui Admin! — {{siteName}}',
    roleTag: 'Campaign Approved',
    heroTitle: 'Kampanye Disetujui!',
    heroSubtitle: 'Materi kampanye Anda lolos moderasi dan siap ditayangkan.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Selamat! Kampanye <strong>{{campaignName}}</strong> telah disetujui oleh tim moderasi <strong>{{siteName}}</strong> dan kini mulai masuk ke jaringan distribusi iklan.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Model Harga', value: '{{pricingModel}}' },
      { label: 'Anggaran Total', value: '{{totalBudgetUsd}}' },
      { label: 'Waktu Disetujui', value: '{{approvedAt}}', highlight: true },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_rejected: {
    subject: 'Kampanye "{{campaignName}}" Ditolak — {{siteName}}',
    roleTag: 'Campaign Rejected',
    heroTitle: 'Kampanye Belum Dapat Disetujui',
    heroSubtitle: 'Perbaiki materi iklan sesuai catatan penolakan agar dapat diajukan kembali.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Mohon maaf, kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) ditolak oleh tim moderasi kami.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Waktu Keputusan', value: '{{rejectedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Alasan Penolakan Kampanye',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_started: {
    subject: 'Kampanye "{{campaignName}}" Mulai Berjalan & Tayang — {{siteName}}',
    roleTag: 'Campaign Live',
    heroTitle: 'Kampanye Anda Kini Aktif Tayang!',
    heroSubtitle: 'Iklan Anda mulai menerima impresi dan klik dari jaringan Publisher Shortlinku.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> resmi mulai berjalan. Pantau performa CTR, impresi, dan pengeluaran Anda secara langsung dari dashboard Advertiser.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Model & Bid', value: '{{pricingModel}} · {{bidRate}}' },
      { label: 'Mulai Berjalan', value: '{{startedAt}}', highlight: true },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_paused: {
    subject: 'Kampanye "{{campaignName}}" Dijeda — {{siteName}}',
    roleTag: 'Campaign Paused',
    heroTitle: 'Kampanye Iklan Dijeda',
    heroSubtitle: 'Penayangan iklan untuk kampanye ini dihentikan sementara.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) saat ini berstatus <strong>Dijeda (Paused)</strong>.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Anggaran Terpakai', value: '{{spentBudgetUsd}}' },
      { label: 'Waktu Dijeda', value: '{{pausedAt}}' },
    ],
    callout: {
      tone: 'warning',
      title: 'Keterangan Jeda',
      text: '{{pauseReason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_resumed: {
    subject: 'Kampanye "{{campaignName}}" Diaktifkan Kembali — {{siteName}}',
    roleTag: 'Campaign Resumed',
    heroTitle: 'Kampanye Kembali Aktif',
    heroSubtitle: 'Penayangan iklan Anda kembali dilanjutkan di jaringan {{siteName}}.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) telah diaktifkan kembali dan siap menjangkau audiens.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Sisa Anggaran Kampanye', value: '{{remainingBudgetUsd}}', highlight: true },
      { label: 'Waktu Diaktifkan', value: '{{resumedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_completed: {
    subject: 'Kampanye "{{campaignName}}" Selesai (Target Anggaran Tercapai) — {{siteName}}',
    roleTag: 'Campaign Completed',
    heroTitle: 'Kampanye Telah Selesai!',
    heroSubtitle: 'Seluruh alokasi anggaran kampanye ini telah selesai dijalankan.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) telah berstatus <strong>Selesai (Completed)</strong>. Berikut ringkasan hasil yang telah dicapai:',
    rows: [
      { label: 'Total Impresi', value: '{{impressions}}' },
      { label: 'Klik Valid & CTR', value: '{{validClicks}} ({{ctr}})' },
      { label: 'Total Pengeluaran', value: '{{spentBudgetUsd}}', highlight: true },
      { label: 'Waktu Selesai', value: '{{completedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_stopped: {
    subject: 'Kampanye "{{campaignName}}" Dihentikan — {{siteName}}',
    roleTag: 'Campaign Stopped',
    heroTitle: 'Kampanye Dihentikan',
    heroSubtitle: 'Penayangan kampanye iklan Anda telah dihentikan.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) telah dihentikan dari penayangan aktif.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Total Terpakai', value: '{{spentBudgetUsd}}' },
      { label: 'Waktu Dihentikan', value: '{{stoppedAt}}' },
    ],
    callout: {
      tone: 'warning',
      title: 'Keterangan',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_campaign_status_changed: {
    subject: 'Perubahan Status Kampanye "{{campaignName}}" ({{newStatus}}) — {{siteName}}',
    roleTag: 'Status Update',
    heroTitle: 'Status Kampanye Diperbarui',
    heroSubtitle: 'Terdapat perubahan status terbaru pada kampanye iklan Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Status kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) telah diperbarui oleh sistem/Admin.',
    rows: [
      { label: 'Status Sebelumnya', value: '{{previousStatus}}', mono: true },
      { label: 'Status Terbaru', value: '{{newStatus}}', highlight: true, mono: true },
      { label: 'Waktu Pembaruan', value: '{{updatedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Catatan Perubahan',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // ADVERTISER (30) — C. Pembayaran & Saldo (7)
  // =========================================================================
  adv_balance_added: {
    subject: 'Saldo Advertiser Bertambah +{{amountUsd}} — {{siteName}}',
    roleTag: 'Advertiser Balance',
    heroTitle: 'Saldo Iklan Berhasil Ditambahkan',
    heroSubtitle: 'Dana baru telah dikreditkan ke saldo Advertiser Anda dan siap digunakan.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Saldo periklanan Anda di <strong>{{siteName}}</strong> telah bertambah sebesar <strong>+{{amountUsd}}</strong>.',
    rows: [
      { label: 'Nominal Penambahan', value: '+{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Saldo Iklan Saat Ini', value: '{{newBalanceUsd}}' },
      { label: 'Sumber Kredit', value: '{{sourceDetail}}' },
      { label: 'Waktu Dikreditkan', value: '{{creditedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  advertiser_payment_proof: {
    subject: 'Pembayaran Invoice #{{invoiceId}} Berhasil (Lunas) — {{siteName}}',
    roleTag: 'Payment Receipt',
    heroTitle: 'Bukti Pembayaran Berhasil',
    heroSubtitle: 'Tagihan top-up saldo Advertiser Anda telah lunas dan diverifikasi.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Terima kasih! Pembayaran tagihan top-up saldo Advertiser Anda telah berhasil dikonfirmasi lunas dan saldo iklan telah langsung ditambahkan ke akun Anda.',
    rows: [
      { label: 'Nomor Invoice', value: '#{{invoiceId}}', mono: true },
      { label: 'Total Dibayar', value: '{{amountIdr}} (+{{amountUsd}})', highlight: true },
      { label: 'Metode & Channel', value: '{{method}} · {{channel}}' },
      { label: 'Referensi Pembayaran', value: '{{referenceCode}}', mono: true },
      { label: 'Saldo Iklan Kini', value: '{{newBalanceUsd}}' },
      { label: 'Tanggal Pelunasan', value: '{{paidAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{billingUrl}}',
  },
  adv_payment_failed: {
    subject: 'Pembayaran Invoice #{{invoiceId}} Gagal / Ditolak — {{siteName}}',
    roleTag: 'Payment Failed',
    heroTitle: 'Pembayaran Belum Berhasil',
    heroSubtitle: 'Transaksi top-up saldo Advertiser Anda gagal atau ditolak.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kami menginformasikan bahwa transaksi pembayaran untuk invoice <strong>#{{invoiceId}}</strong> tidak berhasil diselesaikan.',
    rows: [
      { label: 'Nomor Invoice', value: '#{{invoiceId}}', mono: true },
      { label: 'Nominal Tagihan', value: '{{amountIdr}} ({{amountUsd}})' },
      { label: 'Metode', value: '{{method}} · {{channel}}' },
      { label: 'Waktu Status', value: '{{failedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Keterangan Kegagalan',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{billingUrl}}',
  },
  adv_low_balance: {
    subject: 'Peringatan Saldo Iklan Hampir Habis ({{currentBalanceUsd}}) — {{siteName}}',
    roleTag: 'Low Balance Alert',
    heroTitle: 'Saldo Iklan Anda Hampir Habis',
    heroSubtitle: 'Segera isi ulang saldo agar penayangan kampanye iklan Anda tidak terhenti.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Saldo periklanan <strong>{{siteName}}</strong> Anda saat ini berada di bawah ambang batas peringatan yang Anda atur.',
    rows: [
      { label: 'Saldo Iklan Tersisa', value: '{{currentBalanceUsd}}', highlight: true },
      { label: 'Ambang Batas Peringatan', value: '{{thresholdUsd}}' },
    ],
    callout: {
      tone: 'warning',
      title: 'Hindari Jeda Kampanye Otomatis',
      text: 'Lakukan top-up saldo melalui menu Saldo & Invoice sebelum saldo mencapai $0.00.',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{billingUrl}}',
  },
  adv_insufficient_balance: {
    subject: 'Saldo Tidak Mencukupi — Kampanye "{{campaignName}}" Dijeda Otomatis — {{siteName}}',
    roleTag: 'Insufficient Balance',
    heroTitle: 'Saldo Iklan Tidak Mencukupi',
    heroSubtitle: 'Kampanye iklan Anda dijeda sementara karena saldo iklan tidak mencukupi.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Sistem secara otomatis menjeda kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}) karena saldo tunai dan kredit iklan Anda tidak cukup untuk membiayai tayangan/klik berikutnya.',
    rows: [
      { label: 'Kampanye Terdampak', value: '{{campaignName}}' },
      { label: 'Saldo Tersisa', value: '{{currentBalanceUsd}}', highlight: true },
      { label: 'Estimasi Biaya Dibutuhkan', value: '{{requiredAmountUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{billingUrl}}',
  },
  advertiser_invoice: {
    subject: 'Invoice Top-Up Saldo #{{invoiceId}} ({{amountIdr}}) — {{siteName}}',
    roleTag: 'Advertiser Invoice',
    heroTitle: 'Tagihan Transaksi Top-Up Saldo',
    heroSubtitle: 'Selesaikan pembayaran Anda sesuai instruksi tagihan di bawah ini.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Invoice top-up saldo iklan Advertiser Anda telah terbit. Silakan selesaikan pembayaran menggunakan rincian tagihan berikut:',
    rows: [
      { label: 'Nomor Invoice', value: '#{{invoiceId}}', mono: true },
      { label: 'Total Tagihan', value: '{{amountIdr}} ({{amountUsd}})', highlight: true },
      { label: 'Metode Pembayaran', value: '{{method}} · {{channel}}' },
      { label: 'Kode / Tautan Bayar', value: '{{paymentCode}}', mono: true },
      { label: 'Tanggal Terbit', value: '{{createdAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{billingUrl}}',
  },
  adv_promo_credit_confirmed: {
    subject: 'Konfirmasi Kredit Iklan +{{creditAmountUsd}} — {{siteName}}',
    roleTag: 'Ad Credit Confirmed',
    heroTitle: 'Kredit Iklan Berhasil Diterima!',
    heroSubtitle: 'Tambahan kredit iklan siap digunakan untuk mendanai kampanye Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Kredit iklan sebesar <strong>+{{creditAmountUsd}}</strong> telah dikonfirmasi dan dikreditkan ke saldo kredit akun Advertiser Anda.',
    rows: [
      { label: 'ID Transaksi Kredit', value: '#{{transactionId}}', mono: true },
      { label: 'Jumlah Kredit Iklan', value: '+{{creditAmountUsd}}', highlight: true },
      { label: 'Total Saldo Kredit Kini', value: '{{newPromoBalanceUsd}}' },
      { label: 'Keterangan', value: '{{note}}' },
      { label: 'Waktu Konfirmasi', value: '{{confirmedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // ADVERTISER (30) — D. Statistik & Laporan (6)
  // =========================================================================
  adv_campaign_performance_report: {
    subject: 'Laporan Performa Kampanye "{{campaignName}}" ({{periodLabel}}) — {{siteName}}',
    roleTag: 'Campaign Analytics',
    heroTitle: 'Laporan Performa Kampanye',
    heroSubtitle: 'Analisis impresi, klik valid, CTR, konversi, dan belanja kampanye Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Berikut ringkasan performa untuk kampanye <strong>{{campaignName}}</strong> pada periode <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Total Impresi', value: '{{impressions}}' },
      { label: 'Klik Valid & CTR', value: '{{validClicks}} ({{ctr}})', highlight: true },
      { label: 'Konversi Tercatat', value: '{{conversions}}' },
      { label: 'Total Pengeluaran', value: '{{spentBudgetUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_ad_clicks_report: {
    subject: 'Laporan Klik Iklan ({{validClicks}} Klik Valid) — {{siteName}}',
    roleTag: 'Click Report',
    heroTitle: 'Laporan Statistik Klik Iklan',
    heroSubtitle: 'Evaluasi kualitas trafik klik dan efisiensi biaya CPC kampanye Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Berikut statistik klik iklan Anda selama periode <strong>{{periodLabel}}</strong> (sudah disaring oleh Anti-Fraud):',
    rows: [
      { label: 'Klik Valid (Tertagih)', value: '{{validClicks}}', highlight: true },
      { label: 'Klik Invalid (Difilter Gratis)', value: '{{invalidClicks}}' },
      { label: 'CPC Rata-rata', value: '{{avgCpcUsd}}' },
      { label: 'Negara Teratas', value: '{{topCountry}}' },
      { label: 'Total Belanja Klik', value: '{{totalSpendUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_ad_impressions_report: {
    subject: 'Laporan Tayangan Iklan ({{impressions}} Impresi) — {{siteName}}',
    roleTag: 'Impression Report',
    heroTitle: 'Laporan Tayangan (Impresi) Iklan',
    heroSubtitle: 'Ringkasan jangkauan tayangan iklan di seluruh jaringan Publisher {{siteName}}.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Berikut laporan penayangan iklan Anda untuk periode <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Total Impresi / Valid', value: '{{impressions}} / {{validImpressions}}', highlight: true },
      { label: 'CPM Rata-rata', value: '{{avgCpmUsd}}' },
      { label: 'Penempatan Teratas', value: '{{topPlacement}}' },
      { label: 'Total Biaya Tayangan', value: '{{totalSpendUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_spend_summary: {
    subject: 'Ringkasan Pengeluaran Iklan ({{totalSpendUsd}}) — {{siteName}}',
    roleTag: 'Spend Summary',
    heroTitle: 'Ringkasan Pengeluaran Iklan',
    heroSubtitle: 'Rekap belanja kampanye serta sisa saldo iklan & kredit promo Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml:
      'Berikut laporan ringkas pengeluaran anggaran iklan Anda untuk periode <strong>{{periodLabel}}</strong>:',
    rows: [
      { label: 'Total Belanja Iklan', value: '{{totalSpendUsd}}', highlight: true },
      { label: 'Kampanye Aktif', value: '{{activeCampaignsCount}}' },
      { label: 'Sisa Saldo Tunai', value: '{{remainingBalanceUsd}}' },
      { label: 'Sisa Kredit Promo', value: '{{promoCreditUsd}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_promo_announcement: {
    subject: 'Promo Spesial Advertiser: {{promoTitle}} — {{siteName}}',
    roleTag: 'Advertiser Promo',
    heroTitle: '{{promoTitle}}',
    heroSubtitle: 'Penawaran terbatas untuk meningkatkan jangkauan kampanye iklan Anda.',
    greeting: 'Halo {{fullName}},',
    introHtml: '{{promoSummary}}',
    rows: [
      { label: 'Kode Promo', value: '{{promoCode}}', highlight: true, mono: true },
      { label: 'Berlaku Hingga', value: '{{validUntil}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  adv_new_features: {
    subject: 'Fitur Baru Advertiser: {{announcementTitle}} — {{siteName}}',
    roleTag: 'Advertiser Update',
    heroTitle: '{{announcementTitle}}',
    heroSubtitle: 'Tingkatkan ROAS kampanye Anda dengan pembaruan platform periklanan terbaru.',
    greeting: 'Halo {{fullName}},',
    introHtml: '{{announcementBody}}',
    callout: {
      tone: 'info',
      title: 'Pembaruan Utama Advertiser',
      text: '{{highlightPoints}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },

  // =========================================================================
  // ADMIN NOTIFICATIONS (12)
  // =========================================================================
  admin_new_publisher: {
    subject: '[Admin] Publisher Baru Mendaftar: {{targetName}} (@{{targetUsername}}) — {{siteName}}',
    roleTag: 'Admin Alert · User',
    heroTitle: 'Publisher Baru Mendaftar',
    heroSubtitle: 'Terdapat pendaftaran akun Publisher baru pada platform {{siteName}}.',
    greeting: 'Halo Admin {{siteName}},',
    introHtml:
      'Pengguna baru telah mendaftar sebagai <strong>Publisher</strong>. Berikut rincian akun yang terdaftar:',
    rows: [
      { label: 'Nama Lengkap', value: '{{targetName}}' },
      { label: 'Username', value: '@{{targetUsername}}', mono: true },
      { label: 'Email', value: '{{targetEmail}}' },
      { label: 'Negara', value: '{{country}}' },
      { label: 'Status Akun', value: '{{accountStatus}}', highlight: true },
      { label: 'Waktu Daftar', value: '{{registeredAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_new_advertiser: {
    subject: '[Admin] Advertiser Baru Mendaftar: {{targetName}} (@{{targetUsername}}) — {{siteName}}',
    roleTag: 'Admin Alert · User',
    heroTitle: 'Advertiser Baru Mendaftar',
    heroSubtitle: 'Terdapat akun pengiklan baru yang baru saja bergabung di {{siteName}}.',
    greeting: 'Halo Admin {{siteName}},',
    introHtml:
      'Pengguna baru telah mendaftar dengan role <strong>Advertiser</strong>:',
    rows: [
      { label: 'Nama Lengkap', value: '{{targetName}}' },
      { label: 'Username', value: '@{{targetUsername}}', mono: true },
      { label: 'Email', value: '{{targetEmail}}' },
      { label: 'Negara', value: '{{country}}' },
      { label: 'Status Akun', value: '{{accountStatus}}', highlight: true },
      { label: 'Waktu Daftar', value: '{{registeredAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_new_withdraw_request: {
    subject: '[Admin] Permintaan Withdraw Baru #{{withdrawalId}} ({{amountIdr}}) — {{siteName}}',
    roleTag: 'Admin Alert · Finance',
    heroTitle: 'Permintaan Withdraw Baru Masuk',
    heroSubtitle: 'Publisher mengajukan penarikan saldo dan menunggu antrean peninjauan.',
    greeting: 'Halo Tim Keuangan / Admin,',
    introHtml:
      'Permintaan withdraw baru telah diajukan oleh Publisher <strong>{{publisherName}}</strong> ({{publisherEmail}}):',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal', value: '{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Metode', value: '{{method}}' },
      { label: 'Rekening Tujuan', value: '{{accountName}} ({{accountNumber}})' },
      { label: 'Waktu Pengajuan', value: '{{requestedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_withdraw_approval_needed: {
    subject: '[Admin] Withdraw #{{withdrawalId}} Membutuhkan Persetujuan ({{amountIdr}}) — {{siteName}}',
    roleTag: 'Admin · Action Needed',
    heroTitle: 'Withdraw Membutuhkan Persetujuan Admin',
    heroSubtitle: 'Verifikasi manual diperlukan sebelum pencairan dana dapat dilanjutkan.',
    greeting: 'Halo Admin,',
    introHtml:
      'Permintaan penarikan dana <strong>#{{withdrawalId}}</strong> dari <strong>{{publisherName}}</strong> membutuhkan peninjauan &amp; persetujuan Admin segera.',
    rows: [
      { label: 'ID Penarikan', value: '#{{withdrawalId}}', mono: true },
      { label: 'Nominal Penarikan', value: '{{amountUsd}} ({{amountIdr}})', highlight: true },
      { label: 'Status KYC Publisher', value: '{{kycStatus}}' },
      { label: 'Waktu Diajukan', value: '{{requestedAt}}' },
    ],
    callout: {
      tone: 'warning',
      title: 'Alasan Prioritas Review',
      text: '{{priorityReason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_new_advertiser_payment: {
    subject: '[Admin] Pembayaran Advertiser Baru #{{invoiceId}} ({{amountIdr}}) — {{siteName}}',
    roleTag: 'Admin Alert · Billing',
    heroTitle: 'Pembayaran Advertiser Baru Masuk',
    heroSubtitle: 'Terdapat konfirmasi pembayaran atau transaksi gateway dari Advertiser.',
    greeting: 'Halo Admin Keuangan,',
    introHtml:
      'Transaksi top-up saldo Advertiser baru tercatat atas nama <strong>{{advertiserName}}</strong> ({{advertiserEmail}}):',
    rows: [
      { label: 'Nomor Invoice', value: '#{{invoiceId}}', mono: true },
      { label: 'Nominal', value: '{{amountIdr}} ({{amountUsd}})', highlight: true },
      { label: 'Metode & Channel', value: '{{method}} · {{channel}}' },
      { label: 'Referensi', value: '{{referenceCode}}', mono: true },
      { label: 'Status', value: '{{paymentStatus}}' },
      { label: 'Waktu', value: '{{paidAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_campaign_pending: {
    subject: '[Admin] Kampanye Baru "{{campaignName}}" Menunggu Persetujuan — {{siteName}}',
    roleTag: 'Admin · Ad Moderation',
    heroTitle: 'Kampanye Baru Menunggu Review',
    heroSubtitle: 'Advertiser mengajukan kampanye iklan baru untuk ditinjau Admin.',
    greeting: 'Halo Tim Moderasi Admin,',
    introHtml:
      'Kampanye iklan baru dari <strong>{{advertiserName}}</strong> ({{advertiserEmail}}) memerlukan peninjauan materi dan URL tujuan sebelum dapat tayang.',
    rows: [
      { label: 'ID Kampanye', value: '{{campaignId}}', mono: true },
      { label: 'Nama Kampanye', value: '{{campaignName}}', highlight: true },
      { label: 'Model & Anggaran', value: '{{pricingModel}} · {{totalBudgetUsd}}' },
      { label: 'URL Tujuan', value: '{{destinationUrl}}' },
      { label: 'Waktu Diajukan', value: '{{submittedAt}}' },
    ],
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_campaign_reported: {
    subject: '[Admin] Kampanye Dilaporkan: {{campaignName}} (#{{reportId}}) — {{siteName}}',
    roleTag: 'Admin · Ad Report',
    heroTitle: 'Laporan Kampanye Iklan Masuk',
    heroSubtitle: 'Pengunjung atau pengguna melaporkan konten iklan yang perlu ditinjau.',
    greeting: 'Halo Admin Moderasi,',
    introHtml:
      'Sebuah laporan penyalahgunaan iklan telah diterima untuk kampanye <strong>{{campaignName}}</strong> (#{{campaignId}}).',
    rows: [
      { label: 'ID Laporan', value: '#{{reportId}}', mono: true },
      { label: 'Kategori Laporan', value: '{{reportCategory}}', highlight: true },
      { label: 'Pelapor', value: '{{reporterInfo}}' },
      { label: 'Waktu Lapor', value: '{{reportedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Isi Laporan',
      text: '{{reportReason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_user_report: {
    subject: '[Admin] Pengguna Mengirim Laporan / Tiket #{{ticketId}} — {{siteName}}',
    roleTag: 'Admin · Support',
    heroTitle: 'Laporan / Pesan Pengguna Baru',
    heroSubtitle: 'Pengguna mengirim pesan bantuan atau laporan melalui form kontak/support.',
    greeting: 'Halo Tim Support & Admin,',
    introHtml:
      'Pesan atau tiket dukungan baru telah diterima dari <strong>{{senderName}}</strong> ({{senderEmail}}):',
    rows: [
      { label: 'ID Tiket / Pesan', value: '#{{ticketId}}', mono: true },
      { label: 'Kategori', value: '{{category}}' },
      { label: 'Subjek', value: '{{subject}}', highlight: true },
      { label: 'Waktu Masuk', value: '{{submittedAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Ringkasan Pesan',
      text: '{{messageSummary}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_suspicious_account: {
    subject: '[Admin] Aktivitas Akun Mencurigakan (@{{targetUsername}}) — {{siteName}}',
    roleTag: 'Admin · Anti-Fraud',
    heroTitle: 'Aktivitas Akun Mencurigakan Terdeteksi',
    heroSubtitle: 'Sistem Anti-Fraud menandai akun yang berpotensi melanggar kebijakan trafik.',
    greeting: 'Halo Admin Keamanan,',
    introHtml:
      'Sistem mendeteksi anomali aktivitas pada akun <strong>{{targetName}}</strong> (@{{targetUsername}} · UID: {{targetUid}}).',
    rows: [
      { label: 'Tingkat Risiko', value: '{{severity}}', highlight: true },
      { label: 'Alamat IP', value: '{{ipMasked}}', mono: true },
      { label: 'Waktu Deteksi', value: '{{detectedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Indikasi Pelanggaran',
      text: '{{reason}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_email_delivery_failed: {
    subject: '[Admin] Kegagalan Pengiriman Email SMTP ({{failedTemplateKey}}) — {{siteName}}',
    roleTag: 'Admin · SMTP Alert',
    heroTitle: 'Kegagalan Pengiriman Email SMTP',
    heroSubtitle: 'Pengiriman email otomatis gagal meskipun telah dilakukan percobaan ulang.',
    greeting: 'Halo Admin Teknis,',
    introHtml:
      'Sistem antrean email <strong>{{siteName}}</strong> melaporkan kegagalan pengiriman email keluar:',
    rows: [
      { label: 'Template Key', value: '{{failedTemplateKey}}', mono: true },
      { label: 'Penerima', value: '{{failedRecipient}}' },
      { label: 'Host SMTP', value: '{{smtpHost}}', mono: true },
      { label: 'Waktu Gagal', value: '{{failedAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Detail Error SMTP',
      text: '{{errorDetail}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_system_error: {
    subject: '[Admin] Alert Kesalahan Sistem ({{errorModule}}) — {{siteName}}',
    roleTag: 'Admin · System Error',
    heroTitle: 'Kesalahan Sistem Terdeteksi',
    heroSubtitle: 'Terjadi pengecualian kritis yang memerlukan pemeriksaan Admin teknis.',
    greeting: 'Halo Super Admin,',
    introHtml:
      'Komponen server <strong>{{errorModule}}</strong> mencatat kesalahan sistem pada platform {{siteName}}.',
    rows: [
      { label: 'Modul / Layanan', value: '{{errorModule}}' },
      { label: 'Kode Error', value: '{{errorCode}}', mono: true, highlight: true },
      { label: 'Waktu Kejadian', value: '{{occurredAt}}' },
    ],
    callout: {
      tone: 'danger',
      title: 'Pesan Kesalahan',
      text: '{{errorMessage}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
  admin_important_activity: {
    subject: '[Admin] Aktivitas Penting Website: {{activityTitle}} — {{siteName}}',
    roleTag: 'Admin · Audit Alert',
    heroTitle: '{{activityTitle}}',
    heroSubtitle: 'Pemberitahuan otomatis aktivitas operasional penting pada website {{siteName}}.',
    greeting: 'Halo Admin,',
    introHtml:
      'Catatan aktivitas penting berikut baru saja terjadi di sistem <strong>{{siteName}}</strong>:',
    rows: [
      { label: 'Aktivitas', value: '{{activityTitle}}', highlight: true },
      { label: 'Dilakukan Oleh', value: '{{actorInfo}}' },
      { label: 'Waktu', value: '{{occurredAt}}' },
    ],
    callout: {
      tone: 'info',
      title: 'Rincian Aktivitas',
      text: '{{activityDetail}}',
    },
    ctaText: '{{ctaText}}',
    ctaUrl: '{{ctaUrl}}',
  },
};

function cleanEmailBaseUrl(baseUrl?: string): string {
  const raw = String(baseUrl || '').trim();
  if (!raw || raw === 'MY_APP_URL' || !/^https?:\/\//i.test(raw)) {
    return 'https://shortlinku.app';
  }
  return raw.replace(/\/+$/, '');
}

export function upgradeEmailTemplateImgHtml(html: string): string {
  let out = String(html || '');
  // Upgrade old dark header (#0f172a) to unified GlobalEmailHeader white brand bar
  const oldDarkHeaderRegex =
    /<!--\s*Header Brand Resmi Shortlinku\s*-->\s*<tr>\s*<td style="background-color:#0f172a;padding:16px 24px;border-bottom:1px solid #1e293b;">[\s\S]*?<span style="[^"]*">([\s\S]*?)<\/span>\s*<\/td>\s*<\/tr>\s*<\/table>\s*<\/td>\s*<\/tr>/i;
  if (oldDarkHeaderRegex.test(out)) {
    out = out.replace(oldDarkHeaderRegex, (_m, roleTagText) =>
      buildGlobalEmailHeaderHtml(String(roleTagText || 'Official Notification').trim())
    );
  }
  out = out.replace(
    'style="display:inline-block;vertical-align:middle;width:34px;height:34px;border-radius:8px;border:0;object-fit:cover;"',
    'style="display:inline-block;vertical-align:middle;max-height:36px;width:auto;max-width:140px;height:auto;border-radius:8px;border:0;outline:none;text-decoration:none;"'
  );
  out = out.replace(
    'width="34" height="34" style="display:inline-block;vertical-align:middle;width:34px;height:34px;border-radius:8px;border:0;outline:none;text-decoration:none;"',
    'style="display:inline-block;vertical-align:middle;max-height:36px;width:auto;max-width:140px;height:auto;border-radius:8px;border:0;outline:none;text-decoration:none;"'
  );
  out = out.replace(
    'width="168" style="display:block;width:168px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;"',
    'border="0" style="display:block;max-height:42px;width:auto;max-width:180px;height:auto;border:0;outline:none;text-decoration:none;"'
  );
  // Restore clean header logo img without white-box container wrapper
  out = out.replace(
    /<span\b[^>]*data-logo-light-box="1"[^>]*>\s*(<img\b[^>]*>)\s*<\/span>/gi,
    '$1'
  );
  out = out.replace(
    /height="38"\s+border="0"\s+style="display:block;height:38px;width:auto;max-width:176px;border:0;outline:none;text-decoration:none;"/gi,
    'border="0" style="display:block;max-height:42px;width:auto;max-width:180px;height:auto;border:0;outline:none;text-decoration:none;"'
  );
  out = out.replace(
    'style="display:block;width:100%;max-width:600px;height:auto;max-height:210px;object-fit:cover;border:0;"',
    'style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;"'
  );
  // Ensure global brand header and hero banner sections always bind dynamically to {{logoUrl}} and {{bannerUrl}}
  out = out.replace(
    /(<td[^>]*data-(?:global-brand-header|welcome-brand-header)="1"[^>]*>[\s\S]*?<img\b[^>]*\bsrc=")[^"]*(")/i,
    '$1{{logoUrl}}$2'
  );
  out = out.replace(
    /(<td[^>]*data-global-hero-banner="1"[^>]*>[\s\S]*?<img\b[^>]*\bsrc=")[^"]*(")/i,
    '$1{{bannerUrl}}$2'
  );
  return out;
}

export function upgradeSecurityEmailTemplateHtml(key: EmailTemplateType, html: string): string {
  let out = upgradeEmailTemplateImgHtml(html);
  if (key === 'password_reset' || key === 'adv_password_reset') {
    out = out.replace(/href="\{\{\s*resetUrl\s*\}\}"/g, 'href="{{ctaUrl}}"');
    out = out.replace(
      'Silakan ikuti tautan pemulihan kata sandi di kotak masuk Anda atau buka halaman keamanan akun melalui tombol di bawah.',
      'Klik tombol di bawah ini untuk langsung menuju halaman Buat Kata Sandi Baru (tautan unik berlaku 60 menit dan hanya dapat digunakan satu kali).'
    );
    out = out.replace(
      'Gunakan tautan reset di kotak masuk Anda atau masuk ke halaman keamanan melalui tombol di bawah.',
      'Klik tombol di bawah ini untuk langsung menuju halaman Buat Kata Sandi Baru (tautan unik berlaku 60 menit dan hanya dapat digunakan satu kali).'
    );
  }
  if (key === 'pub_password_changed' || key === 'adv_password_changed') {
    out = out.replace(/href="\{\{\s*securityUrl\s*\}\}"/g, 'href="{{ctaUrl}}"');
    out = out.replace(
      'Jika Anda tidak melakukan perubahan kata sandi ini, segera cabut seluruh sesi aktif dan hubungi tim support.',
      'Email ini hanya bersifat pemberitahuan keamanan dan tidak berisi tautan ubah kata sandi. Jika Anda tidak merasa melakukan perubahan kata sandi ini, segera hubungi tim dukungan Shortlinku.'
    );
    out = out.replace(
      'Jika perubahan ini bukan dilakukan oleh Anda, segera pulihkan akses akun atau hubungi tim support.',
      'Email ini hanya bersifat pemberitahuan keamanan dan tidak berisi tautan ubah kata sandi. Jika Anda tidak merasa melakukan perubahan kata sandi ini, segera hubungi tim dukungan Shortlinku.'
    );
  }
  return out;
}

export function createDefaultEmailTemplates(
  baseUrl = 'https://shortlinku.app',
  globalBranding?: { logoUrl?: string; bannerUrl?: string; footerText?: string; applyGlobally?: boolean }
): AdminEmailTemplatesConfig {
  const cleanBase = cleanEmailBaseUrl(baseUrl);
  const now = new Date().toISOString();
  const result = {} as AdminEmailTemplatesConfig;
  const useGlobal = globalBranding?.applyGlobally !== false;
  const sharedFooter =
    (useGlobal && globalBranding?.footerText) ||
    '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital';

  for (const meta of EMAIL_TEMPLATE_META_LIST) {
    const spec = TEMPLATE_SPECS[meta.key];
    const defaultCtaUrl = isPasswordResetTemplateKey(meta.key)
      ? getDefaultPasswordResetCtaUrl(cleanBase)
      : `${cleanBase}${meta.defaultCtaPath}`;
    const designConfig: EmailTemplateDesignConfig = {
      // Kosongkan URL per-template agar otomatis mengikuti URL Logo & Banner Global (SSOT)
      logoUrl: '',
      bannerUrl: '',
      showBanner: true,
      primaryColor: meta.primaryColor,
      ctaText: spec.ctaText === '{{ctaText}}' || !spec.ctaText ? meta.defaultCtaText : spec.ctaText,
      ctaUrl: defaultCtaUrl,
      footerText: sharedFooter,
    };
    result[meta.key] = {
      subject: spec.subject,
      html: buildShortlinkuEmailHtml({
        templateKey: meta.key,
        roleTag: spec.roleTag,
        heroTitle: spec.heroTitle,
        heroSubtitle: spec.heroSubtitle,
        greeting: spec.greeting,
        introHtml: spec.introHtml,
        rows: spec.rows,
        bullets: spec.bullets,
        highlightTitle: spec.highlightTitle,
        callout: spec.callout,
        ctaText: spec.ctaText || '{{ctaText}}',
        ctaUrl: spec.ctaUrl || '{{ctaUrl}}',
        secondaryNote: spec.secondaryNote,
        isPromotional: Boolean(meta.isPromotional),
      }),
      enabled: true,
      designConfig,
      updatedAt: now,
    };
  }

  return result;
}

export const DEFAULT_EMAIL_TEMPLATES: AdminEmailTemplatesConfig = createDefaultEmailTemplates();

export function isV2ShortlinkuTemplateHtml(html?: string): boolean {
  const s = String(html || '');
  return s.includes('data-shortlinku-template-v2="1"') || s.includes('data-shortlinku-custom="1"');
}

export function getTemplateDefaultDesign(
  key: EmailTemplateType,
  baseUrl: string,
  globalBranding?: { logoUrl?: string; bannerUrl?: string; footerText?: string; applyGlobally?: boolean }
): Required<EmailTemplateDesignConfig> {
  const meta = EMAIL_TEMPLATE_META_MAP[key];
  const cleanBase = cleanEmailBaseUrl(baseUrl).replace(/\/email-assets$/i, '');
  const useGlobal = globalBranding?.applyGlobally !== false;
  return {
    logoUrl:
      (useGlobal && globalBranding?.logoUrl) ||
      `${cleanBase}/email-assets/${EMAIL_WELCOME_LOGO_FILE}`,
    bannerUrl:
      (useGlobal && globalBranding?.bannerUrl) ||
      `${cleanBase}/email-assets/${EMAIL_GLOBAL_BANNER_FILE}`,
    showBanner: true,
    primaryColor: meta.primaryColor,
    accentColor: meta.primaryColor,
    ctaText: meta.defaultCtaText,
    ctaUrl: isPasswordResetTemplateKey(key)
      ? getDefaultPasswordResetCtaUrl(cleanBase)
      : `${cleanBase}${meta.defaultCtaPath}`,
    footerText:
      (useGlobal && globalBranding?.footerText) ||
      '© {{year}} {{siteName}} · Platform Shortlink & Jaringan Iklan Digital',
  };
}

export { EMAIL_TEMPLATE_KEYS, EMAIL_TEMPLATE_META_LIST, EMAIL_TEMPLATE_META_MAP };
