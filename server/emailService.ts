import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import {
  buildFallbackBrandedEmailHtml,
  createDefaultEmailTemplates,
  DEFAULT_EMAIL_TEMPLATES,
  EMAIL_TEMPLATE_KEYS,
  EMAIL_TEMPLATE_META_MAP,
  getTemplateDefaultDesign,
  isV2ShortlinkuTemplateHtml,
  stripHeroBannerFromHtml,
  upgradeEmailTemplateImgHtml,
  upgradeSecurityEmailTemplateHtml,
  type AdminEmailTemplatesConfig,
} from './emailTemplatesCatalog.ts';
import {
  EMAIL_GLOBAL_BANNER_FILE,
  EMAIL_WELCOME_LOGO_FILE,
  OFFICIAL_GLOBAL_EMAIL_BANNER_PATH,
  OFFICIAL_GLOBAL_EMAIL_LOGO_PATH,
  extractResetTokenFromUrl,
  isDefaultCatalogEmailAssetUrl,
  isLegacyFirebaseStorageEmailAssetUrl,
  isLoginRedirectUrl,
  isPasswordChangedTemplateKey,
  isPasswordResetTemplateKey,
  isRetiredEmailAssetUrl,
  resolvePasswordResetCtaWithToken,
  type EmailTemplateConfig,
  type EmailTemplateType,
} from '../src/lib/emailTemplateMeta.ts';
import {
  pgEnqueueEmail,
  pgGetDueEmailQueue,
  pgGetEmailAsset,
  pgGetEmailPreference,
  pgHasRecentDedupEmail,
  pgUpdateEmailQueue,
} from './db.ts';
import {
  buildEmailAssetFileUrl,
  isLoopbackHostname,
  isPreviewProxyHostname,
  resolveEmailAssetBaseUrl,
  resolvePublicAppBaseUrl,
  rewriteAisDevToPre,
} from './publicUrlConfig.ts';

const EMAIL_SERVICE_DIR = path.dirname(fileURLToPath(import.meta.url));
const INTERNAL_EMAIL_ASSETS_DIR = path.resolve(EMAIL_SERVICE_DIR, '..', 'public', 'email-assets');

function inferEmailAssetMimeType(filename: string, rawMime?: string): string {
  const cleanMime = String(rawMime || '').trim().toLowerCase();
  if (cleanMime.startsWith('image/')) return cleanMime;
  const ext = path.extname(filename).slice(1).toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function resolveInternalAssetFilenameForCid(rawSrc: string): string | null {
  const decoded = String(rawSrc || '')
    .trim()
    .replace(/&amp;/gi, '&');
  if (!decoded || /^cid:/i.test(decoded)) return null;

  if (isRetiredEmailAssetUrl(decoded) || isLegacyFirebaseStorageEmailAssetUrl(decoded)) {
    return decoded.toLowerCase().includes('logo')
      ? EMAIL_WELCOME_LOGO_FILE
      : EMAIL_GLOBAL_BANNER_FILE;
  }

  let pathname = '';
  if (decoded.startsWith('/email-assets/')) {
    pathname = decoded.split('?')[0].split('#')[0];
  } else {
    try {
      const parsed = new URL(decoded);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      pathname = parsed.pathname || '';
    } catch {
      return null;
    }
  }

  if (!pathname.startsWith('/email-assets/')) return null;
  const baseName = path.basename(pathname);
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(baseName)) return null;
  return baseName;
}

async function loadInternalEmailAssetBuffer(
  filename: string
): Promise<{ filename: string; mimeType: string; buffer: Buffer } | null> {
  const safeName = path.basename(String(filename || '').trim());
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) return null;
  const destPath = path.resolve(INTERNAL_EMAIL_ASSETS_DIR, safeName);
  if (!destPath.startsWith(INTERNAL_EMAIL_ASSETS_DIR + path.sep)) return null;

  try {
    if (fs.existsSync(destPath)) {
      const buf = fs.readFileSync(destPath);
      if (buf.length > 0) {
        return {
          filename: safeName,
          mimeType: inferEmailAssetMimeType(safeName),
          buffer: buf,
        };
      }
    }
  } catch {
    // Fallback to Neon PostgreSQL
  }

  try {
    const pgRow = await pgGetEmailAsset(safeName);
    if (pgRow && pgRow.buffer.length > 0) {
      try {
        fs.mkdirSync(INTERNAL_EMAIL_ASSETS_DIR, { recursive: true });
        fs.writeFileSync(destPath, pgRow.buffer);
      } catch {
        // Best-effort disk cache write
      }
      return {
        filename: safeName,
        mimeType: inferEmailAssetMimeType(safeName, pgRow.mimeType),
        buffer: pgRow.buffer,
      };
    }
  } catch {
    // Non-fatal DB asset fallback failure
  }
  return null;
}

export async function prepareSmtpInlineCidEmail(rawHtml: string): Promise<{
  html: string;
  attachments: NonNullable<SendMailOptions['attachments']>;
  embeddedFiles: string[];
}> {
  const html = String(rawHtml || '');
  const imgSrcRegex = /(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi;
  const candidateFiles = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = imgSrcRegex.exec(html)) !== null) {
    const safeName = resolveInternalAssetFilenameForCid(match[3]);
    if (safeName) candidateFiles.add(safeName);
  }

  if (candidateFiles.size === 0) {
    return { html, attachments: [], embeddedFiles: [] };
  }

  const loadedEntries = await Promise.all(
    Array.from(candidateFiles).map(async (file) => {
      const asset = await loadInternalEmailAssetBuffer(file);
      return asset ? { file, asset } : null;
    })
  );

  const loadedMap = new Map<
    string,
    { cid: string; filename: string; buffer: Buffer; mimeType: string }
  >();
  for (const item of loadedEntries) {
    if (!item) continue;
    const cid = `${item.asset.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}@shortlinku.app`;
    loadedMap.set(item.file, {
      cid,
      filename: item.asset.filename,
      buffer: item.asset.buffer,
      mimeType: item.asset.mimeType,
    });
  }

  if (loadedMap.size === 0) {
    return { html, attachments: [], embeddedFiles: [] };
  }

  const outHtml = html.replace(
    /(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi,
    (full, prefix, quote, srcVal) => {
      const safeName = resolveInternalAssetFilenameForCid(srcVal);
      if (!safeName) return full;
      const entry = loadedMap.get(safeName);
      if (!entry) return full;
      return `${prefix}${quote}cid:${entry.cid}${quote}`;
    }
  );

  const attachments: NonNullable<SendMailOptions['attachments']> = Array.from(
    loadedMap.values()
  ).map((entry) => ({
    filename: entry.filename,
    content: entry.buffer,
    contentType: entry.mimeType,
    cid: entry.cid,
    contentDisposition: 'inline',
  }));

  return {
    html: outHtml,
    attachments,
    embeddedFiles: Array.from(loadedMap.keys()),
  };
}

