import type { Card } from "@uno/shared";

export const cardLabel = (card: Card): string => {
  switch (card.value) {
    case "SKIP":
      return "⊘";
    case "REVERSE":
      return "↻";
    case "DRAW_TWO":
      return "+2";
    case "DRAW_THREE":
      return "+3";
    case "ALL_DRAW_ONE":
      return "ALL";
    case "WILD":
      return "W";
    case "WILD_DRAW_FOUR":
      return "+4";
    default:
      return String(card.value);
  }
};

export const createCardElement = (
  card: Card,
  options: { playable?: boolean; decorative?: boolean } = {},
): HTMLElement => {
  const element = document.createElement("article");
  element.className = "uno-card";
  element.dataset.cardId = card.id;
  element.dataset.color = card.color ?? "";
  element.dataset.wild = String(card.color === null);
  element.setAttribute("aria-label", `${card.color ?? "Comodín"} ${cardLabel(card)}`);
  if (options.playable === true) element.classList.add("is-playable");
  if (options.decorative !== true) {
    element.tabIndex = 0;
  }

  const label = cardLabel(card);
  const top = document.createElement("span");
  top.className = "uno-card__corner";
  top.textContent = label;
  const center = document.createElement("span");
  center.className = "uno-card__center";
  center.textContent = label;
  const bottom = document.createElement("span");
  bottom.className = "uno-card__corner";
  bottom.textContent = label;
  element.append(top, center, bottom);
  return element;
};
