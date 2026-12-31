/**
 * Workers-native utility adapters replacing Node.js OS APIs
 * (net.isIP, dns.promises.lookup, Firebase OAuth proxy, and HTTP email delivery).
 *
 * Security model note:
 * Cloudflare Workers fetch() performs DNS resolution at connect time without
 * IP pinning. DoH checks alone cannot mathematically eliminate DNS rebinding.
 * Therefore, outbound requests MUST enforce exact HTTPS host allowlists via
 * validateTrustedOutboundUrl() as the primary SSRF control, with DoH public-IP
 * verification and manual redirect checking as defense-in-depth.
 */

const FIREBASE_PROJECT_ID_RE = /^[a-z0-9-]{4,63}$/;
const DEFAULT_ALLOWED_EMAIL_API_HOSTS = ["api.resend.com"];

const IPV4_BLOCKED_CIDRS: ReadonlyArray<readonly [number, number]> = [
  [ipv4BytesToUint32(0, 0, 0, 0), 8],       // "This" network (RFC 1122)
  [ipv4BytesToUint32(10, 0, 0, 0), 8],      // Private RFC 1918
  [ipv4BytesToUint32(100, 64, 0, 0), 10],   // CGNAT RFC 6598
  [ipv4BytesToUint32(127, 0, 0, 0), 8],     // Loopback RFC 1122
  [ipv4BytesToUint32(169, 254, 0, 0), 16],  // Link-local / Cloud metadata
  [ipv4BytesToUint32(172, 16, 0, 0), 12],   // Private RFC 1918
  [ipv4BytesToUint32(192, 0, 0, 0), 24],    // IETF protocol assignments
  [ipv4BytesToUint32(192, 0, 2, 0), 24],    // TEST-NET-1
  [ipv4BytesToUint32(192, 88, 99, 0), 24],  // 6to4 relay anycast (deprecated)
  [ipv4BytesToUint32(192, 168, 0, 0), 16],  // Private RFC 1918
  [ipv4BytesToUint32(198, 18, 0, 0), 15],   // Benchmarking RFC 2544
  [ipv4BytesToUint32(198, 51, 100, 0), 24], // TEST-NET-2
  [ipv4BytesToUint32(203, 0, 113, 0), 24],  // TEST-NET-3
  [ipv4BytesToUint32(224, 0, 0, 0), 4],     // Multicast
  [ipv4BytesToUint32(240, 0, 0, 0), 4],     // Reserved & Broadcast 255.255.255.255
];

const IPV6_BLOCKED_CIDRS: ReadonlyArray<readonly [bigint, number]> = [
  [0n, 128],                         // ::/128 Unspecified
  [1n, 128],                         // ::1/128 Loopback
  [0n, 96],                          // ::/96 Deprecated IPv4-compatible
  [0xffff00000000n, 96],             // ::ffff:0:0/96 IPv4-mapped IPv6
  [0xffff0000000000000000n, 96],     // ::ffff:0:0:0/96 IPv4-translated
  [0x0064ff9b000000000000000000000000n, 96], // 64:ff9b::/96 NAT64 well-known prefix
  [0x0064ff9b000100000000000000000000n, 48], // 64:ff9b:1::/48 NAT64 local-use
  [0x01000000000000000000000000000000n, 64], // 100::/64 Discard-only
  [0x20010000000000000000000000000000n, 32], // 2001::/32 Teredo tunneling
  [0x20010db8000000000000000000000000n, 32], // 2001:db8::/32 Documentation
  [0x20020000000000000000000000000000n, 16], // 2002::/16 6to4
  [0xfc000000000000000000000000000000n, 7],  // fc00::/7 Unique Local (ULA)
  [0xfe800000000000000000000000000000n, 10], // fe80::/10 Link-local (fe80-febf)
  [0xfec00000000000000000000000000000n, 10], // fec0::/10 Deprecated site-local
  [0xff000000000000000000000000000000n, 8],  // ff00::/8 Multicast
];

