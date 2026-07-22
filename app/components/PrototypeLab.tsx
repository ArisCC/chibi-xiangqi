"use client";

import { useState } from "react";
import { ChessBoardDemo } from "./ChessBoardDemo";
import { CannonPlayground } from "./CannonPlayground";
import { CommanderPlayground } from "./CommanderPlayground";
import { DirectionRulesDemo } from "./DirectionRulesDemo";
import { RocketCannonDemo } from "./RocketCannonDemo";

type LabView = "commander" | "direction" | "capture" | "rocket" | "playable";

export function PrototypeLab() {
  const [view, setView] = useState<LabView>("commander");

  return (
    <div className="prototype-lab">
      <nav className="prototype-switcher" aria-label="選擇原型驗證場">
        <div className="prototype-switcher-copy"><span className="prototype-kicker">Q版擬人化象棋 · 原型實驗室</span><strong>先驗證一個動作，再串起一盤棋</strong></div>
        <div className="prototype-switcher-buttons" role="group" aria-label="切換驗證場">
          <button type="button" className={view === "commander" ? "is-active" : ""} aria-pressed={view === "commander"} onClick={() => setView("commander")}>紅帥實戰</button>
          <button type="button" className={view === "direction" ? "is-active" : ""} aria-pressed={view === "direction"} onClick={() => setView("direction")}>方向與規則</button>
          <button type="button" className={view === "capture" ? "is-active" : ""} aria-pressed={view === "capture"} onClick={() => setView("capture")}>吃子流程</button>
          <button type="button" className={view === "rocket" ? "is-active" : ""} aria-pressed={view === "rocket"} onClick={() => setView("rocket")}>火箭炮吃子</button>
          <button type="button" className={view === "playable" ? "is-active" : ""} aria-pressed={view === "playable"} onClick={() => setView("playable")}>可玩炮局</button>
        </div>
        <a className="prototype-review-link" href="/reviews/character-size-normalizer-v1.html?v=optical-normalizer-v1">角色尺寸標準化 review</a>
      </nav>
      {view === "commander" ? <CommanderPlayground /> : view === "playable" ? <CannonPlayground /> : view === "direction" ? <DirectionRulesDemo /> : view === "capture" ? <ChessBoardDemo /> : <RocketCannonDemo />}
    </div>
  );
}
