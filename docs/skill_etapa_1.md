# Skill — Etapa 1: Contratos Tipados y Motor de Reglas (`packages/shared`)

## 1. Propósito de la Etapa

Construir la base compartida del monorepo **UNO-online** en `packages/shared` utilizando **TypeScript estricto** (`"strict": true`):

1. Definir los contratos de datos del juego (incluyendo las cartas especiales personalizadas, vistas de partida y estado de sala de espera `LobbyState`) y del protocolo WebSocket (`ClientMessage` y `ServerMessage`).
2. Implementar un **motor de reglas puro y determinista** para el UNO con **mazo de 124 cartas** (cartas estándar + `DRAW_THREE` y `ALL_DRAW_ONE`), turnos, robo, reciclaje de pozo, regla de `UNO` y victoria.
3. Cubrir toda la lógica con pruebas unitarias mediante **Vitest**.

> **Restricción crítica:** `packages/shared` debe ser 100% agnóstico del entorno. **No** debe importar APIs del DOM (`window`, `document`, `HTMLElement`), ni APIs específicas de Cloudflare Workers (`DurableObject`, `WebSocket` de runtime), ni depender de `Math.random()` directo sin posibilidad de inyectar un generador determinista.

---

## 2. Alcance de Archivos en `packages/shared`

```text
packages/shared/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts              # Exportaciones públicas del paquete
    ├── types/
    │   ├── cards.ts          # Colores, valores (incluyendo DRAW_THREE y ALL_DRAW_ONE), cartas y comodines
    │   ├── game.ts           # Estado autoritativo, vista por jugador, estado de lobby, acciones y eventos
    │   └── ws.ts             # Mensajes Cliente <-> Servidor + guardianes de tipo
    ├── engine/
    │   ├── rng.ts            # Interfaz de aleatoriedad inyectable
    │   ├── deck.ts           # Construcción de 124 cartas, barajado y reparto
    │   ├── rules.ts          # Reglas de validez de jugada, efectos especiales y cálculo de turnos
    │   └── reducer.ts        # Transiciones puras de estado (`createGame`, `applyAction`, `toPlayerView`)
    └── __tests__/
        ├── deck.test.ts      # Pruebas de mazo de 124 cartas y reparto
        └── rules.test.ts     # Pruebas de jugadas, cartas especiales, reciclaje, UNO y victoria
```

---

## 3. Contratos y Diseños Requeridos

### A. Tipos de Cartas (`src/types/cards.ts`)

* `CardColor = "RED" | "BLUE" | "GREEN" | "YELLOW"`
* `ActiveColor = CardColor` (color vigente en la mesa, elegido al jugar un comodín).
* `ActionValue = "SKIP" | "REVERSE" | "DRAW_TWO" | "DRAW_THREE" | "ALL_DRAW_ONE"`
* `WildValue = "WILD" | "WILD_DRAW_FOUR"`
* `NumberValue = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9`
* `CardValue = NumberValue | ActionValue | WildValue`
* `Card`: debe incluir `id: string`, `value: CardValue` y `color: CardColor | null` (`null` en comodines `WILD` y `WILD_DRAW_FOUR`).

### B. Estado del Juego, Lobby y Vista Filtrada (`src/types/game.ts`)

* `Direction = 1 | -1` (`1` horario, `-1` antihorario).
* `TurnPhase = "AWAITING_ACTION" | "AWAITING_COLOR" | "DRAWN_PLAYABLE_WINDOW" | "FINISHED"`.
* `RoomStatus = "LOBBY" | "PLAYING" | "FINISHED"`.
* `LobbyPlayer` (representación pública de cada jugador conectado en sala de espera online):
  * `id: string`
  * `name: string`
  * `seatIndex: number`
  * `connected: boolean`
  * `isHost: boolean`
* `LobbyState` (estado público de sala multijugador antes de iniciar partida, soportando de `2` a `9` jugadores humanos):
  * `roomCode: string`
  * `status: RoomStatus`
  * `hostPlayerId: string`
  * `players: LobbyPlayer[]`
  * `minPlayers: 2`
  * `maxPlayers: 9`
