# Reglas y Planificación del Proyecto: UNO Multijugador Online y Local

Este documento define las reglas técnicas, restricciones de arquitectura, reglas de negocio del juego y la hoja de ruta oficial para el desarrollo del proyecto **UNO-online**.

---

## 1. Visión General y Restricciones Técnicas

El objetivo es construir un videojuego de cartas tipo **UNO** ligero, rápido y responsivo,
con soporte para **modo local contra bots** (100% en el cliente) y
**modo multijugador online** en tiempo real.

### Stack Tecnológico Obligatorio
* **Lenguaje:** **TypeScript estricto** (`"strict": true`) compartido entre frontend y backend.
* **Frontend:** HTML5 semántico, CSS3 moderno (Grid/Flexbox) y TypeScript compilado a JavaScript Vanilla.
* **Prohibido:** Frameworks pesados (React, Vue, Angular, etc.), librerías de UI y motores gráficos o `<canvas>` (nada de Phaser, PixiJS, etc.). Toda la interfaz y las cartas deben ser elementos **DOM ligeros** estilizados con CSS.
* **Backend (Modo Online):** Cloudflare Workers con **Durable Objects** y **WebSockets hibernables**, operando estrictamente dentro de los límites de la capa gratuita (**Free Tier**) de Cloudflare.
* **Entorno Local:** Desarrollo, compilación y pruebas integradas en **Visual Studio Code** mediante `wrangler` y `vite`.

---

## 2. Reglas de Arquitectura y Código

1. **Monorepo Ligero (`workspaces`):**
   * `packages/shared`: Contiene exclusivamente tipos compartidos, el motor de reglas puro del UNO y la lógica de decisión de los bots. No debe importar APIs del DOM ni de Cloudflare Workers.
   * `apps/web`: Contiene la interfaz de usuario, estilos CSS, el controlador de partidas locales y el cliente WebSocket.
   * `apps/worker`: Contiene el Worker enrutador y el Durable Object (`GameRoomDO`) que actúa como autoridad de las partidas online.
2. **Motor de Reglas Puro y Determinista:**
   * Las transiciones de estado deben ser funciones puras que reciben `(state, action)` y devuelven el nuevo estado o un error tipado.
   * En modo online, el servidor nunca envía las cartas de un jugador a sus rivales; cada cliente recibe únicamente una vista filtrada (`PlayerView`) con su propia mano y el conteo de cartas de los demás.
3. **Optimización de Recursos (Cloudflare Free Tier):**
   * El estado activo de la partida reside en memoria dentro del Durable Object.
   * La persistencia en SQLite del Durable Object se limita a hitos clave (creación de sala, inicio/fin de partida o desconexión crítica) para minimizar escrituras.
   * Los WebSockets deben utilizar la API de hibernación (`ctx.acceptWebSocket`) y evitar `setTimeout` en memoria dentro del Worker (usar *Durable Object Alarms* para expiración de salas).
   * Los mensajes WebSocket deben validarse mediante guardianes de tipo en TypeScript antes de ejecutarse.

---

## 3. Reglas de Juego del UNO Implementadas

Para garantizar consistencia entre el modo local y el online, el motor compartirá exactamente estas reglas:

1. **Composición del Mazo (124 cartas):**
   * **4 colores:** Rojo (`RED`), Azul (`BLUE`), Verde (`GREEN`), Amarillo (`YELLOW`).
   * **Cartas numéricas:** Un `0` y dos copias del `1` al `9` por cada color (76 cartas).
   * **Cartas de acción por color (2 de cada una por color):**
     * **Salta (`SKIP`):** El siguiente jugador pierde su turno.
     * **Reversa (`REVERSE`):** Invierte el sentido de la ronda (horario/antihorario). En partidas de **2 jugadores**, actúa como un *Salta*.
     * **Toma Dos (`DRAW_TWO`):** El siguiente jugador roba 2 cartas y pierde su turno.
     * **Toma Tres (`DRAW_THREE`):** El siguiente jugador roba 3 cartas y pierde su turno.
     * **Todos Toman (`ALL_DRAW_ONE`):** Todos los jugadores roban 1 carta, excepto quien jugó la carta.
   * **Comodines (4 de cada uno, sin color inicial):**
     * **Comodín de Color (`WILD`):** El jugador elige el nuevo color activo.
     * **Comodín Toma Cuatro (`WILD_DRAW_FOUR`):** El jugador elige el nuevo color activo y el siguiente jugador roba 4 cartas y pierde su turno.
2. **Preparación y Turnos:**
   * Se reparten **7 cartas** a cada jugador (de 2 a 4 jugadores por partida en modo local contra bots y de 2 a 9 jugadores por partida en modo online contra usuarios reales).
   * Se voltea la primera carta del mazo para iniciar el pozo de descarte (si es un comodín `+4`, se devuelve al mazo y se saca otra).
   * En su turno, el jugador debe jugar una carta que coincida en **color**, **número/símbolo** con la carta superior del pozo, o jugar un **comodín**.
   * Si no tiene carta jugable (o decide no jugar), roba **1 carta** del mazo: si esa carta es válida, puede jugarla inmediatamente o pasar turno.