export {
  DEFAULT_EMAIL_TEMPLATES,
  EMAIL_TEMPLATE_KEYS,
  EMAIL_TEMPLATE_META_MAP,
  createDefaultEmailTemplates,
  getTemplateDefaultDesign,
  isV2ShortlinkuTemplateHtml,
  stripHeroBannerFromHtml,
  upgradeEmailTemplateImgHtml,
  upgradeSecurityEmailTemplateHtml,
};
export type { EmailTemplateType, EmailTemplateConfig, AdminEmailTemplatesConfig };

export type SmtpSecurityMode = 'ssl' | 'tls' | 'none';
export type SmtpActiveMode = 'custom_hosting' | 'custom_env' | 'auto_ethereal';
export type EmailDeliveryStatus = 'sent' | 'smtp_not_configured' | 'failed' | 'skipped';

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
  queueId?: string;
  dedupSkipped?: boolean;
  inlineAttachmentsCount?: number;
}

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

export function isValidEmailAddress(email: string): boolean {
  const s = String(email || '').trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function escapeHtmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSafeUrl(rawUrl: string, fallbackBase = ''): string {
  const trimmed = String(rawUrl || '').trim();
  const cleanBase = String(fallbackBase ?? '').replace(/\/+$/, '');
  if (!trimmed) return cleanBase || '/';
  if (/^\//.test(trimmed) && !trimmed.startsWith('//')) {
    return cleanBase ? `${cleanBase}${trimmed}` : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
  } catch {
    // Reject invalid/unsafe protocols such as javascript:, data:, vbscript:
  }
  return cleanBase || '/';
}

export function toPublicEmailBaseUrl(rawUrl: string): string {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  const resolvedPublic = resolvePublicAppBaseUrl({ reqUrl: clean || undefined });
  if (!clean) return resolvedPublic;
  try {
    const parsed = new URL(clean);
    if (isLoopbackHostname(parsed.hostname) || isPreviewProxyHostname(parsed.hostname)) {
      const nonPreviewPublic = resolvePublicAppBaseUrl();
      if (nonPreviewPublic) {
        try {
          if (!isPreviewProxyHostname(new URL(nonPreviewPublic).hostname)) {
            return nonPreviewPublic;
          }
        } catch {
          // ignore malformed nonPreviewPublic
        }
      }
      return rewriteAisDevToPre(parsed.toString());
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return resolvedPublic;
  }
}

function isPlaceholderOrLoopbackHost(hostname: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return (
    isLoopbackHostname(h) ||
    h === 'shortlinku.app' ||
    h === 'www.shortlinku.app' ||
    isPreviewProxyHostname(h)
  );
}

export function normalizeEmailAssetUrl(
  rawUrl: string | undefined,
  activeBaseUrl: string,
  fallbackUrl?: string
): string {
  const cleanBase = resolveEmailAssetBaseUrl({ reqUrl: activeBaseUrl || undefined });
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || isRetiredEmailAssetUrl(trimmed) || isLegacyFirebaseStorageEmailAssetUrl(trimmed)) {
    return fallbackUrl ? normalizeEmailAssetUrl(fallbackUrl, cleanBase) : cleanBase;
  }
  if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
    return fallbackUrl ? normalizeEmailAssetUrl(fallbackUrl, cleanBase) : cleanBase;
  }
  if (/^\//.test(trimmed) && !trimmed.startsWith('//')) {
    if (trimmed.startsWith('/email-assets/')) {
      return buildEmailAssetFileUrl(cleanBase, trimmed);
    }
    const cleanOrigin = cleanBase.replace(/\/email-assets$/i, '');
    return cleanOrigin ? `${cleanOrigin}${trimmed}` : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallbackUrl ? normalizeEmailAssetUrl(fallbackUrl, cleanBase) : cleanBase;
    }
    if (isPlaceholderOrLoopbackHost(parsed.hostname) && parsed.pathname.startsWith('/email-assets/')) {
      return `${buildEmailAssetFileUrl(cleanBase, parsed.pathname)}${parsed.search}`;
    }
    if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
      return rewriteAisDevToPre(parsed.toString());
    }
    return parsed.toString();
  } catch {
    return fallbackUrl ? normalizeEmailAssetUrl(fallbackUrl, cleanBase) : cleanBase;
  }
}

export function normalizeEmailLinkUrl(
  rawUrl: string | undefined,
  activeBaseUrl: string,
  fallbackUrl?: string
): string {
  const cleanBase = String(activeBaseUrl || resolvePublicAppBaseUrl() || '')
    .trim()
    .replace(/\/email-assets$/i, '')
    .replace(/\/+$/, '');
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return fallbackUrl ? normalizeEmailLinkUrl(fallbackUrl, cleanBase) : cleanBase;
  }
  if (/^(data:|javascript:|vbscript:)/i.test(trimmed)) {
    return fallbackUrl ? normalizeEmailLinkUrl(fallbackUrl, cleanBase) : cleanBase;
  }
  if (trimmed === '{{resetUrl}}' || trimmed === '{{ctaUrl}}') {
    return trimmed;
  }

  // Preserve {{placeholder}} markers safely without URL-encoding curly braces
  const tokenPlaceholders: string[] = [];
  const masked = trimmed.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match) => {
    const idx = tokenPlaceholders.length;
    tokenPlaceholders.push(match);
    return `__SL_TPL_${idx}__`;
  });
  const restorePlaceholders = (s: string) =>
    s.replace(/__SL_TPL_(\d+)__/g, (_m, i) => tokenPlaceholders[Number(i)] || '');

  if (/^\//.test(masked) && !masked.startsWith('//')) {
    return restorePlaceholders(`${cleanBase}${masked}`);
  }
  try {
    const parsed = new URL(masked);
    if (parsed.protocol === 'mailto:') return restorePlaceholders(parsed.toString());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallbackUrl ? normalizeEmailLinkUrl(fallbackUrl, cleanBase) : cleanBase;
    }
    if (isPlaceholderOrLoopbackHost(parsed.hostname)) {
      return restorePlaceholders(`${cleanBase}${parsed.pathname}${parsed.search}${parsed.hash}`);
    }
    return restorePlaceholders(parsed.toString());
  } catch {
    return fallbackUrl ? normalizeEmailLinkUrl(fallbackUrl, cleanBase) : cleanBase;
  }
}

export function sanitizeHexColor(raw: string | undefined, fallback = '#2563eb'): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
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
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const URL_VAR_KEYS = new Set([
  'logoUrl',
  'bannerUrl',
  'ctaUrl',
  'loginUrl',
  'dashboardUrl',
  'activationUrl',
  'resetUrl',
  'securityUrl',
  'billingUrl',
  'receiptUrl',
  'helpUrl',
  'privacyUrl',
  'termsUrl',
  'preferencesUrl',
  'unsubscribeUrl',
  'destinationUrl',
  'shortUrl',
  'originalUrl',
]);

