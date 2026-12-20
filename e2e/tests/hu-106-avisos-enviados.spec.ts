import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  apiPutJson,
  createAppointmentApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { createProfessionalWithLogin } from "../fixtures/booking";
import {
  listNotices,
  listNoticesRaw,
  runNoticeRetention,
  seedEmailNotice,
} from "../fixtures/notices";
import {
  CONFIRMED_LINK,
  CONFIRMED_VARS,
  createClientApi,
  enableWhatsAppFlags,
  enqueueMessage,
  farFutureStart,
  hoursBefore,
  resetFake,
  restoreCatalog,
  restoreWhatsAppFlags,
  runReminders,
  setConsentApi,
  uniqueRecipient,
  waitForFinalStatus,
} from "../fixtures/whatsapp";

// HU-106 · Avisos enviados: el log de lo que se le avisó a las clientas por WhatsApp y por email
// requirements/user_stories/HU-106-avisos-enviados-log.md
//
// Cobertura por criterio:
//  AC1 solo el administrador del salón ve la sección y la API
//  AC2 una sola lista, la más nueva primero, con WhatsApp y email (cliente, destino, motivo, estado)
//  AC3 los avisos reales quedan registrados: un recordatorio por email sin canal queda «No enviado»
//  AC4 filtros: canal, solo problemas, búsqueda y fechas
//  AC5 los problemas explican el motivo
//  AC6 historial de 3 meses: lo más viejo no se ve y el trabajo de retención lo borra
//  AC7 móvil (sin desplazamiento horizontal) y tema oscuro
//
// Los datos de la demo se comparten con otros specs: cada test usa una clienta con nombre único y
// filtra por ese nombre.

test.describe.configure({ mode: "serial" });

const settingsNav = (page: Page) => page.getByRole("navigation", { name: "Settings" });
let n = 0;
const unique = (label: string) => `E2E HU106 ${label} ${Date.now()}${++n}`;

