# HU-COM-44 · Aviso al generar una liquidación de un período que todavía no terminó

| Campo      | Valor              |
| ---------- | ------------------ |
| **ID**     | HU-COM-44          |
| **Módulo** | Comisiones (front) |
| **Estado** | `In Progress`      |

## Definiciones transversales

Multi-tenant y convenciones: [PRD Femme MVP v1](../prds/femme_historias_usuario_mvp_v1.md#definiciones-transversales). Módulo base: [Módulo de comisiones v1](../prds/femme_modulo_comisiones_v1.md). Pantalla: Comisiones › Liquidar ([HU-COM-15](HU-COM-15-experiencia-rediseno.md)).

## Historia

Como administradora, quiero que el sistema me avise cuando genero una liquidación de un período que todavía no terminó, para saber que las ventas que se hagan hasta el último día quedarán sin liquidar y se pagarán con la liquidación del período siguiente.

## Contexto

Una liquidación toma todas las comisiones sin liquidar hasta el último día del período. Una profesional no puede tener dos liquidaciones que se superpongan (`COMMISSION_PERIOD_OVERLAP`), así que las ventas posteriores a generar, dentro del mismo período, no entran en ninguna liquidación de ese período: se suman a la del período siguiente, con sus fechas originales.

## Criterios de aceptación

1. **AC1 · Aviso.** Al abrir «Generar» en Liquidar, si el último día del período es posterior a hoy, el diálogo muestra un aviso (ámbar) con esa fecha: «El período termina el … y todavía no pasó. Las ventas que se hagan hasta esa fecha quedarán sin liquidar: no se puede generar otra liquidación que se superponga con esta, así que se sumarán a la liquidación del período siguiente».
2. **AC2 · No bloquea.** El aviso es informativo: el botón de confirmar sigue activo y la liquidación se genera igual.
3. **AC3 · Sin aviso cuando no corresponde.** Si el período termina hoy o ya terminó, el diálogo no muestra el aviso.
4. **AC4 · Bilingüe.** El texto está en español e inglés y se ve bien en tema claro y oscuro y en el celular.

## Fuera de alcance

- Impedir la generación o pedir una segunda confirmación.
- Permitir liquidaciones adicionales dentro de un período ya liquidado.
