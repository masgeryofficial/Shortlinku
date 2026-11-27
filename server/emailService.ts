import nodemailer from 'nodemailer';

export type SmtpSecurityMode = 'ssl' | 'tls' | 'none';
export type SmtpActiveMode = 'custom_hosting' | 'custom_env' | 'auto_ethereal';
export type EmailDeliveryStatus = 'sent' | 'smtp_not_configured' | 'failed';

export interface AutoSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  security?: SmtpSecurityMode;
  user: string;
  pass: string;
  from: string;
  provisionedAt: string;
}

export interface AdminSmtpConfig {
  mode: 'auto' | 'custom';
  host: string;
  port: number;
  secure: boolean;
  security?: SmtpSecurityMode;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  updatedAt?: string;
}

export interface ResolvedSmtpTransportConfig {
  host: string;
  port: number;
  secure: boolean;
  security: SmtpSecurityMode;
  user: string;
  pass: string;
  from: string;
  mode: SmtpActiveMode;
}

export interface EmailSendResult {
  status: EmailDeliveryStatus;
  detail: string;
  previewUrl?: string;
  messageId?: string;
  smtpMode?: SmtpActiveMode;
}

export type EmailTemplateType =
  | 'welcome'
  | 'password_reset'
  | 'account_suspension'
  | 'publisher_payout_proof'
  | 'password_email_change'
  | 'advertiser_invoice'
  | 'advertiser_payment_proof'
  | 'suspicious_device'
  | 'suspicious_login';

export interface EmailTemplateConfig {
  subject: string;
  html: string;
  updatedAt?: string;
}

export type AdminEmailTemplatesConfig = Record<EmailTemplateType, EmailTemplateConfig>;

export interface EmailAttemptLogInput {
  templateType?: string;
  recipient: string;
  subject: string;
  status: 'success' | 'failed';
  detail: string;
  smtpMode?: SmtpActiveMode | 'none';
  messageId?: string;
  previewUrl?: string;
  timestamp: string;
}