* `PlayerState` (interno/servidor): `id`, `name`, `hand: Card[]`, `calledUno: boolean`, `isBot?: boolean`.
* `PublicOpponentView`: `id`, `name`, `cardCount: number`, `calledUno: boolean`, `isBot?: boolean`.
* `PlayerView` (enviada a cada cliente en modo online o usada por la UI):
  * `roomCode?: string`
  * `selfId: string`
  * `selfHand: Card[]`
  * `selfCalledUno: boolean`
  * `opponents: PublicOpponentView[]`
  * `currentTurnPlayerId: string`
  * `direction: Direction`
  * `activeColor: ActiveColor`
  * `topDiscard: Card`
  * `drawPileCount: number`
  * `phase: TurnPhase`
  * `winnerId: string | null`
* `GameAction` (unión discriminada de acciones del motor):
  * `PLAY_CARD` (`playerId`, `cardId`, `chosenColor?`)
  * `DRAW_CARD` (`playerId`)
  * `PASS_TURN` (`playerId`) — cuando tras robar una carta jugable el jugador decide no jugarla
  * `CHOOSE_COLOR` (`playerId`, `color`) — cuando se resuelve explícitamente la fase `AWAITING_COLOR` (por ejemplo, carta inicial `WILD`)
  * `CALL_UNO` (`playerId`)
  * `CATCH_UNO` (`accuserId`, `targetPlayerId`)

### C. Protocolo WebSocket (`src/types/ws.ts`)

* `ClientMessage`: unión discriminada para comandos desde el cliente (`JOIN_ROOM`, `START_GAME`, `PLAY_CARD`, `DRAW_CARD`, `PASS_TURN`, `CHOOSE_COLOR`, `CALL_UNO`, `CATCH_UNO`, `PING`):
  * `JOIN_ROOM`: `{ type: "JOIN_ROOM"; roomCode: string; playerName: string; sessionToken?: string }`
  * `START_GAME`: `{ type: "START_GAME" }`
  * `PLAY_CARD`: `{ type: "PLAY_CARD"; cardId: string; chosenColor?: CardColor }`
  * `DRAW_CARD`: `{ type: "DRAW_CARD" }`
  * `PASS_TURN`: `{ type: "PASS_TURN" }`
  * `CHOOSE_COLOR`: `{ type: "CHOOSE_COLOR"; color: CardColor }`
  * `CALL_UNO`: `{ type: "CALL_UNO" }`
  * `CATCH_UNO`: `{ type: "CATCH_UNO"; targetPlayerId: string }`
  * `PING`: `{ type: "PING" }`
* `ServerMessage`: unión discriminada para respuestas/eventos del servidor (`ROOM_JOINED`, `LOBBY_UPDATE`, `STATE_UPDATE`, `ACTION_ERROR`, `PLAYER_DISCONNECTED`, `PONG`):
  * `ROOM_JOINED`: `{ type: "ROOM_JOINED"; roomCode: string; playerId: string; sessionToken: string; lobby: LobbyState }` — confirmación individual al conectarse o reconectarse a la sala.
  * `LOBBY_UPDATE`: `{ type: "LOBBY_UPDATE"; lobby: LobbyState }` — difusión del estado actualizado de la sala de espera (`2–9` jugadores, anfitrión y asientos) al unirse, salir o desconectarse un jugador en `LOBBY`.
  * `STATE_UPDATE`: `{ type: "STATE_UPDATE"; view: PlayerView }` — vista individual filtrada por jugador durante `PLAYING` y `FINISHED`.
  * `ACTION_ERROR`: `{ type: "ACTION_ERROR"; code: string; message: string }` — error tipado enviado únicamente al cliente cuya acción fue rechazada.
  * `PLAYER_DISCONNECTED`: `{ type: "PLAYER_DISCONNECTED"; playerId: string; playerName: string; gracePeriodSeconds: number; kicked?: boolean }` — notificación de desconexión temporal (ventana de gracia de 60s) o expulsión definitiva tras expirar la alarma.
  * `PONG`: `{ type: "PONG"; timestamp?: number }`
