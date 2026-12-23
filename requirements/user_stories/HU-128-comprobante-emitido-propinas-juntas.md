# HU-128 · «Comprobante emitido»: el resumen y las propinas aparecen juntos

**Como** quien acaba de emitir un comprobante, **quiero** que la pantalla «Comprobante emitido» aparezca completa de una vez, **para** que el bloque «Propinas» no entre después y empuje hacia abajo los botones que estaba por tocar.

## Qué pasaba

Tras emitir, la pantalla salía con el número y, un instante después, con el estado y el resumen (cliente, líneas, total). El bloque «Propinas» llegaba todavía después: el panel se montaba recién cuando estaba el resumen y entonces hacía su propia lectura al servidor, sin mostrar nada hasta recibirla. Resultado: tres tiempos y los botones «Descargar PDF» y «Ver detalle completo» bajaban solos.

## Criterios de aceptación

- **AC1** — El estado, el resumen (total incluido) y el bloque «Propinas» aparecen en el mismo momento: cuando se ve el total ya está el bloque «Propinas», aunque la lectura de las propinas tarde.
- **AC2** — Los botones «Descargar PDF» y «Ver detalle completo» no se desplazan después de aparecer el resumen.
- **AC3** — Si la lectura de las propinas falla, la pantalla se muestra igual (resumen y botones) y solo falta el bloque «Propinas».
- **AC4** — El comportamiento de «Propinas» no cambia: llega plegado y resaltado como pendiente, y registrar una propina sigue funcionando (cubierto por HU-73).

## Cómo se resuelve

`NewInvoiceFlow` lee el comprobante y sus propinas juntos (`Promise.all`) y le pasa las propinas ya leídas al panel (`initialTips`), igual que ya hacía el detalle del comprobante.

## Pruebas

- Playwright: `e2e/tests/hu-128-comprobante-emitido-propinas-juntas.spec.ts` (AC1–AC3); AC4 con los specs HU-73 y HU-121 existentes.
