export type RoomSide = "red" | "black";
export type RoomStatus = "waiting" | "rolling" | "active" | "finished";

export type OnlineRoomSnapshot<State = unknown, Action = unknown> = {
  code: string;
  status: RoomStatus;
  gameId: string;
  version: number;
  currentTurn: RoomSide;
  state: State;
  players: Array<{ side: RoomSide | null; joinedAt: string }>;
  you: { side: RoomSide | null } | null;
  openingRoll: {
    round: number;
    yourRoll: number | null;
    opponentRoll: number | null;
    tied: boolean;
    red: number | null;
    black: number | null;
  } | null;
  rematch: { red: boolean; black: boolean };
  actions: Array<{
    version: number;
    actionId: string;
    side: RoomSide;
    type: "move" | "rematch";
    action: Action;
    createdAt: string;
  }>;
  updatedAt: string;
};

export type RoomResponse<State = unknown, Action = unknown> = {
  room: OnlineRoomSnapshot<State, Action>;
  player?: { side: RoomSide | null; reconnectToken: string };
  duplicate?: boolean;
  started?: boolean;
  changed?: boolean;
};

export class OnlineRoomRequestError extends Error {
  readonly code: string;
  readonly details: unknown;
  readonly status: number;

  constructor(status: number, code: string, message: string, details: unknown = undefined) {
    super(message);
    this.name = "OnlineRoomRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type FetchLike = typeof fetch;
export type OnlineRoomClientOptions = {
  basePath?: string;
  reconnectToken?: string | null;
  fetcher?: FetchLike;
};

export class OnlineRoomClient<State = unknown, Action = unknown> {
  private readonly basePath: string;
  private readonly fetcher: FetchLike;
  private reconnectToken: string | null;

  constructor(options: OnlineRoomClientOptions = {}) {
    this.basePath = (options.basePath ?? "/api/rooms").replace(/\/$/, "");
    // Window.fetch is an illegal detached call in browsers; keep the client
    // adapter callable from React handlers and from test fetch doubles alike.
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.reconnectToken = options.reconnectToken ?? null;
  }

  setReconnectToken(token: string | null) {
    this.reconnectToken = token;
  }

  getReconnectToken() {
    return this.reconnectToken;
  }

  async createRoom(): Promise<RoomResponse<State, Action>> {
    const response = await this.request("", { method: "POST" });
    const result = (await response.json()) as RoomResponse<State, Action>;
    if (result.player?.reconnectToken) this.reconnectToken = result.player.reconnectToken;
    return result;
  }

  async joinRoom(code: string): Promise<RoomResponse<State, Action>> {
    const response = await this.request(`/${encodeURIComponent(code)}/join`, {
      method: "POST",
    });
    const result = (await response.json()) as RoomResponse<State, Action>;
    if (result.player?.reconnectToken) this.reconnectToken = result.player.reconnectToken;
    return result;
  }

  async getState(code: string, afterVersion = -1): Promise<RoomResponse<State, Action>> {
    const response = await this.request(`/${encodeURIComponent(code)}?afterVersion=${afterVersion}`, { method: "GET" });
    return (await response.json()) as RoomResponse<State, Action>;
  }

  async poll(code: string, afterVersion: number): Promise<RoomResponse<State, Action>> {
    return this.getState(code, afterVersion);
  }

  async move(code: string, expectedVersion: number, actionId: string, action: Action): Promise<RoomResponse<State, Action>> {
    const response = await this.request(`/${encodeURIComponent(code)}/move`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion, actionId, action }),
    });
    return (await response.json()) as RoomResponse<State, Action>;
  }

  async rollOpeningDie(code: string): Promise<RoomResponse<State, Action>> {
    const response = await this.request(`/${encodeURIComponent(code)}/roll`, { method: "POST" });
    return (await response.json()) as RoomResponse<State, Action>;
  }

  async requestRematch(code: string): Promise<RoomResponse<State, Action>> {
    const response = await this.request(`/${encodeURIComponent(code)}/rematch`, { method: "POST" });
    return (await response.json()) as RoomResponse<State, Action>;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body) headers.set("Content-Type", "application/json");
    if (this.reconnectToken) headers.set("x-room-reconnect-token", this.reconnectToken);
    const response = await this.fetcher(`${this.basePath}${path}`, { ...init, headers });
    if (response.ok) return response;
    let payload: { error?: { code?: string; message?: string; details?: unknown } } = {};
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      // Preserve the HTTP status when a proxy returns a non-JSON failure.
    }
    throw new OnlineRoomRequestError(
      response.status,
      payload.error?.code ?? "ROOM_REQUEST_FAILED",
      payload.error?.message ?? "The online room request failed.",
      payload.error?.details,
    );
  }
}

export function createOnlineRoomClient<State = unknown, Action = unknown>(
  options?: OnlineRoomClientOptions,
) {
  return new OnlineRoomClient<State, Action>(options);
}
