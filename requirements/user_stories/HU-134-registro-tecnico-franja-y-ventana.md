# HU-134 · Registro técnico por categoría: franja a la vista y ventana «Asignar plantillas»

**Como** administradora, **quiero** ver enseguida en Catálogo › Servicios si mis categorías tienen plantilla de registro técnico y poder asignarla desde ahí, **para** no tener que buscar dónde se configura.

## Qué pasaba

La sección «Registro técnico por categoría» (HU-FTE-01) estaba al final de la lista de Servicios, debajo de todo, y era fácil no verla.

## Criterios de aceptación

- **AC1** — Arriba de la lista de servicios (debajo de la búsqueda y las categorías) hay una franja con el título «Registro técnico por categoría» y cuántas categorías tienen plantilla («4 de 6 categorías tienen plantilla…»); si ninguna, invita a asignarlas; si hay categorías con plantilla sugerida sin asignar, lo dice.
- **AC2** — «Asignar plantillas» abre una ventana con todas las categorías, la plantilla de cada una, «Usar la sugerida» y el aviso «Avisar si falta el registro técnico antes de cobrar».
- **AC3** — «Guardar plantillas» cierra la ventana, muestra «Plantillas guardadas.» en la franja y actualiza el conteo; queda guardado al recargar.
- **AC4** — Cancelar, la × o Escape cierran la ventana y descartan lo elegido sin guardar.
- **AC5** — En el celular (360 px) la franja y el botón caben y miden al menos 44 px de alto.
- **AC6** — Sin la función «Registro técnico» activa no hay franja.

## Notas

- Sin cambios en el servidor ni en las plantillas: solo cambia dónde y cómo se asignan.
- La franja reserva su altura mientras carga para que la lista no salte.

## Pruebas

- Playwright: `e2e/tests/hu-134-registro-tecnico-franja-y-ventana.spec.ts` (AC1–AC6); `hu-fte-01-registro-tecnico-ui` actualizado para abrir la ventana.
- Vitest: `TechnicalTemplatesSection.test.tsx`.
