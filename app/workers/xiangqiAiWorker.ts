import { AI_WORKER_PROFILES, searchBestAction } from "../domain/xiangqiAi.js";
import type { Position } from "../domain/xiangqiTypes";

type AiDifficulty = keyof typeof AI_WORKER_PROFILES;

export type AiWorkerRequest = {
  requestId: number;
  epoch: number;
  position: Position;
  difficulty: AiDifficulty;
};

export type AiWorkerResponse = {
  requestId: number;
  epoch: number;
  action: ReturnType<typeof searchBestAction>["action"];
  nodes: number;
  depth: number;
  elapsedMs: number;
  error?: string;
};

self.addEventListener("message", (event: MessageEvent<AiWorkerRequest>) => {
  const { requestId, epoch, position, difficulty } = event.data;
  const profile = AI_WORKER_PROFILES[difficulty] ?? AI_WORKER_PROFILES.normal;
  const start = performance.now();
  try {
    const result = searchBestAction(position, {
      difficulty,
      depth: profile.depth,
      maxNodes: profile.maxNodes,
      timeBudgetMs: profile.timeBudgetMs,
      useQuiescence: profile.useQuiescence,
    });
    const response: AiWorkerResponse = {
      requestId,
      epoch,
      action: result.action,
      nodes: result.nodes,
      depth: result.depth,
      elapsedMs: performance.now() - start,
    };
    self.postMessage(response);
  } catch (err) {
    const response: AiWorkerResponse = {
      requestId,
      epoch,
      action: null,
      nodes: 0,
      depth: 0,
      elapsedMs: performance.now() - start,
      error: err instanceof Error ? err.message : "AI search failed",
    };
    self.postMessage(response);
  }
});
