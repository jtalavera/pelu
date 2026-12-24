# HU-136 · Catálogo › Servicios: el banner de registro técnico y la lista salen juntos

**Como** administradora, **quiero** que al abrir Catálogo › Servicios el banner «Registro técnico por categoría» y la lista aparezcan a la vez, **para** que la pantalla no se arme en dos tiempos ni la lista se corra hacia abajo cuando llega el banner.

## Contexto

HU-133 hizo que la lista dibuje una sola vez con su % de comisión, pero el banner de HU-134 pedía sus datos por su cuenta: la lista aparecía y el banner entraba después, empujándola.

## Criterios de aceptación

1. **Juntos.** El banner y la lista se dibujan al mismo tiempo; la lista no se mueve después de aparecer.
2. **Si no se pueden leer las plantillas** (error o sin permiso), la lista sale igual, sin banner y sin mensajes de error.
3. **Con la función apagada** no se piden las plantillas y la lista no espera por ellas.
4. **Sin cambios** en «Asignar plantillas»: abre la ventana y guarda como antes (HU-134).

## Notas técnicas

- Las plantillas las carga `useTechnicalTemplates` desde `CatalogPage`; `CatalogItemsPage` espera con `extrasReady` y dibuja todo junto. `TechnicalTemplatesSection` recibe esos datos y ya no carga nada.
- Prueba: `e2e/tests/hu-136-catalogo-banner-y-lista-en-un-tiempo.spec.ts`.
