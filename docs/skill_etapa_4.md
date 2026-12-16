# Skill — Etapa 4: Backend en Tiempo Real (`apps/worker` + Cliente WS en `apps/web`)

## 1. Propósito de la Etapa

Implementar el **backend multijugador online en tiempo real** de **UNO-online** utilizando **Cloudflare Workers**, **Durable Objects** y **WebSockets hibernables** en `apps/worker`, junto con el cliente WebSocket (`wsClient.ts`) en `apps/web` para conectar la opción **"Multijugador"** del Menú Principal (Etapa 3) con el motor de reglas puro de `packages/shared` (Etapa 1).

> **Restricción crítica (Cloudflare Free Tier):**
> * Todo el backend debe operar estrictamente dentro de los límites de la capa gratuita (**Free Tier**) de Cloudflare.
> * Se deben usar **WebSockets hibernables** (`ctx.acceptWebSocket`), **Durable Object Alarms** (`ctx.storage.setAlarm`) en lugar de `setTimeout` en memoria, y minimizar las operaciones de lectura/escritura en almacenamiento persistente (`ctx.storage.sql`), manteniendo el estado activo de la partida en memoria dentro de cada sala (`GameRoomDO`).
> * En modo online **no participan bots** (solo jugadores humanos reales, de **2 a 9 jugadores** por sala), y el servidor jamás envía las cartas de un jugador a sus rivales (`toPlayerView`).

---

## 2. Alcance de Archivos

```text
apps/worker/
├── package.json
├── tsconfig.json
├── wrangler.jsonc              # Configuración del Worker, binding GameRoomDO y migración SQLite
├── src/
│   ├── index.ts                # Router HTTP (crear sala, validar sala, upgrade a WebSocket y servir assets)
│   └── GameRoomDO.ts           # Durable Object autoritativo de cada sala multijugador
└── test/
    └── gameRoom.test.ts        # Pruebas de integración con @cloudflare/vitest-plugin

apps/web/
└── src/
    └── client/
        └── wsClient.ts         # Cliente WebSocket tipado con reconexión y misma interfaz reactiva que LocalGameRunner
```

---

## 3. Configuración de Wrangler (`apps/worker/wrangler.jsonc`)

1. **Binding del Durable Object:**
   * `name`: `"GAME_ROOMS"`
   * `class_name`: `"GameRoomDO"`
2. **Migración SQLite (requerida para Durable Objects en Free Tier):**
   * Configurar `migrations` con `tag: "v1"` y `new_sqlite_classes: ["GameRoomDO"]`.
3. **Compatibilidad:**
   * `compatibility_date` actualizada y `compatibility_flags: ["nodejs_compat"]` si es necesario.
4. **Enrutamiento y CORS / Assets:**
   * En desarrollo local, `vite` hace proxy de `/api/*` y `/ws/*` hacia `wrangler dev` (`localhost:8787`).
   * En producción, el Worker sirve los archivos estáticos compilados de `apps/web/dist` (mediante `[assets]` en `wrangler.jsonc`) y maneja las rutas `/api/*` y `/ws/*` en el mismo dominio, eliminando problemas de CORS y latencia extra.

---

## 4. Diseño del Enrutador HTTP (`apps/worker/src/index.ts`)

### A. Generación y Normalización de Códigos de Sala
* Códigos cortos alfanuméricos de **6 caracteres** en mayúsculas sin caracteres ambiguos (ej. sin `0/O`, `1/I/L`: alfabeto `ABCDEFGHJKMNPQRSTUVWXYZ23456789`).
* El ID del Durable Object se deriva determinísticamente con `env.GAME_ROOMS.idFromName(roomCode)`.

### B. Endpoints HTTP Requeridos

1. **`POST /api/rooms` (Crear Sala):**
   * Genera un `roomCode` único (verificando mediante petición interna al DO que la sala no esté ya activa; reintenta si hay colisión).
   * Inicializa la sala en el DO (`POST https://room/init`) asignando un `hostId` y `hostToken` de sesión, y programa una alarma de expiración inicial (ej. 15 minutos si nadie inicia partida).
   * Devuelve `201 Created` con `{ roomCode, playerId, sessionToken }`.

