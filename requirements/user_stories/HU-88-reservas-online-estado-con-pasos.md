# HU-88 — Reservas online: el estado de la página con pasos

**Como** administradora del salón, **quiero** ver arriba de «Reservas online» si mi página está abierta,
qué me falta para abrirla y un botón para resolver cada pendiente **para** no tener que adivinar por qué el
interruptor está bloqueado.

Mockups: opción A de https://claude.ai/artifact/Emh8Wxz9UnH9BpgDEQ3Q2z. Disparador: la parte de arriba de
Configuración → Reservas online mostraba el interruptor apagado y bloqueado, lejos de la explicación, y una
lista de viñetas «Para aceptar reservas falta:» sin ningún botón para ir a resolverlo.

## Contexto

Es solo presentación: se leen los mismos datos de siempre (`readiness.missing` y el catálogo guardado), sin
cambios en el backend ni en la API. Los tres pasos son: la dirección de la página (la asigna Flowbit; el
salón no la edita), qué servicios se ofrecen y qué profesionales se pueden elegir (con su horario cargado).

## Criterios de aceptación

1. **Sin completar.** Con pasos pendientes, la tarjeta dice «Tu página está cerrada» (insignia «Cerrada»),
   muestra el progreso («0 de 3 pasos») con una barra, el interruptor «Aceptar reservas» queda bloqueado con
   el aviso «Se habilita al completar los pasos», y los tres pasos aparecen pendientes: la dirección con
   «Lo hace Flowbit» y los otros dos con sus botones «Marcar servicios» y «Elegir profesionales».
2. **Cada botón lleva al lugar.** «Marcar servicios» abre «Qué se reserva» › Servicios y «Elegir
   profesionales» abre «Qué se reserva» › Profesionales, aunque la persona esté en otra pestaña.
3. **Pasos hechos.** Cada paso resuelto se marca como hecho y resume lo que hay («N de M servicios»,
   «N de M profesionales», la dirección), con un botón «Cambiar» que lleva al mismo lugar; el progreso
   avanza («2 de 3 pasos») y el texto cuenta cuántos faltan. El interruptor sigue bloqueado mientras falte
   alguno.
4. **Todo listo.** Con los tres pasos hechos y la página todavía cerrada, la tarjeta dice «Todo listo para
   abrir tu página», el interruptor se habilita y se resalta, y la dirección muestra Copiar y Abrir.
5. **Abierta.** Al activar el interruptor la tarjeta dice «Tu página está abierta» (insignia «Abierta») y
   muestra el enlace con «Copiar» (copia el enlace y pasa a «¡Copiado!»), «Abrir» y «Compartir» (abre la
   pestaña «Compartir»), más una fila de chips con lo configurado.
6. **Apagar.** Apagar «Aceptar reservas» cierra la página y la tarjeta vuelve a «Todo listo para abrir tu
   página» con el interruptor habilitado.
7. **Texto corto.** El texto introductorio de la pantalla es una sola línea («Configurá cómo reservan tus
   clientas por su cuenta.») y ya no repite el estado.
8. **Móvil.** En un teléfono (390 px) los tres estados no tienen scroll horizontal y todos los botones de
   la tarjeta miden al menos 44 px de alto.
9. **Tema oscuro.** En tema oscuro el titular, la insignia, los pasos y los botones se leen.

## Fuera de alcance

- Cambiar quién asigna la dirección de la página (sigue siendo la plataforma).
- Cambiar el guardado de «Qué se reserva» (HU-87) o las reglas de cuándo puede abrirse la página.
