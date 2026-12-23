# HU-COM-43 · Detalle de liquidación: tabla paginada, con buscador y sin las ventas anuladas de una liquidación pagada

| Campo      | Valor              |
| ---------- | ------------------ |
| **ID**     | HU-COM-43          |
| **Módulo** | Comisiones (front) |
| **Estado** | `In Progress`      |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Reemplaza el «Día a día» (bandas por día) de [HU-COM-32](HU-COM-32-liquidacion-dia-a-dia.md) y [HU-COM-41](HU-COM-41-liquidacion-tabla-unica.md). Reutiliza el buscador, el filtro y el paginador de la tabla de Movimientos.

## Historia

Como administradora, quiero que las líneas de una liquidación se vean en una tabla con buscador y páginas (la misma de Movimientos), para encontrar una venta aunque la liquidación tenga cientos de líneas, y que una liquidación ya pagada no me muestre las ventas que se anularon dentro de ella, porque no cambian nada de lo que se pagó.

## Criterios de aceptación

1. **AC1 · Una tabla plana, igual en la ventana y en pantalla completa.** Las líneas van en una sola tabla con cabecera FECHA · ÍTEM · % · COMISIÓN: la fecha («9 nov») en cada fila, sin franjas por día ni «Total del día». Abajo: el total de las líneas del filtro y la cantidad de líneas. Ordenada de más antigua a más nueva; tocar FECHA invierte el orden.
2. **AC2 · Páginas.** Muestra 10 líneas por página (10 / 25 / 50, como Movimientos) con «Filas por página», «1–10 de N» y «Anterior / Siguiente». El total y la cantidad son los de todas las páginas, no solo los de la visible. Con filtro o búsqueda sin resultados no se muestra el paginador.
3. **AC3 · Buscador.** Un campo «Buscar por ítem o comprobante» con botón «Buscar»; Enter también busca. Filtra por el nombre del ítem, el número de comprobante o la nota de un ajuste, y vuelve a la página 1. Sin coincidencias dice «Ningún movimiento coincide con la búsqueda».
4. **AC4 · Filtro por tipo.** Fichas «Todo · N», «Servicios · N», «Productos · N» y «Ajustes · N» (esta última solo si la liquidación tiene ajustes). Los números siguen a la búsqueda.
5. **AC5 · Liquidación pagada: sin ventas anuladas.** En una liquidación Pagada no aparecen las ventas que se anularon dentro de ella (neto Gs. 0) ni cuentan en la composición; una nota discreta dice cuántas se ocultaron («Esta liquidación ya está pagada: la venta anulada dentro de ella (neto Gs. 0) no se muestra»). En Borrador y Aprobada siguen visibles, porque todavía se pueden corregir.
6. **AC6 · Celular.** En 390 px es la misma tabla (la columna «%» se oculta, el % sigue en «base × %»), la fecha sigue en cada fila, el buscador, las fichas y el paginador se usan con el dedo (≥ 44 px) y nada desborda.

## Fuera de alcance

- Los totales de la cabecera, la composición, el historial y los botones del detalle (siguen como en HU-COM-32).
- Paginar en el servidor: la liquidación se trae completa y se pagina en pantalla.
