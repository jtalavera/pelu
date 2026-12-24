# HU-131 · «Cobrar» con la caja cerrada deja abrir la caja

**Como** administradora, **quiero** poder abrir la caja desde el aviso que sale al cobrar una ficha, **para** no tener que salir a buscar dónde se abre.

## Qué pasaba

Al tocar «Cobrar» en una ficha de servicio con la caja cerrada, la pantalla de nueva factura decía «No hay caja abierta. Abrí la caja para comenzar a emitir comprobantes.» y nada más: sin botón ni camino para abrirla.

## Criterios de aceptación

- **AC1** — Con la caja cerrada, la pantalla de nueva factura muestra el aviso y un botón «Abrir caja».
- **AC2** — El botón lleva al formulario de apertura de caja (Facturación › Caja).
- **AC3** — Al abrir la caja, la pantalla vuelve sola a la factura, con la ficha y el cliente que se iban a cobrar.

## Pruebas

- Playwright: `e2e/tests/hu-131-cobrar-sin-caja-abrir-caja.spec.ts` (AC1–AC3).
