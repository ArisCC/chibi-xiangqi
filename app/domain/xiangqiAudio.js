export const XIANGQI_AUDIO_STORAGE_KEY = "little-xiangqi.audio.v1";

/** @type {Readonly<{enabled: boolean, volume: number}>} */
export const DEFAULT_XIANGQI_AUDIO_PREFERENCES = Object.freeze({
  enabled: true,
  volume: 0.45,
});

const TERMINAL_KINDS = new Set(["checkmate", "stalemate", "draw-repetition", "draw-quiet"]);

const CUE_TONES = Object.freeze({
  select: [{ frequency: 620, endFrequency: 760, duration: 0.07, type: "sine", gain: 0.16 }],
  move: [
    { frequency: 240, endFrequency: 210, duration: 0.08, type: "triangle", gain: 0.2 },
    { frequency: 330, endFrequency: 300, duration: 0.07, delay: 0.055, type: "sine", gain: 0.12 },
  ],
  capture: [
    { frequency: 150, endFrequency: 82, duration: 0.15, type: "square", gain: 0.14 },
    { frequency: 510, endFrequency: 180, duration: 0.12, delay: 0.025, type: "triangle", gain: 0.18 },
  ],
  invalid: [
    { frequency: 190, endFrequency: 155, duration: 0.09, type: "sawtooth", gain: 0.1 },
    { frequency: 155, endFrequency: 125, duration: 0.09, delay: 0.1, type: "sawtooth", gain: 0.1 },
  ],
  check: [
    { frequency: 440, endFrequency: 660, duration: 0.12, type: "triangle", gain: 0.16 },
    { frequency: 660, endFrequency: 880, duration: 0.16, delay: 0.11, type: "triangle", gain: 0.16 },
  ],
  victory: [
    { frequency: 392, endFrequency: 440, duration: 0.14, type: "sine", gain: 0.16 },
    { frequency: 523, endFrequency: 587, duration: 0.16, delay: 0.13, type: "sine", gain: 0.17 },
    { frequency: 659, endFrequency: 784, duration: 0.24, delay: 0.28, type: "sine", gain: 0.18 },
  ],
  defeat: [
    { frequency: 330, endFrequency: 294, duration: 0.16, type: "triangle", gain: 0.14 },
    { frequency: 247, endFrequency: 196, duration: 0.24, delay: 0.15, type: "triangle", gain: 0.15 },
  ],
  draw: [
    { frequency: 330, endFrequency: 330, duration: 0.15, type: "sine", gain: 0.14 },
    { frequency: 294, endFrequency: 294, duration: 0.2, delay: 0.15, type: "sine", gain: 0.14 },
  ],
});

export function normalizeXiangqiAudioVolume(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_XIANGQI_AUDIO_PREFERENCES.volume;
  return Math.min(1, Math.max(0, numeric));
}

export function loadXiangqiAudioPreferences(storage) {
  if (!storage?.getItem) return { ...DEFAULT_XIANGQI_AUDIO_PREFERENCES };
  try {
    const stored = JSON.parse(storage.getItem(XIANGQI_AUDIO_STORAGE_KEY) ?? "null");
    return {
      enabled: typeof stored?.enabled === "boolean" ? stored.enabled : DEFAULT_XIANGQI_AUDIO_PREFERENCES.enabled,
      volume: normalizeXiangqiAudioVolume(stored?.volume),
    };
  } catch {
    return { ...DEFAULT_XIANGQI_AUDIO_PREFERENCES };
  }
}

export function saveXiangqiAudioPreferences(storage, preferences) {
  if (!storage?.setItem) return false;
  try {
    storage.setItem(XIANGQI_AUDIO_STORAGE_KEY, JSON.stringify({
      enabled: preferences.enabled !== false,
      volume: normalizeXiangqiAudioVolume(preferences.volume),
    }));
    return true;
  } catch {
    return false;
  }
}

/** @param {import("./xiangqiTypes.js").GameStatus | null} status
 * @param {{playerSide?: import("./xiangqiTypes.js").Side | null}} [context] */
export function terminalAudioCue(status, { playerSide = null } = {}) {
  if (!status?.isTerminal || !TERMINAL_KINDS.has(status.kind)) return null;
  if (status.winner == null) return "draw";
  if (playerSide == null || status.winner === playerSide) return "victory";
  return "defeat";
}

