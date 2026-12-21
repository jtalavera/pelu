import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { loginAs, loginAsDemo } from "../fixtures/auth";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  answerRequestApi,
  confirmBooking,
  createProfessionalWithLogin,
  getPublicDay,
  lastOtp,
  listRequestsApi,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
  type RequestItemApi,
} from "../fixtures/booking";
import { enableWhatsAppFlags, failNext, resetFake, restoreWhatsAppFlags, sentMessages, setManageLinks } from "../fixtures/whatsapp";

// HU-RSV-07 · Solicitudes y avisos para el salón (A6b: las pantallas; la API es de A6a)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio:
//  1 origen visible .... la etiqueta «Online» en el calendario y en el detalle del turno; el API trae `source`
//  2 lista y contador .. «Reservas para aprobar» en Resumen y en Hoy, con contador en el menú (solo la administradora)
//  3 acciones .......... aprobar, rechazar (motivo obligatorio, libera el horario), proponer otro horario
//  5 aviso en la app ... la solicitud aparece como pendiente en la app (los emails al salón: rsv-a6a)
//  6 profesional ....... no ve el panel ni el contador
//  7 resumen ........... las solicitudes y los avisos que no llegaron entran en «Requiere atención» de Resumen
//  8 estado de avisos .. un aviso no entregado se lista con «llamarla al …» (el detalle del turno: hu-wap-07)
//  4 y 9 ............... vencimiento e idempotencia: rsv-a6a-solicitudes-y-avisos.spec.ts

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-07 · Aprobar reservas online (pantallas)", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;

  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];

  async function slotsOf(request: APIRequestContext, date: string): Promise<PublicSlot[]> {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** The person asks for a turno on the public page; the salon has to approve it. */
  async function ask(request: APIRequestContext, opts: { failNotice?: boolean; email?: string } = {}) {
    const n = spot++;
    const date = addDays(salonToday(), 4 + Math.floor(n / TIMES.length));
    const at = (await slotsOf(request, date)).find((s) => s.time === TIMES[n % TIMES.length])!;
    const phone = uniquePhone();
    const otp = await requestOtp(request, slug, { phone });
    expect(otp.status(), await otp.text()).toBe(200);
    // The code went out already: the next WhatsApp send is the booking notice.
    if (opts.failNotice) await failNext(request, token, "AUTH_FAILED"); // permanent: no retries, no email
    const name = `Clienta Pantalla ${n} ${Date.now() % 100000}`;
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: name,
      phone,
      email: opts.email ?? null,
      whatsappOptIn: true,
      code: (await lastOtp(request, token, phone)).code,
    });
    expect(res.status(), await res.text()).toBe(200);
    const list = (await (await listRequestsApi(request, token)).json()) as { requests: RequestItemApi[]; attention: RequestItemApi[] };
    const found = [...list.requests, ...list.attention].find((r) => r.clientName === name.toUpperCase());
    expect(found, "the request is listed").toBeTruthy();
    return { id: found!.id, name: name.toUpperCase(), date, at, phone };
  }

  const row = (page: Page, panel: string, name: string) =>
    page.getByTestId(panel).locator('[data-testid="online-request"]').filter({ hasText: name });

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    await resetFake(request, token);
    await setManageLinks(request, token, true);
    await ensureValidSifenIssuerProfile(request, token);

    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("pan");
    const res = await putBookingSettingsApi(request, token, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: true,
      approvalExpiryHours: 24,
      maxFutureAppointments: 20,
      cancelDeadlineHours: 2,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  test("AC2/5: la solicitud aparece en Resumen y en Hoy, con contador en el menú", async ({ page, request }) => {
    const r = await ask(request);
    await loginAsDemo(page);

    // Resumen (the landing page of the administrator).
    await expect(page.getByTestId("resumen-online-requests")).toBeVisible({ timeout: 15_000 });
    await expect(row(page, "resumen-online-requests", r.name)).toBeVisible();
    const badge = page.getByTestId("nav-requests-badge").first();
    await expect(badge).toBeVisible();
    expect(Number(await badge.textContent())).toBeGreaterThanOrEqual(1);

    // Hoy.
    await page.getByRole("link", { name: /^Today/ }).first().click();
    await expect(page).toHaveURL(/\/app\/hoy/);
    const mine = row(page, "dashboard-online-requests", r.name);
    await expect(mine).toBeVisible({ timeout: 15_000 });
    await expect(mine).toContainText(salon.serviceFullName);
    await expect(mine).toContainText(/\+5959/); // the administrator sees her phone
  });

  test("AC3: aprobar desde la pantalla confirma el turno y avisa a la clienta", async ({ page, request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    await loginAsDemo(page);
    const mine = row(page, "resumen-online-requests", r.name);
    await mine.getByTestId("online-request-approve").click();
    await expect(mine).toHaveCount(0);

    const list = (await (await listRequestsApi(request, token)).json()) as { requests: RequestItemApi[] };
    expect(list.requests.some((x) => x.id === r.id)).toBe(false);
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_confirmado").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
  });

  test("AC3: rechazar pide el motivo, libera el horario y el motivo no sale en el aviso", async ({ page, request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    await loginAsDemo(page);
    const mine = row(page, "resumen-online-requests", r.name);
    await mine.getByTestId("online-request-reject").click();

    // No reason: the rule and an example, in red, and nothing is sent.
    await page.getByTestId("online-request-reject-confirm").click();
    const alert = page.getByRole("alert").filter({ hasText: /reason for rejecting/i });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Example:");
    await expect(page.getByLabel("Reason")).toHaveAttribute("aria-invalid", "true");

    await page.getByLabel("Reason").fill("MOTIVO-INTERNO-PANTALLA");
    await page.getByTestId("online-request-reject-confirm").click();
    await expect(mine).toHaveCount(0);

    expect((await slotsOf(request, r.date)).some((s) => s.time === r.at.time)).toBe(true);
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_no_disponible").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(JSON.stringify(await sentMessages(request, token))).not.toContain("MOTIVO-INTERNO-PANTALLA");
  });

  test("AC3: proponer otro horario deja la solicitud pendiente, lo dice y envía el enlace", async ({ page, request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    await loginAsDemo(page);
    const mine = row(page, "resumen-online-requests", r.name);
    await mine.getByTestId("online-request-propose").click();
    await expect(mine.getByTestId("online-request-proposal")).toBeVisible();
    await expect(mine.getByTestId("online-request-propose")).toHaveText("Resend proposal");
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_propuesta_horario").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const msg = (await sentMessages(request, token)).find((m) => m.template === "pelu_propuesta_horario")!;
    expect(msg.buttons.some((b) => b.kind === "URL" && b.value.includes(`${slug}/turno/`))).toBe(true);
  });

  test("AC1: el turno online lleva la etiqueta «Online» en el calendario y en su detalle", async ({ page, request }) => {
    const r = await ask(request);
    expect((await answerRequestApi(request, token, r.id, "approve")).status()).toBe(200);
    await loginAsDemo(page);
    await page.goto("/app/calendar?view=week");
    const appt = page.getByTestId(`calendar-appt-${r.id}`).first();
    // The turno is 4+ days ahead: it may be in this week or in the next one (look at each loaded week).
    await expect(page.getByTestId("calendar-range-label")).toBeVisible();
    for (let i = 0; i < 3; i++) {
      // Give each loaded week a moment to draw its cards before deciding the turno is not in it.
      await appt.waitFor({ state: "visible", timeout: 4_000 }).catch(() => undefined);
      if ((await appt.count()) > 0) break;
      await page.getByRole("button", { name: /Next/ }).first().click();
    }
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId(`online-badge-${r.id}`).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`online-badge-${r.id}`).first()).toHaveText("Online");

    // Nothing in the week card is cut: the «Online» word and the status icon lie inside the card's box.
    const card = (await appt.boundingBox())!;
    for (const id of [`online-badge-${r.id}`, `confirmed-check-${r.id}`]) {
      const box = await appt.getByTestId(id).boundingBox();
      expect(box, id).not.toBeNull();
      expect(box!.x + box!.width, `${id} no se corta por la derecha`).toBeLessThanOrEqual(card.x + card.width + 0.5);
    }

    await appt.click();
    await expect(page.getByRole("dialog").getByTestId(`online-badge-${r.id}`)).toBeVisible();
  });

  test("AC7/8: un aviso que no llegó entra en «Requieren atención» con el teléfono para llamarla", async ({ page, request }) => {
    await resetFake(request, token);
    const r = await ask(request, { failNotice: true });
    await loginAsDemo(page);
    const panel = page.getByTestId("resumen-online-requests-attention");
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(panel).toContainText(r.name);
    await expect(panel).toContainText("call her at");
  });

  test("HU-114: un aviso que no llegó por WhatsApp pero sí por email no entra en «Requieren atención»", async ({ page, request }) => {
    await resetFake(request, token);
    const r = await ask(request, { failNotice: true, email: `clienta-${Date.now()}@example.com` });
    // The email fallback goes out right after the WhatsApp failure: the turno leaves the attention list.
    await expect
      .poll(async () => {
        const list = (await (await listRequestsApi(request, token)).json()) as { requests: RequestItemApi[]; attention: RequestItemApi[] };
        return {
          pending: list.requests.some((x) => x.id === r.id),
          attention: list.attention.some((x) => x.id === r.id),
        };
      }, { timeout: 20_000 })
      .toEqual({ pending: true, attention: false });
    await loginAsDemo(page);
    await expect(page.getByTestId("resumen-online-requests")).toContainText(r.name, { timeout: 20_000 });
    // Other turnos of the salon may still be in that list (a notice that reached her by no channel).
    await expect(page.getByTestId("resumen-online-requests-attention")).not.toContainText(r.name);
  });

  test("AC6: la profesional no ve las solicitudes ni el contador", async ({ page, request }) => {
    await ask(request);
    const pro = await createProfessionalWithLogin(request, token, "Prof Pantalla", `prof-pan-${Date.now()}@example.com`);
    await loginAs(page, pro.email, pro.password);
    await expect(page.getByTestId("nav-requests-badge")).toHaveCount(0);
    await expect(page.getByTestId("resumen-online-requests")).toHaveCount(0);
    await expect(page.getByTestId("dashboard-online-requests")).toHaveCount(0);
    await expect(page.getByTestId("online-request")).toHaveCount(0);
  });
});
