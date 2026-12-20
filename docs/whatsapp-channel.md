# Canal WhatsApp (Épica C)

Diseño y operación del canal compartido de WhatsApp. Especificación:
`requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md` (Épica C). Textos de las
plantillas para Meta: `requirements/user_stories/Plantillas_WhatsApp_para_Meta.md`.

## Estado

| Incremento | Estado |
| ---------- | ------ |
| **C0** HU-WAP-01 y HU-WAP-02 | Implementado. Falta la **prueba manual contra el número real** (Definición de terminado, punto 8) |
| **C1** HU-WAP-03 y HU-WAP-07 | Implementado. Quedan criterios que dependen de otros incrementos (ver abajo) |
| **C2** HU-WAP-04 | Implementado el **motor** de mensajes de la reserva. Todavía no lo dispara ningún flujo real (depende de A4, A5 y A6) |
| **C3** HU-WAP-05 | Implementado el recordatorio por WhatsApp para todos los turnos. El enlace de gestión ya existe (`SignedManageLinkProvider`, RSV-06): en producción hay enlace cuando el salón tiene dirección de reservas y el secreto `app-femme-booking-token-secret` está en el Key Vault; si falta alguno, el aviso sale por email (ver «Piezas de C3») |
| **C4** HU-WAP-06 | Implementadas las respuestas de la clienta (botones, baja/alta, mensajes libres). Mismas dependencias que C3: sin enlace de gestión (ver C3) el recordatorio con botones no sale; BAJA/ALTA y el texto fijo no dependen de él |
| C5 | Pendiente |

## Piezas de C4 (respuestas de la clienta)

- `WhatsAppWebhookProcessor` separa **estados** y **mensajes** del campo `messages`. Cada mensaje entrante se atiende una sola vez
  (su id queda en `whatsapp_processed_events` como `in:<id>`); si falla, el id queda guardado (Meta no reintenta) y se levanta la
  alerta de plataforma `WHATSAPP_INBOUND_FAILED` **sin el contenido**. El reproceso es manual: no hay cola de reproceso.
- `WhatsAppPayloads`: payload firmado `v1.<ACCIÓN>.<turno>.<firma>` (HMAC-SHA256 truncado) con la clave
  `app.femme.whatsapp.payload-secret`; si no está, se deriva del secreto de la app (nunca se usa el secreto de la app tal cual).
  Sin ninguna de las dos, los botones no se incluyen.
- `WhatsAppInboundService`: botón firmado → acción; `BAJA`/`STOP`/`NO QUIERO` (sin mayúsculas ni tildes) → baja del celular;
  `ALTA` → la revierte; todo lo demás (texto libre, audio, imagen, un botón no válido) → un texto fijo por celular cada 24 h
  (`whatsapp_auto_replies`). Un botón solo actúa si viene del celular de la clienta del turno, el salón tiene «Respuestas por botón»
  encendido y el canal está disponible; si no, se trata como mensaje libre.
- «Confirmo»: registra `appointments.client_confirmed_at` (V112) y pasa un turno `PENDING` del salón a `CONFIRMED`; un turno online
  sin aprobar (`AwaitingApprovalPolicy`, A4) no cambia de estado. «No puedo ir» responde con «Sí, cancelar» / «No, mantener»; solo el sí
  cancela, según `CancellationPolicy`. Las acciones quedan en `audit_log` (`appointments`/`client-confirm|client-cancel`, `source=WHATSAPP`).
- **Plazo de cancelación (RSV-02):** aún no existe por salón. `DeadlineCancellationPolicy` aplica un plazo de plataforma
  (`app.femme.whatsapp.cancellation-deadline-hours`, 0 por defecto: cualquier turno que no empezó). A2/A3 lo reemplazan.
- **Aviso al salón al cancelar:** no hay canal de notificación al salón; por ahora solo queda la auditoría y el estado `CANCELLED`.
- **Atribución de mensajes libres:** el último aviso enviado a ese celular en 72 h; si hubo uno solo de un salón se nombra al salón y
  su teléfono visible. El **enlace de gestión** no se agrega todavía: no hay una URL pública base (llega con A0/A5).
