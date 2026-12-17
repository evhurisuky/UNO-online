import {
  isCardPlayable,
  isWild,
  type PlayerView,
} from "@uno/shared";
import { type HumanGameAction } from "../client/localRunner.js";
import { createCardElement } from "./cardDom.js";
import { DragController } from "./dragController.js";

export interface BoardCallbacks {
  onExit: () => void;
}

export interface BoardHandle {
  destroy: () => void;
}

export interface BoardRunner {
  getCurrentView(): PlayerView;
  dispatchHumanAction(action: HumanGameAction): { ok: boolean };
  subscribe(
    listener: (view: PlayerView, lastAction?: import("@uno/shared").GameAction) => void,
  ): () => void;
  destroy(): void;
}

export const getWinnerName = (view: PlayerView): string => {
  if (view.winnerId === null) return "";
  if (view.winnerId === view.selfId) return "TÚ";
  return (
    view.opponents.find((opponent) => opponent.id === view.winnerId)?.name ??
    "Jugador"
  );
};

export const renderBoard = (
  root: HTMLElement,
  runner: BoardRunner,
  callbacks: BoardCallbacks,
): BoardHandle => {
  root.innerHTML = "";
  root.className = "board";
  let submitting = false;
  let unoPrepared = false;
  let pendingWild: string | null = null;
  let currentView = runner.getCurrentView();

  const dispatch = (action: HumanGameAction): boolean => {
    if (submitting) return false;
    submitting = true;
    const result = runner.dispatchHumanAction(action);
    if (!result.ok) {
      submitting = false;
      render();
      return false;
    }
    if (unoPrepared && action.type === "PLAY_CARD") {
      const unoResult = runner.dispatchHumanAction({ type: "CALL_UNO" });
      if (!unoResult.ok) {
        submitting = false;
        render();
        return false;
      }
      unoPrepared = false;
    }
    submitting = false;
    render();
    return true;
  };

  const showColorSelector = (cardId: string): void => {
    pendingWild = cardId;
    render();
  };

  const onCardDrop = (cardId: string): void => {
    if (submitting) return;
    const card = currentView.selfHand.find((item) => item.id === cardId);
    if (
      card === undefined ||
      !isCardPlayable(card, currentView.activeColor, currentView.topDiscard)
    ) {
      return;
    }
    if (isWild(card)) {
      showColorSelector(cardId);
      return;
    }
    dispatch({ type: "PLAY_CARD", cardId });
  };

  const onDrawDrop = (): void => {
    dispatch({ type: "DRAW_CARD" });
  };

  const dragController = new DragController({
    canInteract: () =>
      !submitting &&
      currentView.currentTurnPlayerId === currentView.selfId &&
      (currentView.phase === "AWAITING_ACTION" ||
        currentView.phase === "DRAWN_PLAYABLE_WINDOW"),
    onCardDrop,
    onDrawDrop,
  });

  const render = (): void => {
    currentView = runner.getCurrentView();
    root.innerHTML = "";
    const top = document.createElement("header");
    top.className = "board__top";
    const exit = document.createElement("button");
    exit.className = "board__exit";
    exit.type = "button";
    exit.textContent = "← Salir";
    exit.addEventListener("click", callbacks.onExit);

    const opponents = document.createElement("section");
    opponents.className = "opponents";
    for (const opponent of currentView.opponents) {
      const element = document.createElement("article");
      element.className = "opponent";
      if (opponent.id === currentView.currentTurnPlayerId) {
        element.classList.add("is-current");
      }
      const status =
        opponent.cardCount === 1
          ? opponent.calledUno
            ? "UNO"
            : "Vulnerable"
          : opponent.id === currentView.currentTurnPlayerId
            ? "Turno"
            : "";
      element.innerHTML = `
        <span class="opponent__name">${opponent.name}</span>
        <span class="opponent__count">${opponent.cardCount} cartas</span>
        <span class="opponent__status">${status}</span>
      `;
      opponents.append(element);
    }
    top.append(opponents);

    const table = document.createElement("section");
    table.className = "board__table";
    const stage = document.createElement("div");
    stage.className = "table__stage";
    const discardZone = document.createElement("div");
    discardZone.className = "pile-zone drop-target";
    discardZone.dataset.dropZone = "discard";
    discardZone.innerHTML = `<span class="pile-zone__label">Pozo</span>`;
    discardZone.append(createCardElement(currentView.topDiscard));
    const piles = document.createElement("div");
    piles.className = "table__piles";
    piles.append(discardZone);

    const direction = document.createElement("div");
    direction.className = "direction";
    direction.textContent =
      currentView.direction === 1
        ? "↻ Sentido Horario"
        : "↺ Sentido Antihorario";
    const activeColor = document.createElement("div");
    activeColor.className = "active-color";
    activeColor.dataset.color = currentView.activeColor;
    if (
      currentView.topDiscard.color === null &&
      currentView.phase !== "AWAITING_COLOR"
    ) {
      activeColor.classList.add("is-visible");
    }
    const indicators = document.createElement("div");
    indicators.className = "table__indicators";
    indicators.append(exit, direction, activeColor);

    const drawZone = document.createElement("div");
    drawZone.className = "pile-zone";
    drawZone.innerHTML = `<span class="pile-zone__label">Mazo · ${currentView.drawPileCount}</span>`;
    const drawPile = document.createElement("div");
    drawPile.className = "draw-pile";
    drawPile.dataset.dropZone = "draw";
    if (
      currentView.currentTurnPlayerId !== currentView.selfId ||
      currentView.phase !== "AWAITING_ACTION"
    ) {
      drawPile.classList.add("is-disabled");
    }
    drawZone.append(drawPile);
    piles.append(drawZone);

    const canAct =
      !submitting &&
      currentView.currentTurnPlayerId === currentView.selfId &&
      (currentView.phase === "AWAITING_ACTION" ||
        currentView.phase === "DRAWN_PLAYABLE_WINDOW");
    const catchable = currentView.opponents.find(
      (opponent) => opponent.cardCount === 1 && !opponent.calledUno,
    );
    const canPrepare =
      currentView.selfHand.length === 2 &&
      currentView.selfHand.some((card) =>
        isCardPlayable(card, currentView.activeColor, currentView.topDiscard),
      );
    const controls = document.createElement("div");
    controls.className = "board__controls";
    const pass = document.createElement("button");
    pass.type = "button";
    pass.className = "board__pass";
    pass.textContent = "PASAR";
    pass.disabled =
      !canAct || currentView.phase !== "DRAWN_PLAYABLE_WINDOW";
    pass.addEventListener("click", () =>
      dispatch({ type: "PASS_TURN" }),
    );
    const uno = document.createElement("button");
    uno.type = "button";
    uno.className = "board__uno";
    uno.textContent = "¡UNO!";
    uno.disabled = !(
      catchable !== undefined ||
      (canPrepare && currentView.currentTurnPlayerId === currentView.selfId)
    );
    if (unoPrepared || catchable !== undefined) uno.classList.add("is-ready");
    uno.addEventListener("click", () => {
      if (catchable !== undefined) {
        dispatch({
          type: "CATCH_UNO",
          targetPlayerId: catchable.id,
        });
      } else {
        unoPrepared = true;
        render();
      }
    });
    controls.append(pass, uno);

    stage.append(indicators, piles, controls);
    table.append(stage);

    const turn = document.createElement("div");
    turn.className = "table__turn";
    turn.textContent =
      currentView.currentTurnPlayerId === currentView.selfId
        ? "TURNO DE: TÚ"
        : `TURNO DE: ${currentView.opponents.find(
            (opponent) =>
              opponent.id === currentView.currentTurnPlayerId,
          )?.name ?? "Bot"}`;
    table.append(turn);

    if (pendingWild !== null || currentView.phase === "AWAITING_COLOR") {
      const selector = document.createElement("section");
      selector.className = "color-selector";
      selector.setAttribute("aria-label", "Elegir color");
      for (const color of ["RED", "BLUE", "GREEN", "YELLOW"] as const) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "color-choice";
        choice.dataset.color = color;
        choice.setAttribute("aria-label", color);
        choice.addEventListener("click", () => {
          if (pendingWild !== null) {
            const cardId = pendingWild;
            pendingWild = null;
            if (!dispatch({
              type: "PLAY_CARD",
              cardId,
              chosenColor: color,
            })) {
              pendingWild = cardId;
              render();
            }
          } else {
            dispatch({ type: "CHOOSE_COLOR", color });
          }
        });
        selector.append(choice);
      }
      table.append(selector);
    }

    const bottom = document.createElement("footer");
    bottom.className = "board__bottom";
    const self = document.createElement("div");
    self.className = "board__self";
    self.innerHTML = `<strong>TÚ</strong><br>${currentView.selfHand.length} cartas`;
    const hand = document.createElement("section");
    hand.className = "hand";
    hand.dataset.dropZone = "hand";
    for (const card of currentView.selfHand) {
      const playable =
        canAct &&
        isCardPlayable(card, currentView.activeColor, currentView.topDiscard);
      const element = createCardElement(card, { playable });
      dragController.attachCard(element, card.id);
      hand.append(element);
    }
    bottom.append(self, hand);
    root.append(top, table, bottom);
    dragController.attachDrawPile(drawPile);

    if (currentView.phase === "FINISHED" && currentView.winnerId !== null) {
      const winnerOverlay = document.createElement("section");
      winnerOverlay.className = "winner-overlay";
      winnerOverlay.setAttribute("role", "dialog");
      winnerOverlay.setAttribute("aria-modal", "true");
      winnerOverlay.setAttribute("aria-label", "Partida finalizada");
      const winnerCard = document.createElement("div");
      winnerCard.className = "winner-card";
      const eyebrow = document.createElement("span");
      eyebrow.className = "winner-card__eyebrow";
      eyebrow.textContent = "PARTIDA FINALIZADA";
      const title = document.createElement("h2");
      title.className = "winner-card__title";
      title.textContent = `¡${getWinnerName(currentView)} ganó!`;
      const detail = document.createElement("p");
      detail.textContent = "Se quedó con 0 cartas.";
      const backButton = document.createElement("button");
      backButton.type = "button";
      backButton.className = "winner-card__button";
      backButton.textContent = "Volver al menú";
      backButton.addEventListener("click", callbacks.onExit);
      winnerCard.append(eyebrow, title, detail, backButton);
      winnerOverlay.append(winnerCard);
      root.append(winnerOverlay);
    }
  };

  const unsubscribe = runner.subscribe((view, lastAction) => {
    currentView = view;
    submitting = false;
    if (lastAction?.type === "CALL_UNO") unoPrepared = false;
    render();
  });
  render();

  return {
    destroy: () => {
      unsubscribe();
      runner.destroy();
    },
  };
};