function ipv4BytesToUint32(a: number, b: number, c: number, d: number): number {
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return ipv4BytesToUint32(nums[0], nums[1], nums[2], nums[3]);
}

function isIpv4InCidr(addr: number, base: number, prefixLen: number): boolean {
  if (prefixLen === 0) return true;
  const mask = (0xffffffff << (32 - prefixLen)) >>> 0;
  return (addr & mask) === (base & mask);
}

function isIpv6InCidr(addr: bigint, base: bigint, prefixLen: number): boolean {
  const shift = BigInt(128 - prefixLen);
  return (addr >> shift) === (base >> shift);
}

function parseIpv6Side(side: string): number[] | null {
  if (!side) return [];
  const rawParts = side.split(":");
  const groups: number[] = [];

  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (!part) return null;
    if (part.includes(".")) {
      // Embedded IPv4 is only legal in the final position.
      if (i !== rawParts.length - 1) return null;
      const v4 = parseIpv4ToUint32(part);
      if (v4 === null) return null;
      groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      groups.push(parseInt(part, 16));
    }
  }

  return groups;
}

function parseIpv6ToBigInt(ip: string): bigint | null {
  if (!ip || !ip.includes(":") || ip.includes(":::") || ip.includes("%")) {
    return null;
  }
  if (/\s/.test(ip)) return null;

  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = parseIpv6Side(doubleColonParts[0]);
  if (left === null) return null;

  let fullGroups: number[];
  if (doubleColonParts.length === 2) {
    const right = parseIpv6Side(doubleColonParts[1]);
    if (right === null) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    fullGroups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    fullGroups = left;
  }

  if (fullGroups.length !== 8) return null;
  let value = 0n;
  for (const group of fullGroups) {
    value = (value << 16n) | BigInt(group & 0xffff);
  }
  return value;
}

export function isValidIpv4(ip: string): boolean {
  return parseIpv4ToUint32(ip) !== null;
}

export function isValidIpv6(ip: string): boolean {
  return parseIpv6ToBigInt(ip) !== null;
}

export function isValidIpAddress(value: string): 0 | 4 | 6 {
  const clean = String(value || "").trim().toLowerCase();
  if (!clean) return 0;
  if (parseIpv4ToUint32(clean) !== null) return 4;
  if (parseIpv6ToBigInt(clean) !== null) return 6;
  return 0;
}

/**
 * Returns true for any private, loopback, link-local, multicast, unspecified,
 * IPv4-mapped, NAT64, 6to4, Teredo, documentation, or reserved IP — and FAILS CLOSED
 * (returns true) for any malformed, empty, or unrecognized input.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = String(ip || "").trim().toLowerCase();
  if (!clean) return true;

  const v4 = parseIpv4ToUint32(clean);
  if (v4 !== null) {
    return IPV4_BLOCKED_CIDRS.some(([base, prefix]) =>
      isIpv4InCidr(v4, base, prefix),
    );
  }

  const v6 = parseIpv6ToBigInt(clean);
  if (v6 !== null) {
    return IPV6_BLOCKED_CIDRS.some(([base, prefix]) =>
      isIpv6InCidr(v6, base, prefix),
    );
  }

  // Fail-closed: reject any format that cannot be parsed cleanly.
  return true;
}

export function parseCsvList(raw: string | undefined): string[] {
  return Array.from(
    new Set(
      String(raw || "")
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

export function isBlockedHostname(hostname: string): boolean {
  const clean = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
  if (!clean || clean.length > 253) return true;
  if (/\s/.test(clean) || clean.includes("%") || clean.includes("@")) return true;

  const unbracketed =
    clean.startsWith("[") && clean.endsWith("]") ? clean.slice(1, -1) : clean;
  if (isValidIpAddress(unbracketed) !== 0) return true;

  if (!clean.includes(".")) return true;
  if (clean.startsWith(".") || clean.includes("..")) return true;
  if (!/^[a-z0-9.-]+$/.test(clean)) return true;

  const blockedSuffixes = [
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".nip.io",
    ".sslip.io",
    ".xip.io",
  ];
  if (clean === "localhost" || clean === "metadata.google.internal") return true;
  if (blockedSuffixes.some((suffix) => clean.endsWith(suffix))) return true;

  return false;
}

export interface TrustedUrlOptions {
  allowedHosts: string[];
  selfHostname?: string;
  allowCustomPort?: boolean;
}

/**
 * Validates an outbound URL fail-closed against an explicit exact HTTPS host allowlist.
 */
