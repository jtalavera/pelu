# HU-129 · En el detalle del comprobante, «Propinas» se abre en el medio

**Como** quien mira un comprobante con propina, **quiero** que al tocar la pastilla «+ 5.000 propina ›» la hoja con quién recibió la propina se abra en el medio del detalle, **para** no tener que mirar la parte de abajo del comprobante, donde queda tapada por los botones.

## Qué pasaba

La hoja de propinas subía desde el borde inferior del detalle (igual que «Compartir» y «Más acciones»), sobre los botones, lejos de la pastilla que se acababa de tocar.

## Criterios de aceptación

- **AC1** — Al tocar la pastilla de propina, la hoja se abre centrada en el detalle del comprobante (no pegada al borde inferior), con el fondo atenuado detrás.
- **AC2** — Se cierra con ✕, con el fondo y con Escape (solo la hoja; el comprobante sigue abierto), como hasta ahora.
- **AC3** — En el celular (360 px) y en tema oscuro la hoja entra completa en la pantalla, centrada, sin desplazamiento horizontal.
- **AC4** — «Compartir» y «Más acciones» siguen subiendo desde abajo, sin cambios.
- **AC5** — El contenido de la hoja no cambia: quién recibió la propina, «+ Agregar otra propina», anular, y el aviso de caja.

## Cómo se resuelve

`InvoicePanelSheet` acepta `placement`: `bottom` (por defecto, como hasta ahora) o `center`. Las propinas usan `center`.

## Pruebas

- Playwright: `e2e/tests/hu-129-propinas-hoja-al-centro.spec.ts` (AC1–AC4); AC2/AC5 también en HU-121.
- Vitest: `InvoicePanelSheet.test.tsx`.
