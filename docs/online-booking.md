# Reserva online (pista A)

Especificación: `requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md` (historias HU-RSV-*).
Este documento recoge lo que ya está construido y las decisiones que no se ven en el código.

## Estado

| Incremento | Estado |
| ---------- | ------ |
| **A0** esqueleto | Implementado: flag `ONLINE_BOOKING`, `BookingAccess`, `booking_settings` (V113), ruta pública `/r/:slug`, `api/publicBooking.ts` |
| **A1a** (RSV-01) bloqueos y cierres: API, disponibilidad y pantalla de gestión | Implementado (V114, Configuración → Ausencias y cierres) |
| **A1b** (RSV-01) bloqueos y cierres en el calendario | Implementado: aviso y sombreado, botón «Bloquear horario» y la confirmación «¿Agendar igual?» |
| **A2a** (RSV-02) configuración: API | Implementado (V115, `/api/booking/settings` y `/api/booking/catalog`) |
| **A2b** (RSV-02) pantalla «Reservas online» | Implementada: Configuración → «Reservas online» (administradora, con el flag `ONLINE_BOOKING`) |
| **A3a** (RSV-03 y 04) catálogo y horarios públicos: API | Implementado (V121, `GET /api/public/booking/{slug}`, `…/availability`, `…/availability/day`) |
| **A3b** (RSV-03 y 04) pantalla pública `/r/:slug` | Implementada: servicio → profesional → día → horario, «Lo antes posible», es/en y claro/oscuro (todavía no reserva: eso es A4) |
| **A3c** (RSV-03, criterios 2, 3 y 4) duración y precio, foto de la profesional, logo y skin del salón | Implementada (ver «Piezas de A3a»: A3c) |
| **A4a** (RSV-05) reserva con código: API | Implementado (V122, V123, `POST …/otp`, `POST …/confirm`) |
| **A4b** (RSV-05) formulario, código y pantalla de éxito | Implementada (con A5b el criterio 11 quedó completo) |
| **A5a** (RSV-06) gestión del turno por enlace: API | Implementado (sin migración nueva: usa `appointments.manage_token_version` de V122) |
| **A5b** (RSV-06) pantalla `/r/:slug/turno/:token` y el enlace en la pantalla de éxito | Implementada (con ella el criterio 11 de HU-RSV-05 queda completo) |
| **A6a** (RSV-07) solicitudes de reserva online: API, aprobación, vencimiento y avisos al salón | Implementado (V124, `/api/booking/requests`) |
| **A6b** (RSV-07) pantallas de solicitudes: panel en Hoy y Resumen, contador en el menú, etiqueta «Online» | Implementado (sin migración nueva) |
| **A6c** (RSV-10) compartir, QR y origen de la reserva | Implementado (V125, `GET /api/booking/share`, `…/share/qr`, `?c=` en la página pública) |

## Piezas de A0

- **Tabla `booking_settings`** (una fila por salón): `slug` (dirección pública, único en toda la plataforma mediante un
  índice único filtrado; los salones sin dirección no entran) y `accepting_bookings` («Aceptar reservas», apagado por defecto).
- **`BookingSlug`**: 3–40 caracteres `[a-z0-9-]`, sin guion al inicio ni al final ni doble, y sin palabras reservadas
  (`admin`, `api`, `app`, `login`, `r`…).
- **`PublicBookingResolver`**: el salón se resuelve **solo por la dirección** (RT-02). Dirección inexistente o malformada, flag
  apagado (global, del tier o del salón), salón suspendido o «Aceptar reservas» apagado dan **la misma respuesta**
  `{"available": false}` con `200` (RT-01): lo público no puede distinguir cuál fue el caso.
- **`GET /api/public/booking/{slug}`**: `permitAll`; devuelve solo `available` y `businessName` (RT-03) con `Cache-Control: no-store`
  para que apagar las reservas corte la página al instante. No se audita (`/api/public/` está excluido de `audit_log`: no hay usuario).
- **`BookingConfig`**: `app.femme.booking.token-secret` (Key Vault `app-femme-booking-token-secret`, mínimo 32 caracteres) para
  firmar los enlaces de gestión (A5); sin él, `BOOKING_NOT_CONFIGURED`. La dirección base de los enlaces es la que ya existe,
  `app.frontend.url` / `APP_FRONTEND_PRIMARY_URL`: `<base>/r/<slug>`.
- **Frontend**: `PublicBookingPage` en `/r/:slug`, fuera de `ProtectedRoute`; el cliente HTTP público no envía credenciales ni
  conoce la sesión. En A0 muestra el nombre del salón («Muy pronto vas a poder reservar…») o la página neutra.
- **Soporte e2e**: `POST /api/admin/booking-test-support/settings` (solo con `femme.data-init.enabled=true`) fija dirección y
  «Aceptar reservas» del salón de quien llama, hasta que exista la pantalla de A2.

## Piezas de A1a (ausencias y cierres)

- **Tablas** `professional_time_off` y `salon_closures` (V114): intervalos `[start_at, end_at)` en instantes; los días completos se
  convierten con la zona del salón al guardar (el fin de «hasta el 20» es el 21 a las 00:00). `all_day` solo indica cómo mostrarlos.
  Motivos: `VACATION`, `LEAVE`, `TRAINING`, `OTHER`; nota de hasta 300 caracteres.
- **API** (solo la administradora): `GET|POST /api/time-off`, `PUT|DELETE /api/time-off/{id}`, lo mismo en
  `/api/salon-closures`, y `GET /api/time-off/conflicts` (los turnos todavía por atender que el período pisaría; sin `professionalId` =
  todo el salón). **No se cancela ni se mueve ningún turno**: se listan antes de guardar y la administradora decide.
