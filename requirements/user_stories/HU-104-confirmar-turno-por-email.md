# HU-104 · Confirmar el turno desde el enlace del recordatorio (email y WhatsApp)

## Historia

Como **clienta** que recibe el aviso de su turno por **email** (porque no tiene WhatsApp habilitado), quiero **confirmar que voy a ir con un clic**, para que el salón sepa que cuenta conmigo, igual que quien responde «Confirmo» en WhatsApp.

## Contexto

- Un turno que carga el salón en su agenda queda **Pendiente**. El recordatorio sale solo, por WhatsApp si la clienta lo permite y, si no, por **email**.
- Hasta ahora el email solo avisaba: no traía enlace ni forma de confirmar. Solo el botón «Confirmo» de WhatsApp pasaba el turno a **Confirmado**.
- El enlace firmado del turno (RSV-06, `/r/<salón>/turno/<token>`) ya existe y también lo recibe el aviso de WhatsApp.

## Criterios de aceptación

1. **El email lleva el enlace.** El recordatorio por email incluye el enlace del turno. Si el turno está pendiente de confirmar, el texto invita a confirmarlo con un clic; si ya está confirmado, ofrece verlo, reprogramarlo o cancelarlo. Sin enlace disponible el email queda como antes.
2. **La pantalla ofrece confirmar.** Un turno **pendiente del salón** muestra «Esperando tu confirmación» y el botón «Confirmar mi turno» (sin el aviso «el salón tiene que aprobar»).
3. **Confirmar.** Pasa el turno a **Confirmado**, registra el momento de su respuesta y queda **auditado** (`appointments`/`client-confirm`, origen enlace). Pedirlo dos veces no cambia nada.
4. **El enlace no se gasta.** Después de confirmar puede seguir viendo, cambiando el horario o cancelando desde el mismo enlace. Abrir el enlace **no** confirma solo (solo el botón).
5. **Solicitudes online.** Una solicitud hecha en la reserva online que **espera la aprobación del salón** no se puede confirmar (409 `CONFIRM_NOT_AVAILABLE`) y no muestra el botón.
6. **Seguridad.** Un enlace malo, viejo o de un turno terminado responde el mismo 404 de siempre; un salón inexistente, la página neutra (RT-01).
7. **Móvil y oscuro.** La pantalla no desborda a 360 px, el botón mide al menos 44 px y se lee en tema oscuro. Textos en español e inglés.

## Cobertura automática

- Playwright: `e2e/tests/hu-104-confirmar-turno-por-email.spec.ts` (criterios 2 a 7); `rsv-a5a-gestionar-turno.spec.ts` actualizado con los dos campos nuevos de la vista.
- JUnit: `PublicManageIntegrationTest` (confirmar, idempotencia, enlace vigente, solicitud online, 404) y `AppointmentReminderServiceTest` / `AppointmentReminderPersistenceServiceTest` (**criterio 1**).
- **Criterio 1 no se ve en Playwright:** el entorno e2e no envía emails, solo los registra; el cuerpo del mensaje se verifica en JUnit.