export const DEFAULT_EMAIL_TEMPLATES: AdminEmailTemplatesConfig = {
  welcome: {
    subject: 'Selamat Datang di {{siteName}} — Akun Publisher Anda Telah Siap!',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 12px rgba(15,23,42,0.05);">
  <!-- Header with Brand Logo -->
  <div style="background: #0f172a; color: #ffffff; padding: 22px 28px; border-bottom: 1px solid #1e293b;">
    <table role="presentation" style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="vertical-align: middle;">
          <span style="display: inline-block; width: 34px; height: 34px; line-height: 34px; text-align: center; border-radius: 9px; background: linear-gradient(135deg, #2563eb, #7c3aed); color: #ffffff; font-weight: 800; font-size: 16px;">S</span>
          <span style="display: inline-block; vertical-align: middle; margin-left: 10px; color: #ffffff; font-weight: 800; font-size: 17px; letter-spacing: 0.05em;">{{siteName}}</span>
        </td>
        <td style="vertical-align: middle; text-align: right;">
          <span style="font-size: 11px; color: #93c5fd; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;">Publisher Network</span>
        </td>
      </tr>
    </table>
  </div>

  <!-- Hero Banner Section -->
  <div style="background: linear-gradient(135deg, #1e40af 0%, #2563eb 50%, #7c3aed 100%); color: #ffffff; padding: 36px 28px; text-align: center;">
    <div style="font-size: 36px; margin-bottom: 12px;">🚀</div>
    <h1 style="margin: 0 0 10px; font-size: 22px; font-weight: 800; letter-spacing: -0.02em;">Selamat Datang di {{siteName}}!</h1>
    <p style="margin: 0; font-size: 14px; color: #bfdbfe; max-width: 440px; margin-left: auto; margin-right: auto; line-height: 1.5;">
      Platform monetisasi link dan lalu lintas web terdepan dengan tarif CPM tertinggi &amp; pencairan tercepat.
    </p>
  </div>

  <!-- Main Content -->
  <div style="padding: 32px 28px; background: #ffffff; line-height: 1.6; font-size: 14px; color: #334155;">
    <p style="margin: 0 0 14px; font-size: 15px; color: #0f172a;">
      Halo <strong>{{fullName}}</strong> (@{{username}}),
    </p>
    <p style="margin: 0 0 18px;">
      Terima kasih telah bergabung dengan <strong>{{siteName}}</strong> sebagai <strong>Publisher</strong>. Akun Anda dengan email <strong>{{email}}</strong> telah aktif sepenuhnya dan siap menghasilkan pendapatan setiap hari.
    </p>

    <!-- Info Card / Benefits Box -->
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin-bottom: 24px;">
      <h3 style="margin: 0 0 12px; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #1e40af;">
        Keuntungan Eksklusif Publisher {{siteName}}
      </h3>
      <table role="presentation" style="width: 100%; border-collapse: collapse; font-size: 13px; color: #475569;">
        <tr>
          <td style="padding: 6px 0; vertical-align: top; width: 24px; color: #2563eb; font-weight: 700;">✓</td>
          <td style="padding: 6px 0; vertical-align: top;"><strong>Tarif CPM Kompetitif:</strong> Pendapatan maksimal dari setiap kunjungan trafik global.</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; vertical-align: top; width: 24px; color: #2563eb; font-weight: 700;">✓</td>
          <td style="padding: 6px 0; vertical-align: top;"><strong>Statistik Real-Time:</strong> Laporan klik, impresi, dan analitik performa link akurat.</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; vertical-align: top; width: 24px; color: #2563eb; font-weight: 700;">✓</td>
          <td style="padding: 6px 0; vertical-align: top;"><strong>Pencairan Cepat:</strong> Penarikan dana mudah melalui Bank Transfer, e-Wallet, atau Crypto.</td>
        </tr>
      </table>
    </div>

    <!-- CTA Button -->
    <div style="margin: 28px 0; text-align: center;">
      <a href="{{loginUrl}}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 13px 30px; border-radius: 9px; box-shadow: 0 4px 10px rgba(37,99,235,0.25);">
        Buka Dashboard Publisher
      </a>
    </div>

    <p style="margin: 0; font-size: 13px; color: #64748b; text-align: center;">
      Butuh bantuan atau panduan? Hubungi tim support kami di <a href="mailto:{{contactEmail}}" style="color: #2563eb; text-decoration: underline;">{{contactEmail}}</a>.
    </p>
  </div>

  <!-- Footer -->
  <div style="padding: 20px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; line-height: 1.5;">
    <p style="margin: 0 0 8px; font-weight: 600; color: #0f172a;">© {{siteName}} · All rights reserved.</p>
    <p style="margin: 0;">
      <a href="{{siteName}}/pusat-bantuan" style="color: #2563eb; text-decoration: none; margin: 0 8px;">Pusat Bantuan</a> ·
      <a href="{{siteName}}/privacy" style="color: #2563eb; text-decoration: none; margin: 0 8px;">Kebijakan Privasi</a> ·
      <a href="{{siteName}}/terms" style="color: #2563eb; text-decoration: none; margin: 0 8px;">Syarat &amp; Ketentuan</a>
    </p>
    <p style="margin: 10px 0 0; font-size: 11px; color: #94a3b8;">
      Email ini dikirim otomatis oleh sistem notifikasi {{siteName}}. Jangan membalas email ini secara langsung.
    </p>
  </div>
</div>`,
  },
  password_reset: {
    subject: 'Pemberitahuan Reset Kata Sandi — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #1e3a8a; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #bfdbfe;">{{siteName}} Account Security</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Permintaan Reset Kata Sandi</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong>,</p>
    <p style="margin: 0 0 14px;">
      Kami menerima permintaan untuk mengatur ulang kata sandi akun <strong>{{siteName}}</strong> yang terdaftar dengan email <strong>{{email}}</strong> pada {{requestedAt}}.
    </p>
    <p style="margin: 0 0 16px;">
      Silakan periksa tautan pemulihan kata sandi di kotak masuk Anda atau klik tombol di bawah ini untuk masuk kembali ke akun Anda setelah memperbarui kata sandi:
    </p>
    <div style="margin: 22px 0; text-align: center;">
      <a href="{{resetUrl}}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 8px;">
        Buka Halaman Login &amp; Keamanan
      </a>
    </div>
    <p style="margin: 0; padding: 12px; background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; font-size: 12px; color: #92400e;">
      Jika Anda tidak merasa meminta reset kata sandi, segera amankan akun Anda dan hubungi {{contactEmail}}.
    </p>
  </div>
  <div style="padding: 14px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
    Notifikasi keamanan otomatis dari {{siteName}}.
  </div>
</div>`,
  },
  account_suspension: {
    subject: 'Pemberitahuan Penangguhan Akun ({{suspendDays}} Hari) — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #991b1b; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #fecaca;">{{siteName}} Moderation Alert</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Akun Anda Ditangguhkan Sementara</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 14px;">
      Akses akun <strong>{{siteName}}</strong> Anda (<strong>{{email}}</strong>) saat ini ditangguhkan (<em>suspend</em>) selama <strong>{{suspendDays}} hari</strong> hingga <strong>{{suspendedUntil}}</strong>.
    </p>
    <div style="margin: 0 0 16px; padding: 12px 14px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; font-size: 13px; color: #7f1d1d;">
      <strong>Alasan Penangguhan:</strong><br/>{{reason}}
    </div>
    <p style="margin: 0; font-size: 13px; color: #475569;">
      Selama masa penangguhan, Anda tidak dapat masuk ke dashboard. Akun akan otomatis aktif kembali setelah masa suspend berakhir, atau Anda dapat menghubungi tim dukungan di <strong>{{contactEmail}}</strong>.
    </p>
  </div>
  <div style="padding: 14px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
    Pemberitahuan moderasi resmi dari {{siteName}}.
  </div>
</div>`,
  },
  publisher_payout_proof: {
    subject: 'Bukti Pembayaran Publisher (#{{withdrawalId}}) — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #065f46; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #a7f3d0;">{{siteName}} Publisher Payout</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Bukti Pembayaran Penarikan Dana</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 16px;">
      Penarikan dana Publisher Anda telah berhasil <strong>dibayarkan</strong>. Berikut rincian bukti pembayaran resmi Anda:
    </p>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">ID Penarikan</td><td style="padding: 9px 12px; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px solid #e2e8f0;">{{withdrawalId}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Nominal Pencairan</td><td style="padding: 9px 12px; font-weight: 700; color: #059669; text-align: right; border-bottom: 1px solid #e2e8f0;">{{amountUsd}} ({{amountIdr}})</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Metode &amp; Rekening</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{method}} · {{accountName}} ({{accountNumber}})</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Tanggal Dibayar</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{paidAt}}</td></tr>
    </table>
    <p style="margin: 0 0 12px; padding: 10px 12px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; font-size: 12px; color: #065f46;">
      <strong>Catatan Admin:</strong> {{adminNote}}<br/>
      <strong>Referensi Bukti:</strong> {{receiptUrl}}
    </p>
    <p style="margin: 0; font-size: 12px; color: #64748b;">
      Pertanyaan terkait pencairan dapat dikirim ke <strong>{{contactEmail}}</strong>.
    </p>
  </div>
  <div style="padding: 14px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
    Bukti transaksi otomatis dari layanan keuangan {{siteName}}.
  </div>
</div>`,
  },
  password_email_change: {
    subject: 'Pemberitahuan Perubahan {{changeType}} Akun — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #1e3a8a; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #bfdbfe;">{{siteName}} Security Notice</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Perubahan {{changeType}} Akun Anda</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 14px;">
      Kami mencatat adanya pembaruan <strong>{{changeType}}</strong> pada akun <strong>{{siteName}}</strong> Anda ({{email}}).
    </p>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Jenis Perubahan</td><td style="padding: 9px 12px; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">{{changeType}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Email Terkait</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{newEmail}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Perangkat &amp; IP</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{deviceInfo}} ({{ipMasked}})</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Waktu Perubahan</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{changedAt}}</td></tr>
    </table>
    <div style="margin: 18px 0; text-align: center;">
      <a href="{{securityUrl}}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Periksa Keamanan Akun</a>
    </div>
    <p style="margin: 0; padding: 11px 12px; background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; font-size: 12px; color: #92400e;">
      Jika Anda tidak melakukan perubahan ini, segera pulihkan akun Anda atau hubungi <strong>{{contactEmail}}</strong>.
    </p>
  </div>
</div>`,
  },
  advertiser_invoice: {
    subject: 'Tagihan Pembayaran Advertiser (#{{invoiceId}}) — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #0f172a; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #93c5fd;">{{siteName}} Advertiser Billing</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Tagihan Pembayaran Top-Up Saldo</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong>,</p>
    <p style="margin: 0 0 14px;">
      Invoice top-up saldo Advertiser Anda telah berhasil dibuat. Silakan selesaikan pembayaran sesuai rincian tagihan berikut:
    </p>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Nomor Invoice</td><td style="padding: 9px 12px; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px solid #e2e8f0;">{{invoiceId}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Jumlah Tagihan</td><td style="padding: 9px 12px; font-weight: 700; color: #1d4ed8; text-align: right; border-bottom: 1px solid #e2e8f0;">{{amountIdr}} ({{amountUsd}})</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Metode Pembayaran</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{method}} · {{channel}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Kode / Tautan Bayar</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; word-break: break-all; border-bottom: 1px solid #e2e8f0;">{{paymentCode}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Tanggal Terbit</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{createdAt}}</td></tr>
    </table>
    <div style="margin: 18px 0; text-align: center;">
      <a href="{{billingUrl}}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Buka Saldo &amp; Invoice</a>
    </div>
    <p style="margin: 0; font-size: 12px; color: #64748b;">Hubungi {{contactEmail}} jika membutuhkan bantuan pembayaran.</p>
  </div>
</div>`,
  },
  advertiser_payment_proof: {
    subject: 'Bukti Pembayaran Tagihan Advertiser (#{{invoiceId}}) — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #065f46; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #a7f3d0;">{{siteName}} Payment Receipt</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Bukti Tagihan Pembayaran Lunas</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong>,</p>
    <p style="margin: 0 0 14px;">
      Terima kasih! Pembayaran tagihan Advertiser Anda telah berhasil dikonfirmasi dan saldo iklan telah dikreditkan ke akun Anda.
    </p>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Nomor Invoice</td><td style="padding: 9px 12px; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px solid #e2e8f0;">{{invoiceId}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Total Dibayar</td><td style="padding: 9px 12px; font-weight: 700; color: #059669; text-align: right; border-bottom: 1px solid #e2e8f0;">{{amountIdr}} (+{{amountUsd}})</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Metode &amp; Referensi</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{method}} ({{channel}}) · {{referenceCode}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Saldo Iklan Saat Ini</td><td style="padding: 9px 12px; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">{{newBalanceUsd}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Tanggal Pelunasan</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{paidAt}}</td></tr>
    </table>
    <div style="margin: 18px 0; text-align: center;">
      <a href="{{billingUrl}}" style="display: inline-block; background: #059669; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Lihat Riwayat Invoice</a>
    </div>
    <p style="margin: 0; font-size: 12px; color: #64748b;">Bukti pembayaran resmi dari {{siteName}} ({{contactEmail}}).</p>
  </div>
</div>`,
  },
  suspicious_device: {
    subject: 'Peringatan Aktivitas Perangkat Mencurigakan — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #b45309; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #fde68a;">{{siteName}} Anti-Fraud Guard</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Aktivitas Perangkat Mencurigakan Terdeteksi</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 14px;">
      Sistem keamanan kami mendeteksi aktivitas perangkat yang tidak wajar atau mencurigakan pada akun/tautan Anda:
    </p>
    <div style="margin: 0 0 16px; padding: 12px 14px; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; font-size: 13px; color: #78350f;">
      <strong>Detail Deteksi:</strong><br/>{{reason}}
    </div>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Perangkat / Client</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{deviceInfo}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Alamat IP &amp; Lokasi</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{ipMasked}} · {{country}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Waktu Terdeteksi</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{detectedAt}}</td></tr>
    </table>
    <div style="margin: 18px 0; text-align: center;">
      <a href="{{securityUrl}}" style="display: inline-block; background: #b45309; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Tinjau Sesi Perangkat</a>
    </div>
    <p style="margin: 0; font-size: 12px; color: #64748b;">Segera cabut perangkat asing atau hubungi {{contactEmail}}.</p>
  </div>
</div>`,
  },
  suspicious_login: {
    subject: 'Peringatan Aktivitas Masuk yang Mencurigakan — {{siteName}}',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #991b1b; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #fecaca;">{{siteName}} Login Security Alert</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Aktivitas Masuk dari Perangkat/Lokasi Baru</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 14px;">
      Kami mendeteksi aktivitas masuk (<em>login</em>) baru pada akun <strong>{{email}}</strong> dari perangkat, browser, atau lokasi yang belum pernah digunakan sebelumnya:
    </p>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Perangkat &amp; OS</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{deviceInfo}} · {{os}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Browser</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{browser}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Alamat IP &amp; Negara</td><td style="padding: 9px 12px; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">{{ipMasked}} · {{country}}</td></tr>
      <tr><td style="padding: 9px 12px; color: #475569;">Waktu Masuk</td><td style="padding: 9px 12px; font-weight: 600; text-align: right;">{{loginAt}}</td></tr>
    </table>
    <div style="margin: 18px 0; text-align: center;">
      <a href="{{securityUrl}}" style="display: inline-block; background: #dc2626; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Amankan Akun &amp; Cabut Sesi</a>
    </div>
    <p style="margin: 0; padding: 11px 12px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; font-size: 12px; color: #7f1d1d;">
      Jika bukan Anda yang masuk, segera ubah kata sandi, aktifkan 2FA, dan hubungi <strong>{{contactEmail}}</strong>.
    </p>
  </div>
</div>`,
  },
};

export function escapeHtmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function htmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderEmailTemplate(
  template: EmailTemplateConfig,
  vars: Record<string, string>
): { subject: string; html: string; text: string } {
  const replaceTokens = (raw: string, escapeValues: boolean): string =>
    String(raw || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
      const val = vars[key] ?? '';
      return escapeValues ? escapeHtmlText(val) : val;
    });

  const subject = replaceTokens(template.subject, false).trim() || 'Shortlinku Notification';
  const html = replaceTokens(template.html, true);
  const text = htmlToPlainText(html);
  return { subject, html, text };
}

export function wrapBrandedEmailHtml(innerHtml: string, siteName = 'SHORTLINKU'): string {
  const raw = String(innerHtml || '');
  if (raw.includes('data-shortlinku-email-shell="1"')) {
    return raw;
  }
  const safeBrand = escapeHtmlText(siteName.toUpperCase());
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <style>
    @media only screen and (max-width: 600px) {
      .sl-email-outer { padding: 12px 8px !important; }
      .sl-email-card { width: 100% !important; max-width: 100% !important; border-radius: 10px !important; }
      .sl-email-brandbar { padding: 14px 16px !important; }
      .sl-email-card table { width: 100% !important; }
      .sl-email-card a { max-width: 100% !important; box-sizing: border-box !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div data-shortlinku-email-shell="1" class="sl-email-outer" style="background-color:#f1f5f9;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div class="sl-email-card" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
      <div class="sl-email-brandbar" style="background:#0f172a;padding:14px 22px;border-bottom:1px solid #1e293b;">
        <table role="presentation" style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="vertical-align:middle;">
              <span style="display:inline-block;vertical-align:middle;width:30px;height:30px;line-height:30px;text-align:center;border-radius:8px;background:linear-gradient(135deg,#2563eb,#7c3aed);color:#ffffff;font-weight:800;font-size:15px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">S</span>
              <span style="display:inline-block;vertical-align:middle;margin-left:9px;color:#ffffff;font-weight:800;font-size:15px;letter-spacing:0.06em;">${safeBrand}</span>
            </td>
            <td style="vertical-align:middle;text-align:right;">
              <span style="font-size:11px;color:#94a3b8;font-weight:600;">Official Notification</span>
            </td>
          </tr>
        </table>
      </div>
      <div style="padding:0;">
        ${raw}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function normalizeSmtpSecurity(
  security?: string,
  secureFlag?: boolean,
  port?: number
): SmtpSecurityMode {
  if (security === 'ssl' || security === 'tls' || security === 'none') {
    return security;
  }
  if (secureFlag === true || Number(port) === 465) return 'ssl';
  return 'tls';
}

function buildNodemailerTransportOptions(cfg: ResolvedSmtpTransportConfig) {
  const security = cfg.security || (cfg.secure ? 'ssl' : 'tls');
  return {
    host: cfg.host,
    port: cfg.port,
    secure: security === 'ssl',
    requireTLS: security === 'tls',
    ignoreTLS: security === 'none',
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 12000,
    greetingTimeout: 10000,
  };
}

export function createSystemEmailService(deps: {
  getCustomConfig: () => AdminSmtpConfig | null | undefined;
  getAutoConfig: () => AutoSmtpConfig | null | undefined;
  setAutoConfig: (cfg: AutoSmtpConfig) => void;
  getSiteName: () => string;
  getEmailTemplates?: () => Partial<AdminEmailTemplatesConfig> | null | undefined;
  onEmailAttempt?: (entry: EmailAttemptLogInput) => void;
}) {
  let pendingAutoSmtpPromise: Promise<AutoSmtpConfig | null> | null = null;

  function resolveTemplate(type: EmailTemplateType): EmailTemplateConfig {
    const custom = deps.getEmailTemplates?.()?.[type];
    const fallback = DEFAULT_EMAIL_TEMPLATES[type];
    return {
      subject: String(custom?.subject || '').trim() || fallback.subject,
      html: String(custom?.html || '').trim() || fallback.html,
      updatedAt: custom?.updatedAt,
    };
  }

  function normalizeSmtpPassword(host: string, rawPass: string): string {
    const trimmed = String(rawPass || '').trim();
    if (!trimmed) return '';
    if (host.toLowerCase().includes('gmail.com')) {
      const compact = trimmed.replace(/\s+/g, '');
      if (/^[a-zA-Z0-9]{16}$/.test(compact) && trimmed.includes(' ')) {
        return compact;
      }
    }
    return trimmed;
  }

  function getCustomAdminSmtpConfig(
    draft?: Partial<AdminSmtpConfig>
  ): ResolvedSmtpTransportConfig | null {
    const saved = deps.getCustomConfig();
    const src: Partial<AdminSmtpConfig> = draft ? { ...(saved || {}), ...draft } : saved || {};
    if (src.mode !== 'custom') return null;

    const host = String(src.host || '').trim();
    const user = String(src.user || '').trim();
    const pass = normalizeSmtpPassword(host, String(src.pass || ''));
    if (!host || !user || !pass) return null;

    const port = Math.max(1, Math.min(65535, Number(src.port || 587) || 587));
    const security = normalizeSmtpSecurity(src.security, src.secure, port);
    const secure = security === 'ssl';
    const fromEmail = String(src.fromEmail || user).trim();
    const fromName = String(src.fromName || deps.getSiteName() || 'Shortlinku').trim();

    return {
      host,
      port,
      secure,
      security,
      user,
      pass,
      from: fromEmail.includes('<') ? fromEmail : `${fromName} <${fromEmail}>`,
      mode: 'custom_hosting',
    };
  }

  function getEnvSmtpConfig(): ResolvedSmtpTransportConfig | null {
    const host = String(process.env.SMTP_HOST || '').trim();
    const user = String(process.env.SMTP_USER || '').trim();
    const pass = normalizeSmtpPassword(host, String(process.env.SMTP_PASS || ''));
    if (!host || !user || !pass) return null;

    const port = Math.max(1, Math.min(65535, Number(process.env.SMTP_PORT || 587) || 587));
    const secureEnv = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true';
    const security = normalizeSmtpSecurity(process.env.SMTP_SECURITY, secureEnv, port);
    const fromName = String(process.env.SMTP_FROM_NAME || deps.getSiteName() || 'Shortlinku').trim();
    const fromEmail = String(process.env.SMTP_FROM_EMAIL || user).trim();
    const from = String(
      process.env.SMTP_FROM || (fromEmail.includes('<') ? fromEmail : `${fromName} <${fromEmail}>`)
    ).trim();

    return {
      host,
      port,
      secure: security === 'ssl',
      security,
      user,
      pass,
      from,
      mode: host.includes('ethereal.email') ? 'auto_ethereal' : 'custom_env',
    };
  }

  async function ensureAutoSmtpConfig(forceRefresh = false): Promise<AutoSmtpConfig | null> {
    if (!forceRefresh) {
      const envCfg = getEnvSmtpConfig();
      if (envCfg) {
        return {
          host: envCfg.host,
          port: envCfg.port,
          secure: envCfg.secure,
          security: envCfg.security,
          user: envCfg.user,
          pass: envCfg.pass,
          from: envCfg.from,
          provisionedAt: new Date().toISOString(),
        };
      }
      const existingAuto = deps.getAutoConfig();
      if (existingAuto?.host && existingAuto?.user && existingAuto?.pass) {
        return existingAuto;
      }
    }

    if (pendingAutoSmtpPromise && !forceRefresh) {
      return pendingAutoSmtpPromise;
    }

    pendingAutoSmtpPromise = (async () => {
      try {
        const account = await nodemailer.createTestAccount();
        const cfg: AutoSmtpConfig = {
          host: account.smtp.host,
          port: account.smtp.port,
          secure: Boolean(account.smtp.secure),
          security: account.smtp.secure ? 'ssl' : 'tls',
          user: account.user,
          pass: account.pass,
          from: `${deps.getSiteName() || 'Shortlinku'} <${account.user}>`,
          provisionedAt: new Date().toISOString(),
        };
        deps.setAutoConfig(cfg);
        return cfg;
      } catch {
        return null;
      } finally {
        pendingAutoSmtpPromise = null;
      }
    })();

    return pendingAutoSmtpPromise;
  }

  async function resolveActiveSmtpConfig(
    draftSmtp?: Partial<AdminSmtpConfig>
  ): Promise<ResolvedSmtpTransportConfig | null> {
    const customCfg = getCustomAdminSmtpConfig(draftSmtp);
    if (customCfg) return customCfg;

    if (draftSmtp?.mode === 'custom') {
      // Explicit draft custom testing with missing fields should not silently fall back
      return null;
    }

    const envCfg = getEnvSmtpConfig();
    if (envCfg) return envCfg;

    const autoCfg = await ensureAutoSmtpConfig(false);
    if (autoCfg) {
      return {
        host: autoCfg.host,
        port: autoCfg.port,
        secure: autoCfg.secure,
        security: normalizeSmtpSecurity(autoCfg.security, autoCfg.secure, autoCfg.port),
        user: autoCfg.user,
        pass: autoCfg.pass,
        from: autoCfg.from,
        mode: 'auto_ethereal',
      };
    }
    return null;
  }

  function isConfigured(): boolean {
    const existingAuto = deps.getAutoConfig();
    return Boolean(
      getCustomAdminSmtpConfig() ||
        getEnvSmtpConfig() ||
        (existingAuto?.host && existingAuto?.user && existingAuto?.pass)
    );
  }

  function getPublicStatus() {
    const customCfg = getCustomAdminSmtpConfig();
    if (customCfg) {
      return {
        configured: true,
        mode: 'custom_hosting' as const,
        host: customCfg.host,
        port: customCfg.port,
        security: customCfg.security,
        from: customCfg.from,
        customConfigured: true,
      };
    }
    const envCfg = getEnvSmtpConfig();
    if (envCfg) {
      return {
        configured: true,
        mode: envCfg.mode,
        host: envCfg.host,
        port: envCfg.port,
        security: envCfg.security,
        from: envCfg.from,
        customConfigured: false,
      };
    }
    const existingAuto = deps.getAutoConfig();
    if (existingAuto?.host && existingAuto?.user) {
      return {
        configured: true,
        mode: 'auto_ethereal' as const,
        host: existingAuto.host,
        port: existingAuto.port,
        security: normalizeSmtpSecurity(existingAuto.security, existingAuto.secure, existingAuto.port),
        from: existingAuto.from,
        customConfigured: false,
      };
    }
    return {
      configured: false,
      mode: 'none' as const,
      customConfigured: false,
    };
  }

  async function verifyConnection(draftSmtp?: Partial<AdminSmtpConfig>): Promise<{
    ok: boolean;
    detail: string;
    smtpMode?: SmtpActiveMode;
    host?: string;
    port?: number;
    security?: SmtpSecurityMode;
  }> {
    const cfg = await resolveActiveSmtpConfig(draftSmtp);
    if (!cfg) {
      return {
        ok: false,
        detail:
          draftSmtp?.mode === 'custom'
            ? 'Kredensial Custom SMTP belum lengkap (Host, Port, User, dan Password wajib diisi).'
            : 'Server SMTP belum siap atau gagal terhubung.',
      };
    }

    try {
      const transporter = nodemailer.createTransport(buildNodemailerTransportOptions(cfg));
      await transporter.verify();
      return {
        ok: true,
        detail: `Koneksi SMTP terverifikasi (${cfg.host}:${cfg.port}, ${cfg.security.toUpperCase()}).`,
        smtpMode: cfg.mode,
        host: cfg.host,
        port: cfg.port,
        security: cfg.security,
      };
    } catch (err: any) {
      if (cfg.mode === 'auto_ethereal') {
        const refreshed = await ensureAutoSmtpConfig(true);
        if (refreshed) {
          try {
            const retryCfg: ResolvedSmtpTransportConfig = {
              host: refreshed.host,
              port: refreshed.port,
              secure: refreshed.secure,
              security: normalizeSmtpSecurity(refreshed.security, refreshed.secure, refreshed.port),
              user: refreshed.user,
              pass: refreshed.pass,
              from: refreshed.from,
              mode: 'auto_ethereal',
            };
            const retryTransporter = nodemailer.createTransport(
              buildNodemailerTransportOptions(retryCfg)
            );
            await retryTransporter.verify();
            return {
              ok: true,
              detail: `Koneksi Auto-SMTP terverifikasi (${retryCfg.host}:${retryCfg.port}).`,
              smtpMode: 'auto_ethereal',
              host: retryCfg.host,
              port: retryCfg.port,
              security: retryCfg.security,
            };
          } catch (retryErr: any) {
            return {
              ok: false,
              detail: retryErr?.message || 'Verifikasi koneksi SMTP gagal.',
              smtpMode: 'auto_ethereal',
            };
          }
        }
      }
      return {
        ok: false,
        detail: err?.message || 'Verifikasi koneksi SMTP gagal.',
        smtpMode: cfg.mode,
        host: cfg.host,
        port: cfg.port,
        security: cfg.security,
      };
    }
  }

  async function sendEmail(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    draftSmtp?: Partial<AdminSmtpConfig>;
    templateType?: string;
  }): Promise<EmailSendResult> {
    const emitLog = (res: EmailSendResult) => {
      try {
        deps.onEmailAttempt?.({
          templateType: params.templateType || 'system',
          recipient: params.to,
          subject: params.subject,
          status: res.status === 'sent' ? 'success' : 'failed',
          detail: res.detail,
          smtpMode: res.smtpMode || 'none',
          messageId: res.messageId,
          previewUrl: res.previewUrl,
          timestamp: new Date().toISOString(),
        });
      } catch {
        // Non-fatal logging failure
      }
      return res;
    };

    const smtpCfg = await resolveActiveSmtpConfig(params.draftSmtp);
    if (!smtpCfg) {
      return emitLog({
        status: 'smtp_not_configured',
        detail:
          params.draftSmtp?.mode === 'custom'
            ? 'Kredensial Custom SMTP belum lengkap (Host, User, dan Password wajib diisi).'
            : 'Server SMTP belum siap atau gagal terhubung.',
      });
    }

    const brandedHtml = wrapBrandedEmailHtml(params.html, deps.getSiteName() || 'SHORTLINKU');

    const attemptSend = async (cfg: ResolvedSmtpTransportConfig) => {
      const transporter = nodemailer.createTransport(buildNodemailerTransportOptions(cfg));
      return await transporter.sendMail({
        from: cfg.from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: brandedHtml,
      });
    };

    try {
      const info = await attemptSend(smtpCfg);
      const rawPreview = nodemailer.getTestMessageUrl(info);
      const previewUrl =
        typeof rawPreview === 'string' && rawPreview.startsWith('http') ? rawPreview : undefined;
      return emitLog({
        status: 'sent',
        detail: `Terkirim melalui ${smtpCfg.host}:${smtpCfg.port} (${smtpCfg.security.toUpperCase()}) ke ${params.to}`,
        previewUrl,
        messageId: info.messageId || undefined,
        smtpMode: smtpCfg.mode,
      });
    } catch (firstErr: any) {
      if (smtpCfg.mode === 'auto_ethereal') {
        const refreshed = await ensureAutoSmtpConfig(true);
        if (refreshed) {
          try {
            const refreshedWithMode: ResolvedSmtpTransportConfig = {
              host: refreshed.host,
              port: refreshed.port,
              secure: refreshed.secure,
              security: normalizeSmtpSecurity(refreshed.security, refreshed.secure, refreshed.port),
              user: refreshed.user,
              pass: refreshed.pass,
              from: refreshed.from,
              mode: 'auto_ethereal',
            };
            const retryInfo = await attemptSend(refreshedWithMode);
            const rawPreview = nodemailer.getTestMessageUrl(retryInfo);
            const previewUrl =
              typeof rawPreview === 'string' && rawPreview.startsWith('http')
                ? rawPreview
                : undefined;
            return emitLog({
              status: 'sent',
              detail: `Terkirim melalui ${refreshed.host} ke ${params.to}`,
              previewUrl,
              messageId: retryInfo.messageId || undefined,
              smtpMode: 'auto_ethereal',
            });
          } catch (retryErr: any) {
            return emitLog({
              status: 'failed',
              detail: retryErr?.message || 'SMTP delivery failed.',
              smtpMode: 'auto_ethereal',
            });
          }
        }
      }
      return emitLog({
        status: 'failed',
        detail: firstErr?.message || 'SMTP delivery failed.',
        smtpMode: smtpCfg.mode,
      });
    }
  }

  async function sendRegistrationActivationEmail(params: {
    to: string;
    fullName: string;
    username: string;
    role: string;
    activationUrl: string;
    expiresHours?: number;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const safeSite = escapeHtmlText(siteName);
    const safeName = escapeHtmlText(params.fullName || params.username || 'Pengguna');
    const safeUsername = escapeHtmlText(params.username);
    const safeRole = escapeHtmlText(String(params.role || 'publisher').toUpperCase());
    const safeUrl = escapeHtmlText(params.activationUrl);
    const expiresHours = params.expiresHours || 24;

    const subject = `Aktivasi Akun Anda — ${siteName}`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #0f172a; color: #ffffff; padding: 22px 24px;">
          <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #93c5fd;">${safeSite} Account Activation</p>
          <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Verifikasi Alamat Email &amp; Aktivasi Akun</h1>
        </div>
        <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
          <p style="margin: 0 0 12px;">Halo <strong>${safeName}</strong>,</p>
          <p style="margin: 0 0 14px;">
            Terima kasih telah mendaftar di <strong>${safeSite}</strong> (@${safeUsername} · Role: ${safeRole}).
            Klik tombol di bawah ini untuk memverifikasi alamat email dan mengaktifkan akun Anda:
          </p>
          <div style="margin: 22px 0; text-align: center;">
            <a href="${safeUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 8px;">
              Aktivasi Akun Sekarang
            </a>
          </div>
          <p style="margin: 0 0 10px; font-size: 12px; color: #475569;">
            Atau salin dan buka tautan berikut di browser Anda (berlaku selama ${expiresHours} jam):
          </p>
          <p style="margin: 0 0 16px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-family: monospace; font-size: 11px; word-break: break-all; color: #1e293b;">
            ${safeUrl}
          </p>
          <p style="margin: 0; font-size: 12px; color: #64748b;">
            Jika Anda tidak merasa mendaftar di ${safeSite}, Anda dapat mengabaikan email ini dengan aman.
          </p>
        </div>
        <div style="padding: 14px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
          Dikirim otomatis melalui sistem email SMTP resmi ${safeSite}.
        </div>
      </div>
    `;

    const text = [
      `Aktivasi Akun ${siteName}`,
      '',
      `Halo ${params.fullName || params.username},`,
      `Silakan buka tautan berikut untuk memverifikasi email dan mengaktifkan akun Anda (berlaku ${expiresHours} jam):`,
      params.activationUrl,
    ].join('\n');

    return sendEmail({
      to: params.to,
      subject,
      html,
      text,
      templateType: 'activation',
    });
  }

  async function sendWelcomeEmail(params: {
    to: string;
    fullName: string;
    username: string;
    role: string;
    loginUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('welcome');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Pengguna',
      username: params.username || 'user',
      email: params.to,
      role: String(params.role || 'publisher').toUpperCase(),
      loginUrl: params.loginUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'welcome',
    });
  }

  async function sendPasswordResetNotificationEmail(params: {
    to: string;
    fullName: string;
    resetUrl: string;
    requestedAt?: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('password_reset');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.to.split('@')[0] || 'Pengguna',
      email: params.to,
      resetUrl: params.resetUrl,
      requestedAt: params.requestedAt || new Date().toLocaleString('id-ID'),
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'password_reset',
    });
  }

  async function sendAccountSuspensionAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    suspendDays: number;
    suspendedUntil: string;
    reason: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('account_suspension');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const untilFormatted = params.suspendedUntil
      ? new Date(params.suspendedUntil).toLocaleString('id-ID', {
          dateStyle: 'full',
          timeStyle: 'short',
        })
      : `${params.suspendDays} hari ke depan`;
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Pengguna',
      username: params.username || 'user',
      email: params.to,
      suspendDays: String(params.suspendDays || 7),
      suspendedUntil: untilFormatted,
      reason: params.reason || 'Pelanggaran kebijakan platform Shortlinku.',
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'account_suspension',
    });
  }

  async function sendPublisherPayoutProofEmail(params: {
    to: string;
    fullName: string;
    username: string;
    withdrawalId: string;
    amountUsd: string;
    amountIdr: string;
    method: string;
    accountName: string;
    accountNumber: string;
    receiptUrl?: string;
    paidAt?: string;
    adminNote?: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('publisher_payout_proof');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Publisher',
      username: params.username || 'publisher',
      email: params.to,
      withdrawalId: params.withdrawalId,
      amountUsd: params.amountUsd,
      amountIdr: params.amountIdr,
      method: params.method,
      accountName: params.accountName,
      accountNumber: params.accountNumber,
      receiptUrl: params.receiptUrl || 'Terverifikasi oleh Keuangan Platform',
      paidAt: params.paidAt || new Date().toLocaleString('id-ID'),
      adminNote: params.adminNote || 'Pembayaran penarikan dana telah selesai diproses.',
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'publisher_payout_proof',
    });
  }

  async function sendPasswordOrEmailChangeAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    changeType: string;
    newEmail?: string;
    changedAt?: string;
    ipMasked?: string;
    deviceInfo?: string;
    securityUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('password_email_change');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Pengguna',
      username: params.username || 'user',
      email: params.to,
      changeType: params.changeType || 'Kata Sandi & Email',
      newEmail: params.newEmail || params.to,
      changedAt: params.changedAt || new Date().toLocaleString('id-ID'),
      ipMasked: params.ipMasked || '-',
      deviceInfo: params.deviceInfo || 'Perangkat Terverifikasi',
      securityUrl: params.securityUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'password_email_change',
    });
  }

  async function sendAdvertiserInvoiceEmail(params: {
    to: string;
    fullName: string;
    invoiceId: string;
    amountIdr: string;
    amountUsd: string;
    method: string;
    channel: string;
    paymentCode?: string;
    createdAt?: string;
    billingUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('advertiser_invoice');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || 'Advertiser',
      email: params.to,
      invoiceId: params.invoiceId,
      amountIdr: params.amountIdr,
      amountUsd: params.amountUsd,
      method: params.method.toUpperCase(),
      channel: params.channel,
      paymentCode: params.paymentCode || 'Lihat detail pada halaman Saldo & Invoice',
      createdAt: params.createdAt || new Date().toLocaleString('id-ID'),
      billingUrl: params.billingUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'advertiser_invoice',
    });
  }

  async function sendAdvertiserPaymentProofEmail(params: {
    to: string;
    fullName: string;
    invoiceId: string;
    amountIdr: string;
    amountUsd: string;
    method: string;
    channel: string;
    referenceCode?: string;
    paidAt?: string;
    newBalanceUsd?: string;
    billingUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('advertiser_payment_proof');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || 'Advertiser',
      email: params.to,
      invoiceId: params.invoiceId,
      amountIdr: params.amountIdr,
      amountUsd: params.amountUsd,
      method: params.method.toUpperCase(),
      channel: params.channel,
      referenceCode: params.referenceCode || params.invoiceId,
      paidAt: params.paidAt || new Date().toLocaleString('id-ID'),
      newBalanceUsd: params.newBalanceUsd || params.amountUsd,
      billingUrl: params.billingUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'advertiser_payment_proof',
    });
  }

  async function sendSuspiciousDeviceAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    reason: string;
    deviceInfo: string;
    ipMasked: string;
    country: string;
    detectedAt?: string;
    securityUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('suspicious_device');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Pengguna',
      username: params.username || 'user',
      email: params.to,
      reason: params.reason || 'Terdeteksi aktivitas perangkat mencurigakan / traffic tidak wajar.',
      deviceInfo: params.deviceInfo || 'Unknown Device',
      ipMasked: params.ipMasked || '-',
      country: params.country || 'ID',
      detectedAt: params.detectedAt || new Date().toLocaleString('id-ID'),
      securityUrl: params.securityUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'suspicious_device',
    });
  }

  async function sendSuspiciousLoginAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    deviceInfo: string;
    browser: string;
    os: string;
    ipMasked: string;
    country: string;
    loginAt?: string;
    securityUrl: string;
    contactEmail?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const baseTpl = resolveTemplate('suspicious_login');
    const tpl: EmailTemplateConfig = {
      subject: String(params.draftTemplate?.subject || '').trim() || baseTpl.subject,
      html: String(params.draftTemplate?.html || '').trim() || baseTpl.html,
    };
    const rendered = renderEmailTemplate(tpl, {
      siteName,
      fullName: params.fullName || params.username || 'Pengguna',
      username: params.username || 'user',
      email: params.to,
      deviceInfo: params.deviceInfo || 'Desktop',
      browser: params.browser || 'Browser',
      os: params.os || 'OS',
      ipMasked: params.ipMasked || '-',
      country: params.country || 'ID',
      loginAt: params.loginAt || new Date().toLocaleString('id-ID'),
      securityUrl: params.securityUrl,
      contactEmail: params.contactEmail || 'support@shortlinku.app',
    });
    return sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: 'suspicious_login',
    });
  }

  async function sendPublisherLowBalanceAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    availableBalanceUsd: string;
    minWithdrawalUsd: string;
    dashboardUrl: string;
    contactEmail?: string;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const siteName = deps.getSiteName() || 'Shortlinku';
    const safeSite = escapeHtmlText(siteName);
    const safeName = escapeHtmlText(params.fullName || params.username || 'Publisher');
    const safeBal = escapeHtmlText(params.availableBalanceUsd);
    const safeMin = escapeHtmlText(params.minWithdrawalUsd);
    const safeDash = escapeHtmlText(params.dashboardUrl);
    const safeContact = escapeHtmlText(params.contactEmail || 'support@shortlinku.app');
    const subject = `Pemberitahuan Saldo Publisher Rendah (${safeBal}) — ${siteName}`;
    const html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a;">
      <div style="background: #1e293b; color: #ffffff; padding: 20px 24px;">
        <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #93c5fd;">${safeSite} Publisher Wallet</p>
        <h1 style="margin: 6px 0 0; font-size: 18px; font-weight: 700;">Info Saldo Tersedia Publisher</h1>
      </div>
      <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
        <p style="margin: 0 0 12px;">Halo <strong>${safeName}</strong> (@${escapeHtmlText(params.username || 'publisher')}),</p>
        <p style="margin: 0 0 14px;">Saldo tersedia Publisher Anda saat ini berada di bawah batas minimum penarikan (${safeMin}).</p>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
          <tr><td style="padding: 9px 12px; color: #475569; border-bottom: 1px solid #e2e8f0;">Saldo Tersedia</td><td style="padding: 9px 12px; font-weight: 700; color: #b45309; text-align: right; border-bottom: 1px solid #e2e8f0;">${safeBal}</td></tr>
          <tr><td style="padding: 9px 12px; color: #475569;">Minimum Penarikan</td><td style="padding: 9px 12px; font-weight: 700; text-align: right;">${safeMin}</td></tr>
        </table>
        <div style="margin: 18px 0; text-align: center;">
          <a href="${safeDash}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 22px; border-radius: 8px;">Buka Dashboard Publisher</a>
        </div>
        <p style="margin: 0; font-size: 12px; color: #64748b;">Butuh bantuan? Hubungi ${safeContact}.</p>
      </div>
    </div>`;
    const text = `Info Saldo Publisher ${siteName}: Saldo tersedia Anda saat ini ${params.availableBalanceUsd} (Minimum penarikan ${params.minWithdrawalUsd}). Buka: ${params.dashboardUrl}`;
    return sendEmail({
      to: params.to,
      subject,
      html,
      text,
      draftSmtp: params.draftSmtp,
      templateType: 'publisher_low_balance',
    });
  }

  return {
    getCustomAdminSmtpConfig,
    getEnvSmtpConfig,
    ensureAutoSmtpConfig,
    resolveActiveSmtpConfig,
    isConfigured,
    getPublicStatus,
    verifyConnection,
    sendEmail,
    sendRegistrationActivationEmail,
    sendWelcomeEmail,
    sendPasswordResetNotificationEmail,
    sendAccountSuspensionAlertEmail,
    sendPublisherPayoutProofEmail,
    sendPasswordOrEmailChangeAlertEmail,
    sendAdvertiserInvoiceEmail,
    sendAdvertiserPaymentProofEmail,
    sendSuspiciousDeviceAlertEmail,
    sendSuspiciousLoginAlertEmail,
    sendPublisherLowBalanceAlertEmail,
  };
}

export type SystemEmailService = ReturnType<typeof createSystemEmailService>;
