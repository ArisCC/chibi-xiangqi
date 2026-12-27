import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../app/globals.css";
import { XiangqiGame } from "../app/components/XiangqiGame";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <XiangqiGame />
    </StrictMode>,
  );
}