- **Validaciones**: fin posterior al inicio (`TIME_OFF_END_BEFORE_START`), máximo un año (`TIME_OFF_RANGE_TOO_LONG`), motivo válido
  (`TIME_OFF_REASON_INVALID`), nota (`TIME_OFF_NOTE_TOO_LONG`) y **sin solapamientos** de la misma profesional o entre cierres
  (`409 TIME_OFF_OVERLAP`): se rechaza, nunca se unifica solo. Bloques que solo se tocan (uno termina donde empieza otro) no se solapan.
- **Disponibilidad**: `AvailabilityService.forDay` descarta los horarios que se pisan con una ausencia de la profesional o con un
  cierre. Como el asistente usa el mismo servicio, los respeta sin cambios propios, y la reserva pública (A3) lo heredará. El backend
  **no** impide que el personal agende sobre un bloqueo (criterio 5): esa confirmación es de la pantalla (A1b).
- **`GET /api/calendar-blocks?from&to`**: los bloqueos del rango visible. La administradora recibe todos con su motivo; la
  profesional (también en un dispositivo compartido) solo los suyos y los cierres, **sin motivo ni nota** («No disponible»).
- **Pantalla** Configuración → «Ausencias y cierres» (solo administradora, con tour guiado): alta, edición y baja; antes de guardar
  muestra los turnos afectados con «Revisar en el calendario» o «Guardar igual».
## Piezas de A1b (bloqueos en el calendario)

- **Aviso «Ausencias y cierres»** sobre la agenda (día o semana): quién, qué y cuándo, con el motivo para la administradora y
  «No disponible» para la profesional (el servidor no le manda el motivo). Con una profesional elegida en el filtro se ven sus
  ausencias y los cierres; sin filtro, todo el período.
- **Sombreado** en las columnas de la semana: los cierres siempre, y las ausencias solo al filtrar por esa profesional (una columna
  mezcla a todas y no se puede sombrear por una sola). El sombreado no intercepta clics: el personal puede agendar encima.
- **«Bloquear horario»** (solo administradora, nunca en un dispositivo compartido): abre el mismo formulario de la pantalla de
  gestión, con el día de la agenda y la profesional filtrada; permite elegir «Una profesional» o «Todo el salón».
- **«¿Agendar igual?»** (criterio 5): al guardar un turno nuevo o editado, el formulario consulta los bloqueos del horario elegido y,
  si la profesional figura ausente o el salón cerrado, pide confirmar. «Volver» no agenda. Si no se pueden leer los bloqueos, no
  se interrumpe la reserva. Lo hace la pantalla; el backend sigue sin bloquear al personal.
- Un tour guiado de «Bloquear horario» en la agenda (solo administradora).
- La lógica de qué aplica y dónde se sombrea está en `lib/calendarBlocks.ts` (con tests).

- **Sin flag**: no depende de `ONLINE_BOOKING` (las ausencias también mejoran el asistente y la agenda).
- El reinicio de datos de demo (`SeedResetService`) borra primero estas tablas (tienen FK a las profesionales).

## Piezas de A2a (configuración de la reserva online)

- **`booking_settings` (V115)**: bienvenida (300), mostrar dirección y teléfono (ocultos por defecto), anticipación mínima (2 h), horizonte
  (30 días), paso (15/30/60, 30), máximo de turnos futuros por celular (3), «Cualquiera» (apagado), aprobación manual (por defecto, D3) con
  horas para responder (4), plazo de cancelación (12 h) con texto de política, email de avisos (por defecto el del negocio) y los cuatro
  interruptores de WhatsApp. Los de WhatsApp son **nulos hasta que la administradora los toca**: sin elección rige el valor de plataforma
  (apagado en producción, encendido en test/e2e).
- **Qué se reserva**: `salon_services.bookable_online`, `professionals.bookable_online` y `booking_professional_services` (qué servicios
  hace cada profesional; el modelo no tenía esa relación). Solo servicios activos de tipo `SERVICE` (nunca productos).
- **API** (solo administradora, con `ONLINE_BOOKING`, si no `403 ONLINE_BOOKING_DISABLED`): `GET|PUT /api/booking/settings` (cada campo es
  opcional: `null` lo deja como está; un texto vacío lo borra) y `GET|PUT /api/booking/catalog` (reemplaza todo lo reservable).
- **Dirección**: `BOOKING_SLUG_INVALID` (400) y `BOOKING_SLUG_TAKEN` (409, único en toda la plataforma; lo respalda el índice único filtrado
  de V113). Reglas fuera de rango: `BOOKING_MIN_NOTICE_INVALID`, `…_HORIZON_…`, `…_STEP_…`, `…_MAX_FUTURE_…`, `…_EXPIRY_…`, `…_CANCEL_DEADLINE_…`.
- **Completitud (criterio 13)**: no se activa sin dirección (`SLUG`), un servicio reservable (`SERVICE`), una profesional reservable que lo
  haga (`PROFESSIONAL`) y con horario cargado (`SCHEDULE`): `409 BOOKING_NOT_READY` y `readiness.missing` lo dice. Con las reservas abiertas
  tampoco se puede vaciar lo reservable. Sin el secreto de enlaces: `409 BOOKING_NOT_CONFIGURED`.
- **WhatsApp (criterios 11 y 12)**: la respuesta trae cuántas clientas tienen consentimiento. Sin el flag `WHATSAPP_REMINDERS` los interruptores se
  rechazan (`403 WHATSAPP_REMINDERS_DISABLED`); encender uno con WhatsApp sin configurar en la plataforma da `409 WHATSAPP_NOT_CONFIGURED`;
  el teléfono del salón en los mensajes exige uno cargado en el negocio (`409 BOOKING_SALON_PHONE_MISSING`).
