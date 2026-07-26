# Online room integration contract

This layer owns room lifecycle and persistence, not Xiangqi rules. It is safe
to use with polling on Sites/Cloudflare; no WebSocket or Durable Object is
required.

## Authoritative engine adapter

Wire the full rules engine in `app/onlineRoom/server.ts` by replacing the
`createUnwiredRoomEngine()` default passed to `createOnlineRoomRuntime()`. The
adapter must provide:

```ts
{
  createInitialState({ gameId }) {
    return { state: serializablePosition, turn: "red" };
  },
  validateAction({ state, action, side, version }) {
    return { ok: true };
    // or { ok: false, code: "INVALID_MOVE", message: "..." }
  },
  applyAction({ state, action, side, version }) {
    return { state: nextPosition, nextTurn: "black", status: "active" };
    // Return status: "finished" when the authoritative game ends.
  },
}
```

`state` and every returned action result must be JSON serializable and smaller
than 256 KiB. The server enforces the room version, authenticated side, turn,
and optimistic compare-and-swap before committing an accepted action. The
engine remains the only authority for move legality and resulting position.

## Public client transport

`app/onlineRoom/client.ts` exports `OnlineRoomClient` and
`createOnlineRoomClient`. A typical board integration is:

```ts
const roomClient = createOnlineRoomClient<Position, MoveAction>();
const created = await roomClient.createRoom();
// Persist created.player.reconnectToken in the app's approved private client storage.
await roomClient.joinRoom(roomCode);
const current = await roomClient.poll(roomCode, lastVersion);
await roomClient.move(roomCode, current.room.version, actionId, action);
await roomClient.requestRematch(roomCode);
```

Use `poll(code, lastVersion)` every few seconds or after a mutation. The
response carries the authoritative `room.state`, monotonic `room.version`,
`room.currentTurn`, and action log entries since `lastVersion`. Move requests
are idempotent by `actionId`: retrying the same action returns the accepted
result without advancing the version twice.

## Routes

- `POST /api/rooms` — create a six-character room; no side is assigned until both players roll.
- `POST /api/rooms/:code/join` — join the opening-roll stage, or reconnect with the same token.
- `POST /api/rooms/:code/roll` — authenticated player rolls once for the current opening round; the server assigns red to the higher roller after both rolls, and ties require both players to roll again.
- `GET /api/rooms/:code` — authenticated snapshot and events after
  `?afterVersion=n`; `/state` is an equivalent explicit polling endpoint.
- `POST /api/rooms/:code/move` — `{ expectedVersion, actionId, action }`.
- `POST /api/rooms/:code/rematch` — each side requests; reset starts only
  after both sides request and atomically swaps their red/black assignments.

Send the reconnect token in `x-room-reconnect-token` (or an Authorization
Bearer header). The server returns it only at create/join and stores only a
SHA-256 hash. It never writes the plaintext token to D1, action JSON, or logs.

## D1 and access policy

`.openai/hosting.json` declares the logical `DB` binding. The generated
The ordered `drizzle/` migrations create the room tables and opening-roll state;
apply every migration to the Sites D1 database before
using the API. No secret or credential is persisted.

Deployment remains owner-only/private until Aris explicitly approves a public
access-policy change. This lane does not deploy, publish, or change credentials.
