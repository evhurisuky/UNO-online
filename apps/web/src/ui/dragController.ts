export interface DragControllerOptions {
  canInteract: () => boolean;
  onCardDrop: (cardId: string, target: "discard") => void;
  onDrawDrop: () => void;
}

export class DragController {
  private activePointerId: number | null = null;
  private dragElement: HTMLElement | null = null;
  private source: HTMLElement | null = null;
  private cardId: string | null = null;
  private startX = 0;
  private startY = 0;
  private pointerOffsetX = 0;
  private pointerOffsetY = 0;
  private moved = false;

  constructor(private readonly options: DragControllerOptions) {}

  attachCard(element: HTMLElement, cardId: string): void {
    element.addEventListener("pointerdown", (event) =>
      this.start(event, element, cardId),
    );
  }

  attachDrawPile(element: HTMLElement): void {
    element.addEventListener("pointerdown", (event) =>
      this.start(event, element, null),
    );
  }

  private start(
    event: PointerEvent,
    source: HTMLElement,
    cardId: string | null,
  ): void {
    if (
      this.activePointerId !== null ||
      !this.options.canInteract() ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    this.activePointerId = event.pointerId;
    this.source = source;
    this.cardId = cardId;
    this.startX = event.clientX;
    this.startY = event.clientY;
    const bounds = source.getBoundingClientRect();
    this.pointerOffsetX = event.clientX - bounds.left;
    this.pointerOffsetY = event.clientY - bounds.top;
    this.moved = false;
    source.setPointerCapture(event.pointerId);
    source.addEventListener("pointermove", this.onMove);
    source.addEventListener("pointerup", this.onUp);
    source.addEventListener("pointercancel", this.onCancel);
  }

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId || this.source === null) return;
    const dx = event.clientX - this.startX;
    const dy = event.clientY - this.startY;
    if (Math.hypot(dx, dy) < 8 && !this.moved) return;
    this.moved = true;
    if (this.dragElement === null) {
      this.dragElement = this.source.cloneNode(true) as HTMLElement;
      this.dragElement.classList.add("is-dragging");
      this.dragElement.style.left = `${this.startX - this.pointerOffsetX}px`;
      this.dragElement.style.top = `${this.startY - this.pointerOffsetY}px`;
      document.body.append(this.dragElement);
    }
    this.dragElement.style.left = `${event.clientX - this.pointerOffsetX}px`;
    this.dragElement.style.top = `${event.clientY - this.pointerOffsetY}px`;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    document.querySelector(".drop-target")?.classList.toggle(
      "is-over",
      target?.closest(".drop-target") !== null,
    );
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const targetType = target?.closest("[data-drop-zone]")?.getAttribute(
      "data-drop-zone",
    );
    const cardId = this.cardId;
    const shouldDrop = this.moved &&
      ((cardId !== null && targetType === "discard") ||
        (cardId === null && targetType === "hand"));
    const quickCard = !this.moved && cardId !== null;
    this.cleanup();
    if (!this.options.canInteract()) return;
    if (quickCard && cardId !== null) {
      this.options.onCardDrop(cardId, "discard");
    } else if (shouldDrop && cardId !== null) {
      this.options.onCardDrop(cardId, "discard");
    } else if (shouldDrop && cardId === null) {
      this.options.onDrawDrop();
    }
  };

  private readonly onCancel = (): void => {
    this.cleanup();
  };

  private cleanup(): void {
    if (this.source !== null && this.activePointerId !== null) {
      this.source.removeEventListener("pointermove", this.onMove);
      this.source.removeEventListener("pointerup", this.onUp);
      this.source.removeEventListener("pointercancel", this.onCancel);
    }
    this.dragElement?.remove();
    this.dragElement = null;
    this.source = null;
    this.cardId = null;
    this.activePointerId = null;
    document.querySelector(".drop-target")?.classList.remove("is-over");
  }
}
