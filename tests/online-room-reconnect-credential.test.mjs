import assert from "node:assert/strict";
import test from "node:test";

import { readReconnectCredential } from "../app/onlineRoom/reconnectCredential.js";

test("reconnect credentials are accepted from headers and never from URLs", () => {
  const headerToken = "header-token-012345678901234567890123456";
  assert.equal(readReconnectCredential(new Headers({ "x-room-reconnect-token": headerToken })), headerToken);
  assert.equal(readReconnectCredential(new Headers({ authorization: `Bearer ${headerToken}` })), headerToken);
  assert.equal(readReconnectCredential(new Headers()), undefined);

  const invite = new URL("https://game.example/?room=A2B3C4&token=url-token-must-be-ignored");
  assert.equal(readReconnectCredential(new Headers(invite.searchParams)), undefined);
});
