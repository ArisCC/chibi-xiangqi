/**
 * Cloudflare Worker + SQLite-backed Durable Object (WebSocket Hibernation) entry.
 *
 * - Serves the static Vite SPA via Cloudflare Workers Static Assets (`env.ASSETS`).
 * - Routes `/api/rooms*` directly to a per-room `XiangqiRoomDO` Durable Object
 *   backed by embedded SQLite (Free Plan compatible) with instant WebSocket push.
 * - WebSocket credentials are NEVER passed in URLs; clients authenticate in the
 *   first WebSocket message `{ type: "auth", token, afterVersion }`.
 */

import { DurableObject } from "cloudflare:workers";
import { createXiangqiRoomEngine } from "../app/onlineRoom/engineAdapter.js";
import { OnlineRoomError } from "../app/onlineRoom/errors.js";
import { createOnlineRoomService } from "../app/onlineRoom/service.js";
import { SqliteDoRoomStore } from "../app/onlineRoom/sqliteDoStore";
import { generateRoomCode, normalizeRoomCode } from "../app/onlineRoom/token.js";
import { handleRouteError, jsonBody, reconnectToken } from "../app/onlineRoom/http";

export interface Env {
  ASSETS: Fetcher;
  XIANGQI_ROOM: DurableObjectNamespace<XiangqiRoomDO>;
}

type WsAttachment = {
  code: string;
  token: string | null;
  authenticated: boolean;
  lastVersion: number;
};

const ROOM_CODE_PATTERN = /^[A-Z2-9]{6}$/;
const INT_PATTERN = /^-?\d+$/;

function parseAfterVersion(raw: string | null): number {
  if (raw === null) return -1;
  if (!INT_PATTERN.test(raw)) {
    throw new OnlineRoomError("INVALID_AFTER_VERSION", "afterVersion must be an integer.", 400);
  }
  return Number.parseInt(raw, 10);
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new OnlineRoomError("INVALID_ROOM_CODE", "Room code encoding is invalid.", 400);
  }
}

export class XiangqiRoomDO extends DurableObject<Env> {
  private store: SqliteDoRoomStore;
  private engine = createXiangqiRoomEngine();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new SqliteDoRoomStore(ctx.storage);
    // Automatic ping/pong without waking the DO from hibernation (0 billable requests!)
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private serviceForCode(code?: string) {
    return createOnlineRoomService({
      store: this.store,
      engine: this.engine,
      ...(code ? { generateCode: () => code } : {}),
    });
  }

