import { lazy, Suspense } from "react";

const ThreeDice = lazy(() =>
  import("./ThreeDice").then((module) => ({ default: module.ThreeDice })),
);

type OpeningRoll = {
  round: number;
  yourRoll: number | null;
  opponentRoll: number | null;
  tied: boolean;
  red: number | null;
  black: number | null;
};

function Die({ label, value, rolling = false, tone = "plain" }: { label: string; value: number | null; rolling?: boolean; tone?: "plain" | "red" | "black" }) {
  const visibleValue = rolling ? null : value;
  return (
    <div className={`xiangqi-die-card tone-${tone}`}>
      <span>{label}</span>
      <Suspense fallback={<div className="xiangqi-three-die is-loading" aria-hidden="true" />}>
        <ThreeDice value={visibleValue} rolling={rolling} />
      </Suspense>
      <small>{rolling ? "滾動中" : visibleValue ? `${visibleValue} 點` : "尚未擲"}</small>
    </div>
  );
}

export function XiangqiOpeningRoll({ roll, active, rolling, onRoll }: { roll: OpeningRoll; active: boolean; rolling: boolean; onRoll: () => void }) {
  if (active && roll.red && roll.black) {
    return <section className="xiangqi-opening-roll is-resolved" aria-label="首局擲骰結果"><div className="xiangqi-roll-heading"><strong>擲骰結果</strong><span>高點為紅方</span></div><div className="xiangqi-dice-pair"><Die label="紅方" value={roll.red} tone="red" /><Die label="黑方" value={roll.black} tone="black" /></div></section>;
  }
  const canRoll = roll.tied || roll.yourRoll === null;
  return <section className="xiangqi-opening-roll" aria-label="擲骰決定首局紅方"><div className="xiangqi-roll-heading"><strong>{roll.tied ? "平手，再擲一次" : "擲骰決定紅方"}</strong><span>第 {roll.round} 輪 · 高點先手</span></div><div className="xiangqi-dice-pair"><Die label="你" value={roll.yourRoll} rolling={rolling} /><Die label="對手" value={roll.opponentRoll} /></div><button type="button" className="xiangqi-roll-button" onClick={onRoll} disabled={!canRoll || rolling}>{rolling ? "骰子滾動中…" : canRoll ? "擲骰" : "已擲出，等待對手"}</button></section>;
}
