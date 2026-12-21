# HU-114 · Un aviso que llegó por email no figura en «Requieren atención»

**Tipo:** mejora

## Contexto
En Resumen y Hoy, «Requieren atención: el aviso no llegó» lista los turnos de reserva online cuyo último
aviso de WhatsApp falló. Si ese mismo aviso ya salió por email (el respaldo cuando WhatsApp no puede
llevarlo), la clienta sí lo recibió: el turno seguía en la lista hasta que empezaba, con el texto
«No entregado por WhatsApp (se le envió un email)».

## Criterios de aceptación
1. **AC1** · Un turno online cuyo último aviso falló por WhatsApp **y** salió por email no figura en «Requieren atención».
2. **AC2** · Un turno cuyo último aviso falló y no salió por ningún canal (sin email, o el email no salió) sigue figurando, con el teléfono para llamarla.
3. **AC3** · El turno sigue en la lista de solicitudes (pendiente de aprobar); solo sale de «Requieren atención».

## Pruebas
- Playwright: `e2e/tests/hu-rsv-07-aprobar-reservas.spec.ts` («HU-114 …»; el caso AC7/8 existente cubre AC2).
