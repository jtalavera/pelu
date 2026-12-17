# HU-81 · Configuración: todas las secciones a la vista

**Como** administradora del salón
**quiero** ver todas las secciones de Configuración agrupadas y a un toque
**para** no tener que buscar funciones importantes dentro de un menú «⋯».

## Contexto

Antes, Configuración mostraba tres pestañas (Negocio, Timbrado, SIFEN) y escondía Impuestos, Auditoría,
Reservas online, Ausencias y cierres y Dispositivos compartidos en un menú «Más». Mockups: opción A
(«Lista lateral de secciones», https://claude.ai/artifact/21BVtDSy7J3mskX1gLJXhj).

## Criterios de aceptación

1. **Todo visible (escritorio).** Configuración muestra a la izquierda una lista de secciones, agrupadas en
   «Mi salón» (Negocio, Reservas online, Ausencias y cierres, Dispositivos compartidos), «Facturación»
   (Timbrado, Impuestos, SIFEN) y «Seguridad» (Auditoría). Ya no existe el menú «Más».
2. **Una sección a un clic.** Cada sección se abre con un clic en la lista, sin cambiar de pantalla; la lista
   se mantiene y la sección abierta queda marcada (`aria-current="page"`) y su nombre encabeza el contenido.
3. **Entrada.** `/app/settings` abre la primera sección disponible (Negocio para la administradora). Las URLs
   directas (`/app/settings/taxes`, `/audit`, `/devices`, `/time-off`, `/booking`, …) siguen funcionando.
4. **Permisos y flags.** La lista solo incluye lo que la persona puede abrir: sin rol administrador no hay
   Negocio, SIFEN, Auditoría, Reservas online, Ausencias ni Dispositivos (solo Timbrado e Impuestos, bajo
   «Facturación»); sin el flag `SIFEN_ELECTRONIC_INVOICING` no hay SIFEN; sin `ONLINE_BOOKING` no hay Reservas
   online. Un grupo sin secciones no se muestra.
5. **Móvil.** En pantalla angosta `/app/settings` es una lista de secciones (con una línea de descripción cada
   una y alto táctil de al menos 44 px). Al tocar una se muestra solo esa sección, con un enlace
   «‹ Configuración» para volver a la lista.
6. **Acción principal.** La acción de cada sección (por ejemplo «Agregar timbrado») sigue en el encabezado.
7. **Idiomas y temas.** Textos en es/en; la lista usa los colores del sistema de diseño en tema claro y oscuro.
