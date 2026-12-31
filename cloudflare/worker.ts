import {
  constantTimeEqual,
  verifyAdminToken,
  verifyUserToken,
  type CloudflareAuthEnv,
} from "./auth";
import {
  databaseQuery,
  getUserByUid,
  isAccountAllowed,
  isAdminRole,
  type CloudflareDatabaseEnv,
  type ExecutionContextLike,
} from "./database";
import {
  applyCorsHeaders,
  buildCorsPreflightResponse,
  isProxyLoopDetected,
  parseCsvList,
  PROXY_HOP_HEADER,
  proxyFirebaseAuth,
  resolveAllowedClientOrigin,
  validateTrustedOutboundUrl,
  WORKER_PROXY_HOP_TAG,
} from "./helpers";
import { runScheduledMaintenance } from "./cron/scheduler";
import { handleQueueBatch, type WorkerQueueMessage } from "./queues/consumer";
import { handleCoreApiRequest, type CoreApiEnv } from "./routes/coreApi";
import type { RealtimeHub } from "./RealtimeHub";
import type { D1DatabaseLike } from "./money";

export interface Env extends CloudflareAuthEnv, CloudflareDatabaseEnv, CoreApiEnv {
  REALTIME_HUB: DurableObjectNamespace<RealtimeHub>;
  USER_WALLET_DO?: DurableObjectNamespace;
  CAMPAIGN_BUDGET_DO?: DurableObjectNamespace;
  PAYMENT_ORDER_DO?: DurableObjectNamespace;
  SETTLEMENT_COORDINATOR_DO?: DurableObjectNamespace;
  DB_CORE?: D1DatabaseLike;
  DB_ANALYTICS?: D1DatabaseLike;
  ASSETS_BUCKET?: R2Bucket;
  KYC_PRIVATE_BUCKET?: R2Bucket;
  JOBS_QUEUE?: Queue<WorkerQueueMessage>;
  REALTIME_INTERNAL_SECRET?: string;
  ASSETS?: Fetcher;
  FIREBASE_PROJECT_ID?: string;
  SUPER_ADMIN_EMAIL?: string;
  APP_RUNTIME_ENV?: string;
  SHORTLINKU_DEPLOYMENT_MODE?: string;
  ORIGIN_API_URL?: string;
  ALLOWED_ORIGIN_HOSTS?: string;
  ALLOWED_CLIENT_ORIGINS?: string;
  EMAIL_DRY_RUN?: string;
  STAGING_EMAIL_ALLOWLIST?: string;
  ALLOWED_EMAIL_API_HOSTS?: string;
  RESEND_API_KEY?: string;
}

const STRIPPED_ORIGIN_HEADERS = [
  "host",
  "x-sl-internal-secret",
  "x-sl-uid",
  "x-sl-admin",
  "x-sl-channel",
  "cf-connecting-ip",
  "cf-ray",
  "cf-visitor",
  "cf-ipcountry",
];

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function getHub(env: Env) {
  const hubName =
    env.APP_RUNTIME_ENV === "staging"
      ? "shortlinku-staging-global"
      : "shortlinku-global";
  const id = env.REALTIME_HUB.idFromName(hubName);
  return env.REALTIME_HUB.get(id);
}

