import {
  applyAction,
  chooseBotAction,
  createGame,
  toPlayerView,
  type GameAction,
  type GameResult,
  type GameState,
  type PlayerView,
  type RandomGenerator,
} from "@uno/shared";

export interface LocalGameConfig {
  humanName?: string;
  botCount: 1 | 2 | 3;
  botThinkDelayMs?: number;
  rng?: RandomGenerator;
}

export type HumanGameAction =
  | { type: "PLAY_CARD"; cardId: string; chosenColor?: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "DRAW_CARD" }
  | { type: "PASS_TURN" }
  | { type: "CHOOSE_COLOR"; color: "RED" | "BLUE" | "GREEN" | "YELLOW" }
  | { type: "CALL_UNO" }
  | { type: "CATCH_UNO"; targetPlayerId: string };

export type ActionResult = GameResult;
export type Rng = RandomGenerator;

export class LocalGameRunner {
  private readonly humanId = "human";
  private readonly humanName: string;
  private readonly botCount: 1 | 2 | 3;
  private readonly botThinkDelayMs: number;
  private readonly rng: RandomGenerator;
  private readonly listeners = new Set<
    (view: PlayerView, lastAction?: GameAction) => void
  >();
  private state: GameState | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = true;

  constructor(config: LocalGameConfig) {
    this.humanName = config.humanName ?? "Tú";
    this.botCount = config.botCount;
    this.botThinkDelayMs = Math.max(0, config.botThinkDelayMs ?? 650);
    this.rng = config.rng ?? Math.random;
  }

  start(): PlayerView {
    this.cancelBotTimer();
    this.isDestroyed = false;
    const players = [
      { id: this.humanId, name: this.humanName },
      ...Array.from({ length: this.botCount }, (_, index) => ({
        id: `bot-${index + 1}`,
        name: `Bot ${index + 1}`,
        isBot: true,
      })),
    ];
    this.state = createGame({ players, rng: this.rng });
    this.scheduleBotTurn();
    return this.getCurrentView();
  }

  dispatchHumanAction(action: HumanGameAction): ActionResult {
    if (this.isDestroyed || this.state === null) {
      return {
        ok: false,
        error: {
          code: "INVALID_PHASE",
          message: "The local game runner is not active",
        },
      };
    }
    const fullAction = this.withHumanId(action);
    const result = applyAction(this.state, fullAction, this.rng);
    if (!result.ok) return result;
    this.state = result.state;
    this.notify(fullAction);
    this.scheduleBotTurn();
    return result;
  }

  subscribe(
    listener: (view: PlayerView, lastAction?: GameAction) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getCurrentView(): PlayerView {
    if (this.state === null) {
      throw new Error("The local game has not been started");
    }
    return toPlayerView(this.state, this.humanId);
  }

  destroy(): void {
    this.isDestroyed = true;
    this.cancelBotTimer();
  }

  private withHumanId(action: HumanGameAction): GameAction {
    switch (action.type) {
      case "PLAY_CARD":
        return {
          type: "PLAY_CARD",
          playerId: this.humanId,
          cardId: action.cardId,
          ...(action.chosenColor === undefined
            ? {}
            : { chosenColor: action.chosenColor }),
        };
      case "CATCH_UNO":
        return {
          type: "CATCH_UNO",
          accuserId: this.humanId,
          targetPlayerId: action.targetPlayerId,
        };
      case "DRAW_CARD":
      case "PASS_TURN":
      case "CALL_UNO":
        return { type: action.type, playerId: this.humanId };
      case "CHOOSE_COLOR":
        return {
          type: "CHOOSE_COLOR",
          playerId: this.humanId,
          color: action.color,
        };
    }
  }

  private scheduleBotTurn(): void {
    this.cancelBotTimer();
    if (
      this.isDestroyed ||
      this.state === null ||
      this.state.phase === "FINISHED"
    ) {
      return;
    }
    const current = this.state.players[this.state.currentPlayerIndex];
    if (current?.isBot !== true) return;
    this.botTimer = setTimeout(
      () => this.runBotStep(),
      this.botThinkDelayMs,
    );
  }

  private runBotStep(): void {
    this.botTimer = null;
    if (
      this.isDestroyed ||
      this.state === null ||
      this.state.phase === "FINISHED"
    ) {
      return;
    }
    const current = this.state.players[this.state.currentPlayerIndex];
    if (current?.isBot !== true) return;

    const botId = current.id;
    const action = chooseBotAction(toPlayerView(this.state, botId));
    const result = applyAction(this.state, action, this.rng);
    if (!result.ok) {
      throw new Error(
        `Bot action failed (${result.error.code}): ${result.error.message}`,
      );
    }
    this.state = result.state;
    this.notify(action);

    if (action.type === "PLAY_CARD") {
      const bot = this.state.players.find((player) => player.id === botId);
      if (bot?.hand.length === 1 && !bot.calledUno) {
        const unoResult = applyAction(
          this.state,
          { type: "CALL_UNO", playerId: botId },
          this.rng,
        );
        if (!unoResult.ok) {
          throw new Error(
            `Bot UNO call failed (${unoResult.error.code}): ${unoResult.error.message}`,
          );
        }
        this.state = unoResult.state;
        this.notify({ type: "CALL_UNO", playerId: botId });
      }
    }
    this.scheduleBotTurn();
  }

  private cancelBotTimer(): void {
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
  }

  private notify(lastAction: GameAction): void {
    const view = this.getCurrentView();
    for (const listener of this.listeners) {
      listener(view, lastAction);
    }
  }
}
