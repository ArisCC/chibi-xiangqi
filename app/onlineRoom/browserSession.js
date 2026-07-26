const ROOM_CODE_PATTERN = /^[A-Z2-9]{6}$/;
const STORAGE_PREFIX = "chibi-xiangqi.room-session.v1:";
const ACTIVE_KEY = `${STORAGE_PREFIX}active`;

export function normalizeBrowserRoomCode(value) {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return ROOM_CODE_PATTERN.test(code) ? code : "";
}

export function roomCodeFromUrl(value) {
  try {
    const url = new URL(value, "https://local.invalid");
    return normalizeBrowserRoomCode(url.searchParams.get("room"));
  } catch {
    return "";
  }
}

export function buildRoomInviteUrl(value, roomCode) {
  const code = normalizeBrowserRoomCode(roomCode);
  if (!code) throw new TypeError("A valid six-character room code is required.");
  const url = new URL(value);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", code);
  return url.toString();
}

function validSession(value, expectedCode = null) {
  if (!value || typeof value !== "object") return null;
  const code = normalizeBrowserRoomCode(value.code);
  const reconnectToken = typeof value.reconnectToken === "string" ? value.reconnectToken : "";
  if (!code || reconnectToken.length < 32 || reconnectToken.length > 256) return null;
  if (expectedCode && code !== expectedCode) return null;
  return { code, reconnectToken };
}

export function createRoomSessionStore(storage) {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    throw new TypeError("A session storage interface is required.");
  }

  const load = (roomCode) => {
    const code = normalizeBrowserRoomCode(roomCode);
    if (!code) return null;
    try {
      return validSession(JSON.parse(storage.getItem(`${STORAGE_PREFIX}${code}`) ?? "null"), code);
    } catch {
      return null;
    }
  };

  return Object.freeze({
    save(session) {
      const normalized = validSession(session);
      if (!normalized) throw new TypeError("A valid room session is required.");
      storage.setItem(`${STORAGE_PREFIX}${normalized.code}`, JSON.stringify(normalized));
      storage.setItem(ACTIVE_KEY, normalized.code);
    },
    load,
    loadActive() {
      return load(storage.getItem(ACTIVE_KEY));
    },
    clear(roomCode) {
      const code = normalizeBrowserRoomCode(roomCode);
      if (code) storage.removeItem(`${STORAGE_PREFIX}${code}`);
      if (!code || storage.getItem(ACTIVE_KEY) === code) storage.removeItem(ACTIVE_KEY);
    },
  });
}