- **Los interruptores ahora mandan**: `TenantBookingMessagingSettings` (el que usa todo el canal de C2–C4) lee lo que guardó el salón; un
  override de test gana sobre eso y, sin elección, rige el valor de plataforma.
- **Plazo de cancelación (RSV-02 criterio 8)**: `DeadlineCancellationPolicy` usa las horas del salón (12 por defecto, 0–168) para **todos** los
  turnos, incluida la cancelación por WhatsApp (C4); un salón sin configurar usa el plazo provisional de plataforma.
- `SeedResetService` borra `booking_professional_services` antes que profesionales y servicios (FK).
- Soporte e2e: `DELETE /api/admin/booking-test-support/settings` vuelve al salón a «sin configurar».

## Piezas de A2b (pantalla «Reservas online»)

- **Pestaña** en el menú «Más» de Configuración, solo para la administradora y solo con el flag `ONLINE_BOOKING` (sin él no existe, RT-01).
  Ruta `/app/settings/booking`; con tour guiado de cuatro pasos.
- **Aceptar reservas**: el interruptor se habilita cuando todo está en su lugar; si no, la pantalla lista qué falta (`SLUG`, `SERVICE`,
  `PROFESSIONAL`, `SCHEDULE`). Sin el secreto de enlaces del servidor, avisa que no se puede activar.
- **Qué se reserva**: casilla por servicio; por profesional, casilla «reservable» y un selector múltiple de los servicios que hace, con el
  atajo «Todos». Desmarcar un servicio lo quita de lo que hace cada profesional. Avisa de la profesional sin horario cargado. Se guarda
  con su propio botón (`PUT /api/booking/catalog`).
- **Tu enlace**: dirección con validación inmediata (formato y ejemplo), enlace para copiar y abrir, y aviso al cambiarla de que el
  enlace anterior deja de funcionar.
- **Reglas, aprobación, cancelación, presentación y avisos**: un solo formulario («Guardar cambios») con límites y ejemplos en cada
  error; con aprobación automática no se pide el plazo para responder.
- **WhatsApp**: solo con `WHATSAPP_REMINDERS`; cuántas clientas dieron consentimiento; los cuatro interruptores (el del teléfono
  deshabilitado sin teléfono en el negocio); deshabilitada con el motivo cuando la plataforma no tiene WhatsApp configurado. Guardar la
  pantalla escribe valores explícitos en los interruptores (dejan de ser «sin elegir»).
- Nada de esto se ve para la profesional: el servidor responde 403 y la pestaña no se muestra.

## Migraciones de la pista A

C4 usó V112, así que la pista A se corrió: **V113** `booking_settings` (A0), **V114** bloqueos y cierres (A1), **V115**
configuración completa y servicios reservables (A2), **V121** el límite de tasa (A3a) y **V122–V123** la reserva con código (A4a).
Regla: una migración nueva toma siempre una versión **mayor** que la más alta de `develop`; Flyway no corre una menor que otra ya aplicada y el
contenedor no arranca (le pasó a A4a con V119–V120 el 30/11/2026, antes de aplicarse en ningún entorno). C5 y B se corrieron después a V126–V129 porque A6a tomó V124 y A6c toma V125 (ver el spec).

## Pendiente de verificar

- Producción: crear el secreto `app-femme-booking-token-secret` en Key Vault (ver `infrastructure_v2/infrastructure_v2.md`).
- Con el slug en `booking_settings` ya existe la dirección del salón, pero la clienta todavía no puede reservar: eso llega con A3 y A4.

## Piezas de A3a (catálogo y horarios públicos)

- **API pública** (sin sesión, `permitAll`, siempre `Cache-Control: no-store`): `GET /api/public/booking/{slug}` (catálogo),
  `GET …/availability?serviceId&professionalId&from&to` (días del rango, máximo 14, con su cantidad de horarios libres y el
  primer horario libre `earliest` = «lo antes posible») y `GET …/availability/day?serviceId&professionalId&date` (horarios del día;
  si no hay, `nextWithSlots` con el siguiente día que tenga). Sin `professionalId` es «Cualquiera»: solo si el salón lo permite
  (si no, 400 `BOOKING_PROFESSIONAL_REQUIRED`) y cada horario trae la profesional asignada (D6: la libre con menos turnos ese día,
  empate → id menor). Servicio o profesional que no se ofrece: 404 `BOOKING_SERVICE_NOT_FOUND` / `BOOKING_PROFESSIONAL_NOT_FOUND`;
  rango inválido: 400 `BOOKING_INVALID_RANGE`.
- **RT-01**: un salón no disponible (dirección inexistente, flag apagado, suspendido, «Aceptar reservas» apagado) responde `{"available":false}`
  con 200 en los tres endpoints.
- **RT-03 (lista blanca, `PublicBookingDtos`)**: nombre comercial, bienvenida, dirección y teléfono solo si el salón los muestra, si
  admite «Cualquiera», el horizonte, y categorías → servicios (`id`, `name`) → profesionales (`id`, `name`: apodo si lo tiene). **Por ahora sin
  precio, duración, fotos ni logo** (decisión del 30/11/2026; el spec los pedía y se agregan después sin romper nada).
  Solo servicios activos, reservables y con al menos una profesional activa, reservable y con horario que los haga.
