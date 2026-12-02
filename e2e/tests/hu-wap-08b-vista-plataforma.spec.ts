import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  loginPlatformAdminApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsPlatformAdmin } from "../fixtures/auth";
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
import {
  OPEN_LIMITS,
  acknowledgeAlerts,
  enableWhatsAppFlags,
  numberQualityEvent,
  platformControls,
  postWebhook,
  putPlatformLimits,
  resetFake,
  restoreWhatsAppFlags,
  setEmergency,
  setManageLinks,
} from "../fixtures/whatsapp";

// HU-WAP-08 · La vista de plataforma (C5b: pantalla; la API y las reglas son de C5a)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (Plataforma → WhatsApp):
//  2 topes ............... se editan y se guardan al instante; valores inválidos: la regla y un ejemplo en rojo, sin llamar a la API; 0 = sin tope
//  3 corte de emergencia . se apaga con confirmación y se vuelve a encender; apagado, los códigos ofrecen email
//  4 salud del número .... calidad y límite de mensajería que avisó Meta, junto a las plantillas
//  1 y 5 consumo ......... el consumo de hoy por finalidad y el informe mensual por salón, con descarga en CSV (solo cantidades)
//  6 alertas ............. las nuevas categorías se ven con su nombre y se pueden descartar
//  móvil ................. sin desplazamiento horizontal de la página

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-WAP-08 · Vista de plataforma de WhatsApp", () => {
  let token: string;
  let platformToken: string;
  let slug: string;

  const open = async (page: Page) => {
    await loginAsPlatformAdmin(page);
    await page.goto("/platform/whatsapp");
    await expect(page.getByTestId("whatsapp-emergency")).toBeVisible({ timeout: 15_000 });
  };

  const reset = async (request: APIRequestContext) => {
    await setEmergency(request, platformToken, false);
    expect((await putPlatformLimits(request, platformToken, OPEN_LIMITS)).ok()).toBeTruthy();
    await acknowledgeAlerts(request, platformToken);
    await resetFake(request, token);
  };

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
    await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    slug = uniqueSlug("pw8");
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
    await reset(request);
  });

  test.afterAll(async ({ request }) => {
    await reset(request);
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  test("AC1/3/4: la pantalla muestra el canal, la salud del número y el consumo de hoy", async ({ page, request }) => {
    await open(page);
    await expect(page.getByTestId("whatsapp-emergency-state")).toContainText("Channel on");
    await expect(page.getByTestId("whatsapp-health")).toBeVisible();
    await expect(page.getByTestId("whatsapp-health-quality")).toBeVisible();

    const today = (await platformControls(request, platformToken)).today;
    await expect(page.getByTestId("whatsapp-today")).toContainText(today.date);
    for (const p of ["OTP", "BOOKING", "REMINDER", "OTHER"] as const) {
      await expect(page.getByTestId(`whatsapp-today-${p}`)).toHaveText(String(today.byPurpose[p] ?? 0));
    }
    await expect(page.getByTestId("whatsapp-today-total")).toHaveText(String(today.total));
  });

  test("AC3: el corte de emergencia pide confirmación, apaga el canal y se puede volver a encender", async ({ page, request }) => {
    await open(page);
    await page.getByTestId("whatsapp-emergency-off").click();
    // Nothing happens until it is confirmed.
    await expect(page.getByRole("dialog")).toContainText("Turn WhatsApp off?");
    expect((await platformControls(request, platformToken)).emergencyOff).toBe(false);
    await page.getByRole("button", { name: "Back" }).click();
    expect((await platformControls(request, platformToken)).emergencyOff).toBe(false);

    await page.getByTestId("whatsapp-emergency-off").click();
    await page.getByRole("button", { name: "Turn off now" }).click();
    await expect(page.getByTestId("whatsapp-emergency-state")).toContainText("Emergency off since");
    expect((await platformControls(request, platformToken)).emergencyOff).toBe(true);
    // Off at once: the booking page can no longer send the code over WhatsApp (email is offered).
    const blocked = await requestOtp(request, slug, { phone: uniquePhone() });
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toEqual({ error: "OTP_CHANNEL_UNAVAILABLE" });

    await page.reload();
    await expect(page.getByTestId("whatsapp-emergency-state")).toContainText("Emergency off since"); // it survives a reload
    await expect(page.getByTestId("whatsapp-alerts")).toContainText("Emergency switch active");

    await page.getByTestId("whatsapp-emergency-on").click();
    await expect(page.getByTestId("whatsapp-emergency-state")).toContainText("Channel on");
    expect((await platformControls(request, platformToken)).emergencyOff).toBe(false);
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
  });

  test("AC2: los topes se editan y se guardan; 0 significa sin tope", async ({ page, request }) => {
    await open(page);
    const salon = page.getByLabel("Codes per salon per day");
    await expect(salon).toHaveValue(String(OPEN_LIMITS.otpPerSalonPerDay));
    await salon.fill("42");
    await page.getByLabel("Messages for the whole platform per day").fill("0");
    await page.getByTestId("whatsapp-limits-save").click();
    await expect(page.getByTestId("whatsapp-limits-saved")).toBeVisible();

    const limits = (await platformControls(request, platformToken)).limits;
    expect(limits.otpPerSalonPerDay).toBe(42);
    expect(limits.messagesGlobalPerDay).toBe(0);
    await page.reload();
    await expect(page.getByLabel("Codes per salon per day")).toHaveValue("42");
  });

  test("AC2: un valor inválido muestra la regla y un ejemplo en rojo y no cambia nada", async ({ page, request }) => {
    await open(page);
    const percent = page.getByLabel("Failure rate that alerts (%)");
    await percent.fill("101");
    await page.getByLabel("Codes per salon per day").fill("-5");
    await page.getByTestId("whatsapp-limits-save").click();

    const alerts = page.getByRole("alert").filter({ hasText: "Example:" });
    await expect(alerts).toHaveCount(2);
    await expect(percent).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("whatsapp-limits-saved")).toHaveCount(0);
    expect((await platformControls(request, platformToken)).limits).toEqual(OPEN_LIMITS);
  });

  test("AC4/6: lo que Meta avisa sobre la calidad del número se ve y genera una alerta con nombre", async ({ page, request }) => {
    await postWebhook(request, numberQualityEvent("DOWNGRADE", "TIER_1K"));
    await open(page);
    await expect(page.getByTestId("whatsapp-health-quality")).toHaveAttribute("data-quality", "YELLOW");
    await expect(page.getByTestId("whatsapp-health-quality")).toContainText("At risk");
    await expect(page.getByTestId("whatsapp-health-limit")).toHaveText("TIER_1K");
    await expect(page.getByTestId("whatsapp-health-event")).toHaveText("DOWNGRADE");
    await expect(page.getByTestId("whatsapp-alerts")).toContainText("Low number quality");

    await postWebhook(request, numberQualityEvent("UPGRADE", "TIER_10K"));
    await page.reload();
    await expect(page.getByTestId("whatsapp-health-quality")).toContainText("Good");
    await expect(page.getByTestId("whatsapp-health-limit")).toHaveText("TIER_10K");
    await expect(page.getByTestId("whatsapp-alerts")).toHaveCount(0);
  });

  test("AC6: una alerta de tope se ve con su nombre y se puede descartar", async ({ page, request }) => {
    const todayOtp = (await platformControls(request, platformToken)).today.byPurpose.OTP ?? 0;
    expect((await putPlatformLimits(request, platformToken, { otpPerSalonPerDay: todayOtp + 1 })).ok()).toBeTruthy();
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
    await expect.poll(async () => (await platformControls(request, platformToken)).today.byPurpose.OTP).toBe(todayOtp + 1);
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(409);

    await open(page);
    const alerts = page.getByTestId("whatsapp-alerts");
    await expect(alerts).toContainText("Daily cap reached");
    await alerts.getByRole("button", { name: "Dismiss alert" }).first().click();
    await expect(page.getByTestId("whatsapp-no-alerts")).toBeVisible();
  });

  test("AC1/5: el informe mensual lista los salones con sus cantidades y se descarga en CSV", async ({ page, request }) => {
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200); // makes sure there is a send
    await expect.poll(async () => (await platformControls(request, platformToken)).today.byPurpose.OTP).toBeGreaterThan(0);
    await open(page);
    const usage = page.getByTestId("whatsapp-usage");
    await expect(usage.getByTestId(`whatsapp-usage-row-${TENANT_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(usage.getByTestId("whatsapp-usage-total")).toBeVisible();
    // Quantities only: no money anywhere in the report.
    expect(await usage.innerText()).not.toMatch(/Gs\.|USD|\$/);

    const month = await page.getByLabel("Month").inputValue();
    expect(month).toMatch(/^\d{4}-\d{2}$/);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("whatsapp-usage-csv").click()]);
    expect(download.suggestedFilename()).toBe(`whatsapp-usage-${month}.csv`);
    const csv = readFileSync((await download.path())!, "utf8").trim().split("\n");
    expect(csv[0]).toBe("month,tenant_id,tenant,otp,booking,reminder,other,total");
    expect(csv.some((l) => l.startsWith(`${month},${TENANT_ID},`))).toBe(true);

    // A month without sends says so.
    await page.getByLabel("Month").fill("2020-01");
    await expect(page.getByTestId("whatsapp-usage-empty")).toBeVisible();
  });

  test("móvil: la pantalla no se desplaza horizontalmente", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page);
    await expect(page.getByTestId("whatsapp-limits")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const id of ["whatsapp-emergency-off", "whatsapp-limits-save"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("oscuro: la pantalla se ve en el tema oscuro", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await open(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByTestId("whatsapp-limits")).toBeVisible();
    await expect(page.getByTestId("whatsapp-emergency-state")).toBeVisible();
  });
});
