# HU-148 · Agenda: el estado va a la izquierda en todas las tarjetas

> Pedido de la usuaria tras HU-145: «unifica el estado a la izquierda en todas las tarjetas».

**Como** administradora o profesional **quiero** que el estado de cada turno esté siempre en el mismo lado de la tarjeta,
**para** recorrer la agenda de arriba abajo y leer los estados en una sola columna, haya o no turnos superpuestos.

## Qué pasa hoy

- Desde HU-145 las tarjetas angostas (dos turnos lado a lado) empiezan por el estado y la hora, pero las de ancho completo
  siguen con la hora, el nombre y, al final a la derecha, el estado. En una misma columna se ven tarjetas con el estado a la
  izquierda y otras con el estado a la derecha.

## Criterios de aceptación

1. **Estado primero en toda tarjeta.** En la tarjeta de ancho completo (un solo turno) la primera línea empieza por el
   **estado** (el mismo icono de siempre), luego la **hora** y luego el **nombre**.
2. **Cumpleaños y campana a la derecha.** En la tarjeta de ancho completo el cumpleaños y la campana de aviso enviado se
   quedan al final de la línea, a la derecha del nombre, y dejan de compartir ese lado con el estado.
3. **Lo demás no cambia.** La tarjeta angosta y la tarjeta de grupo de HU-145, el alto de la tarjeta, el reparto en carriles,
   los colores por profesional, el detalle al pasar el mouse, la búsqueda, el modo oscuro y el celular siguen igual.

## Fuera de alcance

- Cambiar la tarjeta angosta o la de grupo.

## Verificación

- Playwright `hu-148-agenda-estado-a-la-izquierda.spec.ts` (criterios 1 a 3).
- Se mantiene `hu-145-agenda-turnos-superpuestos.spec.ts` (tarjeta angosta y grupo).