- **`AvailabilityService.forRange`**: carga turnos, ausencias y cierres **una sola vez** para todo el rango; el paso (`booking_settings.step_minutes`)
  es parámetro; recibe las profesionales permitidas y el instante mínimo (`ahora + anticipación`). `forDay` (asistente, agenda) usa la misma
  lógica con paso 30. El horizonte es `hoy + horizon_days` inclusive.
- **Límite de tasa** (`PublicBookingRateLimiter`, tabla `booking_rate_events`, V121): 60 pedidos por minuto por IP y 600 por salón
  (`app.femme.booking.rate-limit.per-ip-per-minute` / `per-salon-per-minute`), 429 `RATE_LIMITED`. La IP sale del primer `X-Forwarded-For` y se
  guarda solo como HMAC (nunca en claro); un cliente puede falsearla, por eso existe el tope por salón. Un job borra lo de más de una hora.
  El e2e lo tiene en 100000 (todo el e2e comparte una IP); lo prueba JUnit.
- **Pruebas**: `AvailabilityServiceTest` (forRange), `PublicBookingServiceIntegrationTest`, `PublicBookingRateLimitIntegrationTest`,
  `PublicBookingResolverIntegrationTest`, `rsv-a3a-catalogo-y-horarios-publicos.spec.ts`, `mt-isolation/mt-reservas-publico.spec.ts`.

## Piezas de A3b (pantalla pública)

- **`pages/PublicBookingPage.tsx`** (`/r/:slug`, fuera de `ProtectedRoute`): estados cargando / error con «Reintentar» / neutro (RT-01) / abierto; barra con
  `LanguageSwitcher` (es/en) y `ThemeToggle` (claro/oscuro); nombre, bienvenida y, solo si el salón los muestra, dirección y teléfono.
- **`components/PublicBookingPicker.tsx`**: 1 servicio (por categoría, solo el nombre) → 2 profesional («Cualquiera» si el salón lo permite; si hay una sola y no hay
  «Cualquiera» no se pregunta) → 3 días (ventanas de 14, «Ver más días» hasta el horizonte; los días sin lugar quedan deshabilitados) → 4 horarios, con
  «Lo antes posible» (`earliest`) y, si un día se llenó, el mensaje con el teléfono del salón y el botón al siguiente día (`nextWithSlots`). Con «Cualquiera» el resumen dice
  «Te atiende {nombre}» antes de confirmar. El resumen aún no confirma (A4).
- **`api/publicBooking.ts`**: cliente sin credenciales (`credentials: "omit"`, sin `Authorization`) con `fetchPublicBooking`, `fetchPublicDays`, `fetchPublicDay`.
- El catálogo trae `today` (fecha local del salón, RT-06): la página no usa el reloj ni la zona horaria de la visitante. Los horarios se muestran tal cual los da el API.
- **A3c (marca, precio y fotos)**: el catálogo trae, por servicio, `durationMinutes` y `price` (guaraníes; sin costos ni comisiones, RT-03); por profesional, `hasPhoto`; y por salón, `hasLogo` y `skin` (`durazno|celeste|rosa`). Las imágenes **no van dentro del JSON** (pueden pesar MB): `GET /api/public/booking/{slug}/logo` y `…/professionals/{id}/photo` las sirven decodificadas de `logoDataUrl` / `photoDataUrl`, **solo rasters** (jpeg, png, webp, gif: un SVG podría llevar script, así que cuenta como «sin imagen»), con `Content-Security-Policy: default-src 'none'; sandbox` y `nosniff`. Pasan por el mismo `PublicBookingGate` (límite por IP y por salón, slug) y todo lo que no sea una imagen de un salón abierto —slug inexistente, salón cerrado, sin imagen, profesional de otro salón o que no atiende online— responde el **mismo 404 vacío** (RT-01). Se revalidan en cada pedido (`no-cache` + ETag → `304`), de modo que apagar las reservas corta también las imágenes. La página aplica el skin con `useTenantSkin` (solo mientras el salón está abierto; la página «no disponible» no lleva skin), muestra el logo junto al nombre y, en cada profesional, su foto o sus iniciales (`PublicBookingImage` cae a las iniciales si la imagen no carga).
- **Pruebas de A3c**: `PublicBookingServiceIntegrationTest`, Vitest (`PublicBookingPicker`, `PublicBookingPage`), `rsv-a3a-…` (API de imágenes, skin y neutralidad), `rsv-a3b-…` (pantalla) y un caso en `mt-reservas-publico` (la foto de otro salón no existe bajo esta dirección).
- **Pruebas**: Vitest (`PublicBookingPicker`, `PublicBookingPage`, `publicBookingDates`), `rsv-a3b-pagina-publica.spec.ts` y el caso de pantalla de `mt-reservas-publico`.
- **Observación**: el proveedor global de recorridos (`TourProvider`) llama a `/api/me/tour-state` al montar si la visitante tiene sesión; no es de esta página y se deja como está.

## Piezas de A4a (reserva con código de verificación: API)

- **Migraciones**: **V122** `appointments` suma `source` (`STAFF`/`ONLINE`/`ASSISTANT`, los existentes `STAFF`), `contact_phone`, `contact_email`,
  `contact_whatsapp_opt_in`, `manage_token_version` (para A5) y `booking_note` (nota de la clienta, máx. 200, no viaja en mensajes; el spec no
  nombraba la columna). **V123** `booking_otp` (hash del código, del celular y del email; intentos; vencimiento; uso). `RESERVA_ONLINE` entra a
  `ClientAcquisitionChannel` y a su selector/traducciones. El asistente ahora crea sus turnos con `source=ASSISTANT`.
