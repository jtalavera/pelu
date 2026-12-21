# HU-116 · El email dice con claridad hasta cuándo se puede cambiar o cancelar

**Como** clienta que recibe el recordatorio de mi turno por email,
**quiero** que la hora límite se entienda sin dudas (día de la semana, parte del día y cuánto falta respecto del turno),
**para** no confundir «02:00» con las 2 de la tarde ni dudar de si el plazo está bien calculado.

Mejora la frase de HU-108 (el plazo sigue siendo el del salón: «Plazo para cancelar o reprogramar», 12 h por defecto).

## Criterios de aceptación

1. La frase nombra el día de la semana y usa la hora de 24 h con «hs» y la parte del día. Ejemplo, para un turno a las 14:00
   con plazo de 12 h: «Podés reprogramar o cancelar desde el enlace hasta el domingo 21/12/2026 a las 02:00 hs de la madrugada
   (12 horas antes de tu turno). Después de ese momento, contactá al salón.»
2. Partes del día: de 00:00 a 05:59 «de la madrugada», de 06:00 a 11:59 «de la mañana», de 12:00 a 18:59 «de la tarde» y de
   19:00 a 23:59 «de la noche».
3. Entre paréntesis dice cuántas horas antes del turno cae el plazo («1 hora» en singular, «N horas» en plural).
4. Con plazo de 0 horas dice «cuando empieza tu turno» en vez de «0 horas antes».
5. Si el plazo ya pasó, el mail sigue diciendo «Ya pasó el plazo…» (sin cambios) y el recordatorio sin enlace no lleva la frase.
6. Los textos existen en español y en inglés.

## Verificación

El e2e no ve el cuerpo de los emails (solo registra que se enviaron), así que se cubre en JUnit:
`AppointmentReminderMessagesTest` (textos reales es/en, singular/plural, plazo 0 h, partes del día) y
`AppointmentReminderServiceTest` (argumentos que arma el servicio, `dayPartKey`).
