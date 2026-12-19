# HU-100 — El detalle del turno abre completo, en un solo tiempo

**Como** administradora o profesional, **quiero** que al tocar un turno su detalle aparezca ya completo **para** que no
se agrande ni se mueva el contenido cuando llega el «Aviso al cliente».

Disparador: el detalle del turno (calendario, Inicio y ficha) se abría enseguida y después pedía el estado del último
aviso de WhatsApp; cuando llegaba, la línea «Aviso al cliente» se insertaba arriba de «Profesional», «Servicio» y «Fecha»
y la ventana crecía y empujaba todo.

## Contexto

Solo frontend. La pregunta por los avisos (`GET /api/appointments/{id}/messages`, [HU-WAP-07](Especificacion_Reserva_Online_y_Ficha_Tecnica.md))
pasa de la línea al detalle: la ventana espera la respuesta antes de abrirse (hook `useAppointmentNotices`). Si el canal de
WhatsApp está apagado no se pide nada y abre al instante; si la respuesta falla o tarda más de 800 ms, abre igual sin la línea
(que, si llega después, se agrega). Los textos y estados del aviso no cambian.

## Criterios de aceptación

1. **Abre completo.** Con un turno que tiene aviso, en el momento en que aparece el detalle la línea «Aviso al cliente» ya
   está dentro.
2. **No cambia de tamaño.** Después de abrirse, el detalle mantiene su alto.
3. **Nunca se queda esperando.** Sin canal de WhatsApp abre al instante y sin pedir nada; si la respuesta falla o tarda más
   de 800 ms, el detalle abre igual (sin la línea).
