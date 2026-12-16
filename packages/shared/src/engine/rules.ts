import type {
  Card,
  CardColor,
  CardValue,
  WildValue,
} from "../types/cards.js";

export const isWild = (card: Card): card is Card & { value: WildValue } =>
  card.value === "WILD" || card.value === "WILD_DRAW_FOUR";

export const isActionCard = (
  value: CardValue,
): value is
  | "SKIP"
  | "REVERSE"
  | "DRAW_TWO"
  | "DRAW_THREE"
  | "ALL_DRAW_ONE" =>
  value === "SKIP" ||
  value === "REVERSE" ||
  value === "DRAW_TWO" ||
  value === "DRAW_THREE" ||
  value === "ALL_DRAW_ONE";

export const canPlayCard = (
  card: Card,
  activeColor: CardColor,
  topDiscard: Card,
  chosenColor?: CardColor,
): boolean => {
  if (isWild(card)) return chosenColor !== undefined;
  return card.color === activeColor || card.value === topDiscard.value;
};

export const isCardPlayable = (
  card: Card,
  activeColor: CardColor,
  topDiscard: Card,
): boolean =>
  isWild(card) ||
  card.color === activeColor ||
  card.value === topDiscard.value;
