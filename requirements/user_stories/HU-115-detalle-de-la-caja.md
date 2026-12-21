# HU-115 · Detalle de la caja: los comprobantes y propinas de cada caja

**Como** administradora,
**quiero** ver, para una caja, todos sus comprobantes con la propina y el medio de pago de cada uno,
**para** entender de dónde sale el efectivo esperado y revisar cuánto se cobró en efectivo y con otros medios.

## Criterios de aceptación

1. En la caja abierta («Caja» de Facturación) y en el detalle de una caja del historial hay un botón «Ver detalle de la
   caja» que abre una ventana «Comprobantes de la caja».
2. Arriba, cuatro tarjetas: efectivo esperado en caja (el mismo número de la Caja), cobrado en efectivo, cobrado con otros
   medios y propinas de la caja (con la factura / después de emitir).
3. Debajo, una fila por comprobante emitido de esa caja, del más nuevo al más viejo: número, fecha y hora, cliente, medio(s)
   de pago, facturado, propina y cobrado. Los comprobantes anulados no aparecen.
4. La propina se marca «X con la factura» (la que se cargó al emitir) o «+X después» (la que se cobró después de emitir);
   sin propina se muestra «—». «Cobrado» = facturado + propina con la factura + propina cobrada después.
5. La fila de totales (cantidad de comprobantes, facturado, propinas, cobrado) cuadra con lo que dice la Caja.
6. Filtros «Todos», «Efectivo», «Tarjeta», «Otros medios» (solo si hay) y «Con propina», cada uno con su cantidad, y búsqueda por
   número o cliente; con muchos comprobantes se muestran de a 20 y «Mostrar los N comprobantes restantes» trae el resto.
7. Una propina cobrada después en esta caja por un comprobante de otra caja aparece en su propia fila, marcada «Propina de otra
   caja», sin monto facturado.
8. En móvil (360 px) las filas pasan a tarjetas y en tema oscuro no hay desplazamiento horizontal; todos los botones miden al
   menos 44 px de alto.
9. Los textos existen en español y en inglés.

## Notas

- Endpoint nuevo `GET /api/cash-sessions/{id}/invoices` (`CashSessionInvoicesResponse`); no cambia ninguna cifra de la caja.
- «Cobrado» de cada fila une los pagos del comprobante con las propinas cobradas después en esa caja, por medio de pago.

## Verificación

- JUnit `CashSessionServiceTest` (`listSessionInvoices_*`).
- Playwright `hu-115-detalle-de-la-caja.spec.ts`.
