# Skill — Etapa 3: Interfaz DOM y Diseño Responsivo (`apps/web`)

## 1. Propósito de la Etapa

Construir la interfaz completa de usuario de **UNO-online** en `apps/web` utilizando exclusivamente **HTML5 semántico**, **CSS3 moderno (Flexbox/Grid)** y **TypeScript estricto** compilado a JavaScript Vanilla.

> **Restricción crítica:** Prohibido utilizar frameworks de UI (React, Vue, Angular, Svelte), librerías CSS pesadas o elementos `<canvas>` / motores gráficos. Todas las cartas, ilustraciones de menú y elementos interactivos deben renderizarse mediante **nodos DOM ligeros y CSS puro**, optimizados para escritorio (ratón) y dispositivos móviles (táctil).

---

## 2. Alcance de Archivos en `apps/web`

```text
apps/web/
├── index.html                  # Estructura base semántica y contenedores de vistas
└── src/
    ├── main.ts                 # Enrutador de vistas (Menú <-> Tablero) y ciclo de vida
    ├── ui/
    │   ├── renderMenu.ts       # Pantalla de Menú Principal, subvistas de sala, Configuración y Ayuda
    │   ├── renderBoard.ts      # Tablero de juego según diseño visual aprobado
    │   ├── cardDom.ts          # Generador de cartas DOM en CSS puro (números, acciones y comodines)
    │   └── dragController.ts   # Mecánica bidireccional de arrastre (Pointer Events) con bloqueo anti-duplicados
    └── styles/
        ├── tokens.css          # Paleta oscura, colores oficiales UNO, tipografía y espaciados
        ├── menu.css            # Estilos responsivos del Menú Principal y modales
        └── board.css           # Layout del tablero, abanico de mano, botones y selector de color
```

---

## 3. Especificación de la Pantalla de Menú (`renderMenu.ts` + `menu.css`)

La pantalla inicial debe ser minimalista, de carga instantánea y estructurada verticalmente en tres bloques centrados:

1. **Parte Central Superior — Abanico de 6 Cartas UNO (DOM + CSS):**
   * Renderizado con 6 componentes de carta creados por `cardDom.ts` dispuestos en abanico decorativo (combinando los 4 colores oficiales, cartas de acción y comodín), sin archivos de imagen externos pesados.
2. **Parte Central — Título del Juego:**
   * Logotipo tipográfico limpio y de alto contraste con el nombre **UNO** (y subtítulo discreto que diga: "Variante de 124 cartas").
3. **Parte Central Inferior — 4 Botones Principales:**
   * **`Jugar`:** Abre un selector rápido (cantidad de bots: 1 a 3 y nombre del jugador) e inicia inmediatamente una partida local mediante `LocalGameRunner` (Etapa 2), sin usar red.
   * **`Multijugador`:** Abre el panel online minimalista para ingresar nombre de usuario, **Crear Sala** (generando código único) o **Unirse a Sala** ingresando código (conectará con el cliente WebSocket en la Etapa 4).
   * **`Configuración`:** Abre un panel/modal limpio preparado para futuras variantes de reglas del UNO (ej. acumulación de `+2`/`+4`, mazo de 108 cartas ó 124 cartas, sonidos) con opciones base guardadas en `localStorage`.
   * **`Ayuda`:** Abre un panel/modal claro y scrolleable con "Cómo se juega" y el resumen oficial de las reglas del proyecto (mazo de **124 cartas**, efectos de `DRAW_THREE`, `ALL_DRAW_ONE`, mecánica de arrastre y regla de `¡UNO!`).

---

## 4. Especificación del Tablero de Juego (`renderBoard.ts` + `board.css`)

El diseño del tablero debe seguir fielmente la disposición visual aprobada:

### A. Zona Superior
* **Esquina Superior Izquierda:** Botón **`← Salir`** para abandonar la partida actual, destruir el `LocalGameRunner` (o cerrar el WebSocket) y volver al Menú Principal.
* **Zona Superior Central (Rivales):** Recuadros compactos alineados horizontalmente para los rivales (3 máximo en Modo Local y 8 máximo en Modo Online dispuestos en dos filas de 4).
  * **Datos permitidos únicamente:** Nombre del rival (ej. `"Bot 1"`, `"Bot 2"`) y cantidad de cartas (ej. `"6 cartas"`).
  * **Prohibido:** Avatares/imágenes de perfil o miniaturas de cartas en los recuadros de rivales.
  * **Indicador de turno y estado UNO:** Resaltado de borde y etiqueta discreta `Turno` únicamente en el rival activo, más un indicador visual si tiene `1 carta` (tanto si cantó `¡UNO!`, como si está vulnerable a ser atrapado).

