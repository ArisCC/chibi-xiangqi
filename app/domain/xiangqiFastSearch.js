/**
 * High-throughput, zero-GC Xiangqi search kernel operating on a flat Int8Array(90) board.
 *
 * Preserves full rule parity with `xiangqiEngine.js` (palaces, horse legs,
 * elephant eyes, cannon screens, river-crossed soldiers, flying generals,
 * checkmate/stalemate winner precedence, 3-fold repetition, and 120-ply quiet draw)
 * while keeping the public Position/Action seam unchanged.
 */

const WIDTH = 9;
const HEIGHT = 10;
const BOARD_SIZE = 90;

const EMPTY = 0;
const GENERAL = 1;
const ADVISOR = 2;
const ELEPHANT = 3;
const HORSE = 4;
const ROOK = 5;
const CANNON = 6;
const SOLDIER = 7;

const RED_SIDE = 1;
const BLACK_SIDE = -1;

const MATE_SCORE = 1_000_000;
const REPETITION_LIMIT = 3;
const QUIET_PLY_LIMIT = 120;

const MAX_PLY = 64;
const MAX_MOVES_PER_PLY = 128;

const TYPE_TO_CODE = Object.freeze({
  general: GENERAL,
  advisor: ADVISOR,
  elephant: ELEPHANT,
  horse: HORSE,
  rook: ROOK,
  cannon: CANNON,
  soldier: SOLDIER,
});

// Matches xiangqiEngine.js TYPE_ORDER for parsing repetition keys
const ENGINE_ORDER_TO_CODE = new Int8Array([
  GENERAL,  // 0: general
  ADVISOR,  // 1: advisor
  ELEPHANT, // 2: elephant
  HORSE,    // 3: horse
  ROOK,     // 4: rook
  CANNON,   // 5: cannon
  SOLDIER,  // 6: soldier
]);

const MATERIAL_BY_CODE = new Int32Array([
  0,
  100000, // general
  200,    // advisor
  200,    // elephant
  400,    // horse
  900,    // rook
  450,    // cannon
  100,    // soldier
]);

const MVV_VICTIM = new Int32Array([0, 700, 200, 200, 400, 900, 450, 100]);
const MVV_ATTACKER = new Int32Array([0, 7, 2, 2, 4, 9, 5, 1]);

// Precomputed Piece-Square Tables (exact parity with xiangqiAi.js MATERIAL + positionalValue)
const PST_RED = Array.from({ length: 8 }, () => new Int32Array(BOARD_SIZE));
const PST_BLACK = Array.from({ length: 8 }, () => new Int32Array(BOARD_SIZE));

(function initPst() {
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const sq = y * WIDTH + x;
      const centrality = 4 - Math.abs(x - 4);
      const redAdvance = 9 - y;
      const blackAdvance = y;

      for (let code = 1; code <= 7; code++) {
        const mat = MATERIAL_BY_CODE[code];
        let redPos = 0;
        let blackPos = 0;
        if (code === SOLDIER) {
          redPos = redAdvance * 6 + (redAdvance >= 5 ? 12 : 0) + centrality * 2;
          blackPos = blackAdvance * 6 + (blackAdvance >= 5 ? 12 : 0) + centrality * 2;
        } else if (code === HORSE) {
          const midBonus = y >= 2 && y <= 7 ? 4 : 0;
          redPos = centrality * 5 + midBonus;
          blackPos = centrality * 5 + midBonus;
        } else if (code === CANNON) {
          redPos = centrality * 3;
          blackPos = centrality * 3;
        } else if (code === ROOK || code === GENERAL) {
          redPos = centrality * 2;
          blackPos = centrality * 2;
        } else if (code === ADVISOR || code === ELEPHANT) {
          redPos = centrality;
          blackPos = centrality;
        }
        PST_RED[code][sq] = mat + redPos;
        PST_BLACK[code][sq] = mat + blackPos;
      }
    }
  }
})();

// Deterministic 64-bit Zobrist keys (split into two 32-bit unsigned ints for zero-BigInt speed)
const ZOBRIST_LO = new Uint32Array(15 * BOARD_SIZE);
const ZOBRIST_HI = new Uint32Array(15 * BOARD_SIZE);
let ZOBRIST_SIDE_LO = 0;
let ZOBRIST_SIDE_HI = 0;

(function initZobrist() {
  let state = 0x9e3779b9;
  const nextU32 = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  for (let i = 0; i < 15 * BOARD_SIZE; i++) {
    ZOBRIST_LO[i] = nextU32();
    ZOBRIST_HI[i] = nextU32();
  }
  ZOBRIST_SIDE_LO = nextU32();
  ZOBRIST_SIDE_HI = nextU32();
})();

function zobristIndex(piece, sq) {
  return (piece + 7) * BOARD_SIZE + sq;
}

// Precomputed move geometry tables
const HORSE_STEPS = [
  { dx: -2, dy: -1, lx: -1, ly: 0 },
  { dx: -2, dy: 1, lx: -1, ly: 0 },
  { dx: -1, dy: -2, lx: 0, ly: -1 },
  { dx: -1, dy: 2, lx: 0, ly: 1 },
  { dx: 1, dy: -2, lx: 0, ly: -1 },
  { dx: 1, dy: 2, lx: 0, ly: 1 },
  { dx: 2, dy: -1, lx: 1, ly: 0 },
  { dx: 2, dy: 1, lx: 1, ly: 0 },
];

