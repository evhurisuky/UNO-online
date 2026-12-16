import type { Card, CardColor, CardValue } from "../types/cards.js";
import type { RandomGenerator } from "./rng.js";

const COLORS: readonly CardColor[] = ["RED", "BLUE", "GREEN", "YELLOW"];
const ACTIONS: readonly CardValue[] = [
  "SKIP",
  "REVERSE",
  "DRAW_TWO",
  "DRAW_THREE",
  "ALL_DRAW_ONE",
];

export const createDeck = (): Card[] => {
  const deck: Card[] = [];
  const add = (color: CardColor | null, value: CardValue, copy: number): void => {
    deck.push({
      id: `${color ?? "WILD"}-${value}-${copy}`,
      value,
      color,
    });
  };

  for (const color of COLORS) {
    add(color, 0, 0);
    for (let number = 1; number <= 9; number += 1) {
      add(color, number as CardValue, 0);
      add(color, number as CardValue, 1);
    }
    for (const action of ACTIONS) {
      add(color, action, 0);
      add(color, action, 1);
    }
  }

  for (let copy = 0; copy < 4; copy += 1) {
    add(null, "WILD", copy);
    add(null, "WILD_DRAW_FOUR", copy);
  }
  return deck;
};

export const shuffleDeck = (
  deck: readonly Card[],
  rng: RandomGenerator,
): Card[] => {
  const shuffled = [...deck];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(rng() * (index + 1));
    const selected = shuffled[index];
    const other = shuffled[randomIndex];
    if (selected !== undefined && other !== undefined) {
      shuffled[index] = other;
      shuffled[randomIndex] = selected;
    }
  }
  return shuffled;
};
