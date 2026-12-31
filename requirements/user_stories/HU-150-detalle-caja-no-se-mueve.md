# HU-150 · Detalle de la caja: el diálogo no se mueve al cambiar de filtro

**Como** administradora **quiero** que el diálogo «Comprobantes de la caja» se quede quieto cuando cambio de filtro
(«Todos», «Efectivo», «Tarjeta», «Con propina») o busco, **para** no perder de vista el botón que acabo de tocar.

## Qué pasa hoy

- El diálogo se centra en la pantalla y su alto depende de cuántas filas tiene el filtro. Al pasar de «Todos» a un filtro con
  menos filas el diálogo se achica y, como está centrado, **todo se mueve**: el título, las tarjetas y los botones de filtro
  cambian de lugar bajo el dedo.

## Criterios de aceptación

1. **Tamaño fijo.** Cambiar entre «Todos», «Efectivo», «Tarjeta» y «Con propina», o escribir en el buscador, no cambia la
   posición ni el alto del diálogo: el título, las tarjetas y los botones de filtro quedan donde estaban.
2. **El total queda abajo.** Con pocas filas, la fila de «Total» se mantiene al pie de la tabla y el espacio sobrante queda
   entre las filas y el total, en vez de achicar el diálogo.
3. **Si hay más filas, crece.** Si una lista más larga (por ejemplo, al pulsar «Mostrar más») necesita más alto, el diálogo
   crece una vez y ya no vuelve a achicarse mientras está abierto.
4. **Lo demás no cambia.** Datos, textos, filtros, búsqueda y totales siguen igual.

## Fuera de alcance

- Cambiar el diálogo base del sistema de diseño (centrado vertical).

## Verificación

- Playwright `hu-150-detalle-caja-no-se-mueve.spec.ts` (criterios 1 a 3); `hu-115-detalle-de-la-caja.spec.ts` debe seguir pasando.
