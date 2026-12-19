# HU-98 — «Compartir»: botón «Copiar» compacto

**Como** administradora del salón, **quiero** que el botón para copiar el enlace de cada lugar sea corto y angosto
**para** que no se parta en dos líneas ni ocupe más lugar que la información de la fila.

Disparador: en pantallas anchas el botón «Copiar enlace» de [HU-93](HU-93-compartir-tabla-alineada.md) quedaba en una
columna fija y se partía en dos líneas («Copiar / enlace»), dentro de un botón alto y ancho junto al menú «⋯». Cambia solo
la presentación: el enlace copiado, el aviso «¡Copiado!» y el menú «⋯» son los mismos.

## Contexto

Solo frontend. El texto visible pasa de «Copiar enlace» a «Copiar» (en inglés «Copy link» → «Copy»); el nombre accesible
sigue siendo «Copiar el enlace de <lugar>» (`aria-label`), así que un lector de pantalla sigue diciendo qué copia. La
columna del botón en pantallas anchas baja de 8 rem a 6,5 rem.

## Criterios de aceptación

1. **Una sola línea.** En pantalla ancha (1800 px) el texto del botón «Copiar» entra en una sola línea en todas las filas
   y no se corta.
2. **Compacto y parejo.** El botón mide menos de 120 px de ancho y todas las filas lo muestran con el mismo ancho y el
   mismo alto de 44 px.
3. **Sigue copiando.** Al tocarlo copia exactamente el enlace de la fila, el botón pasa a «Copied!» (sin partirse en dos
   líneas) y su nombre accesible sigue nombrando el lugar.
4. **Celular.** En 390 px de ancho el botón sigue ocupando el ancho de la fila (como en HU-93) y sin scroll horizontal.
