import { env } from "cloudflare:workers";
import { createXiangqiRoomEngine } from "./engineAdapter.js";
import { createD1RoomStore } from "./d1Store";
import { MemoryRoomStore } from "./memoryStore.js";
import { createOnlineRoomService } from "./service.js";

let localRuntime: ReturnType<typeof createOnlineRoomService> | undefined;

/**
 * Routes and D1 persistence stay unchanged; this factory is the same pure
 * engine adapter used by the browser game.
 */
export function createOnlineRoomRuntime(engine = createXiangqiRoomEngine()) {
  const isLocalWorker = typeof process !== "undefined" && process.env.NODE_ENV !== "production";
  if (isLocalWorker || !env.DB) {
    // Vinext's local worker has no D1 binding. Keep local two-tab QA runnable
    // with the same authoritative engine; production always takes the D1 path.
    if (!localRuntime) localRuntime = createOnlineRoomService({ store: new MemoryRoomStore(), engine });
    return localRuntime;
  }
  return createOnlineRoomService({ store: createD1RoomStore(env.DB), engine });
}
