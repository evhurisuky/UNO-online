import {
  type GameAction,
  type LobbyState,
  type PlayerView,
  type ServerMessage,
} from "@uno/shared";

export interface OnlineConnectParams {
  roomCode: string;
  playerName: string;
  sessionToken?: string;
  playerId?: string;
}

export type OnlineHumanAction =
  | { type: "PLAY_CARD"; cardId: string; chosenColor?: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "DRAW_CARD" }
  | { type: "PASS_TURN" }
  | { type: "CHOOSE_COLOR"; color: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "CALL_UNO" }
  | { type: "CATCH_UNO"; targetPlayerId: string };

export type ClientGameAction =
  | { type: "PLAY_CARD"; cardId: string; chosenColor?: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "DRAW_CARD" }
  | { type: "PASS_TURN" }
  | { type: "CHOOSE_COLOR"; color: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "CALL_UNO" }
  | { type: "CATCH_UNO"; targetPlayerId: string };

interface PendingConnection {
  resolve: () => void;
  reject: (error: Error) => void;
}

const STORAGE_KEYS = {
  roomCode: "uno-online-room-code",
  playerName: "uno-online-player-name",
  playerId: "uno-online-player-id",
  sessionToken: "uno-online-session-token",
} as const;

export class OnlineGameClient {
  private socket: WebSocket | null = null;
  private roomCode = "";
  private playerName = "";
  private playerId: string | null = null;
  private sessionToken: string | null = null;
  private currentView: PlayerView | null = null;
  private currentLobby: LobbyState | null = null;
  private pendingConnection: PendingConnection | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private manualDisconnect = false;
  private readonly viewListeners = new Set<(view: PlayerView) => void>();
  private readonly lobbyListeners = new Set<(lobby: LobbyState) => void>();
  private readonly errorListeners = new Set<(code: string, message: string) => void>();
  private readonly statusListeners = new Set<
    (playerId: string, playerName: string, kicked: boolean) => void
  >();

  get selfId(): string | null {
    return this.playerId;
  }

  connect(params: OnlineConnectParams): Promise<void> {
    this.manualDisconnect = false;
    this.roomCode = params.roomCode.toUpperCase();
    this.playerName = params.playerName.trim().slice(0, 16);
    const storedToken = sessionStorage.getItem(STORAGE_KEYS.sessionToken);
    this.sessionToken = params.sessionToken ?? storedToken;
    this.playerId =
      params.playerId ??
      (params.sessionToken === undefined ||
      params.sessionToken === storedToken
        ? sessionStorage.getItem(STORAGE_KEYS.playerId)
        : null);

    sessionStorage.setItem(STORAGE_KEYS.roomCode, this.roomCode);
    sessionStorage.setItem(STORAGE_KEYS.playerName, this.playerName);
    if (this.playerId !== null) {
      sessionStorage.setItem(STORAGE_KEYS.playerId, this.playerId);
    }
    if (this.sessionToken !== null) {
      sessionStorage.setItem(STORAGE_KEYS.sessionToken, this.sessionToken);
    }
    return this.openSocket();
  }

