import { notFound } from "next/navigation";
import { newGame } from "../../domain/xiangqiEngine.js";
import { XiangqiGame } from "../../components/XiangqiGame";

/** Development-only deterministic fixture for the quiet-draw dialog QA flow. */
const QUIET_DRAW = { ...newGame(), halfmoveClock: 120 };

export default function DrawQaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <XiangqiGame initialPosition={QUIET_DRAW} />;
}
