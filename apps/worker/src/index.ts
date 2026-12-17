import { GameRoomDO } from "./GameRoomDO.js";

export { GameRoomDO };

interface Env {
  GAME_ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
}

const ROOM_CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

export const normalizeRoomCode = (value: string): string | null => {
  const code = value.trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
};

const jsonResponse = (
  body: unknown,
  status = 200,
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json;charset=UTF-8",
      "cache-control": "no-store",
    },
  });

const randomRoomCode = (): string => {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
};

const parsePlayerName = (payload: unknown): string | null => {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("playerName" in payload) ||
    typeof payload.playerName !== "string"
  ) {
    return null;
  }
  const name = payload.playerName.trim().slice(0, 16);
  return name.length > 0 ? name : null;
};

const createRoom = async (
  request: Request,
  env: Env,
): Promise<Response> => {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ message: "Cuerpo JSON inválido" }, 400);
  }
  const hostName = parsePlayerName(payload);
  if (hostName === null) {
    return jsonResponse({ message: "Nombre de jugador inválido" }, 400);
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const roomCode = randomRoomCode();
    const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomCode));
    const statusResponse = await stub.fetch(
      new Request("https://room/status", { method: "GET" }),
    );
    if (statusResponse.status !== 404) continue;

    const hostId = crypto.randomUUID();
    const hostToken = crypto.randomUUID();
    const initResponse = await stub.fetch(
      new Request("https://room/init", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roomCode,
          hostId,
          hostToken,
          hostName,
        }),
      }),
    );
    if (initResponse.status === 201) {
      const body = await initResponse.json();
      return jsonResponse(body, 201);
    }
  }
  return jsonResponse({ message: "No se pudo generar una sala única" }, 503);
};

const validateRoom = async (
  code: string,
  env: Env,
): Promise<Response> => {
  const roomCode = normalizeRoomCode(code);
  if (roomCode === null) {
    return jsonResponse({ message: "Código de sala inválido" }, 400);
  }
  const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomCode));
  const response = await stub.fetch(
    new Request("https://room/status", { method: "GET" }),
  );
  if (response.status === 404) {
    return jsonResponse({ message: "Sala no encontrada" }, 404);
  }
  if (response.status === 409) {
    return jsonResponse({ message: "La sala está llena o ya inició" }, 409);
  }
  if (!response.ok) {
    return jsonResponse({ message: "No se pudo validar la sala" }, 502);
  }
  return jsonResponse(await response.json());
};

const upgradeSocket = async (
  request: Request,
  code: string,
  env: Env,
): Promise<Response> => {
  const roomCode = normalizeRoomCode(code);
  if (roomCode === null) {
    return jsonResponse({ message: "Código de sala inválido" }, 400);
  }
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return jsonResponse({ message: "Se requiere WebSocket" }, 426);
  }
  const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomCode));
  return stub.fetch(request);
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/api/rooms") {
      return createRoom(request, env);
    }
    if (request.method === "GET" && url.pathname.startsWith("/api/rooms/")) {
      const code = url.pathname.slice("/api/rooms/".length);
      if (code.includes("/")) {
        return jsonResponse({ message: "Ruta no encontrada" }, 404);
      }
      return validateRoom(code, env);
    }
    if (request.method === "GET" && url.pathname.startsWith("/ws/")) {
      const code = url.pathname.slice("/ws/".length);
      if (code.includes("/")) {
        return jsonResponse({ message: "Ruta no encontrada" }, 404);
      }
      return upgradeSocket(request, code, env);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
