# HU-143 · Detalle de comprobante: botón «Más acciones ▾» con menú pegado

**Como** administradora, **quiero** que las opciones extra del comprobante salgan de un botón que dice «Más acciones» y se abran justo encima de él, **para** entender cómo llegar a ellas sin que una hoja me tape el comprobante.

## Qué pasaba

Las opciones estaban detrás de un «⋯» sin nombre y, al tocarlo, subía una hoja desde el borde de abajo que tapaba la mitad del comprobante. No era claro qué hacía el botón ni cómo aparecían las opciones (HU-126).

## Criterios de aceptación

1. **Botón con nombre.** El «⋯» redondo pasa a ser el botón «Más acciones ▾», al final (derecha) de la fila «Cerrar · Compartir · Más acciones ▾», con el mismo alto (44 px) que «Cerrar».
2. **Menú pegado al botón.** Al tocarlo se abre un menú flotante justo encima del botón: **sin velo** y sin tapar el resto del comprobante. Cada opción es una fila de 44 px o más con icono, nombre y **una línea** que explica qué hace; las acciones peligrosas (Anular, Cancelar en SIFEN) van al final, en rojo, después de un separador.
3. **Elegir una opción.** Cierra el menú y abre esa opción en su hoja (título y ✕ en una fila; sin «‹ Más acciones», porque el menú está a un toque en el botón). Las que no son una pantalla (Asignar profesional abre otro diálogo; Descargar muestra baja un archivo) hacen su acción.
4. **Cerrar el menú.** Escape, tocar fuera o tocar otra vez el botón lo cierran, el comprobante sigue abierto; ↑ ↓ mueven entre las opciones.
5. **Celular (390 px).** El menú entra en el ancho de la pantalla, sus opciones miden 44 px o más y no aparece scroll de lado.
6. **Español e inglés; tema claro y oscuro.**

## Notas

- `InvoiceDetailModal` usa `MoreActionsMenu` (ya usado en la ficha de servicio y el turno), que gana la prop `menuWidth` (aquí 320 px, por la línea de explicación).
- Se quita `InvoiceActionsList` (la lista dentro de la hoja). Los `data-testid` no cambian: `invoice-more-actions-button` (ahora es el botón con nombre), `invoice-more-actions-menu` y `invoice-menu-*` por opción; el menú vive en un portal, fuera del diálogo.
- Reemplaza los criterios 1 y 3 de HU-126 (la hoja con la lista y «‹ Más acciones»); la hoja de cada opción de HU-126 sigue igual. Reemplaza el «⋯» redondo de `comprobante-tres-puntos.spec.ts`.

## Verificación

- Playwright `hu-143-comprobante-mas-acciones-menu.spec.ts` (criterios 1–6); `hu-126-…` (hoja de cada opción) y `comprobante-tres-puntos.spec.ts` ajustados; el criterio 3 de las acciones sin hoja lo cubren `comisiones/comprobante-asignar-profesional.spec.ts` y `sifen-hu-08-…`.