// Reverse horse attacks from target square (if attacker horse is at target + (dx,dy), its leg is at target + (lx,ly))
const REV_HORSE_ATTACKS = [
  { dx: -2, dy: -1, lx: -1, ly: -1 },
  { dx: -2, dy: 1, lx: -1, ly: 1 },
  { dx: -1, dy: -2, lx: -1, ly: -1 },
  { dx: -1, dy: 2, lx: -1, ly: 1 },
  { dx: 1, dy: -2, lx: 1, ly: -1 },
  { dx: 1, dy: 2, lx: 1, ly: 1 },
  { dx: 2, dy: -1, lx: 1, ly: -1 },
  { dx: 2, dy: 1, lx: 1, ly: 1 },
];

const ELEPHANT_STEPS = [
  { dx: -2, dy: -2, ex: -1, ey: -1 },
  { dx: -2, dy: 2, ex: -1, ey: 1 },
  { dx: 2, dy: -2, ex: 1, ey: -1 },
  { dx: 2, dy: 2, ex: 1, ey: 1 },
];

const ADVISOR_STEPS = [
  { dx: -1, dy: -1 },
  { dx: -1, dy: 1 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
];

const ORTHO_DIRS = [
  { dx: 0, dy: -1, dsq: -9 },
  { dx: -1, dy: 0, dsq: -1 },
  { dx: 1, dy: 0, dsq: 1 },
  { dx: 0, dy: 1, dsq: 9 },
];

function inPalace(side, x, y) {
  if (x < 3 || x > 5) return false;
  return side === RED_SIDE ? (y >= 7 && y <= 9) : (y >= 0 && y <= 2);
}

// Move packing:
// bits 0..6: from (0..89)
// bits 7..13: to (0..89)
// bits 14..18: captured piece + 7 (0..14)
function packMove(from, to, captured) {
  return from | (to << 7) | ((captured + 7) << 14);
}
function moveFrom(m) { return m & 0x7f; }
function moveTo(m) { return (m >>> 7) & 0x7f; }
function moveCaptured(m) { return ((m >>> 14) & 0x1f) - 7; }

// Transposition Table (fixed-size typed arrays, cleared per search for 100% determinism)
const TT_BITS = 16;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttKeyLo = new Uint32Array(TT_SIZE);
const ttKeyHi = new Uint32Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);
const ttMeta = new Uint16Array(TT_SIZE); // (gen << 8) | (depth << 2) | flag
let ttGeneration = 0;

function clearTT() {
  ttGeneration = (ttGeneration + 1) & 0xff;
  if (ttGeneration === 0) {
    ttMeta.fill(0);
    ttGeneration = 1;
  }
}

// Per-ply move & score buffers (zero allocations during search)
const moveBuf = Array.from({ length: MAX_PLY }, () => new Int32Array(MAX_MOVES_PER_PLY));
const scoreBuf = Array.from({ length: MAX_PLY }, () => new Int32Array(MAX_MOVES_PER_PLY));
const killer1 = new Int32Array(MAX_PLY);
const killer2 = new Int32Array(MAX_PLY);
const historyTable = new Int32Array(15 * BOARD_SIZE);

// Undo stack
const undoCaptured = new Int8Array(MAX_PLY);
const undoHalfmove = new Int16Array(MAX_PLY);
const undoHashLo = new Uint32Array(MAX_PLY);
const undoHashHi = new Uint32Array(MAX_PLY);
const undoRedScore = new Int32Array(MAX_PLY);
const undoRedGen = new Int8Array(MAX_PLY);
const undoBlackGen = new Int8Array(MAX_PLY);

// Path hash stack for repetition detection inside search tree
const pathHashLo = new Uint32Array(MAX_PLY + 4);
const pathHashHi = new Uint32Array(MAX_PLY + 4);

function hashKeyStr(lo, hi) {
  return `${lo}:${hi}`;
}

/**
 * Parses a canonical positionKey from xiangqiEngine.js into Zobrist (lo, hi).
 * Format: "<side>|<sCode><typeOrder><x>,<y>/..."
 */
function zobristFromPositionKey(key) {
  const sep = key.indexOf("|");
  if (sep < 0) return null;
  const sideStr = key.slice(0, sep);
  let lo = sideStr === "black" ? ZOBRIST_SIDE_LO : 0;
  let hi = sideStr === "black" ? ZOBRIST_SIDE_HI : 0;
  const body = key.slice(sep + 1);
  if (body.length > 0) {
    let i = 0;
    const len = body.length;
    while (i < len) {
      const sideChar = body.charCodeAt(i); // 'r'=114, 'b'=98
      const typeIdx = body.charCodeAt(i + 1) - 48;
      const x = body.charCodeAt(i + 2) - 48;
      // skip ',' at i + 3
      const y = body.charCodeAt(i + 4) - 48;
      const code = ENGINE_ORDER_TO_CODE[typeIdx];
      const piece = sideChar === 114 ? code : -code;
      const sq = y * WIDTH + x;
      const zi = zobristIndex(piece, sq);
      lo = (lo ^ ZOBRIST_LO[zi]) >>> 0;
      hi = (hi ^ ZOBRIST_HI[zi]) >>> 0;
      i += 6; // 5 chars + '/'
    }
  }
  return hashKeyStr(lo, hi);
}