/** @param {import("./xiangqiTypes.js").CommittedAudioAction} commit */
export function cuesForCommittedAction({ action, status = null, playerSide = null }) {
  if (!action || (action.type !== "move" && action.type !== "capture")) return [];
  const cues = [action.type === "capture" ? "capture" : "move"];
  if (status?.kind === "check" && !status.isTerminal) cues.push("check");
  const terminalCue = terminalAudioCue(status, { playerSide });
  if (terminalCue) cues.push(terminalCue);
  return cues;
}

export function cueForBoardInteraction({ canSelect, isOwnTurnPiece, hasLegalAction }) {
  if (!canSelect) return "invalid";
  if (isOwnTurnPiece) return "select";
  if (!hasLegalAction) return "invalid";
  return null;
}

export function createCommittedAudioTracker() {
  const seen = new Set();
  return Object.freeze({
    /** @param {import("./xiangqiTypes.js").CommittedAudioAction & {commitId: string}} commit */
    accept({ commitId, action, status = null, playerSide = null }) {
      if (typeof commitId !== "string" || commitId.length === 0) throw new TypeError("Audio commitId must be a non-empty string");
      if (seen.has(commitId)) return [];
      seen.add(commitId);
      return cuesForCommittedAction({ action, status, playerSide });
    },
  });
}

/**
 * Returns only moves newer than an already accepted online version. A first
 * snapshot (including reconnect) is synchronization, not a new audible move.
 */
/** @param {{currentVersion: number, snapshotVersion: number, actions: Array<{version: number, type: string, action: {type: string}}>, status?: import("./xiangqiTypes.js").GameStatus | null, roomCode: string}} snapshot */
export function getUnseenOnlineAudioCommits({ currentVersion, snapshotVersion, actions, status = null, roomCode }) {
  if (!Number.isInteger(currentVersion) || currentVersion < 0 || snapshotVersion <= currentVersion) return [];
  return actions
    .filter((event) => event.type === "move" && event.version > currentVersion && event.version <= snapshotVersion)
    .sort((first, second) => first.version - second.version)
    .map((event) => ({
      commitId: `online:${roomCode}:${event.version}`,
      action: event.action,
      status: event.version === snapshotVersion ? status : null,
    }));
}

function defaultContextFactory() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  return Context ? new Context() : null;
}

function scheduleTone(context, tone, startAt, volume) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const starts = startAt + (tone.delay ?? 0);
  const ends = starts + tone.duration;
  oscillator.type = tone.type;
  oscillator.frequency.setValueAtTime(tone.frequency, starts);
  oscillator.frequency.exponentialRampToValueAtTime(tone.endFrequency, ends);
  envelope.gain.setValueAtTime(0.0001, starts);
  envelope.gain.exponentialRampToValueAtTime(Math.max(0.0001, tone.gain * volume), starts + Math.min(0.018, tone.duration / 3));
  envelope.gain.exponentialRampToValueAtTime(0.0001, ends);
  oscillator.connect(envelope);
  envelope.connect(context.destination);
  oscillator.start(starts);
  oscillator.stop(ends + 0.02);
  return ends;
}

export function createProgrammaticAudioEngine({ contextFactory = defaultContextFactory } = {}) {
  let context = null;
  return Object.freeze({
    async unlock() {
      try {
        context ??= contextFactory();
        if (!context) return false;
        if (context.state === "suspended") await context.resume();
        return context.state === "running";
      } catch {
        return false;
      }
    },
    play(cues, volume = DEFAULT_XIANGQI_AUDIO_PREFERENCES.volume) {
      if (!context || context.state !== "running" || !Array.isArray(cues) || cues.length === 0) return false;
      let cursor = context.currentTime + 0.01;
      const normalizedVolume = normalizeXiangqiAudioVolume(volume);
      for (const cue of cues) {
        const tones = CUE_TONES[cue];
        if (!tones) continue;
        let cueEnd = cursor;
        for (const tone of tones) cueEnd = Math.max(cueEnd, scheduleTone(context, tone, cursor, normalizedVolume));
        cursor = cueEnd + 0.055;
      }
      return true;
    },
    async close() {
      if (!context) return;
      const closing = context;
      context = null;
      try { await closing.close(); } catch { /* Context shutdown is best-effort. */ }
    },
  });
}
