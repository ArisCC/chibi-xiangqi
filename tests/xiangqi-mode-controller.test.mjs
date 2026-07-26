import assert from "node:assert/strict";
import test from "node:test";

import {
  createModeResetState,
  getModePolicy,
  terminalContextForMode,
} from "../app/domain/xiangqiModeController.js";

const ACTIVE_TURN_CASES = [
  { mode: "computer", sideToMove: "red", playerSide: null, roomStatus: null, canSelect: true, shouldTriggerAi: false },
  { mode: "computer", sideToMove: "black", playerSide: null, roomStatus: null, canSelect: false, shouldTriggerAi: true },
  { mode: "hotseat", sideToMove: "red", playerSide: null, roomStatus: null, canSelect: true, shouldTriggerAi: false },
  { mode: "hotseat", sideToMove: "black", playerSide: null, roomStatus: null, canSelect: true, shouldTriggerAi: false },
  { mode: "online", sideToMove: "red", playerSide: "red", roomStatus: "active", canSelect: true, shouldTriggerAi: false },
  { mode: "online", sideToMove: "black", playerSide: "red", roomStatus: "active", canSelect: false, shouldTriggerAi: false },
  { mode: "online", sideToMove: "red", playerSide: "red", roomStatus: "waiting", canSelect: false, shouldTriggerAi: false },
];

test("mode policy separates computer, shared-device, and online turn ownership", () => {
  for (const testCase of ACTIVE_TURN_CASES) {
    const actual = getModePolicy({
      ...testCase,
      animationActive: false,
      isTerminal: false,
    });
    assert.equal(actual.canSelect, testCase.canSelect, JSON.stringify(testCase));
    assert.equal(actual.shouldTriggerAi, testCase.shouldTriggerAi, JSON.stringify(testCase));
  }

  for (const blockedBy of ["animationActive", "isTerminal"]) {
    const actual = getModePolicy({
      mode: "hotseat",
      sideToMove: "black",
      playerSide: null,
      roomStatus: null,
      animationActive: blockedBy === "animationActive",
      isTerminal: blockedBy === "isTerminal",
    });
    assert.deepEqual(actual, { canSelect: false, shouldTriggerAi: false });
  }
});

test("terminal perspective is explicit for all three product modes", () => {
  assert.deepEqual(terminalContextForMode("computer", null), { mode: "computer", playerSide: "red" });
  assert.deepEqual(terminalContextForMode("hotseat", null), { mode: "hotseat", playerSide: null });
  assert.deepEqual(terminalContextForMode("online", "black"), { mode: "online", playerSide: "black" });
});

test("mode reset clears transient board, terminal, and room state", () => {
  const position = { sideToMove: "red", ply: 0 };
  for (const mode of ["computer", "hotseat", "online"]) {
    assert.deepEqual(createModeResetState(mode, position), {
      mode,
      position,
      selectedPieceId: null,
      animation: null,
      viewedTerminalKey: null,
      rematchPending: false,
      roomCode: "",
      roomSide: null,
      roomStatus: null,
      roomVersion: -1,
      roomMessage: "",
    });
  }
});