/**
 * Mutable fast board state converted from a public Position.
 */
export class FastBoard {
  constructor() {
    this.board = new Int8Array(BOARD_SIZE);
    this.sideToMove = RED_SIDE;
    this.redGeneralSq = -1;
    this.blackGeneralSq = -1;
    this.redScore = 0;
    this.halfmoveClock = 0;
    this.hashLo = 0;
    this.hashHi = 0;
    this.baseRepetition = new Map(); // hashKeyNum -> prior occurrence count
  }

  loadFromPosition(position) {
    this.board.fill(EMPTY);
    this.redGeneralSq = -1;
    this.blackGeneralSq = -1;
    this.redScore = 0;
    this.sideToMove = position.sideToMove === "red" ? RED_SIDE : BLACK_SIDE;
    this.halfmoveClock = position.halfmoveClock ?? 0;

    let lo = this.sideToMove === BLACK_SIDE ? ZOBRIST_SIDE_LO : 0;
    let hi = this.sideToMove === BLACK_SIDE ? ZOBRIST_SIDE_HI : 0;

    for (const piece of position.pieces) {
      const code = TYPE_TO_CODE[piece.type];
      const signed = piece.side === "red" ? code : -code;
      const sq = piece.position.y * WIDTH + piece.position.x;
      this.board[sq] = signed;
      if (code === GENERAL) {
        if (signed > 0) this.redGeneralSq = sq;
        else this.blackGeneralSq = sq;
      }
      this.redScore += signed > 0 ? PST_RED[code][sq] : -PST_BLACK[code][sq];
      const zi = zobristIndex(signed, sq);
      lo = (lo ^ ZOBRIST_LO[zi]) >>> 0;
      hi = (hi ^ ZOBRIST_HI[zi]) >>> 0;
    }

    this.hashLo = lo;
    this.hashHi = hi;

    this.baseRepetition.clear();
    if (position.repetition) {
      for (const [key, count] of Object.entries(position.repetition)) {
        if (count >= 1) {
          const hk = zobristFromPositionKey(key);
          if (hk !== null) this.baseRepetition.set(hk, count);
        }
      }
    }
    const rootKey = hashKeyStr(lo, hi);
    if (!this.baseRepetition.has(rootKey)) {
      this.baseRepetition.set(rootKey, 1);
    }
  }

