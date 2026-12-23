# HU-COM-39 · Movimientos: una venta anulada antes de pagar su liquidación no figura como «Pagada»

| Campo      | Valor                |
| ---------- | -------------------- |
| **ID**     | HU-COM-39            |
| **Módulo** | Comisiones (front)   |
| **Estado** | `In Progress`        |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Corrige [HU-COM-36](HU-COM-36-comision-anulada-por-descontar.md).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que una venta cuyo comprobante se anuló antes de pagar su liquidación no diga «Pagada»,  
**para** no creer que se le pagó esa comisión a la profesional cuando en realidad se compensó y no se pagó nada.

---

## Contexto

Si el comprobante se anula mientras su liquidación sigue abierta (sin liquidar o borrador), la reversión queda **en la misma liquidación** que la comisión original y se compensan ahí. Si esa liquidación después se aprueba y se paga, Movimientos mostraba el estado de la original («Pagada») y, por un error de HU-COM-36, «Descontada en la liquidación #N» como si se hubiera descontado de una liquidación posterior. Nada de eso es cierto: neto Gs. 0, no se pagó. **Solo cambia cómo se muestra**: importes, saldos, totales y la lógica de liquidación son los mismos.

---

## Criterios de aceptación

1. **Anulada dentro de su liquidación**: la fila de una venta sin comisión vigente cuya original y cuya reversión están en la misma liquidación aprobada o pagada dice «Anulada» (en lugar de «Pagada» o «Aprobada») y, debajo, «Se compensó en la liquidación #N» (texto corto: el estado «Anulada» ya dice que se anuló). El monto sigue siendo Gs. 0.
2. **Sin «Descontada» ni aviso de descuento** en esa fila.
3. **No cuenta como «Pagada»**: en el filtro «Pago», esa venta no entra en «Pagadas» (queda en «Sin pagar», como cualquier venta que no se pagó).
4. **Sin cambios donde sí se pagó**: si la original estaba en una liquidación ya aprobada o pagada y la reversión quedó sin liquidar o entró en una liquidación posterior, la fila sigue como en HU-COM-36 («Pagada» + «Ya cobrada: se descuentan…» o «Descontada en la liquidación #N»).

## Fuera de alcance

Cambios en cómo se calcula, liquida o descuenta (no hay cambios de backend).
