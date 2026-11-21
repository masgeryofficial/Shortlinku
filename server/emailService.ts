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

export type EmailTemplateType = 'welcome' | 'password_reset' | 'account_suspension';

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
    subject: 'Selamat Datang di {{siteName}} — Akun Anda Telah Siap!',
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
  <div style="background: #0f172a; color: #ffffff; padding: 22px 24px;">
    <p style="margin: 0; font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #93c5fd;">{{siteName}} Welcome</p>
    <h1 style="margin: 6px 0 0; font-size: 19px; font-weight: 700;">Selamat Datang, {{fullName}}!</h1>
  </div>
  <div style="padding: 24px; background: #ffffff; line-height: 1.6; font-size: 14px;">
    <p style="margin: 0 0 12px;">Halo <strong>{{fullName}}</strong> (@{{username}}),</p>
    <p style="margin: 0 0 14px;">
      Terima kasih telah bergabung dengan <strong>{{siteName}}</strong> sebagai <strong>{{role}}</strong>. Akun Anda dengan email <strong>{{email}}</strong> telah aktif dan siap digunakan.
    </p>
    <div style="margin: 22px 0; text-align: center;">
      <a href="{{loginUrl}}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 8px;">
        Masuk ke Dashboard {{siteName}}
      </a>
    </div>
    <p style="margin: 0; font-size: 12px; color: #64748b;">
      Jika butuh bantuan, silakan hubungi tim kami di {{contactEmail}}.
    </p>
  </div>
  <div style="padding: 14px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
    Dikirim otomatis oleh layanan SMTP {{siteName}}.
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

  function getCustomAdminSmtpConfig(
    draft?: Partial<AdminSmtpConfig>
  ): ResolvedSmtpTransportConfig | null {
    const saved = deps.getCustomConfig();
    const src: Partial<AdminSmtpConfig> = draft ? { ...(saved || {}), ...draft } : saved || {};
    if (src.mode !== 'custom') return null;

    const host = String(src.host || '').trim();
    const user = String(src.user || '').trim();
    const pass = String(src.pass || '').trim();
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
    const pass = String(process.env.SMTP_PASS || '').trim();
    if (!host || !user || !pass) return null;

    const port = Math.max(1, Math.min(65535, Number(process.env.SMTP_PORT || 587) || 587));
    const secureEnv = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true';
    const security = normalizeSmtpSecurity(process.env.SMTP_SECURITY, secureEnv, port);
    const from = String(process.env.SMTP_FROM || `${deps.getSiteName()} <${user}>`).trim();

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

    const attemptSend = async (cfg: ResolvedSmtpTransportConfig) => {
      const transporter = nodemailer.createTransport(buildNodemailerTransportOptions(cfg));
      return await transporter.sendMail({
        from: cfg.from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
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
  };
}

export type SystemEmailService = ReturnType<typeof createSystemEmailService>;
