import type { Card } from "@uno/shared";
import type { OnlineGameClient } from "../client/wsClient.js";
import { createCardElement } from "./cardDom.js";

export interface OnlineStartParams {
  mode: "create" | "join";
  playerName: string;
  roomCode?: string;
}

export interface MenuCallbacks {
  onStartLocal: (botCount: 1 | 2 | 3, humanName: string) => void;
  onStartOnline: (params: OnlineStartParams) => Promise<OnlineGameClient>;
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
      <label class="menu__field">Nombre
        <input id="online-name" maxlength="16" value="Tú" />
      </label>
      <label class="menu__field">Código de sala
        <input id="online-code" maxlength="6" autocomplete="off" />
      </label>
      <p class="menu__status" data-status></p>
      <div class="menu__dialog-actions">
        <button type="button" class="menu__back" data-back>Volver</button>
        <button type="button" class="menu__button" data-create>Crear sala</button>
        <button type="button" class="menu__button" data-join>Unirse</button>
      </div>
    `;
    dialog.querySelector("[data-back]")?.addEventListener("click", () =>
      renderMenu(root, callbacks),
    );

    const status = dialog.querySelector<HTMLElement>("[data-status]");
    const nameInput = dialog.querySelector<HTMLInputElement>("#online-name");
    const codeInput = dialog.querySelector<HTMLInputElement>("#online-code");
    const start = (mode: "create" | "join"): void => {
      const playerName = nameInput?.value.trim() || "Tú";
      const roomCode = codeInput?.value.trim().toUpperCase();
      if (mode === "join" && roomCode?.length !== 6) {
        if (status !== null) status.textContent = "Ingresa un código de 6 caracteres.";
        return;
      }
      if (status !== null) status.textContent = "Conectando...";
      void callbacks
        .onStartOnline({
          mode,
          playerName,
          ...(roomCode === undefined ? {} : { roomCode }),
        })
        .then((client) => showLobby(client))
        .catch((error: unknown) => {
          if (status !== null) {
            status.textContent =
              error instanceof Error ? error.message : "No se pudo conectar.";
          }
        });
    };
    dialog.querySelector("[data-create]")?.addEventListener("click", () =>
      start("create"),
    );
    dialog.querySelector("[data-join]")?.addEventListener("click", () =>
      start("join"),
    );
    panel.append(dialog);
  };

  const showLobby = (client: OnlineGameClient): void => {
    const renderLobby = (lobby: import("@uno/shared").LobbyState): void => {
      panel.innerHTML = "";
      const section = document.createElement("section");
      section.className = "menu__dialog";
      section.innerHTML = `
        <h2>Sala ${lobby.roomCode}</h2>
        <p>Comparte el código con otros jugadores.</p>
        <div class="menu__players" data-player-list></div>
        <p class="menu__status" data-lobby-status></p>
        <div class="menu__dialog-actions">
          <button type="button" class="menu__back" data-back>Volver</button>
          <button type="button" class="menu__button" data-start>Iniciar partida</button>
        </div>
      `;
      const list = section.querySelector<HTMLElement>("[data-player-list]");
      for (const player of lobby.players) {
        const item = document.createElement("div");
        item.className = "menu__player";
        item.textContent = `${player.name}${player.isHost ? " · Anfitrión" : ""}`;
        list?.append(item);
      }
      const status = section.querySelector<HTMLElement>("[data-lobby-status]");
      const start = section.querySelector<HTMLButtonElement>("[data-start]");
      const isHost = lobby.hostPlayerId === client.selfId;
      if (start !== null) {
        start.disabled = !isHost || lobby.players.length < 2;
        start.addEventListener("click", () => client.startGame());
      }
      if (status !== null) {
        status.textContent =
          lobby.players.length < 2
            ? "Se requieren al menos 2 jugadores."
            : isHost
              ? "Listo para iniciar."
              : "Esperando al anfitrión...";
      }
      section.querySelector("[data-back]")?.addEventListener("click", () => {
        client.disconnect();
        renderMenu(root, callbacks);
      });
      panel.append(section);
    };
    client.onLobbyUpdate(renderLobby);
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
