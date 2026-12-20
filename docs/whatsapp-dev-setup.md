# WhatsApp en dev: pasos para terminar la integración

Guía para dejar funcionando el canal de WhatsApp (Épica C) en el ambiente **dev** con el **número de prueba de Meta**.
Complementa `docs/whatsapp-channel.md` (diseño) e `infrastructure_v2/infrastructure_v2.md` → «WhatsApp channel» (infraestructura).

> **Nunca** escribas aquí (ni en commits, issues o chats) el token de acceso, el app secret ni el verify token.
> Los tres viven solo en el Key Vault del ambiente.

## Estado actual

> **15/12/2026 — dev ya no es el ambiente de prueba de WhatsApp.** Se borraron las plantillas de la cuenta del número de prueba y la
> prueba real pasa a **producción con el +595 972 754419** (ver `infrastructure_v2/infrastructure_v2.md` → «Production number»).
> Mientras dev siga con `whatsapp_enabled = true` y sin plantillas aprobadas en su cuenta, sus envíos fallan y salen por email.
> Para dejar de intentarlos, poner `whatsapp_enabled = false` en `environments/dev/terraform.tfvars`. Lo de abajo describe cómo
> quedó dev hasta el 14/12/2026 y sirve de referencia para otro ambiente.
>
> **20/12/2026 — dev vuelve a ser ambiente de prueba, con un número y una cuenta nuevos.** Número de prueba +1 555-645-6160, Phone number ID
> `1563261156862151`, cuenta de WhatsApp Business `1156772363613759` (tfvars de dev actualizadas). Las 7 plantillas se crearon de nuevo en esa
> cuenta con los botones apuntando a `https://demo.flowbit.tech/r/{{1}}`. Pendiente: aprobación de Meta, token con esa cuenta asignada,
> destinatario verificado en el número nuevo, webhook, flags y `terraform apply`. Donde más abajo se habla de compartir cuenta con el
> número real o de botones que apuntan a producción, rige lo anterior: la cuenta de dev ya no es compartida.

### Ya hecho (al 14/12/2026)

El canal está **operativo en dev**. Quedan la prueba en un salón (paso 6) y las «Decisiones pendientes».

- El número de prueba de Meta envía: la plantilla «Hola mundo» desde «Configurar y enviar mensajes» llegó al celular de prueba.
- Un celular está cargado como destinatario verificado (el número de prueba solo envía a un máximo de 5 destinatarios verificados).
- Se generó un token de acceso de **usuario de sistema** (`type: SYSTEM_USER`, `expires_at: 0`): es permanente y tiene los permisos
  `whatsapp_business_management` y `whatsapp_business_messaging`. No hace falta pedir otro token «permanente».
- **Paso 1:** los 3 secretos están en `femme-kv-b10via` (11/12).
- **Paso 2:** `whatsapp_enabled = true` y los dos IDs en `environments/dev/terraform.tfvars`, aplicado (revisión `femme-backend--0000404`).
- **Paso 3:** webhook de la app `Flowbit notifications` apuntando a dev, activo y con los 4 campos. Llegan los estados firmados
  (`sent`, `delivered`) y el backend los acepta.
- **Paso 4:** flags `ONLINE_BOOKING` y `WHATSAPP_REMINDERS` encendidos.
- **Paso 5:** Plataforma → WhatsApp con el canal operativo; las 7 plantillas `APPROVED` y un envío de prueba de cada una llegó al celular.

### Datos de Meta para dev (no son secretos)

| Dato | Valor |
| ---- | ----- |
| App de Meta | `Flowbit notifications` (app id `1486081623661853`) |
| WhatsApp Business Account (WABA) de dev | `1156772363613759` (desde 20/12/2026; la anterior era `891509260686359`) |
| Phone number ID del número de **prueba** (+1 555-645-6160, desde 20/12/2026; el anterior era +1 555-630-6121, `1402541992953476`) | `1563261156862151` |
| Dominio del frontend de dev | `demo.flowbit.tech` (`frontend_primary_domain` en `environments/dev/terraform.tfvars`) |

### Cosas que hay que saber (descubiertas al configurar)

1. **El número de prueba comparte WABA con un número real de Flowbit** (+595 972 754419). Las plantillas pertenecen a la cuenta, no al
   número: las plantillas ya aprobadas están disponibles para el número de prueba. **No hay que crear las 7 plantillas de nuevo.**
2. **Los botones de enlace de las plantillas aprobadas apuntan al dominio de producción** (`https://<dominio-prod>/r/{{1}}`). En dev el
   mensaje llega bien (texto, variables, botones de respuesta, estado de entrega), pero el botón «Ver o cambiar turno» abre producción y
   no funcionará con datos de dev. No se pueden crear plantillas con el mismo nombre e idioma en la misma cuenta, y los nombres están
   fijos en `WhatsAppTemplate.java` (no hay prefijo configurable). No edites las plantillas existentes para cambiarles la URL: afectaría a producción.
