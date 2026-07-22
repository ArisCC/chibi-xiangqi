import { env } from "cloudflare:workers";
import { createUnwiredRoomEngine } from "./engineAdapter.js";
import { createD1RoomStore } from "./d1Store";
import { createOnlineRoomService } from "./service.js";

/**
 * Replace only this engine factory when the authoritative Xiangqi engine is
 * ready. Routes and D1 persistence stay unchanged.
 */
export function createOnlineRoomRuntime(engine = createUnwiredRoomEngine()) {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set `.openai/hosting.json` d1 to `DB` and apply the generated migration before using rooms.",
    );
  }
  return createOnlineRoomService({ store: createD1RoomStore(env.DB), engine });
}
