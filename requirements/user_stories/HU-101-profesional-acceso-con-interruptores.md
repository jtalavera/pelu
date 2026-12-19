# HU-101 · Acceso de la profesional: dos formas de ingresar, cada una con su interruptor

| Campo      | Valor                    |
| ---------- | ------------------------ |
| **ID**     | HU-101                   |
| **Módulo** | Gestión de profesionales |
| **Estado** | `In Progress`            |

## Definiciones transversales

Multi-tenant: datos y acciones solo del **tenant** actual (negocio / HU-02). Convenciones (zona horaria del servidor, etc.): [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales).

---

## Historia de usuario

**Como** administrador del negocio,
**quiero** que la pestaña «Acceso» de «Editar profesional» explique para qué sirven el PIN y el acceso al sistema, y que las dos formas de ingresar se prendan y apaguen igual,
**para** entender sin ayuda qué le estoy dando a cada profesional y cómo se lo quito.

## Contexto

Hasta HU-99 la pestaña «Acceso» mostraba un campo «PIN (4–7 dígitos, opcional)» con un texto que mezclaba tres instrucciones, y un recuadro «Acceso al sistema» con una casilla. Ninguno decía para qué servía ni lo que la profesional podía hacer con él (ver [HU-22](HU-22-asignar-pin-a-profesional.md), [HU-23](HU-23-acceso-al-sistema-para-profesionales.md) y [HU-66](HU-66-ingreso-con-pin-en-dispositivo-compartido.md)).

Mockup elegido: «B2 · Lista de dos filas, las dos con interruptor».

---

## Criterios de aceptación

1. **Dos tarjetas con su explicación.** La pestaña «Acceso» abre con una frase («Hay dos formas de ingresar al sistema…») y dos tarjetas. Cada una tiene, en una sola línea, un ícono, el título y un interruptor; debajo, una descripción de lo que permite:
   - **«En el dispositivo del salón»**: con un PIN, en la tablet o computadora de recepción; elige su nombre, escribe el PIN y ve su agenda.
   - **«Desde su celular o computadora»**: con su email y una contraseña propia, desde donde esté; ve su agenda y agenda turnos.
2. **El PIN se prende y se apaga.** En una profesional nueva el interruptor del PIN está apagado y no hay campo. Al prenderlo aparece «PIN de 4 a 7 números»; al apagarlo, desaparece. El campo sigue enmascarado.
3. **PIN guardado.** Si la profesional ya tiene PIN, al abrir el interruptor está prendido y el campo muestra «••••••»; guardar sin escribir nada lo mantiene, y escribir uno nuevo lo cambia.
4. **Apagar el PIN lo borra.** Con un PIN guardado, apagar el interruptor muestra el aviso «Al guardar se borra el PIN…»; al guardar, la profesional queda sin PIN y al reabrir el interruptor está apagado.
5. **PIN obligatorio mientras esté prendido.** Prender el interruptor y guardar sin escribir un PIN (y sin tener uno guardado) no guarda y muestra el error con un ejemplo («Escribí un PIN de 4 a 7 números, ej.: 4821, o apagá el interruptor»).
6. **Acceso propio.** La tarjeta «Desde su celular o computadora» lleva dentro el email, esté prendida o apagada. El interruptor no se puede prender hasta que haya un email válido (con el texto que lo explica) y la línea «Estatus del acceso al sistema» se ve siempre. Con la invitación enviada o la contraseña creada se ve además el avance en tres pasos (Sin acceso · Invitación enviada · Ya puede ingresar) y el botón «Reenviar invitación» solo mientras la invitación está pendiente.
7. **La foto pasa a «Datos».** La foto no tiene que ver con ingresar: se elige en la pestaña «Datos» y ya no está en «Acceso». Un error de la foto lleva a «Datos».
8. **Celular y tema oscuro.** En 390 px no hay scroll horizontal, el interruptor queda en la misma línea que el título (sin la palabra «Activado»/«Desactivado») y la descripción ocupa todo el ancho. Los textos se leen en tema oscuro.

---

## Notas para estimación y pruebas

- Sin cambios de API: apagar el PIN envía `pin: null`, que ya lo borraba.
- Playwright: `e2e/tests/hu-101-profesional-acceso-con-interruptores.spec.ts`; se actualizan HU-22 (ahora prende el interruptor antes de escribir el PIN) y HU-99 (foto en «Datos»).
