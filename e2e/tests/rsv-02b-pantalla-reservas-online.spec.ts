import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { API_BASE, authHeaders, loginAsDemoApi, loginPlatformAdminApi, putProfessionalSchedules, seedCategoryServiceProfessional, setTenantFeatureFlag, type SeededSalon, putBusinessProfileApi } from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  getBookingSettingsApi,
  getPublicBooking,
  putBookingAddressApi,
  putBookingCatalogApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
} from "../fixtures/booking";
import { WHATSAPP_FLAG, createClientApi, enableWhatsAppFlags, restoreWhatsAppFlags, setConsentApi } from "../fixtures/whatsapp";
import { openBookingTab, openCatalogSection, openSettingsSection } from "../fixtures/ui";

// HU-RSV-02 · A2b: la pantalla Configuración → «Reservas online»
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Lo que garantiza el servidor está en rsv-02-configurar-reservas.spec.ts; acá, lo que ve y hace la administradora:
//  1  activación ............. el interruptor se habilita solo cuando está todo y abre la página pública
//  2  dirección y enlace ..... solo lectura para el salón (la fija la plataforma, RSV-02e), enlace copiable y abrible
//  3-4 qué se reserva ........ dos secciones (HU-87): servicios y profesionales (lista + detalle), «Todos», profesional sin horario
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
    await openSettingsSection(page, "Online booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
  }

  /**
   * HU-87: the demo salon is shared and collects services from other specs, so the seeded service's category can
   * be collapsed; searching by its name opens it (a search opens the groups that match).
   */
  async function showSalonService(page: Page) {
    await page.getByTestId("booking-services-search").fill(salon.serviceFullName);
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeVisible();
  }

  /** HU-87: turns a professional «can be chosen online» on and gives her every offered service (needs the services marked first). */
  async function markProfessionalDoingAll(page: Page, professionalId: number) {
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${professionalId}`, true);
    await page.getByTestId(`booking-pro-open-${professionalId}`).click();
    await page.getByTestId(`booking-pro-all-${professionalId}`).click();
  }

  /** Marks the seeded service, the seeded professional (doing it) and saves what is bookable. */
  async function chooseWhatIsBookable(page: Page) {
    await openBookingTab(page, "catalog");
    await openCatalogSection(page, "services");
    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await markProfessionalDoingAll(page, salon.professionalId);
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  }

  /** The address is the platform's: the Platform Admin assigns it, then the salon's screen shows it. */
  async function assignSlug(page: Page, request: APIRequestContext, slug: string) {
    const res = await putBookingAddressApi(request, await loginPlatformAdminApi(request), TENANT_ID, slug);
    expect(res.ok(), await res.text()).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId("booking-slug")).toContainText(slug);
  }

  // ── Criterios 1 y 13: activación y lo que falta ─────────────────────────────────────────────

  test("AC13: el interruptor está bloqueado y la pantalla dice qué falta, y se habilita al completarlo", async ({
    page,
    request,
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

    await assignSlug(page, request, uniqueSlug("pantalla"));
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);
    await expect(toggle).toBeEnabled();
  });

  test("AC1: «Aceptar reservas» abre la página pública del salón y apagarlo la cierra", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    const slug = uniqueSlug("abre");
    await assignSlug(page, request, slug);

    await setSwitch(page, "booking-accepting", true);
    await expect(page.getByTestId("booking-summary")).toHaveAttribute("data-view", "open");
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(true);

    // The public page, in the same browser, with no further login needed.
    await page.goto(`/r/${slug}`);
    await expect(page.getByTestId("public-booking-open")).toBeVisible();

    await page.goto("/app/settings/booking");
    await setSwitch(page, "booking-accepting", false);
    await expect(page.getByTestId("booking-accepting")).not.toBeChecked();
    await expect(page.getByTestId("booking-hint")).toHaveText("All set: turn it on and your clients can book from your link.");
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(false);
  });

  // ── Criterio 2: dirección y enlace ──────────────────────────────────────────────────────────

  test("AC2: sin dirección asignada la pantalla lo dice y no ofrece escribirla", async ({ page }) => {
    await openScreen(page);
    await expect(page.getByTestId("booking-slug-unset")).toContainText("Ask Flowbit to set it up");
    await expect(page.getByTestId("booking-slug")).toHaveCount(0);
    await expect(page.getByTestId("booking-copy")).toHaveCount(0);
    await expect(page.getByTestId("booking-open")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /page address/i })).toHaveCount(0);
  });

  test("AC2: la dirección se ve solo como texto, sin campo para editarla; el enlace se copia y se abre", async ({
    page,
    request,
  }) => {
    await openScreen(page);
    const slug = uniqueSlug("enlace");
    await assignSlug(page, request, slug);

    // Plain text: «host/r/» and the address, no input the administrator could type in.
    await expect(page.getByTestId("booking-slug")).toContainText(`/r/${slug}`);
    await expect(page.getByLabel("Your page address")).toHaveCount(0);
    await expect(page.getByTestId("booking-link-section").locator("input")).toHaveCount(0);
    // HU-97: while the page is closed the link is dimmed, with copy / open / share disabled; the platform note says who sets it.
    await expect(page.getByTestId("booking-done-SLUG")).toContainText("Address");
    await expect(page.getByTestId("booking-link-section")).toHaveAttribute("data-live", "false");
    await expect(page.getByTestId("booking-copy")).toBeDisabled();
    await expect(page.getByTestId("booking-open")).toHaveAttribute("aria-disabled", "true");

    // Once the page is open the link is copied and opened.
    await chooseWhatIsBookable(page);
    await setSwitch(page, "booking-accepting", true);
    await expect(page.getByTestId("booking-summary")).toHaveAttribute("data-view", "open");
    await expect(page.getByTestId("booking-summary")).toContainText("Flowbit sets your page address");
    await page.getByTestId("booking-copy").click();
    await expect(page.getByTestId("booking-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/r/${slug}$`));
    await expect(page.getByTestId("booking-open")).toHaveAttribute("href", new RegExp(`/r/${slug}$`));
  });

  // ── Criterios 3 y 4: qué se reserva ─────────────────────────────────────────────────────────

  test("AC3+4: se marcan servicios y profesionales, «All» asigna todos los servicios y queda guardado", async ({
    page,
  }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);

    await page.reload();
    await showSalonService(page);
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeChecked();
    await openCatalogSection(page, "professionals");
    await expect(page.getByTestId(`booking-pro-check-${salon.professionalId}`)).toBeChecked();
    await expect(page.getByTestId(`booking-pro-count-${salon.professionalId}`)).toHaveText("Does 1 of 1 services");
    await page.getByTestId(`booking-pro-open-${salon.professionalId}`).click();
    await expect(page.getByTestId(`booking-pro-service-${salon.professionalId}-${salon.serviceId}`)).toBeChecked();
  });

  test("AC4: sin servicio la profesional no se puede ofrecer, y avisa la que no tiene horario", async ({
    page,
    request,
  }) => {
    const noHours = await seedCategoryServiceProfessional(request, token); // no working hours loaded
    await openScreen(page);
    await openCatalogSection(page, "professionals");
    await expect(page.getByTestId(`booking-pro-no-schedule-${noHours.professionalId}`)).toBeVisible();
    await openCatalogSection(page, "services");

    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${salon.professionalId}`, true); // marked, but with no service
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-catalog-error")).toContainText("at least one service");
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
  });

  test("AC4: desmarcar un servicio lo quita de lo que hace la profesional", async ({ page }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    await openCatalogSection(page, "services");
    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).uncheck();
    await page.getByTestId("booking-save").click();
    // She was left with no service, so the server refuses until she is unmarked too.
    await expect(page.getByTestId("booking-catalog-error")).toContainText("at least one service");
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${salon.professionalId}`, false);
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  });

  // ── Criterios 5 a 10 ────────────────────────────────────────────────────────────────────────

  test("AC5-10: las reglas, la aprobación, la cancelación y los avisos se guardan y se ven al volver", async ({
    page,
  }) => {
    await openScreen(page);
    await openBookingTab(page, "rules");
    await page.getByLabel("Minimum notice", { exact: true }).fill("6");
    await page.getByLabel("How many days ahead", { exact: true }).fill("60");
    await page.locator("label", { has: page.getByTestId("booking-step-minutes-15") }).click();
    await page.getByLabel("Future appointments per phone", { exact: true }).fill("5");
    await setSwitch(page, "booking-any-professional", true);
    await setSwitch(page, "booking-approval-auto", true);
    await page.getByLabel("Time limit to cancel or reschedule", { exact: true }).fill("24");
    await page.getByLabel("Cancellation policy (optional)").fill("Avisá con un día de anticipación.");
    await openBookingTab(page, "presentation");
    await page.getByLabel("Welcome message (optional)").fill("¡Bienvenida!");
    await setSwitch(page, "booking-show-phone", true);
    await page.getByLabel("Email for booking notices").fill("avisos@salon.test");
    await page.getByTestId("booking-save").click(); // one save for the changes of every tab
    await expect(page.getByTestId("booking-saved")).toBeVisible();

    await page.reload();
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("Minimum notice", { exact: true })).toHaveValue("6");
    await expect(page.getByLabel("How many days ahead", { exact: true })).toHaveValue("60");
    await expect(page.getByTestId("booking-step-minutes-15")).toBeChecked();
    await expect(page.getByLabel("Future appointments per phone", { exact: true })).toHaveValue("5");
    await expect(page.getByTestId("booking-any-professional")).toBeChecked();
    await expect(page.getByTestId("booking-approval-auto")).toBeChecked();
    await expect(page.getByLabel("Time limit to cancel or reschedule", { exact: true })).toHaveValue("24");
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
    await expect(page.getByLabel("Time to answer", { exact: true })).toHaveValue("4");
    await setSwitch(page, "booking-approval-auto", true);
    await expect(page.getByLabel("Time to answer", { exact: true })).toHaveCount(0);
  });

  test("AC6+8+10: los valores fuera de rango se explican con su límite y un ejemplo", async ({ page }) => {
    await openScreen(page);
    await openBookingTab(page, "presentation");
    await page.getByLabel("Email for booking notices").fill("no-es-un-email");
    await openBookingTab(page, "rules");
    await page.getByLabel("Minimum notice", { exact: true }).fill("999");
    await page.getByLabel("How many days ahead", { exact: true }).fill("0");
    await page.getByLabel("Time limit to cancel or reschedule", { exact: true }).fill("-5");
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
      await putBusinessProfileApi(request, { ...profile, phone: null });
      await openScreen(page);
      await openBookingTab(page, "whatsapp");
      await expect(page.getByTestId("booking-wa-showSalonPhone")).toBeDisabled();
      await expect(page.getByText(/Enter the phone in Settings/)).toBeVisible();

      await putBusinessProfileApi(request, { ...profile, phone: "0981 123 456" });
      await page.reload();
      await openBookingTab(page, "whatsapp");
      await expect(page.getByTestId("booking-wa-showSalonPhone")).toBeEnabled();
    } finally {
      await putBusinessProfileApi(request, original);
    }
  });

  // ── RSV-02c: resumen fijo, pestañas y guardado único ────────────────────────────────────────

  /** The panel of the selected tab is the only one visible. */
  async function expectOnlyPanel(page: Page, name: string) {
    await expect(page.getByRole("tabpanel", { name })).toBeVisible();
    // HU-87: «What can be booked» holds its own inner tabs («Services» / «Professionals»): count the outer panels only.
    await expect(page.locator('[role="tabpanel"]:not([hidden]):not([role="tabpanel"] [role="tabpanel"])')).toHaveCount(1);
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
    await expect(summary.getByTestId("booking-accepting")).not.toBeChecked();
    await expect(summary.getByTestId("booking-link-section")).toBeVisible();

    // No WhatsApp (flag off for this salon) and no «Share» (no address yet): only three tabs.
    const tabs = page.getByRole("tablist", { name: "Booking sections" }).getByRole("tab");
    await expect(tabs).toHaveText(["What can be booked", "Rules", "Presentation and notices"]);
    await expectOnlyPanel(page, "What can be booked");
    await showSalonService(page);
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeVisible();
    await expect(page.getByLabel("Minimum notice", { exact: true })).toBeHidden();

    await openBookingTab(page, "rules");
    await expectOnlyPanel(page, "Rules");
    await expect(page.getByLabel("Minimum notice", { exact: true })).toBeVisible();
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeHidden();
    await expect(summary.getByTestId("booking-link-section")).toBeVisible(); // still there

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
    await assignSlug(page, request, uniqueSlug("pestanas"));
    const tabs = page.getByRole("tablist", { name: "Booking sections" }).getByRole("tab");
    await expect(tabs).toHaveText(["What can be booked", "Rules", "Presentation and notices", "WhatsApp", "Share"]);

    await openBookingTab(page, "share");
    await expectOnlyPanel(page, "Share");
    await expect(page.getByTestId("booking-share")).toBeVisible();
  });

  test("C2: un solo «Save changes» guarda lo que se reserva y las reglas a la vez", async ({ page, request }) => {
    await openScreen(page);
    await assignSlug(page, request, uniqueSlug("unico")); // the platform's job; the rest is the salon's
    await openBookingTab(page, "catalog");
    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await markProfessionalDoingAll(page, salon.professionalId);
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead", { exact: true }).fill("45");

    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
    // Everything that was missing is there at once: the switch is enabled.
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);
    await expect(page.getByTestId("booking-accepting")).toBeEnabled();

    await page.reload();
    await showSalonService(page);
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeChecked();
    await openCatalogSection(page, "professionals");
    await expect(page.getByTestId(`booking-pro-check-${salon.professionalId}`)).toBeChecked();
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("How many days ahead", { exact: true })).toHaveValue("45");
  });

  test("C3: avisa que hay cambios sin guardar y «Discard» devuelve lo guardado en todas las pestañas", async ({
    page,
    request,
  }) => {
    await openScreen(page);
    await expect(page.getByTestId("booking-unsaved")).toHaveCount(0);
    await expect(page.getByTestId("booking-discard")).toBeDisabled();

    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead", { exact: true }).fill("90");
    await openBookingTab(page, "presentation");
    await page.getByLabel("Welcome message (optional)").fill("Texto sin guardar");
    await expect(page.getByTestId("booking-unsaved")).toContainText("You have unsaved changes");
    await expect(page.getByTestId("booking-discard")).toBeEnabled();

    await page.getByTestId("booking-discard").click();
    await expect(page.getByTestId("booking-unsaved")).toHaveCount(0);
    await expect(page.getByLabel("Welcome message (optional)")).toHaveValue("");
    await openBookingTab(page, "rules");
    await expect(page.getByLabel("How many days ahead", { exact: true })).toHaveValue("30");
    await openBookingTab(page, "catalog");
    await showSalonService(page);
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
    await showSalonService(page);
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${salon.professionalId}`, true); // marked, with no service
    await openBookingTab(page, "rules");
    await page.getByLabel("How many days ahead", { exact: true }).fill("45");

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
    await page.getByLabel("How many days ahead", { exact: true }).fill("45");
    await page.getByTestId("booking-save").click(); // reachable with one tap
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  });

  // ── Criterio 15 y mobile ────────────────────────────────────────────────────────────────────

  test("AC15: sin el flag ONLINE_BOOKING la pestaña no existe", async ({ page, request }) => {
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, false);
    try {
      await loginAsDemo(page);
      await page.goto("/app/settings/business");
      const settingsNav = page.getByRole("navigation", { name: "Settings" });
      await expect(settingsNav.getByRole("link", { name: "Time off & closures" })).toBeVisible(); // the list is loaded
      await expect(settingsNav.getByRole("link", { name: "Online booking" })).toHaveCount(0);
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