2. **`GET /api/rooms/:code` (Validar Sala antes de unirse):**
   * Normaliza `:code` a mayúsculas y verifica formato válido (6 caracteres).
   * Consulta el estado público de lobby del DO (`GET https://room/status`).
   * Si la sala no existe, ya está llena (`9/9` jugadores) o la partida ya inició (`status === "PLAYING"`), devuelve el error HTTP correspondiente (`404` / `409`) con mensaje claro en español para mostrar en la pantalla "Multijugador".

3. **`GET /ws/:code` (Conexión WebSocket a la Sala):**
   * Verifica cabecera `Upgrade: websocket` (`426 Upgrade Required` si falta).
   * Valida formato de `:code` y reenvía la solicitud HTTP original directamente al stub `env.GAME_ROOMS.get(id).fetch(request)` para que `GameRoomDO` acepte el socket hibernable.

---

## 5. Diseño del Durable Object (`apps/worker/src/GameRoomDO.ts`)

### A. Estado en Memoria vs. Persistencia Mínima (Free Tier)
* **En memoria (`private` fields de `GameRoomDO`):**
  * `roomCode: string`
  * `status: "LOBBY" | "PLAYING" | "FINISHED"`
  * `hostPlayerId: string | null`
  * `players: Map<string, RoomPlayerMeta>` (`id`, `name`, `sessionToken`, `connected`, `seatIndex`, `disconnectedAt?`)
  * `gameState: GameState | null` (instancia del motor puro de `packages/shared`)
* **En almacenamiento SQLite (`ctx.storage.sql`):**
  * Guardar un snapshot compacto únicamente en hitos clave:
    1. Creación de sala (`init`).
    2. Inicio de partida (`START_GAME`).
    3. Expulsión por desconexión permanente o finalización de partida (`FINISHED`).
  * Si el Durable Object despierta tras hibernación y sus campos en memoria están vacíos, reconstruye `roomCode`, `status`, `players` y `gameState` desde SQLite en `ctx.blockConcurrencyWhile(...)` dentro del `constructor`.

### B. Ciclo de Vida de WebSockets Hibernables
1. **Aceptación (`fetch` con `Upgrade: websocket`):**
   * Crea el `WebSocketPair` (`[client, server]`).
   * Extrae `playerName` y opcionalmente `playerId` / `sessionToken` (para reconexión) de los query params o primer mensaje `JOIN_ROOM`.
   * Llama a `this.ctx.acceptWebSocket(server, [playerId])` asociando la etiqueta (`tag`) con el `playerId`.
   * Devuelve `new Response(null, { status: 101, webSocket: client })`.

2. **Recepción de Mensajes (`async webSocketMessage(ws, message)`):**
   * Parsea `JSON.parse` de forma segura (`try/catch`) y valida con `isClientMessage(payload)` de `@uno/shared` (que incluye `CHOOSE_COLOR` y `chosenColor?` en `PLAY_CARD`). Si es inválido, responde con `ACTION_ERROR` sin mutar estado.
   * Identifica al remitente mediante `this.ctx.getTags(ws)[0]` (`playerId`), **nunca** confiando ciegamente en un `playerId` enviado dentro del JSON.
   * Maneja cada tipo de mensaje:
     * **`JOIN_ROOM`:** Registra al jugador en el lobby (máximo 9 jugadores, mínimo 2 para iniciar) o reconecta su sesión existente (limpiando `disconnectedAt`); difunde el estado del lobby o envía `STATE_UPDATE` actualizado si la partida está en curso.
     * **`START_GAME`:** Solo permitido al `hostPlayerId` cuando hay entre `2` y `9` jugadores conectados en `LOBBY`. Crea `this.gameState = createGame(...)`, cambia `status = "PLAYING"`, persiste hito en SQLite y envía a **cada socket su propia vista filtrada** `toPlayerView(this.gameState, targetPlayerId)`.
     * **`PLAY_CARD` / `DRAW_CARD` / `PASS_TURN` / `CHOOSE_COLOR` / `CALL_UNO` / `CATCH_UNO`:**
       * Construye la `GameAction` inyectando el `playerId` autenticado del socket (`CHOOSE_COLOR` resuelve la fase `AWAITING_COLOR`, por ejemplo cuando la carta inicial es `WILD`, y `PLAY_CARD` recibe `chosenColor` directamente al jugar comodines).
       * Ejecuta `applyAction(this.gameState, action)`.
       * Si falla (`!result.ok`), envía `ACTION_ERROR` **únicamente** al socket que intentó la jugada inválida.
       * Si tiene éxito, actualiza `this.gameState`; si `phase === "FINISHED"`, marca `status = "FINISHED"`, persiste el resultado y programa alarma de limpieza; envía a **cada jugador conectado su `PlayerView` individual** (`STATE_UPDATE`).
     * **`PING`:** Responde `PONG` ligero para mantener latencia medida en cliente si es necesario.