### B. Zona Central (Mesa)
* **Pozo de Descarte (Izquierda del centro):** Muestra la carta superior actual (`topDiscard`) renderizada en DOM/CSS y actúa como zona de destino iluminada cuando el jugador arrastra una carta jugable desde su mano.
* **Indicador de Sentido (Junto al pozo):** Etiqueta compacta junto al pozo indicando `↻ Sentido Horario` o `↺ Sentido Antihorario`.
* **Indicador de Color (Junto al pozo):** Esfera redonda de color (`RED`, `BLUE`, `GREEN` ó `YELLOW`) junto al pozo ubicado debajo del indicador de sentido (`↻ Sentido Horario` o `↺ Sentido Antihorario`) Permanece oculto y se activa cuando un jugador elige un color luego de jugar una carta `WILD` o `WILD_DRAW_FOUR` y se desactiva luego de que un jugador descarta una carta jugable de ese color.
  * *Nota:* No debe existir ningún indicador ni etiqueta de "Color Activo" permanente en la mesa.
* **Mazo de Robo (Derecha del centro):** Pila de cartas boca abajo con indicación visual sutil de arrastre (`Arrastra para robar ↓`) cuando sea el turno del jugador.
* **Indicador de Turno:** Pill central debajo del pozo/mazo indicando de quién es el turno actual (ej. `TURNO DE: TÚ` o `TURNO DE: Bot 2`).
* **Selector de Color para Comodines (Contextual):**
  * Permanece **oculto** durante el juego normal.
  * Aparece dinámicamente **solo** cuando el jugador local juega (por arrastre al pozo) una carta `WILD` o `WILD_DRAW_FOUR` (o cuando la partida entra en fase `AWAITING_COLOR` con carta inicial `WILD`), mostrando las opciones de color (`RED`, `BLUE`, `GREEN`, `YELLOW`) para confirmar y continuar el turno.

### C. Zona Inferior
* **Esquina Inferior Izquierda (Jugador Local):** Únicamente el nombre del jugador (ej. `TÚ`) y el conteo de sus cartas (ej. `7 cartas`), **sin imagen/avatar**.
* **Zona Inferior Central (Mano del Jugador):**
  * Cartas interactivas renderizadas en DOM/CSS con tamaño legible, números y símbolos claros en esquinas y centro.
  * Las cartas válidas según `canPlayCard` cuentan con un borde iluminado (`JUGABLE`) durante el turno del jugador.
  * Una carta jugable puede descartarse **arrastrándola hacia el pozo**. Las cartas no jugables pueden arrastrarse al pozo pero no pueden descartarse.
  * Si la carta jugada es `WILD` o `WILD_DRAW_FOUR`, se despliega el selector de color antes de despachar la jugada con `chosenColor`, una vez seleccionado el color.
* **Esquina Inferior Derecha (Controles de Acción):**
  * **Botón `PASAR` (arriba):** Botón rectangular naranja/ámbar situado directamente encima del botón de UNO. Habilitado cuando el jugador ya robó carta y decide pasar su turno (`PASS_TURN`).
  * **Botón redondo `¡UNO!` (abajo):** Botón circular prominente rojo-naranja con **doble función contextual**:
    1. **Pre-aviso antes del descarte (2 cartas en mano):** Cuando el jugador local tiene exactamente **2 cartas** en su mano y al menos **1 carta jugable**, el botón `¡UNO!` se habilita para poder presionarlo *antes* de descartar su penúltima carta (marcando un estado visual local de `"UNO preparado"`). Al completar el descarte (y elegir color si fue comodín) y quedar con 1 carta, la UI emite automáticamente `{ type: "CALL_UNO" }` y muestra un mensaje avisando que el jugador le queda una carta con un label que dice `UNO` justo después de `{ type: "PLAY_CARD" }`. Si el jugador no lo presiona antes de descartar, quedará expuesto a ser atrapado por los demás jugadores.
    2. **Atrapar a rivales vulnerables (`CATCH_UNO`):** Si algún rival en `view.opponents` tiene exactamente `1` carta y no cantó `UNO` (`cardCount === 1 && !calledUno`), el botón `¡UNO!` se habilita (con resaltado de alerta) incluso fuera del turno del jugador para despachar `{ type: "CATCH_UNO", accuserId: selfId, targetPlayerId }` y aplicarle la penalización de 2 cartas. (Si hubiese más de un rival vulnerable simultáneamente, ataca al primero en orden de turno).

### D. Control de Concurrencia, Doble Clic y Carreras de Mensajes (`renderBoard.ts` + `wsClient.ts`)
Para evitar disparos duplicados (`PLAY_CARD`, `DRAW_CARD`, `PASS_TURN`) cuando el usuario hace doble clic/tap rápido o arrastra y suelta antes de recibir la confirmación del servidor (`STATE_UPDATE`):

