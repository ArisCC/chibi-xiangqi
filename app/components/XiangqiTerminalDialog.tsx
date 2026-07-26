"use client";

import { useEffect, useRef } from "react";
import type { getTerminalPresentation } from "../domain/xiangqiTerminalPresentation.js";

type TerminalPresentation = ReturnType<typeof getTerminalPresentation>;

type Props = {
  presentation: TerminalPresentation;
  onRematch: () => void;
  onViewBoard: () => void;
  rematchPending?: boolean;
};

function focusableElements(dialog: HTMLDivElement) {
  return [...dialog.querySelectorAll<HTMLElement>(
    "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
  )];
}

export function XiangqiTerminalDialog({ presentation, onRematch, onViewBoard, rematchPending = false }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const firstAction = dialog ? focusableElements(dialog)[0] : null;
    firstAction?.focus();
    return () => {
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus();
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onViewBoard();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const elements = focusableElements(dialogRef.current);
    if (elements.length === 0) return;
    const currentIndex = elements.indexOf(document.activeElement as HTMLElement);
    const nextIndex = event.shiftKey
      ? (currentIndex <= 0 ? elements.length - 1 : currentIndex - 1)
      : (currentIndex === elements.length - 1 ? 0 : currentIndex + 1);
    event.preventDefault();
    elements[nextIndex].focus();
  };

  return (
    <div className="xiangqi-terminal-overlay">
      <div
        ref={dialogRef}
        className={`xiangqi-terminal-dialog tone-${presentation.tone}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xiangqi-terminal-title"
        aria-describedby="xiangqi-terminal-subtitle"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <span className="xiangqi-terminal-label">{presentation.label}</span>
        <h2 id="xiangqi-terminal-title">{presentation.title}</h2>
        <p id="xiangqi-terminal-subtitle" className="xiangqi-terminal-subtitle">{presentation.subtitle}</p>
        <div className="xiangqi-terminal-actions">
          <button type="button" className="xiangqi-terminal-primary" onClick={onRematch} disabled={rematchPending}>
            {rematchPending ? "等待對手確認…" : "再來一局"}
          </button>
          <button type="button" className="xiangqi-terminal-secondary" onClick={onViewBoard}>查看棋盤</button>
        </div>
      </div>
    </div>
  );
}