  /**
   * Returns true if `side`'s General is attacked or facing the opposing General.
   */
  isInCheck(side) {
    const gSq = side === RED_SIDE ? this.redGeneralSq : this.blackGeneralSq;
    if (gSq < 0) return false;
    const enemyGeneralSq = side === RED_SIDE ? this.blackGeneralSq : this.redGeneralSq;
    const b = this.board;
    const gx = gSq % WIDTH;
    const gy = (gSq - gx) / WIDTH;

    const enemyRook = -side * ROOK;
    const enemyCannon = -side * CANNON;
    const enemyHorse = -side * HORSE;
    const enemySoldier = -side * SOLDIER;
    const enemyGeneral = -side * GENERAL;

    // 1. Orthogonal rays: rooks, cannons, and flying general
    // Up (dy = -1)
    let screen = 0;
    for (let sq = gSq - WIDTH; sq >= 0; sq -= WIDTH) {
      const p = b[sq];
      if (p !== EMPTY) {
        if (screen === 0) {
          if (p === enemyRook || p === enemyGeneral) return true;
          screen = 1;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
    }
    // Down (dy = +1)
    screen = 0;
    for (let sq = gSq + WIDTH; sq < BOARD_SIZE; sq += WIDTH) {
      const p = b[sq];
      if (p !== EMPTY) {
        if (screen === 0) {
          if (p === enemyRook || p === enemyGeneral) return true;
          screen = 1;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
    }
    // Left (dx = -1)
    const rowStart = gy * WIDTH;
    screen = 0;
    for (let sq = gSq - 1; sq >= rowStart; sq--) {
      const p = b[sq];
      if (p !== EMPTY) {
        if (screen === 0) {
          if (p === enemyRook) return true;
          screen = 1;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
    }
    // Right (dx = +1)
    const rowEnd = rowStart + WIDTH;
    screen = 0;
    for (let sq = gSq + 1; sq < rowEnd; sq++) {
      const p = b[sq];
      if (p !== EMPTY) {
        if (screen === 0) {
          if (p === enemyRook) return true;
          screen = 1;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
    }

    // 2. Enemy horses (8 reverse L-shapes with diagonal leg check)
    for (let i = 0; i < 8; i++) {
      const step = REV_HORSE_ATTACKS[i];
      const hx = gx + step.dx;
      const hy = gy + step.dy;
      if (hx >= 0 && hx < WIDTH && hy >= 0 && hy < HEIGHT) {
        if (b[hy * WIDTH + hx] === enemyHorse) {
          const lx = gx + step.lx;
          const ly = gy + step.ly;
          if (b[ly * WIDTH + lx] === EMPTY) return true;
        }
      }
    }

    // 3. Enemy soldiers (forward or crossed-river sideways)
    // If side is RED (gy in 7..9), enemy is BLACK soldier (moves y+1, crossed river at y>=5):
    //   attacking from (gx, gy-1), (gx-1, gy), (gx+1, gy).
    // If side is BLACK (gy in 0..2), enemy is RED soldier (moves y-1, crossed river at y<=4):
    //   attacking from (gx, gy+1), (gx-1, gy), (gx+1, gy).
    const soldierFromY = side === RED_SIDE ? gy - 1 : gy + 1;
    if (soldierFromY >= 0 && soldierFromY < HEIGHT) {
      if (b[soldierFromY * WIDTH + gx] === enemySoldier) return true;
    }
    if (gx > 0 && b[gSq - 1] === enemySoldier) {
      // Enemy soldier at (gx-1, gy) must have crossed river to attack sideways
      const enemyCrossed = side === RED_SIDE ? gy >= 5 : gy <= 4;
      if (enemyCrossed) return true;
    }
    if (gx < WIDTH - 1 && b[gSq + 1] === enemySoldier) {
      const enemyCrossed = side === RED_SIDE ? gy >= 5 : gy <= 4;
      if (enemyCrossed) return true;
    }

    // Also handle general adjacent orthogonal capture (if enemy general somehow adjacent)
    if (enemyGeneralSq >= 0) {
      const egx = enemyGeneralSq % WIDTH;
      const egy = (enemyGeneralSq - egx) / WIDTH;
      if (Math.abs(egx - gx) + Math.abs(egy - gy) === 1) return true;
    }

    return false;
  }

  /**
   * Generates all pseudo-legal moves for `sideToMove` into `outBuf`.
   * If `capturesOnly` is true, only capture moves are written.
   */
  generatePseudoMoves(outBuf, capturesOnly = false) {
    const b = this.board;
    const side = this.sideToMove;
    let count = 0;

    for (let sq = 0; sq < BOARD_SIZE && count < MAX_MOVES_PER_PLY - 16; sq++) {
      const p = b[sq];
      if (p === EMPTY || (p > 0 ? RED_SIDE : BLACK_SIDE) !== side) continue;
      const code = p > 0 ? p : -p;
      const x = sq % WIDTH;
      const y = (sq - x) / WIDTH;

      if (code === ROOK) {
        // 4 orthogonal directions
        for (let d = 0; d < 4; d++) {
          const { dx, dy, dsq } = ORTHO_DIRS[d];
          let cx = x + dx;
          let cy = y + dy;
          let csq = sq + dsq;
          while (cx >= 0 && cx < WIDTH && cy >= 0 && cy < HEIGHT) {
            const occ = b[csq];
            if (occ === EMPTY) {
              if (!capturesOnly) outBuf[count++] = packMove(sq, csq, EMPTY);
            } else {
              if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
                outBuf[count++] = packMove(sq, csq, occ);
              }
              break;
            }
            cx += dx;
            cy += dy;
            csq += dsq;
          }
        }
      } else if (code === CANNON) {
        for (let d = 0; d < 4; d++) {
          const { dx, dy, dsq } = ORTHO_DIRS[d];
          let cx = x + dx;
          let cy = y + dy;
          let csq = sq + dsq;
          let screen = 0;
          while (cx >= 0 && cx < WIDTH && cy >= 0 && cy < HEIGHT) {
            const occ = b[csq];
            if (occ === EMPTY) {
              if (screen === 0 && !capturesOnly) outBuf[count++] = packMove(sq, csq, EMPTY);
            } else if (screen === 0) {
              screen = 1;
            } else {
              if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
                outBuf[count++] = packMove(sq, csq, occ);
              }
              break;
            }
            cx += dx;
            cy += dy;
            csq += dsq;
          }
        }
      } else if (code === HORSE) {
        for (let i = 0; i < 8; i++) {
          const step = HORSE_STEPS[i];
          const tx = x + step.dx;
          const ty = y + step.dy;
          if (tx < 0 || tx >= WIDTH || ty < 0 || ty >= HEIGHT) continue;
          if (b[(y + step.ly) * WIDTH + (x + step.lx)] !== EMPTY) continue;
          const tsq = ty * WIDTH + tx;
          const occ = b[tsq];
          if (occ === EMPTY) {
            if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
          } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
            outBuf[count++] = packMove(sq, tsq, occ);
          }
        }
      } else if (code === ELEPHANT) {
        for (let i = 0; i < 4; i++) {
          const step = ELEPHANT_STEPS[i];
          const tx = x + step.dx;
          const ty = y + step.dy;
          if (tx < 0 || tx >= WIDTH || ty < 0 || ty >= HEIGHT) continue;
          if (side === RED_SIDE ? ty < 5 : ty > 4) continue;
          if (b[(y + step.ey) * WIDTH + (x + step.ex)] !== EMPTY) continue;
          const tsq = ty * WIDTH + tx;
          const occ = b[tsq];
          if (occ === EMPTY) {
            if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
          } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
            outBuf[count++] = packMove(sq, tsq, occ);
          }
        }
      } else if (code === ADVISOR) {
        for (let i = 0; i < 4; i++) {
          const step = ADVISOR_STEPS[i];
          const tx = x + step.dx;
          const ty = y + step.dy;
          if (!inPalace(side, tx, ty)) continue;
          const tsq = ty * WIDTH + tx;
          const occ = b[tsq];
          if (occ === EMPTY) {
            if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
          } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
            outBuf[count++] = packMove(sq, tsq, occ);
          }
        }
      } else if (code === GENERAL) {
        for (let d = 0; d < 4; d++) {
          const step = ORTHO_DIRS[d];
          const tx = x + step.dx;
          const ty = y + step.dy;
          if (!inPalace(side, tx, ty)) continue;
          const tsq = ty * WIDTH + tx;
          const occ = b[tsq];
          if (occ === EMPTY) {
            if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
          } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
            outBuf[count++] = packMove(sq, tsq, occ);
          }
        }
      } else if (code === SOLDIER) {
        const fy = y + (side === RED_SIDE ? -1 : 1);
        if (fy >= 0 && fy < HEIGHT) {
          const tsq = fy * WIDTH + x;
          const occ = b[tsq];
          if (occ === EMPTY) {
            if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
          } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
            outBuf[count++] = packMove(sq, tsq, occ);
          }
        }
        const crossed = side === RED_SIDE ? y <= 4 : y >= 5;
        if (crossed) {
          if (x > 0) {
            const tsq = sq - 1;
            const occ = b[tsq];
            if (occ === EMPTY) {
              if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
            } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
              outBuf[count++] = packMove(sq, tsq, occ);
            }
          }
          if (x < WIDTH - 1) {
            const tsq = sq + 1;
            const occ = b[tsq];
            if (occ === EMPTY) {
              if (!capturesOnly) outBuf[count++] = packMove(sq, tsq, EMPTY);
            } else if ((occ > 0 ? RED_SIDE : BLACK_SIDE) !== side && (occ > 0 ? occ : -occ) !== GENERAL) {
              outBuf[count++] = packMove(sq, tsq, occ);
            }
          }
        }
      }
    }

    return count;
  }