- **`POST /api/public/booking/{slug}/otp`** `{phone, email?, channel: WHATSAPP|EMAIL, website}`: normaliza el celular (`+595…`), crea un código de 6 dígitos
  (vence a los 10 min; solo se guarda su HMAC) y lo envía **síncrono** por WhatsApp (`WhatsAppSender.sendVerificationCode`, plantilla de autenticación) o por
  email. Responde `{available, channel, expiresInSeconds, resendAfterSeconds}`. Si el canal no puede enviar: 409 `OTP_CHANNEL_UNAVAILABLE` (y no queda nada
  guardado). Límites: espera de reenvío de 60 s, 3 códigos por hora por celular y por email, tope por IP por hora y tope diario por salón (propiedades
  `app.femme.booking.otp.*`), todo en base de datos; 429 `RATE_LIMITED`. El campo trampa `website` responde éxito sin enviar ni crear nada.
- **`POST …/confirm`** `{serviceId, professionalId?, startAt, fullName, phone, email?, note?, whatsappOptIn, termsAccepted, code, website}`:
  `PublicBookingConfirmService` valida el formulario y el código (5 intentos; el conteo de errores sobrevive al error) y `OnlineBookingBooker` hace,
  en **una transacción** y con **bloqueo de fila de la profesional** (`lockByIdAndTenant`, D5): límite de turnos futuros por celular
  (`BOOKING_LIMIT_REACHED`), revalidación del horario con las mismas reglas que la disponibilidad (`PublicBookingService.slotAt`: anticipación, horizonte,
  ausencias, cierres, turnos, profesional habilitada, servicio reservable; «Cualquiera» por D6) y, si ya no está libre, 409 `SLOT_NO_LONGER_AVAILABLE`
  con los tres horarios más cercanos (el código **no** se gasta). Después vincula o crea la clienta (D2: coinciden contacto verificado —celular o
  email según el canal— **y** nombre normalizado; no se toca su ficha; si no, clienta nueva con canal `RESERVA_ONLINE`), guarda el turno con
  **su propio contacto**, estado `PENDING`/`CONFIRMED` según «requiere aprobación», origen `ONLINE`, consume el código y encola el aviso.
  La respuesta es un resumen sin ids. El alta queda en `audit_log` (`appointments`/`create`, fuente `ONLINE_BOOKING`).
- **Consentimiento de WhatsApp**: la casilla solo vale si el celular se verificó con un código de **WhatsApp**; si se verificó por email se ignora (no se
  puede mandar WhatsApp a un número que nadie comprobó).
- **Aviso de confirmación** (`OnlineBookingNotices`): con enlace de gestión (A5) va por `BookingNotifier` (WhatsApp con consentimiento; si no, el respaldo por
  email). **Hasta A5 no hay enlace** y las plantillas tienen botón con enlace, así que el aviso es un **email de texto plano** si dejó email, y si no solo
  tiene la pantalla de éxito (como los recordatorios, el WhatsApp de la reserva queda inerte en producción hasta A5). Un aviso fallido nunca deshace el turno.
- **Privacidad (criterio 13)**: nada revela si el celular, el email o el nombre existían; un código pedido para un celular desconocido da la misma
  respuesta que uno equivocado. Los logs llevan `tenantId` y nunca el código, el celular ni el email.
- **Soporte e2e**: `GET /api/admin/booking-test-support/otp?phone=` devuelve el último código «enviado» (bean `InMemoryBookingOtpTap`, solo con
  `femme.data-init.enabled=true`; `WhatsAppProductionDefaultsTest` verifica que no existe en producción). El e2e acorta la espera de reenvío a 2 s.
- **Fuera de A4a**: el formulario y la pantalla de éxito (`.ics`, aviso «Guardá estos datos») son A4b; el enlace de gestión es A5; los topes diarios de
  WhatsApp de HU-WAP-08 son C5 (por ahora solo hay un tope diario de códigos por salón).
- **Pruebas**: `PublicBookingConfirmIntegrationTest` (códigos, límites, vencimiento, intentos, revalidaciones, vínculo de clienta, carrera de dos
  confirmaciones), `rsv-a4a-reserva-con-codigo.spec.ts` y el caso nuevo de `mt-reservas-publico`.
- **Atención (RT-07)**: con el email deshabilitado, `EmailService` solo escribe en el log el cuerpo del mensaje, que para el código de verificación **incluye el código**.
  Es el comportamiento de desarrollo/e2e; en producción el email debe estar habilitado (`app.femme.email.enabled=true`) y conviene confirmarlo antes de ofrecer
  la verificación por email.

## Piezas de A4b (formulario, código y pantalla de éxito)

- **`components/PublicBookingCheckout.tsx`**: tres pasos sobre el horario elegido en el selector (botón «Continuar con mis datos»; «Cambiar horario» vuelve atrás).
  1. **Datos**: nombre y apellido, celular, email (opcional; obligatorio si prefiere el código por email), nota de 200 caracteres con contador, política de
     cancelación del salón si la escribió, casilla de **WhatsApp desmarcada** (solo si el catálogo trae `whatsappNotices`), opción «Prefiero recibir el código
     por email» y casilla de términos. Cada error dice la regla y trae un ejemplo (`ej.: 0981 123 456`). Campo trampa `website`, invisible y fuera del orden
     de tabulación.
  2. **Código**: 6 dígitos, reenvío con cuenta regresiva (según `resendAfterSeconds`), «Prefiero recibirlo por email» y «Corregir mis datos». Si WhatsApp no puede
     enviar (`OTP_CHANNEL_UNAVAILABLE`) vuelve a los datos con el email marcado y un aviso sin detalle técnico. Si el horario se perdió
     (`SLOT_NO_LONGER_AVAILABLE`) ofrece los tres más cercanos y confirma con el **mismo código**. Los errores se traducen con `femme.apiErrors.*`.
  3. **Éxito**: resumen (servicio, día, hora, profesional, dirección si es visible), estado «Confirmado» o «Pendiente de aprobación», **«Agregar a mi calendario»**
     (`.ics` generado en el navegador, `lib/publicBookingIcs.ts`, hora absoluta UTC) y el aviso «Guardá estos datos»: hasta A5 no hay enlace para ver o cambiar el
     turno. Dice por dónde llega la confirmación (email si lo dio; WhatsApp si dio consentimiento y el salón lo envía) y sin ninguno **no promete ningún mensaje**.
