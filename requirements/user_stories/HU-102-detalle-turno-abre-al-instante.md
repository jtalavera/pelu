# HU-102 — El detalle del turno abre al instante

**Como** administradora o profesional, **quiero** que el detalle del turno aparezca apenas toco el turno **para** no
quedarme mirando la pantalla mientras llega el «Aviso al cliente», sin que el contenido se mueva cuando llega.

Reemplaza a HU-100 (el detalle esperaba hasta 800 ms la respuesta del aviso antes de abrirse; eso se sentía como una demora).

## Contexto

Solo frontend. La pregunta por los avisos (`GET /api/appointments/{id}/messages`, [HU-WAP-07](Especificacion_Reserva_Online_y_Ficha_Tecnica.md))
ya no frena la ventana (hook `useAppointmentNotices`):

- La ventana abre siempre al instante. Si el turno muestra «Recordatorio enviado» (`reminderSentAt`), la línea «Aviso al
  cliente» ocupa su lugar (título visible y texto vacío del mismo alto, sin barra gris ni parpadeo) y se completa cuando llega la respuesta.
- Al pasar el mouse por el turno (o tocarlo) el calendario precarga el aviso; la respuesta se recuerda unos minutos, de modo
  que al abrir ya está y volver a abrir el mismo turno es inmediato.
- Si el turno no tiene recordatorio no se reserva lugar. Si la respuesta falla, el marcador desaparece y no hay error.
- Sin canal de WhatsApp no se pide nada, como antes.

## Criterios de aceptación

1. **Abre al instante.** Aunque la respuesta del aviso tarde, el detalle aparece de inmediato, con el lugar del aviso
   marcado, y el aviso ocupa ese lugar al llegar.
2. **No cambia de tamaño.** El detalle mantiene su alto cuando llega el aviso.
3. **Ya está al abrir.** Si el mouse pasó por el turno antes de hacer clic, el aviso se ve apenas abre, sin marcador.
4. **Sin recordatorio, sin reserva.** Un turno sin recordatorio abre sin marcador ni línea.
5. **Si falla, no estorba.** Con la respuesta en error el detalle queda abierto, sin la línea y sin el marcador.