3. **Regla del "¡UNO!" y Victoria:**
   * Cuando un jugador queda con **2 cartas** (una carta debe ser jugable), debe activar el aviso de **UNO** (presionar el botón **UNO**) antes de descartarse, luego cuando se descarta se activa `CALL_UNO`(sí y sólo sí se presionó el botón) y debe aparecer el mensaje `UNO` en la pantalla indicando que tiene sólo una carta (visible para todos lo jugadores). Si otro jugador lo atrapa antes del siguiente turno sin haberlo cantado (o sea que no presionó el botón **UNO** y se descartó y quedó con una carta), recibe una penalización de **2 cartas**.
   * Gana la partida el primer jugador que se quede con **0 cartas** en su mano.

---

## 4. Requerimientos de Interfaz (UI/UX)

1. **Pantalla de Inicio:**
   * Carga instantánea y diseño minimalista.
   * **Jugar vs. Bots:** Inicia una partida local sin uso de red.
   * **Jugar Online:** Permite crear una sala (generando un código corto único) o unirse introduciendo un código y un nombre de jugador.
2. **Tablero de Juego (Responsivo PC y Móvil):**
   * **Zona Superior Central:** Paneles compactos de los rivales con nombre, contador de cartas restantes e indicador visual de turno activo.
   * **Zona Central:** Mazo de robo interactivo, pozo de descarte visible y flecha/indicador del sentido de la ronda, con un indicador de color oculto (visible cuando se selecciona el color luego de usar un comodín: `WILD` ó `WILD_DRAW_FOUR`; y oculto nuevamente luego de jugar una carta jugable).
   * **Zona Inferior Central:** Mano del jugador local con cartas DOM interactivas, resaltado de cartas jugables, selector de color para comodines y botón de **¡UNO!**.

---

## 5. Etapas de Desarrollo (Roadmap)

### Etapa 1: Contratos Tipados y Motor de Reglas (`packages/shared`)
* [ ] Definir tipos de cartas, colores, jugadores, estado de partida (`GameState`, `PlayerView`) y protocolos WebSocket (`ClientMessage`, `ServerMessage`).
* [ ] Implementar creación y barajado del mazo de 124 cartas y reparto inicial.
* [ ] Implementar validación de jugadas, efectos de cartas especiales (`SKIP`, `REVERSE`, `DRAW_TWO`, `DRAW_THREE`, `ALL_DRAW_ONE`, `WILD`, `WILD_DRAW_FOUR`), robo, reciclaje del pozo cuando se agota el mazo y condición de victoria.
* [ ] Escribir pruebas unitarias con Vitest para cubrir todas las reglas y casos borde.

### Etapa 2: Inteligencia Artificial Básica y Modo Local (`packages/shared` + `apps/web`)
* [ ] Implementar la política de decisión de los bots (`botPolicy.ts`): selección de carta válida y elección del color mayoritario en su mano al jugar comodines.
* [ ] Crear el controlador local (`localRunner.ts`) para ejecutar partidas completas de 1 humano vs. 1–3 bots en el navegador.

### Etapa 3: Interfaz DOM y Diseño Responsivo (`apps/web`)
* [ ] Maquetar la Pantalla de Inicio (selector de modo local/online y gestión de códigos de sala).
* [ ] Construir el tablero en HTML5/CSS3 con las tres zonas principales (rivales arriba, mesa al centro, mano abajo) adaptado a pantallas táctiles y de escritorio.
* [ ] Crear el renderizador de cartas mediante elementos DOM y CSS puro (sin imágenes pesadas ni `<canvas>`), incluyendo el modal de selección de color y el botón de ¡UNO!.

### Etapa 4: Backend en Tiempo Real (`apps/worker`)
* [ ] Configurar `wrangler.jsonc` con el binding del Durable Object (`GameRoomDO`) y soporte de migraciones SQLite.
* [ ] Implementar los endpoints HTTP para crear/validar salas y actualizar conexiones a WebSocket.
* [ ] Implementar `GameRoomDO` usando WebSockets hibernables (`ctx.acceptWebSocket`), validación estricta de mensajes y envío de vistas filtradas (`PlayerView`) por jugador.

### Etapa 5: Pruebas Multijugador, Optimización y Despliegue
* [ ] Probar partidas simultáneas en local desde VS Code usando múltiples ventanas/navegadores contra `wrangler dev` + `vite`.
* [ ] Verificar reconexión de clientes, manejo de desconexiones y limpieza automática de salas inactivas mediante alarmas.
* [ ] Auditar consumo de mensajes y memoria para asegurar cumplimiento con el Free Tier de Cloudflare y desplegar a producción.