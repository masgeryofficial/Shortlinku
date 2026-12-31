// Workers-Native Email Service (HTTP Resend API + Staging Dry-Run + D1 Templates + D1 Analytics Logs)
// Zero nodemailer, zero node:fs dependencies.

import { parseCsvList, sendEmailViaHttpApi } from "../helpers";
import type { WorkerEnv } from "../router";
import { kvGet, safeJsonParse } from "../dal/d1Entities";

export interface EmailDispatchOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  templateType?: string;
  dedupKey?: string;
  extra?: Record<string, unknown>;
}

export async function logEmailToD1(
  env: WorkerEnv,
  entry: {
    templateType: string;
    recipient: string;
    subject: string;
    status: string;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  if (!env.DB_ANALYTICS) return;
  const id = `eml_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`;
  await env.DB_ANALYTICS
    .prepare(
      `INSERT INTO email_logs (id, template_type, recipient, subject, status, data, timestamp_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      entry.templateType,
      entry.recipient,
      entry.subject.slice(0, 300),
      entry.status,
      JSON.stringify(entry.data || {}),
      Date.now(),
    )
    .all()
    .catch(() => {});
}

export async function dispatchWorkerEmail(
  env: WorkerEnv,
  opts: EmailDispatchOptions,
): Promise<{ ok: boolean; delivered: boolean; dryRun?: boolean; error?: string }> {
  const isStaging = env.APP_RUNTIME_ENV === "staging";
  const dryRun =
    env.EMAIL_DRY_RUN !== undefined
      ? String(env.EMAIL_DRY_RUN).toLowerCase() === "true"
      : isStaging;

  let apiKey = String(env.RESEND_API_KEY || "").trim();
  let fromAddr = String(env.EMAIL_FROM || "Shortlinku <noreply@shortlinku.com>").trim();
  if (!apiKey && env.DB_CORE) {
    const integ = await kvGet<Record<string, unknown>>(env.DB_CORE, "integrations_config", {});
    const smtpCfg = safeJsonParse<Record<string, unknown>>(integ?.smtp, {});
    if (typeof smtpCfg?.resendApiKey === "string" && smtpCfg.resendApiKey.trim()) {
      apiKey = smtpCfg.resendApiKey.trim();
    }
    if (typeof smtpCfg?.fromEmail === "string" && smtpCfg.fromEmail.trim()) {
      fromAddr = smtpCfg.fromEmail.trim();
    }
  }

  const res = await sendEmailViaHttpApi({
    apiKey,
    allowedEndpointHosts: parseCsvList(env.ALLOWED_EMAIL_API_HOSTS),
    from: fromAddr,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    text: opts.text,
    dryRun,
    isStaging,
    allowedRecipients: parseCsvList(env.STAGING_EMAIL_ALLOWLIST),
  });

  await logEmailToD1(env, {
    templateType: opts.templateType || "transactional",
    recipient: opts.to,
    subject: opts.subject,
    status: res.delivered ? "sent" : res.dryRun ? "dry_run" : "failed",
    data: { error: res.error, providerId: res.id, ...(opts.extra || {}) },
  });

  return {
    ok: res.ok || Boolean(res.dryRun),
    delivered: res.delivered,
    dryRun: res.dryRun,
    error: res.error,
  };
}

export async function renderAndSendTemplatedEmail(
  env: WorkerEnv,
  templateKey: string,
  to: string,
  vars: Record<string, string | number>,
): Promise<{ ok: boolean; delivered: boolean; dryRun?: boolean; error?: string }> {
  let subject = `Notifikasi Shortlinku (${templateKey})`;
  let html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;"><h2>Shortlinku</h2><p>${Object.entries(vars)
    .map(([k, v]) => `<strong>${k}:</strong> ${String(v)}`)
    .join("<br/>")}</p></div>`;

  if (env.DB_CORE) {
    const tpl = await env.DB_CORE
      .prepare(`SELECT subject, html, enabled FROM email_templates WHERE template_key = ? LIMIT 1`)
      .bind(templateKey)
      .first<{ subject?: string; html?: string; enabled?: number }>()
      .catch(() => null);
    if (tpl) {
      if (tpl.enabled === 0) {
        return { ok: true, delivered: false, dryRun: true, error: "Template disabled" };
      }
      if (tpl.subject) subject = tpl.subject;
      if (tpl.html) html = tpl.html;
    }
  }

  for (const [k, v] of Object.entries(vars)) {
    const re = new RegExp(`{{\\s*${k}\\s*}}`, "g");
    subject = subject.replace(re, String(v));
    html = html.replace(re, String(v));
  }

  return await dispatchWorkerEmail(env, {
    to,
    subject,
    html,
    templateType: templateKey,
  });
}
