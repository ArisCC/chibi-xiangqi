import assert from "node:assert/strict";
import test from "node:test";

import { planOnlineSnapshotTransition } from "../app/onlineRoom/snapshotController.js";

const move = (version, actorId = `piece-${version}`) => ({
  version,
  type: "move",
  action: { type: "move", actorId, from: { x: 0, y: 0 }, to: { x: 0, y: 1 } },
});

test("snapshot transitions reject rollback and do not replay an accepted version", () => {
  assert.deepEqual(planOnlineSnapshotTransition({ currentVersion: 3, snapshotVersion: 2, actions: [], animationActive: false }), {
    kind: "stale",
    action: null,
    resetTerminal: false,
  });
  assert.deepEqual(planOnlineSnapshotTransition({ currentVersion: 3, snapshotVersion: 3, actions: [move(3)], animationActive: false }), {
    kind: "metadata",
    action: null,
    resetTerminal: false,
  });
});

test("exactly one unseen remote move animates once while bursts and active animation settle safely", () => {
  assert.deepEqual(planOnlineSnapshotTransition({ currentVersion: 3, snapshotVersion: 4, actions: [move(4)], animationActive: false }), {
    kind: "animate",
    action: move(4).action,
    resetTerminal: false,
  });
  assert.deepEqual(planOnlineSnapshotTransition({ currentVersion: 3, snapshotVersion: 4, actions: [move(4)], animationActive: true }), {
    kind: "queue",
    action: null,
    resetTerminal: false,
  });
  assert.deepEqual(planOnlineSnapshotTransition({ currentVersion: 2, snapshotVersion: 4, actions: [move(3), move(4)], animationActive: false }), {
    kind: "replace",
    action: null,
    resetTerminal: false,
  });
});

test("a synchronized rematch replaces the board and reopens terminal state", () => {
  assert.deepEqual(planOnlineSnapshotTransition({
    currentVersion: 4,
    snapshotVersion: 5,
    actions: [{ version: 5, type: "rematch", action: { type: "rematch" } }],
    animationActive: false,
  }), {
    kind: "replace",
    action: null,
    resetTerminal: true,
  });
});
