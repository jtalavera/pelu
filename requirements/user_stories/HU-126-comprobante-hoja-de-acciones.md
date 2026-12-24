# HU-126 · Detalle de comprobante: «Más acciones» en una sola hoja

**Como** administradora,
**quiero** que las opciones del «⋯» del comprobante se vean ordenadas y claras, y que la opción elegida se abra en el mismo lugar,
**para** encontrar lo que busco sin un menú flotante encima del formulario ni cajas dentro de cajas.

## Qué pasaba

- El velo oscuro quedaba dentro del borde del diálogo: alrededor del comprobante se veía un marco claro sin oscurecer.
- La opción elegida abría una hoja baja y chica, con su contenido dentro de otra caja con borde, el título repetido y una ✕ aparte.
- El menú «⋯» flotaba sobre el formulario y la opción «Descargar muestra» traía un párrafo largo.

## Criterios de aceptación

> **HU-143** reemplazó los criterios 1 y 3 (la hoja con la lista y «‹ Más acciones») por el botón «Más acciones ▾» con menú pegado; la hoja de cada opción (2, 4, 5, 6, 7) sigue igual, sin el alto mínimo de 26 rem.

1. **«⋯» abre la hoja «Más acciones»** (ya no un menú flotante): cada opción es una fila de 44 px o más con icono, nombre y **una línea** que explica qué hace. Las acciones peligrosas (Anular, Cancelar en SIFEN) van al final, en rojo, después de un separador.
2. **El velo cubre todo el diálogo, borde incluido**, y la hoja sube desde abajo hasta ocupar al menos 26 rem (o todo el diálogo si es más bajo), sin pasar del 85 %.
3. **Elegir una opción cambia la misma hoja:** el título y la ✕ van en una sola fila y «‹ Más acciones» vuelve a la lista sin perder nada. Solo hay una hoja a la vez.
4. **El contenido de la opción no lleva una segunda caja ni el título repetido** (el título está en la fila de arriba; dentro queda solo para lectores de pantalla).
5. **Cerrar:** ✕, el velo y Escape cierran la hoja entera (desde una opción no vuelven a la lista) y el comprobante sigue abierto.
6. **Comprobante enviado a SIFEN:** «Cancelar en SIFEN» queda al final, en rojo, y abre su opción en la misma hoja, sin caja interior.
7. **Celular (390 px):** la hoja entra en la pantalla, las opciones miden 44 px o más y el contenido se desplaza dentro de la hoja.
8. Las opciones que no son una pantalla (Asignar profesional abre otro diálogo; Descargar muestra baja un archivo) cierran la hoja y hacen su acción.
9. Textos en español e inglés; tema claro y oscuro.

## Notas

- `InvoicePanelSheet` gana encabezado propio (`title`, `onBack`) y `tall`; `InvoiceActionsList` es la lista (roles `menu` / `menuitem`, ↑ ↓ entre opciones). El resto de las hojas (Compartir, Propina) conserva su comportamiento, con el velo corregido.
- Los `data-testid` del «⋯» (`invoice-more-actions-button`, `invoice-more-actions-menu`) y de cada opción (`invoice-menu-*`) no cambian.
- «Descargar muestra»: la línea larga de antes («Genera un KuDE con la razón social real…») se reemplaza por «KuDE de ejemplo, solo para revisión».

## Verificación

- Vitest `InvoicePanelSheet.test.tsx`, `InvoiceActionsList.test.tsx`.
- Playwright `hu-126-comprobante-hoja-de-acciones.spec.ts` (criterios 1–7); el criterio 8 lo cubren `comisiones/comprobante-asignar-profesional.spec.ts` y `sifen-hu-08-generar-comprobante-kude.spec.ts`.
