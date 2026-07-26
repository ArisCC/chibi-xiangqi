import assert from "node:assert/strict";
import test from "node:test";

import {
  buildRoomInviteUrl,
  createRoomSessionStore,
  roomCodeFromUrl,
} from "../app/onlineRoom/browserSession.js";

class MemoryStorage {
  #values = new Map();
  getItem(key) { return this.#values.get(key) ?? null; }
  setItem(key, value) { this.#values.set(key, String(value)); }
  removeItem(key) { this.#values.delete(key); }
}

test("invite URLs expose only the normalized room code", () => {
  const url = buildRoomInviteUrl("https://game.example/play?token=must-not-leak&room=OLD123#secret", "a2b3c4");
  assert.equal(url, "https://game.example/play?room=A2B3C4");
  assert.equal(roomCodeFromUrl(url), "A2B3C4");
  assert.equal(roomCodeFromUrl("https://game.example/play?room=bad"), "");
  assert.doesNotMatch(url, /token|secret|credential/i);
});

test("room credentials survive refresh only inside the current browser session", () => {
  const storage = new MemoryStorage();
  const firstPage = createRoomSessionStore(storage);
  firstPage.save({ code: "A2B3C4", reconnectToken: "device-only-token-01234567890123456789" });

  const refreshedPage = createRoomSessionStore(storage);
  assert.deepEqual(refreshedPage.load("a2b3c4"), {
    code: "A2B3C4",
    reconnectToken: "device-only-token-01234567890123456789",
  });
  assert.deepEqual(refreshedPage.loadActive(), {
    code: "A2B3C4",
    reconnectToken: "device-only-token-01234567890123456789",
  });

  refreshedPage.clear("A2B3C4");
  assert.equal(refreshedPage.load("A2B3C4"), null);
  assert.equal(refreshedPage.loadActive(), null);
});
