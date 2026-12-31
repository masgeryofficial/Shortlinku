// Workers-native Website Scanner (Replaces node:http, node:https, node:dns, node:net with Web Fetch + DoH + SSRF Protection)

import {
  isBlockedHostname,
  isPrivateOrReservedIp,
  isValidIpAddress,
  verifyHostResolvesPublicOnly,
} from "../helpers";
import { sha256Hex } from "../security/guard";

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

export interface WebsiteScanFinding {
  category: string;
  severity: "high" | "medium";
  evidence: string;
}

export interface WebsiteScanResult {
  ok: boolean;
  recommendation: "approved" | "manual_review" | "needs_improvement";
  scannedAt: string;
  policyVersion: string;
  pageTitle: string;
  textLength: number;
  contentHash: string;
  findings: WebsiteScanFinding[];
  error?: string;
}

export async function isOutboundUrlSafe(
  rawUrl: string,
): Promise<{ safe: boolean; url?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { safe: false, reason: "Format URL tidak valid." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { safe: false, reason: "Hanya protokol HTTP/HTTPS yang diizinkan." };
  }
  if (parsed.username || parsed.password) {
    return { safe: false, reason: "Kredensial dalam URL dilarang." };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const unbracketed = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isValidIpAddress(unbracketed) !== 0) {
    if (isPrivateOrReservedIp(unbracketed)) {
      return { safe: false, reason: "Alamat IP privat/internal tidak diizinkan (SSRF blocked)." };
    }
  } else {
    if (isBlockedHostname(host)) {
      return { safe: false, reason: "Hostname diblokir demi keamanan (SSRF blocked)." };
    }
    const dnsCheck = await verifyHostResolvesPublicOnly(host);
    if (!dnsCheck.ok) {
      return { safe: false, reason: dnsCheck.error || "DNS tidak mengarah ke IP publik." };
    }
  }
  return { safe: true, url: parsed };
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function extractPage(html: string): { title: string; text: string } {
  const title = decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

  const text = decodeHtml(
    html
      .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();

  return { title, text };
}

function inspectContent(text: string): WebsiteScanFinding[] {
  const findings: WebsiteScanFinding[] = [];
  const normalized = text.toLowerCase();

  const checks: Array<{
    category: string;
    severity: "high" | "medium";
    patterns: RegExp[];
    evidence: string;
  }> = [
    {
      category: "phishing_or_scam",
      severity: "high",
      patterns: [
        /verify your account.{0,80}send.{0,40}password/i,
        /kirim.{0,40}password.{0,60}rekening/i,
        /menangkan hadiah.{0,80}bayar biaya/i,
        /jaminan keuntungan.{0,60}tanpa risiko/i,
      ],
      evidence: "Ditemukan pola ajakan yang berpotensi menipu atau mencuri kredensial.",
    },
    {
      category: "illegal_activity",
      severity: "high",
      patterns: [
        /jual beli.{0,30}(narkoba|obat terlarang|dokumen palsu)/i,
        /jasa.{0,30}(peretasan akun|pencurian data|pemalsuan dokumen)/i,
      ],
      evidence: "Ditemukan indikasi penawaran aktivitas ilegal.",
    },
    {
      category: "gambling",
      severity: "medium",
      patterns: [
        /(situs|link|daftar).{0,30}(judi online|slot gacor|togel online)/i,
        /(deposit|tarik dana).{0,50}(slot|togel|judi)/i,
      ],
      evidence: "Ditemukan pola promosi perjudian yang perlu ditinjau.",
    },
    {
      category: "malware_or_phishing",
      severity: "medium",
      patterns: [
        /unduh.{0,40}(apk mod|aplikasi bajakan).{0,50}(nonaktifkan|matikan).{0,30}(antivirus|play protect)/i,
        /masukkan.{0,40}(otp|kode verifikasi).{0,50}(keamanan akun|hadiah)/i,
      ],
      evidence: "Ditemukan pola yang berpotensi mengarahkan pengguna ke aktivitas berbahaya.",
    },
    {
      category: "adult_content",
      severity: "medium",
      patterns: [
        /(video|foto|konten).{0,30}(porno|seks eksplisit)/i,
        /(pornografi|konten seksual eksplisit)/i,
      ],
      evidence: "Ditemukan indikasi promosi konten seksual eksplisit.",
    },
  ];

  for (const check of checks) {
    if (check.patterns.some((pattern) => pattern.test(normalized))) {
      findings.push({
        category: check.category,
        severity: check.severity,
        evidence: check.evidence,
      });
    }
  }

  return findings;
}

export async function scanWebsiteUrl(rawUrl: string): Promise<WebsiteScanResult> {
  const scannedAt = new Date().toISOString();
  try {
    let currentUrl = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
    let htmlBody = "";

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const check = await isOutboundUrlSafe(currentUrl);
      if (!check.safe || !check.url) {
        return {
          ok: false,
          recommendation: "manual_review",
          scannedAt,
          policyVersion: "cf-worker-1.0",
          pageTitle: "",
          textLength: 0,
          contentHash: "",
          findings: [],
          error: check.reason || "URL diblokir.",
        };
      }

      const resp = await fetch(check.url.toString(), {
        method: "GET",
        headers: {
          "User-Agent": "Shortlinku-WebsiteScanner/1.0",
          Accept: "text/html,application/xhtml+xml",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (!loc) break;
        currentUrl = new URL(loc, check.url).toString();
        continue;
      }

      if (!resp.ok) {
        return {
          ok: false,
          recommendation: "manual_review",
          scannedAt,
          policyVersion: "cf-worker-1.0",
          pageTitle: "",
          textLength: 0,
          contentHash: "",
          findings: [],
          error: `Website merespons HTTP ${resp.status}.`,
        };
      }

      const buf = await resp.arrayBuffer();
      htmlBody = new TextDecoder().decode(buf.slice(0, MAX_BYTES));
      break;
    }

    const { title, text } = extractPage(htmlBody);
    const findings = inspectContent(`${title} ${text}`);
    const contentHash = await sha256Hex(text.slice(0, 10000));
    const hasHigh = findings.some((f) => f.severity === "high");
    const recommendation: WebsiteScanResult["recommendation"] = hasHigh
      ? "needs_improvement"
      : findings.length > 0 || text.length < 100
        ? "manual_review"
        : "approved";

    return {
      ok: true,
      recommendation,
      scannedAt,
      policyVersion: "cf-worker-1.0",
      pageTitle: title,
      textLength: text.length,
      contentHash,
      findings,
    };
  } catch (err) {
    return {
      ok: false,
      recommendation: "manual_review",
      scannedAt,
      policyVersion: "cf-worker-1.0",
      pageTitle: "",
      textLength: 0,
      contentHash: "",
      findings: [],
      error: err instanceof Error ? err.message : "Pemindaian website gagal.",
    };
  }
}
