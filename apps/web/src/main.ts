import { LocalGameRunner } from "./client/localRunner.js";
import { renderBoard, type BoardHandle } from "./ui/renderBoard.js";
import { renderMenu } from "./ui/renderMenu.js";
import "./styles/menu.css";
import "./styles/board.css";

const app = document.querySelector<HTMLElement>("#app");
if (app === null) throw new Error("Missing #app root");

let runner: LocalGameRunner | null = null;
let boardHandle: BoardHandle | null = null;

const showMenu = (): void => {
  boardHandle?.destroy();
  boardHandle = null;
  runner = null;
  renderMenu(app, {
    onStartLocal: (botCount, humanName) => {
      runner = new LocalGameRunner({
        botCount,
        humanName,
        botThinkDelayMs: 650,
      });
      runner.start();
      boardHandle = renderBoard(app, runner, {
        onExit: showMenu,
      });
    },
  });
};

showMenu();
