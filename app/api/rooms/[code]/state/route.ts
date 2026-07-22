import { createOnlineRoomRuntime } from "../../../../../onlineRoom/server";
import { handleRouteError, reconnectToken, routeCode } from "../../../../../onlineRoom/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const code = await routeCode(context.params);
    const url = new URL(request.url);
    const afterVersionValue = url.searchParams.get("afterVersion");
    const afterVersion = afterVersionValue === null ? -1 : Number(afterVersionValue);
    const result = await createOnlineRoomRuntime().getState({
      code,
      reconnectToken: reconnectToken(request, url),
      afterVersion,
    });
    return Response.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
