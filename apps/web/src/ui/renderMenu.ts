import type { Card } from "@uno/shared";
import { createCardElement } from "./cardDom.js";

export interface MenuCallbacks {
  onStartLocal: (botCount: 1 | 2 | 3, humanName: string) => void;
}

const decorativeCards: Card[] = [
  { id: "menu-red", value: 7, color: "RED" },
  { id: "menu-blue", value: "SKIP", color: "BLUE" },
  { id: "menu-green", value: 3, color: "GREEN" },
  { id: "menu-yellow", value: "REVERSE", color: "YELLOW" },
  { id: "menu-wild", value: "WILD", color: null },
  { id: "menu-red-2", value: "DRAW_TWO", color: "RED" },
];

export const renderMenu = (
  root: HTMLElement,
  callbacks: MenuCallbacks,
): void => {
  root.innerHTML = "";
  root.className = "menu";
  const panel = document.createElement("section");
  panel.className = "menu__panel";

  const fan = document.createElement("div");
  fan.className = "menu__fan";
  decorativeCards.forEach((card, index) => {
    const element = createCardElement(card, { decorative: true });
    element.style.setProperty(
      "--fan-angle",
      `${(index - 2.5) * 9}deg`,
    );
    fan.append(element);
  });

  const title = document.createElement("div");
  title.innerHTML = "<h1 class=\"menu__title\">UNO</h1><p class=\"menu__subtitle\">Variante de 124 cartas</p>";
  const actions = document.createElement("div");
  actions.className = "menu__actions";

  const makeButton = (text: string, handler: () => void): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "menu__button";
    button.textContent = text;
    button.addEventListener("click", handler);
    return button;
  };

  const showLocalDialog = (): void => {
    panel.innerHTML = "";
    const dialog = document.createElement("section");
    dialog.className = "menu__dialog";
    dialog.innerHTML = `
      <h2>Partida local</h2>
      <label class="menu__field">Nombre
        <input id="human-name" maxlength="16" value="Tú" />
      </label>
      <label class="menu__field">Bots
        <select id="bot-count">
          <option value="1">1 bot</option>
          <option value="2">2 bots</option>
          <option value="3">3 bots</option>
        </select>
      </label>
      <div class="menu__dialog-actions">
        <button type="button" class="menu__back" data-back>Volver</button>
        <button type="button" class="menu__button" data-start>Iniciar</button>
      </div>
    `;
    dialog.querySelector("[data-back]")?.addEventListener("click", () =>
      renderMenu(root, callbacks),
    );
    dialog.querySelector("[data-start]")?.addEventListener("click", () => {
      const name = (dialog.querySelector("#human-name") as HTMLInputElement).value.trim();
      const count = Number(
        (dialog.querySelector("#bot-count") as HTMLSelectElement).value,
      ) as 1 | 2 | 3;
      callbacks.onStartLocal(count, name || "Tú");
    });
    panel.append(dialog);
  };

  const showOnlineDialog = (): void => {
    panel.innerHTML = "";
    const dialog = document.createElement("section");
    dialog.className = "menu__dialog";
    dialog.innerHTML = `
      <h2>Multijugador</h2>
      <p>El cliente online se activará en la Etapa 4.</p>
      <button type="button" class="menu__back" data-back>Volver</button>
    `;
    dialog.querySelector("[data-back]")?.addEventListener("click", () =>
      renderMenu(root, callbacks),
    );
    panel.append(dialog);
  };

  const showHelp = (): void => {
    panel.innerHTML = "";
    const dialog = document.createElement("section");
    dialog.className = "menu__dialog";
    dialog.innerHTML = `
      <h2>Cómo se juega</h2>
      <div class="menu__help">
        <p>Juega una carta por color, número o símbolo. Los comodines permiten elegir un nuevo color.</p>
        <p>Arrastra una carta jugable hacia el pozo. Arrastra el mazo hacia tu mano para robar.</p>
        <p>Con 2 cartas pulsa <strong>UNO</strong> antes de descartar la penúltima. Si quedas con 1 carta sin cantarlo, otro jugador puede atraparte.</p>
        <p>La variante usa 124 cartas e incluye <strong>DRAW_THREE</strong> y <strong>ALL_DRAW_ONE</strong>.</p>
      </div>
      <button type="button" class="menu__back" data-back>Volver</button>
    `;
    dialog.querySelector("[data-back]")?.addEventListener("click", () =>
      renderMenu(root, callbacks),
    );
    panel.append(dialog);
  };

  actions.append(
    makeButton("Jugar", showLocalDialog),
    makeButton("Multijugador", showOnlineDialog),
    makeButton("Configuración", () => {
      const current = localStorage.getItem("uno-settings") ?? "base";
      const next = current === "base" ? "sonido" : "base";
      localStorage.setItem("uno-settings", next);
      alert(`Configuración guardada: ${next}`);
    }),
    makeButton("Ayuda", showHelp),
  );
  panel.append(fan, title, actions);
  root.append(panel);
};