1. **Bandera de bloqueo de envío (`isSubmitting: boolean`):**
   * `renderBoard.ts` (en coordinación con `wsClient.ts` / `localRunner.ts`) mantiene el estado `isSubmitting`.
   * Al despachar cualquier acción de turno (`PLAY_CARD`, `DRAW_CARD`, `PASS_TURN`, `CHOOSE_COLOR`), `isSubmitting` pasa inmediatamente a `true`, deshabilitando interacciones en la mano, el mazo y el botón `PASAR` hasta recibir el siguiente `STATE_UPDATE` o un `ACTION_ERROR` del servidor (con un *watchdog* de seguridad de ~5 segundos para desbloquear ante pérdida de red).
   * *Excepción controlada:* Si estaba activo el pre-aviso de `¡UNO!`, el par atómico `PLAY_CARD` seguido inmediatamente de `CALL_UNO` se serializa como una única transacción pendiente antes de liberar `isSubmitting`.
2. **Validación estricta de turno y fase antes de interactuar:**
   * Ningún gesto de arrastre, clic en carta, robo de mazo o botón `PASAR` puede dispararse si `isSubmitting === true`, si `view.currentTurnPlayerId !== view.selfId`, o si `view.phase !== "AWAITING_ACTION" && view.phase !== "DRAWN_PLAYABLE_WINDOW"` (salvo la selección de color en `AWAITING_COLOR` o `CATCH_UNO` fuera de turno).
3. **Deduplicación y serialización en `wsClient.ts`:**
   * Mientras exista una acción de turno pendiente de confirmación (`pendingAction !== null`), `wsClient.ts` ignora envíos duplicados idénticos o de turno posteriores en lugar de encolarlos y provocar errores `ACTION_ERROR` innecesarios.

---

## 5. Mecánica Bidireccional de Arrastre (`dragController.ts`)

Implementada con **Pointer Events** (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) y `setPointerCapture` para funcionar de forma idéntica con ratón en PC y con el dedo en pantallas táctiles (`touch-action: none` en los elementos arrastrables).

### A. Guardia Anti-Carreras y Control de Puntero Único (`dragController.ts`)
1. **Un solo puntero activo (`activePointerId: number | null`):** Si ya hay un gesto de arrastre, cualquier evento `pointerdown` secundario (multitouch accidental o doble tap rápido) es ignorado de inmediato.
2. **Bloqueo durante envío (`canInteract()`):** Antes de iniciar `pointerdown` y justo antes de confirmar el disparo en `pointerup`, `dragController.ts` verifica que `!isSubmitting`, que es turno del jugador local y que `phase` sea `"AWAITING_ACTION"` o `"DRAWN_PLAYABLE_WINDOW"`.
3. **Cierre atómico del gesto:** Al disparar la acción en `pointerup`, `dragController.ts` marca `isSubmitting = true` y limpia `activePointerId = null` antes de invocar el callback de jugada/robo, impidiendo que un segundo clic o `pointerup` residual vuelva a disparar `PLAY_CARD` o `DRAW_CARD`.

### B. Flujo 1 — Robar Carta (Mazo -> Mano del Jugador)
1. Habilitado únicamente cuando `!isSubmitting`, es turno del jugador local y `phase === "AWAITING_ACTION"`.
2. Al presionar sobre el **mazo** (a la derecha del pozo), se crea un clon visual ligero de carta boca abajo que sigue el cursor/dedo.
3. La zona de la **mano del jugador** (parte inferior) se resalta como área de destino válida.
4. Si el usuario suelta el puntero dentro del área de la mano (o supera un umbral vertical de arrastre hacia abajo), se bloquea la UI (`isSubmitting = true`) y se despacha `{ type: "DRAW_CARD" }`.
5. Si suelta fuera de la zona válida, la carta clonada regresa suavemente al mazo y se elimina del DOM sin alterar el estado.

