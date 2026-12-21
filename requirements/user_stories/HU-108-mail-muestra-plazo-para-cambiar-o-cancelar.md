# HU-108 · El email del turno muestra hasta cuándo se puede cambiar o cancelar

**Como** clienta que recibe el recordatorio de mi turno por email,
**quiero** ver en el mismo mail hasta cuándo puedo reprogramar o cancelar desde el enlace,
**para** no enterarme recién al abrir el enlace que el plazo ya venció.

El plazo es el del salón (Reservas online → Reglas → «Plazo para cancelar o reprogramar», 12 h por defecto) y es el mismo
que aplica la página «Tu turno» (`MANAGE_DEADLINE_PASSED`).

> La redacción de la frase (día de la semana, «hs», parte del día y horas antes del turno) se aclaró en HU-116.

## Criterios de aceptación

1. El recordatorio por email que trae el enlace del turno (pide confirmar o permite ver/mover/cancelar) incluye una frase con la
   fecha y la hora límite: «Podés reprogramar o cancelar desde el enlace hasta el dd/MM/yyyy a las HH:mm».
2. La hora límite es el inicio del turno menos el plazo del salón, en la zona horaria del salón. Un salón sin configuración
   de reservas online usa el plazo de la plataforma.
3. Si cuando sale el recordatorio el plazo ya pasó, el mail lo dice («Ya pasó el plazo…») y manda a contactar al salón, en vez
   de mostrar una fecha pasada.
4. El recordatorio sin enlace (salón sin reservas online) queda como estaba: no lleva la frase.
5. Los textos existen en español y en inglés.

## Verificación

El e2e no ve el cuerpo de los emails (solo registra que se enviaron; ver HU-104/HU-106), así que el texto y la regla se cubren
en JUnit: `AppointmentReminderMessagesTest` (textos reales es/en), `AppointmentReminderServiceTest` (frase, plazo vencido, sin
enlace), `AppointmentReminderPersistenceServiceTest` y `DeadlineCancellationPolicyTest` (cálculo de la hora límite).
