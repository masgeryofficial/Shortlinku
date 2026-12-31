import { DurableObject } from "cloudflare:workers";
import { constantTimeEqual } from "./auth";

interface Env {
  REALTIME_INTERNAL_SECRET: string;
}

interface SocketMeta {
  uid: string | null;
  isAdmin: boolean;
  channel: string;
}

interface RealtimeEvent {
  type: string;
  data: Record<string, unknown>;
  ts: string;
}

export class RealtimeHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const suppliedSecret = request.headers.get("x-sl-internal-secret") || "";
    const expectedSecret = this.env.REALTIME_INTERNAL_SECRET || "";

    if (!constantTimeEqual(suppliedSecret, expectedSecret)) {
      return new Response("Forbidden", { status: 403 });
    }

    const url = new URL(request.url);

    if (url.pathname === "/connect") {
      return this.acceptConnection(request);
    }

    if (url.pathname === "/broadcast" && request.method === "POST") {
      return this.broadcast(request);
    }

    if (url.pathname === "/internal/drain" && request.method === "POST") {
      const sockets = this.ctx.getWebSockets("all");
      for (const s of sockets) {
        try {
          s.close(1012, "Service restarting for maintenance");
        } catch {
          // ignore already-closed socket
        }
      }
      return Response.json({
        doKind: "RealtimeHub",
        doName: this.ctx.id.toString(),
        state: "DRAINED_CLEAN",
        closedSockets: sockets.length,
        unverifiedKeys: [],
      });
    }

    if (url.pathname === "/presence" && request.method === "GET") {
      const uid = url.searchParams.get("uid");
      const role = url.searchParams.get("role");

      return Response.json({
        userOnline: uid
          ? this.ctx.getWebSockets(`user:${uid}`).length > 0
          : false,
        adminOnline: this.ctx.getWebSockets("admin").length > 0,
        requestedRole: role || null,
      });
    }

    return new Response("Not Found", { status: 404 });
  }

  private async acceptConnection(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    // Identity headers must only be set by the authenticated Worker.
    const uid = request.headers.get("x-sl-uid") || null;
    const isAdmin = request.headers.get("x-sl-admin") === "true";
    const channel = (request.headers.get("x-sl-channel") || "public").slice(0, 120);

    // Match server/adNetworkExtension.ts behavior:
    // - channel=public allows unauthenticated read-only broadcast listeners (ThemeContext / AuthContext).
    // - user and admin channels strictly require verified identity.
    if (!uid && !isAdmin && channel !== "public") {
      return new Response("Unauthorized", { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const tags = ["all"];
    if (isAdmin) {
      tags.push("admin");
    } else if (uid) {
      tags.push(`user:${uid}`);
    } else {
      tags.push("public");
    }

    this.ctx.acceptWebSocket(server, tags);
    server.serializeAttachment({
      uid,
      isAdmin,
      channel,
    } satisfies SocketMeta);

    server.send(
      JSON.stringify({
        type: "ws:connected",
        data: { channel, uid, isAdmin },
        ts: new Date().toISOString(),
      }),
    );

    if (isAdmin) {
      this.sendTo("all", "live_chat:presence_global", {
        role: "admin",
        online: true,
      });
    } else if (uid) {
      this.sendTo("admin", "live_chat:presence_global", {
        role: "user",
        uid,
        online: true,
      });
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  private async broadcast(request: Request): Promise<Response> {
    let input: {
      target?: string;
      type?: string;
      data?: Record<string, unknown>;
    };

    try {
      input = await request.json();
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const target = String(input.target || "");
    const type = String(input.type || "").slice(0, 120);

    if (
      !type ||
      !(
        target === "all" ||
        target === "public" ||
        target === "admin" ||
        (target.startsWith("user:") && target.length > 5)
      )
    ) {
      return new Response("Invalid broadcast target or event", { status: 400 });
    }

    this.sendTo(target, type, input.data || {});
    return Response.json({ success: true });
  }

  private sendTo(
    target: string,
    type: string,
    data: Record<string, unknown>,
  ): void {
    const payload: RealtimeEvent = {
      type,
      data,
      ts: new Date().toISOString(),
    };

    const serialized = JSON.stringify(payload);
    const sockets = this.ctx.getWebSockets(target);

    for (const socket of sockets) {
      try {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(serialized);
        }
      } catch {
        // A disconnected socket must not interrupt other deliveries.
      }
    }
  }

  async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof message !== "string" || message.length > 16_384) {
      return;
    }

    const meta = socket.deserializeAttachment() as SocketMeta | null;
    // Unauthenticated public sockets are strictly read-only.
    if (!meta || (!meta.isAdmin && !meta.uid)) return;

    let parsed: {
      type?: string;
      data?: Record<string, unknown>;
    };

    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }

    const type = String(parsed.type || "");
    const data =
      parsed.data && typeof parsed.data === "object" ? parsed.data : {};

    if (type === "live_chat:typing" && data.sessionId) {
      const sessionId = String(data.sessionId).slice(0, 120);
      const isTyping = Boolean(data.isTyping);

      if (meta.isAdmin) {
        const targetUid = String(data.targetUserId || "");
        if (!targetUid) return;

        this.sendTo(`user:${targetUid}`, "live_chat:typing", {
          sessionId,
          senderRole: "admin",
          senderName: String(data.senderName || "Customer Support").slice(0, 80),
          isTyping,
        });
      } else if (meta.uid) {
        this.sendTo("admin", "live_chat:typing", {
          sessionId,
          senderRole: "user",
          senderId: meta.uid,
          senderName: String(data.senderName || "Pengguna").slice(0, 80),
          isTyping,
        });
      }

      return;
    }

    if (type === "live_chat:presence") {
      const status = data.status === "away" ? "away" : "online";

      if (meta.isAdmin) {
        this.sendTo("all", "live_chat:presence_global", {
          role: "admin",
          online: true,
          status,
        });
      } else if (meta.uid) {
        this.sendTo("admin", "live_chat:presence_global", {
          role: "user",
          uid: meta.uid,
          online: true,
          status,
        });
      }
    }
  }

  async webSocketClose(
    socket: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    const meta = socket.deserializeAttachment() as SocketMeta | null;
    if (!meta || (!meta.isAdmin && !meta.uid)) return;

    if (meta.isAdmin) {
      const remainingAdmins = this.ctx
        .getWebSockets("admin")
        .filter((s) => s !== socket);
      if (remainingAdmins.length === 0) {
        this.sendTo("all", "live_chat:presence_global", {
          role: "admin",
          online: false,
        });
      }
    } else if (meta.uid) {
      const remainingUser = this.ctx
        .getWebSockets(`user:${meta.uid}`)
        .filter((s) => s !== socket);
      if (remainingUser.length === 0) {
        this.sendTo("admin", "live_chat:presence_global", {
          role: "user",
          uid: meta.uid,
          online: false,
        });
      }
    }
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    try {
      socket.close(1011, "WebSocket error");
    } catch {
      // Ignore already-closed sockets.
    }
  }
}
