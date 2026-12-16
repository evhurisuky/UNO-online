import { isCardColor, type Card, type CardColor } from "../types/cards.js";
import type {
  GameAction,
  GameResult,
  GameState,
  GameTransition,
  PlayerState,
  PlayerView,
} from "../types/game.js";
import { createDeck, shuffleDeck } from "./deck.js";
import type { RandomGenerator } from "./rng.js";
import { canPlayCard, isActionCard, isWild, isCardPlayable } from "./rules.js";

export interface CreateGameOptions {
  players: readonly { id: string; name: string; isBot?: boolean }[];
  rng: RandomGenerator;
  roomCode?: string;
}

const error = (code: Parameters<typeof createError>[0], message: string): GameResult =>
  ({ ok: false, error: { code, message } });

const createError = (code: "NOT_YOUR_TURN" | "INVALID_PHASE" | "INVALID_CARD" | "CARD_NOT_PLAYABLE" | "COLOR_REQUIRED" | "INVALID_COLOR" | "UNO_NOT_AVAILABLE" | "UNO_CATCH_NOT_AVAILABLE" | "PLAYER_NOT_FOUND" | "GAME_FINISHED", message: string): GameResult =>
  ({ ok: false, error: { code, message } });

const findPlayerIndex = (state: GameState, playerId: string): number =>
  state.players.findIndex((player) => player.id === playerId);

const getCurrentPlayer = (state: GameState): PlayerState =>
  state.players[state.currentPlayerIndex] as PlayerState;

const advanceIndex = (state: GameState, steps = 1): number => {
  const count = state.players.length;
  return (state.currentPlayerIndex + state.direction * steps + count * steps) % count;
};

const recycleDiscard = (state: GameState, rng: RandomGenerator): Card[] => {
  const top = state.discardPile[state.discardPile.length - 1];
  if (!top) return [];
  const recyclable = state.discardPile
    .slice(0, -1)
    .map((card) =>
      isWild(card) ? { ...card, color: null } : card,
    );
  state.discardPile = [top];
  return shuffleDeck(recyclable, rng);
};

const drawCards = (
  state: GameState,
  player: PlayerState,
  count: number,
  rng: RandomGenerator,
): void => {
  for (let index = 0; index < count; index += 1) {
    if (state.drawPile.length === 0) {
      state.drawPile = recycleDiscard(state, rng);
    }
    const card = state.drawPile.pop();
    if (card) player.hand.push(card);
  }
};

const finishTurn = (state: GameState): void => {
  state.currentPlayerIndex = advanceIndex(state);
  state.phase = "AWAITING_ACTION";
  state.drawnCardId = null;
};

const applyInitialEffects = (
  state: GameState,
  rng: RandomGenerator,
): void => {
  const top = state.discardPile[state.discardPile.length - 1];
  if (!top) return;
  const player = getCurrentPlayer(state);
  if (top.value === "SKIP") {
    state.currentPlayerIndex = advanceIndex(state);
  } else if (top.value === "REVERSE") {
    state.direction *= -1;
    if (state.players.length === 2) {
      state.currentPlayerIndex = 0;
    } else {
      state.currentPlayerIndex = advanceIndex(state);
    }
  } else if (top.value === "DRAW_TWO") {
    drawCards(state, player, 2, rng);
    state.currentPlayerIndex = advanceIndex(state);
  } else if (top.value === "DRAW_THREE") {
    drawCards(state, player, 3, rng);
    state.currentPlayerIndex = advanceIndex(state);
  } else if (top.value === "ALL_DRAW_ONE") {
    const first = advanceIndex(state);
    for (let offset = 0; offset < state.players.length - 1; offset += 1) {
      const index = (first + offset * state.direction + state.players.length) %
        state.players.length;
      drawCards(state, state.players[index] as PlayerState, 1, rng);
    }
    state.currentPlayerIndex = advanceIndex(state);
  } else if (top.value === "WILD") {
    state.phase = "AWAITING_COLOR";
  }
};

