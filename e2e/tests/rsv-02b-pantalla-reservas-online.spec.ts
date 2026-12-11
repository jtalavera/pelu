import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  apiPutJson,
  authHeaders,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  getBookingSettingsApi,
  getPublicBooking,
  putBookingCatalogApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
} from "../fixtures/booking";
import { WHATSAPP_FLAG, createClientApi, enableWhatsAppFlags, restoreWhatsAppFlags, setConsentApi } from "../fixtures/whatsapp";
import { openBookingTab, openSettingsMoreItem } from "../fixtures/ui";

// HU-RSV-02 · A2b: la pantalla Configuración → «Reservas online»
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Lo que garantiza el servidor está en rsv-02-configurar-reservas.spec.ts; acá, lo que ve y hace la administradora:
//  1  activación ............. el interruptor se habilita solo cuando está todo y abre la página pública
//  2  dirección y enlace ..... validación con ejemplo, enlace copiable, aviso al cambiarla
//  3-4 qué se reserva ........ casillas por servicio y por profesional, «Todos», profesional sin horario
//  5-10 reglas ............... se guardan y se ven al volver; aprobación manual/automática; cancelación; avisos
//  11-12 WhatsApp ............ solo con el flag; cuántas clientas dieron consentimiento; teléfono del salón
//  13 completitud ............ la pantalla dice qué falta
//  14 secretos del servidor .. PARCIAL: el e2e corre con el secreto de enlaces y con WhatsApp configurado (falso), así que
//                              esos dos avisos se prueban solo con Vitest
//  15 flags .................. sin ONLINE_BOOKING la pestaña no existe
//  RT-05 mobile .............. sin scroll horizontal
//
// RSV-02c · rediseño: el estado y la dirección quedan arriba, siempre visibles; el resto se reparte en pestañas
// («What can be booked», «Rules», «Presentation and notices», «WhatsApp» y «Share») y un solo «Save changes» fijo
// abajo guarda todo junto. Cada test abre la pestaña que necesita con `openBookingTab`.
//  C1 estructura ............. resumen fijo + una pestaña a la vez; WhatsApp y Share solo cuando corresponden
//  C2 guardado único ......... lo que se reserva y las reglas se guardan con un solo botón
//  C3 cambios sin guardar .... el aviso aparece y «Discard» devuelve lo guardado, en todas las pestañas
//  C4 errores ................ el error de un campo abre su pestaña y la marca
//  C5 mobile ................. pestañas con scroll propio y la barra de guardado a mano
//
// Cada test deja al salón «sin configurar» al terminar: la configuración afecta a los demás specs.

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-02 · Pantalla «Reservas online»", () => {
  let token: string;
  let salon: SeededSalon;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
  });

  test.beforeEach(async ({ request }) => {
    await reset(request);
  });

  test.afterAll(async ({ request }) => {
    await reset(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    await setBookingFlagGlobally(request, false);
    await restoreWhatsAppFlags(request);
  });

  /** The switch's input is visually hidden: click the label that wraps it, only when it must change. */
  async function setSwitch(page: Page, testId: string, on: boolean) {
    const input = page.getByTestId(testId);
    if ((await input.isChecked()) !== on) {
      await page.locator("label", { has: input }).click();
    }
    if (on) await expect(input).toBeChecked();
    else await expect(input).not.toBeChecked();
  }

  async function reset(request: APIRequestContext) {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
  }

  async function openScreen(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await openSettingsMoreItem(page, "Online booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
  }

  /** Marks the seeded service, the seeded professional (doing it) and saves what is bookable. */
  async function chooseWhatIsBookable(page: Page) {
    await openBookingTab(page, "catalog");
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await page.getByTestId(`booking-pro-check-${salon.professionalId}`).check();
    await page.getByTestId(`booking-pro-all-${salon.professionalId}`).click();
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  }

  async function saveSlug(page: Page, slug: string) {
    await page.getByLabel("Your page address").fill(slug);
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  }

  // ── Criterios 1 y 13: activación y lo que falta ─────────────────────────────────────────────

  test("AC13: el interruptor está bloqueado y la pantalla dice qué falta, y se habilita al completarlo", async ({
    page,
  }) => {
    await openScreen(page);
    const toggle = page.getByTestId("booking-accepting");
    await expect(toggle).toBeDisabled();
    const missing = page.getByTestId("booking-missing");
    for (const code of ["SLUG", "SERVICE", "PROFESSIONAL"]) {
      await expect(missing.getByTestId(`booking-missing-${code}`)).toBeVisible();
    }

    await chooseWhatIsBookable(page);
    await expect(missing.getByTestId("booking-missing-SERVICE")).toHaveCount(0);
    await expect(missing.getByTestId("booking-missing-SLUG")).toBeVisible();
    await expect(toggle).toBeDisabled();

    await saveSlug(page, uniqueSlug("pantalla"));
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);
    await expect(toggle).toBeEnabled();
  });

  test("AC1: «Aceptar reservas» abre la página pública del salón y apagarlo la cierra", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    const slug = uniqueSlug("abre");
    await saveSlug(page, slug);

    await setSwitch(page, "booking-accepting", true);
    await expect(page.getByText("Your page is open")).toBeVisible();
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(true);

    // The public page, in the same browser, with no further login needed.
    await page.goto(`/r/${slug}`);
    await expect(page.getByTestId("public-booking-open")).toBeVisible();

    await page.goto("/app/settings/booking");
    await setSwitch(page, "booking-accepting", false);
    await expect(page.getByText("Your page is closed")).toBeVisible();
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(false);
  });

  // ── Criterio 2: dirección y enlace ──────────────────────────────────────────────────────────

  test("AC2: la dirección inválida se explica con un ejemplo y no se envía", async ({ page }) => {
    await openScreen(page);
    await page.getByLabel("Your page address").fill("Con Espacios");
    await page.getByTestId("booking-save").click();

    const error = page.getByText(/must be 3 to 40 characters.*Example: salon-bella/);
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
  });

  test("AC2: el enlace se muestra, se copia y avisa que cambiarlo deja inservible el anterior", async ({ page }) => {
    await openScreen(page);
    const slug = uniqueSlug("enlace");
    await saveSlug(page, slug);

    // The address field shows what comes before it («host/r/») and the address itself.
    await expect(page.getByLabel("Your page address")).toHaveValue(slug);
    await expect(page.getByTestId("booking-link-section")).toContainText("/r/");
    await page.getByTestId("booking-copy").click();
    await expect(page.getByTestId("booking-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/r/${slug}$`));
    await expect(page.getByTestId("booking-open")).toHaveAttribute("href", new RegExp(`/r/${slug}$`));

    await expect(page.getByTestId("booking-slug-change-warning")).toHaveCount(0);
    await page.getByLabel("Your page address").fill(uniqueSlug("otra"));
    await expect(page.getByTestId("booking-slug-change-warning")).toBeVisible();
  });

  test("AC2: una dirección reservada la rechaza el servidor y se explica", async ({ page }) => {
    await openScreen(page);
    await page.getByLabel("Your page address").fill("admin");
    await page.getByTestId("booking-save").click();
    await expect(page.getByText(/cannot be a reserved word/)).toBeVisible();
  });

  // ── Criterios 3 y 4: qué se reserva ─────────────────────────────────────────────────────────

  test("AC3+4: se marcan servicios y profesionales, «All» asigna todos los servicios y queda guardado", async ({
    page,
  }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);

    await page.reload();
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeChecked();
    await expect(page.getByTestId(`booking-pro-check-${salon.professionalId}`)).toBeChecked();
    // The multi-select shows its summary as the value of its field.
    await expect(page.getByTestId(`booking-pro-${salon.professionalId}`).getByRole("combobox")).toHaveValue("1 service(s)");
  });

  test("AC4: sin servicio la profesional no se puede ofrecer, y avisa la que no tiene horario", async ({
    page,
    request,
  }) => {
    const noHours = await seedCategoryServiceProfessional(request, token); // no working hours loaded
    await openScreen(page);
    await expect(page.getByTestId(`booking-pro-no-schedule-${noHours.professionalId}`)).toBeVisible();

    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await page.getByTestId(`booking-pro-check-${salon.professionalId}`).check(); // marked, but with no service
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-catalog-error")).toContainText("at least one service");
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
  });

  test("AC4: desmarcar un servicio lo quita de lo que hace la profesional", async ({ page }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).uncheck();
    await page.getByTestId("booking-save").click();
    // She was left with no service, so the server refuses until she is unmarked too.
    await expect(page.getByTestId("booking-catalog-error")).toContainText("at least one service");
    await page.getByTestId(`booking-pro-check-${salon.professionalId}`).uncheck();
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  });

  // ── Criterios 5 a 10 ────────────────────────────────────────────────────────────────────────

  test("AC5-10: las reglas, la aprobación, la cancelación y los avisos se guardan y se ven al volver", async ({
    page,
  }) => {
    await openScreen(page);
    await openBookingTab(page, "rules");
    await page.getByLabel("Minimum notice (hours)").fill("6");
    await page.getByLabel("How many days ahead (days)").fill("60");
    await page.getByLabel("Gap between times").selectOption("15");
    await page.getByLabel("Maximum future appointments per phone").fill("5");
    await setSwitch(page, "booking-any-professional", true);
    await setSwitch(page, "booking-approval-auto", true);
    await page.getByLabel("Hours before the appointment to cancel or reschedule alone").fill("24");
    await page.getByLabel("Cancellation policy (optional)").fill("Avisá con un día de anticipación.");
    await openBookingTab(page, "presentation");
    await page.getByLabel("Welcome message (optional)").fill("¡Bienvenida!");
    await setSwitch(page, "booking-show-phone", true);
    await page.getByLabel("Email for booking notices").fill("avisos@salon.test");
    await page.getByTestId("booking-save").click(); // one save for the changes of every tab
    await expect(page.getByTestId("booking-saved")).toBeVisible();

    await page.reload();
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("Minimum notice (hours)")).toHaveValue("6");
    await expect(page.getByLabel("How many days ahead (days)")).toHaveValue("60");
    await expect(page.getByLabel("Gap between times")).toHaveValue("15");
    await expect(page.getByLabel("Maximum future appointments per phone")).toHaveValue("5");
    await expect(page.getByTestId("booking-any-professional")).toBeChecked();
    await expect(page.getByTestId("booking-approval-auto")).toBeChecked();
    await expect(page.getByLabel("Hours before the appointment to cancel or reschedule alone")).toHaveValue("24");
    await expect(page.getByLabel("Cancellation policy (optional)")).toHaveValue("Avisá con un día de anticipación.");
    await openBookingTab(page, "presentation");
    await expect(page.getByLabel("Welcome message (optional)")).toHaveValue("¡Bienvenida!");
    await expect(page.getByTestId("booking-show-phone")).toBeChecked();
    await expect(page.getByLabel("Email for booking notices")).toHaveValue("avisos@salon.test");
  });

  test("AC7: la aprobación es manual por defecto y pide las horas para responder", async ({ page }) => {
    await openScreen(page);
    await openBookingTab(page, "rules");
    await expect(page.getByTestId("booking-approval-manual")).toBeChecked();
    await expect(page.getByLabel("Hours to answer before the request expires")).toHaveValue("4");
    await setSwitch(page, "booking-approval-auto", true);
    await expect(page.getByLabel("Hours to answer before the request expires")).toHaveCount(0);
  });

  test("AC6+8+10: los valores fuera de rango se explican con su límite y un ejemplo", async ({ page }) => {
    await openScreen(page);
    await openBookingTab(page, "presentation");
    await page.getByLabel("Email for booking notices").fill("no-es-un-email");
    await openBookingTab(page, "rules");
    await page.getByLabel("Minimum notice (hours)").fill("999");
    await page.getByLabel("How many days ahead (days)").fill("0");
    await page.getByLabel("Hours before the appointment to cancel or reschedule alone").fill("-5");
    await page.getByTestId("booking-save").click();

    await expect(page.getByText(/between 0 and 168 hours?\.? ?Example: 2|between 0 and 168\. Example: 2/).first()).toBeVisible();
    await expect(page.getByText(/between 1 and 365\. Example: 30/)).toBeVisible();
    await expect(page.getByText(/between 0 and 168\. Example: 12/)).toBeVisible();
    // The email lives in another tab: the one that has the error is marked, and the rule and example are there.
    await openBookingTab(page, "presentation");
    await expect(page.getByText(/valid email\. Example: notices@mybusiness\.com/)).toBeVisible();
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
  });

  // ── Criterios 11 y 12: WhatsApp ─────────────────────────────────────────────────────────────

  test("AC11: sin el flag de WhatsApp la sección no aparece", async ({ page, request }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, false);
    await openScreen(page);
    await expect(page.getByTestId("booking-form")).toBeVisible();
    await expect(page.getByTestId("booking-tab-whatsapp")).toHaveCount(0);
    await expect(page.getByTestId("booking-whatsapp")).toHaveCount(0);
  });

  test("AC11: con el flag cuenta las clientas con consentimiento y guarda los interruptores", async ({
    page,
    request,
  }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    const client = await createClientApi(request, token, `E2E Pantalla ${Date.now()}`, `0981${String(Date.now()).slice(-6)}`);
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();

    await openScreen(page);
    await openBookingTab(page, "whatsapp");
    const consent = page.getByTestId("booking-whatsapp-consent");
    await expect(consent).toContainText(/\d+ of \d+ clients gave their consent/);

    await setSwitch(page, "booking-wa-reminders", false);
    await setSwitch(page, "booking-wa-replyButtons", true);
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
    await page.reload();
    await openBookingTab(page, "whatsapp");
    await expect(page.getByTestId("booking-wa-reminders")).not.toBeChecked();
    await expect(page.getByTestId("booking-wa-replyButtons")).toBeChecked();
  });

  test("AC12: el teléfono del negocio solo se puede incluir si el perfil tiene uno", async ({ page, request }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    const profile = (await (await request.get(`${API_BASE}/api/business-profile`, { headers: authHeaders(token) })).json()) as Record<string, unknown>;
    const original = { ...profile };
    try {
      await apiPutJson(request, token, "/api/business-profile", { ...profile, phone: null });
      await openScreen(page);
      await openBookingTab(page, "whatsapp");
      await expect(page.getByTestId("booking-wa-showSalonPhone")).toBeDisabled();
      await expect(page.getByText(/Enter the phone in Settings/)).toBeVisible();

      await apiPutJson(request, token, "/api/business-profile", { ...profile, phone: "0981 123 456" });
      await page.reload();
      await openBookingTab(page, "whatsapp");
      await expect(page.getByTestId("booking-wa-showSalonPhone")).toBeEnabled();
    } finally {
      await apiPutJson(request, token, "/api/business-profile", original);
    }
  });

  // ── RSV-02c: resumen fijo, pestañas y guardado único ────────────────────────────────────────

  /** The panel of the selected tab is the only one visible. */
  async function expectOnlyPanel(page: Page, name: string) {
    await expect(page.getByRole("tabpanel", { name })).toBeVisible();
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
  }

  test("C1: el estado y la dirección están arriba y el resto se reparte en pestañas, una a la vez", async ({
    page,
    request,
  }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, false); // no «WhatsApp» tab for this salon
    await openScreen(page);

    // Always visible, whatever the tab: the switch, its status and the address.
    const summary = page.getByTestId("booking-summary");
    await expect(summary.getByTestId("booking-accepting")).toBeAttached();
    await expect(summary.getByTestId("booking-status")).toHaveText("Closed");
    await expect(summary.getByLabel("Your page address")).toBeVisible();

    // No WhatsApp (flag off for this salon) and no «Share» (no address yet): only three tabs.
    const tabs = page.getByRole("tablist", { name: "Booking sections" }).getByRole("tab");
    await expect(tabs).toHaveText(["What can be booked", "Rules", "Presentation and notices"]);
    await expectOnlyPanel(page, "What can be booked");
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeVisible();
    await expect(page.getByLabel("Minimum notice (hours)")).toBeHidden();

    await openBookingTab(page, "rules");
    await expectOnlyPanel(page, "Rules");
    await expect(page.getByLabel("Minimum notice (hours)")).toBeVisible();
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeHidden();
    await expect(summary.getByLabel("Your page address")).toBeVisible(); // still there

    await openBookingTab(page, "presentation");
    await expectOnlyPanel(page, "Presentation and notices");
    await expect(page.getByLabel("Welcome message (optional)")).toBeVisible();

    // The arrow keys move between tabs (keyboard access).
    await page.getByTestId("booking-tab-presentation").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("booking-tab-rules")).toBeFocused();
  });

  test("C1: «Share» aparece cuando el salón ya tiene dirección y «WhatsApp» solo con el flag", async ({ page, request }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    await openScreen(page);
    await expect(page.getByTestId("booking-tab-share")).toHaveCount(0);
    await expect(page.getByTestId("booking-tab-whatsapp")).toBeVisible();

    await chooseWhatIsBookable(page);
    await saveSlug(page, uniqueSlug("pestanas"));
    const tabs = page.getByRole("tablist", { name: "Booking sections" }).getByRole("tab");
    await expect(tabs).toHaveText(["What can be booked", "Rules", "Presentation and notices", "WhatsApp", "Share"]);

    await openBookingTab(page, "share");
    await expectOnlyPanel(page, "Share");
    await expect(page.getByTestId("booking-share")).toBeVisible();
  });

  test("C2: un solo «Save changes» guarda lo que se reserva y las reglas a la vez", async ({ page }) => {
    await openScreen(page);
    await openBookingTab(page, "catalog");
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await page.getByTestId(`booking-pro-check-${salon.professionalId}`).check();
    await page.getByTestId(`booking-pro-all-${salon.professionalId}`).click();
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead (days)").fill("45");
    await page.getByLabel("Your page address").fill(uniqueSlug("unico"));

    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
    // Everything that was missing is there at once: the switch is enabled.
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);
    await expect(page.getByTestId("booking-accepting")).toBeEnabled();

    await page.reload();
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeChecked();
    await expect(page.getByTestId(`booking-pro-check-${salon.professionalId}`)).toBeChecked();
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("How many days ahead (days)")).toHaveValue("45");
  });

  test("C2: Enter en la dirección guarda con el mismo botón", async ({ page }) => {
    await openScreen(page);
    await page.getByLabel("Your page address").fill(uniqueSlug("enter"));
    await page.getByLabel("Your page address").press("Enter");
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  });

  test("C3: avisa que hay cambios sin guardar y «Discard» devuelve lo guardado en todas las pestañas", async ({
    page,
    request,
  }) => {
    await openScreen(page);
    await expect(page.getByTestId("booking-unsaved")).toHaveCount(0);
    await expect(page.getByTestId("booking-discard")).toBeDisabled();

    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead (days)").fill("90");
    await openBookingTab(page, "presentation");
    await page.getByLabel("Welcome message (optional)").fill("Texto sin guardar");
    await expect(page.getByTestId("booking-unsaved")).toContainText("You have unsaved changes");
    await expect(page.getByTestId("booking-discard")).toBeEnabled();

    await page.getByTestId("booking-discard").click();
    await expect(page.getByTestId("booking-unsaved")).toHaveCount(0);
    await expect(page.getByLabel("Welcome message (optional)")).toHaveValue("");
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("How many days ahead (days)")).toHaveValue("30");
    await openBookingTab(page, "catalog");
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).not.toBeChecked();

    // Nothing was sent to the server.
    const settings = (await (await getBookingSettingsApi(request, token)).json()) as { horizonDays: number };
    expect(settings.horizonDays).toBe(30);
  });

  test("C4: el error de un campo abre su pestaña y la marca", async ({ page }) => {
    await openScreen(page);
    await openBookingTab(page, "presentation");
    await page.getByLabel("Email for booking notices").fill("no-es-un-email");
    await openBookingTab(page, "catalog");

    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-tab-presentation")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/valid email\. Example: notices@mybusiness\.com/)).toBeVisible();
    await expect(page.getByTestId("booking-tab-presentation")).toContainText("has errors"); // read by screen readers
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
  });

  test("C4: si lo que se reserva no se puede guardar, la pantalla vuelve a esa pestaña y no guarda lo demás", async ({
    page,
    request,
  }) => {
    await openScreen(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await page.getByTestId(`booking-pro-check-${salon.professionalId}`).check(); // marked, with no service
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead (days)").fill("45");

    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-tab-catalog")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-catalog-error")).toContainText("at least one service");
    const settings = (await (await getBookingSettingsApi(request, token)).json()) as { horizonDays: number };
    expect(settings.horizonDays).toBe(30); // the rest was not saved behind the refusal
  });

  test("C5: en un celular las pestañas tienen su propio scroll y «Save changes» queda a mano", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await loginAsDemo(page);
    await page.goto("/app/settings/booking"); // on a phone «More» is also in the bottom bar: go straight to the screen
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    await openBookingTab(page, "rules");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // The bar stays on screen while the page scrolls, and nothing covers it (on a phone the bottom
    // navigation bar is fixed at the bottom: the save bar sits right above it).
    await page.getByTestId("booking-save-bar").scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 400);
    await expect(page.getByTestId("booking-save")).toBeInViewport();
    const covered = await page.getByTestId("booking-save").evaluate((button) => {
      const r = button.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !button.contains(top);
    });
    expect(covered).toBe(false);
    await page.getByLabel("How many days ahead (days)").fill("45");
    await page.getByTestId("booking-save").click(); // reachable with one tap
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  });

  // ── Criterio 15 y mobile ────────────────────────────────────────────────────────────────────

  test("AC15: sin el flag ONLINE_BOOKING la pestaña no existe", async ({ page, request }) => {
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, false);
    try {
      await loginAsDemo(page);
      await page.goto("/app/settings/business");
      await page.getByRole("button", { name: "More", exact: true }).click();
      await expect(page.getByRole("menuitem", { name: "Time off & closures" })).toBeVisible(); // the menu is open
      await expect(page.getByRole("menuitem", { name: "Online booking" })).toHaveCount(0);
    } finally {
      await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    }
  });

  test("RT-05: en un celular la pantalla no tiene scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
