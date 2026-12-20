# HU-103 — Las tres pestañas de «Editar profesional» con la misma tarjeta

**Como** administradora, **quiero** que Datos, Horario y descanso, y Acceso se vean y se usen igual **para** no tener que
reaprender cada pestaña, y que Acceso ocupe menos alto.

Disparador: tras HU-101 la pestaña Acceso tenía tarjetas grandes con interruptor, mientras Datos eran campos sueltos y
Horario eran siete filas con borde y un bloque de descanso aparte. Mockup elegido: opción A («Todas las pestañas con la misma
tarjeta»).

## Contexto

Solo frontend. Un único molde (`ProfessionalSectionCard`): **ícono · título con una línea de explicación · interruptor o botón
a la derecha**, y los campos debajo de una línea. Una tarjeta con interruptor se marca con borde de color mientras está
prendida. Cada pestaña abre con una línea de explicación. Las tarjetas tienen el mismo radio, padding y tamaños en las tres.

- **Datos:** «Datos personales» (nombre, apodo y teléfono), «Foto» (botón para elegir o cambiar la imagen; vista previa, «Quitar
  foto» y ayuda debajo) y «Horario» (resumen y botón «Editar» que abre la pestaña Horario).
- **Horario y descanso:** «Días y horas de trabajo» (un interruptor por día y las horas solo si el día está prendido) y
  «Descanso diario» (interruptor en el encabezado; desde, hasta, nombre y días debajo).
- **Acceso (más compacta):** las dos tarjetas de HU-101, con la explicación al lado del título; el rótulo y el campo (PIN, Email)
  en la misma línea; una fila «Estado» con el estado del acceso y «Reenviar invitación» si está pendiente. Desaparece la lista de
  tres pasos.

## Criterios de aceptación

1. **Mismo molde.** Las tres pestañas abren con una línea de explicación y se arman con tarjetas iguales (ícono, título y
   descripción, mismo radio).
2. **Datos.** Datos personales, foto y horario en tarjetas propias; «Editar» lleva a la pestaña Horario.
3. **Horario.** Un interruptor por día; las horas aparecen solo con el día prendido (apagado dice «Día libre»); el descanso es una
   tarjeta con su interruptor.
4. **Acceso compacta.** PIN y Email con el rótulo a la izquierda en la misma línea, fila «Estado», sin lista de pasos, y la
   pestaña con las dos formas prendidas mide menos de 600 px de alto.
5. **Celular y oscuro.** En 390 px no hay scroll horizontal en ninguna pestaña, las tarjetas caben en el ancho y los títulos se
   leen en tema oscuro.