export const createGame = (options: CreateGameOptions): GameState => {
  if (options.players.length < 2 || options.players.length > 9) {
    throw new Error("UNO games require between 2 and 9 players");
  }
  let deck = shuffleDeck(createDeck(), options.rng);
  const players: PlayerState[] = options.players.map((player) => ({
    id: player.id,
    name: player.name,
    hand: [],
    calledUno: false,
    ...(player.isBot === undefined ? {} : { isBot: player.isBot }),
  }));

  for (let cardIndex = 0; cardIndex < 7; cardIndex += 1) {
    for (const player of players) {
      const card = deck.pop();
      if (card) player.hand.push(card);
    }
  }

  let top: Card | undefined;
  while (top === undefined || top.value === "WILD_DRAW_FOUR") {
    top = deck.pop();
    if (!top) throw new Error("Unable to create an initial discard");
    if (top.value === "WILD_DRAW_FOUR") {
      deck.push(top);
      deck = shuffleDeck(deck, options.rng);
      top = undefined;
    }
  }

  const state: GameState = {
    ...(options.roomCode === undefined ? {} : { roomCode: options.roomCode }),
    players,
    drawPile: deck,
    discardPile: [top],
    currentPlayerIndex: 0,
    direction: 1,
    activeColor: top.color ?? "RED",
    phase: "AWAITING_ACTION",
    winnerId: null,
    drawnCardId: null,
    catchableUnoPlayerId: null,
  };
  applyInitialEffects(state, options.rng);
  return state;
};

const validateTurn = (
  state: GameState,
  playerId: string,
): GameResult | null => {
  if (state.winnerId !== null) return error("GAME_FINISHED", "The game is finished");
  if (findPlayerIndex(state, playerId) < 0) {
    return error("PLAYER_NOT_FOUND", "Player not found");
  }
  if (getCurrentPlayer(state).id !== playerId) {
    return error("NOT_YOUR_TURN", "It is not your turn");
  }
  state.catchableUnoPlayerId = null;
  return null;
};

const applyPlay = (
  state: GameState,
  action: Extract<GameAction, { type: "PLAY_CARD" }>,
  rng: RandomGenerator,
): GameResult => {
  const turnError = validateTurn(state, action.playerId);
  if (turnError) return turnError;
  if (state.phase === "AWAITING_COLOR") {
    return error("INVALID_PHASE", "Choose a color first");
  }
  if (
    state.phase !== "AWAITING_ACTION" &&
    state.phase !== "DRAWN_PLAYABLE_WINDOW"
  ) {
    return error("INVALID_PHASE", "No card can be played in this phase");
  }
  const player = getCurrentPlayer(state);
  const cardIndex = player.hand.findIndex((card) => card.id === action.cardId);
  if (cardIndex < 0) return error("INVALID_CARD", "Card not found");
  const card = player.hand[cardIndex] as Card;
  const top = state.discardPile[state.discardPile.length - 1] as Card;
  if (!canPlayCard(card, state.activeColor, top, action.chosenColor)) {
    return error("CARD_NOT_PLAYABLE", "Card does not match the discard");
  }
  if (isWild(card) && action.chosenColor === undefined) {
    return error("COLOR_REQUIRED", "A wild card requires a chosen color");
  }
  if (
    action.chosenColor !== undefined &&
    !isCardColor(action.chosenColor)
  ) {
    return error("INVALID_COLOR", "Chosen color is invalid");
  }

  player.hand.splice(cardIndex, 1);
  state.discardPile.push(card);
  state.catchableUnoPlayerId = null;
  state.drawnCardId = null;

  if (isWild(card)) {
    state.activeColor = action.chosenColor as CardColor;
  } else {
    state.activeColor = card.color as CardColor;
  }

  if (player.hand.length === 1 && !player.calledUno) {
    state.catchableUnoPlayerId = player.id;
  }

  if (card.value === "SKIP") {
    state.currentPlayerIndex = advanceIndex(state, 2);
  } else if (card.value === "REVERSE") {
    state.direction *= -1;
    if (state.players.length === 2) {
      state.currentPlayerIndex = state.currentPlayerIndex;
    } else {
      state.currentPlayerIndex = advanceIndex(state);
    }
  } else if (card.value === "DRAW_TWO" || card.value === "DRAW_THREE") {
    const count = card.value === "DRAW_TWO" ? 2 : 3;
    const next = state.players[advanceIndex(state)] as PlayerState;
    drawCards(state, next, count, rng);
    state.currentPlayerIndex = advanceIndex(state, 2);
  } else if (card.value === "ALL_DRAW_ONE") {
    const first = advanceIndex(state);
    for (let offset = 0; offset < state.players.length - 1; offset += 1) {
      const index = (first + offset * state.direction + state.players.length) %
        state.players.length;
      drawCards(state, state.players[index] as PlayerState, 1, rng);
    }
    state.currentPlayerIndex = advanceIndex(state);
  } else if (card.value === "WILD_DRAW_FOUR") {
    const next = state.players[advanceIndex(state)] as PlayerState;
    drawCards(state, next, 4, rng);
    state.currentPlayerIndex = advanceIndex(state, 2);
  } else {
    state.currentPlayerIndex = advanceIndex(state);
  }
  state.phase = "AWAITING_ACTION";
  if (player.hand.length === 0) {
    state.winnerId = player.id;
    state.phase = "FINISHED";
  }
  return { ok: true, state };
};

