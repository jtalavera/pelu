# HU-135 · Ficha técnica: quitar alergias y test de parche

**Como** administradora, **quiero** que la ficha técnica tenga solo lo de color y el registro técnico de cada visita, **para** no cargar ni ver datos de salud que el salón no usa.

## Alcance

Se retira por completo HU-FTE-06 («Alergias y test de parche»):

- Sección «Alergias y test de parche» de la ficha técnica de la clienta y su aviso arriba de la ficha.
- Aviso en el detalle del turno, en el editor de la ficha de servicio (con su «Entendido») y el ícono de advertencia en la Agenda.
- Casilla «Requiere test de parche» por servicio y los ajustes (vigencia en meses, bloqueo con test positivo) de Catálogo › Servicios.
- En el servidor: `/api/clients/{id}/allergies`, `/patch-tests`, `/alerts`, `/api/settings/patch-tests`, el error `PATCH_TEST_POSITIVE_BLOCKED` y los campos `requiresPatchTest` (servicios) y `patchAlert` (turnos).
- El paso «Alergias y test de parche» del recorrido guiado de la ficha técnica.

Se queda: notas y fórmula de color de la clienta, historial técnico, registro técnico por visita y plantillas por categoría (HU-68, HU-FTE-01 a 05).

## Criterios de aceptación

- **AC1** — La ficha técnica de la clienta muestra notas, fórmula e historial, sin alergias ni test de parche.
- **AC2** — Catálogo › Servicios conserva las plantillas del registro técnico y no tiene los ajustes del test de parche.
- **AC3** — Los endpoints de alergias, test de parche, alertas y sus ajustes ya no existen: el servidor responde 403 o 404, nunca datos.
- **AC4** — Las respuestas de servicios y turnos ya no traen `requiresPatchTest` ni `patchAlert`.
- **AC5** — El recorrido guiado de la ficha técnica va de «Notas» a «Historial técnico», sin el paso de alergias.

## Notas

- **Los datos ya cargados no se borran**: las tablas `client_allergy_profile` y `client_patch_tests` y las columnas `services.requires_patch_test`, `technical_settings.patch_validity_months` y `technical_settings.block_on_positive_patch` quedan en la base sin usarse (no hay migración que las elimine). Una migración posterior las puede borrar cuando el salón lo decida.
- Al unir dos fichas de clientas (HU-112) esos datos ya no se mueven a la ficha que queda; siguen asociados a la ficha archivada.
- Se retiraron las pruebas `hu-fte-06-alergias-test-parche-api/ui` y el chequeo de aislamiento entre salones de ese módulo en `mt-ficha-tecnica`.

## Pruebas

- Playwright: `e2e/tests/hu-135-quitar-alergias-y-test-de-parche.spec.ts` (AC1–AC5).
- Vitest y JUnit: se retiran los de los componentes y servicios eliminados; el resto sigue verde.
