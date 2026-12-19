# HU-91 — «Qué se reserva»: «Servicios» como lista de categorías y detalle

**Como** administradora del salón, **quiero** elegir qué servicios se ofrecen online desde una lista de
categorías y el detalle de la que elijo **para** no recorrer cientos de servicios de corrido, y que «Servicios»
funcione igual que «Profesionales».

Mockups: opción C de https://claude.ai/artifact/Q3fzhrYhE1oiwAKtYLNqhy. Disparador: el asistente de 3 pasos de
[HU-89](HU-89-reservas-online-que-se-reserva-asistente.md) no convenció; se pidió volver a las dos secciones de
[HU-87](HU-87-reservas-online-que-se-reserva-por-secciones.md) —«Profesionales» estaba bien— y mejorar solo la
selección de categorías y servicios. **Reemplaza a HU-89** y a la sección «Servicios» de HU-87.

## Contexto

Es solo presentación: la pantalla edita el mismo borrador de siempre (qué servicios se ofrecen, qué profesionales
se pueden elegir y qué servicios hace cada una) y se guarda con el mismo «Guardar cambios». No hay cambios en el
backend ni en la API. «Profesionales» queda exactamente como en HU-87. Los botones de la tarjeta de estado
(HU-88) vuelven a abrir las secciones «Servicios» y «Profesionales».

**Orden de las categorías:** alfabético sin distinguir tildes ni mayúsculas, luego los servicios «Sin
categoría» y, siempre al final, «Tratamientos» (separada por un divisor «Al final»).

## Criterios de aceptación

1. **Dos secciones.** «Qué se reserva» tiene las secciones «Servicios» (con «N de M» ofrecidos) y
   «Profesionales» (con cuántas hay); «Servicios» es la que abre primero.
2. **Lista de categorías.** «Servicios» muestra a la izquierda una fila por categoría con su casilla, su nombre y
   «X de Y se ofrecen», en el orden descrito arriba (con «Tratamientos» al final). A la derecha, el detalle de la
   categoría elegida (por defecto, la primera): sus servicios como tarjetas con casilla, nombre y duración.
3. **Casilla de la categoría.** Ofrece todos sus servicios, o los quita todos si ya se ofrecían todos; muestra
   «algunos» (estado intermedio) cuando solo se ofrece una parte, tanto en la lista como en el detalle.
4. **Detalle.** Tiene un buscador «Buscar en <categoría>», el interruptor «Solo los que se ofrecen» y los botones
   «Todos» / «Ninguno», que actúan sobre lo que se ve (lo que dejó el buscador).
5. **Buscar categorías.** El buscador de la lista encuentra por nombre de categoría o de servicio, sin distinguir
   tildes ni mayúsculas, elige sola la primera categoría que coincide y, si nada coincide, lo dice.
6. **Categorías largas.** Si una categoría tiene más de 12 servicios muestra los primeros 12, «Se ven 12 de N» y un
   botón «Ver los N servicios» que muestra todos.
7. **«Profesionales» sin cambios.** Lista con lo que hace cada una y detalle por categoría, «Copiar de otra
   profesional», lo que no se ofrece no aparece (y se quita de todas), y se guarda con el «Guardar» de la pantalla
   (recargar conserva, «Descartar» deshace).
8. **Celular.** «Servicios» y «Profesionales» son dos pasos: la lista y el detalle con un botón para volver; la
   página no tiene scroll horizontal.
9. **Tema oscuro.** Las dos secciones se leen en tema oscuro.
10. **Sin saltos.** En pantallas anchas, cambiar entre una categoría corta (2 o 3 servicios) y una larga (12 o más) no
    cambia el alto de la sección ni el de la página: la pantalla no se mueve al elegir otra categoría.

## Fuera de alcance

- Cambiar cómo se guarda lo que se reserva (backend / API).
- Perfiles rápidos («Peluquería», «Uñas y estética»): las categorías son datos de cada salón.

## Pruebas

`e2e/tests/hu-91-reservas-online-categorias-lista-y-detalle.spec.ts` (un test por criterio; el 7 son varios tests
porque «Profesionales» se prueba por partes) y `src/frontend/src/components/BookingCatalogSection.test.tsx`
(unitarias). Los botones de la tarjeta de estado los prueba `hu-88-reservas-online-estado-con-pasos.spec.ts`.