- **Backend**: el catálogo suma `whatsappNotices` (el salón envía WhatsApp de verdad: avisos activos, canal disponible **y** enlace de gestión —`ManageLinkProvider.isAvailable()`—,
  hoy falso en producción hasta A5) y `cancelPolicyText`; la confirmación suma `endAt`.
- **Hallazgo del e2e**: la respuesta «señuelo» del campo trampa no trae fecha ni servicio y rompía la pantalla de éxito; `formatDayLabel` ya no falla con un valor vacío y la pantalla
  muestra solo lo que llega.
- **Pruebas**: Vitest (`PublicBookingCheckout`, `publicBookingIcs`, `publicBookingDates`, selector), `rsv-a4b-reserva-con-formulario.spec.ts` (16 casos) y los
  asserts nuevos de `PublicBookingServiceIntegrationTest` / `PublicBookingConfirmIntegrationTest`.

## Piezas de A5a (gestionar el turno desde el enlace: API)

- **Enlace firmado** (`booking/ManageLinks`): `/r/<slug>/turno/<token>`, con `token = <id del turno en base 36>.<HMAC>`; el HMAC (SHA-256, secreto del servidor, 32 hex) cubre
  salón, turno y `manage_token_version`. No se guarda: se regenera para cada mensaje. Subir la versión mata todos los enlaces ya enviados; la sube cancelar, mover, completar,
  marcar «no vino» (`AppointmentService.updateStatus`) y mover desde la agenda (`update`). Sin el secreto del servidor no hay enlaces (`isAvailable()` falso).
- **Quién lo recibe**: la reserva online lo devuelve en `manageUrl` (visible y copiable en la pantalla de éxito: A5b), lo lleva el botón de la confirmación y del recordatorio, y los turnos del
  salón lo reciben en el recordatorio por WhatsApp. `SignedManageLinkProvider` (proveedor `meta`) reemplaza a `NoManageLinkProvider`: **con A5 se encienden en producción los recordatorios,
  confirmaciones y avisos por WhatsApp**, siempre sujetos a los flags, al interruptor de cada salón, al consentimiento y a que Meta apruebe las plantillas. El proveedor `fake` firma de verdad
  cuando el salón tiene dirección pública y conserva el enlace inventado cuando no (los tests viejos del canal nunca configuraron una página).
- **API** (`PublicManageController`, mismas reglas que el resto: salón solo por el slug, respuesta neutra si el salón no está abierto, límite de tasa, nunca en caché, el token no se registra):
  `GET …/manage/{token}` (solo ese turno: servicio, profesional, fecha y hora, estado, `canCancel`, `canReschedule`, `deadline`, política de cancelación, dirección y teléfono solo si el salón los muestra),
  `POST …/cancel {reason?}` (≤200), `GET …/availability?from&to` y `…/availability/day?date` (RSV-04 con la misma duración y la misma profesional, **sin bloquearse con el propio turno**) y
  `POST …/reschedule {startAt}`.
- **Reglas**: un enlace malo, viejo, de otro salón, de un turno terminado, cancelado o ya iniciado responde **el mismo `404 MANAGE_LINK_NOT_FOUND`**. El plazo del salón («horas límite para cancelar
  **o reprogramar** sola») rige las dos acciones: fuera de plazo `409 MANAGE_DEADLINE_PASSED`. Cancelar usa `AppointmentService.updateStatus` (cancela los recordatorios en cola, suelta la ficha abierta),
  guarda `CLIENT_LINK[: motivo]`, avisa a la clienta (`BookingNotifier`, evento `CANCELLED`) y se audita (`client-cancel`, fuente `MANAGE_LINK`). Reprogramar revalida bajo el bloqueo de la profesional (D5),
  reinicia `reminder_sent_at`, anula los avisos del horario viejo, **conserva la ficha de servicio**, vuelve a `PENDING` si el turno es online y el salón aprueba a mano, sube la versión del token (el enlace
  nuevo vuelve en `manageUrl`), avisa y se audita (`client-reschedule`). Horario ocupado: `409 SLOT_NO_LONGER_AVAILABLE` con los tres más cercanos; el mismo horario: `400 SAME_START`;
  servicio o profesional que ya no se ofrecen online: se puede ver y cancelar, no mover (`409 RESCHEDULE_NOT_AVAILABLE`).
- **Cambio de infraestructura de errores**: el manejo del `409` con alternativas pasó a `PublicBookingExceptionHandler` (con prioridad máxima, antes del manejador genérico).
- **Aviso al salón al cancelar**: llegó con A6a (ver abajo); la pantalla es A5b.
- **Pruebas**: `PublicManageIntegrationTest` (15), `rsv-a5a-gestionar-turno.spec.ts` (13, incluye el borde del plazo y el enlace en el recordatorio de un turno del salón) y el caso nuevo de `mt-reservas-publico`.

## Piezas de A5b (pantalla del enlace de gestión)