* `isClientMessage(payload: unknown): payload is ClientMessage`: validación runtime estricta sin librerías externas, comprobando `typeof payload === "object" && payload !== null`, campo `type` y campos obligatorios de cada variante (incluyendo validación de `color` en `CHOOSE_COLOR` y `chosenColor` opcional en `PLAY_CARD` contra los 4 colores válidos).

---

## 4. Reglas del Motor que Deben Cumplirse sin Excepción

1. **Mazo de 124 cartas:**
   * Por cada uno de los 4 colores (`RED`, `BLUE`, `GREEN`, `YELLOW`):
     * `1` carta `0`
     * `2` cartas por cada número del `1` al `9` (`18` cartas por color)
     * `2` cartas `SKIP`
     * `2` cartas `REVERSE`
     * `2` cartas `DRAW_TWO`
     * `2` cartas `DRAW_THREE`
     * `2` cartas `ALL_DRAW_ONE`
     * Comodines (sin color inicial `color: null`):
     * `4` cartas `WILD`
     * `4` cartas `WILD_DRAW_FOUR`
   * **Total exacto:** `(4 * (1 + 18)) + (4 * (2 * 5)) + 8 = 124` cartas.

2. **Carta inicial del pozo:**
   * Al iniciar, cada jugador recibe `7` cartas (entre `2` y `4` jugadores en Modo Local con bots, y entre `2` y `9` jugadores en Modo Online `Multijugador`).
   * Se voltea `1` carta del mazo para iniciar el pozo de descarte. Si sale `WILD_DRAW_FOUR`, se devuelve al mazo, se baraja y se extrae otra hasta obtener una carta inicial válida.
   * Si la carta inicial del pozo es una carta de acción (`SKIP`, `REVERSE`, `DRAW_TWO`, `DRAW_THREE`, `ALL_DRAW_ONE`) o `WILD`; se debe proceder de la siguiente manera:

2.1. **Carta inicial SKIP:**
- Avanza el turno saltando al siguiente jugador.

2.2. **Carta inicial REVERSE:**
- Invierte `direction` (`1` <-> `-1`). En partidas de **2 jugadores**, actúa como `SKIP` (el jugador pie conserva el turno).

2.3. **Carta inicial DRAW_TWO:**
- El jugador mano roba `2` cartas y pierde su turno.

2.4. **Carta inicial DRAW_THREE:**
- El jugador mano roba `3` cartas y pierde su turno.

2.5. **Carta inicial ALL_DRAW_ONE:**
- Todos los jugadores roban `1` carta (en orden de turno a partir del jugador mano, con excepción del pie).

2.6. **Carta inicial WILD:**
- El jugador mano elige el color con el que comienza la partida.

3. **Validación de jugada (`canPlayCard`):**
   * Un comodín (`WILD` o `WILD_DRAW_FOUR`) siempre es jugable en el turno del jugador (requiere `chosenColor` válido).
   * Una carta con color es jugable si coincide en `color === activeColor` o coincide en `value === topDiscard.value` (número o símbolo de acción).

4. **Efectos especiales:**
   * `SKIP`: avanza el turno saltando al siguiente jugador.
   * `REVERSE`: invierte `direction` (`1` <-> `-1`). En partidas de **2 jugadores**, actúa como `SKIP` (el jugador actual conserva el turno).
   * `DRAW_TWO`: el siguiente jugador roba `2` cartas y pierde su turno.
   * `DRAW_THREE`: el siguiente jugador roba `3` cartas y pierde su turno.
   * `ALL_DRAW_ONE`: todos los demás jugadores roban `1` carta (en orden de turno a partir del siguiente jugador, por si se agota el mazo a mitad del reparto), **excepto** quien jugó la carta; el turno pasa luego al siguiente jugador.
   * `WILD`: establece `activeColor` al color elegido y pasa al siguiente turno.
   * `WILD_DRAW_FOUR`: establece `activeColor` al color elegido, el siguiente jugador roba `4` cartas y pierde su turno.