  makeMove(move, ply) {
    const from = moveFrom(move);
    const to = moveTo(move);
    const b = this.board;
    const piece = b[from];
    const captured = b[to];

    undoCaptured[ply] = captured;
    undoHalfmove[ply] = this.halfmoveClock;
    undoHashLo[ply] = this.hashLo;
    undoHashHi[ply] = this.hashHi;
    undoRedScore[ply] = this.redScore;
    undoRedGen[ply] = this.redGeneralSq;
    undoBlackGen[ply] = this.blackGeneralSq;

    let lo = this.hashLo;
    let hi = this.hashHi;

    const pCode = piece > 0 ? piece : -piece;
    const ziFrom = zobristIndex(piece, from);
    const ziTo = zobristIndex(piece, to);
    lo = (lo ^ ZOBRIST_LO[ziFrom] ^ ZOBRIST_LO[ziTo]) >>> 0;
    hi = (hi ^ ZOBRIST_HI[ziFrom] ^ ZOBRIST_HI[ziTo]) >>> 0;

    if (piece > 0) {
      this.redScore += PST_RED[pCode][to] - PST_RED[pCode][from];
      if (pCode === GENERAL) this.redGeneralSq = to;
    } else {
      this.redScore -= PST_BLACK[pCode][to] - PST_BLACK[pCode][from];
      if (pCode === GENERAL) this.blackGeneralSq = to;
    }

    if (captured !== EMPTY) {
      const cCode = captured > 0 ? captured : -captured;
      const ziCap = zobristIndex(captured, to);
      lo = (lo ^ ZOBRIST_LO[ziCap]) >>> 0;
      hi = (hi ^ ZOBRIST_HI[ziCap]) >>> 0;
      if (captured > 0) {
        this.redScore -= PST_RED[cCode][to];
        if (cCode === GENERAL) this.redGeneralSq = -1;
      } else {
        this.redScore += PST_BLACK[cCode][to];
        if (cCode === GENERAL) this.blackGeneralSq = -1;
      }
    }

    b[to] = piece;
    b[from] = EMPTY;

    lo = (lo ^ ZOBRIST_SIDE_LO) >>> 0;
    hi = (hi ^ ZOBRIST_SIDE_HI) >>> 0;
    this.hashLo = lo;
    this.hashHi = hi;

    this.halfmoveClock = (captured !== EMPTY || pCode === SOLDIER) ? 0 : this.halfmoveClock + 1;
    this.sideToMove = -this.sideToMove;
  }

  unmakeMove(move, ply) {
    const from = moveFrom(move);
    const to = moveTo(move);
    const b = this.board;
    const piece = b[to];
    b[from] = piece;
    b[to] = undoCaptured[ply];
    this.halfmoveClock = undoHalfmove[ply];
    this.hashLo = undoHashLo[ply];
    this.hashHi = undoHashHi[ply];
    this.redScore = undoRedScore[ply];
    this.redGeneralSq = undoRedGen[ply];
    this.blackGeneralSq = undoBlackGen[ply];
    this.sideToMove = -this.sideToMove;
  }

