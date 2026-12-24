# HU-141 · Los textos cortados se notan y se ven completos al instante

**Como** administradora, **quiero** que se note cuándo un nombre o un servicio está cortado con «…» y poder leerlo completo sin esperar ni adivinar, **para** no abrir cada registro solo para leer un nombre.

Elegida la opción A de los mockups «Textos cortados: ver el texto completo». Mejora HU-138 (que usaba el tooltip nativo del navegador: tarda más de 1 s, no da ninguna pista y en celular no existe).

## Criterios de aceptación

1. **Se nota que hay más.** Todo texto cortado con «…» (una línea o varias) se muestra subrayado con puntos. Si el texto entra, no tiene subrayado; si la ventana se agranda y entra, el subrayado desaparece.
2. **Burbuja inmediata.** Al apoyar el mouse sobre un texto cortado, a los 150 ms aparece una burbuja oscura con el rótulo «Texto completo» y el texto entero. Se cierra al sacar el mouse, al hacer clic, al desplazar la pantalla o al apretar una tecla.
3. **Siempre a la vista.** La burbuja queda dentro de la ventana: se corre hacia dentro si el texto está en el borde y sale arriba del texto si abajo no hay lugar. Se ve bien en tema claro y oscuro.
4. **Texto que entra.** Si el texto entra completo no hay burbuja ni subrayado.
5. **Celular.** Al dejar el dedo apoyado sobre un texto cortado (mantener presionado ~0,5 s) se abre una hoja inferior con el texto completo y un botón «Cerrar» de 44 px; un toque corto sigue haciendo lo de siempre (por ejemplo, abrir la fila). La hoja se cierra con «Cerrar» o tocando fuera.
6. **Lo escrito a mano manda.** Un elemento con un aviso propio (`title`) lo conserva tal cual: sin subrayado ni burbuja.
7. **Es bilingüe** (es/en): «Texto completo» / «Full text», «Cerrar» / «Close».

## Notas técnicas

- Un solo comportamiento para toda la app (`useTruncatedTextTooltip`, montado en `AppShell`; reemplaza a `useTruncatedTextTitles` de HU-138). Un observador marca con `data-text-cut` los elementos `truncate` / `line-clamp` que hoy están cortados, y el CSS global (`index.css`) dibuja el subrayado. No se agrega nada al design system.
- No se subrayan las etiquetas de botones, solapas y menús (parecería un enlace), pero la burbuja sí funciona ahí.
- Pruebas: `e2e/tests/hu-141-textos-cortados-subrayado-y-burbuja.spec.ts`, unit `useTruncatedTextTooltip.test.tsx` y se ajustó `hu-138-nombres-cortados-se-ven-completos.spec.ts`.
