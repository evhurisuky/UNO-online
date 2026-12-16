import type { Card, CardColor } from "../types/cards.js";
import type { GameAction, PlayerView } from "../types/game.js";
import {
  canPlayCard,
  isCardPlayable,
  isWild,
} from "../engine/rules.js";

const COLOR_PRIORITY: readonly CardColor[] = [
  "RED",
  "BLUE",
  "GREEN",
  "YELLOW",
];

export const chooseMostFrequentColor = (
  hand: readonly Card[],
): CardColor => {
  const counts = new Map<CardColor, number>(
    COLOR_PRIORITY.map((color) => [color, 0]),
  );
  for (const card of hand) {
    if (card.color !== null) {
      counts.set(card.color, (counts.get(card.color) ?? 0) + 1);
    }
  }
  return COLOR_PRIORITY.reduce((best, color) =>
    (counts.get(color) ?? 0) > (counts.get(best) ?? 0) ? color : best,
  );
};

const isPlayable = (
  card: Card,
  view: PlayerView,
): boolean =>
  isWild(card) ||
  canPlayCard(card, view.activeColor, view.topDiscard);

const chooseCard = (
  cards: readonly Card[],
  view: PlayerView,
): Card => {
  const defensive = view.opponents.some((opponent) => opponent.cardCount <= 2);
  const controlPriority: Partial<Record<Card["value"], number>> = {
    DRAW_THREE: 600,
    WILD_DRAW_FOUR: 590,
    DRAW_TWO: 580,
    ALL_DRAW_ONE: 570,
    SKIP: 560,
    REVERSE: 550,
  };

  return [...cards].sort((left, right) => {
    const leftControl = controlPriority[left.value] ?? 0;
    const rightControl = controlPriority[right.value] ?? 0;
    const leftPriority =
      defensive && leftControl > 0
        ? leftControl
        : isWild(left)
          ? left.value === "WILD"
            ? 100
            : 90
          : 300 +
            (typeof left.value === "number" ? left.value : 0);
    const rightPriority =
      defensive && rightControl > 0
        ? rightControl
        : isWild(right)
          ? right.value === "WILD"
            ? 100
            : 90
          : 300 +
            (typeof right.value === "number" ? right.value : 0);
    return rightPriority - leftPriority;
  })[0] as Card;
};

const createPlayAction = (
  view: PlayerView,
  card: Card,
): Extract<GameAction, { type: "PLAY_CARD" }> => {
  if (!isWild(card)) {
    return {
      type: "PLAY_CARD",
      playerId: view.selfId,
      cardId: card.id,
    };
  }
  const remainingHand = view.selfHand.filter((item) => item.id !== card.id);
  return {
    type: "PLAY_CARD",
    playerId: view.selfId,
    cardId: card.id,
    chosenColor: chooseMostFrequentColor(remainingHand),
  };
};

export const chooseBotAction = (view: PlayerView): GameAction => {
  if (view.phase === "FINISHED") {
    throw new Error("The bot cannot act after the game has finished");
  }

  const catchable = view.opponents.find(
    (opponent) =>
      opponent.id === view.catchableUnoPlayerId &&
      opponent.cardCount === 1 &&
      !opponent.calledUno,
  );
  if (catchable !== undefined) {
    return {
      type: "CATCH_UNO",
      accuserId: view.selfId,
      targetPlayerId: catchable.id,
    };
  }

  if (view.phase === "AWAITING_COLOR") {
    return {
      type: "CHOOSE_COLOR",
      playerId: view.selfId,
      color: chooseMostFrequentColor(view.selfHand),
    };
  }

  if (view.phase === "DRAWN_PLAYABLE_WINDOW") {
    const drawnCard = [...view.selfHand]
      .reverse()
      .find((card) => isCardPlayable(card, view.activeColor, view.topDiscard));
    if (drawnCard === undefined) {
      return { type: "PASS_TURN", playerId: view.selfId };
    }
    return createPlayAction(view, drawnCard);
  }

  const playable = view.selfHand.filter((card) => isPlayable(card, view));
  if (playable.length === 0) {
    return { type: "DRAW_CARD", playerId: view.selfId };
  }
  return createPlayAction(view, chooseCard(playable, view));
};
