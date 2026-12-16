import type { Card, CardColor } from "./cards.js";

export type Direction = 1 | -1;
export type TurnPhase =
  | "AWAITING_ACTION"
  | "AWAITING_COLOR"
  | "DRAWN_PLAYABLE_WINDOW"
  | "FINISHED";
export type RoomStatus = "LOBBY" | "PLAYING" | "FINISHED";

export interface LobbyPlayer {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyState {
  roomCode: string;
  status: RoomStatus;
  hostPlayerId: string;
  players: LobbyPlayer[];
  minPlayers: 2;
  maxPlayers: 9;
}

export interface PlayerState {
  id: string;
  name: string;
  hand: Card[];
  calledUno: boolean;
  isBot?: boolean;
}

export interface PublicOpponentView {
  id: string;
  name: string;
  cardCount: number;
  calledUno: boolean;
  isBot?: boolean;
}

export interface PlayerView {
  roomCode?: string;
  selfId: string;
  selfHand: Card[];
  selfCalledUno: boolean;
  opponents: PublicOpponentView[];
  currentTurnPlayerId: string;
  direction: Direction;
  activeColor: CardColor;
  topDiscard: Card;
  drawPileCount: number;
  phase: TurnPhase;
  winnerId: string | null;
  catchableUnoPlayerId?: string;
}

export interface GameState {
  roomCode?: string;
  players: PlayerState[];
  drawPile: Card[];
  discardPile: Card[];
  currentPlayerIndex: number;
  direction: Direction;
  activeColor: CardColor;
  phase: TurnPhase;
  winnerId: string | null;
  drawnCardId: string | null;
  catchableUnoPlayerId: string | null;
}

export type GameAction =
  | { type: "PLAY_CARD"; playerId: string; cardId: string; chosenColor?: CardColor }
  | { type: "DRAW_CARD"; playerId: string }
  | { type: "PASS_TURN"; playerId: string }
  | { type: "CHOOSE_COLOR"; playerId: string; color: CardColor }
  | { type: "CALL_UNO"; playerId: string }
  | { type: "CATCH_UNO"; accuserId: string; targetPlayerId: string };

export type GameErrorCode =
  | "NOT_YOUR_TURN"
  | "INVALID_PHASE"
  | "INVALID_CARD"
  | "CARD_NOT_PLAYABLE"
  | "COLOR_REQUIRED"
  | "INVALID_COLOR"
  | "UNO_NOT_AVAILABLE"
  | "UNO_CATCH_NOT_AVAILABLE"
  | "PLAYER_NOT_FOUND"
  | "GAME_FINISHED";

export interface GameError {
  code: GameErrorCode;
  message: string;
}

export type GameResult =
  | { ok: true; state: GameState }
  | { ok: false; error: GameError };

export interface GameEvent {
  type:
    | "CARD_PLAYED"
    | "CARD_DRAWN"
    | "TURN_CHANGED"
    | "UNO_CALLED"
    | "UNO_CAUGHT"
    | "GAME_FINISHED";
  playerId: string;
  cardId?: string;
}

export interface GameTransition {
  state: GameState;
  events: GameEvent[];
}
