# HU-96 · Comisiones › Inicio: panel con anillo y ranking en tarjetas

| Campo      | Valor              |
| ---------- | ------------------ |
| **ID**     | HU-96              |
| **Módulo** | Comisiones (front) |
| **Estado** | `In Progress`      |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Reemplaza la maquetación de Inicio de [HU-COM-15](HU-COM-15-experiencia-rediseno.md) y [HU-COM-17](HU-COM-17-resumen-profesionales-liquidaciones.md) (los datos y las reglas no cambian).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** que Comisiones › Inicio sea una página más llamativa y menos cargada, con un anillo que muestre dónde está la plata del período y un ranking de quién cobra cuánto,  
**para** entender de un vistazo cuánto falta pagar y cuál es el siguiente paso.

---

## Contexto

Mockup aprobado: «Comisiones · Inicio», opción B («Panel con anillo y ranking en tarjetas»). No cambia ningún cálculo ni ninguna API: es solo la maquetación de la pantalla Inicio.

---

## Criterios de aceptación

1. **Anillo y total.** La tarjeta «Dónde está el dinero» muestra un anillo (`home-bar`) con el porcentaje pagado (`home-ring-percent`), el total del período (`home-total`), lo pagado y lo que falta pagar con su monto y cantidad de profesionales.
2. **Cuatro estados y siguiente paso.** Debajo del anillo, la lista de los 4 estados (Sin liquidar, Borrador, Aprobada, Pagada) con personas, monto y la acción de cada uno; el estado que toca hacer se resalta y un botón grande (`home-cta`) lleva a Liquidar en ese estado («Generar / Aprobar / Pagar liquidaciones»).
3. **Para revisar a la derecha.** En pantallas anchas, «Para revisar» queda en una columna a la derecha del anillo; en el celular pasa debajo. Sigue mostrando solo lo que hay para revisar.
4. **Equipo en números.** La tarjeta de equipo dice cuántas profesionales están activas, cuántas tienen comisiones y cuántas no tienen movimientos.
5. **Ranking en tarjetas.** «Quién cobra cuánto» muestra una tarjeta por profesional con movimientos, ordenadas de mayor a menor monto, con iniciales, estado, monto y una barra comparativa; las que no tienen movimientos se nombran en una línea con enlace a Liquidar.
6. **Celular y tema.** En 390 px no hay scroll horizontal y los botones miden al menos 44 px; se ve bien en tema claro y oscuro.
