# HU-99 — «Editar profesional» con pestañas: Datos · Horario y descanso · Acceso

**Como** administradora del salón, **quiero** que la ventana de la profesional se divida en pestañas **para** no tener que
bajar dos pantallas cuando abro el horario y el descanso, y encontrar cada cosa en su lugar.

Mockups: opción A de https://claude.ai/artifact/1EhEawXq6LijXxzrxeQ6fn. Disparador: con «Cambiar» abierto, la ventana
sumaba nombre, apodo, teléfono, 7 filas de días, el bloque de descanso ([HU-79](HU-79-descanso-diario-de-profesionales.md))
y «Más opciones», y no entraba en una pantalla. **Solo cambia la presentación**: los campos, las validaciones y lo que se
guarda son los mismos, con un único «Guardar» para todo.

## Contexto

Solo frontend. La ventana (nueva y editar) abre en **Datos** (nombre, apodo, teléfono y un resumen del horario con «Editar»).
**Horario y descanso** muestra el resumen, los 7 días y el descanso diario, sin «Cambiar/Listo». **Acceso** reemplaza a
«Más opciones»: correo, acceso al sistema, PIN y foto. Los pestañas no son pasos: se puede ir y volver sin perder lo escrito.

## Criterios de aceptación

1. **Tres pestañas.** La ventana tiene las pestañas «Datos», «Horario y descanso» y «Acceso» y abre en «Datos», que muestra
   nombre, apodo, teléfono y el resumen del horario con «Editar».
2. **Horario y descanso aparte.** Los 7 días y el descanso solo se ven en su pestaña (no debajo de los datos); «Editar» en el
   resumen lleva a esa pestaña, y el resumen se actualiza al cambiar el descanso.
3. **Acceso aparte.** Correo, PIN, acceso y foto están en «Acceso» (ya no hay «Más opciones»).
4. **Sin perder lo escrito.** Lo cargado en una pestaña se conserva al pasar a otra y un solo «Guardar» guarda todo.
5. **Errores a la vista.** Si al guardar falla un campo de otra pestaña (nombre vacío, horario incompleto, correo inválido), la
   ventana pasa a la pestaña con el error y lo muestra.
6. **«Guardar» siempre a la vista.** Los botones «Cancelar» y «Guardar» están en el pie fijo de la ventana: se ven en cualquier
   pestaña, aunque el contenido (por ejemplo el horario con el descanso abierto) haga scroll dentro de la ventana, y en 1440×900
   la ventana no se sale de la pantalla.
7. **Celular y tema oscuro.** En 390 px de ancho no hay scroll horizontal y las pestañas se leen; en tema oscuro el texto de la
   pestaña activa y la inactiva se distingue del fondo.
