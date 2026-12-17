import {
  applyAction,
  createGame,
  isClientMessage,
  shuffleDeck,
  toPlayerView,
  type ClientMessage,
  type GameAction,
  type GameState,
  type LobbyState,
  type RoomStatus,
  type ServerMessage,
} from "@uno/shared";

interface RoomPlayerMeta {
  id: string;
  name: string;
  sessionToken: string;
  connected: boolean;
  seatIndex: number;
  disconnectedAt?: number;
}

interface PersistedSnapshot {
  roomCode: string;
  status: RoomStatus;
  hostPlayerId: string | null;
  players: RoomPlayerMeta[];
  gameState: GameState | null;
  roomExpiresAt: number;
  finishedAt: number | null;
}

interface InitRequest {
  roomCode: string;
  hostId: string;
  hostToken: string;
  hostName: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isString = (value: unknown): value is string => typeof value === "string";

const normalizeRoomCode = (value: string): string | null => {
  const normalized = value.trim().toUpperCase();
  return /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(normalized)
    ? normalized
    : null;
};

const jsonResponse = (
  body: unknown,
  status = 200,
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json;charset=UTF-8" },
  });

const parseInitRequest = (payload: unknown): InitRequest | null => {
  if (
    !isRecord(payload) ||
    !isString(payload.roomCode) ||
    !isString(payload.hostId) ||
    !isString(payload.hostToken) ||
    !isString(payload.hostName)
  ) {
    return null;
  }
  const roomCode = normalizeRoomCode(payload.roomCode);
  if (
    roomCode === null ||
    payload.hostId.length === 0 ||
    payload.hostToken.length === 0 ||
    payload.hostName.trim().length === 0
  ) {
    return null;
  }
  return {
    roomCode,
    hostId: payload.hostId,
    hostToken: payload.hostToken,
    hostName: payload.hostName.trim().slice(0, 16),
  };
};

const decodeMessage = (message: string | ArrayBuffer): string => {
  if (typeof message === "string") return message;
  return new TextDecoder().decode(message);
};

