# HU-111 · Detalle del comprobante: quién recibió la propina va plegado

> **Reemplazada por [HU-121](HU-121-comprobante-suave-propina-en-pildora.md):** la lista plegable de quién recibió la propina se sustituyó por la pastilla de propina y su hoja. Sus pruebas Playwright se retiraron y los criterios vigentes están en HU-121.

**Como** persona que abre el detalle de un comprobante,
**quiero** que la lista de quién recibió la propina esté plegada y se abra solo si la pido,
**para** que la pantalla sea más corta y ligera: el monto de la propina ya está en la franja de arriba
(«Comprobante + Propina = Cobrado», HU-109).

## Criterios de aceptación

1. Con propina registrada, el detalle muestra solo un enlace «Ver quién recibió la propina ⌄» (sin nombres ni filas). No se
   pierde información: el monto de la propina sigue en la franja y en «Pagos».
2. Al tocar el enlace se despliega la lista (quién, cómo se pagó y el monto) y el enlace pasa a «Ocultar quién recibió la
   propina ⌃»; al tocarlo de nuevo se pliega.
3. «+ Agregar otra propina» está siempre a la vista, con la lista plegada o abierta.
4. «Anular» (administradora) solo se alcanza con la lista abierta; al anular, la lista sigue abierta y muestra la fila «Anulada».
5. Sin propina no hay enlace: queda la línea «Propina · sin registrar» con «+ Registrar propina».
6. En móvil (360 px) y en tema oscuro el enlace mide al menos 44 px de alto y no hay desplazamiento horizontal.
7. Los textos existen en español y en inglés.

## Notas

- Solo cambia el detalle del comprobante (variante «línea» del panel). La tarjeta de «Comprobante emitido» no cambia.
- Reemplaza el encabezado «Propina para» de HU-109 (criterio 4), que ya no se muestra.

## Verificación

- Vitest `InvoiceTipsPanel.test.tsx`.
- Playwright `hu-111-propina-detalle-plegable.spec.ts`; los specs `hu-73`, `hu-75`, `hu-107` y `hu-109` despliegan la lista
  (`showTipsDetail`) antes de leerla.
