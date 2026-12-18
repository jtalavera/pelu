# HU-92 — «Reglas» de Reservas online: tarjetas, números con − / + y resumen en vivo

**Como** administradora del salón, **quiero** ver las reglas de la reserva ordenadas por tema y un resumen
de cómo las ve mi clienta **para** entender de un vistazo qué estoy configurando sin leer una columna de
campos sueltos.

Mockups: opción C de https://claude.ai/artifact/H5VBskjY9d75QfPHnbKCdj. Disparador: la pestaña «Reglas»
era una lista de campos numéricos sin jerarquía, con etiquetas largas con la unidad entre paréntesis
(«Anticipación mínima (horas)»).

## Contexto

Es solo presentación: no cambia qué reglas existen, sus límites ni cómo se guardan (mismo borrador, mismo
«Guardar cambios», mismos errores). No hay cambios en el backend ni en la API.

Límites (sin cambios): anticipación 0–168 h, días adelante 1–365, turnos futuros por celular 1–20, tiempo para
responder 1–72 h (solo con aprobación manual), plazo de cancelación 0–168 h (0 = hasta el momento del turno).

## Criterios de aceptación

1. **Tres tarjetas y el resumen.** «Cuándo se puede reservar», «Aprobación» y «Cancelación por la clienta», cada una
   con su icono; a la derecha, en escritorio, la columna «Así lo ven tus clientas» con un titular («Puede reservar
   desde dentro de 2 horas hasta dentro de 30 días.») y una línea de tiempo «Ahora → +2 h → +30 días».
2. **Números con − / + y la unidad.** Anticipación, días adelante, turnos futuros por celular, tiempo para
   responder y plazo de cancelación se cambian con − / + (sin salir del mínimo y del máximo) o escribiendo; la
   unidad («horas», «días», «turnos») va dentro del control. El resumen cambia al instante; con 0 horas dice
   «desde este mismo momento».
3. **Separación entre horarios.** Tres botones (15 / 30 / 60 min) en lugar de una lista; el resumen la repite.
4. **Números inválidos.** El resumen avisa que faltan valores válidos y «Guardar» no guarda; cada campo explica la
   regla y un ejemplo, como siempre.
5. **Aprobación.** Dos tarjetas (manual / automática) con su explicación; «Tiempo para responder» solo existe con
   aprobación manual. El resumen cuenta cada caso, y también si se puede elegir «Cualquiera».
6. **Cancelación.** El plazo (0 = hasta el momento del turno) y la política opcional se reflejan en el resumen
   («Se le muestra tu política de cancelación»).
7. **Guardar y recargar.** Todos los valores se guardan juntos y se conservan al recargar.
8. **Celular.** El resumen va primero, con el titular y la línea de tiempo, y la lista de reglas se pliega
   («Ver todas las reglas»); sin scroll horizontal; los botones − / + miden al menos 44 px.
9. **Tema oscuro.** El resumen y los controles se leen en tema oscuro.

## Fuera de alcance

- Nuevas reglas o cambiar límites (backend / API).
- El control de pasos (− / +) es local a `src/frontend/src/components/BookingRulesSection.tsx`; si se quiere
  reutilizar, se propone subirlo al design system (no se hizo automáticamente).

## Pruebas

`e2e/tests/hu-92-reservas-online-reglas-con-resumen.spec.ts` (un test por criterio) y
`src/frontend/src/components/BookingRulesSection.test.tsx` (unitarias). `rsv-02b-pantalla-reservas-online.spec.ts`
se actualizó con las etiquetas nuevas.
