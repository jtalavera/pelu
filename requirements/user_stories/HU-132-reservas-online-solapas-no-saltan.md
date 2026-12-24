# HU-132 · Reservas online: las solapas no hacen saltar la pantalla

**Como** administradora, **quiero** que al cambiar de solapa en Configuración › Reservas online la solapa que toqué se quede donde está, **para** no perder de vista lo que estaba haciendo.

## Qué pasaba

Las solapas tienen alturas muy distintas («Reglas» mide unos 2.300 px; «Presentación y avisos» y «Qué se reserva», unos 1.000 px). Con la pantalla un poco bajada, al pasar de «Reglas» a una solapa baja la página se acortaba, el navegador tiraba el scroll hacia atrás y todo —las solapas incluidas— bajaba de golpe (unos 190 px en una ventana de 900 px).

## Criterios de aceptación

- **AC1** — De «Reglas» a «Presentación y avisos», la solapa tocada no se mueve en la pantalla.
- **AC2** — De «Reglas» a «Qué se reserva», lo mismo.
- **AC3** — Al pasar de una solapa baja a «Reglas» (la página crece) tampoco se mueve nada.
- **AC4** — En el celular (360 px) tampoco.

## Cómo se resuelve

La misma solución de [HU-127](HU-127-tablas-no-saltan-al-filtrar.md): `useKeepScrollOnChange([tab, catalogSection])` sobre el contenedor de las solapas. Solo cambia `BookingSettingsPage.tsx`.

## Pruebas

- Playwright: `e2e/tests/hu-132-reservas-online-solapas-no-saltan.spec.ts` (AC1–AC4). Solo AC1 reproduce el salto sin la corrección (192 px); AC2–AC4 son guardas.
