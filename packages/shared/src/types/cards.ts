export type CardColor = "RED" | "BLUE" | "GREEN" | "YELLOW";
export type ActiveColor = CardColor;
export type ActionValue =
  | "SKIP"
  | "REVERSE"
  | "DRAW_TWO"
  | "DRAW_THREE"
  | "ALL_DRAW_ONE";
export type WildValue = "WILD" | "WILD_DRAW_FOUR";
export type NumberValue = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type CardValue = NumberValue | ActionValue | WildValue;

export interface Card {
  id: string;
  value: CardValue;
  color: CardColor | null;
}

export const CARD_COLORS: readonly CardColor[] = [
  "RED",
  "BLUE",
  "GREEN",
  "YELLOW",
];

export const isCardColor = (value: unknown): value is CardColor =>
  typeof value === "string" &&
  (CARD_COLORS as readonly string[]).includes(value);