const applyDraw = (
  state: GameState,
  action: Extract<GameAction, { type: "DRAW_CARD" }>,
  rng: RandomGenerator,
): GameResult => {
  const turnError = validateTurn(state, action.playerId);
  if (turnError) return turnError;
  if (state.phase !== "AWAITING_ACTION") {
    return error("INVALID_PHASE", "A card was already drawn");
  }
  const player = getCurrentPlayer(state);
  drawCards(state, player, 1, rng);
  const drawn = player.hand[player.hand.length - 1];
  if (!drawn) {
    finishTurn(state);
    return { ok: true, state };
  }
  state.phase = "DRAWN_PLAYABLE_WINDOW";
  state.drawnCardId = drawn.id;
  return { ok: true, state };
};

const applyPass = (
  state: GameState,
  action: Extract<GameAction, { type: "PASS_TURN" }>,
): GameResult => {
  const turnError = validateTurn(state, action.playerId);
  if (turnError) return turnError;
  if (state.phase !== "DRAWN_PLAYABLE_WINDOW") {
    return error("INVALID_PHASE", "PASS_TURN requires a drawn playable card");
  }
  finishTurn(state);
  return { ok: true, state };
};

const applyChooseColor = (
  state: GameState,
  action: Extract<GameAction, { type: "CHOOSE_COLOR" }>,
): GameResult => {
  const turnError = validateTurn(state, action.playerId);
  if (turnError) return turnError;
  if (state.phase !== "AWAITING_COLOR") {
    return error("INVALID_PHASE", "No color selection is required");
  }
  if (!isCardColor(action.color)) {
    return error("INVALID_COLOR", "Chosen color is invalid");
  }
  state.activeColor = action.color;
  state.phase = "AWAITING_ACTION";
  state.currentPlayerIndex = advanceIndex(state);
  return { ok: true, state };
};

const applyCallUno = (
  state: GameState,
  action: Extract<GameAction, { type: "CALL_UNO" }>,
): GameResult => {
  const playerIndex = findPlayerIndex(state, action.playerId);
  if (playerIndex < 0) {
    return error("PLAYER_NOT_FOUND", "Player not found");
  }
  const player = state.players[playerIndex] as PlayerState;
  if (
    player.hand.length === 1 &&
    state.catchableUnoPlayerId === player.id
  ) {
    player.calledUno = true;
    state.catchableUnoPlayerId = null;
    return { ok: true, state };
  }
  if (getCurrentPlayer(state).id !== action.playerId) {
    return error("NOT_YOUR_TURN", "It is not your turn");
  }
  const top = state.discardPile[state.discardPile.length - 1] as Card;
  const hasPlayable = player.hand.some((card) =>
    isCardPlayable(card, state.activeColor, top),
  );
  if (player.hand.length !== 2 || !hasPlayable) {
    return error("UNO_NOT_AVAILABLE", "UNO requires two cards and a playable card");
  }
  player.calledUno = true;
  return { ok: true, state };
};

