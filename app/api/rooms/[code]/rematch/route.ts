import { createOnlineRoomRuntime } from "../../../../onlineRoom/server";
import { handleRouteError, reconnectToken, routeCode } from "../../../../onlineRoom/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const code = await routeCode(context.params);
    const result = await createOnlineRoomRuntime().requestRematch({
      code,
      reconnectToken: reconnectToken(request),
    });
    return Response.json(result, { status: result.started ? 201 : 200 });
  } catch (error) {
    return handleRouteError(error);
  }
}
