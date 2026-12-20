# HU-110 · La clienta recibe la confirmación cuando el salón le agenda un turno

**Como** clienta a la que el salón le agenda un turno (desde la agenda o desde el asistente),
**quiero** recibir un aviso con el día, la hora, la profesional y el enlace para gestionarlo,
**para** saber que el turno existe sin esperar al recordatorio, que sale recién 25 h antes.

Hasta ahora un turno agendado por el salón no avisaba nada (HU-WAP-04 criterio 8): una clienta con el turno a 10 días no se
enteraba hasta el recordatorio, y no tenía el enlace para confirmarlo, moverlo o cancelarlo.

## Criterios de aceptación

1. Al agendar un turno desde la agenda, la clienta recibe el aviso de turno confirmado con los mismos datos y el mismo
   enlace que los avisos de cambios del salón (HU-WAP-04 criterio 10): por WhatsApp si tiene consentimiento vigente, por
   email si no (o si la plantilla no está disponible).
2. Lo mismo ocurre al confirmar la tarjeta «Agendar turno» del asistente.
3. Una clienta sin celular ni email no recibe nada y no deja registro en «Avisos enviados».
4. Un turno que ya pasó o que ya está cerrado (cancelado, completado, no se presentó) no avisa.
5. Si el aviso falla, el turno igual queda agendado (el aviso nunca revierte ni rompe la creación).
6. El aviso queda registrado como cualquier otro (WhatsApp en su registro; email en «Avisos enviados»).

## Notas

- Se reutiliza el aviso `CONFIRMED` y la plantilla `pelu_turno_confirmado`: no hay plantillas nuevas.
- No se deduplica con el recordatorio: un turno agendado con menos de 25 h de anticipación recibe la confirmación y el
  recordatorio (que además le permite confirmar con un toque, HU-104).

## Verificación

- JUnit: `SalonChangeNoticesIntegrationTest` (WhatsApp, email sin consentimiento, sin contacto, turno pasado, turno cerrado).
- Playwright: `hu-wap-04-mensajes-reserva.spec.ts` (AC8: WhatsApp, email y sin contacto desde la agenda) y
  `asistente/hu-ast-06-agendar-turno-desde-el-chat.spec.ts` (AC15: tarjeta del asistente). Los specs de WhatsApp (04b, 05,
  06, 07, 08) y `hu-106` agendan el turno antes de darle contacto a la clienta, para que esta confirmación no altere sus conteos.

## Cambio incluido: retención del registro de WhatsApp (HU-WAP-07 criterio 9)

A pedido, en esta misma rama: el registro `whatsapp_messages` ya no enmascara a los 90 días, **borra** (igual que el registro de
avisos por email, HU-106). No se pierde el consumo: el reporte mensual y las cuotas se calculan desde `whatsapp_usage_daily`
(un contador por salón, día y finalidad que se incrementa al enviar y no se borra), no desde esas filas.

- Se borran solo los mensajes terminados; los que esperan envío o reintento nunca.
- Qué se pierde pasado el plazo: el último estado del aviso en el detalle de un turno agendado con más de 90 días de
  anticipación, y la línea del aviso en «Avisos enviados» (que ya mostraba como máximo 90 días).
- Verificación: JUnit `WhatsAppDeliveryIntegrationTest` (se borra el viejo, el reciente queda, el que espera reintento queda) y
  Playwright `hu-wap-07` AC9 (se borra y el reporte mensual de consumo no cambia).
