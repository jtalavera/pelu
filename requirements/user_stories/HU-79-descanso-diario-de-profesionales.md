# HU-79 · Descanso diario dentro del horario de trabajo de una profesional

| Campo      | Valor                      |
| ---------- | -------------------------- |
| **ID**     | HU-79                      |
| **Módulo** | Catálogo / Agenda / Reserva |
| **Estado** | `In Progress`              |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales).

---

## Historia de usuario

**Como** administradora del salón,  
**quiero** cargar el descanso diario de una profesional (por ejemplo el almuerzo de 12:00 a 13:00 de lunes a viernes),  
**para** que no se le ofrezcan turnos en ese horario sin tener que cargar una ausencia día por día.

---

## Contexto

Hoy el horario de trabajo tiene un solo tramo por día y las ausencias (HU de ausencias y cierres) son puntuales. Mockup aprobado: «Opción A — Descanso diario dentro del horario». Una profesional tiene como máximo un descanso, igual para todos los días elegidos.

---

## Criterios de aceptación

1. **Bloque «Descanso diario»** — En el editor de horario de la profesional (Catálogo → Profesionales) hay un bloque «Descanso diario» con un interruptor, hora desde, hora hasta, nombre opcional (ej. «Almuerzo») y los días de la semana en que se repite. Al activarlo se proponen 12:00–13:00 de lunes a viernes.
2. **Validación** — La hora hasta debe ser posterior a la hora desde, hay que elegir al menos un día y el nombre admite hasta 40 caracteres. Cada mensaje dice la regla y da un ejemplo (ej. «12:00 a 13:00»), en es/en.
3. **Se guarda y se vuelve a cargar** — Al guardar, el descanso queda asociado a la profesional y se ve igual al reabrir. Con el interruptor apagado, el descanso se elimina.
4. **Resumen del horario** — El resumen de la profesional muestra el descanso (ej. «· Almuerzo 12:00–13:00»).
5. **Reserva online** — En la reserva online no se ofrecen horarios que se solapen con el descanso en los días en que aplica; un turno que termina justo cuando empieza el descanso sí se ofrece. En los demás días, el horario no cambia.
6. **Asistente** — El asistente (`consultar_disponibilidad`) tampoco ofrece horarios dentro del descanso.
7. **Calendario** — Con la profesional elegida, el calendario muestra una franja rayada con el nombre del descanso (o «Descanso» si no tiene nombre) solo en los días en que aplica.
8. **Turno dentro del descanso desde el calendario** — Al agendar desde el calendario un turno que cae dentro del descanso se muestra un aviso, pero se puede guardar igual.
9. **Idioma, tema y móvil** — Todo el texto está en es/en, se ve bien en tema claro y oscuro, y los controles miden al menos 44 px en móvil.

---

## Notas

- Solo el administrador puede cambiar el descanso (`PUT /api/professionals/{id}/break`).
- El descanso no mueve ni cancela turnos que ya existan.
