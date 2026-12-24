# HU-140 · Las listas largas de la ventana del cliente se paginan

**Como** administradora, **quiero** que las listas de Turnos y Facturas de un cliente estén paginadas, **para** que la ventana no crezca sin fin y pueda ir directo a la página que busco.

Elegida la opción A de los mockups «Listas paginadas en la ventana del cliente».

## Qué pasaba

Turnos y Facturas mostraban 10 filas y un botón «Ver más» que agregaba 10 más a la misma lista, que seguía alargándose.

## Criterios de aceptación

- **AC1 · Turnos.** Los turnos anteriores se muestran de a 10 por página, con «Filas por página» (10 · 25 · 50), el rango («1–10 de 47») y «Anterior / Siguiente». Cambiar de página reemplaza las filas. El próximo turno queda arriba, fuera de la paginación. Ya no existe «Ver más».
- **AC2 · Facturas.** Igual que Turnos, con el total de las facturas del cliente.
- **AC3 · Buscar y filtrar facturas.** Arriba de la lista hay un buscador por número (se envía con Enter o con «Buscar») y los filtros Todos · Aprobada · Anulado. Buscar o cambiar el filtro vuelve a la página 1. Si nada coincide, dice «Ninguna factura coincide con lo que buscaste.».
- **AC4 · Cambiar el tamaño de página** vuelve a la página 1 y mantiene el filtro.
- **AC5 · Pie siempre a la vista.** El pie de paginación queda fijo al borde inferior de la ventana mientras se desplaza la lista.
- **AC6 · Celular.** La paginación cabe en la pantalla, sin scroll de lado, con botones de 44 px.
- **AC7 · Sin registros.** Con 0 registros no se muestra el pie de paginación (solo el mensaje vacío).

## Notas

- Se usan las piezas de siempre (`Pagination`, `PageSizeSelect`, «1–10 de N»), igual que Movimientos, Inactivos y Facturación, para que todas las tablas se vean y se comporten igual (por eso los botones son «Anterior / Siguiente» con «1 / N» y no una fila de números como en el mockup).
- El Historial técnico (pestaña «Ficha técnica») ya estaba paginado (HU-FTE-04). «Datos» e «Historial» no son listas largas y no cambian.
- Pruebas: `e2e/tests/hu-140-listas-del-cliente-paginadas.spec.ts`; Vitest en `ClientDetailPage.test.tsx`; se actualizó `issue-59-history-pagination.spec.ts`.
