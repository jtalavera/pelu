# HU-144 · Clientes: un duplicado es el mismo teléfono y el mismo CI o RUC

> **Propuesta** — redactada a partir del pedido: «la verificación de duplicados por teléfono y CI o RUC. Si estos dos
> coinciden, se usa el cliente existente. Si no, se crea uno nuevo», con el control **especialmente para la reserva online**.

**Como** administradora del salón **quiero** que cuando alguien reserva online, el sistema reconozca a la clienta que ya
tengo por su teléfono y su CI o RUC (y solo por eso), **para** no archivar dos veces a la misma persona ni juntar en una
ficha a personas distintas por llamarse parecido. La misma regla vale al dar de alta un cliente a mano y en la revisión de
posibles duplicados.

## Qué pasa hoy

| Dónde | Regla actual |
| --- | --- |
| Clientes → «Posibles duplicados» y fusión (HU-112) | mismo **nombre** exacto (sin tildes ni mayúsculas) **y** mismo teléfono |
| **Reserva online (RSV-05, D2)** | vincula con una ficha activa solo si el contacto **verificado** (código por WhatsApp o email) **y** el nombre coinciden; si no, crea otra. El formulario público no pide documento |
| Alta en Clientes (HU-10, criterio 3) | no hay ninguna verificación: se crea siempre |
| Alta rápida dentro de «Nuevo turno» (HU-125, criterio 4) | solo mira el **teléfono** y pregunta «Usar este cliente» / «Es otra persona, crear igual» |

Consecuencias que motivan el cambio: «ANDREA DUARTE» y «ANDREA DUARTE RODRÍGUEZ» (mismo teléfono) no se marcan porque el
nombre difiere en un apellido; una clienta que reserva online escribiendo su nombre distinto (apellido de más o de menos,
un apodo) termina con una ficha nueva; y dos personas que comparten un teléfono familiar no se distinguen entre sí.

## Regla nueva

Dos fichas **activas** (no la «cliente ocasional», no una archivada por fusión) son **la misma persona** cuando tienen:

1. el **mismo teléfono normalizado** («(0971) 890-091», «0971 890 091» y «+595971890091» son el mismo), **y**
2. el **mismo documento**: el RUC o el CI / documento de identidad **que muestra la ficha** (el que marca su tipo de
   documento; una ficha antigua sin tipo muestra el RUC si lo tiene y si no el CI), comparado sin espacios, puntos ni
   guiones («4.123.456» = «4123456»; «80000005-6» = «800000056»). Un segundo número guardado en la misma ficha (por una
   importación o una fusión antigua) no se ve en pantalla y por eso no cuenta.

- Si **falta** el teléfono o el documento en alguna de las dos, **no se comparan** (nunca coinciden «vacío con vacío»).
- El **nombre no interviene**.
- Un teléfono sin formato de celular paraguayo válido (p. ej. un fijo) no se compara, como hoy.

## Qué hace el sistema con la regla

- **Reserva online**: el formulario público pide, además, el **CI o RUC** (obligatorio). Con el código ya verificado, si
  existe una ficha activa con ese teléfono y ese documento, el turno queda en **esa** ficha (sin tocarla); si no, se crea una
  ficha nueva con el nombre, teléfono, email y documento escritos. El nombre ya no decide nada.
- **Al crear un cliente** (Clientes → «Nuevo cliente» y el alta rápida de «Nuevo turno»): si ya existe una ficha activa
  con ese teléfono y ese documento, **no se crea otra**: se usa la existente, **sin modificarle ningún dato**, y la pantalla
  lo dice. Si coincide solo uno de los dos datos, o falta alguno, se crea una ficha nueva como siempre y sin avisos.
- **En «Posibles duplicados»**: se marcan, agrupan y fusionan las fichas que cumplen la regla.

## Criterios de aceptación

**Reserva online**

1. **Campo obligatorio.** El formulario público de reserva suma «CI o RUC» (obligatorio, con la regla y un ejemplo en el
   error: `4123456` o `80000005-6`). Sin él no se pide el código. El servidor lo exige también (`INVALID_DOCUMENT`, 400).
2. **Teléfono y documento coinciden → su ficha.** Si hay una ficha activa del salón con el mismo teléfono y el mismo documento,
   el turno queda en esa ficha aunque el nombre escrito sea distinto; no se crea ninguna ficha y la ficha no cambia (ni
   nombre, ni email, ni WhatsApp).
3. **Solo uno coincide → ficha nueva.** (Con código por email, además, la ficha debe tener ese email: ver «Riesgo y cómo se cierra».) Mismo teléfono con otro documento, o mismo documento con otro teléfono, o el mismo nombre
   y teléfono con otro documento: se crea una ficha nueva (canal «Reserva online») con su documento: RUC si tiene forma
   `dígitos-dígito`, CI en cualquier otro caso. La clienta no ve ninguna diferencia.
4. **El turno conserva su contacto**, el mismo salón no ve fichas de otro, y una ficha desactivada o archivada por fusión no se
   reutiliza (como hoy).

**Clientes (alta manual, alta rápida y duplicados)**

5. **Alta en Clientes reutiliza la ficha.** Al guardar un cliente nuevo con el mismo teléfono y el mismo CI o RUC que una
   ficha activa del salón, no se crea una ficha nueva: la lista no cambia, la ficha existente conserva todos sus datos (nombre,
   email, notas…) y un aviso dice «Ya existía un cliente con ese teléfono y ese documento: se usó su ficha». El servidor
   responde 200 con la ficha existente y `existing: true`.