async function handleWebSocket(
  request: Request,
  env: Env,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return json({ error: "WebSocket upgrade required" }, 426);
  }

  const url = new URL(request.url);
  const wsOriginHeader = request.headers.get("Origin");
  const hasOriginAllowlist =
    parseCsvList(env.ALLOWED_CLIENT_ORIGINS).length > 0 ||
    (env.ALLOWED_CLIENT_ORIGINS === undefined &&
      parseCsvList(env.ALLOWED_ORIGIN_HOSTS).length > 0);
  if (wsOriginHeader && hasOriginAllowlist) {
    const allowedWsOrigin = resolveAllowedClientOrigin(wsOriginHeader, {
      allowedClientOriginsRaw: env.ALLOWED_CLIENT_ORIGINS,
      allowedOriginHostsRaw: env.ALLOWED_ORIGIN_HOSTS,
      selfHostname: url.hostname,
      isProduction: env.APP_RUNTIME_ENV === "production",
    });
    if (!allowedWsOrigin) {
      return json({ error: "WebSocket origin is not allowed" }, 403);
    }
  }

  if (!env.REALTIME_INTERNAL_SECRET) {
    return json({ error: "Realtime service is not configured" }, 503);
  }

  const adminToken = url.searchParams.get("adminToken") || "";
  const userToken = url.searchParams.get("token") || "";
  const channel = (url.searchParams.get("channel") || "public").slice(0, 120);
  const superAdminEmail = String(env.SUPER_ADMIN_EMAIL || "")
    .trim()
    .toLowerCase();

  let uid = "";
  let isAdmin = false;

  if (adminToken) {
    const admin = await verifyAdminToken(adminToken, env);
    if (!admin) {
      return json({ error: "Invalid admin session" }, 401);
    }
    uid = "admin_panel";
    isAdmin = true;
  } else if (userToken) {
    const identity = await verifyUserToken(userToken, env);
    if (!identity) {
      return json({ error: "Invalid user session" }, 401);
    }

    let user;
    try {
      user = await getUserByUid(env, identity.uid, ctx);
    } catch {
      return json({ error: "Authentication database unavailable" }, 503);
    }

    if (!user || !isAccountAllowed(user)) {
      return json({ error: "Account unavailable" }, 403);
    }

    uid = user.uid;
    isAdmin =
      (Boolean(superAdminEmail) &&
        identity.emailVerified &&
        identity.email.toLowerCase() === superAdminEmail) ||
      isAdminRole(user.role);
  } else if (channel !== "public") {
    return json({ error: "Authentication required" }, 401);
  }

  const headers = new Headers();
  headers.set("Upgrade", "websocket");
  headers.set("x-sl-internal-secret", env.REALTIME_INTERNAL_SECRET);
  if (uid) headers.set("x-sl-uid", uid);
  headers.set("x-sl-admin", String(isAdmin));
  headers.set("x-sl-channel", channel);

  const hubRequest = new Request("https://realtime.internal/connect", {
    method: "GET",
    headers,
  });

  return await getHub(env).fetch(hubRequest);
}

async function handleBroadcast(request: Request, env: Env): Promise<Response> {
  if (!env.REALTIME_INTERNAL_SECRET) {
    return json({ error: "Realtime service is not configured" }, 503);
  }

  const suppliedSecret = request.headers.get("x-sl-internal-secret") || "";
  if (!constantTimeEqual(suppliedSecret, env.REALTIME_INTERNAL_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }

  let input: { target?: string; type?: string; data?: Record<string, unknown> };
  try {
    input = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const target = String(input.target || "");
  const type = String(input.type || "").slice(0, 120);
  const validTarget =
    target === "all" ||
    target === "public" ||
    target === "admin" ||
    (target.startsWith("user:") && target.length > 5);

  if (
    !validTarget ||
    !type ||
    (input.data !== undefined &&
      (!input.data || typeof input.data !== "object" || Array.isArray(input.data)))
  ) {
    return json({ error: "Invalid broadcast payload" }, 400);
  }

  const hubRequest = new Request("https://realtime.internal/broadcast", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-sl-internal-secret": env.REALTIME_INTERNAL_SECRET,
    },
    body: JSON.stringify({
      target,
      type,
      data: input.data || {},
    }),
  });

  try {
    return await getHub(env).fetch(hubRequest);
  } catch {
    return json({ error: "Realtime hub unavailable" }, 503);
  }
}