3. **Desconexiones y Política de Expulsión (`async webSocketClose(ws)` y `async webSocketError(ws)`):**
   * Marca `connected = false` y registra `disconnectedAt = Date.now()` en `RoomPlayerMeta` para el `playerId` del socket.
   * **Si la sala está en `LOBBY`:** Libera el asiento inmediatamente (transfiriendo `hostPlayerId` si salió el anfitrión) y notifica al lobby.
   * **Si la sala está en `PLAYING`:**
     * Notifica `PLAYER_DISCONNECTED` (indicando el `playerId` y el tiempo de gracia de `60s`) a los demás jugadores conectados, manteniendo el asiento reservado durante una ventana de gracia de **60 segundos** gestionada vía `ctx.storage.setAlarm(...)` (sin `setTimeout`).
     * **Protocolo de Expulsión al expirar la alarma sin reconexión:**
       1. **Remoción del jugador:** Se elimina al jugador desconectado tanto de `this.players` (invalidando su `sessionToken`) como de `this.gameState.players` (transfiriendo `hostPlayerId` al siguiente jugador activo si el expulsado era el anfitrión).
       2. **Reciclaje de sus cartas:** Las cartas que tenía en su mano (`hand`) se devuelven al fondo del mazo de robo (`drawPile`) y se barajan para no perder cartas del mazo de **124 cartas**.
       3. **Si quedan `< 2` jugadores activos en partida:** La partida finaliza inmediatamente (`this.status = "FINISHED"`, `gameState.phase = "FINISHED"`), se asigna automáticamente como ganador (`winnerId`) al único jugador activo restante, se persiste el resultado en SQLite, se envía el `STATE_UPDATE` final a ese jugador y se programa la alarma de limpieza de sala (5 min).
       4. **Si quedan `>= 2` jugadores activos y era el turno del jugador expulsado:**
          * El turno avanza inmediatamente al siguiente jugador activo respetando el sentido actual (`direction`).
          * Si la partida estaba bloqueada en `DRAWN_PLAYABLE_WINDOW` (el expulsado había robado una carta jugable y no actuó), se normaliza `phase = "AWAITING_ACTION"` para el nuevo jugador en turno.
          * Si la partida estaba en `AWAITING_COLOR` (por ejemplo, carta inicial `WILD` pendiente del jugador mano expulsado), se mantiene `phase = "AWAITING_COLOR"` asignando la elección al nuevo jugador en turno (o se resuelve automáticamente).
          * Se persiste el hito en SQLite y se difunde `STATE_UPDATE` con la `PlayerView` actualizada a todos los jugadores restantes.

4. **Limpieza Automática con Alarmas (`async alarm()`):**
   * Evalúa los timestamps pendientes de desconexión en `PLAYING` para ejecutar la **expulsión** de los jugadores cuya ventana de gracia de 60 segundos haya vencido (y reprograma la próxima alarma si existen otros jugadores desconectados con tiempo restante).
   * Elimina salas inactivas (`LOBBY` abandonado tras 15 min o partidas `FINISHED` tras 5 min) invocando `await this.ctx.storage.deleteAll()` para no acumular almacenamiento en el Free Tier.

---

## 6. Cliente WebSocket en el Frontend (`apps/web/src/client/wsClient.ts`)

Para que `renderBoard.ts` (Etapa 3) funcione de manera idéntica tanto en **modo local vs. bots** como en **modo multijugador online**, `OnlineGameClient` debe exponer una interfaz compatible con `LocalGameRunner`:

