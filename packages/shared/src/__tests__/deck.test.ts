import { describe, expect, it } from "vitest";
import { createDeck, createGame, createSeededRng, shuffleDeck } from "../index.js";

describe("deck", () => {
  it("creates exactly 124 cards with the required composition", () => {
    const deck = createDeck();
    expect(deck).toHaveLength(124);
    expect(deck.filter((card) => card.color === null)).toHaveLength(8);
    expect(deck.filter((card) => card.value === "WILD")).toHaveLength(4);
    expect(deck.filter((card) => card.value === "WILD_DRAW_FOUR")).toHaveLength(4);
    for (const color of ["RED", "BLUE", "GREEN", "YELLOW"] as const) {
      const cards = deck.filter((card) => card.color === color);
      expect(cards).toHaveLength(29);
      expect(cards.filter((card) => card.value === 0)).toHaveLength(1);
      for (let number = 1; number <= 9; number += 1) {
        expect(cards.filter((card) => card.value === number)).toHaveLength(2);
      }
      for (const action of ["SKIP", "REVERSE", "DRAW_TWO", "DRAW_THREE", "ALL_DRAW_ONE"] as const) {
        expect(cards.filter((card) => card.value === action)).toHaveLength(2);
      }
    }
  });

  it("deals seven cards and leaves a valid initial discard", () => {
    const state = createGame({
      players: [
        { id: "p1", name: "One" },
        { id: "p2", name: "Two" },
      ],
      rng: createSeededRng(42),
    });
    expect(state.players.every((player) => player.hand.length === 7)).toBe(true);
    expect(state.discardPile).toHaveLength(1);
    expect(state.discardPile[0]?.value).not.toBe("WILD_DRAW_FOUR");
  });

  it("shuffles deterministically", () => {
    const deck = createDeck();
    expect(shuffleDeck(deck, createSeededRng(7))).toEqual(
      shuffleDeck(deck, createSeededRng(7)),
    );
  });
});
