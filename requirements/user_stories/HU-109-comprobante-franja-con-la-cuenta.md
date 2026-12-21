# HU-109 · Detalle del comprobante: la propina se nota (franja con la cuenta)

> **Reemplazada por [HU-121](HU-121-comprobante-suave-propina-en-pildora.md):** la franja «Comprobante + Propina = Cobrado» se sustituyó por la pastilla de propina y su hoja. Sus pruebas Playwright se retiraron y los criterios vigentes están en HU-121.

**Como** persona que abre el detalle de un comprobante que tiene propina,
**quiero** ver de entrada cuánto fue el comprobante, cuánto la propina y cuánto se cobró en total,
**para** no tener que deducir de una fila suelta al final de «Pagos» que había propina (opción D de los mockups).

## Criterios de aceptación

1. Si el comprobante emitido tiene al menos una propina que cuenta (no anulada), debajo del encabezado aparece una franja con
   tres números: **Comprobante** (el total fiscal), **+ Propina** (la suma de las propinas) y **= Cobrado** (la suma de ambos).
   La propina va en el color suave de la marca y el cobrado en el color fuerte.
2. Sin propinas (o con todas anuladas) la franja no aparece y el detalle queda como estaba.
3. Bajo la línea de pago en efectivo, «Pagos» aclara «Incluye 10.000 de propina» cuando la propina se cobró al emitir
   (el pago ya la contiene). Las propinas posteriores no lo dicen: tienen su propio medio de pago.
4. Las filas de propina quedan bajo una etiqueta «Propina para» (una fila por profesional), con «+ Agregar otra propina».
5. La franja sigue a las propinas sin recargar: al registrar una (o anular una) los números se actualizan solos.
6. En el móvil (360 px) y en tema oscuro la franja entra en el ancho, sin desplazamiento horizontal. Textos en es/en.

La pantalla «Comprobante emitido» no cambia (conserva su tarjeta, HU-73).