- Interruptor «Respuestas por botón» (`BookingMessagingSettings.buttonRepliesEnabled`, propiedad
  `app.femme.whatsapp.button-replies-enabled`, apagado por defecto): con él apagado el recordatorio solo lleva «Ver mi turno».
- **Sin verificar contra Meta:** el formato de los mensajes de texto y con botones de respuesta (`type: interactive`) y el de las
  notificaciones entrantes (`button.payload`, `interactive.button_reply.id`) están escritos de memoria; confirmarlos con la
  documentación oficial y una prueba manual con el número real.

## Piezas de C3 (recordatorio de turnos)

- `AppointmentReminderScheduler` (hora a hora, solo con email habilitado) delega en `AppointmentReminderService`, que siempre
  existe y acepta un `now` (las pruebas simulan el paso del tiempo). Para cada turno vencido consulta primero a
  `WhatsAppReminderNotifier`; solo si responde `NOT_ELIGIBLE` sale el email de siempre. Nunca los dos.
- Elegibilidad: interruptor «Recordatorios de turnos» del salón (`BookingMessagingSettings.remindersEnabled`, propiedad
  `app.femme.whatsapp.reminders-enabled`, apagado por defecto), canal disponible, consentimiento vigente para su celular válido,
  sin baja ni inalcanzable, enlace de gestión disponible y plantilla `pelu_recordatorio_turno` aprobada.
- Se marca `reminder_sent_at` en la misma transacción que encola el mensaje (clave de deduplicación
  `appt:<id>:REMINDER:<segundos del horario>`); si luego falla, rige el email de respaldo de HU-WAP-07.
- Horas de silencio (`ReminderQuietHours`, propiedades `app.femme.whatsapp.quiet-hours-start|end|override-hours`, por defecto
  21:00, 08:00 y 12 h): solo afectan a WhatsApp.
- `AppointmentService.update` (cambio de horario) y `updateStatus` (cancelado / ausente) anulan el recordatorio en cola.
- **Enlace de gestión** (`ManageLinkProvider`): con el proveedor real (`SignedManageLinkProvider`) hay enlace cuando el salón tiene
  dirección de reservas y el servidor tiene el secreto `app-femme-booking-token-secret`; si falta alguno, el recordatorio sale por
  email. El proveedor falso (e2e) devuelve un enlace inventado.
- **Turnos online sin aprobar** (criterio 4): `AwaitingApprovalPolicy` (hoy `NeverAwaitingApprovalPolicy`) lo implementa A4.
- **Botones**: con C4, «Confirmo» / «No puedo ir» se incluyen si el salón tiene «Respuestas por botón» encendido; si no, solo «Ver mi turno».

## Piezas de C2 (mensajes de la reserva)

`BookingNotifier` es el motor de HU-WAP-04: se le dice qué le pasó a la reserva y él arma el mensaje, elige el canal y lo
deja en cola. **Hoy nadie lo llama** (la reserva online, el enlace de gestión y la aprobación de solicitudes no existen
todavía); los tests lo ejercitan a través de un disparador de soporte de e2e.

| Pieza | Responsabilidad |
| ----- | --------------- |
| `BookingEvent` | Los cinco eventos y su plantilla: confirmado, pendiente, rechazado o vencido, propuesta de horario, cancelado |
| `BookingContact` | A quién va: el celular, email y consentimiento de la clienta (turno del salón) o el **contacto propio** del turno online con el consentimiento del formulario |
| `BookingNotifier.notify(...)` | Se llama **dentro de la transacción** de quien cambia el turno. Una clave por (turno, evento, horario): no se duplica. Anula lo que sigue en cola de un horario viejo (reprogramación) o todo lo pendiente (cancelación) |
| `WhatsAppOutbox.enqueueUndeliverable` | Lo que WhatsApp no puede llevar (sin consentimiento, baja, canal apagado, celular inválido) queda como `FAILED` con el motivo y sale por email después del commit; sin email solo queda registrado |
| `BookingMessagingSettings` | El interruptor «Confirmaciones de reserva» de cada salón (RSV-02). Hasta A2 se lee de `app.femme.whatsapp.booking-notices-enabled` (apagado por defecto en producción) |
| `BookingNoticeFormatter` | `viernes 28/11` y `15:30`, siempre en español y en la zona del salón |

