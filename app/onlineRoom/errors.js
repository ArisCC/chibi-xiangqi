export class OnlineRoomError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = "OnlineRoomError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function asOnlineRoomError(error) {
  if (error instanceof OnlineRoomError) return error;
  const message = error instanceof Error ? error.message : "";
  if (message.includes("no such table") || message.includes("online_rooms")) {
    return new OnlineRoomError(
      "ROOM_DATABASE_NOT_READY",
      "The room database is not ready. Apply the generated D1 migration before using rooms.",
      503,
    );
  }
  return new OnlineRoomError(
    "ROOM_INTERNAL_ERROR",
    "The online room could not be completed.",
    500,
  );
}

export function roomErrorResponse(error) {
  const normalized = asOnlineRoomError(error);
  return Response.json(
    {
      error: {
        code: normalized.code,
        message: normalized.message,
        ...(normalized.details === undefined ? {} : { details: normalized.details }),
      },
    },
    { status: normalized.status },
  );
}
