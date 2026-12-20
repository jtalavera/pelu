import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  calendarVisibleWeekSlotIso,
  createAppointmentApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  loginPlatformAdminApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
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
import { PLATFORM_ADMIN_EMAIL } from "../fixtures/auth";
import { workingWeek } from "../fixtures/assistant";
import {
  OPEN_LIMITS,
  acknowledgeAlerts,
  createClientApi,
  enableWhatsAppFlags,
  expediteRetries,
  failNext,
  hoursBefore,
  numberQualityEvent,
  platformAlerts,
  platformControls,
  postWebhook,
  putPlatformLimits,
  resetFake,
  restoreWhatsAppFlags,
  runReminders,
  sendBookingNotice,
  sentEmails,
  sentMessages,
  setConsentApi,
  setEmergency,
  setManageLinks,
  uniqueRecipient,
  usageReport,
  usageReportCsv,
  waitForFinalStatus,
  messageLog,
} from "../fixtures/whatsapp";

// HU-WAP-08 · Control de costos y monitoreo del número (C5a: API, topes, corte, salud, abuso y alertas)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (la vista de la plataforma llega con C5b):
//  1 contadores ........... por salón, día y finalidad (OTP, BOOKING, REMINDER, OTHER) de lo que Meta aceptó
//  2 topes diarios ........ por salón y global: el código ofrece email, los avisos caen al email, y se alerta
//                           (con email a las administradoras de la plataforma); sin tope = 0
//  3 corte de emergencia .. apaga todo el canal al instante, sin despliegue; todo cae al email
//  4 salud del número ..... los avisos de Meta (calidad y límite) se guardan, alertan y se muestran
//  5 informe de consumo ... mensual por salón (JSON y CSV), solo cantidades
//  6 alertas .............. tope alcanzado, credencial vencida, número con calidad baja, recordatorios sobre el umbral
//                           y tasa de fallos anormal
//  7 abuso ................ una IP o un salón que pide códigos a muchos celulares sin terminar la reserva se corta y alerta
//  seguridad .............. solo la administradora de la plataforma; límites inválidos: 400 INVALID_LIMIT

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-WAP-08 · Control de costos y monitoreo del número", () => {
  let token: string;
  let platformToken: string;
  let slug: string;

  const resetPlatform = async (request: APIRequestContext) => {
    await setEmergency(request, platformToken, false);
    expect((await putPlatformLimits(request, platformToken, OPEN_LIMITS)).ok()).toBeTruthy();
    await acknowledgeAlerts(request, platformToken);
    await resetFake(request, token);
  };

  /** A client with a phone, an email and the WhatsApp consent, with a turno about 3 days out. */
  async function clientWithTurno(request: APIRequestContext) {
    const to = uniqueRecipient();
    const seed = await seedCategoryServiceProfessional(request, token);
    // The turno is booked while the client has no contact: HU-110 confirms a turno the salon books,
    // and that confirmation must not count among the messages under test.
    const client = await createClientApi(request, token, `E2E WA08 ${Date.now()}`, null);
    const startAt = calendarVisibleWeekSlotIso(11, 0);
    const appt = await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      startAt,
    });
    await request.put(`${API_BASE}/api/clients/${client.id}`, {
      headers: authHeaders(token),
      data: { fullName: client.fullName, phone: to.phoneForm, email: to.email, ruc: null },
    });
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    return { to, appointmentId: appt.id, startAt };
  }

  const notice = (request: APIRequestContext, appointmentId: number) =>
    sendBookingNotice(request, token, { appointmentId, event: "CONFIRMED", mode: "CLIENT", linkSuffix: "bella/turno/tok123" });

  const toPhone = async (request: APIRequestContext, e164: string) =>
    (await sentMessages(request, token)).filter((m) => m.to === e164);
  const emailsTo = async (request: APIRequestContext, to: string) =>
    (await sentEmails(request, token)).filter((e) => e.to === to);
  const hasAlert = async (request: APIRequestContext, category: string) =>
    (await platformAlerts(request, platformToken)).some((a) => a.category === category);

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
    slug = uniqueSlug("wa8");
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
    await resetPlatform(request);
  });

  test.afterAll(async ({ request }) => {
    await resetPlatform(request);
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  // ── 1 y 5 · contadores e informe ───────────────────────────────────────────────────────────

  test("AC1/5: cuenta lo enviado por finalidad y el informe mensual lo suma por salón (JSON y CSV)", async ({ request }) => {
    const before = await platformControls(request, platformToken);
    const phone = uniquePhone();
    const first = await requestOtp(request, slug, { phone });
    expect(first.status()).toBe(200); // a code over WhatsApp
    const w = await clientWithTurno(request);
    const out = await notice(request, w.appointmentId); // a booking notice
    expect((await waitForFinalStatus(request, token, out.messageId as number)).status).toBe("SENT");

    await expect
      .poll(async () => (await platformControls(request, platformToken)).today.byPurpose.OTP)
      .toBe((before.today.byPurpose.OTP ?? 0) + 1);
    await expect
      .poll(async () => (await platformControls(request, platformToken)).today.byPurpose.BOOKING)
      .toBe((before.today.byPurpose.BOOKING ?? 0) + 1);

    const res = await usageReport(request, platformToken);
    expect(res.status(), await res.text()).toBe(200);
    const report = (await res.json()) as Awaited<ReturnType<typeof platformControls>> & {
      month: string;
      rows: Array<{ tenantId: number; tenantName: string; otp: number; booking: number; reminder: number; other: number; total: number }>;
      total: number;
    };
    const mine = report.rows.find((r) => r.tenantId === TENANT_ID)!;
    expect(mine.otp).toBeGreaterThanOrEqual(1);
    expect(mine.booking).toBeGreaterThanOrEqual(1);
    expect(mine.total).toBe(mine.otp + mine.booking + mine.reminder + mine.other);
    expect(report.total).toBe(report.rows.reduce((s, r) => s + r.total, 0));
    expect(JSON.stringify(report)).not.toMatch(/price|cost|amount|gs\./i); // quantities only: no cost is calculated

    const csv = await usageReportCsv(request, platformToken, report.month);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toContain(`whatsapp-usage-${report.month}.csv`);
    const lines = (await csv.text()).trim().split("\n");
    expect(lines[0]).toBe("month,tenant_id,tenant,otp,booking,reminder,other,total");
    expect(lines.some((l) => l.startsWith(`${report.month},${TENANT_ID},`))).toBe(true);

    expect((await usageReport(request, platformToken, "2026-13")).status()).toBe(400);
    expect((await (await usageReport(request, platformToken, "2020-01")).json()).rows).toEqual([]);
  });

  // ── 2 · topes diarios ──────────────────────────────────────────────────────────────────────

  test("AC2/6: al llegar al tope de códigos del salón se ofrece el email, se alerta y se avisa por email a la plataforma", async ({ request }) => {
    const today = (await platformControls(request, platformToken)).today.byPurpose.OTP ?? 0;
    expect((await putPlatformLimits(request, platformToken, { otpPerSalonPerDay: today + 1 })).ok()).toBeTruthy();

    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200); // the last one allowed
    await expect.poll(async () => (await platformControls(request, platformToken)).today.byPurpose.OTP).toBe(today + 1);

    const blocked = await requestOtp(request, slug, { phone: uniquePhone() });
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toEqual({ error: "OTP_CHANNEL_UNAVAILABLE" });
    // The page offers email: that channel is not limited.
    const byEmail = await requestOtp(request, slug, { phone: uniquePhone(), channel: "EMAIL", email: `tope-${Date.now()}@example.com` });
    expect(byEmail.status(), await byEmail.text()).toBe(200);

    expect(await hasAlert(request, "WHATSAPP_CAP_REACHED")).toBe(true);
    await expect
      .poll(async () => (await emailsTo(request, PLATFORM_ADMIN_EMAIL)).filter((e) => e.subject.includes("WHATSAPP_CAP_REACHED")).length, {
        timeout: 15_000,
      })
      .toBe(1);
  });

  test("AC2: con el tope global de mensajes alcanzado los avisos caen al email y no salen por WhatsApp", async ({ request }) => {
    const w = await clientWithTurno(request);
    const total = (await platformControls(request, platformToken)).today.total;
    expect((await putPlatformLimits(request, platformToken, { messagesGlobalPerDay: Math.max(total, 1) })).ok()).toBeTruthy();

    const out = await notice(request, w.appointmentId);
    const row = await waitForFinalStatus(request, token, out.messageId as number);

    expect(row.status).toBe("FAILED");
    expect(row.errorCode).toBe("DAILY_CAP_REACHED");
    await expect.poll(async () => (await emailsTo(request, w.to.email)).length, { timeout: 15_000 }).toBe(1);
    expect(await toPhone(request, w.to.phoneE164)).toHaveLength(0);
    expect(await hasAlert(request, "WHATSAPP_CAP_REACHED")).toBe(true);
  });

  test("AC2: un tope en 0 significa sin tope", async ({ request }) => {
    expect((await putPlatformLimits(request, platformToken, { otpPerSalonPerDay: 0, otpGlobalPerDay: 0, messagesGlobalPerDay: 0 })).ok()).toBeTruthy();
    for (let i = 0; i < 2; i++) {
      expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
    }
  });

  // ── 3 · corte de emergencia ────────────────────────────────────────────────────────────────

  test("AC3: el corte de emergencia apaga todo el canal al instante y vuelve a encenderlo", async ({ request }) => {
    const w = await clientWithTurno(request);
    const off = await setEmergency(request, platformToken, true);
    expect(off.emergencyOff).toBe(true);
    expect(off.emergencyOffAt).toBeTruthy();

    // No code over WhatsApp (the page offers email) and the notice goes by email.
    const code = await requestOtp(request, slug, { phone: uniquePhone() });
    expect(code.status()).toBe(409);
    expect(await code.json()).toEqual({ error: "OTP_CHANNEL_UNAVAILABLE" });
    const out = await notice(request, w.appointmentId);
    expect(out.channel).toBe("EMAIL");
    expect(out.reason).toBe("CHANNEL_UNAVAILABLE");
    await expect.poll(async () => (await emailsTo(request, w.to.email)).length, { timeout: 15_000 }).toBe(1);
    expect(await toPhone(request, w.to.phoneE164)).toHaveLength(0);
    expect(await hasAlert(request, "WHATSAPP_EMERGENCY_OFF")).toBe(true);

    const on = await setEmergency(request, platformToken, false);
    expect(on.emergencyOff).toBe(false);
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
    expect(await hasAlert(request, "WHATSAPP_EMERGENCY_OFF")).toBe(false);
  });

  // ── 4 · salud del número ───────────────────────────────────────────────────────────────────

  test("AC4/6: los avisos de Meta sobre la calidad y el límite del número se guardan y alertan", async ({ request }) => {
    const down = await postWebhook(request, numberQualityEvent("DOWNGRADE", "TIER_1K"));
    expect(down.ok()).toBeTruthy();
    await expect.poll(async () => (await platformControls(request, platformToken)).health.quality).toBe("YELLOW");
    let health = (await platformControls(request, platformToken)).health;
    expect(health).toMatchObject({ messagingLimit: "TIER_1K", lastEvent: "DOWNGRADE" });
    expect(health.updatedAt).toBeTruthy();
    expect(await hasAlert(request, "WHATSAPP_NUMBER_QUALITY_LOW")).toBe(true);

    await postWebhook(request, numberQualityEvent("FLAGGED", "TIER_1K"));
    await expect.poll(async () => (await platformControls(request, platformToken)).health.quality).toBe("RED");

    await postWebhook(request, numberQualityEvent("UPGRADE", "TIER_10K"));
    await expect.poll(async () => (await platformControls(request, platformToken)).health.quality).toBe("GREEN");
    health = (await platformControls(request, platformToken)).health;
    expect(health.messagingLimit).toBe("TIER_10K");
    expect(await hasAlert(request, "WHATSAPP_NUMBER_QUALITY_LOW")).toBe(false);

    // Meta's webhook is signed: a forged one is refused and changes nothing.
    const forged = await postWebhook(request, numberQualityEvent("FLAGGED"), "sha256=forged");
    expect(forged.status()).toBe(403);
    expect((await platformControls(request, platformToken)).health.quality).toBe("GREEN");
  });

  // ── 6 · alertas ────────────────────────────────────────────────────────────────────────────

  test("AC6: una credencial rechazada por Meta alerta, y la alerta se reconoce", async ({ request }) => {
    const w = await clientWithTurno(request);
    await failNext(request, token, "AUTH_FAILED");
    const out = await notice(request, w.appointmentId);
    await waitForFinalStatus(request, token, out.messageId as number);

    await expect.poll(async () => hasAlert(request, "WHATSAPP_CREDENTIAL_EXPIRED")).toBe(true);
    await expect
      .poll(async () => (await emailsTo(request, PLATFORM_ADMIN_EMAIL)).filter((e) => e.subject.includes("WHATSAPP_CREDENTIAL_EXPIRED")).length, {
        timeout: 15_000,
      })
      .toBe(1);
    await acknowledgeAlerts(request, platformToken, "WHATSAPP_CREDENTIAL_EXPIRED");
    expect(await hasAlert(request, "WHATSAPP_CREDENTIAL_EXPIRED")).toBe(false);
  });

  test("AC6: pasar el umbral de recordatorios de un salón alerta (sin cortar los envíos)", async ({ request }) => {
    expect((await putPlatformLimits(request, platformToken, { remindersAlertPerSalonDay: 1 })).ok()).toBeTruthy();
    const w = await clientWithTurno(request);
    await runReminders(request, token, hoursBefore(new Date(w.startAt), 6));
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_recordatorio_turno").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect.poll(async () => hasAlert(request, "WHATSAPP_REMINDERS_HIGH"), { timeout: 15_000 }).toBe(true);
  });

  test("AC6: una tasa de fallos anormal en la última hora alerta", async ({ request }) => {
    expect((await putPlatformLimits(request, platformToken, { failureRateMinMessages: 3, failureRatePercent: 1 })).ok()).toBeTruthy();
    for (let i = 0; i < 3; i++) {
      const w = await clientWithTurno(request);
      await failNext(request, token, "AUTH_FAILED");
      const out = await notice(request, w.appointmentId);
      await waitForFinalStatus(request, token, out.messageId as number);
    }
    await expediteRetries(request, token); // runs the sweep that checks the failure rate
    await expect.poll(async () => hasAlert(request, "WHATSAPP_HIGH_FAILURE_RATE"), { timeout: 20_000 }).toBe(true);
    expect((await messageLog(request, token)).filter((m) => m.status === "FAILED").length).toBeGreaterThanOrEqual(3);
  });

  // ── 7 · abuso ──────────────────────────────────────────────────────────────────────────────

  test("AC7: una IP que pide códigos a muchos celulares sin terminar la reserva se corta y alerta", async ({ request }) => {
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200); // one open code from this address
    expect((await putPlatformLimits(request, platformToken, { abusePhonesPerIpPerHour: 1 })).ok()).toBeTruthy();

    const blocked = await requestOtp(request, slug, { phone: uniquePhone(), channel: "EMAIL", email: `abuso-${Date.now()}@example.com` });
    expect(blocked.status()).toBe(429);
    expect(await blocked.json()).toEqual({ error: "RATE_LIMITED" });
    expect(await hasAlert(request, "WHATSAPP_ABUSE_SUSPECTED")).toBe(true);
    await expect
      .poll(async () => (await emailsTo(request, PLATFORM_ADMIN_EMAIL)).filter((e) => e.subject.includes("WHATSAPP_ABUSE_SUSPECTED")).length, {
        timeout: 15_000,
      })
      .toBe(1);

    // Back to normal limits: the address can ask again.
    expect((await putPlatformLimits(request, platformToken, { abusePhonesPerIpPerHour: 1_000_000 })).ok()).toBeTruthy();
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
  });

  test("AC7: una página que pide códigos de WhatsApp a muchos celulares pasa a ofrecer solo el email", async ({ request }) => {
    expect((await requestOtp(request, slug, { phone: uniquePhone() })).status()).toBe(200);
    expect((await putPlatformLimits(request, platformToken, { abusePhonesPerSalonPerHour: 1 })).ok()).toBeTruthy();

    const whatsapp = await requestOtp(request, slug, { phone: uniquePhone() });
    expect(whatsapp.status()).toBe(409);
    expect(await whatsapp.json()).toEqual({ error: "OTP_CHANNEL_UNAVAILABLE" });
    const email = await requestOtp(request, slug, { phone: uniquePhone(), channel: "EMAIL", email: `abuso2-${Date.now()}@example.com` });
    expect(email.status(), await email.text()).toBe(200);
    expect(await hasAlert(request, "WHATSAPP_ABUSE_SUSPECTED")).toBe(true);
  });

  // ── Seguridad y validación ─────────────────────────────────────────────────────────────────

  test("seguridad: solo la administradora de la plataforma; límites inválidos: 400 INVALID_LIMIT", async ({ request }) => {
    const p = `${API_BASE}/api/platform/whatsapp`;
    const limits = (await platformControls(request, platformToken)).limits;
    for (const call of [
      () => request.get(`${p}/controls`),
      () => request.get(`${p}/controls`, { headers: authHeaders(token) }),
      () => request.put(`${p}/limits`, { headers: authHeaders(token), data: limits }),
      () => request.post(`${p}/emergency`, { headers: authHeaders(token), data: { off: true } }),
      () => request.get(`${p}/usage/report`, { headers: authHeaders(token) }),
      () => request.get(`${p}/usage/report.csv`, { headers: authHeaders(token) }),
    ]) {
      expect([401, 403]).toContain((await call()).status());
    }
    expect((await platformControls(request, platformToken)).emergencyOff).toBe(false);

    for (const bad of [{ otpPerSalonPerDay: -1 }, { otpGlobalPerDay: 1_000_001 }, { failureRatePercent: 101 }]) {
      const res = await putPlatformLimits(request, platformToken, bad);
      expect(res.status()).toBe(400);
      expect(await res.json()).toEqual({ error: "INVALID_LIMIT" });
    }
    const noBody = await request.post(`${p}/emergency`, { headers: authHeaders(platformToken), data: {} });
    expect(noBody.status()).toBe(400);
  });
});
