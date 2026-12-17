import { LocalGameRunner } from "./client/localRunner.js";
import { OnlineGameClient } from "./client/wsClient.js";
import {
  renderBoard,
  type BoardHandle,
  type BoardRunner,
} from "./ui/renderBoard.js";
import {
  renderMenu,
  type OnlineStartParams,
} from "./ui/renderMenu.js";
import "./styles/menu.css";
import "./styles/board.css";

const app = document.querySelector<HTMLElement>("#app");
if (app === null) throw new Error("Missing #app root");

let runner: BoardRunner | null = null;
let boardHandle: BoardHandle | null = null;

const parseApiError = async (response: Response): Promise<string> => {
  const body = await response.json() as { message?: unknown };
  return typeof body.message === "string"
    ? body.message
    : "La operación de sala falló";
};

const startOnline = async (
  params: OnlineStartParams,
): Promise<OnlineGameClient> => {
  const client = new OnlineGameClient();
  if (params.mode === "create") {
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerName: params.playerName }),
    });
    if (!response.ok) throw new Error(await parseApiError(response));
    const body = await response.json() as {
      roomCode?: unknown;
      sessionToken?: unknown;
      playerId?: unknown;
    };
    if (
      typeof body.roomCode !== "string" ||
      typeof body.sessionToken !== "string" ||
      typeof body.playerId !== "string"
    ) {
      throw new Error("Respuesta de creación de sala inválida");
    }
    await client.connect({
      roomCode: body.roomCode,
      playerName: params.playerName,
      sessionToken: body.sessionToken,
      playerId: body.playerId,
    });
  } else {
    const roomCode = params.roomCode ?? "";
    const response = await fetch(`/api/rooms/${roomCode}`);
    if (!response.ok) throw new Error(await parseApiError(response));
    await client.connect({
      roomCode,
      playerName: params.playerName,
    });
  }

  runner = client;
  client.subscribe(() => {
    if (boardHandle === null) {
      boardHandle = renderBoard(app, client, { onExit: showMenu });
    }
  });
  return client;
};

const showMenu = (): void => {
  boardHandle?.destroy();
  boardHandle = null;
  runner = null;
  renderMenu(app, {
    onStartLocal: (botCount, humanName) => {
      const localRunner = new LocalGameRunner({
        botCount,
        humanName,
        botThinkDelayMs: 650,
      });
      localRunner.start();
      runner = localRunner;
      boardHandle = renderBoard(app, localRunner, {
        onExit: showMenu,
      });
    },
    onStartOnline: startOnline,
  });
};

showMenu();
