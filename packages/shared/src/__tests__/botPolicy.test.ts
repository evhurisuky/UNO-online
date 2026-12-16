import { describe, expect, it } from "vitest";
import {
  applyAction,
  chooseBotAction,
  chooseMostFrequentColor,
  createGame,
  createSeededRng,
  toPlayerView,
  type Card,
  type GameAction,
  type GameState,
  type PlayerView,
} from "../index.js";

const rng = createSeededRng(123);

const makeView = (
  overrides: Partial<PlayerView> = {},
): PlayerView => ({
  selfId: "bot",
  selfHand: [],
  selfCalledUno: false,
  opponents: [],
  currentTurnPlayerId: "bot",
  direction: 1,
  activeColor: "RED",
  topDiscard: { id: "top", value: 5, color: "RED" },
  drawPileCount: 50,
  phase: "AWAITING_ACTION",
  winnerId: null,
  ...overrides,
});

describe("botPolicy", () => {
  it("chooses the majority color with deterministic ties", () => {
    const hand: Card[] = [
      { id: "r1", value: 1, color: "RED" },
      { id: "r2", value: 2, color: "RED" },
      { id: "b1", value: 3, color: "BLUE" },
      { id: "w", value: "WILD", color: null },
    ];
    expect(chooseMostFrequentColor(hand)).toBe("RED");
    expect(
      chooseMostFrequentColor([
        { id: "b", value: 2, color: "BLUE" },
        { id: "g", value: 3, color: "GREEN" },
      ]),
    ).toBe("BLUE");
    expect(chooseMostFrequentColor([
      { id: "w", value: "WILD", color: null },
    ])).toBe("RED");
  });

  it("draws when no card is playable", () => {
    const action = chooseBotAction(makeView({
      selfHand: [{ id: "green", value: 9, color: "GREEN" }],
    }));
    expect(action).toEqual({ type: "DRAW_CARD", playerId: "bot" });
  });

  it("prefers a normal card over a wild and chooses a valid color", () => {
    const action = chooseBotAction(makeView({
      selfHand: [
        { id: "wild", value: "WILD", color: null },
        { id: "red", value: 5, color: "RED" },
      ],
    }));
    expect(action).toEqual({
      type: "PLAY_CARD",
      playerId: "bot",
      cardId: "red",
    });

    const wildAction = chooseBotAction(makeView({
      selfHand: [
        { id: "wild", value: "WILD", color: null },
        { id: "green", value: 2, color: "GREEN" },
        { id: "blue", value: 3, color: "BLUE" },
      ],
      topDiscard: { id: "top", value: 5, color: "RED" },
    }));
    expect(wildAction).toEqual({
      type: "PLAY_CARD",
      playerId: "bot",
      cardId: "wild",
      chosenColor: "BLUE",
    });
  });

  it("resolves awaiting color and drawn playable phases", () => {
    expect(chooseBotAction(makeView({
      phase: "AWAITING_COLOR",
      selfHand: [
        { id: "b1", value: 2, color: "BLUE" },
        { id: "b2", value: 3, color: "BLUE" },
        { id: "r", value: 4, color: "RED" },
      ],
    }))).toEqual({
      type: "CHOOSE_COLOR",
      playerId: "bot",
      color: "BLUE",
    });

    expect(chooseBotAction(makeView({
      phase: "DRAWN_PLAYABLE_WINDOW",
      selfHand: [
        { id: "existing", value: 8, color: "GREEN" },
        { id: "drawn", value: "WILD", color: null },
      ],
    }))).toEqual({
      type: "PLAY_CARD",
      playerId: "bot",
      cardId: "drawn",
      chosenColor: "GREEN",
    });
  });

  it("catches an opponent with one uncaught card", () => {
    const action = chooseBotAction(makeView({
      catchableUnoPlayerId: "rival",
      opponents: [{
        id: "rival",
        name: "Rival",
        cardCount: 1,
        calledUno: false,
      }],
    }));
    expect(action).toEqual({
      type: "CATCH_UNO",
      accuserId: "bot",
      targetPlayerId: "rival",
    });
  });

  it("finishes complete simulated games without invalid actions", () => {
    for (const playerCount of [2, 3, 4]) {
      let state = createGame({
        players: Array.from({ length: playerCount }, (_, index) => ({
          id: `p${index + 1}`,
          name: `Player ${index + 1}`,
          isBot: true,
        })),
        rng,
      });
      let steps = 0;
      while (state.phase !== "FINISHED" && steps < 5000) {
        const current = state.players[state.currentPlayerIndex];
        if (current === undefined) throw new Error("Missing current player");
        const action = chooseBotAction(toPlayerView(state, current.id));
        const result = applyAction(state, action, rng);
        if (!result.ok) {
          throw new Error(
            `Invalid ${action.type} action (${result.error.code}): ${result.error.message}`,
          );
        }
        state = result.state;
        if (action.type === "PLAY_CARD") {
          const bot = state.players.find((player) => player.id === current.id);
          if (bot?.hand.length === 1 && !bot.calledUno) {
            const unoResult = applyAction(
              state,
              { type: "CALL_UNO", playerId: current.id },
              rng,
            );
            if (!unoResult.ok) {
              throw new Error(
                `Invalid UNO action (${unoResult.error.code}): ${unoResult.error.message}`,
              );
            }
            state = unoResult.state;
          }
        }
        steps += 1;
      }
      expect(state.phase).toBe("FINISHED");
      expect(state.winnerId).not.toBeNull();
      expect(steps).toBeLessThan(5000);
    }
  });
});
