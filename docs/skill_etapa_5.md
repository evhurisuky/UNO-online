# Skill — Etapa 5: Pruebas Multijugador, Optimización y Despliegue

## 1. Propósito de la Etapa

Validar de extremo a extremo el sistema completo (**UNO-online** en modo local contra **1–3 bots** para **2–4 jugadores** y en modo multijugador online para **2–9 jugadores reales**), verificar la reconexión y el manejo de desconexiones mediante **Durable Object Alarms**, auditar el consumo de recursos para asegurar el cumplimiento con la **capa gratuita (Free Tier) de Cloudflare** y ejecutar el despliegue a producción desde **Visual Studio Code**.

> **Restricción crítica (Cloudflare Free Tier y Reglas Vigentes):**
> * Todo el backend debe operar estrictamente dentro de los límites del **Free Tier** de Cloudflare: **WebSockets hibernables** (`ctx.acceptWebSocket`), cero `setTimeout` en memoria dentro del Worker, **Durable Object Alarms** (`ctx.storage.setAlarm`) para expiración/limpieza y persistencia mínima en SQLite (`ctx.storage.sql`) limitada a hitos clave.
> * El motor compartido (`packages/shared`) opera con el mazo de **124 cartas** (incluyendo `DRAW_THREE` y `ALL_DRAW_ONE`), el modo local admite **2 a 4 jugadores** (1 humano + 1–3 bots) y el modo online admite **2 a 9 jugadores** humanos (sin bots).
> * La interfaz (`apps/web`) se mantiene en HTML5 semántico, CSS3 y TypeScript estricto compilado a JS Vanilla, sin frameworks pesados ni `<canvas>`.

---

## 2. Alcance de Archivos en la Etapa 5

```text
uno-monorepo/
├── package.json                       # Scripts de verificación, pruebas, auditoría y despliegue
├── apps/
│   ├── web/
│   │   └── src/
│   │       ├── client/
│   │       │   ├── localRunner.ts     # Verificación de limpieza de timers y modo local (2–4 jugadores)
│   │       │   └── wsClient.ts        # Reconexión automática con sesión persistida y manejo de desconexión
│   │       ├── ui/
│   │       │   └── renderBoard.ts     # Validación visual en modo local (hasta 3 rivales) y online (hasta 8 rivales en 2 filas de 4)
│   │       └── styles/
│   │           └── board.css          # Ajustes finales responsivos en 100dvh sin scroll indeseado
│   └── worker/
│       ├── wrangler.jsonc             # Configuración final de Worker, binding GAME_ROOMS, SQLite v1 y assets
│       ├── src/
│       │   ├── index.ts               # Verificación de rutas HTTP y upgrade WebSocket
│       │   └── GameRoomDO.ts          # Validación de reconexión, gracia por desconexión y limpieza con alarmas
│       └── test/
│           └── multiplayer.test.ts    # Pruebas de integración multijugador (incluyendo hasta 9 jugadores, reconexión y alarmas)
```

---

## 3. Pruebas Multijugador Simultáneas en Local (VS Code)

### A. Ejecución Local con `wrangler dev` + `vite`
1. Levantar los servicios de desarrollo desde VS Code (`npm run dev`), conectando `vite` (`localhost:8787`) con `wrangler dev` (`localhost:8787`) mediante proxy para `/api/*` y `/ws/*`.
2. Comprobar que el Menú Principal carga al instante (abanico de 6 cartas en la parte central superior, título `UNO` al centro y los 4 botones: `Jugar`, `Multijugador`, `Configuración`, `Ayuda`) y que las partidas locales (`2–4` jugadores) funcionan sin tráfico de red.

### B. Escenarios de Prueba Simultánea con Múltiples Ventanas/Navegadores
1. **Partida de 2 jugadores online:** Validar la regla de `REVERSE` actuando como `SKIP` (tanto en carta inicial como en jugada), la regla de `¡UNO!` (pre-aviso con 2 cartas + 1 jugable y `CATCH_UNO`) y el flujo de robo/paso (`PASAR`).
2. **Partida de 4 a 9 jugadores online (hasta capacidad máxima de 9):** Abrir múltiples ventanas/pestañas o contextos de navegador unidos al mismo código de sala de 6 caracteres y verificar:
   * Que los **8 recuadros de rivales** en la zona superior central (dispuestos en dos filas de 4) muestren únicamente nombre, cantidad de cartas e indicador de turno/estado `UNO` sin desbordar ni generar scroll vertical en `100dvh` (en escritorio y móvil).
   * Que el mazo de **124 cartas** y el reciclaje del pozo (conservando `topDiscard` y reiniciando `color: null` en comodines reciclados) funcionen sin errores ante robos, `DRAW_THREE`, `ALL_DRAW_ONE` y `WILD_DRAW_FOUR`.
   * Que cada cliente reciba únicamente su `PlayerView` filtrada y jamás las manos de los rivales.

