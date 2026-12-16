import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  calendarVisibleWeekSlotIso,
  createAppointmentApi,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  loginPlatformAdminApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsPlatformAdmin, PLATFORM_ADMIN_EMAIL } from "../fixtures/auth";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniquePhone,
  uniqueSlug,
} from "../fixtures/booking";
import { issueInvoice, voidInvoice } from "../fixtures/commissions";
import {
  getQuotasApi,
  putQuotaDefaults,
  putSalonQuota,
  quotaAlerts,
  resetQuotas,
  salonQuota,
} from "../fixtures/quotas";
import {
  createClientApi,
  enableWhatsAppFlags,
  resetFake,
  restoreWhatsAppFlags,
  sendBookingNotice,
  sentEmails,
  sentMessages,
  setConsentApi,
  setManageLinks,
  uniqueRecipient,
  waitForFinalStatus,
} from "../fixtures/whatsapp";

// Cupos mensuales por salón · WhatsApp (500 al mes, corta y pasa al email) y facturas (solo alerta)
// Plataforma → Cupos mensuales (/platform/quotas)
//
// Cobertura:
//  1 WhatsApp ............. al llegar al cupo del mes se bloquea el envío, el aviso pasa solo al email, el código ofrece email y se alerta
//                           (con email a las administradoras de la plataforma); subir el cupo lo vuelve a habilitar
//  2 un salón no afecta a otro, el cupo propio del salón gana al por defecto y 0 = sin cupo
//  3 facturas ............. superar el cupo NUNCA corta la emisión: se emite igual y se alerta a la plataforma; las anuladas cuentan
//  4 pantalla ............. el consumo del mes por salón frente a su cupo, el cupo por defecto, el cupo propio (vacío = por defecto),
//                           las alertas abiertas y su descarte; valores inválidos: la regla y un ejemplo en rojo, sin llamar a la API
//  seguridad .............. solo la administradora de la plataforma; límites inválidos: 400 INVALID_LIMIT; salón inexistente: 404
//  móvil .................. sin desplazamiento horizontal de la página

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("Cupos mensuales por salón", () => {
  let token: string;
  let platformToken: string;
  let slug: string;

  const open = async (page: Page) => {
    await loginAsPlatformAdmin(page);
    await page.goto("/platform/quotas");
    await expect(page.getByTestId("platform-quotas")).toBeVisible({ timeout: 15_000 });
  };

  /** A client with a phone, an email and the WhatsApp consent, with a turno about 3 days out. */
  async function clientWithTurno(request: APIRequestContext) {
    const to = uniqueRecipient();
    const seed = await seedCategoryServiceProfessional(request, token);
    const client = await createClientApi(request, token, `E2E Cupo ${Date.now()}`, to.phoneForm);
    await request.put(`${API_BASE}/api/clients/${client.id}`, {
      headers: authHeaders(token),
      data: { fullName: client.fullName, phone: to.phoneForm, email: to.email, ruc: null },
    });
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    const appt = await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      startAt: calendarVisibleWeekSlotIso(11, 0),
    });
    return { to, appointmentId: appt.id };
  }

  const notice = (request: APIRequestContext, appointmentId: number) =>
    sendBookingNotice(request, token, { appointmentId, event: "CONFIRMED", mode: "CLIENT", linkSuffix: "bella/turno/tok123" });
  const emailsTo = async (request: APIRequestContext, to: string) =>
    (await sentEmails(request, token)).filter((e) => e.to === to);
  const whatsappUsed = async (request: APIRequestContext) => (await salonQuota(request, platformToken, TENANT_ID)).whatsappUsed;
  const invoicesUsed = async (request: APIRequestContext) => (await salonQuota(request, platformToken, TENANT_ID)).invoicesUsed;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    platformToken = await loginPlatformAdminApi(request);
    await resetBookingSettings(request, token);
    await setManageLinks(request, token, true);
    await ensureValidSifenIssuerProfile(request, token);
    const salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    expect(
      (
        await putBookingCatalogApi(request, token, {
          serviceIds: [salon.serviceId],
          professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
        })
      ).ok(),
    ).toBeTruthy();
    slug = uniqueSlug("cupo");
    expect(
      (
        await putBookingSettingsApi(request, token, {
          slug,
          minNoticeHours: 0,
          horizonDays: 30,
          allowAnyProfessional: false,
          requireApproval: false,
          acceptingBookings: true,
        })
      ).ok(),
    ).toBeTruthy();
  });

  test.beforeEach(async ({ request }) => {
    await resetQuotas(request, platformToken, TENANT_ID);
    await resetFake(request, token);
  });

  test.afterAll(async ({ request }) => {
    await resetQuotas(request, platformToken, TENANT_ID);
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  // ── 1 · WhatsApp: corta y pasa al email ────────────────────────────────────────────────────

  test("WhatsApp: al llegar al cupo del mes el aviso pasa solo al email, el código ofrece email y se alerta a la plataforma", async ({ request }) => {
    const base = await whatsappUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, base + 2, null)).ok()).toBeTruthy();

    // The two messages left in the quota still go over WhatsApp.
    for (let i = 0; i < 2; i++) {
      const w = await clientWithTurno(request);
      const out = await notice(request, w.appointmentId);
      expect((await waitForFinalStatus(request, token, out.messageId as number)).status).toBe("SENT");
    }
    await expect.poll(() => whatsappUsed(request), { timeout: 15_000 }).toBe(base + 2);
    await expect.poll(async () => (await quotaAlerts(request, platformToken, "QUOTA_WHATSAPP_REACHED")).length).toBe(1);

    // The next one is not sent over WhatsApp: it falls back to email on its own.
    const w = await clientWithTurno(request);
    const out = await notice(request, w.appointmentId);
    const row = await waitForFinalStatus(request, token, out.messageId as number);
    expect(row.status).toBe("FAILED");
    expect(row.errorCode).toBe("MONTHLY_CAP_REACHED");
    await expect.poll(async () => (await emailsTo(request, w.to.email)).length, { timeout: 15_000 }).toBe(1);
    expect((await sentMessages(request, token)).filter((m) => m.to === w.to.phoneE164)).toHaveLength(0);
    expect(await whatsappUsed(request)).toBe(base + 2); // nothing more was counted

    // The verification code does not go over WhatsApp either: the page offers email.
    const code = await requestOtp(request, slug, { phone: uniquePhone() });
    expect(code.status()).toBe(409);
    expect(await code.json()).toEqual({ error: "OTP_CHANNEL_UNAVAILABLE" });

    // One open alert for the salon and month, and the platform owners are emailed once.
    const alerts = await quotaAlerts(request, platformToken, "QUOTA_WHATSAPP_REACHED");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail ?? "").toContain("cupo de WhatsApp");
    await expect
      .poll(
        async () =>
          (await emailsTo(request, PLATFORM_ADMIN_EMAIL)).filter((e) => e.subject.includes("QUOTA_WHATSAPP_REACHED")).length,
        { timeout: 15_000 },
      )
      .toBe(1);
  });

  test("WhatsApp: al subir el cupo el salón vuelve a enviar por WhatsApp, y con 0 no hay cupo", async ({ request }) => {
    const base = await whatsappUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, Math.max(base, 1), null)).ok()).toBeTruthy();
    const blocked = await clientWithTurno(request);
    const out1 = await notice(request, blocked.appointmentId);
    expect((await waitForFinalStatus(request, token, out1.messageId as number)).errorCode).toBe("MONTHLY_CAP_REACHED");

    expect((await putSalonQuota(request, platformToken, TENANT_ID, base + 50, null)).ok()).toBeTruthy();
    const again = await clientWithTurno(request);
    const out2 = await notice(request, again.appointmentId);
    expect((await waitForFinalStatus(request, token, out2.messageId as number)).status).toBe("SENT");

    expect((await putSalonQuota(request, platformToken, TENANT_ID, 0, null)).ok()).toBeTruthy(); // 0 = no quota
    const free = await clientWithTurno(request);
    const out3 = await notice(request, free.appointmentId);
    expect((await waitForFinalStatus(request, token, out3.messageId as number)).status).toBe("SENT");
  });

  test("WhatsApp: el cupo propio del salón gana al por defecto, y quitarlo vuelve al por defecto", async ({ request }) => {
    const base = await whatsappUsed(request);
    expect(
      (await putQuotaDefaults(request, platformToken, { whatsappMonthlyPerSalon: Math.max(base, 1), invoicesMonthlyPerSalon: 0, warnPercent: 80 })).ok(),
    ).toBeTruthy();
    const w = await clientWithTurno(request);
    const out = await notice(request, w.appointmentId);
    expect((await waitForFinalStatus(request, token, out.messageId as number)).errorCode).toBe("MONTHLY_CAP_REACHED");

    expect((await putSalonQuota(request, platformToken, TENANT_ID, base + 50, null)).ok()).toBeTruthy();
    const row = await salonQuota(request, platformToken, TENANT_ID);
    expect(row.whatsappLimit).toBe(base + 50);
    expect(row.whatsappOverride).toBe(base + 50);
    const w2 = await clientWithTurno(request);
    const out2 = await notice(request, w2.appointmentId);
    expect((await waitForFinalStatus(request, token, out2.messageId as number)).status).toBe("SENT");

    expect((await putSalonQuota(request, platformToken, TENANT_ID, null, null)).ok()).toBeTruthy();
    const back = await salonQuota(request, platformToken, TENANT_ID);
    expect(back.whatsappOverride).toBeNull();
    expect(back.whatsappLimit).toBe(Math.max(base, 1));
  });

  // ── 3 · facturas: solo alerta, nunca corta ─────────────────────────────────────────────────

  test("Facturas: superar el cupo no corta la emisión, alerta a la plataforma y las anuladas cuentan", async ({ request }) => {
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const line = [{ serviceId: seed.serviceId, name: "Corte cupo e2e", price: 50_000 }];

    const base = await invoicesUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, null, base + 2)).ok()).toBeTruthy();

    const first = await issueInvoice(request, token, line); // 1 of 2: nothing to say yet… or a heads-up
    expect(await invoicesUsed(request)).toBe(base + 1);
    expect(await quotaAlerts(request, platformToken, "QUOTA_INVOICES_EXCEEDED")).toHaveLength(0);

    await issueInvoice(request, token, line); // 2 of 2: at the quota, still not exceeded
    expect(await quotaAlerts(request, platformToken, "QUOTA_INVOICES_EXCEEDED")).toHaveLength(0);
    expect((await quotaAlerts(request, platformToken, "QUOTA_INVOICES_WARN")).length).toBeGreaterThanOrEqual(1);

    // Voiding does not give the invoice back to the quota…
    await voidInvoice(request, token, first.id);
    expect(await invoicesUsed(request)).toBe(base + 2);

    // …and the one over the quota is issued all the same, with the alert for the platform owners.
    const over = await issueInvoice(request, token, line);
    expect(over.id).toBeGreaterThan(0);
    expect(await invoicesUsed(request)).toBe(base + 3);
    const alerts = await quotaAlerts(request, platformToken, "QUOTA_INVOICES_EXCEEDED");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail ?? "").toContain("superó su cupo de facturas");
    expect(alerts[0].detail ?? "").toContain("las anuladas cuentan");

    // And keeps issuing: one alert per salon and month, never a refusal.
    await issueInvoice(request, token, line);
    expect(await quotaAlerts(request, platformToken, "QUOTA_INVOICES_EXCEEDED")).toHaveLength(1);
    expect(await invoicesUsed(request)).toBe(base + 4);
  });

  test("Facturas: la plataforma recibe el email de la alerta y con 0 no hay cupo", async ({ request }) => {
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const line = [{ serviceId: seed.serviceId, name: "Corte cupo e2e", price: 50_000 }];

    expect((await putSalonQuota(request, platformToken, TENANT_ID, null, 0)).ok()).toBeTruthy(); // 0 = no quota
    await issueInvoice(request, token, line);
    expect(await quotaAlerts(request, platformToken)).toHaveLength(0);

    const base = await invoicesUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, null, base)).ok()).toBeTruthy();
    await issueInvoice(request, token, line); // base + 1 > base → exceeded
    await expect
      .poll(
        async () =>
          (await emailsTo(request, PLATFORM_ADMIN_EMAIL)).filter((e) => e.subject.includes("QUOTA_INVOICES_EXCEEDED")).length,
        { timeout: 15_000 },
      )
      .toBe(1);
  });

  // ── 4 · pantalla ───────────────────────────────────────────────────────────────────────────

  test("Pantalla: muestra el consumo del mes frente al cupo y marca los salones que lo superaron", async ({ page, request }) => {
    const base = await whatsappUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, Math.max(base, 1), null)).ok()).toBeTruthy();
    await open(page);

    const cell = page.getByTestId(`quota-whatsapp-${TENANT_ID}`);
    await expect(cell).toContainText(`${base} of ${Math.max(base, 1)}`);
    await expect(cell).toContainText("own");
    if (base >= 1) {
      await expect(cell).toHaveAttribute("data-status", "blocked");
      await expect(page.getByTestId(`quota-row-${TENANT_ID}`)).toHaveAttribute("data-over", "true");
    }
    await expect(page.getByTestId(`quota-invoices-${TENANT_ID}`)).toHaveAttribute("data-status", "none");
  });

  test("Pantalla: el cupo por defecto se edita y se guarda al instante; inválido: regla y ejemplo en rojo sin llamar a la API", async ({ page, request }) => {
    await open(page);
    let puts = 0;
    page.on("request", (r) => {
      if (r.method() === "PUT" && r.url().includes("/api/platform/quotas")) puts += 1;
    });

    const whatsapp = page.getByLabel("WhatsApp messages per salon per month");
    await whatsapp.fill("-5");
    await page.getByTestId("quotas-defaults-save").click();
    const error = page.getByRole("alert").filter({ hasText: "whole number from 0 to 1,000,000" });
    await expect(error).toContainText("Example: 500");
    await expect(whatsapp).toHaveAttribute("aria-invalid", "true");
    expect(puts).toBe(0);

    await whatsapp.fill("500");
    await page.getByLabel("Invoices per salon per month").fill("300");
    await page.getByTestId("quotas-defaults-save").click();
    await expect(page.getByTestId("quotas-defaults-saved")).toBeVisible();
    const saved = (await getQuotasApi(request, platformToken)).overview.defaults;
    expect(saved).toEqual({ whatsappMonthlyPerSalon: 500, invoicesMonthlyPerSalon: 300, warnPercent: 80 });

    // The default applies to a salon with no quota of its own.
    const row = await salonQuota(request, platformToken, TENANT_ID);
    expect(row.whatsappLimit).toBe(500);
    expect(row.invoicesLimit).toBe(300);
  });

  test("Pantalla: el cupo propio de un salón se guarda, un campo vacío usa el por defecto y se puede quitar", async ({ page, request }) => {
    expect(
      (await putQuotaDefaults(request, platformToken, { whatsappMonthlyPerSalon: 500, invoicesMonthlyPerSalon: 300, warnPercent: 80 })).ok(),
    ).toBeTruthy();
    await open(page);

    await page.getByTestId(`quota-edit-${TENANT_ID}`).click();
    const form = page.getByTestId("quotas-edit");
    await form.getByLabel("WhatsApp per month").fill("2000000");
    await page.getByTestId("quotas-own-save").click();
    await expect(form.getByRole("alert")).toContainText("Example: 800");

    await form.getByLabel("WhatsApp per month").fill("800");
    await page.getByTestId("quotas-own-save").click();
    await expect(page.getByTestId("quotas-own-saved")).toBeVisible();
    let row = await salonQuota(request, platformToken, TENANT_ID);
    expect(row.whatsappOverride).toBe(800);
    expect(row.invoicesOverride).toBeNull(); // the empty field follows the default
    expect(row.invoicesLimit).toBe(300);
    await expect(page.getByTestId(`quota-whatsapp-${TENANT_ID}`)).toContainText("of 800");

    await page.getByTestId(`quota-edit-${TENANT_ID}`).click();
    await page.getByTestId("quotas-own-clear").click();
    await expect(page.getByTestId("quotas-own-saved")).toBeVisible();
    row = await salonQuota(request, platformToken, TENANT_ID);
    expect(row.whatsappOverride).toBeNull();
    expect(row.whatsappLimit).toBe(500);
  });

  test("Pantalla: las alertas de cupo se ven con su nombre y se descartan", async ({ page, request }) => {
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    const seed = await seedCategoryServiceProfessional(request, token);
    const base = await invoicesUsed(request);
    expect((await putSalonQuota(request, platformToken, TENANT_ID, null, base)).ok()).toBeTruthy();
    await issueInvoice(request, token, [{ serviceId: seed.serviceId, name: "Corte cupo e2e", price: 50_000 }]);

    await open(page);
    const alerts = page.getByTestId("quotas-alerts");
    await expect(alerts).toContainText("Invoices quota exceeded");
    await expect(alerts).toContainText("superó su cupo de facturas");
    await alerts.getByRole("button", { name: "Dismiss alert" }).first().click();
    await expect(page.getByTestId("quotas-no-alerts")).toBeVisible();
    expect(await quotaAlerts(request, platformToken)).toHaveLength(0);
  });

  test("Pantalla: el menú de la plataforma lleva a Cupos mensuales", async ({ page }) => {
    await loginAsPlatformAdmin(page);
    await page.getByRole("link", { name: "Monthly quotas" }).click();
    await expect(page).toHaveURL(/\/platform\/quotas$/);
    await expect(page.getByRole("heading", { name: "Monthly quotas per salon" })).toBeVisible();
  });

  // ── seguridad ──────────────────────────────────────────────────────────────────────────────

  test("seguridad: solo la administradora de la plataforma; límites inválidos y salón inexistente", async ({ request }) => {
    expect((await request.get(`${API_BASE}/api/platform/quotas`, { headers: authHeaders(token) })).status()).toBe(403);
    expect([401, 403]).toContain((await request.get(`${API_BASE}/api/platform/quotas`)).status());
    expect((await request.put(`${API_BASE}/api/platform/quotas/tenants/${TENANT_ID}`, { headers: authHeaders(token), data: {} })).status()).toBe(403);

    for (const bad of [-1, 1_000_001]) {
      const r = await putSalonQuota(request, platformToken, TENANT_ID, bad, null);
      expect(r.status()).toBe(400);
      expect(await r.json()).toEqual({ error: "INVALID_LIMIT" });
    }
    expect((await putQuotaDefaults(request, platformToken, { whatsappMonthlyPerSalon: 500, invoicesMonthlyPerSalon: 0, warnPercent: 0 })).status()).toBe(400);
    expect((await putQuotaDefaults(request, platformToken, { whatsappMonthlyPerSalon: 500, invoicesMonthlyPerSalon: 0, warnPercent: 101 })).status()).toBe(400);
    expect((await putSalonQuota(request, platformToken, 987_654_321, 1, 1)).status()).toBe(404);
    expect((await request.get(`${API_BASE}/api/platform/quotas?month=2026-13`, { headers: authHeaders(platformToken) })).status()).toBe(400);
  });

  // ── móvil ──────────────────────────────────────────────────────────────────────────────────

  test("móvil: la pantalla no se desplaza horizontalmente", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page);
    await expect(page.getByTestId("quotas-table")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