**Cómo lo conectan los incrementos que faltan**, con una línea dentro de su transacción:

```java
bookingNotifier.notify(tenantId, appointmentId, BookingEvent.CONFIRMED,
    BookingContact.online(nombre, celular, email, aceptoWhatsApp),   // o BookingContact.ofClient(cliente)
    slug + "/turno/" + token);                                        // solo slug en rechazo y cancelación
```

- **A4** (reserva online): `PENDING` o `CONFIRMED` según la aprobación configurada.
- **A5** (gestión por enlace): `CANCELLED` y, al reprogramar, otra `CONFIRMED`/`PENDING` (el motor anula la vieja).
- **A6** (aprobación): `CONFIRMED` al aprobar, `REJECTED` al rechazar o vencer, `PROPOSAL` al proponer otro horario.
- Crear un turno desde la agenda (o confirmar la tarjeta del asistente) **sí** llama al motor: `SalonChangeNotices.afterCreate` envía el aviso `CONFIRMED` (HU-110). No envía nada si la clienta no tiene celular ni email, si el turno ya pasó o si ya está cerrado.

Decisiones de C2:

- El motivo que escribe la administradora al rechazar **no existe** en el motor: la plantilla no lo admite y queda solo
  en la app.
- Las notificaciones de un turno online usan `clientId = null` al encolar: manda el consentimiento del formulario del
  turno, no el de la ficha de la clienta. Las bajas y los números sin WhatsApp (por celular) se respetan igual.
- Si WhatsApp falla después de encolar (plantilla pausada, error definitivo, «no entregado») el respaldo por email es el
  de C1.
- Las claves de deduplicación terminan en `:<segundos del horario>`, y C3 (recordatorios) usará la misma forma para que
  una reprogramación anule también el recordatorio viejo.
- Un fallo al **armar** el aviso (por ejemplo, una variable vacía) se propaga al llamador: es un error de programación,
  no una situación de negocio.

## Piezas de C1

| Pieza | Responsabilidad |
| ----- | --------------- |
| `WhatsAppConsentService` | Quién puede recibir: consentimiento de la clienta atado al celular para el que se dio, bajas y números sin WhatsApp **por celular** (valen para todos los salones) |
| `WhatsAppDispatcher` | Reintentos con esperas de 1, 5 y 15 minutos (el primer envío más 3 reintentos), cancelación si se retiró el consentimiento, respaldo por email |
| `WhatsAppDeliveryService` | Estados de Meta (`sent` → `delivered` → `read` o `failed`): solo avanzan, cada notificación se procesa una vez, el salón se deduce del `wamid` de **nuestro** registro |
| `WhatsAppFallbackService` + `FallbackEmailSender` | Un único email con el mismo contenido (texto de la plantilla con sus variables más el enlace); se reclama una sola vez en la base y, si el email falla, se libera y el barrido lo reintenta |
| `WhatsAppRetentionJob` | A los 90 días borra los mensajes ya terminados (no los que esperan envío o reintento). El consumo mensual sale de `whatsapp_usage_daily`, que no se borra |
| `AppointmentMessagesController` | `GET /api/appointments/{id}/messages`: la administradora ve estado y celular; la profesional solo si hubo aviso |
| `PUT /api/clients/{id}/whatsapp-consent` | Interruptor del salón (con ambos flags; la auditoría lo registra sola) |

## Piezas de C0 (`com.cursorpoc.backend.whatsapp`)

