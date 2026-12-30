# HU-146 · Comprobante rechazado por SIFEN: el detalle se lee ordenado

**Como** administradora, **quiero** que el detalle de un comprobante rechazado por SIFEN muestre el motivo y las dos salidas
(corregir o anular) de forma clara, **para** entender qué pasó y qué hacer sin descifrar cajas dentro de cajas.

## Qué pasaba

- La caja «Resolver factura rechazada» (rosada) contenía otra caja roja con ícono para el motivo: dos rectángulos rojos anidados.
- La explicación era pequeña y gris, y los botones «Corregir y reenviar» y «Anular comprobante» eran más bajos que los de
  «Cerrar» y «Más acciones» (30 px contra 44 px). El de anular, en rojo sólido, pesaba más que el principal.
- El monto («Factura 350.000») flotaba a la derecha del nombre. Con un nombre largo, como «AGENCIA DE EVENTOS BRILLO S.R.L.», bajaba de línea y quedaba contra el borde izquierdo: «Factura» sangrada sobre el número y «+ Registrar propina» a la izquierda.

## Criterios de aceptación

1. **Una sola caja.** El bloque de atención sigue siendo una caja (borde y fondo rojizos). El motivo de SIFEN va dentro como cita:
   etiqueta «Motivo del rechazo de SIFEN» en rojo y el texto debajo, con una barra roja a la izquierda; sin fondo propio ni ícono.
2. **Texto legible.** La explicación se lee a 14 px en el color de texto normal (no gris pequeño). El motivo conserva el texto
   exacto que devolvió SIFEN.
3. **Botones del tamaño de la fila de acciones.** «Corregir y reenviar» (principal) y «Anular comprobante» (contorno rojo,
   más discreto que el principal) miden 44 px. En pantalla ancha van lado a lado; en celular, apilados a todo el ancho.
4. **Formulario de anulación.** Al elegir «Anular comprobante», sus botones «Cancelar» y «Anular comprobante» siguen el mismo
   tamaño y la misma disposición. Funciona igual que antes.
5. **Monto siempre en el borde derecho.** El monto («Factura 350.000» y la propina) sigue arriba a la derecha, al lado del nombre. Si un nombre largo lo empuja a la línea siguiente, queda igual contra el borde derecho, con «Factura», el monto y la propina alineados entre sí; nunca sangrado bajo el nombre. Con nombres cortos el encabezado no cambia de alto.
6. **Claro, oscuro y 360 px.** Se ve bien en ambos temas y no aparece scroll de lado en 360 px.

## Fuera de alcance

El resto del detalle (ítems, pagos, «Más acciones»), los demás estados de SIFEN y el contenido de los textos (no cambian claves de idioma). El cambio del monto afecta el encabezado de todos los comprobantes (solo cuando el nombre lo empuja de línea); `hu-121`, `hu-107` y `hu-129` (propina) deben seguir pasando.

## Notas

- Endpoint solo para pruebas: `POST /api/admin/sifen-test-support/invoices/{id}/set-submission-message?message=…`, porque un rechazo
  fabricado con `prepare-with-status/REJECTED` no trae motivo y no se podía probar la cita.

## Verificación

Playwright `hu-146-comprobante-rechazado-ordenado.spec.ts` (criterios 1 a 6); `issue-175-corregir-y-reenviar` y
`hu-123-comprobante-estado-sifen-una-linea` siguen pasando.
