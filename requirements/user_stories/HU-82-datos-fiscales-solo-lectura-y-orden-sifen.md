# HU-82 · Datos fiscales del negocio solo para la plataforma, y «Numeración inutilizada» primero en SIFEN

**Como** dueña de Flowbit (plataforma)
**quiero** que el usuario del salón no pueda cambiar los datos fiscales del negocio
**para** que las facturas electrónicas no salgan con un RUC, actividad o ubicación que no corresponden al timbrado.

**Como** administradora del salón
**quiero** ver primero lo que requiere mi atención en SIFEN (la numeración inutilizada)
**para** resolver los rechazos antes que el resto de la configuración.

## Contexto

Mockups: opción B («Solo lo fiscal bloqueado», https://claude.ai/artifact/2jcdfEcfsKbVaVhFpd6nzg). En Configuración → Negocio
el orden pedido es: primero los datos del salón y después los datos fiscales.

Datos fiscales: RUC, tipo de contribuyente, actividad económica (código y descripción) y departamento/ciudad.
El resto (nombre del negocio, nombre de fantasía, dirección, teléfono, correo, logo, pie del KuDE) sigue editable.

## Criterios de aceptación

1. **Solo lectura para el salón.** En Negocio, el administrador del salón ve los datos fiscales como valores
   bloqueados (con un aviso de que los administra Flowbit y que, para cambiarlos, escriba a soporte), sin campos
   editables. Sin el flag de SIFEN solo se muestra el RUC.
2. **Orden.** En Negocio los bloques van: datos generales, contacto, logo y, al final, «Datos fiscales».
3. **Lo demás sigue editable.** El administrador del salón puede guardar nombre, fantasía, dirección, teléfono,
   correo y logo; los datos fiscales se conservan sin cambios.
4. **Bloqueo en el servidor.** `PUT /api/business-profile` de un administrador del salón que cambie cualquier
   dato fiscal responde 403 `BUSINESS_FISCAL_DATA_LOCKED` y no guarda nada; si los datos fiscales no cambian,
   guarda lo demás (200).
5. **La plataforma sí puede.** Un Platform Admin trabajando dentro del salón («Abrir como administrador») ve los
   datos fiscales editables, con la validación del RUC (ejemplo `80000005-6`), y puede guardarlos.
6. **SIFEN: orden.** En Configuración → SIFEN las secciones van «Numeración inutilizada», «Certificado» y
   «Código de seguridad (CSC)»; la primera abre desplegada y las otras dos cerradas. El título de la primera
   muestra cuántas inutilizaciones hay pendientes.
7. **Idiomas y temas.** Textos y el código de error en es/en; colores del sistema de diseño en claro y oscuro.