export class GameRoomDO implements DurableObject {
  private readonly ctx: DurableObjectState;
  private readonly ready: Promise<void>;
  private roomCode = "";
  private status: RoomStatus = "LOBBY";
  private hostPlayerId: string | null = null;
  private readonly players = new Map<string, RoomPlayerMeta>();
  private gameState: GameState | null = null;
  private roomExpiresAt = 0;
  private finishedAt: number | null = null;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      await this.loadSnapshot();
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/init") {
      return this.initialize(request);
    }
    if (request.method === "GET" && url.pathname === "/status") {
      return this.roomStatus();
    }
    if (request.method === "GET" && url.pathname.startsWith("/ws/")) {
      return this.acceptSocket(request, url);
    }
    return jsonResponse({ message: "Ruta no encontrada" }, 404);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    await this.ready;
    const playerId = this.ctx.getTags(ws)[0];
    if (playerId === undefined) {
      this.sendError(ws, "INVALID_SESSION", "Sesión de jugador inválida");
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(decodeMessage(message));
    } catch {
      this.sendError(ws, "INVALID_MESSAGE", "Mensaje JSON inválido");
      return;
    }
    if (!isClientMessage(payload)) {
      this.sendError(ws, "INVALID_MESSAGE", "Mensaje de cliente inválido");
      return;
    }
    await this.handleClientMessage(ws, playerId, payload);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.ready;
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.ready;
    await this.handleDisconnect(ws);
  }

  async alarm(): Promise<void> {
    await this.ready;
    const now = Date.now();

    if (this.status === "FINISHED") {
      if (this.finishedAt !== null && now >= this.finishedAt + 300_000) {
        await this.ctx.storage.deleteAll();
        await this.ctx.storage.deleteAlarm();
        return;
      }
      const cleanupAt = (this.finishedAt ?? now) + 300_000;
      await this.ctx.storage.setAlarm(cleanupAt);
      return;
    }

    if (this.status === "LOBBY") {
      if (now >= this.roomExpiresAt) {
        await this.ctx.storage.deleteAll();
        await this.ctx.storage.deleteAlarm();
        return;
      }
      await this.ctx.storage.setAlarm(this.roomExpiresAt);
      return;
    }

    const expired = [...this.players.values()].filter(
      (player) =>
        !player.connected &&
        player.disconnectedAt !== undefined &&
        now >= player.disconnectedAt + 60_000,
    );
    for (const player of expired) {
      this.kickPlayer(player.id);
    }
    if (expired.length > 0) {
      await this.persistSnapshot();
      this.sendStateToAll();
    }
    await this.scheduleNextDisconnectAlarm();
  }

  private async loadSnapshot(): Promise<void> {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS room_snapshot (id INTEGER PRIMARY KEY, snapshot TEXT NOT NULL)",
    );
    const rows = this.ctx.storage.sql
      .exec<{ snapshot: string }>(
        "SELECT snapshot FROM room_snapshot WHERE id = 1",
      )
      .toArray();
    const row = rows[0];
    if (row === undefined) return;

    const snapshot = JSON.parse(row.snapshot) as PersistedSnapshot;
    this.roomCode = snapshot.roomCode;
    this.status = snapshot.status;
    this.hostPlayerId = snapshot.hostPlayerId;
    this.gameState = snapshot.gameState;
    this.roomExpiresAt = snapshot.roomExpiresAt;
    this.finishedAt = snapshot.finishedAt;
    this.players.clear();
    for (const player of snapshot.players) {
      this.players.set(player.id, player);
    }
  }

  private async persistSnapshot(): Promise<void> {
    const snapshot: PersistedSnapshot = {
      roomCode: this.roomCode,
      status: this.status,
      hostPlayerId: this.hostPlayerId,
      players: [...this.players.values()],
      gameState: this.gameState,
      roomExpiresAt: this.roomExpiresAt,
      finishedAt: this.finishedAt,
    };
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO room_snapshot (id, snapshot) VALUES (1, ?)",
      JSON.stringify(snapshot),
    );
  }

  private async initialize(request: Request): Promise<Response> {
    if (this.roomCode !== "") {
      return jsonResponse({ message: "La sala ya fue inicializada" }, 409);
    }
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ message: "Cuerpo JSON inválido" }, 400);
    }
    const init = parseInitRequest(payload);
    if (init === null) {
      return jsonResponse({ message: "Datos de sala inválidos" }, 400);
    }

    this.roomCode = init.roomCode;
    this.status = "LOBBY";
    this.hostPlayerId = init.hostId;
    this.gameState = null;
    this.roomExpiresAt = Date.now() + 900_000;
    this.finishedAt = null;
    this.players.clear();
    this.players.set(init.hostId, {
      id: init.hostId,
      name: init.hostName,
      sessionToken: init.hostToken,
      connected: true,
      seatIndex: 0,
    });
    await this.persistSnapshot();
    await this.ctx.storage.setAlarm(this.roomExpiresAt);
    return jsonResponse({
      roomCode: this.roomCode,
      playerId: init.hostId,
      sessionToken: init.hostToken,
    }, 201);
  }

  private roomStatus(): Response {
    if (this.roomCode === "") {
      return jsonResponse({ message: "Sala no encontrada" }, 404);
    }
    if (
      this.status !== "LOBBY" ||
      [...this.players.values()].filter((player) => player.connected).length >= 9
    ) {
      return jsonResponse({ message: "La sala no admite nuevos jugadores" }, 409);
    }
    return jsonResponse(this.getLobbyState());
  }

  private async acceptSocket(
    request: Request,
    url: URL,
  ): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return jsonResponse({ message: "Se requiere WebSocket" }, 426);
    }
    const code = normalizeRoomCode(url.pathname.slice("/ws/".length));
    if (code === null || code !== this.roomCode) {
      return jsonResponse({ message: "Sala no encontrada" }, 404);
    }
    if (this.status === "FINISHED") {
      return jsonResponse({ message: "La sala finalizó" }, 409);
    }
    if (
      this.status === "LOBBY" &&
      [...this.players.values()].filter((player) => player.connected).length >= 9
    ) {
      return jsonResponse({ message: "La sala está llena" }, 409);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const queryPlayerId = url.searchParams.get("playerId");
    const playerId =
      queryPlayerId !== null && queryPlayerId.length > 0
        ? queryPlayerId
        : crypto.randomUUID();
    this.ctx.acceptWebSocket(server, [playerId]);
    return new Response(null, { status: 101, webSocket: client });
  }

  private async handleClientMessage(
    ws: WebSocket,
    playerId: string,
    payload: ClientMessage,
  ): Promise<void> {
    switch (payload.type) {
      case "JOIN_ROOM":
        await this.joinRoom(ws, playerId, payload);
        return;
      case "START_GAME":
        await this.startGame(ws, playerId);
        return;
      case "PING":
        this.sendMessage(ws, { type: "PONG", timestamp: Date.now() });
        return;
      case "PLAY_CARD":
      case "DRAW_CARD":
      case "PASS_TURN":
      case "CHOOSE_COLOR":
      case "CALL_UNO":
      case "CATCH_UNO":
        this.applyGameAction(ws, playerId, payload);
        return;
    }
  }

  private async joinRoom(
    ws: WebSocket,
    playerId: string,
    payload: Extract<ClientMessage, { type: "JOIN_ROOM" }>,
  ): Promise<void> {
    const code = normalizeRoomCode(payload.roomCode);
    const name = payload.playerName.trim().slice(0, 16);
    if (code === null || code !== this.roomCode || name.length === 0) {
      this.sendError(ws, "INVALID_ROOM", "Código o nombre de sala inválido");
      return;
    }

    const existing = this.players.get(playerId);
    if (existing !== undefined) {
      if (
        payload.sessionToken === undefined ||
        payload.sessionToken !== existing.sessionToken
      ) {
        this.sendError(ws, "SESSION_REJECTED", "Sesión inválida o expirada");
        return;
      }
      existing.name = name;
      existing.connected = true;
      delete existing.disconnectedAt;
      this.sendRoomJoined(ws, existing);
      if (this.status === "LOBBY") {
        this.sendLobbyUpdate();
      } else if (this.status === "PLAYING") {
        this.sendStateToPlayer(playerId);
      }
      return;
    }

    if (
      this.status !== "LOBBY" ||
      payload.sessionToken !== undefined ||
      [...this.players.values()].filter((player) => player.connected).length >= 9
    ) {
      this.sendError(ws, "ROOM_UNAVAILABLE", "La sala no admite nuevos jugadores");
      return;
    }

    const sessionToken = crypto.randomUUID();
    const seatIndex =
      Math.max(-1, ...[...this.players.values()].map((player) => player.seatIndex)) +
      1;
    const player: RoomPlayerMeta = {
      id: playerId,
      name,
      sessionToken,
      connected: true,
      seatIndex,
    };
    this.players.set(playerId, player);
    this.sendRoomJoined(ws, player);
    this.sendLobbyUpdate();
  }

  private async startGame(ws: WebSocket, playerId: string): Promise<void> {
    if (playerId !== this.hostPlayerId) {
      this.sendError(ws, "NOT_HOST", "Solo el anfitrión puede iniciar");
      return;
    }
    if (this.status !== "LOBBY") {
      this.sendError(ws, "INVALID_PHASE", "La sala no está en lobby");
      return;
    }
    const connected = [...this.players.values()].filter(
      (player) => player.connected,
    );
    if (connected.length < 2 || connected.length > 9) {
      this.sendError(ws, "PLAYER_COUNT", "Se requieren entre 2 y 9 jugadores");
      return;
    }

    this.gameState = createGame({
      players: connected.map((player) => ({
        id: player.id,
        name: player.name,
      })),
      rng: Math.random,
      roomCode: this.roomCode,
    });
    this.status = "PLAYING";
    await this.ctx.storage.deleteAlarm();
    await this.persistSnapshot();
    this.sendStateToAll();
  }

  private applyGameAction(
    ws: WebSocket,
    playerId: string,
    payload: Exclude<ClientMessage, { type: "JOIN_ROOM" | "START_GAME" | "PING" }>,
  ): void {
    if (this.status !== "PLAYING" || this.gameState === null) {
      this.sendError(ws, "INVALID_PHASE", "La partida no está activa");
      return;
    }

    let action: GameAction;
    switch (payload.type) {
      case "PLAY_CARD":
        action = {
          type: "PLAY_CARD",
          playerId,
          cardId: payload.cardId,
          ...(payload.chosenColor === undefined
            ? {}
            : { chosenColor: payload.chosenColor }),
        };
        break;
      case "DRAW_CARD":
      case "PASS_TURN":
      case "CALL_UNO":
        action = { type: payload.type, playerId };
        break;
      case "CHOOSE_COLOR":
        action = { type: "CHOOSE_COLOR", playerId, color: payload.color };
        break;
      case "CATCH_UNO":
        action = {
          type: "CATCH_UNO",
          accuserId: playerId,
          targetPlayerId: payload.targetPlayerId,
        };
        break;
    }

    const result = applyAction(this.gameState, action, Math.random);
    if (!result.ok) {
      this.sendError(ws, result.error.code, result.error.message);
      return;
    }
    this.gameState = result.state;
    if (this.gameState.phase === "FINISHED") {
      this.status = "FINISHED";
      this.finishedAt = Date.now();
      void this.ctx.storage.setAlarm(this.finishedAt + 300_000);
      void this.persistSnapshot();
    }
    this.sendStateToAll();
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const playerId = this.ctx.getTags(ws)[0];
    if (playerId === undefined) return;
    const player = this.players.get(playerId);
    if (player === undefined || !player.connected) return;

    player.connected = false;
    if (this.status === "LOBBY") {
      this.players.delete(playerId);
      if (this.hostPlayerId === playerId) {
        this.hostPlayerId =
          [...this.players.values()].find((item) => item.connected)?.id ?? null;
      }
      this.sendLobbyUpdate();
      return;
    }

    player.disconnectedAt = Date.now();
    this.sendMessageToAll({
      type: "PLAYER_DISCONNECTED",
      playerId,
      playerName: player.name,
      gracePeriodSeconds: 60,
    });
    await this.ctx.storage.setAlarm(player.disconnectedAt + 60_000);
  }

  private kickPlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (player === undefined || this.gameState === null) return;
    const oldPlayers = this.gameState.players;
    const oldIndex = this.gameState.currentPlayerIndex;
    const currentId = oldPlayers[oldIndex]?.id;
    const removedIndex = oldPlayers.findIndex((item) => item.id === playerId);
    let nextId: string | undefined;
    if (removedIndex >= 0) {
      const count = oldPlayers.length;
      nextId =
        oldPlayers[
          (removedIndex + this.gameState.direction + count) % count
        ]?.id;
    }

    const removed = oldPlayers.find((item) => item.id === playerId);
    if (removed !== undefined) {
      this.gameState.drawPile.push(...removed.hand);
      this.gameState.drawPile = shuffleDeck(this.gameState.drawPile, Math.random);
      this.gameState.players = oldPlayers.filter((item) => item.id !== playerId);
    }
    this.players.delete(playerId);

    if (this.hostPlayerId === playerId) {
      this.hostPlayerId =
        [...this.players.values()].find((item) => item.connected)?.id ??
        [...this.players.values()][0]?.id ??
        null;
    }

    if (this.gameState.players.length < 2) {
      this.status = "FINISHED";
      this.gameState.phase = "FINISHED";
      this.gameState.winnerId = this.gameState.players[0]?.id ?? null;
      this.gameState.currentPlayerIndex = 0;
      this.finishedAt = Date.now();
      void this.ctx.storage.setAlarm(this.finishedAt + 300_000);
      return;
    }

    const targetId = currentId === playerId ? nextId : currentId;
    const targetIndex = this.gameState.players.findIndex(
      (item) => item.id === targetId,
    );
    this.gameState.currentPlayerIndex = Math.max(0, targetIndex);
    if (currentId === playerId && this.gameState.phase === "DRAWN_PLAYABLE_WINDOW") {
      this.gameState.phase = "AWAITING_ACTION";
    }
    if (this.gameState.catchableUnoPlayerId === playerId) {
      this.gameState.catchableUnoPlayerId = null;
    }
  }

  private async scheduleNextDisconnectAlarm(): Promise<void> {
    if (this.status === "FINISHED" && this.finishedAt !== null) {
      await this.ctx.storage.setAlarm(this.finishedAt + 300_000);
      return;
    }
    const next = [...this.players.values()]
      .filter(
        (player) =>
          !player.connected && player.disconnectedAt !== undefined,
      )
      .map((player) => (player.disconnectedAt as number) + 60_000)
      .sort((a, b) => a - b)[0];
    if (next !== undefined) {
      await this.ctx.storage.setAlarm(next);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private getLobbyState(): LobbyState {
    return {
      roomCode: this.roomCode,
      status: this.status,
      hostPlayerId: this.hostPlayerId ?? "",
      players: [...this.players.values()]
        .sort((a, b) => a.seatIndex - b.seatIndex)
        .map((player) => ({
          id: player.id,
          name: player.name,
          seatIndex: player.seatIndex,
          connected: player.connected,
          isHost: player.id === this.hostPlayerId,
        })),
      minPlayers: 2,
      maxPlayers: 9,
    };
  }

  private sendRoomJoined(ws: WebSocket, player: RoomPlayerMeta): void {
    this.sendMessage(ws, {
      type: "ROOM_JOINED",
      roomCode: this.roomCode,
      playerId: player.id,
      sessionToken: player.sessionToken,
      lobby: this.getLobbyState(),
    });
  }

  private sendLobbyUpdate(): void {
    this.sendMessageToAll({
      type: "LOBBY_UPDATE",
      lobby: this.getLobbyState(),
    });
  }

  private sendStateToAll(): void {
    if (this.gameState === null) return;
    for (const playerId of this.players.keys()) {
      this.sendStateToPlayer(playerId);
    }
  }

  private sendStateToPlayer(playerId: string): void {
    if (this.gameState === null) return;
    const message: ServerMessage = {
      type: "STATE_UPDATE",
      view: toPlayerView(this.gameState, playerId),
    };
    for (const ws of this.ctx.getWebSockets(playerId)) {
      this.sendMessage(ws, message);
    }
  }

  private sendMessageToAll(message: ServerMessage): void {
    for (const ws of this.ctx.getWebSockets()) {
      this.sendMessage(ws, message);
    }
  }

  private sendError(
    ws: WebSocket,
    code: string,
    message: string,
  ): void {
    this.sendMessage(ws, { type: "ACTION_ERROR", code, message });
  }

  private sendMessage(ws: WebSocket, message: ServerMessage): void {
    ws.send(JSON.stringify(message));
  }
}
