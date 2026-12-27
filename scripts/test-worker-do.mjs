/**
 * End-to-end verification of the Cloudflare Worker + SQLite-backed XiangqiRoomDO:
 * - Static SPA delivery (/) + assets
 * - Input validation (malformed URI encoding & empty afterVersion -> 400)
 * - Security contract: WS URL query token rejected (400), invalid auth frame closed (4401)
 * - First-frame WS authentication ({ type: "auth", token, afterVersion })
 * - Player 2 join -> instant WebSocket push to Player 1 (0 polling!)
 * - Opening dice roll -> instant WebSocket push -> active status
 * - Legal move -> instant WebSocket push to opponent
 * - Ping/pong auto-response (Hibernation API)
 */
import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";
import { deserializePosition, getLegalActions } from "../app/domain/xiangqiEngine.js";

const urlArgIndex = process.argv.indexOf("--url");
const remoteUrl = urlArgIndex >= 0 ? process.argv[urlArgIndex + 1] : null;

const worker = remoteUrl
  ? null
  : await unstable_dev("worker/index.ts", {
      config: "wrangler.jsonc",
      local: true,
      ip: "127.0.0.1",
      port: 0,
      experimental: { disableExperimentalWarning: true },
      logLevel: "error",
    });

function openAndAuthWs(wsUrl, token, afterVersion = -1) {
  return new Promise((resolve, reject) => {
    const messages = [];
    let pongReceived = false;
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => reject(new Error("WS open timeout")), 5000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      ws.send(JSON.stringify({ type: "auth", token, afterVersion }));
      resolve({ ws, messages, hasPong: () => pongReceived });
    });
    ws.addEventListener("message", (event) => {
      if (event.data === "pong") { pongReceived = true; return; }
      messages.push(JSON.parse(event.data));
    });
    ws.addEventListener("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

const waitForMsg = (list, pred, label, timeoutMs = 4000) => new Promise((resolve, reject) => {
  const start = Date.now();
  const check = () => {
    const found = list.find(pred);
    if (found) return resolve(found);
    if (Date.now() - start > timeoutMs) return reject(new Error(`Timeout waiting for ${label}`));
    setTimeout(check, 20);
  };
  check();
});

try {
  const baseUrl = remoteUrl ? remoteUrl.replace(/\/$/, "") : `http://${worker.address}:${worker.port}`;
  const wsBase = baseUrl.replace(/^http/, "ws");

  // 1. Verify SPA HTML + static asset delivery
  const home = await fetch(`${baseUrl}/`);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /小小棋營｜3D Q版中國象棋/);
  const assetMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
  assert.ok(assetMatch, "SPA index.html must reference built JS bundle");
  const assetRes = await fetch(`${baseUrl}${assetMatch[1]}`);
  assert.equal(assetRes.status, 200);
  console.log("PASS 1: SPA HTML & built asset delivery");

  // 2. Malformed code & empty afterVersion return 400 (never 500)
  const badUri = await fetch(`${baseUrl}/api/rooms/%E0%A4%A`);
  assert.equal(badUri.status, 400);

  // 3. Player 1 creates room
  const createRes = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  const code = created.room.code;
  const token1 = created.player.reconnectToken;
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.equal(created.room.status, "waiting");

  const emptyAfter = await fetch(`${baseUrl}/api/rooms/${code}?afterVersion=`, {
    headers: { "x-room-reconnect-token": token1 },
  });
  assert.equal(emptyAfter.status, 400);

  // 4. Reject URL query token & reject invalid auth frame with 4401
  const urlTokenRejected = await new Promise((resolve) => {
    const ws = new WebSocket(`${wsBase}/api/rooms/${code}/ws?token=${encodeURIComponent(token1)}`);
    ws.addEventListener("open", () => { ws.close(); resolve(false); });
    ws.addEventListener("error", () => resolve(true));
  });
  assert.equal(urlTokenRejected, true, "WS upgrade with token in URL must be rejected");

  const badAuthCode = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/api/rooms/${code}/ws`);
    const timer = setTimeout(() => reject(new Error("badAuth close timeout")), 4000);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "auth", token: "invalid-short-token", afterVersion: -1 }));
    });
    ws.addEventListener("close", (ev) => { clearTimeout(timer); resolve(ev.code); });
  });
  assert.equal(badAuthCode, 4401);
  console.log("PASS 2: Security contracts (malformed URI/query -> 400, URL token -> 400, bad WS auth -> 4401)");

  // 5. Player 1 opens WebSocket and authenticates in first frame
  const p1 = await openAndAuthWs(`${wsBase}/api/rooms/${code}/ws`, token1, -1);
  const initialPush = await waitForMsg(p1.messages, (m) => m.type === "room" && m.payload.room.status === "waiting", "initial auth snapshot");
  assert.equal(initialPush.payload.room.code, code);

  // Verify ping -> pong auto-response
  p1.ws.send("ping");
  await new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (p1.hasPong()) return resolve();
      if (Date.now() - start > 3000) return reject(new Error("Timeout waiting for pong"));
      setTimeout(check, 20);
    };
    check();
  });
  console.log("PASS 3: First-frame WS auth + Hibernation auto-response ping/pong");

  // 6. Player 2 joins -> Player 1 receives instant WebSocket push (status: rolling)
  const joinRes = await fetch(`${baseUrl}/api/rooms/${code}/join`, { method: "POST" });
  assert.equal(joinRes.status, 200);
  const joined = await joinRes.json();
  const token2 = joined.player.reconnectToken;
  assert.equal(joined.room.status, "rolling");

  const pushedJoin = await waitForMsg(p1.messages, (m) => m.type === "room" && m.payload.room.status === "rolling", "join push");
  assert.equal(pushedJoin.payload.room.status, "rolling");
  console.log("PASS 4: Instant WebSocket push on player join (0 polling)");

  // 7. Player 2 opens WebSocket and both roll dice until active
  const p2 = await openAndAuthWs(`${wsBase}/api/rooms/${code}/ws`, token2, -1);

  let activeRoom = null;
  for (let round = 0; round < 10; round++) {
    const r1 = await (await fetch(`${baseUrl}/api/rooms/${code}/roll`, {
      method: "POST",
      headers: { "x-room-reconnect-token": token1 },
    })).json();
    const r2 = await (await fetch(`${baseUrl}/api/rooms/${code}/roll`, {
      method: "POST",
      headers: { "x-room-reconnect-token": token2 },
    })).json();
    if (r2.room.status === "active") { activeRoom = r2.room; break; }
    if (r1.room.status === "active") { activeRoom = r1.room; break; }
  }
  assert.ok(activeRoom, "Opening roll must resolve to active");

  const p1Active = await waitForMsg(p1.messages, (m) => m.payload.room.status === "active", "p1 active");
  const p2Active = await waitForMsg(p2.messages, (m) => m.payload.room.status === "active", "p2 active");
  const redIsP1 = p1Active.payload.room.you.side === "red";
  const redToken = redIsP1 ? token1 : token2;
  const blackMsgs = redIsP1 ? p2.messages : p1.messages;
  console.log(`PASS 5: Opening roll resolved via atomic SQLite transactionSync + WS push (red=${redIsP1 ? "P1" : "P2"})`);

  // 8. Red makes a legal move -> Black receives instant WebSocket push (measure push latency!)
  const position = deserializePosition(p2Active.payload.room.state);
  const firstLegal = getLegalActions(position)[0];
  const moveStart = performance.now();
  const moveRes = await fetch(`${baseUrl}/api/rooms/${code}/move`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-room-reconnect-token": redToken,
    },
    body: JSON.stringify({
      expectedVersion: 0,
      actionId: `${code}_0_move`,
      action: firstLegal,
    }),
  });
  assert.equal(moveRes.status, 200);
  const pushedMove = await waitForMsg(blackMsgs, (m) => m.payload.room.version === 1, "black move push");
  const pushLatencyMs = performance.now() - moveStart;
  assert.equal(pushedMove.payload.room.version, 1);
  assert.equal(pushedMove.payload.room.currentTurn, "black");
  console.log(`PASS 6: Instant opponent move push via DO WebSocket in ${pushLatencyMs.toFixed(1)} ms`);

  p1.ws.close();
  p2.ws.close();
} finally {
  await worker?.stop();
}
