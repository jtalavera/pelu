# HU-84 — Lista compacta de numeración inutilizada

**Como** administrador del salón, **quiero** ver la numeración inutilizada como una lista corta, con
pestañas, buscador y una sola línea por número, y poder inutilizar números desde un botón visible
**para** encontrar rápido lo que falta resolver aunque haya cientos de registros, sin recorrer
tarjetas altas ni buscar un enlace al pie de la pantalla.

Pantalla: Configuración → SIFEN → «Numeración inutilizada». Mockups: opción A («tabla compacta con
pestañas y buscador») de https://claude.ai/artifact/DwhGJbfCsK9GckJPKuGAof.

## Contexto

La lista ya paginaba de a 10, pero cada fila era una tarjeta alta con su propio cuadro de motivo y
sus botones, y el alta manual era un enlace «Registrar una inutilización manual» al final de la
sección. Con muchos registros (los aprobados y resueltos se acumulan) lo pendiente quedaba mezclado
y lejos de la vista.

## Criterios de aceptación

1. **Pestañas con contadores.** La lista tiene las pestañas «Para resolver», «Aprobadas»,
   «Resueltas» y «Todas», cada una con su cantidad. Abre en «Para resolver» (pendientes de envío y
   rechazadas). «Aprobadas» incluye las aprobadas con observación; «Resueltas» incluye las resueltas
   a mano, las canceladas y las cubiertas por otra inutilización aprobada. Los contadores no cambian
   con la búsqueda.
2. **Resumen de lo que falta.** Sobre la lista se lee «N para resolver · M con plazo vencido ·
   próximo vencimiento: fecha». Solo se muestra si hay algo para resolver; en rojo si hay plazos
   vencidos. El número del pliegue «Numeración inutilizada» es la cantidad para resolver.
3. **Una línea por número.** Cada fila muestra documento y rango, estado, plazo y la acción, sin
   cuadros de texto. En móvil la fila pasa a una tarjeta corta con el botón «Enviar a SIFEN» a todo
   el ancho.
4. **Buscador.** Un campo busca por número (también uno incluido dentro de un rango) o por motivo;
   filtra al enviar el formulario (botón «Buscar» o Enter) y vuelve a la primera página. Sin
   resultados dice «Ninguna inutilización coincide con la búsqueda»; una pestaña vacía dice qué
   falta («Nada para resolver.»).
5. **Enviar a SIFEN con diálogo.** «Enviar a SIFEN» (o «Reintentar envío» si SIFEN no respondió)
   abre un diálogo con el motivo precargado, que exige al menos 5 caracteres. Si el rechazo fue por
   timbrado, el diálogo explica la causa y los pasos con el enlace «Revisar timbrado» (la fila
   conserva una línea con el mismo enlace); si SIFEN no respondió, el diálogo avisa que es temporal.
6. **Acciones secundarias en «⋯».** «Marcar como resuelta» (inutilización rechazada) y «Reabrir»
   (resuelta a mano) están en el menú «⋯» de la fila; una pendiente de envío no tiene menú. Al
   resolver, la fila pasa de «Para resolver» a «Resueltas», y al reabrir vuelve.
7. **Inutilizar números.** El enlace del final se reemplaza por el botón principal «Inutilizar
   números» arriba a la derecha de la sección. Abre un diálogo con desde / hasta y motivo que
   anticipa «Se inutilizarán N números: a a b» mientras se escribe, y su botón se llama «Registrar
   inutilización».
8. **Paginación.** La lista mantiene el selector de filas por página (10 / 25 / 50) y el paginador,
   sobre el resultado de la pestaña y la búsqueda elegidas.
9. **Servidor.** `GET /api/sifen/number-voiding` acepta `filter` (`ACTION`, `APPROVED`, `RESOLVED`,
   `ALL`; si falta o no se reconoce se comporta como `ALL`) y `q`, y responde además `counts`,
   `overdueActionCount` y `soonestActionDeadline`. Mantiene `pendingCount` y
   `soonestPendingDeadline` (los usa la alerta del panel).
10. **Bilingüe y temas.** Todo el texto nuevo existe en español e inglés y la lista se ve bien en
    tema claro y oscuro.

## Notas

- La categoría de cada registro se calcula en el servidor, porque «cubierta por otra inutilización
  aprobada» depende de las demás filas del salón; por eso el filtrado y el paginado se hacen allí.
- No cambia ninguna regla de HU-80 (resolver / reabrir) ni la del envío a SIFEN: solo cambia dónde
  se ve cada acción.