5. **Robo y reciclaje de mazo:**
   * Si en su turno un jugador no juega carta, roba `1` carta del mazo: si esa carta recién robada es jugable, puede jugarla inmediatamente (`DRAWN_PLAYABLE_WINDOW`) o pasar turno (`PASS_TURN`).
   * Si el mazo de robo se queda sin cartas al intentar robar o repartir, se toman todas las cartas del pozo **excepto la carta superior (`topDiscard`)**, se reinicia `color` a `null` si eran comodines y se barajan para formar el nuevo mazo de robo. Si aun así no hay cartas disponibles, se maneja de forma segura sin bucles infinitos ni excepciones.

6. **Regla de `UNO` y Victoria:**
   * Cuando un jugador queda con `2` cartas (una carta debe ser jugable), debe activar el aviso de `UNO` (`"UNO preparado"`) presionando el botón **UNO** y luego descartarse para quedar con `1` carta y luego del descarte activar de modo automático `CALL_UNO` (sí y sólo sí el jugador presionó el botón **UNO**). Si se descarta sin activar el aviso de `UNO` (`"UNO preparado"`) y otro jugador lo atrapa antes del siguiente turno sin haberlo cantado (`CATCH_UNO`), recibe una penalización de `2` cartas, si nadie lo atrapa y logra descartarse de la última carta gana la partida.
   > Si tiene dos cartas pero las 2 no son jugables el botón **UNO** no se habilita.
   * Gana la partida el primer jugador que se quede con `0` cartas en su mano (`winnerId` asignado y `phase = "FINISHED"`), siempre asegurando que si la última carta fue `ALL_DRAW_ONE`, `DRAW_TWO`, `DRAW_THREE` o `WILD_DRAW_FOUR`, los robos correspondientes queden resueltos en el estado final.

---

## 5. Criterios de Aceptación para Completar la Etapa 1

* `npm run typecheck` pasa sin errores ni advertencias con `"strict": true`.
* `npm run test` ejecuta todas las pruebas de Vitest en verde, verificando:
  * Mazo de **124 cartas** exactas (conteo por color, números, acciones y comodines) y reparto de `7` cartas por jugador.
  * Validación de coincidencia por color, valor/símbolo y comodines.
  * Efectos de carta inicial (incluyendo `WILD` resolviendo `AWAITING_COLOR` con `CHOOSE_COLOR`) y efectos especiales (`SKIP`, `REVERSE` 2 jugadores vs. 3–9 jugadores, `DRAW_TWO`, `DRAW_THREE`, `ALL_DRAW_ONE`, `WILD`, `WILD_DRAW_FOUR`).
  * Robo de carta, ventana de jugada inmediata tras robar, paso de turno y reciclaje del pozo cuando se agota el mazo.
  * Penalización de `2` cartas por no cantar `UNO` y condición de victoria al llegar a `0` cartas.
  * `toPlayerView` oculta las manos de los rivales exponiendo únicamente `cardCount`.
  * `LobbyPlayer` / `LobbyState` y los mensajes `ROOM_JOINED` / `LOBBY_UPDATE` en `ServerMessage` están correctamente tipados y exportados desde `packages/shared/src/index.ts`.
  * `isClientMessage` acepta mensajes válidos (incluyendo `CHOOSE_COLOR`) y rechaza payloads malformados o incompletos.
  * Ningún archivo de `packages/shared` importa código de `apps/web` o `apps/worker`.

---

## 6. Flujo de Trabajo Recomendado en VS Code

1. Crear los archivos de `src/types/` (`cards.ts`, `game.ts` con `LobbyPlayer` y `LobbyState`, y `ws.ts` con `ROOM_JOINED`, `LOBBY_UPDATE` y `CHOOSE_COLOR`) fijando las variantes `DRAW_THREE` y `ALL_DRAW_ONE`.
2. Implementar `src/engine/rng.ts`, `src/engine/deck.ts` (124 cartas), `src/engine/rules.ts` y `src/engine/reducer.ts`.
3. Escribir los tests en `src/__tests__/` y verificar con `npm run test` y `npm run typecheck`.
4. Avanzar a la **Etapa 2** (`botPolicy.ts` y `localRunner.ts`).