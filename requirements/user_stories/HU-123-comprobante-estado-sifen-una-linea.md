# HU-123 · Comprobante: el estado de SIFEN en una sola línea

**Como** administradora,
**quiero** que el detalle de un comprobante diga, en una línea simple, si ya se envió a SIFEN y cómo está,
**para** no creer que sigue «enviándose» cuando el comprobante ya salió y solo espera la respuesta.

## Qué pasaba

- Un comprobante que ya había salido hacia SIFEN decía «Enviando a SIFEN…» con una ruedita girando (HU-121), igual que uno
  todavía en cola. Parecía que algo se estaba enviando cuando solo se esperaba la respuesta.

## Criterios de aceptación

1. **Firmado pero todavía no salió**: «En cola» + pastilla ámbar «Pendiente».
2. **Ya salió y SIFEN no respondió** (el caso de «Pendiente de verificación»): «Enviado a SIFEN» + pastilla ámbar «Pendiente».
   Todo en **una sola línea** bajo la fecha, en la cabecera (arriba de los ítems). Nada gira: no hay ruedita ni «Enviando…».
3. **SIFEN aprobó** (con o sin observación): «Enviado a SIFEN» + pastilla verde «Aprobado»; desaparece la nota de «validación
   pendiente».
4. **SIFEN rechazó**: «Enviado a SIFEN» + pastilla roja «Rechazado»; el bloque «Corregir y reenviar» sigue visible.
5. En el celular (360 px) la línea cabe en la pantalla (si no entra, la pastilla pasa a la línea de abajo) y no hay
   desplazamiento horizontal.
6. Textos en español e inglés; tema claro y oscuro (la pastilla es la misma `StatusPill` de todo el sistema: el color nunca va solo).
7. El comprobante anulado y el que nunca fue a SIFEN mantienen la píldora de siempre.

## Reemplaza

- HU-121 criterio 1 (la línea «Enviando a SIFEN…» / «Aprobado por SIFEN» / «Requiere atención»).

## Verificación

- Vitest `InvoiceStatusLine.test.tsx`.
- Playwright `hu-123-comprobante-estado-sifen-una-linea.spec.ts`; `hu-120-comprobante-estado-y-hoja.spec.ts` e
  `issue-175-corregir-y-reenviar.spec.ts` actualizados al nuevo texto.
