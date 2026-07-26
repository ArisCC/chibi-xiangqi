export function readReconnectCredential(headers) {
  const headerToken = headers.get("x-room-reconnect-token");
  if (headerToken) return headerToken;
  const authorization = headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) {
    const token = authorization.slice("Bearer ".length).trim();
    return token || undefined;
  }
  return undefined;
}
