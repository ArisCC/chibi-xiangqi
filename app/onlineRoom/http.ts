import { roomErrorResponse } from "./errors.js";

export function reconnectToken(request: Request, url = new URL(request.url)): string | undefined {
  const headerToken = request.headers.get("x-room-reconnect-token");
  if (headerToken) return headerToken;
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice("Bearer ".length).trim();
  return url.searchParams.get("token") ?? undefined;
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Request body must be a JSON object.");
  }
  return payload as Record<string, unknown>;
}

export function handleRouteError(error: unknown): Response {
  if (error instanceof Error && error.message.startsWith("Request body")) {
    return Response.json({ error: { code: "INVALID_JSON", message: error.message } }, { status: 400 });
  }
  return roomErrorResponse(error);
}

export function routeCode(params: Promise<{ code: string }> | { code: string }): Promise<string> {
  return Promise.resolve(params).then(({ code }) => code);
}
