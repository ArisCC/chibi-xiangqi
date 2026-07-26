import { notFound } from "next/navigation";
import { createPosition } from "../../domain/xiangqiEngine.js";
import { XiangqiGame } from "../../components/XiangqiGame";

/** Development-only pre-terminal fixture used to verify post-animation dialog timing. */
const PRE_STALEMATE = createPosition({
  board: { width: 9, height: 10 },
  sideToMove: "red",
  pieces: [
    { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
    { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
    { id: "black-blocker", side: "black", type: "advisor", position: { x: 4, y: 1 } },
    { id: "red-rook-left", side: "red", type: "rook", position: { x: 3, y: 1 } },
    { id: "red-rook-right", side: "red", type: "rook", position: { x: 5, y: 2 } },
  ],
});

export default function StalemateTransitionQaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <XiangqiGame initialPosition={PRE_STALEMATE} />;
}
