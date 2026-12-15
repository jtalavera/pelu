# WhatsApp en producción: lista de pasos

Lista para llevar el canal de WhatsApp (Épica C) a **producción con el número real**. Complementa
`docs/whatsapp-dev-setup.md` (lo que ya está hecho en dev, con el número de prueba),
`docs/whatsapp-channel.md` (diseño) e `infrastructure_v2/infrastructure_v2.md` → «WhatsApp channel».

> **Nunca** escribas aquí (ni en commits, issues o chats) el token de acceso, el app secret ni el verify token.
> Los tres viven solo en el Key Vault del ambiente.

Quién hace cada paso: **Meta** (WhatsApp Manager / Business Suite), **Infra** (Terraform y Key Vault),
**Plataforma** (pantallas de Platform Admin) o **Decisión**. Marca cada casilla al terminarla.

## 0. Decisiones previas

- [ ] **Decisión · Webhook.** Meta configura el webhook por app y hoy la app `Flowbit notifications` apunta a **dev**.
  O producción cambia el callback de esa app (dev deja de recibir estados), o producción usa otra app de Meta.
- [ ] **Decisión · Token.** Un token de usuario de sistema **propio de producción**. Revocar y reemplazar el de dev al
  terminar las pruebas (tiene acceso también al número real).
- [ ] **Decisión · Cupo mensual de WhatsApp por salón** (hoy 500 por defecto; cuentan códigos de verificación,
  reservas, recordatorios y avisos de cambios) y **cupo de facturas** (hoy 0 = sin cupo).
- [ ] **Decisión · Volumen esperado.** Cuántos clientes **distintos** reciben avisos por día entre todos los salones
  (el límite de Meta cuenta personas distintas por día, no mensajes). Define si hace falta verificar el negocio antes
  de lanzar (ver 1.2).

## 1. En Meta

- [ ] **1.1 Límite actual de mensajes.** WhatsApp Manager → panel «Límites de mensajes», o por la API el campo
  `whatsapp_business_manager_messaging_limit`. El límite es del **portfolio de negocio** y lo comparten todos sus
  números. Un portfolio nuevo parte en 250 personas distintas por 24 horas; luego 2.000, 10.000, 100.000, ilimitado.
  Anotar el valor: ______
- [ ] **1.2 Verificación del negocio** (Business Manager → Seguridad → Verificación del negocio), si el volumen esperado
  supera el límite actual.
- [ ] **1.3 Número real** (+595 972 754419): registrado en la API de la nube, nombre de visualización aprobado,
  calificación de calidad. Si hoy se usa en la aplicación de WhatsApp, confirmar cómo se migra o si se puede usar a la vez.
  Anotar el **Phone number ID** del número real (no el de prueba `1402541992953476`): ______
- [ ] **1.4 Medio de pago** en la cuenta de WhatsApp Business (Meta cobra los mensajes con plantilla).
- [ ] **1.5 Plantillas.** Las 7 en estado `APPROVED` y en **español (`es`)** (ni `es_AR`, `es_ES` ni `es_MX`). Los botones de
  enlace deben apuntar al **dominio de producción** correcto (`https://<dominio-prod>/r/{{1}}`). No editar las
  existentes para cambiarles la URL sin pensarlo: ya están en uso.
- [ ] **1.6 Versión de la API.** El backend usa `v21.0` (`WHATSAPP_API_VERSION`). Confirmar que sigue soportada; si
  no, subirla desde las variables de Terraform.
- [ ] **1.7 Usuario de sistema y token de producción.** Token `SYSTEM_USER` permanente con los permisos
  `whatsapp_business_management` y `whatsapp_business_messaging`, con acceso al número real.

## 2. Infraestructura de producción

- [ ] **2.1 Secretos en el Key Vault de producción** (valores solo ahí, nunca en el repo):
  `app-femme-whatsapp-access-token`, `app-femme-whatsapp-app-secret`, `app-femme-whatsapp-webhook-verify-token`.