async function proxyToOrigin(
  request: Request,
  originBase: string,
  env: Env,
): Promise<Response> {
  if (isProxyLoopDetected(request, WORKER_PROXY_HOP_TAG)) {
    return json({ error: "Proxy loop detected" }, 508);
  }

  const incomingUrl = new URL(request.url);
  const allowedHosts = parseCsvList(env.ALLOWED_ORIGIN_HOSTS);

  const validatedOrigin = validateTrustedOutboundUrl(originBase, {
    allowedHosts,
    selfHostname: incomingUrl.hostname,
  });
  if (!validatedOrigin.ok) {
    return json({ error: "Origin proxy host is not allowed" }, 503);
  }

  const targetUrl = new URL(
    `${incomingUrl.pathname}${incomingUrl.search}`,
    validatedOrigin.url.origin,
  );
  if (targetUrl.origin !== validatedOrigin.url.origin) {
    return json({ error: "Origin proxy path is invalid" }, 400);
  }

  const headers = new Headers(request.headers);
  for (const name of STRIPPED_ORIGIN_HEADERS) {
    headers.delete(name);
  }
  const existingHops = String(request.headers.get(PROXY_HOP_HEADER) || "").trim();
  headers.set(
    PROXY_HOP_HEADER,
    existingHops ? `${existingHops}, ${WORKER_PROXY_HOP_TAG}` : WORKER_PROXY_HOP_TAG,
  );
  headers.set("x-forwarded-host", incomingUrl.host);
  headers.set("x-forwarded-proto", incomingUrl.protocol.replace(":", ""));

  const isIdempotent = request.method === "GET" || request.method === "HEAD";
  const maxAttempts = isIdempotent ? 2 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    };
    if (!isIdempotent) {
      init.body = request.body;
    }

    try {
      const resp = await fetch(targetUrl.toString(), init);

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        if (location) {
          const resolvedLocation = new URL(location, validatedOrigin.url.origin);
          const checkedRedirect = validateTrustedOutboundUrl(
            resolvedLocation.toString(),
            {
              allowedHosts,
              selfHostname: incomingUrl.hostname,
            },
          );
          if (!checkedRedirect.ok) {
            return json({ error: "Origin redirect target blocked" }, 502);
          }
        }
      }

      if (
        isIdempotent &&
        attempt < maxAttempts - 1 &&
        (resp.status === 502 || resp.status === 503 || resp.status === 504)
      ) {
        continue;
      }

      return resp;
    } catch {
      if (attempt < maxAttempts - 1) {
        continue;
      }
      return json({ error: "Origin API temporarily unavailable" }, 502);
    }
  }

  return json({ error: "Origin API temporarily unavailable" }, 502);
}

