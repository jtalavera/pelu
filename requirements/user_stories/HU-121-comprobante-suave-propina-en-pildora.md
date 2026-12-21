# HU-121 · Comprobante: estado suave y propina fuera de la cuenta

**Como** administradora,
**quiero** que el detalle de un comprobante sea liviano — el estado de SIFEN como una línea de texto y la propina aparte de la factura —,
**para** leer de un vistazo cuánto es la factura y cuánto se cobró, sin cuadros de colores ni mezclar la propina con el detalle.

## Qué pasaba

- El estado de SIFEN era una tarjeta ámbar (HU-120) y, con propina, una franja «Comprobante + Propina = Cobrado» (HU-109) y,
  más abajo, la lista de quién la recibió (HU-111) y un aviso naranja «No hay caja abierta». Demasiados recuadros.
- La propina quedaba pegada al detalle de la factura, dentro de «Pagos».

## Criterios de aceptación

1. **Estado de SIFEN como una línea de texto** bajo la fecha, sin caja ni fondo: «Enviando a SIFEN…» (gris, con ruedita) mientras
   SIFEN trabaja, «Aprobado por SIFEN» (verde) cuando aprueba y «Requiere atención» (rojo) si lo rechazó. No hay tarjeta ámbar.
   El comprobante anulado y el que nunca fue a SIFEN mantienen la píldora de siempre.
2. **Monto de la factura** a la derecha, con la etiqueta «Factura»; la propina **no** forma parte de él.
3. **Propina como una pastilla suave** bajo el monto: «+ 10.000 propina ›». Sin propina solo queda el enlace «+ Registrar propina».
   Ya no hay franja «Comprobante + Propina = Cobrado».
4. La pastilla abre una **hoja** (como las de «Compartir» y «⋯») con «Propina» y su monto, «QUIÉN LA RECIBIÓ» (profesional, cómo se
   pagó, monto, «Anular» para la administradora), «+ Agregar otra propina» y la nota «La propina no forma parte de la factura ni del
   total fiscal». La hoja se cierra con ✕, el fondo atenuado o Escape (solo la hoja). Al registrar o anular una propina la hoja
   vuelve a abrirse con la lista actualizada.
5. Sin caja abierta, el aviso es **una línea gris** «No hay caja abierta · Ir a Caja», dentro de la hoja y de la ventana de
   «Registrar propina»; ya no es una alerta naranja a la vista.
6. Abajo, el detalle dice **«Total de la factura»** y, si hay propina, una fila destacada **«Cobrado con propina»** (factura + propina).
   «Pagos» sigue aclarando «Incluye … de propina» cuando se cobró al emitir.
7. La nota legal «sujeto a validación pendiente de SIFEN» se muestra en letra chica y solo mientras SIFEN no aprobó.
8. Textos en español e inglés; tema claro y oscuro; en el celular (360 px) la pastilla mide al menos 44 px de alto y no hay
   desplazamiento horizontal.

> **Actualización HU-123:** el criterio 1 cambió: la línea ahora es «En cola» / «Enviado a SIFEN» + pastilla «Pendiente · Aprobado · Rechazado», sin ruedita.

## Reemplaza

- HU-120 criterios 1–3 (tarjeta de estado → línea de texto), HU-109 (franja) y HU-111 (lista plegable → hoja).

## Verificación

- Vitest `InvoiceStatusLine.test.tsx` e `InvoiceTipsPanel.test.tsx` (variante «line»).
- Playwright `hu-121-comprobante-suave-propina-en-pildora.spec.ts` (criterios 2–4, 6, 8) y, para el estado de SIFEN (criterio 1),
  `hu-120-comprobante-estado-y-hoja.spec.ts` e `issue-175-corregir-y-reenviar.spec.ts`; el aviso sin caja (criterio 5) en
  `hu-73-propina-despues-de-emitir.spec.ts`; la nota legal (criterio 7) en `sifen-hu-08-generar-comprobante-kude.spec.ts`.
