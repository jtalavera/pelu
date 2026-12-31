# HU-149 · Detalle de comprobante: el monto en una franja propia

> Mockup aprobado: «Detalle de comprobante: monto con nombre largo», propuesta C.

**Como** administradora **quiero** que el monto del comprobante no dependa del largo del nombre, **para** que el
encabezado no deje un hueco ni cambie de forma cuando el cliente tiene un nombre largo.

## Qué pasa hoy

- El monto («Factura 650.000» y «+ Registrar propina») va arriba a la derecha, al lado del nombre. Con un nombre largo, como
  «AGENCIA DE EVENTOS BRILLO S.R.L.», no entra al lado y baja a una fila propia: queda un hueco a la izquierda y el
  encabezado crece.

## Criterios de aceptación

1. **Franja propia.** Bajo el nombre, la fecha y el estado hay una franja separada por una línea fina: «Factura» y el monto
   a la izquierda, y el chip «+ Registrar propina» (o la propina ya registrada) en el borde derecho de la misma franja.
2. **Igual con cualquier nombre.** La franja está siempre bajo la línea de estado, con un nombre corto o largo, y el
   encabezado no deja un hueco entre el estado y la franja.
3. **Celular.** En una pantalla de 360 px la franja se ve igual y no hay scroll de lado.
4. **Lo demás no cambia.** Textos, ítems, pagos, botones, el formulario de propina y el resto del detalle siguen igual. Afecta a
   todos los comprobantes, también a los rechazados por SIFEN, porque comparten el encabezado.

## Fuera de alcance

- Cambiar el contenido del detalle o los textos.

## Verificación

- Playwright `hu-149-detalle-comprobante-monto-en-franja.spec.ts` (criterios 1 a 3).
- `hu-146`, `hu-121`, `hu-107` y `hu-129` (propina) deben seguir pasando.
