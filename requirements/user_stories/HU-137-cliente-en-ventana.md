# HU-137 · El detalle del cliente se abre en una ventana

**Como** administradora, **quiero** que al tocar un cliente se abra su detalle en una ventana encima de la lista, **para** no esperar la carga de una pantalla nueva ni perder el lugar en la lista, el filtro o la búsqueda.

Elegida la opción A de los mockups «Detalle de cliente en ventana (popup)».

## Criterios de aceptación

1. **Ventana.** Tocar un cliente en **Clientes**, **Inactivos** o en el resumen de **Reportes** abre una ventana centrada encima de esa misma pantalla. La pantalla de atrás no cambia (lista, filtro, búsqueda y posición quedan como estaban). La dirección pasa a `?cliente=ID`.
2. **Contenido.** El nombre es el título. Debajo van el interruptor Activo, las visitas y la última visita, WhatsApp y Radiografía, y las pestañas de hoy: Datos · Turnos · Facturas · Ficha técnica · Historial. Las pestañas quedan a la vista al desplazar el cuerpo. Los botones **Cancelar / Guardar** quedan fijos abajo y solo en «Datos».
3. **Guardar.** Guardar cierra la ventana y muestra «Cliente actualizado» sobre la pantalla de atrás.
4. **Cerrar.** La × y Escape cierran. Con cambios sin guardar (también con «Cancelar») pregunta «¿Descartar los cambios?»: «Seguir editando» no cierra, «Descartar y cerrar» cierra y descarta.
5. **Activar / desactivar.** Desde la ventana, desactivar sigue pidiendo confirmación y activar es directo; en ambos casos la ventana se cierra, se muestra el aviso de siempre y la fila de la lista se actualiza.
6. **Dirección y «Atrás».** `/app/clients/ID` (y `?tab=…`) sigue funcionando: abre la lista con la ventana ya abierta en esa pestaña. «Atrás» recorre las pestañas y después cierra la ventana; la × vuelve a la pantalla como estaba antes de abrirla.
7. **Celular.** La ventana entra en la pantalla sin scroll horizontal y con botones de 44 px como mínimo.
8. **Sin cambios** para la profesional: sigue yendo a la ficha técnica del cliente.

## Notas técnicas

- `ClientDetailModal` (en `ClientDetailPage.tsx`) es la ventana; `ClientDetailHost` + `useOpenClientDetail` (`components/ClientDetailHost.tsx`) la abren sobre cualquier pantalla con `?cliente=ID`. La ruta `/app/clients/:id` redirige a `/app/clients?cliente=ID`.
- Prueba: `e2e/tests/hu-137-cliente-en-ventana.spec.ts`. Se actualizaron `hu-21` (cancelar) y `hu-70` (la pestaña en la dirección).
