# HU-146 · Comprobante rechazado por SIFEN: el detalle se lee ordenado

**Como** administradora, **quiero** que el detalle de un comprobante rechazado por SIFEN muestre el motivo y las dos salidas
(corregir o anular) de forma clara, **para** entender qué pasó y qué hacer sin descifrar cajas dentro de cajas.

## Qué pasaba

- La caja «Resolver factura rechazada» (rosada) contenía otra caja roja con ícono para el motivo: dos rectángulos rojos anidados.
- La explicación era pequeña y gris, y los botones «Corregir y reenviar» y «Anular comprobante» eran más bajos que los de
  «Cerrar» y «Más acciones» (30 px contra 44 px). El de anular, en rojo sólido, pesaba más que el principal.
- El monto («Factura 350.000») flotaba a la derecha del nombre. Con un nombre largo, como «AGENCIA DE EVENTOS BRILLO S.R.L.», bajaba de línea y «Factura» quedaba alineada a la derecha sobre el número, con «+ Registrar propina» a la izquierda: parecía sangrado.

## Criterios de aceptación

1. **Una sola caja.** El bloque de atención sigue siendo una caja (borde y fondo rojizos). El motivo de SIFEN va dentro como cita:
   etiqueta «Motivo del rechazo de SIFEN» en rojo y el texto debajo, con una barra roja a la izquierda; sin fondo propio ni ícono.
2. **Texto legible.** La explicación se lee a 14 px en el color de texto normal (no gris pequeño). El motivo conserva el texto
   exacto que devolvió SIFEN.
3. **Botones del tamaño de la fila de acciones.** «Corregir y reenviar» (principal) y «Anular comprobante» (contorno rojo,
   más discreto que el principal) miden 44 px. En pantalla ancha van lado a lado; en celular, apilados a todo el ancho.
4. **Formulario de anulación.** Al elegir «Anular comprobante», sus botones «Cancelar» y «Anular comprobante» siguen el mismo
   tamaño y la misma disposición. Funciona igual que antes.
5. **Monto en su propia fila.** Debajo del estado va una fila con «Factura» y el monto a la izquierda y la propina («+ Registrar propina» o su pastilla) a la derecha. Es igual en cualquier ancho y para cualquier largo de nombre. «Factura» empieza en el mismo borde izquierdo que el nombre. Esto afecta el encabezado de todos los comprobantes.
6. **Claro, oscuro y 360 px.** Se ve bien en ambos temas y no aparece scroll de lado en 360 px.

## Fuera de alcance

El resto del detalle (ítems, pagos, «Más acciones»), los demás estados de SIFEN y el contenido de los textos (no cambian claves de idioma). La fila del monto sí es nueva para todos los comprobantes; `hu-121`, `hu-107` y `hu-129` (propina) deben seguir pasando.

## Notas

- Endpoint solo para pruebas: `POST /api/admin/sifen-test-support/invoices/{id}/set-submission-message?message=…`, porque un rechazo
  fabricado con `prepare-with-status/REJECTED` no trae motivo y no se podía probar la cita.

## Verificación

Playwright `hu-146-comprobante-rechazado-ordenado.spec.ts` (criterios 1 a 6); `issue-175-corregir-y-reenviar` y
`hu-123-comprobante-estado-sifen-una-linea` siguen pasando.
