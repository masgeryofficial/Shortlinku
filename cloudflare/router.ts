// Parameterized HTTP Router for Cloudflare Workers (Express-compatible matching semantics)
// Literal & static segments take precedence over parameterized segments; specific prefixes
// take precedence over single-segment `:slug` and catch-all `*`.

import type { CoreApiEnv } from "./routes/coreApi";
import type { D1DatabaseLike } from "./money";
import type { RealtimeHub } from "./RealtimeHub";
import type { WorkerQueueMessage } from "./queues/consumer";

export interface WorkerEnv extends CoreApiEnv {
  REALTIME_HUB?: DurableObjectNamespace<RealtimeHub>;
  USER_WALLET_DO?: DurableObjectNamespace;
  CAMPAIGN_BUDGET_DO?: DurableObjectNamespace;
  PAYMENT_ORDER_DO?: DurableObjectNamespace;
  SETTLEMENT_COORDINATOR_DO?: DurableObjectNamespace;
  DB_CORE?: D1DatabaseLike;
  DB_ANALYTICS?: D1DatabaseLike;
  ASSETS_BUCKET?: R2Bucket;
  KYC_PRIVATE_BUCKET?: R2Bucket;
  JOBS_QUEUE?: Queue<WorkerQueueMessage>;
  ASSETS?: Fetcher;

  APP_RUNTIME_ENV?: string;
  SHORTLINKU_DEPLOYMENT_MODE?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  SUPER_ADMIN_EMAIL?: string;
  ADMIN_PANEL_PASS?: string;
  CRON_SECRET?: string;
  GEMINI_API_KEY?: string;
  USER_SESSION_SECRET?: string;
  ADMIN_SESSION_SECRET?: string;
  REALTIME_INTERNAL_SECRET?: string;
  FIELD_CIPHER_ACTIVE_KID?: string;
  FIELD_CIPHER_KEYS_JSON?: string;
  R2_SIGNING_SECRET?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  ALLOWED_CLIENT_ORIGINS?: string;
  ALLOWED_ORIGIN_HOSTS?: string;
  EMAIL_DRY_RUN?: string;
  STAGING_EMAIL_ALLOWLIST?: string;
  ALLOWED_EMAIL_API_HOSTS?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  PUBLIC_APP_URL?: string;
  MIDTRANS_SERVER_KEY?: string;
  XENDIT_WEBHOOK_TOKEN?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
  /** Legacy migration rollback binding only; never required in steady-state D1 runtime */
  ORIGIN_API_URL?: string;
  HYPERDRIVE?: { connectionString: string };
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL";

export interface RouteContext {
  request: Request;
  url: URL;
  pathname: string;
  method: string;
  params: Record<string, string>;
  query: URLSearchParams;
  env: WorkerEnv;
  ctx?: ExecutionContext;
  clientIp: string;
  userAgent: string;
  originUrl: string;
  json(data: unknown, status?: number, extraHeaders?: Record<string, string>): Response;
  text(body: string, status?: number, contentType?: string, extraHeaders?: Record<string, string>): Response;
  html(body: string, status?: number, extraHeaders?: Record<string, string>): Response;
  readJson<T = Record<string, unknown>>(): Promise<T>;
  readBodyAny(): Promise<Record<string, unknown>>;
}

export type RouteHandler = (ctx: RouteContext) => Promise<Response> | Response;

interface CompiledRoute {
  method: HttpMethod;
  pattern: string;
  segments: string[];
  isCatchAll: boolean;
  isWildcardPrefix: boolean;
  prefixLiteral?: string;
  specificityScore: number;
  handler: RouteHandler;
}

function parsePattern(pattern: string): {
  segments: string[];
  isCatchAll: boolean;
  isWildcardPrefix: boolean;
  prefixLiteral?: string;
  specificityScore: number;
} {
  if (pattern === "*") {
    return {
      segments: [],
      isCatchAll: true,
      isWildcardPrefix: false,
      specificityScore: -1000,
    };
  }
  if (pattern.endsWith("/*")) {
    const prefix = pattern.slice(0, -1); // keep trailing slash
    return {
      segments: prefix.split("/").filter(Boolean),
      isCatchAll: false,
      isWildcardPrefix: true,
      prefixLiteral: prefix,
      specificityScore: prefix.split("/").filter(Boolean).length * 100 + 20,
    };
  }
  const clean = pattern === "/" ? "/" : pattern.replace(/\/+$/, "");
  const segments = clean === "/" ? [] : clean.split("/").filter(Boolean);
  let score = segments.length * 10;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.startsWith(":")) {
      score += 1;
    } else {
      score += 50 + (segments.length - i);
    }
  }
  // Exact root "/" should match before single param "/:slug"
  if (clean === "/") score = 10000;
  return {
    segments,
    isCatchAll: false,
    isWildcardPrefix: false,
    specificityScore: score,
  };
}

