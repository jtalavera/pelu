# HU-117 · Las fichas fusionadas salen de la lista y no se pueden reactivar

**Como** administradora que acaba de fusionar dos fichas de la misma persona (HU-112),
**quiero** que la ficha archivada deje de aparecer en la lista y en la búsqueda de clientes,
**para** no seguir viendo dos «Juan Talavera» ni reactivar el duplicado sin querer.

## Criterios de aceptación

1. Después de fusionar, la lista de Clientes y su búsqueda (filtros «Todos», «Activas» y «Nuevas») muestran solo la ficha que se
   conservó; la archivada no aparece.
2. Reactivar una ficha fusionada se rechaza (409 `CLIENT_MERGED`) y sigue archivada; el mensaje existe en español y en inglés.
3. La ficha archivada no se borra: sus datos siguen guardados como respaldo y todo lo que tenía (turnos, comprobantes, fichas
   de servicio) ya está en la ficha conservada.

## Verificación

- JUnit `ClientServiceTest` (`activate_aFichaMergedIntoAnother_*`) y `ClientDuplicateIntegrationTest`
  (`aMergedFichaLeavesTheListAndTheSearchAndCannotBeReactivated`).
- Playwright `hu-112-clientes-posibles-duplicados.spec.ts` (AC4 y «HU-117»).
