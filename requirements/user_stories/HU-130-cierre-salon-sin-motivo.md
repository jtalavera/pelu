# HU-130 · Un cierre del salón no muestra su motivo

**Como** administradora, **quiero** que un cierre del salón no hable de «motivo» (por ejemplo «Otro»), **para** que los avisos digan solo lo que importa: que el salón no está disponible.

## Qué pasaba

Al agendar un turno sobre un cierre, el aviso decía «El salón figura cerrado: Otro. ¿Agendar igual?». Lo mismo aparecía en el calendario, en la lista de Ausencias y cierres y en el formulario, que pedía un motivo también para el cierre del salón.

## Criterios de aceptación

- **AC1** — Al agendar sobre un cierre, el aviso dice «El salón figura como no disponible en ese horario. ¿Agendar igual?», sin motivo.
- **AC2** — En el calendario, el aviso del cierre y su sombreado dicen «Todo el salón · No disponible», sin el motivo.
- **AC3** — En Configuración › Ausencias y cierres, la fila de un cierre muestra el período, sin motivo.
- **AC4** — El formulario de un cierre no tiene el campo «Motivo». El de una ausencia de una profesional sí lo mantiene, y sus avisos siguen diciendo el motivo.
- **AC5** — Las ausencias de las profesionales no cambian.

## Cómo se resuelve

Solo cambia la pantalla: el servidor sigue pidiendo un motivo conocido, así que un cierre se guarda con «Otro» y nunca se muestra. Se elimina el texto `femme.calendar.blocks.confirm.closure` que llevaba el motivo.

## Pruebas

- Playwright: `e2e/tests/hu-130-cierre-salon-sin-motivo.spec.ts` (AC2–AC4); AC1 en `rsv-01b-bloqueos-en-calendario.spec.ts` (AC5); AC5 con los specs existentes de ausencias (`rsv-01`, `rsv-01b`).
- Vitest: `CalendarBlocksBanner.test.tsx`, `TimeOffSettingsPage.test.tsx`.
