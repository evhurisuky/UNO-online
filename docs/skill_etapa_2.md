# Skill — Etapa 2: Inteligencia Artificial Básica y Modo Local (`packages/shared` + `apps/web`)

## 1. Propósito de la Etapa

Implementar la **inteligencia artificial de los bots** y el **controlador de partidas locales** para que el juego pueda ejecutarse de extremo a extremo en el navegador (**1 humano vs. 1–3 bots**) sin necesidad de conexión de red ni consumo de recursos de Cloudflare Workers / Durable Objects.

Esta etapa valida la jugabilidad completa del motor de reglas creado en la Etapa 1 (incluyendo el mazo de **124 cartas**, `DRAW_THREE`, `ALL_DRAW_ONE`, fases `AWAITING_COLOR` / `DRAWN_PLAYABLE_WINDOW` y regla de `UNO`) antes de construir la interfaz gráfica definitiva en la Etapa 3.

> **Restricción crítica:**
> * `packages/shared/src/bot/` debe permanecer **100% puro y agnóstico del DOM**, recibiendo únicamente una `PlayerView` (sin hacer trampa mirando las manos de otros jugadores ni el mazo de robo) y devolviendo una `GameAction` válida.
> * `apps/web/src/client/localRunner.ts` debe orquestar la partida local usando exclusivamente **TypeScript estricto** y APIs estándar del navegador (`setTimeout` / `clearTimeout`), sin frameworks ni librerías externas.

---

## 2. Alcance de Archivos

```text
packages/shared/
└── src/
    ├── index.ts                 # Re-exportar botPolicy y utilidades públicas
    ├── bot/
    │   └── botPolicy.ts         # Lógica de decisión pura del bot basada en PlayerView
    └── __tests__/
        └── botPolicy.test.ts    # Pruebas unitarias de decisiones del bot y partidas simuladas

apps/web/
├── package.json
├── tsconfig.json
└── src/
    └── client/
        └── localRunner.ts       # Controlador de partidas locales (humano vs. 1–3 bots)
```

---

## 3. Diseño de la Política de Decisión del Bot (`packages/shared/src/bot/botPolicy.ts`)

### A. Principio de Visibilidad Justa (Anti-Cheating)
La función principal del bot **solo** puede recibir `view: PlayerView` (su propia mano `selfHand`, los conteos públicos de los rivales `opponents`, la carta superior del pozo `topDiscard`, el color activo `activeColor` y la fase actual `phase`). Nunca accede al `GameState` completo.

### B. Funciones a Implementar

1. **`chooseMostFrequentColor(hand: readonly Card[]): CardColor`**
   * Cuenta cuántas cartas tiene el bot de cada color (`RED`, `BLUE`, `GREEN`, `YELLOW`) ignorando comodines (`color === null`).
   * Devuelve el color con mayor cantidad de cartas en su mano.
   * **Desempate determinista:** Si hay empate entre colores (o si solo tiene comodines), aplica un orden de prioridad fijo (por ejemplo: `["RED", "BLUE", "GREEN", "YELLOW"]`) para mantener determinismo en pruebas.

2. **`chooseBotAction(view: PlayerView): GameAction`**
   * **Caso 1 — Fase `FINISHED`:** Lanza error controlado o no debe invocarse si la partida terminó.
   * **Caso 2 — Oportunidad de atrapar `UNO` (`CATCH_UNO`):**
     * Antes de ejecutar su jugada de turno (o de forma configurable), revisa si algún rival en `view.opponents` tiene `cardCount === 1 && !calledUno`. Si existe, devuelve `{ type: "CATCH_UNO", accuserId: view.selfId, targetPlayerId: opponent.id }`.
   * **Caso 3 — Fase `AWAITING_COLOR` (por ejemplo, si le tocó ser jugador mano con carta inicial `WILD`):**
     * Devuelve `{ type: "CHOOSE_COLOR", playerId: view.selfId, color: chooseMostFrequentColor(view.selfHand) }`.
   * **Caso 4 — Fase `DRAWN_PLAYABLE_WINDOW` (acaba de robar 1 carta jugable):**
     * Identifica la carta jugable recién robada (la última carta de `view.selfHand` que cumpla `canPlayCard`).
     * Si es un comodín, elige `chosenColor = chooseMostFrequentColor(remainingHand)` y devuelve `PLAY_CARD`.
     * Si es jugable, la juega inmediatamente con `PLAY_CARD`; en su defecto devuelve `PASS_TURN`.
   * **Caso 5 — Fase `AWAITING_ACTION` (turno normal):**
     * Filtra todas las cartas de `view.selfHand` que cumplen `canPlayCard(card, view.topDiscard, view.activeColor)`.
     * **Si no tiene cartas jugables:** Devuelve `{ type: "DRAW_CARD", playerId: view.selfId }`.
     * **Si tiene cartas jugables, aplica heurística de prioridad:**
       1. **Cartas de color coincidente o número/acción normal** antes que comodines (`WILD` / `WILD_DRAW_FOUR`), reservando los comodines para emergencias.
       2. **Cartas de castigo/control (`DRAW_THREE`, `WILD_DRAW_FOUR`, `DRAW_TWO`, `ALL_DRAW_ONE`, `SKIP`, `REVERSE`)** con mayor prioridad cuando algún rival en `view.opponents` tiene `<= 2` cartas (modo defensivo).
       3. **Cartas numéricas de mayor valor** (`9` -> `0`) en condiciones normales para reducir puntos/peso en mano.
       4. Si elige un comodín (`WILD` o `WILD_DRAW_FOUR`), calcula `chosenColor = chooseMostFrequentColor(handWithoutPlayedCard)` y lo incluye en `{ type: "PLAY_CARD", playerId: view.selfId, cardId, chosenColor }`.

