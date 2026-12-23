# HU-COM-41 · Detalle de liquidación: una sola tabla, igual en la ventana y en pantalla completa

| Campo      | Valor              |
| ---------- | ------------------ |
| **ID**     | HU-COM-41          |
| **Módulo** | Comisiones (front) |
| **Estado** | `In Progress`      |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Reemplaza la presentación del «Día a día» de [HU-COM-32](HU-COM-32-liquidacion-dia-a-dia.md); la ventana centrada es [HU-COM-38](HU-COM-38-liquidacion-ventana-centrada.md). Opción C (fila compacta) del mockup aprobado.

## Historia

Como administradora, quiero que el «Día a día» de una liquidación se vea como la misma tabla compacta cuando la abro en la ventana y en pantalla completa, para leerla igual en los dos lados y sin que el nombre del concepto se parta en varias líneas.

## Criterios de aceptación

1. **AC1 · Es la misma tabla.** La ventana y la pantalla completa muestran el mismo contenido y el mismo orden de datos en cada fila (concepto, comprobante, base × %, %, comisión, ⋮): un solo componente, sin variantes por dónde se abra.
2. **AC2 · Fila compacta.** Cada concepto ocupa dos renglones: el nombre (con su etiqueta «Producto», «Recalculada», «Anulada»…) y debajo «Comprobante N · Gs. base sin IVA × %»; a la derecha, el % y la comisión. Las notas de cálculo (costo de producto, retención) siguen debajo.
3. ~~**AC3 · Día en una franja.** Cada día es una tarjeta con una franja de color arriba: la fecha («9 nov») a la izquierda y «Total del día» con su monto a la derecha. Ya no hay línea de tiempo con punto ni columna de fecha aparte.~~ _Reemplazado por [HU-COM-43](HU-COM-43-liquidacion-tabla-paginada.md): ahora es una tabla plana con la fecha en cada fila._
4. **AC4 · Columnas alineadas.** Los % y las comisiones quedan en columnas alineadas en todas las filas (con y sin ⋮, ventas y ajustes) y en las dos presentaciones.
5. **AC5 · Ajustes.** Un ajuste manual aparece en su día con la etiqueta «Ajuste» y su monto (+/−) en la columna de comisión.
6. **AC6 · Celular.** En 390 px la tabla es la misma: la columna «%» se oculta (el % sigue en «base × %» del renglón de abajo), nada desborda y el «ver cambios» mantiene ≥ 44 px.

## Fuera de alcance

- Los totales, la composición, el historial y los botones del detalle (siguen como en HU-COM-32).
- El tamaño de la ventana y de la página (siguen `max-w-2xl` y `max-w-3xl`); solo cambia la tabla.
