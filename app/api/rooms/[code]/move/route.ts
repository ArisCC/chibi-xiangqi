import { createOnlineRoomRuntime } from "../../../../onlineRoom/server";
import { handleRouteError, jsonBody, reconnectToken, routeCode } from "../../../../onlineRoom/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const body = await jsonBody(request);
    const code = await routeCode(context.params);
    const result = await createOnlineRoomRuntime().move({
      code,
      reconnectToken: reconnectToken(request),
      expectedVersion: body.expectedVersion,
      actionId: body.actionId,
      action: body.action,
    });
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