3. **Auto-canto de `UNO` del Bot:**
   * Cuando un bot juega su penúltima carta (quedando con `1` carta en mano), el `localRunner` (o la secuencia de turno del bot) debe emitir inmediatamente `{ type: "CALL_UNO", playerId: botId }` tras la jugada para cumplir la regla oficial.

---

## 4. Diseño del Controlador Local (`apps/web/src/client/localRunner.ts`)

El `LocalGameRunner` encapsula el `GameState` autoritativo en memoria dentro del navegador y expone al jugador humano únicamente su `PlayerView`, simulando exactamente el mismo contrato que usará el cliente WebSocket en la Etapa 4.

### A. Configuración de Partida Local (`LocalGameConfig`)
* `humanName: string` (por defecto `"Tú"`).
* `botCount: 1 | 2 | 3` (total de 2 a 4 jugadores en modo local).
* `botThinkDelayMs?: number` (por defecto `650` ms, con opción a `0` ms para pruebas rápidas).
* `rng?: Rng` (opcional, para partidas reproducibles).

### B. API Pública de `LocalGameRunner`
* **`start(): PlayerView`**: Crea la partida con `createGame(...)`, reinicia temporizadores pendientes, programa el turno si empieza un bot y devuelve la `PlayerView` inicial del humano.
* **`dispatchHumanAction(action: Omit<GameAction, "playerId">): ActionResult`**:
  * Inyecta el `humanId` automáticamente.
  * Ejecuta `applyAction(state, fullAction, rng)`.
  * Si la acción es inválida, devuelve `{ ok: false, error }` sin alterar el estado.
  * Si es válida, actualiza el estado, notifica a los suscriptores con `toPlayerView(state, humanId)` y, si el siguiente turno pertenece a un bot y la partida no ha terminado, programa la ejecución encadenada de bots.
* **`subscribe(listener: (view: PlayerView, lastAction?: GameAction) => void): () => void`**: Permite que la UI de la Etapa 3 reaccione a cada cambio de estado (tanto del humano como de cada movimiento de los bots) y devuelve función de desuscripción.
* **`getCurrentView(): PlayerView`**: Devuelve la vista filtrada actual del jugador humano.
* **`destroy(): void`**: Cancela cualquier `setTimeout` activo al salir de la partida o volver al menú principal (evita fugas de memoria y turnos fantasma).

### C. Bucle Seguro de Turnos de Bots
* Cada movimiento del bot se programa con `setTimeout` (`botThinkDelayMs`) para que el jugador humano pueda percibir visualmente qué carta jugó o robó cada rival.
* Antes de ejecutar el paso del bot, el timer verifica que el runner no haya sido destruido (`!isDestroyed`), que `state.phase !== "FINISHED"` y que `currentTurnPlayerId` siga siendo un bot.
* Si tras jugar una carta el bot queda con `1` carta en mano (`!bot.calledUno`), dispara `CALL_UNO` antes de ceder el turno visual o inmediatamente en el mismo paso.
* Si un bot roba una carta jugable (`DRAWN_PLAYABLE_WINDOW`), programa un segundo paso breve para jugarla o pasar turno, manteniendo la animación natural.

---

## 5. Criterios de Aceptación para Completar la Etapa 2

  * `npm run typecheck` pasa sin errores en todo el monorepo (`packages/shared` y `apps/web`) con `"strict": true`.
  * `npm run test` ejecuta en verde las nuevas pruebas en `packages/shared/src/__tests__/botPolicy.test.ts` y pruebas del flujo local:
  * `chooseMostFrequentColor` selecciona el color mayoritario y resuelve empates de forma determinista.
  * `chooseBotAction` devuelve `DRAW_CARD` cuando no hay jugadas posibles.
  * `chooseBotAction` prioriza cartas de color sobre comodines y selecciona `chosenColor` válido al jugar `WILD` o `WILD_DRAW_FOUR`.
  * `chooseBotAction` resuelve correctamente las fases `AWAITING_COLOR` (carta inicial `WILD`) y `DRAWN_PLAYABLE_WINDOW`.
  * `chooseBotAction` detecta y ejecuta `CATCH_UNO` cuando un oponente tiene 1 carta sin haber cantado `UNO`.
  * **Prueba de integración de partida completa (Bot vs. Bot / Humano simulado):** Una simulación completa de 2 a 4 jugadores usando `createGame` + `applyAction` + `chooseBotAction` finaliza siempre con un `winnerId` válido (`phase === "FINISHED"`) sin entrar en bucles infinitos ni producir acciones inválidas.
  * `LocalGameRunner` cancela todos sus temporizadores al llamar a `destroy()` o reiniciar con `start()`.

---

## 6. Flujo de Trabajo Recomendado en VS Code

1. Implementar `packages/shared/src/bot/botPolicy.ts` y exportarlo desde `packages/shared/src/index.ts`.
2. Crear `packages/shared/src/__tests__/botPolicy.test.ts` incluyendo tests unitarios de decisiones y una simulación completa de partida hasta `FINISHED`.
3. Verificar con `npm run test` y `npm run typecheck`.
4. Implementar `apps/web/src/client/localRunner.ts` conectado a `@uno/shared`.
5. Avanzar a la **Etapa 3** (Interfaz DOM y diseño responsivo en `apps/web`).