### C. Flujo 2 — Jugar / Descartar Carta (Mano del Jugador -> Pozo)
1. Habilitado únicamente cuando `!isSubmitting`, es turno del jugador (`phase === "AWAITING_ACTION"` o `"DRAWN_PLAYABLE_WINDOW"`) y la carta cumple `canPlayCard(card, topDiscard, activeColor)`. Las cartas no jugables no ignoran el inicio de arrastre pero no pueden descartarse.
2. Si el desplazamiento del puntero es mínimo (clic/tap rápido sin arrastre significativo), se ejecuta directamente la acción de jugar esa carta aplicando el bloqueo `isSubmitting = true`.
3. Si el usuario arrastra la carta jugable hacia arriba, la carta sigue el puntero con ligera elevación/escala y el **pozo de descarte** (a la izquierda del centro) se resalta como zona de destino válida. Si la carta no es jugable no se resalta la zona del pozo.
4. Al soltar sobre el área del pozo (o superar el umbral de proximidad al centro de la mesa):
   * Si es carta normal/acción y jugable, se bloquea la UI (`isSubmitting = true`) y se despacha `{ type: "PLAY_CARD", cardId }` (y si estaba activo el pre-aviso de `¡UNO!`, se despacha `{ type: "CALL_UNO" }` inmediatamente después). Si es una carta no jugable, la carta vuelve suavemente a su posición en la mano sin modificar la partida.
   * Si es `WILD` o `WILD_DRAW_FOUR`, se abre el selector de color en mesa (manteniendo bloqueado el arrastre de otras cartas) y, una vez elegido el color, se activa `isSubmitting = true` y se despacha `{ type: "PLAY_CARD", cardId, chosenColor }` (más `{ type: "CALL_UNO" }` si estaba pre-activado).
5. Si suelta fuera del pozo, la carta vuelve suavemente a su posición en la mano sin modificar la partida.

---

## 6. Criterios de Aceptación para Completar la Etapa 3

* `npm run typecheck` y `npm run build:web` compilan sin errores en TypeScript estricto y generan un bundle ligero sin `<canvas>` ni librerías externas.
* **Menú Principal:** Muestra las 6 cartas en abanico arriba, el título `UNO` al centro y los 4 botones (`Jugar`, `Multijugador`, `Configuración`, `Ayuda`) operativos en escritorio y móvil.
* **Tablero de Juego:**
  * Botón `← Salir` arriba a la izquierda regresa limpiamente al menú.
  * Rivales arriba muestran solo nombre, cantidad de cartas e indicador de turno (sin avatares ni mini-cartas).
  * Centro muestra **Pozo a la izquierda** (con indicador pequeño de sentido al lado y con indicador de color activo oculto excepto cuando se elija color al jugar `WILD` o `WILD_DRAW_FOUR`) y **Mazo a la derecha**.
  * El selector de colores aparece **únicamente** al jugar `WILD` o `WILD_DRAW_FOUR` (o fase `AWAITING_COLOR`).
  * Jugador abajo a la izquierda muestra solo nombre y conteo de cartas (sin avatar).
  * Botón `PASAR` ubicado exactamente encima del botón circular `¡UNO!` a la derecha.
* **Arrastre bidireccional y prevención de envíos duplicados:**
  * Arrastrar desde el **mazo hacia la mano** roba una carta tanto con ratón como en modo táctil.
  * Arrastrar una **carta jugable desde la mano hacia el pozo** la descarta (o abre el selector de color si es comodín), mientras que las cartas no jugables no pueden descartarse.
  * Hacer doble clic/tap rápido o arrastrar y soltar velozmente **nunca dispara `PLAY_CARD` ni `DRAW_CARD` duplicados**: `isSubmitting` y la validación de fase (`AWAITING_ACTION` / `DRAWN_PLAYABLE_WINDOW`) bloquean nuevos envíos hasta recibir `STATE_UPDATE` o `ACTION_ERROR`.
* **Botón `¡UNO!` completo:**
  * Se habilita únicamente con **2 cartas y al menos 1 jugable** como pre-aviso antes del descarte (emitiendo `CALL_UNO` automáticamente tras descartar; si no se pulsa antes, el jugador queda vulnerable a ser atrapado).
  * Se habilita cuando un **rival tiene 1 carta sin cantar `UNO`** para despachar `CATCH_UNO`.
* **Responsividad:** El tablero cabe completamente en pantalla (`100dvh`) sin scroll vertical indeseado tanto en resolución móvil (`360x800`) como escritorio (`1280x720+`).

---

## 7. Flujo de Trabajo Recomendado en VS Code

1. Crear `apps/web/src/styles/tokens.css`, `menu.css` y `board.css` definiendo el layout responsivo en `100dvh` y el diseño visual de las cartas DOM.
2. Implementar `apps/web/src/ui/cardDom.ts` para renderizar tanto las cartas de juego como las 6 cartas decorativas del menú.
3. Implementar `apps/web/src/ui/dragController.ts` con Pointer Events, puntero único (`activePointerId`) y bloqueo `isSubmitting` para ambos flujos de arrastre (`Mazo -> Mano` y `Carta Jugable -> Pozo`).
4. Implementar `apps/web/src/ui/renderMenu.ts` y `apps/web/src/ui/renderBoard.ts` conectados a `LocalGameRunner` (Etapa 2) y listos para `wsClient.ts` (Etapa 4).
5. Integrar el flujo completo en `apps/web/src/main.ts` y probar en local con `npm run dev:web` tanto en vista escritorio como en modo dispositivo móvil de DevTools (incluyendo pruebas de doble clic rápido).