  private async broadcastRoomUpdate(code: string) {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) return;
    const service = this.serviceForCode(code);
    for (const ws of sockets) {
      const attachment = ws.deserializeAttachment() as WsAttachment | null;
      if (!attachment?.authenticated || !attachment.token) continue;
      try {
        const snapshot = await service.getState({
          code: attachment.code,
          reconnectToken: attachment.token,
          afterVersion: attachment.lastVersion,
        });
        attachment.lastVersion = snapshot.room.version;
        ws.serializeAttachment(attachment);
        ws.send(JSON.stringify({ type: "room", payload: snapshot }));
      } catch {
        // Socket may be closing or unauthorized; ignore failed push
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.replace(/^\/api\/rooms\/?/, "").split("/").filter(Boolean);

    try {
      // Internal creation: POST /api/rooms (Worker passes allocated code via header)
      if (request.method === "POST" && segments.length === 0) {
        const allocatedCode = normalizeRoomCode(request.headers.get("x-allocated-room-code") ?? "");
        if (!ROOM_CODE_PATTERN.test(allocatedCode)) {
          return Response.json({ error: { code: "INVALID_ROOM_CODE", message: "Invalid room code." } }, { status: 400 });
        }
        const existing = await this.store.getRoomByCode(allocatedCode);
        if (existing) {
          return Response.json({ error: { code: "ROOM_CODE_TAKEN", message: "Room code already exists." } }, { status: 409 });
        }
        const created = await this.serviceForCode(allocatedCode).createRoom();
        return Response.json(created, { status: 201 });
      }

      const code = normalizeRoomCode(safeDecode(segments[0] ?? ""));
      const action = segments[1] ?? "";
      const service = this.serviceForCode(code);

      // WebSocket Hibernation upgrade: GET /api/rooms/:code/ws (no credentials in URL!)
      if (request.method === "GET" && action === "ws") {
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
          return new Response("Expected WebSocket upgrade", { status: 426 });
        }
        if (url.searchParams.has("token")) {
          return Response.json(
            { error: { code: "CREDENTIAL_IN_URL", message: "Authenticate via the first WebSocket message, not URL query parameters." } },
            { status: 400 },
          );
        }
        const existingRoom = await this.store.getRoomByCode(code);
        if (!existingRoom) {
          return Response.json({ error: { code: "ROOM_NOT_FOUND", message: "That room does not exist." } }, { status: 404 });
        }

        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        this.ctx.acceptWebSocket(server);
        const attachment: WsAttachment = {
          code,
          token: null,
          authenticated: false,
          lastVersion: -1,
        };
        server.serializeAttachment(attachment);

        return new Response(null, { status: 101, webSocket: client });
      }

      // GET /api/rooms/:code or GET /api/rooms/:code/state
      if (request.method === "GET" && (action === "" || action === "state")) {
        const afterVersion = parseAfterVersion(url.searchParams.get("afterVersion"));
        const result = await service.getState({
          code,
          reconnectToken: reconnectToken(request),
          afterVersion,
        });
        return Response.json(result);
      }

      // POST /api/rooms/:code/join
      if (request.method === "POST" && action === "join") {
        const result = await service.joinRoom({
          code,
          reconnectToken: reconnectToken(request),
        });
        if (!result.reconnected) {
          await this.broadcastRoomUpdate(code);
        }
        return Response.json(result);
      }

      // POST /api/rooms/:code/roll
      if (request.method === "POST" && action === "roll") {
        const result = await service.rollOpeningDie({
          code,
          reconnectToken: reconnectToken(request),
        });
        await this.broadcastRoomUpdate(code);
        return Response.json(result);
      }

      // POST /api/rooms/:code/move
      if (request.method === "POST" && action === "move") {
        const body = await jsonBody(request);
        const result = await service.move({
          code,
          reconnectToken: reconnectToken(request),
          expectedVersion: body.expectedVersion as number,
          actionId: body.actionId as string,
          action: body.action,
        });
        if (!result.duplicate) {
          await this.broadcastRoomUpdate(code);
        }
        return Response.json(result);
      }

      // POST /api/rooms/:code/rematch
      if (request.method === "POST" && action === "rematch") {
        const result = await service.requestRematch({
          code,
          reconnectToken: reconnectToken(request),
        });
        await this.broadcastRoomUpdate(code);
        return Response.json(result);
      }

      return Response.json({ error: { code: "NOT_FOUND", message: "Unknown room route." } }, { status: 404 });
    } catch (error) {
      return handleRouteError(error);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    if (message === "ping") {
      ws.send("pong");
      return;
    }
    const attachment = ws.deserializeAttachment() as WsAttachment | null;
    if (!attachment) {
      ws.close(4401, "Missing room attachment");
      return;
    }
    try {
      const parsed = JSON.parse(message) as { type?: string; token?: string; afterVersion?: number };

      // First-frame authentication (keeps credentials out of URLs/access logs)
      if (parsed.type === "auth") {
        const token = typeof parsed.token === "string" ? parsed.token : "";
        const afterVersion = Number.isInteger(parsed.afterVersion) ? parsed.afterVersion! : -1;
        try {
          const snapshot = await this.serviceForCode(attachment.code).getState({
            code: attachment.code,
            reconnectToken: token,
            afterVersion,
          });
          attachment.token = token;
          attachment.authenticated = true;
          attachment.lastVersion = snapshot.room.version;
          ws.serializeAttachment(attachment);
          ws.send(JSON.stringify({ type: "room", payload: snapshot }));
        } catch (err) {
          const code = err instanceof OnlineRoomError && err.status === 404 ? 4404 : 4401;
          ws.close(code, err instanceof Error ? err.message : "Unauthorized");
        }
        return;
      }

      if (!attachment.authenticated || !attachment.token) {
        ws.close(4401, "Authentication required");
        return;
      }

      if (parsed.type === "sync") {
        const afterVersion = Number.isInteger(parsed.afterVersion) ? parsed.afterVersion! : attachment.lastVersion;
        const snapshot = await this.serviceForCode(attachment.code).getState({
          code: attachment.code,
          reconnectToken: attachment.token,
          afterVersion,
        });
        attachment.lastVersion = snapshot.room.version;
        ws.serializeAttachment(attachment);
        ws.send(JSON.stringify({ type: "room", payload: snapshot }));
      }
    } catch {
      // Ignore malformed client JSON frames
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws: WebSocket) {
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Already closed
    }
  }
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/rooms" || url.pathname === "/api/rooms/") {
      if (request.method !== "POST") {
        return Response.json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST to create a room." } }, { status: 405 });
      }
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const code = normalizeRoomCode(generateRoomCode());
        const stub = env.XIANGQI_ROOM.get(env.XIANGQI_ROOM.idFromName(code));
        const headers = new Headers(request.headers);
        headers.set("x-allocated-room-code", code);
        const response = await stub.fetch(new Request(url.toString(), { method: "POST", headers }));
        if (response.status !== 409) return response;
      }
      return Response.json(
        { error: { code: "ROOM_CODE_UNAVAILABLE", message: "A room code could not be allocated." } },
        { status: 503 },
      );
    }

    if (url.pathname.startsWith("/api/rooms/")) {
      try {
        const rest = url.pathname.slice("/api/rooms/".length);
        const code = normalizeRoomCode(safeDecode(rest.split("/")[0] ?? ""));
        if (!ROOM_CODE_PATTERN.test(code)) {
          return Response.json(
            { error: { code: "INVALID_ROOM_CODE", message: "Room code must be six characters." } },
            { status: 400 },
          );
        }
        const stub = env.XIANGQI_ROOM.get(env.XIANGQI_ROOM.idFromName(code));
        return stub.fetch(request);
      } catch (error) {
        return handleRouteError(error);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

export default worker;