  hasAnyLegalMove(ply) {
    const buf = moveBuf[ply];
    const count = this.generatePseudoMoves(buf, false);
    const mover = this.sideToMove;
    for (let i = 0; i < count; i++) {
      const m = buf[i];
      this.makeMove(m, ply);
      const illegal = this.isInCheck(mover);
      this.unmakeMove(m, ply);
      if (!illegal) return true;
    }
    return false;
  }

  /**
   * Returns total occurrences of current position (base history + search path up to `ply`).
   */
  repetitionCount(ply) {
    const lo = this.hashLo;
    const hi = this.hashHi;
    let count = this.baseRepetition.get(hashKeyStr(lo, hi)) ?? 0;
    // pathHash[0] is already counted inside baseRepetition; count ply >= 1
    for (let i = 1; i <= ply; i++) {
      if (pathHashLo[i] === lo && pathHashHi[i] === hi) count += 1;
    }
    return count;
  }

  /**
   * Static evaluation from the perspective of `sideToMove` (negamax convention).
   */
  evaluateForSideToMove() {
    return this.sideToMove === RED_SIDE ? this.redScore : -this.redScore;
  }
}

const sharedBoard = new FastBoard();

function scoreMoves(board, moves, scores, count, ttBest, ply) {
  const k1 = killer1[ply];
  const k2 = killer2[ply];
  const b = board.board;
  for (let i = 0; i < count; i++) {
    const m = moves[i];
    if (m === ttBest) {
      scores[i] = 1_000_000;
      continue;
    }
    const cap = moveCaptured(m);
    if (cap !== EMPTY) {
      const victim = cap > 0 ? cap : -cap;
      const att = b[moveFrom(m)];
      const attacker = att > 0 ? att : -att;
      scores[i] = 500_000 + MVV_VICTIM[victim] * 10 - MVV_ATTACKER[attacker];
    } else if (m === k1) {
      scores[i] = 400_000;
    } else if (m === k2) {
      scores[i] = 350_000;
    } else {
      const piece = b[moveFrom(m)];
      scores[i] = historyTable[(piece + 7) * BOARD_SIZE + moveTo(m)];
    }
  }
}

function pickBestMove(moves, scores, start, count) {
  let bestIdx = start;
  let bestScore = scores[start];
  for (let i = start + 1; i < count; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }
  if (bestIdx !== start) {
    const tm = moves[start]; moves[start] = moves[bestIdx]; moves[bestIdx] = tm;
    const ts = scores[start]; scores[start] = scores[bestIdx]; scores[bestIdx] = ts;
  }
  return moves[start];
}

function toTTScore(score, ply) {
  if (score > MATE_SCORE - 1000) return score + ply;
  if (score < -MATE_SCORE + 1000) return score - ply;
  return score;
}

function fromTTScore(score, ply) {
  if (score > MATE_SCORE - 1000) return score - ply;
  if (score < -MATE_SCORE + 1000) return score + ply;
  return score;
}

/**
 * Generates all legal packed moves for a public Position (used for parity tests and root mapping).
 */
export function generateFastLegalMoves(position) {
  const board = new FastBoard();
  board.loadFromPosition(position);
  if (board.repetitionCount(0) >= REPETITION_LIMIT || board.halfmoveClock >= QUIET_PLY_LIMIT) {
    return [];
  }
  const buf = new Int32Array(MAX_MOVES_PER_PLY);
  const pseudoCount = board.generatePseudoMoves(buf, false);
  const legal = [];
  const mover = board.sideToMove;
  for (let i = 0; i < pseudoCount; i++) {
    const m = buf[i];
    board.makeMove(m, 0);
    const ok = !board.isInCheck(mover);
    board.unmakeMove(m, 0);
    if (ok) {
      const from = moveFrom(m);
      const to = moveTo(m);
      legal.push({
        from: { x: from % WIDTH, y: (from - (from % WIDTH)) / WIDTH },
        to: { x: to % WIDTH, y: (to - (to % WIDTH)) / WIDTH },
        isCapture: moveCaptured(m) !== EMPTY,
        packed: m,
      });
    }
  }
  return legal;
}

/**
 * Fast Negamax + Alpha-Beta + PVS + TT + Killer/History + optional Quiescence Search.
 *
 * Returns `{ moveIndex, score, nodes, depth, completed }` where `moveIndex` is the
 * index into the sorted `rootLegalActions` array.
 */
