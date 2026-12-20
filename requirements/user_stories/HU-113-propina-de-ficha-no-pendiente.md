# HU-113 · Propina de una factura generada desde una ficha no figura como «Pendiente»

**Tipo:** bugfix

## Contexto
Cuando se genera un comprobante desde una ficha de servicio y se carga la propina en la sección «Propinas»,
el servidor guarda esa propina en la propia ficha (así no se cuenta dos veces). El panel «Propinas» de
«Comprobante emitido» y del detalle solo leía las propinas de la factura, por lo que mostraba
«Pendiente · ¿El cliente dejó propina?» aunque la propina ya estaba registrada.

## Criterios de aceptación
1. **AC1** · En un comprobante generado desde una ficha con propina, «Comprobante emitido» muestra la solapa
   «Propinas» como registrada (no «Pendiente») y el listado incluye la propina de la ficha.
2. **AC2** · `GET /api/invoices/{id}/tips` devuelve la propina de la ficha como ítem `ISSUANCE` y la incluye en el total.
3. **AC3** · No se duplican propinas: las de una factura sin ficha siguen leyéndose de la factura, y las tardías no cambian.

## Pruebas
- Playwright: `e2e/tests/comprobante-propinas.spec.ts` («desde una ficha…»).
- JUnit: `InvoiceLateTipServiceTest.list_includesTheTipsKeptOnTheFichaOfAnInvoiceGeneratedFromIt`.