### C. Pruebas Automatizadas de Integración (`apps/worker/test/multiplayer.test.ts`)
* Probar creación de sala, validación de estado (`404` / `409` cuando está llena `9/9` o ya iniciada), inicio de partida por el anfitrión (`2–9` jugadores) y ejecución de jugadas válidas/inválidas.
* Verificar reconexión de un jugador tras desconexión y ejecución de `alarm()` para limpieza de salas.

---

## 4. Reconexión, Manejo de Desconexiones y Limpieza con Alarmas

1. **Reconexión de Clientes (`wsClient.ts` + `GameRoomDO.ts`):**
   * Al conectarse o unirse, el cliente conserva los datos de sesión necesarios (`roomCode`, `playerId`, `sessionToken`) para reintentar la conexión ante caídas breves o recargas de página.
   * `GameRoomDO` identifica al remitente mediante las etiquetas (`tags`) del socket hibernable y reasocia la sesión válida al asiento correspondiente, enviando el `STATE_UPDATE` actualizado.
2. **Desconexiones durante la Sala o Partida:**
   * En `LOBBY`, si un jugador se desconecta, se actualiza el estado de la sala (reasignando anfitrión si correspondía) y se notifica a los demás miembros.
   * En `PLAYING`, si un jugador se desconecta, se notifica `PLAYER_DISCONNECTED` y se programa una alarma (`ctx.storage.setAlarm`) para gestionar la ventana de gracia y resolver la continuidad o cierre de la sala sin usar `setTimeout`.
3. **Limpieza Automática de Salas Inactivas:**
   * Mediante `alarm()`, eliminar los datos almacenados (`await this.ctx.storage.deleteAll()`) cuando una sala en `LOBBY` expire por inactividad o cuando una partida `FINISHED` cumpla su ventana de retención, evitando acumulación de almacenamiento en el Free Tier.

---

## 5. Auditoría de Consumo (Free Tier) y Despliegue a Producción

1. **Auditoría de Recursos antes del Despliegue:**
   * **Sin polling ni `setTimeout` en Worker:** Toda comunicación en partida ocurre por WebSockets hibernables (`ctx.acceptWebSocket`) y toda temporización/expiración en el DO usa `alarm()`.
   * **SQLite en hitos clave:** Verificar que `ctx.storage.sql` se escriba únicamente en hitos clave (creación de sala, inicio de partida, desconexión crítica o finalización) y se limpie con `deleteAll()`.
   * **Ligereza del frontend:** Confirmar que no existen frameworks pesados ni `<canvas>` y que el código compila limpiamente en TypeScript estricto (`"strict": true`).
2. **Despliegue desde Visual Studio Code:**
   * Ejecutar verificaciones de tipos, pruebas y compilación (`npm run typecheck`, `npm run test`, `npm run build`).
   * Desplegar el Worker, el Durable Object (`GameRoomDO` con migración SQLite) y los assets estáticos de `apps/web` mediante `wrangler deploy`.
   * Probar en producción sobre la URL desplegada (`*.workers.dev`) tanto en escritorio como en dispositivo móvil.

---

## 6. Criterios de Aceptación para Completar la Etapa 5

* `npm run typecheck`, `npm run test` y el build de producción completan sin errores.
* Las partidas locales (`2–4` jugadores con `1–3` bots) y las partidas online (`2–9` jugadores reales) funcionan de principio a fin con el mazo de **124 cartas** y todas las reglas vigentes.
* La interfaz se adapta en `100dvh` sin scroll indeseado en escritorio y móvil, incluyendo hasta 8 rivales en modo online (dos filas de 4).
* Se verifica la reconexión de clientes, el manejo de desconexiones y la limpieza automática de salas mediante **Durable Object Alarms** sin `setTimeout` en el Worker.
* La aplicación queda desplegada y operativa en el entorno de producción de Cloudflare dentro del Free Tier.