# HU-119 · El celular de la clienta creada desde la reserva online se puede editar

**Como** administradora,
**quiero** abrir y guardar la ficha de una clienta que se agendó desde la reserva online,
**para** no encontrarme con «Ingresá los 10 dígitos del teléfono» en un número que está completo.

## Qué pasaba

La reserva online guardaba el celular en formato internacional (`+595982402579`), pero el formulario de Clientes solo acepta
`(0982) 402-579`. Al editar, el teléfono salía como inválido y no se podía guardar.

## Criterios de aceptación

1. Una ficha creada desde la reserva online guarda el celular paraguayo como `(0981) 123-456` (el formato del formulario). El
   número de WhatsApp del consentimiento y el contacto del turno siguen en formato internacional.
2. Al abrir una ficha que ya quedó con `+595…`, el formulario la muestra como `(0982) 402-579` y se puede guardar sin error de
   teléfono.
3. Una migración (V137) reescribe al formato local las fichas existentes con la forma exacta `+5959XXXXXXXX`; cualquier otro valor
   queda igual (números de otros países, fijos, ya formateados).
4. Las búsquedas por teléfono y el consentimiento de WhatsApp siguen funcionando: comparan el número normalizado, no el texto.

## Verificación

- JUnit `PhoneNumberNormalizerTest` (`toLocalDisplay_*`) y `PublicBookingConfirmIntegrationTest` (teléfono de la ficha).
- Vitest `paraguayPhone.test.ts` (`toLocalParaguayPhone`).
- Playwright `bugfix-telefono-cliente-reserva-online.spec.ts` (reserva online y ficha antigua).
