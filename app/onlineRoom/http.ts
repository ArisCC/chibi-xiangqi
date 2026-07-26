import { roomErrorResponse } from "./errors.js";
import { readReconnectCredential } from "./reconnectCredential.js";

export function reconnectToken(request: Request): string | undefined {
  return readReconnectCredential(request.headers);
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