| Pieza | Responsabilidad |
| ----- | --------------- |
| `WhatsAppGateway` | Transporte. `MetaCloudWhatsAppGateway` (real) o `FakeWhatsAppGateway` (e2e/tests), elegido por `app.femme.whatsapp.provider` (`meta` por defecto) |
| `WhatsAppSettings` | Configuración de plataforma. Con `enabled=true` y algún valor obligatorio faltante, el canal queda **apagado** y `WhatsAppConfigCheck` lo informa (log ERROR + alerta de plataforma, solo nombres) |
| `WhatsAppTemplate` | Catálogo versionado de las 7 plantillas; valida cantidad de variables y botones y las limpia |
| `WhatsAppTemplateStatusService` | Estado de cada plantilla según Meta (consulta + webhook). Solo se usa una plantilla `APPROVED` |
| `WhatsAppAccess` | `WHATSAPP_REMINDERS` ∧ `ONLINE_BOOKING` para el salón ∧ interruptor global con configuración completa |
| `WhatsAppOutbox` + `WhatsAppDispatcher` | Modo **por cola**: el mensaje se guarda `QUEUED` en la transacción del hecho que lo origina y sale después del commit; un barrido recoge los que perdieron el aviso |
| `WhatsAppSender` | Modo **síncrono** (código de verificación, tiempo de espera corto) y envío de prueba de plataforma |
| `WhatsAppWebhookSignature` / `WhatsAppWebhookProcessor` | Firma `X-Hub-Signature-256` y avisos de plantillas |
| `PlatformAlertService` | Alertas para administradores de plataforma (`platform_alerts`) |

## Decisiones tomadas al implementar C0

- **Proveedor explícito.** La especificación dice que el proveedor falso reemplaza al real «cuando el canal está
  deshabilitado», pero también que con el canal apagado se responde «no disponible». Para que producción nunca dé por
  enviado un mensaje que no salió, el proveedor es una propiedad: `app.femme.whatsapp.provider=meta|fake`. Solo los
  perfiles `e2e` y `test` usan `fake`. El controlador de soporte
  (`/api/admin/whatsapp-test-support`) existe solo con `femme.data-init.enabled=true` **y** proveedor `fake`;
  `WhatsAppProductionDefaultsTest` verifica que no exista en un despliegue real.
- **El modo «solo log» que imprimía parámetros se eliminó** (RT-13). Los logs reales llevan destinatario enmascarado
  (`+595******456`), plantilla y resultado, nunca variables ni códigos. El código de verificación no se guarda en
  `whatsapp_messages.payload`.
- **Firma del webhook adelantada a C0** (era HU-WAP-06, criterio 1): el `POST` ahora exige la firma antes de leer nada.
  Mensajes entrantes y estados de entrega siguen sin procesarse hasta C1/C4.
- **Saludo sin nombre.** Las plantillas empiezan con «Hola {{1}},» y Meta no admite variables vacías, así que sin nombre
  se usa el texto fijo «clienta» («Hola clienta,»). Una variable vacía que no sea el nombre se rechaza y no se envía.
- **Alertas mínimas.** Hasta HU-WAP-08 las alertas quedan en `platform_alerts` y se ven en Plataforma → WhatsApp; el
  email a administradores de plataforma llega en C5.
- **Sin reintentos todavía.** En C0 un envío fallido queda `FAILED` con un código tipificado; los reintentos con espera
  (1, 5 y 15 minutos) y el respaldo por email son HU-WAP-07 (C1). Hoy quien llama ve la categoría (`isRetryable`).

## Decisiones tomadas al implementar C1

- **Reintentos:** «hasta 3 intentos con esperas de 1, 5 y 15 minutos» se implementó como el primer envío más 3
  reintentos (4 intentos en total). Solo se reintentan los errores transitorios y los límites de envío.
- **Consentimiento retirado con un mensaje ya en cola:** el mensaje se cancela (`CANCELLED`, `NO_CONSENT` u
  `OPTED_OUT`) y **no** se manda el email de respaldo: la clienta retiró el aviso por WhatsApp, no pidió otro canal.
- **Qué cae a email:** confirmaciones y recordatorios (propósitos `BOOKING` y `REMINDER`) con falla definitiva,
  «no entregado», número sin WhatsApp, plantilla pausada o canal apagado. El código de verificación nunca.