export function runFastSearch(position, rootLegalActions, options) {
  const {
    depth: maxDepth,
    maxNodes,
    strategy,
    perspective,
    useQuiescence = false,
    timeBudgetMs = 0,
  } = options;

  const board = sharedBoard;
  board.loadFromPosition(position);
  pathHashLo[0] = board.hashLo;
  pathHashHi[0] = board.hashHi;

  // Map each legal Action to its packed move
  const rootCount = rootLegalActions.length;
  const rootPacked = new Int32Array(rootCount);
  for (let i = 0; i < rootCount; i++) {
    const a = rootLegalActions[i];
    const fsq = a.from.y * WIDTH + a.from.x;
    const tsq = a.to.y * WIDTH + a.to.x;
    rootPacked[i] = packMove(fsq, tsq, board.board[tsq]);
  }

  const rootSide = board.sideToMove;
  const perspectiveSign = (perspective === "red" ? RED_SIDE : BLACK_SIDE) === rootSide ? 1 : -1;

  // Greedy (easy, depth=1, no quiescence): exact 1-ply evaluation
  if (strategy === "greedy" || maxDepth === 1) {
    let nodes = 0;
    let completed = true;
    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < rootCount; i++) {
      if (nodes >= maxNodes) {
        completed = false;
        break;
      }
      nodes += 1;
      const m = rootPacked[i];
      board.makeMove(m, 0);
      pathHashLo[1] = board.hashLo;
      pathHashHi[1] = board.hashHi;

      let childScore;
      if (!board.hasAnyLegalMove(1)) {
        // Opponent has no legal move => current root side wins (mate or stalemate)
        childScore = MATE_SCORE - 1;
      } else if (board.repetitionCount(1) >= REPETITION_LIMIT || board.halfmoveClock >= QUIET_PLY_LIMIT) {
        childScore = 0;
      } else {
        // From rootSide's perspective (negate opponent's sideToMove eval)
        childScore = -board.evaluateForSideToMove();
      }
      board.unmakeMove(m, 0);

      if (childScore > bestScore) {
        bestScore = childScore;
        bestIdx = i;
      }
    }

    return {
      moveIndex: bestIdx,
      score: bestScore * perspectiveSign,
      nodes,
      depth: 1,
      completed,
    };
  }

  clearTT();
  killer1.fill(0);
  killer2.fill(0);
  historyTable.fill(0);

  const deadline = timeBudgetMs > 0 ? performance.now() + timeBudgetMs : 0;
  let nodes = 0;
  let aborted = false;

  function checkBudget() {
    if (nodes >= maxNodes) {
      aborted = true;
      return true;
    }
    if (deadline > 0 && (nodes & 1023) === 0 && performance.now() >= deadline) {
      aborted = true;
      return true;
    }
    return false;
  }

  function quiescence(alpha, beta, ply, qDepth) {
    if (checkBudget()) return board.evaluateForSideToMove();
    nodes += 1;

    const inCheck = board.isInCheck(board.sideToMove);
    const standPat = board.evaluateForSideToMove();
    if (ply >= MAX_PLY - 1 || qDepth <= 0) return standPat;
    if (!inCheck) {
      if (standPat >= beta) return standPat;
      if (standPat > alpha) alpha = standPat;
    }

    const moves = moveBuf[ply];
    const scores = scoreBuf[ply];
    const count = board.generatePseudoMoves(moves, !inCheck);
    if (count === 0) return inCheck ? -MATE_SCORE + ply : alpha;

    scoreMoves(board, moves, scores, count, 0, ply);
    const mover = board.sideToMove;
    let legal = 0;

    for (let i = 0; i < count; i++) {
      const m = pickBestMove(moves, scores, i, count);
      board.makeMove(m, ply);
      if (board.isInCheck(mover)) {
        board.unmakeMove(m, ply);
        continue;
      }
      legal += 1;
      pathHashLo[ply + 1] = board.hashLo;
      pathHashHi[ply + 1] = board.hashHi;
      const score = -quiescence(-beta, -alpha, ply + 1, qDepth - 1);
      board.unmakeMove(m, ply);

      if (aborted) return alpha;
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }

    if (inCheck && legal === 0) return -MATE_SCORE + ply;
    return alpha;
  }

  function negamax(depth, alpha, beta, ply) {
    if (checkBudget()) return board.evaluateForSideToMove();
    nodes += 1;

    // 1. Early draw check (checkmate/stalemate takes precedence over draw)
    if (ply > 0 && (board.repetitionCount(ply) >= REPETITION_LIMIT || board.halfmoveClock >= QUIET_PLY_LIMIT)) {
      if (!board.hasAnyLegalMove(ply)) return -MATE_SCORE + ply;
      return 0;
    }

    // 2. Check TT
    const ttIdx = board.hashLo & TT_MASK;
    let ttBest = 0;
    const meta = ttMeta[ttIdx];
    const ttHit = (meta >>> 8) === ttGeneration
      && ttKeyLo[ttIdx] === board.hashLo
      && ttKeyHi[ttIdx] === board.hashHi;

    if (ttHit) {
      ttBest = ttMove[ttIdx];
      const ttDepth = (meta >>> 2) & 0x3f;
      const ttFlag = meta & 0x3;
      if (ttDepth >= depth && ply > 0) {
        const s = fromTTScore(ttScore[ttIdx], ply);
        if (ttFlag === TT_EXACT) return s;
        if (ttFlag === TT_LOWER && s >= beta) return s;
        if (ttFlag === TT_UPPER && s <= alpha) return s;
      }
    }

    // 3. Leaf node check (Xiangqi: both checkmate and stalemate lose!)
    if (depth <= 0 || ply >= MAX_PLY - 2) {
      if (!board.hasAnyLegalMove(ply)) {
        return -MATE_SCORE + ply;
      }
      if (useQuiescence) {
        return quiescence(alpha, beta, ply, 4);
      }
      return board.evaluateForSideToMove();
    }

    // 4. Generate & order pseudo-legal moves
    const moves = moveBuf[ply];
    const scores = scoreBuf[ply];
    const count = board.generatePseudoMoves(moves, false);
    scoreMoves(board, moves, scores, count, ttBest, ply);

    const origAlpha = alpha;
    const mover = board.sideToMove;
    let legalMoves = 0;
    let bestScore = -Infinity;
    let bestMove = 0;

    for (let i = 0; i < count; i++) {
      const m = pickBestMove(moves, scores, i, count);
      board.makeMove(m, ply);
      if (board.isInCheck(mover)) {
        board.unmakeMove(m, ply);
        continue;
      }
      legalMoves += 1;
      pathHashLo[ply + 1] = board.hashLo;
      pathHashHi[ply + 1] = board.hashHi;

      // Check draw right after legal move? Wait: xiangqiEngine gives checkmate/stalemate priority over draw!
      // So draw is evaluated at the child node AFTER confirming child has at least one legal move.
      let score;
      if (legalMoves === 1) {
        score = -negamax(depth - 1, -beta, -alpha, ply + 1);
      } else {
        // Principal Variation Search (zero-window probe)
        score = -negamax(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (!aborted && score > alpha && score < beta) {
          score = -negamax(depth - 1, -beta, -alpha, ply + 1);
        }
      }
      board.unmakeMove(m, ply);

      if (aborted) return bestScore === -Infinity ? board.evaluateForSideToMove() : bestScore;

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (moveCaptured(m) === EMPTY) {
              if (killer1[ply] !== m) {
                killer2[ply] = killer1[ply];
                killer1[ply] = m;
              }
              const piece = board.board[moveFrom(m)];
              historyTable[(piece + 7) * BOARD_SIZE + moveTo(m)] += depth * depth;
            }
            break;
          }
        }
      }
    }

    // No legal moves => checkmate or stalemate (both lose in Xiangqi!)
    if (legalMoves === 0) {
      return -MATE_SCORE + ply;
    }

    // Store in TT
    const flag = bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
    ttKeyLo[ttIdx] = board.hashLo;
    ttKeyHi[ttIdx] = board.hashHi;
    ttScore[ttIdx] = toTTScore(bestScore, ply);
    ttMove[ttIdx] = bestMove;
    ttMeta[ttIdx] = (ttGeneration << 8) | ((depth & 0x3f) << 2) | flag;

    return bestScore;
  }

  // Root iterative deepening with root alpha-beta pruning
  const rootOrder = new Int32Array(rootCount);
  for (let i = 0; i < rootCount; i++) rootOrder[i] = i;

  let bestRootIdx = 0;
  let bestRootScore = -Infinity;
  let completedDepth = 0;
  let foundForcedMate = false;

  // Start iterative deepening from depth 1 when timeBudgetMs is set or maxDepth >= 3
  const startDepth = (timeBudgetMs > 0 || maxDepth >= 3) ? 1 : maxDepth;

  for (let d = startDepth; d <= maxDepth; d++) {
    let alpha = -MATE_SCORE - 10;
    const beta = MATE_SCORE + 10;
    let iterBestIdx = rootOrder[0];
    let iterBestScore = -Infinity;
    let iterCompleted = true;

    for (let k = 0; k < rootCount; k++) {
      if (checkBudget()) {
        iterCompleted = false;
        break;
      }
      const idx = rootOrder[k];
      const m = rootPacked[idx];
      board.makeMove(m, 0);
      pathHashLo[1] = board.hashLo;
      pathHashHi[1] = board.hashHi;

      let score;
      if (k === 0) {
        score = -negamax(d - 1, -beta, -alpha, 1);
      } else {
        score = -negamax(d - 1, -alpha - 1, -alpha, 1);
        if (!aborted && score > alpha && score < beta) {
          score = -negamax(d - 1, -beta, -alpha, 1);
        }
      }
      board.unmakeMove(m, 0);

      if (aborted) {
        iterCompleted = false;
        // Never overwrite completed root moves with an aborted partial score
        break;
      }

      if (score > iterBestScore) {
        iterBestScore = score;
        iterBestIdx = idx;
        if (score > alpha) alpha = score;
      }
    }

    if (iterCompleted) {
      bestRootIdx = iterBestIdx;
      bestRootScore = iterBestScore;
      completedDepth = d;

      // Move best root move to front for next iteration
      const posInOrder = rootOrder.indexOf(bestRootIdx);
      if (posInOrder > 0) {
        for (let j = posInOrder; j > 0; j--) rootOrder[j] = rootOrder[j - 1];
        rootOrder[0] = bestRootIdx;
      }

      // Stop early if forced mate found
      if (Math.abs(bestRootScore) > MATE_SCORE - 1000) {
        foundForcedMate = true;
        break;
      }
    } else {
      if (completedDepth === 0) {
        bestRootIdx = iterBestIdx;
        bestRootScore = iterBestScore === -Infinity ? board.evaluateForSideToMove() : iterBestScore;
      }
      break;
    }
  }

  return {
    moveIndex: bestRootIdx,
    score: bestRootScore * perspectiveSign,
    nodes,
    depth: completedDepth > 0 ? completedDepth : maxDepth,
    completed: !aborted && (completedDepth === maxDepth || foundForcedMate),
  };
}
