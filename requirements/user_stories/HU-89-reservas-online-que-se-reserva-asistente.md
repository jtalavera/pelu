# HU-89 — «Qué se reserva» como asistente de 3 pasos: categorías → ajustes → profesionales

> **Reemplazada por [HU-91](HU-91-reservas-online-categorias-lista-y-detalle.md):** el asistente no convenció.
> «Qué se reserva» volvió a las dos secciones «Servicios» y «Profesionales» (como en HU-87), con «Servicios»
> rediseñado como lista de categorías + detalle. Los criterios de abajo describen la pantalla anterior.

**Como** administradora del salón, **quiero** elegir qué se puede reservar online y quién lo hace con pasos
cortos y claros **para** no tener que tildar servicio por servicio cuando el salón tiene cientos de servicios
y varias profesionales.

Mockups: opción E de https://claude.ai/artifact/5cBxuEFdjQtDUnpwbmDvsf. Disparador: en Configuración →
Reservas online → «Qué se reserva» (HU-87) con 186 servicios, «Tratamientos» (87 servicios, nombres largos en
mayúsculas) salía primero y ocupaba media pantalla, y elegir servicios y profesionales no era práctico.
**Reemplaza a [HU-87](HU-87-reservas-online-que-se-reserva-por-secciones.md).**

## Contexto

Es solo presentación: la pantalla edita el mismo borrador de siempre (qué servicios se ofrecen, qué profesionales
se pueden elegir y qué servicios hace cada una) y se guarda con el mismo «Guardar cambios». No hay cambios en el
backend ni en la API. Los tres pasos se recorren con un stepper arriba (`Categorías · Ajustes · Profesionales`)
y con los botones «Siguiente» y «Atrás».

**Orden de las categorías** (en todas las pantallas que agrupan por categoría, incluido el paso 3): alfabético
sin distinguir tildes ni mayúsculas, luego los servicios «Sin categoría» y, siempre al final, «Tratamientos».

**Perfiles rápidos.** El mockup mostraba atajos como «Peluquería» o «Uñas y estética» en el paso 3: no se
implementaron porque las categorías son datos de cada salón. En su lugar cada profesional tiene «Todos /
Ninguno» y «Copiar de otra profesional».

## Criterios de aceptación

1. **Paso 1: fichas de categoría.** Hay una ficha por categoría con su nombre, «N servicios», un interruptor y su
   estado («Se ofrecen todos», «N de M · se ofrecen algunos» o «No se ofrece»). Van en el orden descrito arriba:
   «Tratamientos» siempre es la última.
2. **El interruptor ofrece toda la categoría.** Prender la ficha ofrece todos sus servicios y apagarla los
   quita; «Todas / Ninguna» actúan sobre todas las categorías; el pie resume «N servicios se ofrecen en M
   categorías».
3. **«Ajustar».** Las fichas que se ofrecen tienen «Ajustar», que abre el paso 2 con esa categoría abierta. El paso
   2 lista solo las categorías que se ofrecen y abre solas las que se ofrecen en parte.
4. **Paso 2: ajustes.** Cada categoría lista sus servicios con casilla, con «Todos / Ninguno» por categoría y un
   buscador (sin distinguir tildes ni mayúsculas). Destildar los últimos servicios de una categoría no la hace
   desaparecer del paso.
5. **Paso 3: profesionales.** Una fila por profesional con foto, «Hace X de Y servicios», aviso «Sin horario» si
   no tiene horario cargado e interruptor «Se puede elegir online». Apagada, la fila explica cómo activarla; prendida,
   muestra una ficha por cada categoría que se ofrece. Hay buscador de profesionales.
6. **Fichas de categoría de la profesional.** Tocar una ficha le da a la profesional todos los servicios de esa
   categoría o se los quita; si hace solo algunos, la ficha muestra «N/M».
7. **Detalle.** Cada profesional tiene «Todos / Ninguno», «Ajustar» (sus servicios uno por uno, agrupados por
   categoría y con buscador) y «Copiar de otra profesional» (copia solo lo que se ofrece).
8. **Solo lo que se ofrece.** El paso 3 no muestra lo que no se ofrece (avisa cuántos servicios quedan fuera y
   lleva a «Categorías»); si no se ofrece nada, lo dice. Apagar una categoría se la quita a todas las profesionales.
9. **Navegación.** El stepper y «Atrás / Siguiente» mueven entre pasos. Los botones «Marcar servicios» y «Elegir
   profesionales» de la tarjeta de estado (HU-88) abren el paso 1 y el paso 3, aunque la persona esté en otra pestaña.
10. **Guardado.** Se guarda con el «Guardar cambios» de la pantalla; al recargar se ve lo guardado y «Descartar»
    devuelve lo guardado en todos los pasos.
11. **Móvil.** En 390 px los tres pasos no tienen scroll horizontal, las fichas van una por fila y las fichas de
    categoría de la profesional miden al menos 44 px de alto.
12. **Tema oscuro.** En tema oscuro los tres pasos se leen.

## Pruebas

- Playwright: `e2e/tests/hu-89-reservas-online-que-se-reserva-asistente.spec.ts` (un test por criterio). También se
  actualizaron `rsv-02b-pantalla-reservas-online.spec.ts` y `hu-88-reservas-online-estado-con-pasos.spec.ts`, que
  usaban las secciones anteriores.
- Vitest: `BookingCatalogSection.test.tsx` (orden de categorías, los tres pasos) y `BookingSettingsPage.test.tsx`.
