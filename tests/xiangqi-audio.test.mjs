import assert from "node:assert/strict";
import test from "node:test";

import {
  XIANGQI_AUDIO_STORAGE_KEY,
  cueForBoardInteraction,
  createCommittedAudioTracker,
  createProgrammaticAudioEngine,
  getUnseenOnlineAudioCommits,
  loadXiangqiAudioPreferences,
  saveXiangqiAudioPreferences,
  terminalAudioCue,
} from "../app/domain/xiangqiAudio.js";

const move = { type: "move", actorId: "red-rook", from: { x: 0, y: 9 }, to: { x: 0, y: 8 } };
const capture = { type: "capture", actorId: "red-rook", targetId: "black-rook", from: { x: 0, y: 9 }, to: { x: 0, y: 0 } };

test("board interactions distinguish selection, invalid input, and a move awaiting commit", () => {
  assert.equal(cueForBoardInteraction({ canSelect: true, isOwnTurnPiece: true, hasLegalAction: false }), "select");
  assert.equal(cueForBoardInteraction({ canSelect: true, isOwnTurnPiece: false, hasLegalAction: false }), "invalid");
  assert.equal(cueForBoardInteraction({ canSelect: false, isOwnTurnPiece: true, hasLegalAction: false }), "invalid");
  assert.equal(cueForBoardInteraction({ canSelect: true, isOwnTurnPiece: false, hasLegalAction: true }), null);
});

test("committed moves map to move, capture, check, victory, defeat, and draw cues", () => {
  const tracker = createCommittedAudioTracker();
  assert.deepEqual(tracker.accept({ commitId: "local:1:1", action: move }), ["move"]);
  assert.deepEqual(tracker.accept({ commitId: "local:1:2", action: capture, status: { kind: "check", isTerminal: false } }), ["capture", "check"]);
  assert.deepEqual(tracker.accept({ commitId: "local:1:3", action: move, status: { kind: "checkmate", isTerminal: true, winner: "red" }, playerSide: "red" }), ["move", "victory"]);
  assert.deepEqual(tracker.accept({ commitId: "local:1:4", action: move, status: { kind: "stalemate", isTerminal: true, winner: "black" }, playerSide: "red" }), ["move", "defeat"]);
  assert.deepEqual(tracker.accept({ commitId: "local:1:5", action: move, status: { kind: "draw-repetition", isTerminal: true, winner: null } }), ["move", "draw"]);
  assert.equal(terminalAudioCue({ kind: "active", isTerminal: false }), null);
});

test("the same committed state is audible exactly once", () => {
  const tracker = createCommittedAudioTracker();
  const commit = { commitId: "online:ABC123:7", action: capture, status: { kind: "check", isTerminal: false } };
  assert.deepEqual(tracker.accept(commit), ["capture", "check"]);
  assert.deepEqual(tracker.accept(commit), []);
});

test("online polling emits unseen committed actions but initial sync, reconnect, and replay stay silent", () => {
  const actions = [
    { version: 4, type: "move", action: move },
    { version: 5, type: "move", action: capture },
  ];
  assert.deepEqual(getUnseenOnlineAudioCommits({ currentVersion: -1, snapshotVersion: 5, actions, roomCode: "ABC123" }), []);
  assert.deepEqual(getUnseenOnlineAudioCommits({ currentVersion: 3, snapshotVersion: 5, actions, roomCode: "ABC123", status: { kind: "check", isTerminal: false } }), [
    { commitId: "online:ABC123:4", action: move, status: null },
    { commitId: "online:ABC123:5", action: capture, status: { kind: "check", isTerminal: false } },
  ]);
  assert.deepEqual(getUnseenOnlineAudioCommits({ currentVersion: 5, snapshotVersion: 5, actions, roomCode: "ABC123" }), []);
  assert.deepEqual(getUnseenOnlineAudioCommits({ currentVersion: 5, snapshotVersion: 4, actions, roomCode: "ABC123" }), []);
});

test("audio preferences survive storage and recover safely from invalid data", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(saveXiangqiAudioPreferences(storage, { enabled: false, volume: 1.7 }), true);
  assert.equal(values.has(XIANGQI_AUDIO_STORAGE_KEY), true);
  assert.deepEqual(loadXiangqiAudioPreferences(storage), { enabled: false, volume: 1 });
  values.set(XIANGQI_AUDIO_STORAGE_KEY, "not-json");
  assert.deepEqual(loadXiangqiAudioPreferences(storage), { enabled: true, volume: 0.45 });
});

test("Web Audio is created only by unlock and cues schedule only after it is running", async () => {
  const starts = [];
  let factoryCalls = 0;
  const parameter = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const context = {
    state: "suspended",
    currentTime: 10,
    destination: {},
    async resume() { this.state = "running"; },
    async close() { this.state = "closed"; },
    createOscillator() { return { frequency: parameter(), connect() {}, start(at) { starts.push(at); }, stop() {}, type: "sine" }; },
    createGain() { return { gain: parameter(), connect() {} }; },
  };
  const engine = createProgrammaticAudioEngine({ contextFactory: () => { factoryCalls += 1; return context; } });
  assert.equal(engine.play(["select"], 0.5), false);
  assert.equal(factoryCalls, 0);
  assert.equal(await engine.unlock(), true);
  assert.equal(factoryCalls, 1);
  assert.equal(engine.play(["select", "invalid"], 0.5), true);
  assert.ok(starts.length >= 3);
  await engine.close();
});