function isApiOrDynamicPath(pathname: string): boolean {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/sdk/") ||
    pathname.startsWith("/direct/") ||
    pathname.startsWith("/email-assets/") ||
    pathname === "/ads.js" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  );
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx?: ExecutionContextLike,
  ): Promise<Response> {
    try {
      const url = new URL(request.url);
      const isServerOnlyRoute =
        url.pathname.startsWith("/internal/") || url.pathname === "/db-test";
      const allowedCorsOrigin = isServerOnlyRoute
        ? null
        : resolveAllowedClientOrigin(request.headers.get("Origin"), {
            allowedClientOriginsRaw: env.ALLOWED_CLIENT_ORIGINS,
            allowedOriginHostsRaw: env.ALLOWED_ORIGIN_HOSTS,
            selfHostname: url.hostname,
            isProduction: env.APP_RUNTIME_ENV === "production",
          });

      if (request.method === "OPTIONS" && !isServerOnlyRoute) {
        return buildCorsPreflightResponse(allowedCorsOrigin);
      }

      const withCors = (resp: Response) =>
        isServerOnlyRoute ? resp : applyCorsHeaders(resp, allowedCorsOrigin);

      if (url.pathname === "/healthz" && request.method === "GET") {
        const emailDryRun =
          env.EMAIL_DRY_RUN !== undefined
            ? String(env.EMAIL_DRY_RUN).toLowerCase() === "true"
            : env.APP_RUNTIME_ENV === "staging";
        const corsConfigured =
          parseCsvList(env.ALLOWED_CLIENT_ORIGINS).length > 0 ||
          (env.ALLOWED_CLIENT_ORIGINS === undefined &&
            parseCsvList(env.ALLOWED_ORIGIN_HOSTS).length > 0);
        return withCors(
          json({
            status: "ok",
            service: "shortlinku-cloudflare-worker",
            environment: env.APP_RUNTIME_ENV || "unknown",
            deploymentMode: env.SHORTLINKU_DEPLOYMENT_MODE || "unknown",
            realtimeConfigured: Boolean(env.REALTIME_INTERNAL_SECRET),
            databaseConfigured: Boolean(env.DB_CORE || env.HYPERDRIVE?.connectionString),
            d1CoreConfigured: Boolean(env.DB_CORE),
            d1AnalyticsConfigured: Boolean(env.DB_ANALYTICS),
            firebaseConfigured: Boolean(
              env.FIREBASE_PROJECT_ID && env.FIREBASE_WEB_API_KEY,
            ),
            assetsConfigured: Boolean(env.ASSETS),
            originProxyConfigured: Boolean(
              env.ORIGIN_API_URL && parseCsvList(env.ALLOWED_ORIGIN_HOSTS).length > 0,
            ),
            corsConfigured,
            wsOriginCheckConfigured: corsConfigured,
            emailDryRun,
          }),
        );
      }

      if (url.pathname === "/db-test" && request.method === "GET") {
        if (!env.REALTIME_INTERNAL_SECRET) {
          return json({ error: "Realtime secret is not configured" }, 503);
        }
        const suppliedSecret = request.headers.get("x-sl-internal-secret") || "";
        if (!constantTimeEqual(suppliedSecret, env.REALTIME_INTERNAL_SECRET)) {
          return json({ error: "Unauthorized" }, 401);
        }

        if (env.DB_CORE) {
          const row = await env.DB_CORE.prepare("SELECT 1 AS ok").first<{ ok: number }>();
          return json({
            status: "ok",
            database: "d1-connected",
            queryResult: row?.ok ?? null,
          });
        }

        try {
          const rows = await databaseQuery<{ ok: number }>(
            env,
            "SELECT 1 AS ok",
            [],
            ctx,
          );

          return json({
            status: "ok",
            database: "connected",
            queryResult: rows[0]?.ok ?? null,
          });
        } catch {
          return json(
            {
              status: "error",
              database: "unavailable",
              message: "Hyperdrive database query failed",
            },
            503,
          );
        }
      }

      if (
        url.pathname === "/internal/realtime/broadcast" &&
        request.method === "POST"
      ) {
        return await handleBroadcast(request, env);
      }

      if (url.pathname === "/ws") {
        try {
          return await handleWebSocket(request, env, ctx);
        } catch {
          return json({ error: "Realtime authentication failed" }, 500);
        }
      }

      if (url.pathname.startsWith("/__/auth/")) {
        if (!env.FIREBASE_PROJECT_ID) {
          return withCors(
            json({ error: "Firebase Auth project is not configured" }, 503),
          );
        }
        try {
          return await proxyFirebaseAuth(request, env.FIREBASE_PROJECT_ID);
        } catch {
          return withCors(
            json({ error: "Firebase auth proxy unavailable" }, 502),
          );
        }
      }

      // Native D1 + DO + R2 + Queues routes when DB_CORE is bound
      const coreResponse = await handleCoreApiRequest(
        request,
        env,
        ctx as ExecutionContext | undefined,
      );
      if (coreResponse) {
        return withCors(coreResponse);
      }

      if (env.ORIGIN_API_URL && isApiOrDynamicPath(url.pathname)) {
        return withCors(await proxyToOrigin(request, env.ORIGIN_API_URL, env));
      }

      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }

      return withCors(
        json(
          {
            error: "Route not migrated to Cloudflare Worker",
            service: "shortlinku-cloudflare-worker",
          },
          404,
        ),
      );
    } catch {
      // Guarantees fetch() always resolves to a valid Response (prevents Error 1101).
      return json(
        {
          error: "Internal worker error",
          service: "shortlinku-cloudflare-worker",
        },
        500,
      );
    }
  },

  async queue(
    batch: MessageBatch<WorkerQueueMessage>,
    env: Env,
    _ctx: ExecutionContextLike,
  ): Promise<void> {
    await handleQueueBatch(batch, env);
  },

  async scheduled(
    controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContextLike,
  ): Promise<void> {
    await runScheduledMaintenance(controller.cron, env);
  },
};

export { RealtimeHub } from "./RealtimeHub";
export { UserWalletDO } from "./dos/UserWalletDO";
export { CampaignBudgetDO } from "./dos/CampaignBudgetDO";
export { PaymentOrderDO } from "./dos/PaymentOrderDO";
export { SettlementCoordinatorDO } from "./dos/SettlementCoordinatorDO";
