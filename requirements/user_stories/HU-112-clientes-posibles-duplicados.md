# HU-112 · Clientes: posibles duplicados y fusión de fichas

**Como** administradora del salón **quiero** que el sistema me avise cuando dos fichas de clientes parecen la misma persona, y poder fusionarlas **para** no tener el historial partido en dos y que los avisos y turnos vayan a una sola ficha.

Origen: una reserva online creó una ficha nueva «JUAN TALAVERA» con el mismo teléfono de otra ya existente, porque la reserva busca a la clienta solo por el dato que verificó (el email, en ese caso) y los emails eran distintos. El teléfono que escribe la clienta no se usa para vincularla (no está verificado: cualquiera podría escribir el número de otra persona).

Mockups: https://claude.ai/artifact/PF7NDcX1bMtcxc2u5cXbd8 (opción 1: filtro + etiqueta + revisión lado a lado).

## Regla de detección

Dos fichas **activas** (no la «cliente ocasional») son un posible duplicado cuando tienen el **mismo nombre** (sin distinguir mayúsculas, tildes ni espacios repetidos) **y el mismo teléfono normalizado** («(0971) 890-091», «0971 890 091» y «+595971890091» son el mismo). Sin teléfono válido no se compara. Una ficha archivada por fusión no vuelve a aparecer.

## Criterios de aceptación

1. **Etiqueta y filtro.** En *Clientes* aparece el filtro «Posibles duplicados» con un contador de grupos, y cada ficha afectada lleva la etiqueta «Posible duplicado». Una ficha con el mismo nombre y otro teléfono, o con el mismo teléfono y otro nombre, no se marca. Sin duplicados no aparece el filtro.
2. **Grupo.** Al tocar el filtro se ve cada grupo («Mismo nombre y mismo teléfono») con sus fichas (teléfono, cantidad de turnos, email, última visita, próximo turno) y los botones «Revisar y fusionar» y «No es la misma persona».
3. **Revisión.** «Revisar y fusionar» abre un diálogo con las fichas lado a lado: teléfono, email, turnos, comprobantes, fichas de servicio, última visita, canal y WhatsApp. Queda elegida por defecto la ficha con más historial. Si los emails difieren se resaltan y se elige cuál conservar; el otro queda anotado en las notas de la ficha. El diálogo explica qué pasa al fusionar.
4. **Fusión.** «Fusionar fichas» pide confirmación (ficha que queda, email que queda, aviso de que no se deshace desde la pantalla). Al confirmar, los turnos, comprobantes, fichas de servicio, avisos enviados, alergias y pruebas de parche pasan a la ficha conservada; la otra queda **archivada** (inactiva, apunta a la que se conservó), no se borra; un aviso dice cuánto se movió y la lista se actualiza.
5. **Datos de la ficha conservada.** No se pisa nada de la ficha conservada: lo que solo tenía la otra (RUC, dirección, cumpleaños, canal, fórmula de color…) se completa; las notas se juntan; una baja de WhatsApp de cualquiera de las dos se respeta y el consentimiento solo se hereda si era para ese mismo teléfono.
6. **No es la misma persona.** Descarta el par: las fichas siguen como están y no se vuelven a sugerir (tampoco después de recargar).
7. **Guardas.** El servidor solo fusiona fichas que siguen siendo duplicadas del mismo salón (`CLIENTS_NOT_DUPLICATES`, `CLIENT_NOT_FOUND`), nunca una ficha consigo misma (`CLIENT_MERGE_SAME`), ni una ya archivada (`CLIENT_INACTIVE`), y el email elegido debe ser de una de las dos (`CLIENT_MERGE_EMAIL_INVALID`).
8. **Solo la administradora.** Una profesional no puede ver ni fusionar duplicados (403). Cada fusión y cada descarte quedan en el registro de auditoría (`clients/merge`, `clients/not-duplicate`).
9. **Móvil y tema oscuro.** A 360 px y en oscuro el diálogo apila las fichas, no hay desplazamiento horizontal y los botones miden al menos 44 px.

## Notas técnicas

- `GET /api/clients/duplicates`, `POST /api/clients/{id}/merge` (`mergeClientId`, `email`), `POST /api/clients/{id}/not-duplicate` (`otherClientId`).
- Migración V136: `clients.merged_into_client_id/merged_at` y `client_duplicate_dismissals`.
- `ClientMergeRepository` concentra qué tablas cuelgan de una ficha; una tabla nueva con `client_id` se agrega ahí.