export function renderEmailTemplate(
  template: EmailTemplateConfig,
  vars: Record<string, string>,
  fallbackBase = ''
): { subject: string; html: string; text: string } {
  const cleanBase = String(fallbackBase ?? '').replace(/\/+$/, '');
  const replaceTokens = (raw: string, escapeValues: boolean): string =>
    String(raw || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
      let val = vars[key] ?? '';
      if (URL_VAR_KEYS.has(key) && val) {
        val = sanitizeSafeUrl(val, cleanBase);
      } else if (key === 'primaryColor') {
        val = sanitizeHexColor(val, '#2563eb');
      }
      return escapeValues ? escapeHtmlText(val) : val;
    });

  const subject = replaceTokens(template.subject, false).trim() || 'Shortlinku Notification';
  const html = replaceTokens(template.html, true);
  const text = htmlToPlainText(html);
  return { subject, html, text };
}

export interface BrandedEmailShellOptions {
  logoUrl?: string;
  bannerUrl?: string;
  showBanner?: boolean;
  primaryColor?: string;
  footerText?: string;
  baseUrl?: string;
  helpUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
  preferencesUrl?: string;
  unsubscribeUrl?: string;
}

export function wrapBrandedEmailHtml(
  innerHtml: string,
  siteName = 'SHORTLINKU',
  branding?: BrandedEmailShellOptions
): string {
  const raw = String(innerHtml || '');
  const showBanner = branding?.showBanner !== false;
  if (raw.includes('data-shortlinku-email-shell="1"')) {
    return showBanner ? raw : stripHeroBannerFromHtml(raw);
  }
  const cleanSiteName = String(siteName || 'SHORTLINKU').trim() || 'SHORTLINKU';
  const safeBrand = escapeHtmlText(cleanSiteName.toUpperCase());
  const isV2 = isV2ShortlinkuTemplateHtml(raw);

  const cleanBase = String(branding?.baseUrl || '').replace(/\/+$/, '');
  const resolvedFallbackRaw = isV2
    ? raw
    : buildFallbackBrandedEmailHtml({
        innerHtml: raw,
        siteName: escapeHtmlText(cleanSiteName),
        logoUrl: escapeHtmlText(
          normalizeEmailAssetUrl(
            branding?.logoUrl,
            cleanBase,
            cleanBase ? `${cleanBase}${OFFICIAL_GLOBAL_EMAIL_LOGO_PATH}` : OFFICIAL_GLOBAL_EMAIL_LOGO_PATH
          )
        ),
        bannerUrl: escapeHtmlText(
          normalizeEmailAssetUrl(
            branding?.bannerUrl,
            cleanBase,
            cleanBase ? `${cleanBase}${OFFICIAL_GLOBAL_EMAIL_BANNER_PATH}` : OFFICIAL_GLOBAL_EMAIL_BANNER_PATH
          )
        ),
        primaryColor: sanitizeHexColor(branding?.primaryColor, '#2563eb'),
        footerText: escapeHtmlText(
          String(
            branding?.footerText ||
              `© ${new Date().getFullYear()} ${cleanSiteName} · Platform Shortlink & Jaringan Iklan Digital`
          )
            .replace(/\{\{\s*year\s*\}\}/g, String(new Date().getFullYear()))
            .replace(/\{\{\s*siteName\s*\}\}/g, cleanSiteName)
        ),
        helpUrl: escapeHtmlText(sanitizeSafeUrl(branding?.helpUrl || `${cleanBase}/pusat-bantuan`, cleanBase)),
        privacyUrl: escapeHtmlText(sanitizeSafeUrl(branding?.privacyUrl || `${cleanBase}/privacy`, cleanBase)),
        termsUrl: escapeHtmlText(sanitizeSafeUrl(branding?.termsUrl || `${cleanBase}/terms`, cleanBase)),
        preferencesUrl: escapeHtmlText(
          sanitizeSafeUrl(branding?.preferencesUrl || `${cleanBase}/dashboard/pengaturan-akun`, cleanBase)
        ),
        unsubscribeUrl: escapeHtmlText(
          sanitizeSafeUrl(branding?.unsubscribeUrl || `${cleanBase}/pusat-bantuan`, cleanBase)
        ),
      });
  const resolvedFallbackContent = showBanner
    ? resolvedFallbackRaw
    : stripHeroBannerFromHtml(resolvedFallbackRaw);

  return `<!DOCTYPE html>
<html lang="id" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${safeBrand}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .sl-wrap { padding: 12px 6px !important; }
      table[data-shortlinku-template-v2="1"] { width: 100% !important; max-width: 100% !important; border-radius: 10px !important; }
      img { max-width: 100% !important; }
      a { box-sizing: border-box !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <table data-shortlinku-email-shell="1" role="presentation" cellpadding="0" cellspacing="0" width="100%" class="sl-wrap" style="width:100%;background-color:#f1f5f9;padding:24px 12px;">
    <tr>
      <td align="center">
        ${resolvedFallbackContent}
      </td>
    </tr>
  </table>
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
  getContactEmail?: () => string;
  getBaseUrl?: () => string;
  getSettingsSiteUrl?: () => string;
  getEmailTemplates?: () => Partial<AdminEmailTemplatesConfig> | null | undefined;
  getEmailBranding?: () => {
    logoUrl?: string;
    bannerUrl?: string;
    primaryColor?: string;
    headerBgColor?: string;
    footerText?: string;
    applyGlobally?: boolean;
  } | null | undefined;
  buildUnsubscribeUrl?: (email: string) => string;
  onEmailAttempt?: (entry: EmailAttemptLogInput) => void;
  onPermanentDeliveryFailure?: (info: {
    templateKey: string;
    recipient: string;
    detail: string;
    smtpHost: string;
  }) => void;
}) {
  let pendingAutoSmtpPromise: Promise<AutoSmtpConfig | null> | null = null;
  const memoryDedupCache = new Map<string, number>();

  function getEffectiveBaseUrl(overrideBaseUrl?: string): string {
    const candidates = [
      process.env.PUBLIC_APP_URL,
      process.env.SITE_URL,
      deps.getSettingsSiteUrl?.(),
      overrideBaseUrl,
      deps.getBaseUrl?.(),
      process.env.APP_URL,
    ];
    for (const c of candidates) {
      const raw = String(c || '').trim();
      if (!raw || raw === 'MY_APP_URL' || raw === 'null' || raw === 'undefined') continue;
      if (/^https?:\/\//i.test(raw)) {
        try {
          const host = new URL(raw).hostname;
          if (!isPlaceholderOrLoopbackHost(host)) {
            return raw.replace(/\/+$/, '');
          }
        } catch {
          // ignore
        }
      }
    }
    for (const c of candidates) {
      const raw = String(c || '').trim();
      if (!raw || raw === 'MY_APP_URL' || raw === 'null' || raw === 'undefined') continue;
      if (/^https?:\/\//i.test(raw)) {
        return toPublicEmailBaseUrl(raw);
      }
    }
    return '';
  }

  function getEffectiveEmailAssetBaseUrl(overrideBaseUrl?: string): string {
    return resolveEmailAssetBaseUrl({
      reqUrl: overrideBaseUrl || deps.getBaseUrl?.(),
      settingsSiteUrl: deps.getSettingsSiteUrl?.(),
    });
  }

  function resolveTemplate(type: EmailTemplateType, draftTemplate?: Partial<EmailTemplateConfig>): EmailTemplateConfig {
    const custom = deps.getEmailTemplates?.()?.[type];
    const fallback = DEFAULT_EMAIL_TEMPLATES[type] || DEFAULT_EMAIL_TEMPLATES.welcome;
    const baseDesign = {
      ...(fallback.designConfig || {}),
      ...(custom?.designConfig || {}),
      ...(draftTemplate?.designConfig || {}),
    };
    const rawHtml =
      String(draftTemplate?.html || '').trim() ||
      String(custom?.html || '').trim() ||
      fallback.html;
    return {
      subject:
        String(draftTemplate?.subject || '').trim() ||
        String(custom?.subject || '').trim() ||
        fallback.subject,
      html: upgradeEmailTemplateImgHtml(rawHtml),
      enabled:
        draftTemplate?.enabled !== undefined
          ? draftTemplate.enabled !== false
          : custom?.enabled !== undefined
          ? custom.enabled !== false
          : true,
      designConfig: baseDesign,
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
    const incomingPass = String(draft?.pass || '').trim();
    const useSavedPass = !incomingPass || incomingPass === '••••••••' || /^\*+$/.test(incomingPass);
    const src: Partial<AdminSmtpConfig> = draft
      ? {
          ...(saved || {}),
          ...draft,
          pass: useSavedPass ? String(saved?.pass || '') : incomingPass,
        }
      : saved || {};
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
            const retryTransporter = nodemailer.createTransport(buildNodemailerTransportOptions(retryCfg));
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
    dedupKey?: string;
    dedupTtlMinutes?: number;
    skipQueueOnFailure?: boolean;
  }): Promise<EmailSendResult> {
    const cleanRecipient = String(params.to || '').trim();
    const templateType = String(params.templateType || 'system');

    if (!isValidEmailAddress(cleanRecipient)) {
      return {
        status: 'failed',
        detail: `Alamat email penerima tidak valid: "${cleanRecipient || '-'}"`,
      };
    }

    // Deduplication protection
    const dedupTtl = Math.max(1, Number(params.dedupTtlMinutes || 15));
    if (params.dedupKey) {
      const memLast = memoryDedupCache.get(params.dedupKey) || 0;
      if (Date.now() - memLast < dedupTtl * 60 * 1000) {
        return {
          status: 'skipped',
          detail: `Email duplikat dilewati (${params.dedupKey}).`,
          dedupSkipped: true,
        };
      }
      try {
        const dbDup = await pgHasRecentDedupEmail(params.dedupKey, dedupTtl);
        if (dbDup) {
          memoryDedupCache.set(params.dedupKey, Date.now());
          return {
            status: 'skipped',
            detail: `Email duplikat dilewati dari riwayat antrean (${params.dedupKey}).`,
            dedupSkipped: true,
          };
        }
      } catch {
        // Non-fatal if DB lookup unavailable
      }
      memoryDedupCache.set(params.dedupKey, Date.now());
      if (memoryDedupCache.size > 2000) {
        const cutoff = Date.now() - 60 * 60 * 1000;
        for (const [k, ts] of memoryDedupCache.entries()) {
          if (ts < cutoff) memoryDedupCache.delete(k);
        }
      }
    }

    const emitLog = (res: EmailSendResult) => {
      try {
        deps.onEmailAttempt?.({
          templateType,
          recipient: cleanRecipient,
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

    const activeBaseUrl = getEffectiveBaseUrl();
    const activeAssetBaseUrl = getEffectiveEmailAssetBaseUrl();
    const activeBranding = deps.getEmailBranding?.();
    const brandedHtml = wrapBrandedEmailHtml(params.html, deps.getSiteName() || 'SHORTLINKU', {
      baseUrl: activeAssetBaseUrl,
      logoUrl: activeBranding?.logoUrl,
      bannerUrl: activeBranding?.bannerUrl,
      primaryColor: activeBranding?.primaryColor,
      footerText: activeBranding?.footerText,
      unsubscribeUrl: deps.buildUnsubscribeUrl
        ? deps.buildUnsubscribeUrl(cleanRecipient)
        : `${activeBaseUrl}/api/email/unsubscribe?email=${encodeURIComponent(cleanRecipient)}`,
    });
    const queueId = `eq_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const replyToRaw = String(deps.getContactEmail?.() || '').trim();
    const replyToHeader = isValidEmailAddress(replyToRaw) ? replyToRaw : undefined;
    const cidPrepared = await prepareSmtpInlineCidEmail(brandedHtml);

    const attemptSend = async (cfg: ResolvedSmtpTransportConfig) => {
      const transporter = nodemailer.createTransport(buildNodemailerTransportOptions(cfg));
      return await transporter.sendMail({
        from: cfg.from,
        ...(replyToHeader ? { replyTo: replyToHeader } : {}),
        to: cleanRecipient,
        subject: params.subject,
        text: params.text,
        html: cidPrepared.html,
        ...(cidPrepared.attachments.length > 0 ? { attachments: cidPrepared.attachments } : {}),
      });
    };

    try {
      const info = await attemptSend(smtpCfg);
      const rawPreview = nodemailer.getTestMessageUrl(info);
      const previewUrl =
        typeof rawPreview === 'string' && rawPreview.startsWith('http') ? rawPreview : undefined;
      if (params.dedupKey) {
        void pgEnqueueEmail({
          id: queueId,
          templateKey: templateType,
          recipient: cleanRecipient,
          subject: params.subject,
          html: brandedHtml,
          textBody: params.text,
          dedupKey: params.dedupKey,
          status: 'sent',
          attempts: 1,
          maxAttempts: 3,
          sentAt: new Date().toISOString(),
        }).catch(() => {});
      }
      return emitLog({
        status: 'sent',
        detail: `Terkirim melalui ${smtpCfg.host}:${smtpCfg.port} (${smtpCfg.security.toUpperCase()}) ke ${cleanRecipient}`,
        previewUrl,
        messageId: info.messageId || undefined,
        smtpMode: smtpCfg.mode,
        queueId,
        inlineAttachmentsCount: cidPrepared.attachments.length,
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
              detail: `Terkirim melalui ${refreshed.host} ke ${cleanRecipient}`,
              previewUrl,
              messageId: retryInfo.messageId || undefined,
              smtpMode: 'auto_ethereal',
              queueId,
              inlineAttachmentsCount: cidPrepared.attachments.length,
            });
          } catch (retryErr: any) {
            const errMsg = retryErr?.message || 'SMTP delivery failed.';
            if (!params.skipQueueOnFailure && !params.draftSmtp) {
              void pgEnqueueEmail({
                id: queueId,
                templateKey: templateType,
                recipient: cleanRecipient,
                subject: params.subject,
                html: brandedHtml,
                textBody: params.text,
                dedupKey: params.dedupKey,
                status: 'pending',
                attempts: 1,
                maxAttempts: 3,
                lastError: errMsg,
                nextAttemptAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
              }).catch(() => {});
            }
            return emitLog({
              status: 'failed',
              detail: errMsg,
              smtpMode: 'auto_ethereal',
              queueId,
            });
          }
        }
      }
      const errMsg = firstErr?.message || 'SMTP delivery failed.';
      if (!params.skipQueueOnFailure && !params.draftSmtp) {
        void pgEnqueueEmail({
          id: queueId,
          templateKey: templateType,
          recipient: cleanRecipient,
          subject: params.subject,
          html: brandedHtml,
          textBody: params.text,
          dedupKey: params.dedupKey,
          status: 'pending',
          attempts: 1,
          maxAttempts: 3,
          lastError: errMsg,
          nextAttemptAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
        }).catch(() => {});
      }
      return emitLog({
        status: 'failed',
        detail: errMsg,
        smtpMode: smtpCfg.mode,
        queueId,
      });
    }
  }

  async function processRetryQueue(): Promise<number> {
    const dueItems = await pgGetDueEmailQueue(15).catch(() => []);
    if (dueItems.length === 0) return 0;
    const smtpCfg = await resolveActiveSmtpConfig();
    if (!smtpCfg) return 0;

    const replyToRaw = String(deps.getContactEmail?.() || '').trim();
    const replyToHeader = isValidEmailAddress(replyToRaw) ? replyToRaw : undefined;

    let processed = 0;
    for (const item of dueItems) {
      processed += 1;
      try {
        const cidPrepared = await prepareSmtpInlineCidEmail(item.html);
        const transporter = nodemailer.createTransport(buildNodemailerTransportOptions(smtpCfg));
        const info = await transporter.sendMail({
          from: smtpCfg.from,
          ...(replyToHeader ? { replyTo: replyToHeader } : {}),
          to: item.recipient,
          subject: item.subject,
          text: item.textBody,
          html: cidPrepared.html,
          ...(cidPrepared.attachments.length > 0 ? { attachments: cidPrepared.attachments } : {}),
        });
        await pgUpdateEmailQueue({
          id: item.id,
          status: 'sent',
          attempts: item.attempts + 1,
          sentAt: new Date().toISOString(),
        }).catch(() => {});
        deps.onEmailAttempt?.({
          templateType: item.templateKey,
          recipient: item.recipient,
          subject: item.subject,
          status: 'success',
          detail: `Terkirim ulang (retry #${item.attempts + 1}) via ${smtpCfg.host}`,
          smtpMode: smtpCfg.mode,
          messageId: info.messageId || undefined,
          timestamp: new Date().toISOString(),
        });
      } catch (err: any) {
        const nextAttempts = item.attempts + 1;
        const exhausted = nextAttempts >= item.maxAttempts;
        const errMsg = err?.message || 'SMTP retry failed';
        await pgUpdateEmailQueue({
          id: item.id,
          status: exhausted ? 'failed' : 'pending',
          attempts: nextAttempts,
          lastError: errMsg,
          nextAttemptAt: new Date(Date.now() + nextAttempts * 5 * 60 * 1000).toISOString(),
        }).catch(() => {});

        if (exhausted && item.templateKey !== 'admin_email_delivery_failed') {
          deps.onPermanentDeliveryFailure?.({
            templateKey: item.templateKey,
            recipient: item.recipient,
            detail: errMsg,
            smtpHost: `${smtpCfg.host}:${smtpCfg.port}`,
          });
        }
      }
    }
    return processed;
  }

  function buildTemplateRenderOutput(
    type: EmailTemplateType,
    params: {
      to?: string;
      vars?: Record<string, string>;
      baseUrl?: string;
      draftTemplate?: Partial<EmailTemplateConfig>;
    }
  ): {
    template: EmailTemplateConfig;
    subject: string;
    html: string;
    wrappedHtml: string;
    text: string;
    resolvedVars: Record<string, string>;
    baseUrl: string;
    showBanner: boolean;
    assetSources: { logo: 'global' | 'override'; banner: 'global' | 'override' | 'hidden' };
  } {
    const meta = EMAIL_TEMPLATE_META_MAP[type] || EMAIL_TEMPLATE_META_MAP.welcome;
    const tpl = resolveTemplate(type, params.draftTemplate);
    const baseUrl = getEffectiveBaseUrl(params.baseUrl);
    const assetBaseUrl = getEffectiveEmailAssetBaseUrl(params.baseUrl);
    const defaultDesign = getTemplateDefaultDesign(meta.key, assetBaseUrl);
    const globalBranding = deps.getEmailBranding?.();
    const design = tpl.designConfig || {};
    const draftDesign = params.draftTemplate?.designConfig;
    const useGlobalBranding = globalBranding?.applyGlobally !== false;
    const siteName = deps.getSiteName() || 'SHORTLINKU';
    const contactEmail = deps.getContactEmail?.() || 'support@shortlinku.app';
    const cleanTo = String(params.to || contactEmail).trim();
    const yearStr = String(new Date().getFullYear());

    const showBanner =
      draftDesign?.showBanner !== undefined
        ? draftDesign.showBanner !== false
        : design.showBanner !== false;

    const sanitizeCandidate = (val?: string) => {
      const clean = String(val || '').trim();
      if (!clean || isRetiredEmailAssetUrl(clean) || isLegacyFirebaseStorageEmailAssetUrl(clean)) return '';
      return clean;
    };

    const safeGlobalLogo = sanitizeCandidate(globalBranding?.logoUrl) || OFFICIAL_GLOBAL_EMAIL_LOGO_PATH;
    const safeGlobalBanner = sanitizeCandidate(globalBranding?.bannerUrl) || OFFICIAL_GLOBAL_EMAIL_BANNER_PATH;

    const cleanDraftLogo = sanitizeCandidate(draftDesign?.logoUrl);
    const cleanDraftBanner = sanitizeCandidate(draftDesign?.bannerUrl);
    const cleanDesignLogo = sanitizeCandidate(design.logoUrl);
    const cleanDesignBanner = sanitizeCandidate(design.bannerUrl);

    const hasExplicitDesignLogoOverride =
      Boolean(cleanDesignLogo) &&
      !isDefaultCatalogEmailAssetUrl(cleanDesignLogo) &&
      normalizeEmailAssetUrl(cleanDesignLogo, assetBaseUrl) !== normalizeEmailAssetUrl(safeGlobalLogo, assetBaseUrl);
    const hasExplicitDesignBannerOverride =
      Boolean(cleanDesignBanner) &&
      !isDefaultCatalogEmailAssetUrl(cleanDesignBanner) &&
      normalizeEmailAssetUrl(cleanDesignBanner, assetBaseUrl) !== normalizeEmailAssetUrl(safeGlobalBanner, assetBaseUrl);

    const draftLogoOverride =
      cleanDraftLogo &&
      (!useGlobalBranding ||
        (!isDefaultCatalogEmailAssetUrl(cleanDraftLogo) &&
          normalizeEmailAssetUrl(cleanDraftLogo, assetBaseUrl) !== normalizeEmailAssetUrl(safeGlobalLogo, assetBaseUrl)))
        ? cleanDraftLogo
        : undefined;
    const draftBannerOverride =
      cleanDraftBanner &&
      (!useGlobalBranding ||
        (!isDefaultCatalogEmailAssetUrl(cleanDraftBanner) &&
          normalizeEmailAssetUrl(cleanDraftBanner, assetBaseUrl) !== normalizeEmailAssetUrl(safeGlobalBanner, assetBaseUrl)))
        ? cleanDraftBanner
        : undefined;

    const explicitVarLogo =
      sanitizeCandidate(params.vars?.logoUrl) && !isDefaultCatalogEmailAssetUrl(params.vars?.logoUrl)
        ? sanitizeCandidate(params.vars?.logoUrl)
        : undefined;
    const explicitVarBanner =
      sanitizeCandidate(params.vars?.bannerUrl) && !isDefaultCatalogEmailAssetUrl(params.vars?.bannerUrl)
        ? sanitizeCandidate(params.vars?.bannerUrl)
        : undefined;

    const rawLogoCandidate =
      draftLogoOverride ||
      explicitVarLogo ||
      (useGlobalBranding
        ? hasExplicitDesignLogoOverride
          ? cleanDesignLogo
          : safeGlobalLogo
        : cleanDesignLogo || safeGlobalLogo);
    const rawBannerCandidate =
      draftBannerOverride ||
      explicitVarBanner ||
      (useGlobalBranding
        ? hasExplicitDesignBannerOverride
          ? cleanDesignBanner
          : safeGlobalBanner
        : cleanDesignBanner || safeGlobalBanner);

    const fallbackLogoUrl = assetBaseUrl
      ? buildEmailAssetFileUrl(assetBaseUrl, EMAIL_WELCOME_LOGO_FILE)
      : OFFICIAL_GLOBAL_EMAIL_LOGO_PATH;
    const fallbackBannerUrl = assetBaseUrl
      ? buildEmailAssetFileUrl(assetBaseUrl, EMAIL_GLOBAL_BANNER_FILE)
      : OFFICIAL_GLOBAL_EMAIL_BANNER_PATH;

    const resolvedLogoUrl = normalizeEmailAssetUrl(rawLogoCandidate, assetBaseUrl, fallbackLogoUrl);
    const resolvedBannerUrl = normalizeEmailAssetUrl(rawBannerCandidate, assetBaseUrl, fallbackBannerUrl);

    const logoSource: 'global' | 'override' =
      draftLogoOverride || explicitVarLogo || (!useGlobalBranding && Boolean(cleanDesignLogo)) || hasExplicitDesignLogoOverride
        ? 'override'
        : 'global';
    const bannerSource: 'global' | 'override' | 'hidden' = !showBanner
      ? 'hidden'
      : draftBannerOverride || explicitVarBanner || (!useGlobalBranding && Boolean(cleanDesignBanner)) || hasExplicitDesignBannerOverride
      ? 'override'
      : 'global';

    let resolvedCtaUrl = normalizeEmailLinkUrl(
      String(params.vars?.ctaUrl || design.ctaUrl || defaultDesign.ctaUrl),
      baseUrl,
      defaultDesign.ctaUrl
    );

    if (isPasswordResetTemplateKey(type)) {
      const configuredResetTemplate = normalizeEmailLinkUrl(
        String(design.ctaUrl || defaultDesign.ctaUrl),
        baseUrl,
        defaultDesign.ctaUrl
      );
      const tokenVal = String(
        params.vars?.resetToken || extractResetTokenFromUrl(params.vars?.resetUrl) || ''
      ).trim();
      const rawResetUrl = String(params.vars?.resetUrl || '').trim();
      resolvedCtaUrl = resolvePasswordResetCtaWithToken(
        configuredResetTemplate,
        baseUrl,
        tokenVal,
        rawResetUrl && !isLoginRedirectUrl(rawResetUrl) ? rawResetUrl : undefined
      );
    } else if (isPasswordChangedTemplateKey(type)) {
      const candidate = String(design.ctaUrl || params.vars?.ctaUrl || defaultDesign.ctaUrl).trim();
      const lowered = candidate.toLowerCase();
      const hasPasswordActionLink =
        lowered.includes('/reset-password') ||
        lowered.includes('/pengaturan-akun') ||
        isLoginRedirectUrl(candidate);
      resolvedCtaUrl = hasPasswordActionLink
        ? `${baseUrl}/contact`
        : normalizeEmailLinkUrl(candidate, baseUrl, `${baseUrl}/contact`);
    }

    const rawFooterTemplate = String(
      params.vars?.footerText ||
        design.footerText ||
        (globalBranding?.applyGlobally !== false ? globalBranding?.footerText : '') ||
        defaultDesign.footerText
    ).trim();
    const resolvedFooterText = rawFooterTemplate
      .replace(/\{\{\s*year\s*\}\}/g, yearStr)
      .replace(/\{\{\s*siteName\s*\}\}/g, siteName);

    const resolvedVars: Record<string, string> = {
      siteName,
      contactEmail,
      year: yearStr,
      footerText: resolvedFooterText,
      helpUrl: `${baseUrl}/pusat-bantuan`,
      privacyUrl: `${baseUrl}/privacy`,
      termsUrl: `${baseUrl}/terms`,
      preferencesUrl: `${baseUrl}/${meta?.roleGroup === 'advertiser' ? 'advertiser/dashboard/pengaturan-akun' : meta?.roleGroup === 'admin' ? 'admin/dashboard' : 'dashboard/pengaturan-akun'}`,
      unsubscribeUrl: deps.buildUnsubscribeUrl
        ? deps.buildUnsubscribeUrl(cleanTo)
        : `${baseUrl}/api/email/unsubscribe?email=${encodeURIComponent(cleanTo)}`,
      ...(params.vars || {}),
      logoUrl: resolvedLogoUrl,
      bannerUrl: resolvedBannerUrl,
      primaryColor: sanitizeHexColor(
        design.primaryColor ||
          (globalBranding?.applyGlobally !== false ? globalBranding?.primaryColor : undefined) ||
          defaultDesign.primaryColor,
        defaultDesign.primaryColor
      ),
      ctaText: String(params.vars?.ctaText || design.ctaText || defaultDesign.ctaText),
      ctaUrl: resolvedCtaUrl,
      ...(isPasswordResetTemplateKey(type) ? { resetUrl: resolvedCtaUrl } : {}),
    };

    if (!resolvedVars.loginUrl) resolvedVars.loginUrl = `${baseUrl}/login`;
    if (!resolvedVars.dashboardUrl) resolvedVars.dashboardUrl = resolvedVars.ctaUrl;
    if (!resolvedVars.billingUrl) resolvedVars.billingUrl = `${baseUrl}/advertiser/dashboard/saldo-invoice`;
    if (!resolvedVars.securityUrl) resolvedVars.securityUrl = resolvedVars.preferencesUrl;

    const rendered = renderEmailTemplate(tpl, resolvedVars, baseUrl);
    const finalInnerHtml = showBanner ? rendered.html : stripHeroBannerFromHtml(rendered.html);
    const finalText = showBanner ? rendered.text : htmlToPlainText(finalInnerHtml);
    const wrappedHtml = wrapBrandedEmailHtml(finalInnerHtml, siteName, {
      baseUrl: assetBaseUrl || baseUrl,
      logoUrl: resolvedLogoUrl,
      bannerUrl: resolvedBannerUrl,
      showBanner,
      primaryColor: resolvedVars.primaryColor,
      footerText: resolvedFooterText,
      helpUrl: resolvedVars.helpUrl,
      privacyUrl: resolvedVars.privacyUrl,
      termsUrl: resolvedVars.termsUrl,
      preferencesUrl: resolvedVars.preferencesUrl,
      unsubscribeUrl: resolvedVars.unsubscribeUrl,
    });
    return {
      template: tpl,
      subject: rendered.subject,
      html: finalInnerHtml,
      wrappedHtml,
      text: finalText,
      resolvedVars,
      baseUrl,
      showBanner,
      assetSources: { logo: logoSource, banner: bannerSource },
    };
  }

  function renderTemplatePreview(
    type: EmailTemplateType,
    params?: {
      to?: string;
      vars?: Record<string, string>;
      baseUrl?: string;
      draftTemplate?: Partial<EmailTemplateConfig>;
    }
  ) {
    const out = buildTemplateRenderOutput(type, params || {});
    return {
      subject: out.subject,
      html: out.wrappedHtml,
      innerHtml: out.html,
      text: out.text,
      logoUrl: out.resolvedVars.logoUrl,
      bannerUrl: out.resolvedVars.bannerUrl,
      ctaUrl: out.resolvedVars.ctaUrl,
      primaryColor: out.resolvedVars.primaryColor,
      baseUrl: out.baseUrl,
      showBanner: out.showBanner,
      assetSources: out.assetSources,
    };
  }

  async function sendTemplatedEmail(
    type: EmailTemplateType,
    params: {
      to: string;
      vars?: Record<string, string>;
      baseUrl?: string;
      dedupKey?: string;
      dedupTtlMinutes?: number;
      draftTemplate?: Partial<EmailTemplateConfig>;
      draftSmtp?: Partial<AdminSmtpConfig>;
      skipPromoOptOutCheck?: boolean;
      skipEnabledCheck?: boolean;
    }
  ): Promise<EmailSendResult> {
    const meta = EMAIL_TEMPLATE_META_MAP[type];
    const tpl = resolveTemplate(type, params.draftTemplate);

    if (!params.skipEnabledCheck && tpl.enabled === false) {
      return {
        status: 'skipped',
        detail: `Template '${type}' sedang dinonaktifkan oleh Admin.`,
      };
    }

    const cleanTo = String(params.to || '').trim();
    if (!isValidEmailAddress(cleanTo)) {
      return {
        status: 'failed',
        detail: `Alamat email tidak valid: ${cleanTo}`,
      };
    }

    if (meta?.isPromotional && !params.skipPromoOptOutCheck) {
      const pref = await pgGetEmailPreference(cleanTo).catch(() => null);
      if (pref?.promoOptOut) {
        return {
          status: 'skipped',
          detail: `Pengguna ${cleanTo} memilih berhenti berlangganan email promo/pengumuman.`,
        };
      }
    }

    const rendered = buildTemplateRenderOutput(type, {
      to: cleanTo,
      vars: params.vars,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
    });
    return sendEmail({
      to: cleanTo,
      subject: rendered.subject,
      html: rendered.wrappedHtml,
      text: rendered.text,
      draftSmtp: params.draftSmtp,
      templateType: type,
      dedupKey: params.dedupKey,
      dedupTtlMinutes: params.dedupTtlMinutes,
      skipQueueOnFailure: Boolean(params.draftSmtp || params.draftTemplate),
    });
  }

  // --- Convenience Typed Helpers (backward compatible + full 65-template routing) ---
  async function sendRegistrationActivationEmail(params: {
    to: string;
    fullName: string;
    username: string;
    role: string;
    activationUrl: string;
    expiresHours?: number;
    baseUrl?: string;
  }): Promise<EmailSendResult> {
    const isAdv = String(params.role || '').toLowerCase() === 'advertiser';
    const tplKey: EmailTemplateType = isAdv ? 'adv_email_verification' : 'pub_email_verification';
    return sendTemplatedEmail(tplKey, {
      to: params.to,
      baseUrl: params.baseUrl,
      vars: {
        fullName: params.fullName || params.username || 'Pengguna',
        username: params.username || 'user',
        email: params.to,
        role: String(params.role || 'publisher').toUpperCase(),
        activationUrl: params.activationUrl,
        ctaUrl: params.activationUrl,
        expiresHours: String(params.expiresHours || 24),
      },
    });
  }

  async function sendWelcomeEmail(params: {
    to: string;
    fullName: string;
    username: string;
    role: string;
    loginUrl: string;
    contactEmail?: string;
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const isAdv = String(params.role || '').toLowerCase() === 'advertiser';
    const tplKey: EmailTemplateType = isAdv && !params.draftTemplate ? 'adv_welcome' : 'welcome';
    return sendTemplatedEmail(tplKey, {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      dedupKey: !params.draftTemplate ? `welcome:${params.to.toLowerCase()}:${tplKey}` : undefined,
      dedupTtlMinutes: 1440,
      vars: {
        fullName: params.fullName || params.username || 'Pengguna',
        username: params.username || 'user',
        email: params.to,
        role: String(params.role || 'publisher').toUpperCase(),
        loginUrl: params.loginUrl,
        ctaUrl: params.loginUrl,
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
    });
  }

  async function sendPasswordResetNotificationEmail(params: {
    to: string;
    fullName: string;
    resetUrl: string;
    resetToken?: string;
    requestedAt?: string;
    ipMasked?: string;
    role?: string;
    contactEmail?: string;
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const isAdv = String(params.role || '').toLowerCase() === 'advertiser';
    const tplKey: EmailTemplateType = isAdv && !params.draftTemplate ? 'adv_password_reset' : 'password_reset';
    const extractedToken = String(params.resetToken || extractResetTokenFromUrl(params.resetUrl) || '').trim();
    return sendTemplatedEmail(tplKey, {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      vars: {
        fullName: params.fullName || params.to.split('@')[0] || 'Pengguna',
        email: params.to,
        resetUrl: params.resetUrl,
        ...(extractedToken ? { resetToken: extractedToken } : {}),
        requestedAt: params.requestedAt || new Date().toLocaleString('id-ID'),
        ipMasked: params.ipMasked || '-',
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
    });
  }

  async function sendAccountSuspensionAlertEmail(params: {
    to: string;
    fullName: string;
    username: string;
    suspendDays: number;
    suspendedUntil: string;
    reason: string;
    accountStatus?: string;
    contactEmail?: string;
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const untilFormatted = params.suspendedUntil
      ? new Date(params.suspendedUntil).toLocaleString('id-ID', {
          dateStyle: 'full',
          timeStyle: 'short',
        })
      : params.suspendDays > 0
      ? `${params.suspendDays} hari ke depan`
      : 'Berlaku Saat Ini';
    return sendTemplatedEmail('account_suspension', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      vars: {
        fullName: params.fullName || params.username || 'Pengguna',
        username: params.username || 'user',
        email: params.to,
        accountStatus: params.accountStatus || `SUSPENDED (${params.suspendDays || 7} Hari)`,
        suspendDays: String(params.suspendDays || 0),
        suspendedUntil: untilFormatted,
        reason: params.reason || 'Pembaruan status moderasi akun Shortlinku.',
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    return sendTemplatedEmail('publisher_payout_proof', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      dedupKey: !params.draftTemplate ? `payout_proof:${params.withdrawalId}` : undefined,
      dedupTtlMinutes: 1440,
      vars: {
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
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    role?: string;
    contactEmail?: string;
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const isAdv = String(params.role || '').toLowerCase() === 'advertiser';
    const isPurePassword = String(params.changeType || '').toLowerCase() === 'kata sandi';
    const tplKey: EmailTemplateType = params.draftTemplate
      ? 'password_email_change'
      : isAdv
      ? isPurePassword
        ? 'adv_password_changed'
        : 'adv_account_updated'
      : isPurePassword
      ? 'pub_password_changed'
      : 'password_email_change';

    return sendTemplatedEmail(tplKey, {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      vars: {
        fullName: params.fullName || params.username || 'Pengguna',
        username: params.username || 'user',
        email: params.to,
        changeType: params.changeType || 'Kata Sandi & Email',
        newEmail: params.newEmail || params.to,
        changedAt: params.changedAt || new Date().toLocaleString('id-ID'),
        ipMasked: params.ipMasked || '-',
        deviceInfo: params.deviceInfo || 'Perangkat Terverifikasi',
        securityUrl: params.securityUrl,
        ...(isPasswordChangedTemplateKey(tplKey) ? {} : { ctaUrl: params.securityUrl }),
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    return sendTemplatedEmail('advertiser_invoice', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      dedupKey: !params.draftTemplate ? `adv_invoice:${params.invoiceId}` : undefined,
      dedupTtlMinutes: 60,
      vars: {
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
        ctaUrl: params.billingUrl,
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    return sendTemplatedEmail('advertiser_payment_proof', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      dedupKey: !params.draftTemplate ? `adv_paid:${params.invoiceId}` : undefined,
      dedupTtlMinutes: 1440,
      vars: {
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
        ctaUrl: params.billingUrl,
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    return sendTemplatedEmail('suspicious_device', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      vars: {
        fullName: params.fullName || params.username || 'Pengguna',
        username: params.username || 'user',
        email: params.to,
        reason: params.reason || 'Terdeteksi aktivitas perangkat mencurigakan / traffic tidak wajar.',
        deviceInfo: params.deviceInfo || 'Unknown Device',
        ipMasked: params.ipMasked || '-',
        country: params.country || 'ID',
        detectedAt: params.detectedAt || new Date().toLocaleString('id-ID'),
        securityUrl: params.securityUrl,
        ctaUrl: params.securityUrl,
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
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
    role?: string;
    contactEmail?: string;
    baseUrl?: string;
    draftTemplate?: Partial<EmailTemplateConfig>;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    const isAdv = String(params.role || '').toLowerCase() === 'advertiser';
    const tplKey: EmailTemplateType = isAdv && !params.draftTemplate ? 'adv_new_login' : 'suspicious_login';
    return sendTemplatedEmail(tplKey, {
      to: params.to,
      baseUrl: params.baseUrl,
      draftTemplate: params.draftTemplate,
      draftSmtp: params.draftSmtp,
      vars: {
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
        ctaUrl: params.securityUrl,
        ...(params.contactEmail ? { contactEmail: params.contactEmail } : {}),
      },
    });
  }

  async function sendAdvertiserLowBalanceAlertEmail(params: {
    to: string;
    fullName: string;
    currentBalanceUsd: string;
    thresholdUsd: string;
    billingUrl: string;
    isTest?: boolean;
    baseUrl?: string;
    draftSmtp?: Partial<AdminSmtpConfig>;
  }): Promise<EmailSendResult> {
    return sendTemplatedEmail('adv_low_balance', {
      to: params.to,
      baseUrl: params.baseUrl,
      draftSmtp: params.draftSmtp,
      skipEnabledCheck: Boolean(params.isTest),
      vars: {
        fullName: params.fullName || 'Advertiser',
        currentBalanceUsd: params.currentBalanceUsd,
        thresholdUsd: params.thresholdUsd,
        billingUrl: params.billingUrl,
        ctaUrl: params.billingUrl,
      },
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
    processRetryQueue,
    renderTemplatePreview,
    sendTemplatedEmail,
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
    sendAdvertiserLowBalanceAlertEmail,
  };
}

export type SystemEmailService = ReturnType<typeof createSystemEmailService>;
