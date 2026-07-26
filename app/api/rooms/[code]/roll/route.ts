import { createOnlineRoomRuntime } from "../../../../onlineRoom/server";
import { handleRouteError, reconnectToken, routeCode } from "../../../../onlineRoom/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const code = await routeCode(context.params);
    const result = await createOnlineRoomRuntime().rollOpeningDie({
      code,
      reconnectToken: reconnectToken(request),
    });
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