export class WorkerRouter {
  private routes: CompiledRoute[] = [];
  private sorted = true;

  private add(method: HttpMethod, pattern: string, handler: RouteHandler) {
    const parsed = parsePattern(pattern);
    this.routes.push({
      method,
      pattern,
      ...parsed,
      handler,
    });
    this.sorted = false;
  }

  get(pattern: string, handler: RouteHandler) {
    this.add("GET", pattern, handler);
  }
  post(pattern: string, handler: RouteHandler) {
    this.add("POST", pattern, handler);
  }
  put(pattern: string, handler: RouteHandler) {
    this.add("PUT", pattern, handler);
  }
  patch(pattern: string, handler: RouteHandler) {
    this.add("PATCH", pattern, handler);
  }
  delete(pattern: string, handler: RouteHandler) {
    this.add("DELETE", pattern, handler);
  }
  all(pattern: string, handler: RouteHandler) {
    this.add("ALL", pattern, handler);
  }

  private ensureSorted() {
    if (this.sorted) return;
    this.routes.sort((a, b) => {
      if (b.specificityScore !== a.specificityScore) {
        return b.specificityScore - a.specificityScore;
      }
      if (a.method !== "ALL" && b.method === "ALL") return -1;
      if (a.method === "ALL" && b.method !== "ALL") return 1;
      return 0;
    });
    this.sorted = true;
  }

  listRoutes(): Array<{ method: HttpMethod; path: string }> {
    return this.routes.map((r) => ({ method: r.method, path: r.pattern }));
  }

  match(
    method: string,
    pathname: string,
  ): { route: CompiledRoute; params: Record<string, string> } | null {
    this.ensureSorted();
    const upperMethod = method.toUpperCase();
    const normPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "") || "/";
    const pathSegs = normPath === "/" ? [] : normPath.split("/").filter(Boolean);

    for (const route of this.routes) {
      if (route.method !== "ALL" && route.method !== upperMethod) {
        // Express treats HEAD as matching GET routes implicitly
        if (!(upperMethod === "HEAD" && route.method === "GET")) {
          continue;
        }
      }

      if (route.isCatchAll) {
        return { route, params: { "0": pathname } };
      }

      if (route.isWildcardPrefix && route.prefixLiteral) {
        if (pathname.startsWith(route.prefixLiteral)) {
          return {
            route,
            params: { "0": pathname.slice(route.prefixLiteral.length) },
          };
        }
        continue;
      }

      if (route.segments.length !== pathSegs.length) {
        continue;
      }

      const params: Record<string, string> = {};
      let matched = true;
      for (let i = 0; i < route.segments.length; i++) {
        const expected = route.segments[i];
        const actual = pathSegs[i];
        if (expected.startsWith(":")) {
          try {
            params[expected.slice(1)] = decodeURIComponent(actual);
          } catch {
            params[expected.slice(1)] = actual;
          }
        } else if (expected !== actual) {
          matched = false;
          break;
        }
      }

      if (matched) {
        return { route, params };
      }
    }

    return null;
  }

  async dispatch(
    request: Request,
    env: WorkerEnv,
    ctx?: ExecutionContext,
  ): Promise<Response | null> {
    const url = new URL(request.url);
    const hit = this.match(request.method, url.pathname);
    if (!hit) return null;

    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
      "127.0.0.1";

    const routeCtx: RouteContext = {
      request,
      url,
      pathname: url.pathname,
      method: request.method.toUpperCase(),
      params: hit.params,
      query: url.searchParams,
      env,
      ctx,
      clientIp,
      userAgent: request.headers.get("user-agent") || "",
      originUrl: String(env.PUBLIC_APP_URL || url.origin).replace(/\/+$/, ""),
      json(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
        return Response.json(data, {
          status,
          headers: {
            "Cache-Control": "no-store",
            ...(extraHeaders || {}),
          },
        });
      },
      text(
        body: string,
        status = 200,
        contentType = "text/plain; charset=utf-8",
        extraHeaders?: Record<string, string>,
      ) {
        return new Response(body, {
          status,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "no-store",
            ...(extraHeaders || {}),
          },
        });
      },
      html(body: string, status = 200, extraHeaders?: Record<string, string>) {
        return new Response(body, {
          status,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            ...(extraHeaders || {}),
          },
        });
      },
      async readJson<T = Record<string, unknown>>() {
        try {
          const ct = (request.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("application/x-www-form-urlencoded")) {
            const txt = await request.text();
            const usp = new URLSearchParams(txt);
            const obj: Record<string, unknown> = {};
            usp.forEach((v, k) => {
              obj[k] = v;
            });
            return obj as T;
          }
          const parsed = await request.json();
          return (parsed && typeof parsed === "object" ? parsed : {}) as T;
        } catch {
          return {} as T;
        }
      },
      async readBodyAny() {
        return await routeCtx.readJson<Record<string, unknown>>();
      },
    };

    return await hit.route.handler(routeCtx);
  }
}
