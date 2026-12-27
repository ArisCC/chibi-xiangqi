export const XIANGQI_MODES = Object.freeze(["computer", "hotseat", "online"]);

function assertMode(mode) {
  if (!XIANGQI_MODES.includes(mode)) throw new TypeError(`Unknown Xiangqi mode: ${mode}`);
}

/** @param {{mode: import("./xiangqiTypes.js").Mode, sideToMove: import("./xiangqiTypes.js").Side, playerSide?: import("./xiangqiTypes.js").Side | null, roomStatus?: import("./xiangqiTypes.js").RoomStatus | null, animationActive?: boolean, isTerminal?: boolean}} options */
export function getModePolicy({
  mode,
  sideToMove,
  playerSide = null,
  roomStatus = null,
  animationActive = false,
  isTerminal = false,
}) {
  assertMode(mode);
  if (animationActive || isTerminal) return { canSelect: false, shouldTriggerAi: false };

  if (mode === "computer") {
    return {
      canSelect: sideToMove === "red",
      shouldTriggerAi: sideToMove === "black",
    };
  }
  if (mode === "hotseat") return { canSelect: true, shouldTriggerAi: false };
  return {
    canSelect: roomStatus === "active" && playerSide !== null && sideToMove === playerSide,
    shouldTriggerAi: false,
  };
}

/** @param {import("./xiangqiTypes.js").Mode} mode
 * @param {import("./xiangqiTypes.js").Side | null} [playerSide]
 * @returns {import("./xiangqiTypes.js").TerminalContext} */
export function terminalContextForMode(mode, playerSide = null) {
  assertMode(mode);
  if (mode === "computer") return { mode, playerSide: "red" };
  if (mode === "hotseat") return { mode, playerSide: null };
  return { mode, playerSide };
}

export function createModeResetState(mode, position) {
  assertMode(mode);
  return {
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
  };
}
