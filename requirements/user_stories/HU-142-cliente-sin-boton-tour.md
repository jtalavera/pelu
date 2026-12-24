# HU-142 · La ventana del cliente sin el botón «?» / «Tour»

**Como** administradora, **quiero** que la ventana del cliente no tenga el botón «? Tour», **para** que no ocupe lugar ni distraiga.

## Qué pasaba

Arriba de la ventana había un botón «? Tour» que ocupaba una fila entera, y el interruptor «Activo» quedaba solo en otra fila encima de «11 visitas · Última visita».

## Criterios de aceptación

- **AC1 · Sin botón.** La ventana del cliente no muestra ningún botón «?» ni «Tour».
- **AC2 · Más compacta.** El interruptor «Activo» queda en la misma línea que «N visitas · Última visita» (a la derecha); en el celular, si no entra, baja a la línea de abajo. La ventana sigue teniendo el tamaño fijo de HU-139.
- **AC3 · El recorrido no se pierde.** Sigue arrancando solo la primera vez que se abre la ficha de un cliente; al saltarlo o terminarlo queda como visto y no vuelve a salir.

## Notas

- Se quitó el botón y su conexión con el recorrido (`ClientDetailPage`); el recorrido sigue registrado con `useTour("client-detail", …)`, que lo inicia solo la primera vez.
- Reemplaza el AC3 de HU-139 (el botón con borde).
- Pruebas: `e2e/tests/hu-142-cliente-sin-boton-tour.spec.ts`; se ajustaron `hu-70` (AC15) y `rt-09`, que iniciaban el recorrido con el botón.
