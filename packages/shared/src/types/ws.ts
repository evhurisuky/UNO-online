import { isCardColor, type CardColor } from "./cards.js";
import type { LobbyState, PlayerView } from "./game.js";

export type ClientMessage =
  | { type: "JOIN_ROOM"; roomCode: string; playerName: string; sessionToken?: string }
  | { type: "START_GAME" }
  | { type: "PLAY_CARD"; cardId: string; chosenColor?: CardColor }
  | { type: "DRAW_CARD" }
  | { type: "PASS_TURN" }
  | { type: "CHOOSE_COLOR"; color: CardColor }
  | { type: "CALL_UNO" }
  | { type: "CATCH_UNO"; targetPlayerId: string }
  | { type: "PING" };

export type ServerMessage =
  | { type: "ROOM_JOINED"; roomCode: string; playerId: string; sessionToken: string; lobby: LobbyState }
  | { type: "LOBBY_UPDATE"; lobby: LobbyState }
  | { type: "STATE_UPDATE"; view: PlayerView }
  | { type: "ACTION_ERROR"; code: string; message: string }
  | { type: "PLAYER_DISCONNECTED"; playerId: string; playerName: string; gracePeriodSeconds: number; kicked?: boolean }
  | { type: "PONG"; timestamp?: number };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isString = (value: unknown): value is string => typeof value === "string";

export const isClientMessage = (payload: unknown): payload is ClientMessage => {
  if (!isRecord(payload) || !isString(payload.type)) return false;
  switch (payload.type) {
    case "JOIN_ROOM":
      return (
        isString(payload.roomCode) &&
        isString(payload.playerName) &&
        (payload.sessionToken === undefined || isString(payload.sessionToken))
      );
    case "START_GAME":
    case "DRAW_CARD":
    case "PASS_TURN":
    case "CALL_UNO":
    case "PING":
      return true;
    case "PLAY_CARD":
      return (
        isString(payload.cardId) &&
        (payload.chosenColor === undefined || isCardColor(payload.chosenColor))
      );
    case "CHOOSE_COLOR":
      return isCardColor(payload.color);
    case "CATCH_UNO":
      return isString(payload.targetPlayerId);
    default:
      return false;
  }
};
