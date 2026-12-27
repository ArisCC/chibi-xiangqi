/** Shared JSON contracts for the rules engine and its browser consumers. */
export type Side = "red" | "black";
export type PieceType = "general" | "advisor" | "elephant" | "horse" | "rook" | "cannon" | "soldier";
export type Point = { x: number; y: number };
export type Piece = { id: string; side: Side; type: PieceType; position: Point };
export type Position = {
  board: { width: 9; height: 10 };
  sideToMove: Side;
  pieces: Piece[];
  ply: number;
  halfmoveClock: number;
  history: string[];
  repetition: Record<string, number>;
  allowIncomplete?: boolean;
  allowGeneralCapture?: boolean;
};
export type PositionInput = Pick<Position, "board" | "sideToMove" | "pieces"> & Partial<Omit<Position, "board" | "sideToMove" | "pieces">>;
export type Action = {
  actorId: string;
  from: Point;
  to: Point;
  positionKey: string;
  ply: number;
} & ({ type: "move" } | { type: "capture"; targetId: string });
export type GameStatus = {
  sideToMove: Side;
  inCheck: boolean;
  legalActionCount: number;
} & (
  | { kind: "active" | "check"; winner: null; isTerminal: false }
  | { kind: "checkmate" | "stalemate"; winner: Side; isTerminal: true }
  | { kind: "draw-repetition" | "draw-quiet"; winner: null; isTerminal: true }
);
export type Mode = "computer" | "hotseat" | "online";
export type RoomStatus = "waiting" | "rolling" | "active" | "finished";
export type TerminalContext = { mode?: Mode; playerSide?: Side | null };
export type CommittedAudioAction = {
  action: { type: string } | null;
  status?: GameStatus | null;
  playerSide?: Side | null;
};
export type AppliedAction = {
  position: Position;
  animationCommand: {
    type: "move" | "capture";
    actorId: string;
    from: Point;
    to: Point;
    direction: {axis: "row" | "column"; dx: number; dy: number; facing: "left" | "right" | "up" | "down"; mirrorX: boolean; angle: number};
    capture: {targetId: string; targetType: PieceType} | null;
  };
};
