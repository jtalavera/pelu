# HU-127 · Las tablas no saltan de lugar al filtrar

**Como** usuario del salón, **quiero** que al tocar un filtro, una pestaña o el paginador de una lista la pantalla no se mueva, **para** ver el resultado sin tener que volver a buscar el botón que acabo de tocar.

## Qué pasaba

Al pasar de «Todas» a «Pagadas» en Movimientos la lista queda con muy pocas filas. La página se vuelve más corta y el navegador la "tira" hacia arriba: los botones que se acababan de tocar se desplazaban en la pantalla. Lo mismo ocurría en cualquier lista con filtros, buscador o paginador.

## Criterios de aceptación

- **AC1** — En Movimientos, al pasar de «Todas» a «Pagadas» (sin filas), el chip tocado queda en el mismo lugar de la pantalla (±2 px).
- **AC2** — Volver a «Todas» también deja los chips quietos, y repetir el cambio varias veces no acumula saltos.
- **AC3** — El paginador («Siguiente», que deja una página de 2 filas) deja el botón donde estaba.
- **AC4** — «Filas por página» (10 → 25) deja el selector quieto.
- **AC5** — En el celular se cumple lo mismo y no aparece desborde horizontal.
- **AC6** — En Clientes, al cambiar el filtro («Activos» ↔ «Todos») el chip queda donde estaba.
- **AC7** — En el detalle de una liquidación (tabla de líneas) los chips de tipo, el buscador y el paginador también quedan quietos.
- **AC8** — El mismo comportamiento se aplica a las demás listas con filtros, buscador o paginador: Liquidar, Reportes y Reglas de comisión, Movimientos, historial de comprobantes y de cajas, hoy en Facturación, Clientes y clientes inactivos, Profesionales, Catálogo, fichas de servicio, Propinas, registro de auditoría, avisos a clientes y numeración inutilizada.
- **AC9** — Solo se corrige el movimiento cuando el cambio viene de un toque o una tecla de la persona; una actualización de datos en segundo plano no mueve la pantalla.

## Cómo se resuelve

Un hook compartido (`useKeepScrollOnChange`) recuerda el último control tocado y, cuando cambia la lista, devuelve la pantalla para que ese control siga en el mismo lugar. Si la página quedó demasiado corta para poder desplazarse tanto, mantiene la altura de la lista mientras dura ese cambio (y la suelta en el siguiente).

## Pruebas

- Playwright: `e2e/tests/comisiones/hu-127-tablas-no-saltan-al-filtrar.spec.ts` (AC1–AC7; AC8 comparte el hook).
- Vitest: `src/frontend/src/hooks/useKeepScrollOnChange.test.tsx` (AC9 y la lógica del ajuste).
