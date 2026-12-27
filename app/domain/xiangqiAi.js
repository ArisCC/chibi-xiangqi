/**
 * Deterministic, browser-safe Xiangqi AI.
 *
 * Consumes the public Position seam and returns an exact public legal Action.
 * Standard positions use the zero-GC `xiangqiFastSearch` kernel; legacy
 * incomplete/general-capture positions fall back to the public-seam minimax.
 */

import {
  applyAction,
  getGameStatus,
  getLegalActions,
} from "./xiangqiEngine.js";
import { runFastSearch } from "./xiangqiFastSearch.js";

export const AI_DIFFICULTIES = Object.freeze({
  beginner: Object.freeze({ depth: 1, maxNodes: 24, strategy: "deterministic-legal" }),
  easy: Object.freeze({ depth: 1, maxNodes: 96, strategy: "greedy" }),
  normal: Object.freeze({ depth: 2, maxNodes: 1024, strategy: "minimax" }),
  hard: Object.freeze({ depth: 3, maxNodes: 3000, strategy: "minimax" }),
  expert: Object.freeze({ depth: 3, maxNodes: 6000, strategy: "minimax" }),
});

/**
 * Interactive Worker budgets used by the browser UI so higher difficulties
 * leverage the 100x+ fast engine without changing synchronous test defaults.
 */
export const AI_WORKER_PROFILES = Object.freeze({
  beginner: Object.freeze({ depth: 1, maxNodes: 24, timeBudgetMs: 0, useQuiescence: false }),
  easy: Object.freeze({ depth: 1, maxNodes: 96, timeBudgetMs: 0, useQuiescence: false }),
  normal: Object.freeze({ depth: 3, maxNodes: 25_000, timeBudgetMs: 60, useQuiescence: false }),
  hard: Object.freeze({ depth: 5, maxNodes: 80_000, timeBudgetMs: 140, useQuiescence: true }),
  expert: Object.freeze({ depth: 6, maxNodes: 250_000, timeBudgetMs: 260, useQuiescence: true }),
});

export const AI_DIFFICULTY_LABELS = Object.freeze({
  beginner: "入門",
  easy: "簡單",
  normal: "普通",
  hard: "困難",
  expert: "高手",
});

const MATERIAL = Object.freeze({
  general: 100000,
  rook: 900,
  cannon: 450,
  horse: 400,
  elephant: 200,
  advisor: 200,
  soldier: 100,
});

const MATE_SCORE = 1_000_000;
const MAX_DEPTH = 10;
const MAX_NODES = 1_000_000;

function terminalWinnerScore(status, perspective, plyFromRoot = 0) {
  if (status.winner === null) return null;
  return status.winner === perspective
    ? MATE_SCORE - plyFromRoot
    : -MATE_SCORE + plyFromRoot;
}

function assertSide(side) {
  if (side !== "red" && side !== "black") throw new TypeError(`Unknown AI side: ${side}`);
}

function signFor(side) {
  return side === "red" ? 1 : -1;
}

function clampInteger(value, minimum, maximum, label) {
  if (!Number.isInteger(value)) throw new TypeError(`${label} must be an integer`);
  return Math.min(maximum, Math.max(minimum, value));
}

function stableIndex(value, length) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % length;
}

function compareSearchActions(first, second) {
  const firstCapture = first.type === "capture" ? 0 : 1;
  const secondCapture = second.type === "capture" ? 0 : 1;
  return firstCapture - secondCapture
    || first.from.y - second.from.y
    || first.from.x - second.from.x
    || first.to.y - second.to.y
    || first.to.x - second.to.x
    || first.actorId.localeCompare(second.actorId)
    || (first.targetId ?? "").localeCompare(second.targetId ?? "");
}

function positionalValue(piece) {
  const advance = piece.side === "red" ? 9 - piece.position.y : piece.position.y;
  const centrality = 4 - Math.abs(piece.position.x - 4);
  switch (piece.type) {
    case "soldier":
      return advance * 6 + (advance >= 5 ? 12 : 0) + centrality * 2;
    case "horse":
      return centrality * 5 + (piece.position.y >= 2 && piece.position.y <= 7 ? 4 : 0);
    case "cannon":
      return centrality * 3;
    case "rook":
      return centrality * 2;
    case "advisor":
    case "elephant":
      return centrality;
    case "general":
      return centrality * 2;
    default:
      return 0;
  }
}

/** A deterministic material-plus-positional score from the requested side's perspective. */
export function evaluatePosition(position, perspective = position.sideToMove) {
  assertSide(perspective);
  const status = getGameStatus(position);
  const terminalWinner = terminalWinnerScore(status, perspective);
  if (terminalWinner !== null) return terminalWinner;
  if (status.isTerminal) return 0;

  let redScore = 0;
  for (const piece of position.pieces) {
    const value = MATERIAL[piece.type] + positionalValue(piece);
    redScore += piece.side === "red" ? value : -value;
  }
  return redScore * signFor(perspective);
}

function terminalScore(position, perspective, plyFromRoot) {
  const status = getGameStatus(position);
  const terminalWinner = terminalWinnerScore(status, perspective, plyFromRoot);
  if (terminalWinner !== null) return terminalWinner;
  if (status.isTerminal) return 0;
  return null;
}

