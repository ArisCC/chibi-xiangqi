import { notFound } from "next/navigation";
import { createPosition } from "../../domain/xiangqiEngine.js";
import { XiangqiGame } from "../../components/XiangqiGame";

/** Development-only fixture: red rook (3,1) -> (4,1) gives a non-terminal check. */
const PRE_CHECK = createPosition({
  board: { width: 9, height: 10 },
  sideToMove: "red",
  pieces: [
    { id: "red-general", side: "red", type: "general", position: { x: 4, y: 9 } },
    { id: "black-general", side: "black", type: "general", position: { x: 4, y: 0 } },
    { id: "red-blocker", side: "red", type: "soldier", position: { x: 4, y: 5 } },
    { id: "red-rook", side: "red", type: "rook", position: { x: 3, y: 1 } },
  ],
});

export default function CheckTransitionQaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <XiangqiGame initialPosition={PRE_CHECK} />;
}
