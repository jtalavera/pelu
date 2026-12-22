# HU-124 · Hoy: la lista de «Turnos de hoy» alineada

**Como** administradora,
**quiero** que los turnos de «Hoy» se lean como una tabla ordenada — cada dato siempre en el mismo lugar —,
**para** recorrer la lista de un vistazo sin que cada fila empiece en un lugar distinto.

## Qué pasaba

- El estado aparecía dos veces: una etiqueta pegada al nombre («Completado · sin cobrar») y otra vez como primeras palabras de la
  segunda línea («Completado · Corte… · profesional»).
- El texto de cada fila arrancaba en un lugar distinto según el estado, y los botones tenían anchos distintos («Ir a la ficha» frente
  a «Crear o asignar ficha»), así que el borde derecho quedaba irregular.
- La flecha de «Cobrados» y «Sin atender» no caía bajo los botones.

## Criterios de aceptación

1. **Una sola pastilla de estado por turno**, en su propia columna: Pendiente (gris), Confirmado (celeste), En curso · ahora (celeste),
   Completado · sin cobrar (ámbar), Cobrado (verde), Cancelado / No asistió (gris). El estado ya no se repite junto al nombre ni en la
   segunda línea.
2. **Columnas fijas** en pantalla ancha: hora · cliente (con «servicio · profesional» debajo, en una línea con «…» si no entra y el
   texto completo al apoyar el mouse) · pastilla · acción. Todas las filas —por atender, cobrados y sin atender— caen en las mismas
   columnas.
3. **Todos los botones de acción miden lo mismo** y su borde derecho coincide en todas las filas; la flecha de «Cobrados» y de «Sin
   atender» cae sobre ese mismo borde. El texto más largo («Crear o asignar ficha») entra sin cortarse.
4. **Celular (390 px)**: cada turno se apila siempre en el mismo orden — nombre completo, pastilla, «servicio · profesional» y el botón a
   todo el ancho (44 px de alto) —; el nombre no se corta y no hay desplazamiento horizontal.
5. Textos en español e inglés; tema claro y oscuro (la pastilla es la `StatusPill` del sistema, el color nunca va solo).

## Verificación

- Vitest `DashboardPage.test.tsx`.
- Playwright `hu-124-hoy-turnos-alineados.spec.ts` (criterios 1–4); `inicio-listas-panel`, `hu-122-hoy-turnos-sin-atender`,
  `hu-03-dashboard-principal`, `inicio-detalle-turno` y `turno-ficha-circuito` siguen verdes con el nuevo marcado.