* **`connect(params: { roomCode: string; playerName: string; sessionToken?: string }): Promise<void>`**
  * Abre `WebSocket` hacia `/ws/${roomCode}` (usando `ws:` en `http:` y `wss:` en `https:`).
  * Guarda `roomCode`, `playerId` y `sessionToken` en `sessionStorage` para soportar reconexión automática dentro de la ventana de gracia de 60 segundos si el usuario recarga la pestaña o pierde micro-conectividad.
  * Si el servidor rechaza la reconexión porque expiró el tiempo y fue expulsado, limpia `sessionStorage` y notifica a la UI para regresar limpiamente al Menú Principal con un aviso claro.
* **`sendAction(action: Omit<GameAction, "playerId">): void`**
  * Envía el mensaje tipado (`PLAY_CARD`, `DRAW_CARD`, `PASS_TURN`, `CHOOSE_COLOR`, `CALL_UNO`, `CATCH_UNO`) al servidor.
* **`startGame(): void`**
  * Envía `{ type: "START_GAME" }` (habilitado en la sala de espera para el anfitrión cuando haya `2–9` jugadores).
* **`subscribe(listener: (view: PlayerView) => void): () => void`**
  * Notifica a `renderBoard.ts` cada vez que llega un `STATE_UPDATE` desde el servidor.
* **`onLobbyUpdate(listener: (lobby: LobbyState) => void): () => void`**
  * Actualiza la vista previa de sala de espera (código de sala para compartir, lista de jugadores unidos `2–9` y botón "Iniciar Partida" para el host).
* **`disconnect(): void`**
  * Cierra el WebSocket limpiamente al pulsar el botón **`← Salir`** del tablero y limpia la sesión activa.

---

## 7. Criterios de Aceptación para Completar la Etapa 4

* `npm run typecheck` y `npm run build:worker` compilan sin errores en TypeScript estricto.
* **Validación de Seguridad y Visibilidad:**
  * Ningún payload enviado por `GameRoomDO` contiene las cartas de otros jugadores (`hand` de rivales nunca viaja por red).
  * El servidor rechaza mensajes malformados (`isClientMessage`) y acciones fuera de turno o suplantando otro `playerId`.
* **Cumplimiento Free Tier:**
  * `GameRoomDO` utiliza `ctx.acceptWebSocket` (hibernación habilitada) y cero llamadas a `setTimeout` en el Worker.
  * El almacenamiento SQLite solo se escribe en hitos (creación, inicio, expulsión por desconexión permanente o finalización) y se limpia con `alarm()`.
* **Manejo de Desconexión y Expulsión:**
  * Si un jugador se desconecta en `PLAYING`, tiene 60s para reconectarse; si no vuelve, es expulsado, sus cartas regresan barajadas al mazo de robo, el turno/fase avanza sin bloquear la partida y, si queda 1 solo jugador activo, este es declarado ganador (`FINISHED`).
* **Flujo Multijugador Completo (2 a 9 jugadores reales):**
  * Crear sala genera código de 6 caracteres; otros jugadores se unen desde la vista "Multijugador".
  * El anfitrión inicia la partida con 2–9 jugadores y todos reciben su tablero sincronizado (`renderBoard.ts`).
  * Jugar cartas, arrastrar para robar/descartar, elegir color en comodines (incluyendo `CHOOSE_COLOR` en fase `AWAITING_COLOR` y `chosenColor` en `PLAY_CARD`), pre-avisar `¡UNO!` con 2 cartas y atrapar rivales con 1 carta funcionan en tiempo real entre múltiples pestañas/navegadores.
  * Las pruebas en `apps/worker/test/gameRoom.test.ts` pasan en verde con `npm run test` (incluyendo expulsión tras expirar la alarma de gracia).

---

## 8. Flujo de Trabajo Recomendado en VS Code

1. Configurar `apps/worker/wrangler.jsonc` con el Durable Object `GameRoomDO` y migración SQLite `v1`.
2. Implementar `apps/worker/src/index.ts` (endpoints `/api/rooms`, `/api/rooms/:code` y `/ws/:code`).
3. Implementar `apps/worker/src/GameRoomDO.ts` usando `@uno/shared` (`createGame`, `applyAction`, `toPlayerView`, `isClientMessage`) y la lógica de expulsión en `alarm()`.
4. Implementar `apps/web/src/client/wsClient.ts` y conectarlo con la opción **"Multijugador"** de `renderMenu.ts` y `renderBoard.ts`.
5. Ejecutar `npm run dev` en VS Code y probar una partida completa abriendo 2–9 ventanas del navegador en `http://localhost:8787`.