- **Dirección del respaldo:** quien encola el mensaje la pasa (`fallbackEmail`): el email de la clienta o el contacto
  propio del turno online (C2/C3). Sin dirección la falla solo queda registrada.
- **Número sin WhatsApp:** se marca por celular (`whatsapp_unreachable`) y vale para todos los salones, porque el
  número emisor es uno solo.
- **Interruptor del salón:** es una acción inmediata (no espera a «Guardar»), guarda el celular **guardado**, y queda
  bloqueado mientras el campo de celular tiene cambios sin guardar. La clienta genérica y las inactivas no lo admiten.
- **Mensajes entrantes** (`BAJA`, `ALTA`, botones) siguen sin procesarse: son HU-WAP-06 (C4). La tabla de bajas y su
  efecto ya existen; hasta C4 solo se llena desde el controlador de soporte de e2e.

## Criterios que quedan pendientes de otros incrementos

| Criterio | Depende de |
| -------- | ---------- |
| HU-WAP-03 (1): consentimiento propio de los turnos online | Columnas `contact_*` de `appointments` (A4) |
| HU-WAP-03 (3): alta desde el email con enlace firmado | Secreto de enlaces y página pública (A0/A5) |
| HU-WAP-03 (4): retiro respondiendo `BAJA` | Webhook de mensajes entrantes (C4) |
| HU-WAP-07 (6) y parte de (7): «Requiere atención» cuando falló todo | Lista de solicitudes y «Requiere atención» (A6, RSV-07) |
| HU-WAP-07 (3): la espera exacta de 1/5/15 minutos solo se verifica por el campo `next_attempt_at` | — (e2e usa `expedite` en lugar de esperar) |

## Lo que NO está verificado contra Meta

La documentación de Meta no estaba accesible al implementar C0 (el dominio `developers.facebook.com` no resuelve desde el
entorno de desarrollo). Los siguientes puntos siguen el comportamiento conocido de la API `v21.0` y deben contrastarse
con la documentación vigente **antes de habilitar un salón**:

- Forma de los `components` de botones (`sub_type` `url` / `quick_reply`, `index` como texto, parámetro `payload`) y del
  botón «Copiar código» de la plantilla de autenticación (enviado como botón `url` con el código).
- Clasificación de códigos de error de Meta (`MetaCloudWhatsAppGateway.classify`) y su carácter reintentable.
- Forma de los estados de entrega (`statuses[]` con `id`, `status`, `timestamp`, `errors[].code`) y los códigos de
  error de un «no entregado» (`131026`, `131049`…).
- Campos de `GET /{waba-id}/message_templates` (`status`, `category`, `rejected_reason`) y de los avisos
  `message_template_status_update` / `message_template_quality_update` del webhook.
- Que `v21.0` siga soportada.

## Piezas de C5a (HU-WAP-08: control de costos y monitoreo, backend)

- **Migración V126**: `whatsapp_usage_daily` (mensajes enviados por salón, día de Asunción y finalidad `OTP | BOOKING | REMINDER | OTHER`, con índice único), `whatsapp_platform_config` (una fila: corte de
  emergencia y topes) y `whatsapp_number_health` (una fila: calidad y límite del número), más `booking_otp.ip_hash` (HMAC de la IP que pidió el código, nunca la IP en claro).
- **Contadores** (criterio 1): `WhatsAppUsageService.record` cuenta cada mensaje **que Meta aceptó** — al marcar un envío en cola como enviado (`WhatsAppMessageStore.markSent`) y al guardar un código enviado en el
  acto (`recordImmediate`). Cada paso del contador corre en su propia transacción y el índice único evita perder cuentas por concurrencia. Un fallo al contar solo se registra.
- **Topes diarios** (criterio 2), editables en la plataforma sin desplegar: códigos por salón por día (100), códigos globales por día (1000), mensajes globales por día (10000), todos con **0 = sin tope**. Al
  alcanzarlos `requireWithinCap` lanza `DAILY_CAP_REACHED`: el código de la reserva ofrece email (`OTP_CHANNEL_UNAVAILABLE`) y los avisos y recordatorios caen al **respaldo por email**. Los recordatorios no
  tienen tope propio: el umbral por salón por día (300) **solo alerta** (`WHATSAPP_REMINDERS_HIGH`).
