# HU-COM-42 · Movimientos: filtro «Anuladas» aparte de «Sin pagar»

| Campo      | Valor                |
| ---------- | -------------------- |
| **ID**     | HU-COM-42            |
| **Módulo** | Comisiones (front)   |
| **Estado** | `In Progress`        |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Continúa [HU-COM-25](HU-COM-25-movimientos-columnas-y-pago.md) (filtro «Pago»), [HU-COM-36](HU-COM-36-comision-anulada-por-descontar.md) y [HU-COM-39](HU-COM-39-comision-anulada-antes-de-pagar.md).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que las comisiones anuladas tengan su propio filtro y no aparezcan en «Sin pagar»,  
**para** que «Sin pagar» sea solo lo vigente que aún no se liquidó, y ver las anuladas por separado.

---

## Contexto

En Movimientos, el filtro «Pago» tenía Todas · Sin pagar · Pagadas, y «Sin pagar» era «todo lo que no es Pagada»: ahí caían las anuladas que se compensaron dentro de su liquidación. Además, una anulada que ya estaba pagada seguía contando como «Pagada». **Solo cambia cómo se filtra y se muestra**: importes, saldos, totales y la lógica de liquidación son los mismos. Elegida la opción A de los mockups.

Una comisión está **anulada** cuando ya no tiene comisión vigente porque se anuló su comprobante: se compensó dentro de su liquidación, o ya estaba pagada y falta descontar.

---

## Criterios de aceptación

1. **Cuarto botón**: el filtro «Pago» pasa a ser Todas · Sin pagar · Pagadas · **Anuladas**, cada uno con su cantidad. Son excluyentes y suman «Todas».
2. **Sin pagar = vigentes sin liquidar**: «Sin pagar» muestra solo comisiones vigentes que aún no se pagaron (Sin liquidar, Borrador, Aprobada); ninguna anulada. La ayuda lo dice.
3. **Anuladas**: muestra las anuladas, tanto las compensadas dentro de su liquidación como las que ya estaban pagadas (estas, con la nota de lo que falta descontar). «Pagadas» ya no cuenta las anuladas.
4. **La fila dice «Anulada»**: toda venta anulada (también la anulada en un borrador y la pagada y luego anulada) dice «Anulada» en su estado, no «Borrador» ni «Pagada», y mantiene el aviso «Ya cobrada: se descuentan Gs. X…» / «Descontada en la liquidación #N».
5. **Se combina**: el filtro «Anuladas» se combina con la búsqueda y con el orden como los demás.

## Fuera de alcance

Cambios de backend, de cálculo o de liquidación.
