# HU-85 · «Editar tenant»: navegación lateral por secciones

**Como** administrador de la plataforma
**quiero** que el diálogo «Editar tenant» sea más chico y ordenado, con sus secciones en una lista lateral
**para** encontrar cada cosa sin recorrer una columna larga de bloques apilados.

## Contexto

El diálogo apilaba en una sola columna Nombre, Dominio, Tier, Estado, el enlace a SIFEN, «Acceder como
administrador», la dirección de reservas online, los datos fiscales (HU-83), Stock y los usuarios. Mockups:
opción A («Navegación lateral», https://claude.ai/artifact/Wzx35BeEuU6NRhGyGk3Efp).

## Criterios de aceptación

1. **Secciones a la vista.** El diálogo muestra a la izquierda una lista con **General**, **Usuarios**,
   **Facturación** y **Reservas online** (y **Stock** solo si el tenant tiene Stock). Abre en «General» y solo
   se ve el contenido de la sección elegida.
2. **Qué hay en cada sección.**
   - General: Nombre, Dominio, Tier (con su último cambio), Estado y «Suspender / Reactivar».
   - Usuarios: la lista de administradores y la invitación (con su cantidad junto al nombre de la sección).
   - Facturación: los datos fiscales (HU-83) y el enlace al certificado y CSC de SIFEN.
   - Reservas online: la dirección pública del salón.
   - Stock: la última sincronización y «Sincronizar catálogo con Stock».
3. **Encabezado fijo.** Sobre las secciones se ve siempre el nombre del tenant, su estado, su tier y la
   cantidad de administradores, y «Abrir como administrador» con su texto (también deshabilitado con su aviso
   cuando el tenant está suspendido).
4. **Pie fijo.** «Cancelar» y «Guardar cambios» quedan siempre visibles al pie, con una nota que aclara que
   «Guardar cambios» aplica a Nombre, Dominio y Tier (las demás secciones se guardan por separado).
5. **Errores a la vista.** Si «Guardar cambios» falla por una validación (por ejemplo, Nombre vacío) y la
   persona estaba en otra sección, el diálogo vuelve a «General» para mostrar el error.
6. **Teclado y accesibilidad.** La lista es un `tablist`: las flechas, Inicio y Fin cambian de sección y la
   sección activa queda marcada con `aria-selected`.
7. **Móvil.** En pantalla angosta la lista pasa a una fila de píldoras que se desplaza de costado, el alto
   táctil es de al menos 44 px y el pie sigue visible.
8. **Idiomas y temas.** Textos en es/en; colores del sistema de diseño en tema claro y oscuro.