- **Corte de emergencia** (criterio 3): `POST /api/platform/whatsapp/emergency {off}` guarda el interruptor en base y `WhatsAppAccess.isChannelAvailable` lo respeta al instante, sin desplegar; todo cae al email.
  Es independiente de `app.femme.whatsapp.enabled` (que sigue existiendo y exige reiniciar). El envío de prueba de la plataforma no lo respeta, a propósito, para verificar el canal tras apagarlo.
- **Salud del número** (criterio 4): el webhook `phone_number_quality_update` (`event`: `FLAGGED` → rojo, `DOWNGRADE` → amarillo, `UPGRADE`/`UNFLAGGED`/`ONBOARDING` → verde; `current_limit`: el tier de mensajería)
  se guarda y alerta (`WHATSAPP_NUMBER_QUALITY_LOW`) cuando empeora. **No verificado contra Meta**: la forma exacta de ese evento (la calidad podría exigir consultar el número con la Graph API).
- **Informe de consumo** (criterio 5): `GET /api/platform/whatsapp/usage/report?month=YYYY-MM` y `…/report.csv` — cantidades por salón y finalidad. **No** calcula ni cobra costos. El CSV neutraliza las
  celdas que una planilla leería como fórmula.
- **Alertas** (criterio 6): `PlatformAlertService` ahora **envía un email a las administradoras de la plataforma** cuando se crea una alerta nueva (una abierta con la misma categoría y sujeto no se repite).
  Categorías: `WHATSAPP_CAP_REACHED`, `WHATSAPP_REMINDERS_HIGH`, `WHATSAPP_CREDENTIAL_EXPIRED` (Meta rechazó la credencial), `WHATSAPP_NUMBER_QUALITY_LOW`, `WHATSAPP_HIGH_FAILURE_RATE` (el barrido de cada 30 s
  mira la última hora: con al menos 20 mensajes y 30 % de fallos; los cortes por tope o por el interruptor no cuentan como fallos), `WHATSAPP_ABUSE_SUSPECTED` y `WHATSAPP_EMERGENCY_OFF`.
- **Detección de abuso** (criterio 7): `BookingOtpService` cuenta, en la última hora, los celulares **distintos** con un código sin usar por IP (8) y por salón (30). Una IP que pasa el límite recibe `429
  RATE_LIMITED` en cualquier canal; una página que lo pasa deja de ofrecer códigos por WhatsApp (`OTP_CHANNEL_UNAVAILABLE`, el email sigue). El bloqueo dura mientras esos códigos estén dentro de la hora.
- **API de la plataforma** (`PlatformWhatsAppControlsController`, solo `PLATFORM_ADMIN`): `GET /api/platform/whatsapp/controls` (interruptor, topes, salud y consumo de hoy), `PUT …/limits` (`400 INVALID_LIMIT`
  fuera de 0–1.000.000, el porcentaje hasta 100) y `POST …/emergency`. **La vista llega con C5b.**
- **Perfiles de prueba**: los topes y el umbral de abuso arrancan en 1.000.000 en `e2e` y `test` (`app.femme.whatsapp.limits.*`) para no estorbar a otras pruebas; en producción valen los de la migración.
- **Pruebas**: `WhatsAppUsageIntegrationTest` (10), `hu-wap-08-control-de-costos.spec.ts` (12) y el caso 8 de `mt-isolation/mt-whatsapp.spec.ts` (el consumo es por salón y solo la plataforma lo ve).

## Piezas de C5b (HU-WAP-08: la vista de plataforma)