function searchConfig(options = {}) {
  const difficulty = options.difficulty ?? "easy";
  const defaults = AI_DIFFICULTIES[difficulty];
  if (!defaults) throw new TypeError(`Unknown AI difficulty: ${difficulty}`);
  const depth = clampInteger(options.depth ?? defaults.depth, 1, MAX_DEPTH, "AI depth");
  const maxNodes = clampInteger(options.maxNodes ?? defaults.maxNodes, 1, MAX_NODES, "AI maxNodes");
  const timeBudgetMs = typeof options.timeBudgetMs === "number" && options.timeBudgetMs > 0 ? options.timeBudgetMs : 0;
  const useQuiescence = Boolean(options.useQuiescence) && defaults.strategy === "minimax";
  return { difficulty, depth, maxNodes, strategy: defaults.strategy, timeBudgetMs, useQuiescence };
}

function supportsFastKernel(position) {
  if (position.allowIncomplete || position.allowGeneralCapture) return false;
  let redGeneral = false;
  let blackGeneral = false;
  for (const p of position.pieces) {
    if (p.type === "general") {
      if (p.side === "red") redGeneral = true;
      else if (p.side === "black") blackGeneral = true;
    }
  }
  return redGeneral && blackGeneral;
}

function fallbackMinimax(position, depth, alpha, beta, perspective, context, plyFromRoot) {
  if (context.nodes >= context.maxNodes) {
    context.completed = false;
    return evaluatePosition(position, perspective);
  }
  context.nodes += 1;

  const terminal = terminalScore(position, perspective, plyFromRoot);
  if (terminal !== null || depth === 0) {
    return terminal ?? evaluatePosition(position, perspective);
  }

  const actions = getLegalActions(position).sort(compareSearchActions);
  if (actions.length === 0) return evaluatePosition(position, perspective);
  const maximizing = position.sideToMove === perspective;
  let best = maximizing ? -Infinity : Infinity;
  let explored = 0;

  for (const action of actions) {
    if (context.nodes >= context.maxNodes) {
      context.completed = false;
      break;
    }
    explored += 1;
    const child = applyAction(position, action).position;
    const score = fallbackMinimax(child, depth - 1, alpha, beta, perspective, context, plyFromRoot + 1);
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha) break;
  }
  return explored === 0 ? evaluatePosition(position, perspective) : best;
}

/**
 * Returns bounded diagnostics plus a legal best Action. The UI-facing
 * `chooseAction` below intentionally strips diagnostics and returns only the
 * Action seam.
 */
export function searchBestAction(position, options = {}) {
  const config = searchConfig(options);
  const perspective = options.perspective ?? position.sideToMove;
  assertSide(perspective);
  const actions = getLegalActions(position).sort(compareSearchActions);
  if (actions.length === 0) {
    return {
      action: null,
      score: evaluatePosition(position, perspective),
      nodes: 0,
      depth: config.depth,
      completed: true,
      strategy: config.strategy,
    };
  }

  if (config.strategy === "deterministic-legal") {
    const keySeed = position.positionKey ?? actions[0]?.positionKey ?? position.history?.at(-1) ?? "";
    return {
      action: actions[stableIndex(keySeed, actions.length)],
      score: evaluatePosition(position, perspective),
      nodes: 0,
      depth: 0,
      completed: true,
      strategy: config.strategy,
    };
  }

  if (supportsFastKernel(position)) {
    const fast = runFastSearch(position, actions, {
      depth: config.depth,
      maxNodes: config.maxNodes,
      strategy: config.strategy,
      perspective,
      useQuiescence: config.useQuiescence,
      timeBudgetMs: config.timeBudgetMs,
    });
    return {
      action: actions[fast.moveIndex],
      score: fast.score,
      nodes: fast.nodes,
      depth: fast.depth,
      completed: fast.completed,
      strategy: config.strategy,
    };
  }

  // Fallback for legacy incomplete/general-capture positions
  const context = { maxNodes: config.maxNodes, nodes: 0, completed: true };
  const maximizing = position.sideToMove === perspective;
  let bestAction = actions[0];
  let bestScore = maximizing ? -Infinity : Infinity;
  let alpha = -Infinity;
  let beta = Infinity;

  for (const action of actions) {
    if (context.nodes >= context.maxNodes) {
      context.completed = false;
      break;
    }
    const child = applyAction(position, action).position;
    const score = fallbackMinimax(child, config.depth - 1, alpha, beta, perspective, context, 1);
    const isBetter = maximizing ? score > bestScore : score < bestScore;
    if (isBetter) {
      bestAction = action;
      bestScore = score;
    }
    if (maximizing) alpha = Math.max(alpha, bestScore);
    else beta = Math.min(beta, bestScore);
    if (!context.completed) break;
  }

  return {
    action: bestAction,
    score: bestScore,
    nodes: context.nodes,
    depth: config.depth,
    completed: context.completed,
    strategy: config.strategy,
  };
}

/** Returns only a legal Action or null when the Position is terminal. */
export function chooseAction(position, options = {}) {
  return searchBestAction(position, options).action;
}