3. **El token es de un usuario de sistema con acceso también al número real.** En dev usá siempre el Phone number ID de **prueba**
   (`1563261156862151`), para que dev no pueda enviar desde el número real.
4. **El webhook de Meta se configura por app.** Hoy producción no usa WhatsApp con esa app, así que **está apuntando a dev**. El día que
   producción lo use, hay que decidir: cambiar el callback de la app, o que producción use otra app de Meta.
5. **Todas las plantillas tienen que estar en Español (`es`).** El sistema busca cada plantilla por nombre **e idioma `es`**; Meta trata
   cada idioma como una versión aparte. `pelu_codigo_verificacion` estaba aprobada solo en inglés (`en`): figuraba «No presentada» y el
   envío daba «La plantilla no está aprobada por Meta». Se arregló agregándole el idioma Español en Meta. No sirven «Español (ARG)»,
   «(ESP)» ni «(MEX)» (`es_AR`, `es_ES`, `es_MX`), y no hay que borrar la versión en inglés (Meta bloquea el nombre por un tiempo).
6. **El backend de dev escala a cero:** el primer pedido puede tardar casi un minuto. Antes de verificar el webhook en Meta, despertalo con
   `curl https://<api-de-dev>/health`, o la verificación puede vencer.

## Pasos

En dev ya están hechos del 1 al 5 (ver «Ya hecho»); se dejan como referencia para otro ambiente.
Orden obligatorio: **secretos → tfvars + apply → webhook → flags → verificación → prueba de punta a punta**.

Antes de `terraform`, `az` tiene que estar en la suscripción del ambiente (`az account set --subscription flowbit-peluqueria-dev`):
el estado de Terraform se busca en la suscripción activa de `az`.

### 1. Cargar los 3 secretos en el Key Vault de dev

Key Vault de dev: `femme-kv-b10via`. Requiere `az login` en la suscripción `flowbit-peluqueria-dev` y ser miembro del grupo de Entra
`femme-sql-admins` (rol «Key Vault Secrets Officer»).

Usá siempre `-o none`: sin eso `az` imprime el valor del secreto. Cargá los valores en variables sin que queden en pantalla ni en el
historial (`read -rs`: pegá el valor y apretá Enter; no se ve nada, el cursor muestra una llave).

```bash
# Token de acceso (Meta → Configurar y enviar mensajes → «Generar identificador de API»; se muestra una sola vez)
read -rs TOKEN
az keyvault secret set --vault-name femme-kv-b10via --name app-femme-whatsapp-access-token --value "$TOKEN" -o none && echo OK

# App secret (Meta → Configuración de la app → Básico → «Clave secreta de la app»)
read -rs APPSECRET
az keyvault secret set --vault-name femme-kv-b10via --name app-femme-whatsapp-app-secret --value "$APPSECRET" -o none && echo OK

# Verify token: una cadena aleatoria que inventamos nosotros; después se escribe igual en Meta (paso 3)
VERIFY=$(openssl rand -hex 24)
az keyvault secret set --vault-name femme-kv-b10via --name app-femme-whatsapp-webhook-verify-token --value "$VERIFY" -o none && echo OK
unset TOKEN APPSECRET VERIFY
```

Para volver a leer el verify token cuando lo necesites en Meta (lo copia al portapapeles, no lo muestra):

```bash
az keyvault secret show --vault-name femme-kv-b10via --name app-femme-whatsapp-webhook-verify-token --query value -o tsv | pbcopy
```

Comprobación: `az keyvault secret list --vault-name femme-kv-b10via --query "[?starts_with(name,'app-femme-whatsapp')].name" -o tsv`
debe listar los tres nombres.

### 2. Variables de Terraform de dev y `apply`

En `infrastructure_v2/environments/dev/terraform.tfvars` agregá (hoy no hay ninguna variable `whatsapp_*`, así que rige el valor por defecto: apagado):

```hcl
whatsapp_phone_number_id     = "1563261156862151"
whatsapp_business_account_id = "1156772363613759"
whatsapp_enabled             = true
```

Escribí los IDs a mano o pegalos como texto plano: un carácter invisible pegado al final rompe el envío.

Después `terraform apply` para dev. El Container App está en modo de revisión única: el `apply` crea una revisión nueva que lee los secretos
del Key Vault al arrancar. Por eso los secretos van **antes** del `apply`. Si más adelante cambiás un secreto, hay que reiniciar la revisión
del backend (`<name_prefix>-backend`).

Si falta algún valor con `WHATSAPP_ENABLED=true`, el canal queda **apagado** y Plataforma → WhatsApp lista los nombres de lo que falta
(nunca los valores). Es la forma más rápida de diagnosticar.

### 3. Webhook en Meta

En la app `Flowbit notifications` → WhatsApp → Configuración (Webhooks):

