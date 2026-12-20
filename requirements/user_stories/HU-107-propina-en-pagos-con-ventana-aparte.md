# HU-107 · Detalle del comprobante: la propina como línea de «Pagos», con ventana aparte

**Como** usuaria del salón, **quiero** que en el detalle de un comprobante la propina no sea una tarjeta que se despliega con un formulario adentro, **para** que el comprobante no se agrande ni parezca otra cosa (un formulario) cuando solo quiero revisarlo o descargar el KuDE.

Alcance: el **detalle del comprobante** (Facturación → historial / «Hoy»). La pantalla «Comprobante emitido» conserva su tarjeta resaltada («¿El cliente dejó propina?»), porque ahí se pregunta justo al emitir.

## Cambio

- La propina pasa a ser una línea dentro de **«Pagos»**: «Propina · sin registrar» con el enlace «+ Registrar propina». Con propinas registradas se listan como un pago más (profesional, forma de pago, monto) y queda «+ Agregar otra propina».
- El formulario (profesional, monto, ¿cómo se pagó?, «+ Otra profesional») se abre en una **ventana chica aparte**, con «Cancelar» y «Registrar · total». Al registrar se cierra y la propina aparece como una línea más.
- «Anular» (solo administrador) sigue en la línea de cada propina, con el mismo diálogo y motivo obligatorio.
- Sin caja abierta: el aviso con «Ir a Caja» se ve en la línea y el formulario queda deshabilitado.

## Criterios de aceptación

1. La propina es una línea de «Pagos»; no hay tarjeta ni solapa que se despliegue ni formulario a la vista.
2. «+ Registrar propina» abre una ventana aparte; el detalle no cambia de tamaño mientras está abierta.
3. Al registrar, la ventana se cierra y la propina queda como una línea más; el administrador puede anularla desde esa línea.
4. «Cancelar» cierra la ventana sin registrar nada.
5. Móvil (360 px) sin desplazamiento horizontal, tema claro y oscuro, ventana dentro de la pantalla, objetivos táctiles ≥ 44 px, es/en.

## Pruebas

- Playwright: `e2e/tests/hu-107-propina-en-pagos-con-ventana-aparte.spec.ts`; actualizados `hu-73-propina-despues-de-emitir.spec.ts` y `hu-75-detalle-propinas-simplificado.spec.ts` (el detalle ya no tiene solapa que se despliega).
- Vitest: `InvoiceTipsPanel.test.tsx` (variante `line`).
