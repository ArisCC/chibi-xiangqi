import { createOnlineRoomRuntime } from "../../onlineRoom/server";
import { handleRouteError } from "../../onlineRoom/http";

export async function POST() {
  try {
    const room = await createOnlineRoomRuntime().createRoom();
    return Response.json(room, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET() {
  return Response.json(
    { error: { code: "METHOD_NOT_SUPPORTED", message: "Use POST to create a room." } },
    { status: 405, headers: { Allow: "POST" } },
  );
}