- **`pages/PublicManagePage.tsx`** (`/r/:slug/turno/:token`, fuera de `ProtectedRoute`, con selector es/en y claro/oscuro):
  - **Ver**: salón, estado (Confirmado / Pendiente de aprobación), servicio, fecha y hora, profesional, dirección si el salón la muestra, política de cancelación y hasta cuándo se puede
    cambiar o cancelar (`deadline`, en hora de Asunción). Solo ese turno: ningún dato de la clienta.
  - **Cancelar**: confirmación con motivo opcional (contador, máx. 200) → página «Tu turno fue cancelado» con «Reservar otro turno».
  - **Cambiar horario**: tira de días (ventanas de 14, «Ver más días» hasta el horizonte; usa `today` y `horizonDays` que trae la vista), horarios del día y confirmar; el mismo servicio y la misma
    profesional. Si el horario se perdió muestra los tres más cercanos y sigue; al terminar dice que el enlace anterior dejó de funcionar y «Ver mi turno» lleva al **enlace nuevo**
    (`navigate(..., { replace: true })`). Con aprobación manual queda «Pendiente de aprobación».
  - **Fuera de plazo**: aviso con el teléfono del salón (si lo muestra) y sin acciones. Si el servicio ya no se ofrece online se puede cancelar pero no mover (y lo dice).
  - **Enlace malo, viejo, de otro salón o de un turno terminado**: la misma página «Este enlace ya no sirve» (con «Reservar otro turno»); salón cerrado: la página neutra de siempre.
- **Pantalla de éxito de la reserva** (`PublicBookingCheckout`): muestra el enlace de gestión (`manageUrl`) **visible**, con «Copiar enlace» (con respaldo para navegadores sin permiso) y «Ver o cambiar mi turno».
  El aviso pasó a «Guardá este enlace» y, sin email ni consentimiento, «Es la única forma de ver o cambiar tu turno» (criterio 11 de HU-RSV-05, ya completo).
- **API**: la vista de gestión suma `today` y `horizonDays`; `lib/publicBookingDates` y `api/publicBooking.ts` (`fetchManageView`, `cancelManaged`, `fetchManageDays`, `fetchManageDay`,
  `rescheduleManaged`, `tokenFromLink`). Códigos de error nuevos en `femme.apiErrors` (`MANAGE_DEADLINE_PASSED`, `MANAGE_LINK_NOT_FOUND`, `REASON_TOO_LONG`, `SAME_START`, `RESCHEDULE_NOT_AVAILABLE`).
- **Pruebas**: Vitest (`PublicManagePage`, `PublicBookingCheckout`), `rsv-a5b-pantalla-gestionar-turno.spec.ts` (11, incluye copiar al portapapeles y abrir el enlace desde la pantalla de éxito) y los ajustes de `rsv-a4b`.

## Piezas de A6a (solicitudes de reserva online: backend)

- **Migración V124**: `appointments.requested_at` (cuándo quedó esperando la aprobación: la reserva, o una reprogramación que la devuelve a `PENDING`) y `proposal_sent_at` (el salón propuso
  otro horario). Ambas se limpian cuando el turno se decide.
- **Política de aprobación real** (`OnlineAwaitingApprovalPolicy`, reemplaza a `NeverAwaitingApprovalPolicy`): un turno `ONLINE` en `PENDING` está «esperando aprobación». Efecto: **no recibe
  recordatorios** (`SKIPPED/AWAITING_APPROVAL`) y el botón «Confirmo» del WhatsApp no lo confirma (cierra el criterio 4 de HU-WAP-05 y HU-WAP-06). Un turno del salón nunca queda esperando.
- **API del administrador** (`OnlineRequestController`, `/api/booking/requests`; solo ADMIN, con el flag `ONLINE_BOOKING`; una profesional recibe `403`, otro salón `404 REQUEST_NOT_FOUND`):
  `GET` (solicitudes pendientes —con el celular y la nota de la clienta, vencimiento y estado del último aviso— y la lista «requieren atención»: turnos cuyo último aviso `FAILED`),
  `GET /count` (para el menú), `POST /{id}/approve` (→ `CONFIRMED`, aviso `CONFIRMED` con el enlace), `POST /{id}/reject {reason}` (motivo **obligatorio**, máx. 200, `REASON_REQUIRED` /
  `REASON_TOO_LONG`; → `CANCELLED` por `AppointmentService.updateStatus`; aviso `REJECTED` con el enlace de la página para reservar de nuevo; **el motivo nunca sale en ningún mensaje**) y
  `POST /{id}/propose` (sigue `PENDING`, marca `proposal_sent_at`, aviso `PROPOSAL` con el enlace del turno). Una solicitud que ya no está pendiente responde `409 REQUEST_NOT_PENDING`
  (doble clic o segunda administradora no cambian nada ni duplican el aviso: la deduplicación es la del `BookingNotifier`).
- **Proponer otro horario**: mientras `proposal_sent_at` existe, lo que la clienta elige desde su enlace (`PublicManageService.reschedule`) queda **`CONFIRMED` directo**, sin segunda aprobación.
  Sin propuesta, mover un turno online con «Aprobar a mano» activado lo devuelve a `PENDING` (y reinicia `requested_at`).
- **Vencimiento** (`OnlineRequestExpiry` + `OnlineRequestExpiryScheduler`, cada hora, mismo `app.femme.email.enabled` que el de recordatorios): rechaza las solicitudes `PENDING` futuras cuyo
  `COALESCE(proposal_sent_at, requested_at) + approvalExpiryHours` ya pasó (la propuesta reinicia el reloj), cada una en su propia transacción, y avisa `REJECTED`. En e2e se dispara con
  `POST /api/admin/booking-test-support/run-request-expiry?now=…`.
