import {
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
} from "./database";

import type { RealtimeHub } from "./RealtimeHub";

interface Env extends CloudflareAuthEnv, CloudflareDatabaseEnv {
  REALTIME_HUB: DurableObjectNamespace<RealtimeHub>;
  REALTIME_INTERNAL_SECRET: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function getHub(env: Env) {
  const id = env.REALTIME_HUB.idFromName("shortlinku-global");
  return env.REALTIME_HUB.get(id);
}

async function handleWebSocket(request: Request, env: Env): Promise<Response> {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return json({ error: "WebSocket upgrade required" }, 426);
  }

  if (!env.REALTIME_INTERNAL_SECRET) {
    return json({ error: "Realtime service is not configured" }, 503);
  }

  const url = new URL(request.url);
  const adminToken = url.searchParams.get("adminToken") || "";
  const userToken = url.searchParams.get("token") || "";
  const channel = (url.searchParams.get("channel") || "public").slice(0, 120);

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
      user = await getUserByUid(env, identity.uid);
    } catch {
      return json({ error: "Authentication database unavailable" }, 503);
    }

    if (!user || !isAccountAllowed(user)) {
      return json({ error: "Account unavailable" }, 403);
    }

    uid = user.uid;
    isAdmin =
      identity.email.toLowerCase() === "nadiafebriana310@gmail.com" ||
      isAdminRole(user.role);
  } else {
    return json({ error: "Authentication required" }, 401);
  }

  const headers = new Headers();
  headers.set("Upgrade", "websocket");
  headers.set("x-sl-internal-secret", env.REALTIME_INTERNAL_SECRET);
  headers.set("x-sl-uid", uid);
  headers.set("x-sl-admin", String(isAdmin));
  headers.set("x-sl-channel", channel);

  const hubRequest = new Request(
    "https://realtime.internal/connect",
    {
      method: "GET",
      headers,
    },
  );

  return getHub(env).fetch(hubRequest);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/healthz" && request.method === "GET") {
      return json({
        status: "ok",
        service: "shortlinku-cloudflare-worker",
        realtimeConfigured: Boolean(env.REALTIME_INTERNAL_SECRET),
        databaseConfigured: Boolean(env.HYPERDRIVE?.connectionString),
      });
    }

    if (url.pathname === "/db-test" && request.method === "GET") {
      const suppliedSecret = request.headers.get("x-sl-internal-secret") || "";

      if (!constantTimeEqual(suppliedSecret, env.REALTIME_INTERNAL_SECRET || "")) {
        return json({ error: "Unauthorized" }, 401);
      }

      try {
        const rows = await databaseQuery<{ ok: number }>(
          env,
          "SELECT 1 AS ok",
        );

        return json({
          status: "ok",
          database: "connected",
          queryResult: rows[0]?.ok ?? null,
        });
      } catch {
        return json({
          status: "error",
          database: "unavailable",
          message: "Hyperdrive database query failed",
        }, 503);
      }
    }

    if (url.pathname === "/internal/realtime/broadcast" && request.method === "POST") {
      const suppliedSecret = request.headers.get("x-sl-internal-secret") || "";
      if (!constantTimeEqual(suppliedSecret, env.REALTIME_INTERNAL_SECRET || "")) {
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
        target === "admin" ||
        (target.startsWith("user:") && target.length > 5);

      if (!validTarget || !type || (input.data !== undefined &&
          (!input.data || typeof input.data !== "object" || Array.isArray(input.data)))) {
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

    if (url.pathname === "/ws") {
      try {
        return await handleWebSocket(request, env);
      } catch {
        return json({ error: "Realtime authentication failed" }, 500);
      }
    }

    return json({
      error: "Route not migrated to Cloudflare Worker",
      service: "shortlinku-cloudflare-worker",
    }, 404);
  },
};

export { RealtimeHub } from "./RealtimeHub";
