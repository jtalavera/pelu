# HU-COM-40 · Catálogo: el % de comisión que paga cada servicio y producto

| Campo      | Valor              |
| ---------- | ------------------ |
| **ID**     | HU-COM-40          |
| **Módulo** | Comisiones (front) |
| **Estado** | `In Progress`      |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Las capas del % (propio, grupo, general) vienen de [HU-COM-20](HU-COM-20-comisiones-reglas-simples.md). Opción C (pastilla junto al nombre) del mockup aprobado.

## Historia

Como administradora, quiero ver en cada servicio y producto del Catálogo el % de comisión que de verdad se le aplica (el propio, el de su grupo o el general de su tipo), en vez de una etiqueta «Sin % de comisión» que solo avisa de lo que falta, para saber de un vistazo qué paga cada ítem sin entrar a cada uno.

## Criterios de aceptación

1. **AC1 · El % aplicado en cada fila.** Con comisiones activas y rol ADMIN, cada servicio y producto **activo** muestra una pastilla con el % que paga: su % propio si lo tiene, si no el de su grupo, si no el general de su tipo (servicios o productos). Ya no existe la etiqueta «Sin % de comisión».
2. **AC2 · De dónde viene.** La pastilla indica su origen: gris = general, color de grupo = del grupo, verde = propio (`data-source` `GENERAL` / `GROUP` / `OWN`). El color no va solo: el origen está en el `title` y en el `aria-label` («Comisión 40 %, del grupo Alisado»).
3. **AC3 · Excepciones por profesional.** Si algún profesional cobra un % distinto en ese ítem, junto a la pastilla dice «+N excepción/excepciones»; sin excepciones no aparece.
4. **AC4 · Leyenda.** Debajo de la lista hay una leyenda con los tres colores («el % general de servicios / de productos», «el % de su grupo», «un % propio del ítem»); solo se ve si hay ítems con % que mostrar.
5. **AC5 · Se mantiene al día.** Al guardar un % desde la solapa «Comisión» del ítem y cerrar la ventana, la fila muestra el % nuevo y su origen.
6. **AC6 · Sin comisiones, sin pastilla.** Con el módulo apagado para el salón (o sin rol ADMIN) no se ve ninguna pastilla ni la leyenda.
7. **AC7 · Celular.** En 390 px la pastilla y «+N excepciones» quedan junto al nombre (bajan de renglón si hace falta) sin desbordar la fila.

## Fuera de alcance

- Cambiar cómo se calcula el % (HU-COM-20) o el endpoint `rules-view`: solo se usa lo que ya devuelve.
- Los ítems inactivos no muestran pastilla (no están en la vista de reglas).