test.describe("HU-106 · Avisos enviados", () => {
  let token: string;

  test.beforeAll(async ({ request }) => {
    await enableWhatsAppFlags(request);
    token = await loginAsDemoApi(request);
    await restoreCatalog(request);
    await resetFake(request, token);
  });

  test.afterAll(async ({ request }) => {
    await resetFake(request, token);
    await restoreWhatsAppFlags(request);
  });

  /**
   * A client with an email and a phone, named uniquely so the screen can be filtered on it.
   * `beforeContact` runs while she still has no contact: HU-110 confirms a turno the salon books, so
   * a turno that must not carry that confirmation is booked there.
   */
  async function clientWithEmail(
    request: APIRequestContext,
    label: string,
    whatsappConsent = false,
    beforeContact?: (clientId: number) => Promise<void>,
  ) {
    const to = uniqueRecipient();
    const fullName = unique(label);
    const client = await createClientApi(request, token, fullName, null);
    await beforeContact?.(client.id);
    await apiPutJson(request, token, `/api/clients/${client.id}`, {
      fullName,
      phone: to.phoneForm,
      email: to.email,
      ruc: null,
    });
    if (whatsappConsent) {
      expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    }
    return { id: client.id, fullName, to };
  }

  async function whatsappNotice(request: APIRequestContext, clientId: number, to: string) {
    const res = await enqueueMessage(request, token, {
      template: "pelu_turno_confirmado",
      to,
      variables: CONFIRMED_VARS,
      buttons: [CONFIRMED_LINK],
      dedupKey: `hu106-${Date.now()}-${++n}`,
      clientId,
      purpose: "BOOKING",
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const { id } = (await res.json()) as { id: number };
    const row = await waitForFinalStatus(request, token, id);
    expect(row.status, row.errorCode).toBe("SENT");
  }

  async function openNotices(page: Page) {
    await page.goto("/app/settings/notices");
    await expect(page.getByTestId("notices-settings-page")).toBeVisible();
  }

  async function searchFor(page: Page, text: string) {
    await page.getByLabel("Search notices").fill(text);
    await page.getByTestId("notices-search").click();
  }

  const rows = (page: Page) => page.getByTestId("notice-row");
  /** The backend stores client names in capitals: compare without caring about the case. */
  const sameName = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

  // ── AC1 ─────────────────────────────────────────────────────────────────────────────────────

  test("AC1: el administrador del salón ve «Sent notices» en Configuración y abre el log", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings");
    await settingsNav(page).getByRole("link", { name: "Sent notices" }).click();
    await expect(page).toHaveURL(/\/app\/settings\/notices$/);
    await expect(page.getByTestId("notices-settings-page")).toBeVisible();
    await expect(page.getByTestId("notices-retention-note")).toContainText("last 3 months");
  });

  test("AC1: una profesional (no administradora) no puede leer los avisos de la API", async ({ request }) => {
    const pro = await createProfessionalWithLogin(
      request,
      token,
      "Prof Avisos",
      `prof-hu106-${Date.now()}@example.com`,
    );
    const res = await listNoticesRaw(request, pro.token);
    expect(res.status()).toBe(403);
    expect((await listNoticesRaw(request, token)).status()).toBe(200);
  });

  // ── AC2 y AC5 ───────────────────────────────────────────────────────────────────────────────

  test("AC2+AC5: WhatsApp y email en una sola lista, el más nuevo primero, con cliente, destino, motivo y estado", async ({
    page,
    request,
  }) => {
    const c = await clientWithEmail(request, "mezcla", true);
    await seedEmailNotice(request, token, {
      purpose: "INVOICE",
      recipient: c.to.email,
      subject: "Tu factura electrónica",
      status: "FAILED",
      errorCode: "EMAIL_SEND_FAILED",
      clientId: c.id,
    });
    await whatsappNotice(request, c.id, c.to.phoneForm);

    await loginAsDemo(page);
    await openNotices(page);
    await searchFor(page, c.fullName);

    await expect(rows(page)).toHaveCount(2);
    // WhatsApp was queued after the email → it comes first.
    await expect(rows(page).nth(0)).toHaveAttribute("data-channel", "WHATSAPP");
    await expect(rows(page).nth(1)).toHaveAttribute("data-channel", "EMAIL");

    const wa = rows(page).nth(0);
    await expect(wa.getByTestId("notice-row-title")).toContainText("Online booking");
    await expect(wa.getByTestId("notice-row-client")).toHaveText(sameName(c.fullName));
    await expect(wa.getByTestId("notice-row-status")).toHaveText(/Sent|Delivered|Read/);

    const mail = rows(page).nth(1);
    await expect(mail.getByTestId("notice-row-title")).toContainText("Invoice");
    await expect(mail.getByTestId("notice-row-client")).toHaveText(sameName(c.fullName));
    await expect(mail.getByTestId("notice-row-recipient")).toHaveText(c.to.email);
    await expect(mail.getByTestId("notice-row-subject")).toHaveText("Tu factura electrónica");
    // AC5: a failure says why, in plain words (never the raw code).
    await expect(mail.getByTestId("notice-row-status")).toHaveText("Could not be sent");
    await expect(mail.getByTestId("notice-row-error")).toHaveText(
      "Reason: the email provider rejected the send",
    );
  });

  // ── AC3 ─────────────────────────────────────────────────────────────────────────────────────

  test("AC3: un recordatorio por email (sin WhatsApp) queda registrado; con el email apagado figura «No enviado»", async ({
    page,
    request,
  }) => {
    const seed = await seedCategoryServiceProfessional(request, token);
    const start = farFutureStart(15);
    let appt!: { id: number };
    const c = await clientWithEmail(request, "recordatorio", false, async (clientId) => {
      appt = await createAppointmentApi(request, token, {
        clientId,
        professionalId: seed.professionalId,
        serviceId: seed.serviceId,
        startAt: start.toISOString(),
      });
    });

    // No WhatsApp consent → the reminder goes by email (the e2e backend has real delivery off).
    await runReminders(request, token, hoursBefore(start, 6));

    const api = await listNotices(request, token, `?q=${encodeURIComponent(c.fullName)}`);
    expect(api.content).toHaveLength(1);
    expect(api.content[0]).toMatchObject({
      channel: "EMAIL",
      purpose: "REMINDER",
      recipient: c.to.email,
      appointmentId: appt.id,
      status: "NOT_SENT",
    });
    expect(api.content[0].clientName).toMatch(sameName(c.fullName));

    await loginAsDemo(page);
    await openNotices(page);
    await searchFor(page, c.fullName);
    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row.getByTestId("notice-row-title")).toContainText("Appointment reminder");
    await expect(row.getByTestId("notice-row-turno")).toContainText("Appointment on");
    await expect(row.getByTestId("notice-row-status")).toHaveText("Not sent (email off)");

    // A second run of the job does not remind (nor log) twice.
    await runReminders(request, token, hoursBefore(start, 6));
    expect((await listNotices(request, token, `?q=${encodeURIComponent(c.fullName)}`)).content).toHaveLength(1);
  });

  // ── AC4 ─────────────────────────────────────────────────────────────────────────────────────

  test("AC4: filtros por canal, solo problemas, búsqueda y fechas", async ({ page, request }) => {
    const c = await clientWithEmail(request, "filtros", true);
    await seedEmailNotice(request, token, { recipient: c.to.email, status: "SENT", clientId: c.id });
    await seedEmailNotice(request, token, {
      recipient: c.to.email,
      status: "FAILED",
      errorCode: "EMAIL_SEND_FAILED",
      clientId: c.id,
    });
    await seedEmailNotice(request, token, { recipient: c.to.email, status: "NOT_SENT", clientId: c.id });
    await whatsappNotice(request, c.id, c.to.phoneForm);

    await loginAsDemo(page);
    await openNotices(page);
    await searchFor(page, c.fullName);
    await expect(rows(page)).toHaveCount(4);

    await page.getByTestId("notices-channel-EMAIL").click();
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).first()).toHaveAttribute("data-channel", "EMAIL");

    await page.getByTestId("notices-channel-WHATSAPP").click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute("data-channel", "WHATSAPP");

    await page.getByTestId("notices-channel-all").click();
    await expect(page.getByTestId("notices-channel-all")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("notices-problems").click();
    await expect(rows(page)).toHaveCount(2); // FAILED + NOT_SENT
    for (const status of await rows(page).getByTestId("notice-row-status").allTextContents()) {
      expect(["Could not be sent", "Not sent (email off)"]).toContain(status);
    }

    // Search narrows by the client's email too, and a stranger finds nothing.
    await page.getByTestId("notices-problems").click();
    await searchFor(page, c.to.email);
    await expect(rows(page)).toHaveCount(3);
    await searchFor(page, `nadie-${Date.now()}`);
    await expect(page.getByTestId("notices-empty")).toBeVisible();

    // Dates: from tomorrow on there is nothing yet; today's range shows them again.
    await searchFor(page, c.fullName);
    await page.getByTestId("notices-filters-toggle").click();
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000);
    await page.getByLabel("From", { exact: true }).fill(ymd(tomorrow));
    await page.getByTestId("notices-search").click();
    await expect(page.getByTestId("notices-empty")).toBeVisible();

    await page.getByLabel("From", { exact: true }).fill(ymd(new Date(Date.now() - 86_400_000)));
    await page.getByLabel("To", { exact: true }).fill(ymd(tomorrow));
    await page.getByTestId("notices-search").click();
    await expect(rows(page)).toHaveCount(4);

    // An inverted range is explained, with an example, and not sent.
    await page.getByLabel("From", { exact: true }).fill(ymd(tomorrow));
    await page.getByLabel("To", { exact: true }).fill(ymd(new Date(Date.now() - 86_400_000)));
    await page.getByTestId("notices-search").click();
    await expect(page.getByRole("alert").filter({ hasText: "The from date must be on or before the to date" })).toBeVisible();

    await page.getByTestId("notices-clear").click();
    await expect(page.getByLabel("Search notices")).toHaveValue("");
  });

  // ── AC6 ─────────────────────────────────────────────────────────────────────────────────────

  test("AC6: solo los últimos 3 meses; lo más viejo no se ve y el trabajo de retención lo borra", async ({
    page,
    request,
  }) => {
    const c = await clientWithEmail(request, "historial");
    const recent = await seedEmailNotice(request, token, {
      recipient: c.to.email,
      subject: "Reciente",
      status: "SENT",
      clientId: c.id,
      ageDays: 89,
    });
    await seedEmailNotice(request, token, {
      recipient: c.to.email,
      subject: "Vieja",
      status: "SENT",
      clientId: c.id,
      ageDays: 92,
    });
    const q = `?q=${encodeURIComponent(c.fullName)}`;

    const before = await listNotices(request, token, q);
    expect(before.content.map((r) => r.subject)).toEqual(["Reciente"]);
    // Even asking explicitly for a date older than the ceiling does not bring it back.
    const old = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
    const asked = await listNotices(request, token, `${q}&from=${old}`);
    expect(asked.content.map((r) => r.subject)).toEqual(["Reciente"]);

    await runNoticeRetention(request, token);
    const after = await listNotices(request, token, q);
    expect(after.content.map((r) => r.id)).toEqual([`EM-${recent}`]);

    await loginAsDemo(page);
    await openNotices(page);
    await searchFor(page, c.fullName);
    // By default the screen looks at the last month: an 89-day-old notice is not there yet…
    await expect(page.getByTestId("notices-empty")).toBeVisible();
    await expect(page.getByTestId("notices-retention-note")).toBeVisible();

    // …but it is one pick away: the earliest date the picker offers is the retention ceiling.
    await page.getByTestId("notices-filters-toggle").click();
    const from = page.getByLabel("From", { exact: true });
    const min = (await from.getAttribute("min"))!;
    const days = (Date.now() - new Date(`${min}T00:00:00Z`).getTime()) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(88);
    expect(days).toBeLessThanOrEqual(92);
    await from.fill(min);
    await page.getByTestId("notices-search").click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().getByTestId("notice-row-subject")).toHaveText("Reciente");
  });

  // ── AC7 ─────────────────────────────────────────────────────────────────────────────────────

  test("AC7: en el móvil no hay desplazamiento horizontal y en tema oscuro se lee", async ({ page, request }) => {
    const c = await clientWithEmail(request, "movil");
    await seedEmailNotice(request, token, {
      purpose: "INVOICE_CANCELLATION",
      recipient: `una-direccion-de-correo-muy-larga-${Date.now()}@dominio-de-ejemplo-largo.com.py`,
      subject: "Anulación de tu factura electrónica número 001-001-0000123 del mes pasado",
      status: "FAILED",
      errorCode: "EMAIL_SEND_FAILED",
      clientId: c.id,
    });
    await seedEmailNotice(request, token, { recipient: c.to.email, status: "NOT_SENT", clientId: c.id });

    await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await loginAsDemo(page);
    await openNotices(page);
    await searchFor(page, c.fullName);
    await expect(rows(page)).toHaveCount(2);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator("html")).toHaveClass(/dark/);
    for (const id of ["notices-search", "notices-problems", "notices-channel-EMAIL"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(43);
    }
  });
});
