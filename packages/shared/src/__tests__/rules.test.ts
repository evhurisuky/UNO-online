import { describe, expect, it } from "vitest";
import {
  applyAction,
  canPlayCard,
  createGame,
  createSeededRng,
  isClientMessage,
  toPlayerView,
  type Card,
  type GameState,
} from "../index.js";

const rng = () => 0.25;

const makeState = (): GameState =>
  createGame({
    players: [
      { id: "p1", name: "One" },
      { id: "p2", name: "Two" },
      { id: "p3", name: "Three" },
    ],
    rng,
  });

const setTestState = (state: GameState): void => {
  state.drawPile = [];
  state.discardPile = [{ id: "top", value: "RED" as never, color: "RED" }];
  state.activeColor = "RED";
  state.currentPlayerIndex = 0;
  state.phase = "AWAITING_ACTION";
  state.players[0]!.hand = [
    { id: "play", value: "RED" as never, color: "RED" },
    { id: "filler", value: 9, color: "BLUE" },
  ];
  state.players[1]!.hand = [{ id: "p2", value: 2, color: "BLUE" }];
  state.players[2]!.hand = [{ id: "p3", value: 3, color: "GREEN" }];
};

describe("rules", () => {
  it("validates color and value matches and wild cards", () => {
    const top: Card = { id: "top", value: 7, color: "RED" };
    expect(canPlayCard({ id: "a", value: 7, color: "BLUE" }, "RED", top)).toBe(true);
    expect(canPlayCard({ id: "b", value: 8, color: "RED" }, "RED", top)).toBe(true);
    expect(canPlayCard({ id: "c", value: 8, color: "BLUE" }, "RED", top)).toBe(false);
    expect(canPlayCard({ id: "d", value: "WILD", color: null }, "RED", top, "BLUE")).toBe(true);
  });

  it("plays a card and advances the turn", () => {
    const state = makeState();
    setTestState(state);
    const result = applyAction(state, { type: "PLAY_CARD", playerId: "p1", cardId: "play" }, rng);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(state.currentPlayerIndex).toBe(0);
  });

  it("draws a playable card and permits immediate play", () => {
    const state = makeState();
    setTestState(state);
    state.drawPile = [{ id: "drawn", value: 5, color: "RED" }];
    state.players[0]!.hand = [];
    const result = applyAction(state, { type: "DRAW_CARD", playerId: "p1" }, rng);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.phase).toBe("DRAWN_PLAYABLE_WINDOW");
    expect(result.state.drawnCardId).toBe("drawn");
  });

  it("keeps the turn open after drawing and permits playing another card", () => {
    const state = makeState();
    setTestState(state);
    state.drawPile = [{ id: "drawn", value: 8, color: "GREEN" }];
    state.players[0]!.hand = [
      { id: "existing", value: 5, color: "RED" },
    ];

    const drawResult = applyAction(
      state,
      { type: "DRAW_CARD", playerId: "p1" },
      rng,
    );
    expect(drawResult.ok).toBe(true);
    if (!drawResult.ok) throw new Error(drawResult.error.message);
    expect(drawResult.state.phase).toBe("DRAWN_PLAYABLE_WINDOW");
    expect(drawResult.state.currentPlayerIndex).toBe(0);

    const playResult = applyAction(
      drawResult.state,
      { type: "PLAY_CARD", playerId: "p1", cardId: "existing" },
      rng,
    );
    expect(playResult.ok).toBe(true);
    if (!playResult.ok) throw new Error(playResult.error.message);
    expect(playResult.state.currentPlayerIndex).toBe(1);
  });

  it("advances to the bot after ALL_DRAW_ONE", () => {
    const state = makeState();
    setTestState(state);
    state.players[0]!.hand = [
      { id: "all", value: "ALL_DRAW_ONE", color: "RED" },
      { id: "all-filler", value: 9, color: "BLUE" },
    ];
    state.drawPile = [
      { id: "draw-p2", value: 2, color: "BLUE" },
      { id: "draw-p3", value: 3, color: "GREEN" },
    ];

    const result = applyAction(
      state,
      { type: "PLAY_CARD", playerId: "p1", cardId: "all" },
      rng,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.players[1]!.hand).toHaveLength(2);
    expect(result.state.players[2]!.hand).toHaveLength(2);
    expect(result.state.phase).toBe("AWAITING_ACTION");
  });

  it("applies a two-player reverse as a skip", () => {
    const state = createGame({
      players: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }],
      rng,
    });
    state.discardPile = [{ id: "top", value: "REVERSE", color: "RED" }];
    state.activeColor = "RED";
    state.players[0]!.hand = [{ id: "reverse", value: "REVERSE", color: "RED" }];
    state.players[1]!.hand = [{ id: "p2", value: 2, color: "BLUE" }];
    state.currentPlayerIndex = 0;
    const result = applyAction(state, { type: "PLAY_CARD", playerId: "p1", cardId: "reverse" }, rng);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.currentPlayerIndex).toBe(0);
  });

  it("catches a missed UNO and applies the two-card penalty", () => {
    const state = makeState();
    setTestState(state);
    state.players[0]!.hand = [
      { id: "a", value: 5, color: "RED" },
      { id: "b", value: 6, color: "BLUE" },
    ];
    state.drawPile = [
      { id: "penalty-1", value: 1, color: "BLUE" },
      { id: "penalty-2", value: 2, color: "GREEN" },
    ];
    const result = applyAction(state, { type: "PLAY_CARD", playerId: "p1", cardId: "a" }, rng);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.catchableUnoPlayerId).toBe("p1");
    const catchResult = applyAction(result.state, {
      type: "CATCH_UNO",
      accuserId: "p2",
      targetPlayerId: "p1",
    }, rng);
    expect(catchResult.ok).toBe(true);
    if (!catchResult.ok) throw new Error(catchResult.error.message);
    expect(catchResult.state.players[0]!.hand).toHaveLength(3);
  });

  it("hides rival hands in player views", () => {
    const state = makeState();
    const view = toPlayerView(state, "p1");
    expect(view.selfHand).toEqual(state.players[0]!.hand);
    expect(view.opponents[0]?.cardCount).toBe(state.players[1]!.hand.length);
    expect("hand" in view.opponents[0]!).toBe(false);
  });

  it("validates client messages strictly", () => {
    expect(isClientMessage({ type: "CHOOSE_COLOR", color: "BLUE" })).toBe(true);
    expect(isClientMessage({ type: "PLAY_CARD", cardId: "x", chosenColor: "PURPLE" })).toBe(false);
    expect(isClientMessage({ type: "JOIN_ROOM", roomCode: "ABC", playerName: "A" })).toBe(true);
    expect(isClientMessage({ type: "PING", extra: true })).toBe(true);
  });
});
