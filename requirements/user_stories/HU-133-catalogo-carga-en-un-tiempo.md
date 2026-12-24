# HU-133 · Catálogo: Servicios y Productos se dibujan una sola vez

**Como** administradora, **quiero** que al abrir Servicios o Productos la pantalla aparezca de una vez, **para** no ver la lista armarse en dos o tres pasos.

## Qué pasaba

La pantalla cargaba en cadena: un spinner de pantalla completa (categorías, servicios e impuestos); después la primera página de la lista, que esperaba 350 ms de pausa (pensada para el buscador) y mostraba un segundo spinner; y por último los % de comisión, que aparecían de golpe sobre las filas ya dibujadas.

## Criterios de aceptación

- **AC1** — Servicios: la lista aparece de una vez, ya con el % de cada servicio; no se dibuja sin los % ni desaparece una vez mostrada.
- **AC2** — Productos: lo mismo.
- **AC3** — El buscador y los filtros siguen funcionando; solo al escribir hay una pausa de 350 ms para no pedir en cada tecla.

## Cómo se resuelve

`CatalogItemsPage.tsx` muestra un único spinner hasta tener la lista y los % (y a que las funciones del salón estén cargadas, con el nuevo `useFeatureFlagsReady`). La pausa de 350 ms queda solo para cuando cambia el texto de búsqueda.

## Pruebas

- Playwright: `e2e/tests/hu-133-catalogo-carga-en-un-tiempo.spec.ts` (AC1–AC3); con la respuesta de los % atrasada 1,2 s, AC1 y AC2 fallan sin la corrección.
- Specs existentes del catálogo: `hu-com-40`, `hu-32`, `hu-04`, `tablas-fondo-blanco`, `servicio-producto-solapas`, `hu-fte-01`.