6. **Solo uno de los dos datos no alcanza.** Mismo teléfono con otro documento, mismo documento con otro teléfono, mismo
   teléfono sin documento, o mismo documento sin teléfono: se crea una ficha nueva, sin advertencia ni bloqueo.
7. **El nombre no cuenta.** Con el mismo teléfono y documento pero otro nombre («ANDREA DUARTE» / «ANDREA DUARTE
   RODRÍGUEZ») también se usa la ficha existente; con el mismo nombre pero sin coincidir ambos datos, se crea una nueva.
8. **Alta rápida de «Nuevo turno».** Suma el campo opcional «CI o RUC» (cada error con su regla y un ejemplo). Si coincide
   teléfono y documento con una ficha activa, el turno queda con **esa** ficha (nota «Ya existía») y no se crea nada. Desaparecen
   el aviso por teléfono repetido y el botón «Es otra persona, crear igual» (reemplaza el criterio 4 de HU-125).
9. **Solo fichas activas y del mismo salón.** Una ficha desactivada, archivada por fusión, la «cliente ocasional» o la ficha de **otro** salón no se reutiliza: se crea una nueva.
10. **«Posibles duplicados» con la regla nueva.** Dos fichas con el mismo teléfono y documento se marcan (etiqueta, filtro y
   grupo «Mismo teléfono y mismo documento») aunque el nombre sea distinto. Mismo nombre y mismo teléfono pero sin
   documento, o con documentos distintos, **ya no** se marcan. Lo demás de HU-112 (revisión, fusión, «No es la misma
   persona», solo administradora, móvil y oscuro) no cambia.
11. **Guarda de la fusión.** El servidor solo fusiona fichas que cumplen la regla nueva (`CLIENTS_NOT_DUPLICATES` si no).
12. **Textos y apariencia.** Avisos en español e inglés, tema claro y oscuro, 360 px sin desplazamiento horizontal, botones de 44 px.

## Fuera de alcance (a propósito)

- **Editar** una ficha (`PUT /api/clients/{id}`) no reutiliza ni bloquea: si la edición deja dos fichas con el mismo
  teléfono y documento, aparecen en «Posibles duplicados» para fusionarlas.
- **Importación Excel (HU-52)** sigue sin rechazar repetidos (solo la administradora de la plataforma la usa); los repetidos
  que cumplan la regla aparecen luego en «Posibles duplicados».
- Cruzar el RUC de una persona con su CI («4123456-7» contra «4123456») y distinguir por tipo de documento: se comparan
  los valores tal cual, sin esa inferencia.
- **Gestión de un turno online ya reservado** (enlace de WhatsApp/email, RSV-06) no cambia.
- Sin restricción en la base de datos: HU-10 criterio 3 sigue vigente (teléfono, email y RUC no son únicos); lo nuevo es
  qué hace el alta cuando coinciden **ambos** teléfono y documento. Dos altas simultáneas idénticas podrían crear dos
  fichas; la revisión de duplicados las detecta.

## Riesgo y cómo se cierra

El código por **WhatsApp** prueba el teléfono: va al celular escrito. El código por **email** solo prueba el email, no el
celular. Sin más, quien conociera el teléfono y el documento de otra persona podría recibir el código en su propio email y
dejar un turno en la ficha de ella.

Por eso, cuando el código se envió **por email**, la ficha existente solo se reutiliza si tiene **ese mismo email** (sin
distinguir mayúsculas). Si el email es otro, o la ficha no tiene email, se crea una ficha nueva (que luego puede aparecer
en «Posibles duplicados» para fusionarla). Con WhatsApp no cambia nada. Para dejar un turno en la ficha de otra persona haría
falta conocer su teléfono y su documento y además poder leer su correo.

## Cambios en historias anteriores

- **RSV-05, decisión D2** (Especificacion_Reserva_Online_y_Ficha_Tecnica.md) — la vinculación pasa de «contacto verificado +
  nombre» a «teléfono + CI o RUC».
- **HU-10, criterio 3** — se aclara: sigue sin haber unicidad por teléfono, email ni RUC por separado; teléfono **y**
  documento iguales reutilizan la ficha existente.
- **HU-112, «Regla de detección»** — pasa de «mismo nombre + mismo teléfono» a «mismo teléfono + mismo documento».
- **HU-125, criterio 4** — se reemplaza por el criterio 4 de esta historia.

## Notas técnicas

- `ClientDuplicateService.key(Client)` pasa a `teléfono|documento` (el mismo cálculo sirve a la lista, a la guarda de
  `merge` y al alta); `ClientService.create` busca antes de guardar y responde con la ficha existente.
- `POST /api/public/booking/{slug}/confirm` suma `document`; `OnlineBookingBooker.linkOrCreateClient` busca por
  teléfono + documento con el mismo cálculo (`ClientIdentity`).
- `POST /api/clients` devuelve la ficha (mismos campos de siempre) más `existing: true` cuando se reutilizó; se registra
  en el log (`CLIENT create reused existing`) y queda en la auditoría como cualquier alta.
- Un RUC con el dígito verificador mal escrito se rechaza igual que antes (`INVALID_RUC_CHECK_DIGIT`), tanto al crear un cliente (se revisa antes de buscar la ficha) como en la reserva online (antes de gastar el código).
- Sin migración.

## Verificación

- JUnit `ClientIdentityTest`, `ClientServiceTest`, `ClientDuplicateIntegrationTest`, `PublicBookingConfirmIntegrationTest`.
- Playwright `hu-144-duplicados-por-telefono-y-documento.spec.ts` (criterios 1–12) y los specs `hu-10`, `hu-112`, `hu-125`, `rsv-a4a`, `rsv-a4b`
  ajustados a la regla nueva.