- **Aviso por email al salón** (`SalonBookingMailer`): al llegar una reserva online (solicitud o turno confirmado) y cuando la clienta cancela (desde su enlace o por WhatsApp). Va a
  `notifyEmail` o, si no hay, al email de contacto del negocio; contiene **solo** nombre de la clienta, servicio, profesional, fecha y hora (nunca celular ni nota), se envía después del commit y un
  fallo solo se registra. Sale por `FallbackEmailSender` (el email de la plataforma en producción, un registro en memoria en e2e).
- **Pruebas**: `OnlineRequestIntegrationTest` (9), `rsv-a6a-solicitudes-y-avisos.spec.ts` (10) y el caso nuevo de `mt-reservas-publico` (aislamiento de la lista y de las tres respuestas).

## Piezas de A6b (pantallas de las solicitudes)

- **`AppointmentResponse.source`** (`STAFF` / `ONLINE` / `ASSISTANT`): el constructor de 16 argumentos se conserva y devuelve `STAFF`; `AppointmentService.toResponse` manda el origen real.
- **`components/OnlineRequestsPanel.tsx`** («Reservas para aprobar»): lista cada solicitud (clienta, celular con enlace `tel:`, servicio, profesional, hora, nota, vencimiento, «propuesta enviada») con **Aprobar**,
  **Proponer otro horario** (se vuelve «Reenviar propuesta») y **Rechazar** (ventana con motivo obligatorio, máx. 200, error en rojo con ejemplo; el motivo no se envía). Debajo, **«Requieren atención: el aviso no llegó»**
  con el celular para llamarla. Se muestra en **Hoy** y en **Resumen** solo con el flag `ONLINE_BOOKING`, y se oculta si no hay nada o la lista no se puede leer. Se actualiza cada 60 s y después de cada respuesta.
  Un `409 REQUEST_NOT_PENDING` muestra el error traducido y recarga la lista.
- **Contador en el menú**: `useBookingRequestCount` (solo administradora con el flag) muestra las solicitudes pendientes junto a «Hoy»; se refresca con cada respuesta (`BOOKING_REQUESTS_CHANGED`).
- **Etiqueta «Online»** (`OnlineBadge`) en el calendario (lista y grilla) y en el título del detalle del turno. El estado del último aviso en el detalle ya existía (HU-WAP-07).
- **Profesional**: no ve el panel ni el contador (las pantallas de la administradora no se le muestran y la API le responde `403`).
- **Pruebas**: Vitest (`OnlineRequestsPanel`, 5), `hu-rsv-07-aprobar-reservas.spec.ts` (7: lista y contador, aprobar, rechazar con motivo, proponer, etiqueta «Online» en calendario y detalle, aviso que no llegó, profesional).

## Piezas de A6c (compartir, QR y origen de la reserva)

- **Migración V125**: `appointments.booking_origin` (la clave del `?c=`, o `NULL`) y `booked_at` (cuándo se hizo la reserva online; sirve para contar los últimos 30 días).
- **Origen** (`BookingOrigin`): `instagram`, `facebook`, `tiktok`, `google`, `local`, `whatsapp`. La página pública (`/r/:slug?c=…`) lo manda al confirmar (`origin`, solo un token corto `[a-zA-Z0-9_-]{1,32}`);
  **un valor desconocido se ignora** y la reserva sigue (criterio 4). Se guarda en el turno y, **si la clienta es nueva**, pasa a ser su canal de «¿Cómo nos conoció?»: `instagram/facebook/tiktok/google` tal cual,
  `local` → `PASO_POR_EL_LOCAL`, `whatsapp` → `OTRO` con detalle «WhatsApp»; sin origen sigue `RESERVA_ONLINE`. Una clienta que ya existe no cambia.
- **API del administrador** (`BookingShareController`; solo ADMIN con el flag `ONLINE_BOOKING`; sin dirección configurada `409 BOOKING_NOT_READY`):
  `GET /api/booking/share` (nombre del salón, enlace, texto sugerido para Instagram y para WhatsApp, un enlace por origen y las reservas por origen de los últimos 30 días, con `direct` = sin `?c=`) y
  `GET /api/booking/share/qr?c=<origen>` (PNG de 720 px, `no-store`; sin `c` o con uno desconocido, la dirección sin origen). El QR se genera en el backend con `SifenQrImageService` (zxing), sin librería nueva en el frontend.
- **Pantalla «Compartir»** (`BookingShareSection`, dentro de Configuración → Reservas online, una vez guardada la dirección): texto para la biografía de Instagram con «Copiar texto»; botón **Compartir por WhatsApp**
  (`https://wa.me/?text=…`: abre WhatsApp con el mensaje, **no usa la API**); el **QR** (lleva el origen `local`, así se mide el cartel) con **Descargar QR (PNG)** y **Vista para imprimir** (cartel con el salón, el QR y la
  dirección; imprime solo el cartel con la regla `@media print` de `index.css`); y la tabla **Reservas por origen · últimos 30 días** con el total.
- **Pruebas**: `BookingOriginTest` (3), `PublicBookingConfirmIntegrationTest` (+4: origen guardado, `local`, `whatsapp`, desconocido), `BookingShareQrTest` (el QR decodificado con zxing devuelve la dirección con su origen),
  Vitest (`BookingShareSection` 5, `publicBookingOrigin` 2, checkout +1), `rsv-a6c-compartir-qr-y-origen.spec.ts` (8) y el caso nuevo de `mt-reservas-publico`.
