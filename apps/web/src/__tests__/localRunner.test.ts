import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createGame,
  createSeededRng,
  isCardPlayable,
  isWild,
  type Card,
  type PlayerView,
} from "@uno/shared";
import {
  LocalGameRunner,
  type HumanGameAction,
} from "../client/localRunner.js";
import { getWinnerName } from "../ui/renderBoard.js";

const findHumanAction = (view: PlayerView): HumanGameAction => {
  if (view.phase === "AWAITING_COLOR") {
    return { type: "CHOOSE_COLOR", color: "RED" };
  }
  const playable = view.selfHand.find((card) =>
    isCardPlayable(card, view.activeColor, view.topDiscard),
  );
  if (playable !== undefined) {
    return {
      type: "PLAY_CARD",
      cardId: playable.id,
      ...(isWild(playable) ? { chosenColor: "RED" } : {}),
    };
  }
  return { type: "DRAW_CARD" };
};

const takeHumanTurn = (runner: LocalGameRunner): void => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (runner.getCurrentView().currentTurnPlayerId === "human") break;
    vi.advanceTimersByTime(650);
  }
  const view = runner.getCurrentView();
  const action = findHumanAction(view);
  const result = runner.dispatchHumanAction(action);
  expect(result.ok, result.ok ? "" : result.error.message).toBe(true);
  if (runner.getCurrentView().phase === "DRAWN_PLAYABLE_WINDOW") {
    const passResult = runner.dispatchHumanAction({ type: "PASS_TURN" });
    expect(passResult.ok).toBe(true);
  }
};

describe("LocalGameRunner", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("cancels pending bot timers when destroyed", () => {
    const runner = new LocalGameRunner({
      botCount: 1,
      botThinkDelayMs: 650,
      rng: () => 0.5,
    });
    runner.start();
    takeHumanTurn(runner);
    const listener = vi.fn();
    runner.subscribe(listener);
    runner.destroy();
    vi.advanceTimersByTime(2000);
    expect(listener).not.toHaveBeenCalled();
  });

  it("cancels pending bot timers when start resets the game", () => {
    const runner = new LocalGameRunner({
      botCount: 1,
      botThinkDelayMs: 650,
      rng: () => 0.5,
    });
    runner.start();
    takeHumanTurn(runner);
    const listener = vi.fn();
    runner.subscribe(listener);
    runner.start();
    vi.advanceTimersByTime(650);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the human turn open after drawing", () => {
    let seed = 1;
    for (; seed < 1000; seed += 1) {
      const state = createGame({
        players: [
          { id: "human", name: "Human" },
          { id: "bot-1", name: "Bot", isBot: true },
        ],
        rng: createSeededRng(seed),
      });
      const current = state.players[state.currentPlayerIndex];
      const top = state.discardPile[state.discardPile.length - 1];
      if (
        current?.id === "human" &&
        state.phase === "AWAITING_ACTION" &&
        top !== undefined &&
        !current.hand.some((card) =>
          isCardPlayable(card, state.activeColor, top),
        )
      ) {
        break;
      }
    }
    expect(seed).toBeLessThan(1000);

    const runner = new LocalGameRunner({
      botCount: 1,
      botThinkDelayMs: 650,
      rng: createSeededRng(seed),
    });
    runner.start();

    const view = runner.getCurrentView();
    expect(view.currentTurnPlayerId).toBe("human");
    const result = runner.dispatchHumanAction({ type: "DRAW_CARD" });
    expect(result.ok).toBe(true);
    const drawnView = runner.getCurrentView();
    expect(drawnView.phase).toBe("DRAWN_PLAYABLE_WINDOW");
    expect(drawnView.currentTurnPlayerId).toBe("human");
    expect(drawnView.selfHand.length).toBe(view.selfHand.length + 1);
  });

  it("continues bot turns after ALL_DRAW_ONE", () => {
    const runner = new LocalGameRunner({
      botCount: 1,
      botThinkDelayMs: 650,
      rng: createSeededRng(1),
    });
    runner.start();
    let seed = 1;
    for (; seed < 1000; seed += 1) {
      const state = createGame({
        players: [
          { id: "human", name: "Human" },
          { id: "bot-1", name: "Bot", isBot: true },
        ],
        rng: createSeededRng(seed),
      });
      const current = state.players[state.currentPlayerIndex];
      const top = state.discardPile[state.discardPile.length - 1];
      const allDraw = current?.hand.find(
        (card) =>
          card.value === "ALL_DRAW_ONE" &&
          (card.color === state.activeColor ||
            card.value === top?.value),
      );
      if (current?.id === "human" && allDraw !== undefined) {
        break;
      }
    }
    expect(seed).toBeLessThan(1000);

    const seededRunner = new LocalGameRunner({
      botCount: 1,
      botThinkDelayMs: 650,
      rng: createSeededRng(seed),
    });
    seededRunner.start();
    const view = seededRunner.getCurrentView();
    const allDraw = view.selfHand.find(
      (card) =>
        card.value === "ALL_DRAW_ONE" &&
        (card.color === view.activeColor ||
          card.value === view.topDiscard.value),
    );
    expect(allDraw).toBeDefined();
    const playResult = seededRunner.dispatchHumanAction({
      type: "PLAY_CARD",
      cardId: allDraw!.id,
    });
    expect(playResult.ok).toBe(true);
    vi.advanceTimersByTime(650);
    expect(seededRunner.getCurrentView().currentTurnPlayerId).toBe("human");
  });

  it("resolves the winner name for the human and opponents", () => {
    const baseView: PlayerView = {
      selfId: "human",
      selfHand: [],
      selfCalledUno: false,
      opponents: [{
        id: "bot-1",
        name: "Bot 1",
        cardCount: 0,
        calledUno: false,
        isBot: true,
      }],
      currentTurnPlayerId: "bot-1",
      direction: 1,
      activeColor: "RED",
      topDiscard: { id: "top", value: 5, color: "RED" },
      drawPileCount: 0,
      phase: "FINISHED",
      winnerId: "human",
    };
    expect(getWinnerName(baseView)).toBe("TÚ");
    expect(getWinnerName({
      ...baseView,
      winnerId: "bot-1",
    })).toBe("Bot 1");
  });
});
