# HU-145 · Agenda: turnos superpuestos que se leen bien

> Mockup aprobado: «Agenda: turnos superpuestos» (casos 1 a 3). El caso 4 (3 tarjetas lado a lado en columnas anchas) queda fuera.

**Como** administradora o profesional **quiero** ver el estado de cada turno aunque haya varios a la misma hora, **para**
saber de un vistazo cuáles están confirmados, pendientes, en curso o cobrados sin abrir cada uno.

## Qué pasa hoy

- Con **dos** turnos superpuestos, cada tarjeta mide la mitad de la columna (unos 70 px). La hora, el punto «Online», la
  campana de aviso, el cumpleaños y el estado compiten por ese ancho y el estado, que va al final, es lo que se corta.
- Con **tres o más** se apilan en una tarjeta «N turnos · hora» que abre la lista. La tarjeta muestra los primeros nombres y
  unas barritas de colores, pero no dice en qué estado está cada turno.

## Criterios de aceptación

1. **Estado primero en la tarjeta angosta.** En una tarjeta de dos turnos lado a lado, la primera línea es el **estado**
   (el mismo icono de siempre) y la **hora**; el **nombre** va en su propia línea debajo. El estado se ve completo aunque
   el turno sea online, tenga aviso enviado o sea cumpleaños de la clienta.
2. **Qué se queda y qué se mueve.** El punto «Online» queda al final de la línea del nombre. La campana (aviso enviado) y el
   cumpleaños dejan de dibujarse en la tarjeta angosta; siguen en el detalle que se abre al pasar el mouse, en el panel del
   turno y en el nombre accesible de la tarjeta. Las tarjetas de un solo turno (ancho completo) no cambiaron en HU-145; HU-148 les pasó el estado a la izquierda.
3. **Resumen del grupo.** La tarjeta de grupo (3 o más a la misma hora) muestra el título «N turnos · hora» y, debajo, cuántos
   hay en cada estado (confirmado, pendiente, en curso, realizado sin cobrar, cobrado), cada uno con su icono y su número; solo
   aparecen los estados que hay. Ya no lista nombres ni barritas.
4. **Franja por profesional.** El borde izquierdo de la tarjeta de grupo se parte en un tramo por profesional del grupo, con el
   color de cada una (un solo color si es una).
5. **Lista del grupo.** Al hacer clic se abre la misma lista de siempre; cada fila empieza con el **estado**, luego la hora, la
   clienta, el servicio y la profesional.
6. **Lo demás no cambia.** Alto de la tarjeta, reparto en carriles (hasta 2 lado a lado), agrupación desde 3, hover, búsqueda
   que atenúa, colores por profesional, modo oscuro y celular siguen igual.

## Fuera de alcance

- Mostrar 3 tarjetas lado a lado en columnas anchas (caso 4 del mockup).
- Cambiar la tarjeta de ancho completo o la vista de lista.

## Verificación

- Vitest `CalendarPage.test.tsx` (criterios 1 a 5).
- Playwright `hu-145-agenda-turnos-superpuestos.spec.ts` (criterios 1 a 6) y los specs de agenda que ya existían.