export function validateTrustedOutboundUrl(
  rawUrl: string,
  options: TrustedUrlOptions,
): { ok: true; url: URL } | { ok: false; error: string } {
  const allowedHosts = options.allowedHosts
    .map((h) => h.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);
  if (allowedHosts.length === 0) {
    return { ok: false, error: "Outbound host allowlist is not configured" };
  }

  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, error: "Invalid outbound URL" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS outbound URLs are permitted" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in outbound URL are forbidden" };
  }
  if (!options.allowCustomPort && parsed.port && parsed.port !== "443") {
    return { ok: false, error: "Non-standard outbound ports are forbidden" };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (isBlockedHostname(host)) {
    return { ok: false, error: "Outbound hostname is blocked" };
  }

  const selfHost = String(options.selfHostname || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (selfHost && host === selfHost) {
    return { ok: false, error: "Outbound self-loop request is forbidden" };
  }

  if (!allowedHosts.includes(host)) {
    return { ok: false, error: "Outbound hostname is not in the allowlist" };
  }

  return { ok: true, url: parsed };
}

export const PROXY_HOP_HEADER = "x-sl-proxy-hop";
export const WORKER_PROXY_HOP_TAG = "cloudflare-worker";

/**
 * Returns true if the request has already passed through this Cloudflare Worker,
 * preventing infinite Worker <-> Vercel redirect/proxy loops.
 */
export function isProxyLoopDetected(
  request: Request,
  hopTag: string = WORKER_PROXY_HOP_TAG,
): boolean {
  const raw = String(request.headers.get(PROXY_HOP_HEADER) || "");
  if (!raw) return false;
  return raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .includes(hopTag.toLowerCase());
}

/**
 * Resolves a browser Origin header against explicit allowlists without ever
 * permitting wildcard "*" with credentials. Rejects HTTP except localhost dev.
 */
export function resolveAllowedClientOrigin(
  originHeader: string | null | undefined,
  options: {
    allowedClientOriginsRaw?: string;
    allowedOriginHostsRaw?: string;
    selfHostname?: string;
    isProduction?: boolean;
  },
): string | null {
  const rawOrigin = String(originHeader || "").trim();
  if (!rawOrigin || rawOrigin.toLowerCase() === "null") return null;

  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const isLoopback = host === "localhost" || host === "127.0.0.1";
  if (parsed.protocol === "http:") {
    if (options.isProduction || !isLoopback) return null;
  } else if (parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) return null;

  const normalizedOrigin = parsed.origin.toLowerCase();
  const selfHost = String(options.selfHostname || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (selfHost && host === selfHost && parsed.protocol === "https:") {
    return parsed.origin;
  }

  const explicitOrigins = parseCsvList(options.allowedClientOriginsRaw);
  for (const entry of explicitOrigins) {
    if (entry === "*") continue; // Never allow wildcard with credentials.
    try {
      const candidate = new URL(
        /^https?:\/\//i.test(entry) ? entry : `https://${entry}`,
      );
      if (candidate.protocol !== "https:" && !(candidate.protocol === "http:" && !options.isProduction)) {
        continue;
      }
      if (candidate.origin.toLowerCase() === normalizedOrigin) {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid allowlist entries.
    }
  }

  // Only fall back to ALLOWED_ORIGIN_HOSTS when ALLOWED_CLIENT_ORIGINS is omitted
  // (an explicit empty string "" in staging fails closed).
  if (options.allowedClientOriginsRaw === undefined) {
    const allowedHosts = parseCsvList(options.allowedOriginHostsRaw);
    if (parsed.protocol === "https:" && allowedHosts.includes(host) && !isBlockedHostname(host)) {
      return parsed.origin;
    }
  }

  return null;
}

export function applyCorsHeaders(
  response: Response,
  allowedOrigin: string | null,
): Response {
  if (!allowedOrigin) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, x-admin-token, x-requested-with",
  );
  headers.set("Access-Control-Max-Age", "600");
  const existingVary = headers.get("Vary");
  if (!existingVary) {
    headers.set("Vary", "Origin");
  } else if (!existingVary.toLowerCase().includes("origin")) {
    headers.set("Vary", `${existingVary}, Origin`);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function buildCorsPreflightResponse(
  allowedOrigin: string | null,
): Response {
  const base = new Response(null, { status: 204 });
  return applyCorsHeaders(base, allowedOrigin);
}

export interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

/**
 * Resolves DNS records over HTTPS via Google Public DNS (Workers-native replacement
 * for dns.promises.lookup / resolveTxt).
 * NOTE: DoH is defense-in-depth only; Workers fetch() cannot pin the resolved IP.
 */
export async function resolveDnsViaDoh(
  hostname: string,
  recordType: "A" | "AAAA" | "TXT" | "CNAME" = "A",
): Promise<string[]> {
  const cleanHost = String(hostname || "").trim().toLowerCase();
  if (!cleanHost) return [];

  const resp = await fetch(
    `https://dns.google/resolve?name=${encodeURIComponent(cleanHost)}&type=${recordType}`,
    {
      headers: { accept: "application/dns-json" },
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    },
  );
  if (!resp.ok) return [];
  const data = (await resp.json()) as { Answer?: DohAnswer[] };
  if (!Array.isArray(data?.Answer)) return [];

  return data.Answer.map((ans) => String(ans.data || "").replace(/^"|"$/g, "").trim()).filter(Boolean);
}

/**
 * Defense-in-depth DNS verification. Rejects hostnames whose A/AAAA records are
 * missing, fail to resolve, or contain any private/reserved IP address.
 */
export async function verifyHostResolvesPublicOnly(
  hostname: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleanHost = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
  if (isBlockedHostname(cleanHost)) {
    return { ok: false, error: "Hostname is blocked" };
  }

  try {
    const [aRecords, aaaaRecords] = await Promise.all([
      resolveDnsViaDoh(cleanHost, "A"),
      resolveDnsViaDoh(cleanHost, "AAAA"),
    ]);
    const ipRecords = [...aRecords, ...aaaaRecords].filter(
      (record) => isValidIpAddress(record) !== 0,
    );
    if (ipRecords.length === 0) {
      return { ok: false, error: "Hostname resolved to no verifiable IP records" };
    }
    if (ipRecords.some((ip) => isPrivateOrReservedIp(ip))) {
      return { ok: false, error: "Hostname resolved to a private or reserved IP" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "DNS verification failed" };
  }
}

/**
 * Proxies Firebase OAuth /__/auth/* routes cleanly so Google Sign-In works
 * seamlessly on a Cloudflare domain without changing any frontend auth code.
 * Fails closed with 503 when FIREBASE_PROJECT_ID is missing or invalid.
 */
export async function proxyFirebaseAuth(
  request: Request,
  projectId: string | undefined,
): Promise<Response> {
  const cleanProject = String(projectId || "").trim().toLowerCase();
  if (!cleanProject || !FIREBASE_PROJECT_ID_RE.test(cleanProject)) {
    return Response.json(
      { error: "Firebase Auth project is not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `https://${cleanProject}.firebaseapp.com${incomingUrl.pathname}${incomingUrl.search}`;

  const headers = new Headers(request.headers);
  headers.set("host", `${cleanProject}.firebaseapp.com`);
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ray");
  headers.delete("x-sl-internal-secret");

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  return fetch(targetUrl, init);
}

function extractNormalizedEmail(raw: string): string | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;
  const angleMatch = trimmed.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(candidate)) return null;
  return candidate;
}

export interface HttpEmailSendInput {
  apiKey: string;
  endpointUrl?: string;
  allowedEndpointHosts?: string[];
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  dryRun?: boolean;
  isStaging?: boolean;
  allowedRecipients?: string[];
}

export interface HttpEmailSendResult {
  ok: boolean;
  delivered: boolean;
  dryRun?: boolean;
  id?: string;
  status?: number;
  suppressedRecipients?: string[];
  blockedRecipients?: string[];
  error?: string;
}

/**
 * Sends email using an HTTP Email API (e.g. Resend-compatible endpoint) directly via Workers fetch().
 * Never fakes delivery: returns { ok: false, delivered: false, error } when unconfigured,
 * suppressed by EMAIL_DRY_RUN, blocked by STAGING_EMAIL_ALLOWLIST, or rejected upstream.
 */
export async function sendEmailViaHttpApi(
  input: HttpEmailSendInput,
): Promise<HttpEmailSendResult> {
  const allowedHosts =
    input.allowedEndpointHosts && input.allowedEndpointHosts.length > 0
      ? input.allowedEndpointHosts
      : DEFAULT_ALLOWED_EMAIL_API_HOSTS;
  const rawEndpoint = String(
    input.endpointUrl || "https://api.resend.com/emails",
  ).trim();
  const validatedEndpoint = validateTrustedOutboundUrl(rawEndpoint, {
    allowedHosts,
  });
  if (!validatedEndpoint.ok) {
    return {
      ok: false,
      delivered: false,
      error: validatedEndpoint.error,
    };
  }

  const rawRecipients = Array.isArray(input.to) ? input.to : [input.to];
  const normalizedRecipients = rawRecipients
    .map((r) => extractNormalizedEmail(r))
    .filter((r): r is string => Boolean(r));
  if (
    rawRecipients.length === 0 ||
    normalizedRecipients.length !== rawRecipients.length
  ) {
    return {
      ok: false,
      delivered: false,
      error: "One or more recipient email addresses are invalid",
    };
  }

  if (input.dryRun === true) {
    return {
      ok: false,
      delivered: false,
      dryRun: true,
      suppressedRecipients: normalizedRecipients,
      error: "Email delivery suppressed: EMAIL_DRY_RUN is enabled",
    };
  }

  if (input.isStaging === true) {
    const allowlist = new Set(
      (input.allowedRecipients || [])
        .map((r) => extractNormalizedEmail(r))
        .filter((r): r is string => Boolean(r)),
    );
    const blocked = normalizedRecipients.filter((r) => !allowlist.has(r));
    if (allowlist.size === 0 || blocked.length > 0) {
      return {
        ok: false,
        delivered: false,
        blockedRecipients: blocked.length > 0 ? blocked : normalizedRecipients,
        error: "Recipient blocked by staging email allowlist",
      };
    }
  }

  const apiKey = String(input.apiKey || "").trim();
  if (!apiKey) {
    return {
      ok: false,
      delivered: false,
      error: "HTTP Email API key is not configured",
    };
  }

  try {
    const resp = await fetch(validatedEndpoint.url.toString(), {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: input.from,
        to: rawRecipients,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      return {
        ok: false,
        delivered: false,
        status: resp.status,
        error: "Email API redirect blocked",
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      error?: string;
    };
    if (!resp.ok) {
      return {
        ok: false,
        delivered: false,
        status: resp.status,
        error:
          payload.message ||
          payload.error ||
          `Email API returned HTTP ${resp.status}`,
      };
    }

    return { ok: true, delivered: true, id: payload.id, status: resp.status };
  } catch (err: unknown) {
    return {
      ok: false,
      delivered: false,
      error: err instanceof Error ? err.message : "Email API request failed",
    };
  }
}
