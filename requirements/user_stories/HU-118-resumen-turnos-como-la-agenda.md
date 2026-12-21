# HU-118 · «Turnos de hoy» del Resumen cuenta lo mismo que la Agenda

**Como** administradora del salón,
**quiero** que el número grande de «Turnos de hoy» coincida con los turnos que veo en la Agenda,
**para** no encontrarme con 8 en el Resumen y 4 en la Agenda sin saber por qué.

Mockup elegido: opción A2 («píldora gris») — https://claude.ai/artifact/Lj8dNBMaX5RMxxetKvETMh

## Criterios de aceptación

1. El total de «Turnos de hoy» cuenta solo los turnos pendientes, confirmados, en curso y completados (los mismos que muestra la
   Agenda). Los cancelados y los «No asistió» no entran.
2. Si hay turnos cancelados o con «No asistió» hoy, debajo de «pendientes» y «confirmados» aparece una píldora gris
   «N sin atender» (en inglés «N not attended»); al pasar el mouse explica qué cuenta. Esos turnos no se listan ni se abren desde
   ahí.
3. Si no hay ninguno, la píldora no aparece.
4. Mismo criterio en el panel «Hoy» (`appointmentsToday.total` del dashboard): el API suma `unattended` (cancelados + no asistió).
5. Textos en español e inglés; tema claro y oscuro; en el celular la píldora no desborda la tarjeta.

## Verificación

- JUnit `DashboardServiceTodayAppointmentsTest`.
- Vitest `ResumenPage.test.tsx` (píldora presente / ausente).
- Playwright `hu-77-resumen.spec.ts` (AC3 y «HU-118»).