const applyCatchUno = (
  state: GameState,
  action: Extract<GameAction, { type: "CATCH_UNO" }>,
  rng: RandomGenerator,
): GameResult => {
  if (state.winnerId !== null) return error("GAME_FINISHED", "The game is finished");
  if (findPlayerIndex(state, action.accuserId) < 0) {
    return error("PLAYER_NOT_FOUND", "Accuser player not found");
  }
  const targetIndex = findPlayerIndex(state, action.targetPlayerId);
  if (targetIndex < 0) return error("PLAYER_NOT_FOUND", "Target player not found");
  if (
    action.accuserId === action.targetPlayerId ||
    state.catchableUnoPlayerId !== action.targetPlayerId
  ) {
    return error("UNO_CATCH_NOT_AVAILABLE", "The player cannot be caught");
  }
  const target = state.players[targetIndex] as PlayerState;
  drawCards(state, target, 2, rng);
  target.calledUno = false;
  state.catchableUnoPlayerId = null;
  return { ok: true, state };
};

const cloneState = (state: GameState): GameState => ({
  ...state,
  players: state.players.map((player) => ({
    ...player,
    hand: [...player.hand],
  })),
  drawPile: [...state.drawPile],
  discardPile: [...state.discardPile],
});

const applyActionMutable = (
  state: GameState,
  action: GameAction,
  rng: RandomGenerator,
): GameResult => {
  switch (action.type) {
    case "PLAY_CARD":
      return applyPlay(state, action, rng);
    case "DRAW_CARD":
      return applyDraw(state, action, rng);
    case "PASS_TURN":
      return applyPass(state, action);
    case "CHOOSE_COLOR":
      return applyChooseColor(state, action);
    case "CALL_UNO":
      return applyCallUno(state, action);
    case "CATCH_UNO":
      return applyCatchUno(state, action, rng);
  }
};

export const applyAction = (
  state: GameState,
  action: GameAction,
  rng: RandomGenerator,
): GameResult => {
  const nextState = cloneState(state);
  const result = applyActionMutable(nextState, action, rng);
  if (!result.ok) return result;
  return { ok: true, state: nextState };
};

export const applyActionTransition = (
  state: GameState,
  action: GameAction,
  rng: RandomGenerator,
): GameTransition => {
  const result = applyAction(state, action, rng);
  if (!result.ok) throw new Error(result.error.message);
  return { state: result.state, events: [] };
};

export const toPlayerView = (
  state: GameState,
  playerId: string,
): PlayerView => {
  const index = findPlayerIndex(state, playerId);
  if (index < 0) throw new Error("Player not found");
  const self = state.players[index] as PlayerState;
  const topDiscard = state.discardPile[state.discardPile.length - 1] as Card;
  const opponents = state.players
    .filter((player) => player.id !== playerId)
    .map((player) => ({
      id: player.id,
      name: player.name,
      cardCount: player.hand.length,
      calledUno: player.calledUno,
      ...(player.isBot === undefined ? {} : { isBot: player.isBot }),
    }));
  return {
    ...(state.roomCode === undefined ? {} : { roomCode: state.roomCode }),
    selfId: playerId,
    selfHand: [...self.hand],
    selfCalledUno: self.calledUno,
    opponents,
    currentTurnPlayerId: getCurrentPlayer(state).id,
    direction: state.direction,
    activeColor: state.activeColor,
    topDiscard,
    drawPileCount: state.drawPile.length,
    phase: state.phase,
    winnerId: state.winnerId,
    ...(state.catchableUnoPlayerId === null
      ? {}
      : { catchableUnoPlayerId: state.catchableUnoPlayerId }),
  };
};
