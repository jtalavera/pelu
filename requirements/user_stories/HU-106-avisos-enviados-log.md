# HU-106 · Avisos enviados: log de lo que se le avisó a las clientas

**Como** administrador del salón, **quiero** una pantalla con todos los avisos (o intentos de aviso) que el sistema envió a mis clientas por WhatsApp o por email, **para** verificar rápido qué se les dijo, cuándo y si llegó.

Ubicación: Configuración → «Avisos enviados» (`/app/settings/notices`). Solo para el administrador del salón.

## Qué se registra

- **WhatsApp**: ya se guardaba en `whatsapp_messages` (recordatorios y avisos de reserva online).
- **Email**: nuevo registro `client_notice_log` para lo que el sistema le manda a la clienta: recordatorio de turno, avisos de reserva online, factura electrónica (KuDE), recibo no fiscal y anulación de factura. Se guarda destino, asunto, motivo, estado (Enviado / No enviado — email apagado / No se pudo enviar + código) y el vínculo a clienta, turno o factura. **Nunca el cuerpo del mensaje.**
- No se registran: códigos de verificación de la reserva online ni correos al personal (activación, recuperación de clave).
- Si un WhatsApp falla y se avisa por email de respaldo, se ve en la fila del WhatsApp («Llegó por email»); no se duplica.

## Criterios de aceptación

1. Solo el administrador del salón ve la sección y puede consultar la API (`GET /api/client-notices`: 403 para el resto).
2. Una sola lista, del más nuevo al más viejo, con WhatsApp y email: motivo, clienta, destino, fecha y hora, turno asociado y estado.
3. Los avisos reales de cada flujo quedan registrados (recordatorio por email sin WhatsApp, reserva online, factura, anulación).
4. Filtros: canal (Todos / WhatsApp / Email), «Solo problemas», búsqueda por clienta, teléfono o email, y rango de fechas (con validación y ejemplo).
5. Los problemas explican el motivo en palabras (nunca el código crudo): «Motivo: el proveedor de email rechazó el envío».
6. Historial de 3 meses: la pantalla no muestra ni permite pedir más atrás de 90 días; el email más viejo se **borra** cada noche (`ClientNoticeRetentionJob`). En WhatsApp se conserva la política HU-WAP-07 (se enmascara el número y se mantienen los conteos para control de costos); la pantalla igualmente corta a 90 días.
7. Móvil (360 px) sin desplazamiento horizontal, tema claro/oscuro, objetivos táctiles ≥ 44 px, es/en.

## Pruebas

- Playwright: `e2e/tests/hu-106-avisos-enviados.spec.ts` (+ `hu-81-configuracion-lista-de-secciones.spec.ts` con la sección nueva).
- JUnit: `ClientNoticeLogIntegrationTest`, `ClientNoticeEmailsTest`.