  sendAction(action: ClientGameAction): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(action));
  }

  startGame(): void {
    this.sendMessage({ type: "START_GAME" });
  }

  subscribe(
    listener: (view: PlayerView, lastAction?: GameAction) => void,
  ): () => void {
    this.viewListeners.add(listener);
    if (this.currentView !== null) listener(this.currentView);
    return () => this.viewListeners.delete(listener);
  }

  onLobbyUpdate(listener: (lobby: LobbyState) => void): () => void {
    this.lobbyListeners.add(listener);
    if (this.currentLobby !== null) listener(this.currentLobby);
    return () => this.lobbyListeners.delete(listener);
  }

  onError(listener: (code: string, message: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  onStatus(
    listener: (playerId: string, playerName: string, kicked: boolean) => void,
  ): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  getCurrentView(): PlayerView {
    if (this.currentView === null) {
      throw new Error("La partida online aún no está activa");
    }
    return this.currentView;
  }

  dispatchHumanAction(action: OnlineHumanAction): { ok: boolean } {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return { ok: false };
    }
    switch (action.type) {
      case "PLAY_CARD":
        this.sendAction({
          type: "PLAY_CARD",
          cardId: action.cardId,
          ...(action.chosenColor === undefined
            ? {}
            : { chosenColor: action.chosenColor }),
        });
        break;
      case "CATCH_UNO":
        this.sendAction({
          type: "CATCH_UNO",
          targetPlayerId: action.targetPlayerId,
        });
        break;
      case "DRAW_CARD":
      case "PASS_TURN":
      case "CALL_UNO":
        this.sendAction({ type: action.type });
        break;
      case "CHOOSE_COLOR":
        this.sendAction({ type: "CHOOSE_COLOR", color: action.color });
        break;
    }
    return { ok: true };
  }

  disconnect(): void {
    this.manualDisconnect = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.socket?.close(1000, "Salida voluntaria");
    this.socket = null;
    this.currentView = null;
    this.clearSession();
  }

  destroy(): void {
    this.disconnect();
  }

  private openSocket(): Promise<void> {
    if (this.pendingConnection !== null) {
      return new Promise((resolve, reject) => {
        this.pendingConnection = { resolve, reject };
      });
    }
    return new Promise((resolve, reject) => {
      this.pendingConnection = { resolve, reject };
      const url = new URL(`/ws/${this.roomCode}`, window.location.origin);
      url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      if (this.playerId !== null) {
        url.searchParams.set("playerId", this.playerId);
      }
      if (this.sessionToken !== null) {
        url.searchParams.set("sessionToken", this.sessionToken);
      }

      const socket = new WebSocket(url.toString());
      this.socket = socket;
      socket.addEventListener("open", () => {
        const joinMessage =
          this.sessionToken === null
            ? {
                type: "JOIN_ROOM" as const,
                roomCode: this.roomCode,
                playerName: this.playerName,
              }
            : {
                type: "JOIN_ROOM" as const,
                roomCode: this.roomCode,
                playerName: this.playerName,
                sessionToken: this.sessionToken,
              };
        socket.send(JSON.stringify(joinMessage));
      });
      socket.addEventListener("message", (event) => {
        this.handleServerMessage(event.data);
      });
      socket.addEventListener("close", () => {
        if (this.socket === socket) this.socket = null;
        const pending = this.pendingConnection;
        this.pendingConnection = null;
        pending?.reject(new Error("Conexión WebSocket cerrada"));
        if (!this.manualDisconnect) this.scheduleReconnect();
      });
      socket.addEventListener("error", () => {
        const pending = this.pendingConnection;
        this.pendingConnection = null;
        pending?.reject(new Error("No se pudo conectar con la sala"));
      });
    });
  }

  private handleServerMessage(data: string): void {
    let message: ServerMessage;
    try {
      message = JSON.parse(data) as ServerMessage;
    } catch {
      this.notifyError("INVALID_MESSAGE", "Respuesta del servidor inválida");
      return;
    }

    switch (message.type) {
      case "ROOM_JOINED":
        this.playerId = message.playerId;
        this.sessionToken = message.sessionToken;
        sessionStorage.setItem(STORAGE_KEYS.playerId, message.playerId);
        sessionStorage.setItem(STORAGE_KEYS.sessionToken, message.sessionToken);
        this.reconnectAttempts = 0;
        this.pendingConnection?.resolve();
        this.pendingConnection = null;
        this.notifyLobby(message.lobby);
        break;
      case "LOBBY_UPDATE":
        this.notifyLobby(message.lobby);
        break;
      case "STATE_UPDATE":
        this.currentView = message.view;
        for (const listener of this.viewListeners) listener(message.view);
        break;
      case "ACTION_ERROR":
        this.notifyError(message.code, message.message);
        if (
          message.code === "SESSION_REJECTED" ||
          message.code === "ROOM_UNAVAILABLE" ||
          message.code === "INVALID_ROOM" ||
          message.code === "INVALID_SESSION"
        ) {
          this.clearSession();
          this.manualDisconnect = true;
          this.socket?.close(1008, message.message);
          this.pendingConnection?.reject(new Error(message.message));
          this.pendingConnection = null;
        }
        break;
      case "PLAYER_DISCONNECTED":
        for (const listener of this.statusListeners) {
          listener(
            message.playerId,
            message.playerName,
            message.kicked === true,
          );
        }
        break;
      case "PONG":
        break;
    }
  }

  private sendMessage(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private scheduleReconnect(): void {
    if (this.manualDisconnect || this.reconnectTimer !== null) return;
    if (this.reconnectAttempts >= 60) {
      this.clearSession();
      this.notifyError(
        "RECONNECT_EXPIRED",
        "La ventana de reconexión expiró",
      );
      return;
    }
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket().catch(() => {
        this.scheduleReconnect();
      });
    }, 1000);
  }

  private notifyLobby(lobby: LobbyState): void {
    this.currentLobby = lobby;
    for (const listener of this.lobbyListeners) listener(lobby);
  }

  private notifyError(code: string, message: string): void {
    for (const listener of this.errorListeners) listener(code, message);
  }

  private clearSession(): void {
    sessionStorage.removeItem(STORAGE_KEYS.roomCode);
    sessionStorage.removeItem(STORAGE_KEYS.playerName);
    sessionStorage.removeItem(STORAGE_KEYS.playerId);
    sessionStorage.removeItem(STORAGE_KEYS.sessionToken);
  }
}