- **Dónde**: Plataforma → WhatsApp (`/platform/whatsapp`, `PlatformWhatsAppPage`), junto al estado del canal, las alertas y las plantillas. Solo la administradora de la plataforma.
- **`PlatformWhatsAppControls`** (`/api/platform/whatsapp/controls`, `/limits`, `/emergency`):
  - **Corte de emergencia**: estado («Canal encendido» / «Apagado de emergencia desde …»), **Apagar WhatsApp ahora** con una confirmación («se detienen todos los envíos de todos los salones; los códigos ofrecen email y los avisos salen por email») y **Volver a encender**.
  - **Salud del número**: calidad (buena / en riesgo / baja / sin avisos), límite de mensajería, último aviso de Meta y cuándo se actualizó.
  - **Consumo de hoy**: códigos, reservas, recordatorios, otros y el total, de todos los salones.
  - **Topes y umbrales**: los ocho valores editables (0 = sin tope; el porcentaje de fallos hasta 100), cada uno con una línea que dice qué hace. Un valor inválido muestra la regla y un ejemplo en rojo y no llama a la API; el error del servidor (`INVALID_LIMIT`) se traduce.
- **`PlatformWhatsAppUsage`**: informe de consumo del mes elegido (por defecto el actual) con una fila por salón (códigos, reservas, recordatorios, otros, total) y el total, **solo cantidades** (la pantalla dice que el costo no se calcula), y **Descargar CSV**.
- **Alertas**: las siete categorías nuevas de C5a se muestran con su nombre (tope diario alcanzado, muchos recordatorios en un salón, credencial rechazada por Meta, calidad baja del número, tasa de fallos anormal, posible abuso, corte de emergencia activo) y se descartan como las demás.
- **Pruebas**: Vitest (`PlatformWhatsAppControls` 7, `PlatformWhatsAppUsage` 5, `PlatformWhatsAppPage` ajustado) y `hu-wap-08b-vista-plataforma.spec.ts` (9: canal, salud y consumo; corte con confirmación y su efecto en los códigos; topes y 0 = sin tope; valores inválidos; calidad que avisa Meta; alerta de tope descartable; informe y CSV; móvil sin desplazamiento horizontal; tema oscuro).

## Puesta en marcha (por entorno)

Ver `infrastructure_v2/infrastructure_v2.md` → «WhatsApp channel». Resumen: secretos en Key Vault
(`app-femme-whatsapp-access-token`, `app-femme-whatsapp-app-secret`, `app-femme-whatsapp-webhook-verify-token`),
variables `whatsapp_*` en `terraform.tfvars`, webhook en Meta con los campos `message_template_status_update` y
`message_template_quality_update`, y recién entonces `whatsapp_enabled = true`. Después: Plataforma → WhatsApp →
«Actualizar estado en Meta» y un envío de prueba con cada plantilla.

## Pruebas

- JUnit: `MetaCloudWhatsAppGatewayTest` (servidor HTTP simulado), `WhatsAppTemplateTest` (incluye que el catálogo
  coincide con `Plantillas_WhatsApp_para_Meta.md`), `WhatsAppTemplateVariablesTest`, `WhatsAppWebhookSignatureTest`,
  `WhatsAppSettingsTest`, `WhatsAppChannelIntegrationTest`, `WhatsAppProductionDefaultsTest`,
  `PhoneNumberNormalizerTest`, `WhatsAppWebhookControllerTest`.
- Vitest: `PlatformWhatsAppPage.test.tsx`, `WhatsAppConsentSwitch.test.tsx`, `AppointmentNoticeLine.test.tsx`.
- C1: `WhatsAppDeliveryIntegrationTest`, `AppointmentMessagesControllerTest`, casos nuevos en `ClientServiceTest` y
  `ProfessionalAccessPolicyTest`.
- Playwright: `e2e/tests/hu-wap-01-canal-base.spec.ts` y `e2e/tests/hu-wap-02-catalogo-plantillas.spec.ts`
  y, de C1, `hu-wap-03-consentimiento.spec.ts`, `hu-wap-07-seguimiento-entrega.spec.ts` y
  `mt-isolation/mt-whatsapp.spec.ts` (con el proveedor falso; nada sale del proceso). El mundo `mt` tiene un tercer
  salón suspendido a propósito, así que el caso de aislamiento usa solo los salones A y B.
