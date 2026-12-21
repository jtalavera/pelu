# HU-122 · Hoy: el número de turnos coincide y los cancelados van aparte

**Como** administradora,
**quiero** que el número junto a «Turnos de hoy» sea el mismo que «N turnos hoy» del resumen,
**para** no ver 4 en un lugar y 5 en otro.

## Qué pasaba

- «4 turnos hoy» (resumen) cuenta solo los turnos que ocurren (pendientes, confirmados, en curso y completados; HU-118).
- El número de «Turnos de hoy» contaba todas las filas de «Por atender o cobrar», incluidos los cancelados y los que no asistieron
  (5 en vez de 4), y esas filas aparecían mezcladas con lo que sí falta atender o cobrar.

## Criterios de aceptación

1. El número junto a «Turnos de hoy» es el mismo que el del resumen: los turnos por atender o cobrar más los cobrados, sin
   cancelados ni «No asistió». No cambia al usar el buscador.
2. «Por atender o cobrar» muestra solo lo que falta atender o cobrar.
3. Los turnos cancelados y los de «No asistió» esperan plegados en un grupo **«Sin atender»** (con su cantidad y la leyenda
   «Cancelados o no asistió») debajo de «Cobrados».
4. «Sin atender» se despliega a pedido y muestra cada turno con su estado; el buscador lo abre solo cuando lo que coincide es uno de ellos.
5. Textos en español e inglés, tema claro y oscuro; en el celular (360 px) el encabezado del grupo mide al menos 44 px y no hay
   desplazamiento horizontal.

## Verificación

- Vitest `DashboardPage.test.tsx`.
- Playwright `hu-122-hoy-turnos-sin-atender.spec.ts`; los specs que buscan filas en «Hoy» usan `revealAppointmentRow`, que ahora
  también abre «Sin atender».
