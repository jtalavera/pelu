# HU-138 · Los nombres cortados con «…» se ven completos al apuntarlos

**Como** administradora, **quiero** que cuando el nombre de un cliente, un servicio o una profesional aparece cortado con «…», pueda verlo completo al posar el mouse encima, **para** no tener que abrir cada registro solo para leer el nombre.

## Criterios de aceptación

1. **Texto cortado.** En cualquier pantalla de la aplicación, si un texto se muestra cortado con «…» (una línea o varias), al posar el mouse sobre él aparece el texto completo.
2. **Texto que entra.** Si el texto entra completo, no aparece ningún aviso.
3. **Se mantiene al día.** Si el texto cambia o la ventana se agranda y ya entra, el aviso se corresponde con lo que se ve (no queda un nombre viejo ni un aviso de más).
4. **Lo escrito a mano manda.** Donde ya había un aviso propio (por ejemplo una dirección), se conserva tal cual.

## Notas técnicas

- Un solo comportamiento para toda la app, montado en `AppShell`: al pasar el mouse busca el elemento que corta el texto y, solo si no entra, muestra el texto completo. No hay que marcar cada celda.
- **HU-141** reemplazó el tooltip nativo del navegador (`title`) por una burbuja propia, con subrayado punteado y hoja inferior en celular; el hook pasó a llamarse `useTruncatedTextTooltip`. Los criterios de esta historia siguen valiendo igual, y el aviso escrito a mano (AC4) sigue siendo el `title` nativo del elemento.
- Prueba: `e2e/tests/hu-138-nombres-cortados-se-ven-completos.spec.ts` + unit `useTruncatedTextTooltip.test.tsx`.