- **Callback URL**: `https://<api-de-dev>/api/whatsapp/webhook` (la URL del Container App de dev; hoy
  `https://femme-backend.proudocean-11e7de0c.centralus.azurecontainerapps.io/api/whatsapp/webhook`).
- **Verify token**: el mismo valor guardado en `app-femme-whatsapp-webhook-verify-token`.
- **Campos a suscribir**:
  - `message_template_status_update` y `message_template_quality_update` (estado y calidad de plantillas),
  - `messages` (**necesario** para las respuestas a los botones «Confirmo» / «No puedo ir» y para «BAJA»; el procesador lo maneja),
  - `phone_number_quality_update` (salud del número; el procesador lo maneja).

Sin el webhook los mensajes igual se envían; lo que no llega es el estado de entrega ni las respuestas de la clienta.
Los `POST` exigen la firma `X-Hub-Signature-256`, calculada con el app secret: si el secreto del Key Vault no coincide con el de la app, se rechazan.

### 4. Flags en Platform Admin

Los flags `ONLINE_BOOKING` y `WHATSAPP_REMINDERS` nacen **apagados** globalmente. El canal solo funciona para un salón que tenga ambos encendidos
(`WhatsAppAccess`): prendelos en global y en el salón de prueba. Sin `WHATSAPP_REMINDERS`, los interruptores del salón se rechazan con
`403 WHATSAPP_REMINDERS_DISABLED`.

### 5. Verificar el canal (Plataforma → WhatsApp)

1. El estado del canal debe estar en verde, sin nombres faltantes.
2. **«Actualizar estado en Meta»**: trae el estado de cada plantilla. Solo se usa una plantilla `APPROVED`.
3. Hacé un **envío de prueba con cada plantilla** al celular verificado.

### 6. Prueba de punta a punta en un salón de dev

1. En Configuración → Reservas online → pestaña **WhatsApp**: desaparece el aviso «WhatsApp no está configurado en la plataforma» y se
   pueden activar los interruptores (confirmaciones de reserva, recordatorios, respuestas por botón, teléfono del negocio).
   El del teléfono requiere que el perfil del negocio tenga teléfono.
2. **Consentimiento**: WhatsApp solo se envía a clientas que dieron su consentimiento; al resto les llega por email. Marcá el consentimiento
   en una clienta con el celular de prueba (o hacé una reserva online con el celular verificado por un código de WhatsApp y la casilla marcada).
   Contador esperado: «1 de N clientas dieron su consentimiento».
3. Probá: reserva online (confirmación o pendiente), recordatorio de un turno, cancelación, y la respuesta con los botones (si el webhook está listo).

## Decisiones pendientes

- **Enlaces de dev.** Para que los botones de enlace funcionen en dev hacen falta plantillas con otro nombre y la URL de dev. Eso exige un
  cambio de código (prefijo de nombres configurable) y presentar plantillas nuevas a Meta (ver `requirements/user_stories/Plantillas_WhatsApp_para_Meta.md`,
  con `DOMINIO` = `demo.flowbit.tech`). Mientras tanto se prueba sin los enlaces.
- **Token.** Al terminar las pruebas, revocá el token y generá uno nuevo para el Key Vault (Configuración del negocio → Usuarios del sistema).
  No lo muestres en capturas ni en el chat.
- **Producción.** Antes de usar WhatsApp en prod: decidir el webhook (ver «Cosas que hay que saber», punto 4) y revisar que las plantillas
  aprobadas tengan la URL de producción correcta.

## Si algo no anda

| Síntoma | Causa probable |
| ------- | -------------- |
| La pantalla dice «WhatsApp no está configurado en la plataforma» | `WHATSAPP_ENABLED=false` o falta algún secreto/variable (Plataforma → WhatsApp lista los nombres) |
| Interruptor rechazado con `403 WHATSAPP_REMINDERS_DISABLED` | Falta el flag `WHATSAPP_REMINDERS` (global y/o del salón) |
| Interruptor rechazado con `409 WHATSAPP_NOT_CONFIGURED` | El canal no está operativo en la plataforma (ver la primera fila) |
| `409 BOOKING_SALON_PHONE_MISSING` | El perfil del negocio no tiene teléfono y se intentó activar «Incluir el teléfono del negocio» |
| El mensaje sale por email y no por WhatsApp | La clienta no dio consentimiento, está de baja, la plantilla no está `APPROVED` o el canal está apagado |
| Meta rechaza el envío | Destinatario no verificado en el número de prueba, o token inválido (alerta `WHATSAPP_CREDENTIAL_EXPIRED`) |
| «La plantilla no está aprobada por Meta», pero en Meta figura aprobada | La plantilla está aprobada en otro idioma: tiene que existir en Español (`es`) (ver «Cosas que hay que saber», punto 5) |
| Meta no puede verificar el webhook | El backend estaba escalado a cero y tardó en arrancar: despertalo con `/health` y reintentá |
| No llegan estados ni respuestas a botones | El webhook no está configurado, el verify token no coincide, o el app secret del Key Vault no es el de la app |
