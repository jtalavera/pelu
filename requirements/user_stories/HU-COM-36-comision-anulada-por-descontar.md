# HU-COM-36 · Movimientos: la comisión anulada ya cobrada dice qué pasa con la plata

| Campo      | Valor                |
| ---------- | -------------------- |
| **ID**     | HU-COM-36            |
| **Módulo** | Comisiones (front)   |
| **Estado** | `In Progress`        |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Parte de [HU-COM-29](HU-COM-29-movimientos-lineas-revertidas.md) (una fila por venta). Corregida por [HU-COM-39](HU-COM-39-comision-anulada-antes-de-pagar.md): una reversión que está en la misma liquidación que su original no es un descuento posterior. [HU-COM-42](HU-COM-42-movimientos-filtro-anuladas.md): la fila ya no dice «Pagada» sino «Anulada».

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que una venta cobrada cuyo comprobante se anuló diga cuánto hay que descontar y de dónde,  
**para** no ver «Pagada · Gs. 0» y creer que no pasa nada cuando a la profesional ya se le pagó esa comisión.

---

## Contexto

Cuando se anula un comprobante, la comisión original se compensa con una reversión. Si la original ya estaba en una liquidación aprobada o pagada, esa liquidación no se toca: la reversión queda **sin liquidar** y se resta de la **próxima** liquidación de la profesional (el sistema ya funciona así). Movimientos mostraba el estado de la original («Pagada») y el neto de la venta (Gs. 0), sin decir que había plata por descontar. **Solo cambia cómo se muestra**: importes, saldos, totales y la lógica de liquidación son los mismos.

---

## Criterios de aceptación

1. **Reversión sin liquidar**: la fila de una venta sin comisión vigente cuya original está en una liquidación aprobada o pagada y cuya reversión aún no está en ninguna liquidación dice «Anulada» (antes seguía diciendo el estado de la original, «Pagada»; ver HU-COM-42) y agrega, debajo, «Ya cobrada: se descuentan Gs. X de su próxima liquidación» (en color de atención). El monto de la fila sigue siendo el neto (Gs. 0).
2. **Reversión ya descontada**: cuando la reversión entra en una liquidación posterior, la fila dice «Descontada en la liquidación #N (Gs. X)».
3. **Sin aviso donde no hace falta**: si la venta se anuló antes de liquidarse o dentro de la misma liquidación abierta, la reversión se netea adentro y la fila queda como hasta ahora («Anulada», Gs. 0, sin aviso).

## Fuera de alcance

Cambios en cómo se calcula, liquida o descuenta (no hay cambios de backend); ventas recalculadas o reasignadas con comisión vigente.