- [ ] **2.2 `environments/prod/terraform.tfvars`** (hoy no tiene valores de WhatsApp): `whatsapp_phone_number_id`
  (el del número real), `whatsapp_business_account_id` (`891509260686359`), `whatsapp_enabled = true`.
  Antes de `terraform`, dejar `az` en la suscripción de producción.
- [ ] **2.3 Reiniciar la revisión del backend** para que lea los secretos. Si hay escala a cero, despertarlo con `/health`.
- [ ] **2.4 Webhook en Meta:** callback `https://<api-prod>/api/whatsapp/webhook`, el verify token del Key Vault y los 4
  campos suscritos: `messages`, `message_template_status_update`, `message_template_quality_update`,
  `phone_number_quality_update`.

## 3. Release

- [ ] **3.1 Release a `main`.** Incluye los cupos mensuales (WhatsApp y facturas) y los avisos de cambios del turno.
  La migración `V132` se aplica sola al arrancar el backend. Revisar que el deploy a `v2-production` termine bien.

## 4. En Plataforma (Platform Admin)

- [ ] **4.1 Plataforma → WhatsApp:** estado del canal en verde y sin nombres faltantes.
- [ ] **4.2 «Actualizar estado en Meta»:** las 7 plantillas en `APPROVED`.
- [ ] **4.3 «Envío de prueba»** con cada plantilla a tu celular.
- [ ] **4.4 Topes y umbrales.** Revisar los valores. Sugerencias: bajar «Umbral de recordatorios por salón por día»
  (300) o dejarlo en 0, y revisar «Códigos por salón por día» (100) porque los códigos cuentan para el cupo mensual.
- [ ] **4.5 Cupos mensuales** (Plataforma → Cupos mensuales): fijar los valores decididos en el paso 0.
- [ ] **4.6 Flags.** `ONLINE_BOOKING` y `WHATSAPP_REMINDERS` encendidos a nivel global (arrancan apagados) y luego
  **solo en un salón piloto**.

## 5. Prueba en un salón piloto (con tu propio celular)

- [ ] Reserva online (confirmación o pendiente) y aprobación o rechazo.
- [ ] Recordatorio del turno y respuesta con los botones «Confirmo» / «No puedo ir».
- [ ] Cambio del turno desde la agenda (nueva hora; solo otro profesional) y cancelación desde la agenda.
- [ ] Respuesta `BAJA` y luego `ALTA`.
- [ ] Cliente sin consentimiento: el aviso llega por email.
- [ ] Salón sin dirección de reservas: los avisos de cambio van por email, sin enlace.
- [ ] **Sin verificar contra Meta:** qué error devuelve Meta al agotarse el límite de personas distintas y que el aviso
  caiga al email. El backend trata como reintentables varios códigos de límite (`RATE_LIMITED`), pero no se probó contra
  Meta. Definir cómo probarlo.

## 6. Después del lanzamiento

- [ ] Vigilar durante las primeras 48 horas: «Alertas abiertas», tasa de fallos, calificación de calidad del número y
  uso del límite de Meta (hoy no hay alerta propia: el backend no lee el límite desde la API de Meta).
- [ ] Ampliar salón por salón.
- [ ] Revisar los umbrales y cupos con datos reales tras uno o dos meses.
- [ ] Actualizar la tabla de estado de `docs/whatsapp-channel.md` (está desactualizada: dice que el canal está inerte
  en producción esperando el enlace de gestión, que ya existe).

## Cómo apagarlo si algo sale mal

- **Interruptor de plataforma** (Plataforma → WhatsApp): todo pasa a email al instante, sin desplegar.
- `WHATSAPP_ENABLED=false` en las variables del backend: mismo efecto, con reinicio.
- Para un salón puntual: apagar sus interruptores en Configuración → Reservas online → WhatsApp, o quitarle el flag.
