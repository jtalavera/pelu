import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  createAppointmentApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { auditRowsApi, workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  cancelManage,
  confirmBooking,
  confirmManage,
  getManage,
  getPublicDay,
  lastOtp,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  tokenOf,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";
import {
  createClientApi,
  enableWhatsAppFlags,
  farFutureStart,
  hoursBefore,
  resetFake,
  restoreWhatsAppFlags,
  runReminders,
  sentMessages,
  setConsentApi,
  setManageLinks,
} from "../fixtures/whatsapp";

// HU-104 · Confirmar el turno desde el enlace del recordatorio (el del email y el de «Ver mi turno» de WhatsApp)
// requirements/user_stories/HU-104-confirmar-turno-por-email.md
//
//  1 qué ofrece el enlace ... un turno PENDIENTE del salón ofrece «Confirmar mi turno» (canConfirm) y no «pendiente de aprobación»
//  2 confirmar .............. POST …/confirm: queda CONFIRMED, queda registrada su respuesta y auditado; pedirlo dos veces no cambia nada
//  3 la pantalla ............ el botón confirma, muestra el aviso de éxito y deja mover / cancelar (el enlace no se gasta)
//  4 pedido online .......... una solicitud online que espera la aprobación del salón NO se puede confirmar (409 CONFIRM_NOT_AVAILABLE)
//  5 seguridad .............. enlace malo o de un turno terminado: el mismo 404; salón inexistente: la página neutra (RT-01), sin tocar el turno
//  6 móvil y tema oscuro .... sin desborde horizontal a 360 px y legible en oscuro
//  El TEXTO del email (qué cuerpo lleva y que trae el enlace) se verifica en JUnit (AppointmentReminderServiceTest,
//  AppointmentReminderPersistenceServiceTest): el e2e no envía emails, solo los registra, así que Playwright no lo ve.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-104 · Confirmar el turno desde el enlace del recordatorio", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;

  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  /** A PENDING turno the SALON booked, and the link its WhatsApp reminder carries (same link as the email's). */
  async function salonTurno(request: APIRequestContext) {
    await resetFake(request, token);
    const start = farFutureStart(9 + (spot++ % 8));
    const client = await createClientApi(request, token, `Clienta Confirma ${Date.now()}`, uniquePhone());
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    const appt = await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: salon.professionalId,
      serviceId: salon.serviceId,
      startAt: start.toISOString(),
    });
    expect(appt.status).toBe("PENDING");
    await runReminders(request, token, hoursBefore(start, 6));
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_recordatorio_turno").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const reminder = (await sentMessages(request, token)).find((m) => m.template === "pelu_recordatorio_turno")!;
    const link = reminder.buttons.find((b) => b.kind === "URL")!.value;
    expect(link).toContain(`${slug}/turno/`);
    return { id: appt.id, token: tokenOf(link) };
  }

  async function statusOf(request: APIRequestContext, id: number): Promise<string> {
    const res = await request.get(`${API_BASE}/api/appointments/${id}`, { headers: authHeaders(token) });
    expect(res.ok(), await res.text()).toBeTruthy();
    return ((await res.json()) as { status: string }).status;
  }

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

    slug = uniqueSlug("cnf");
    const res = await put(request, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      maxFutureAppointments: 20,
      cancelDeadlineHours: 2,
      cancelPolicyText: "Cancelá con 2 horas de anticipación.",
      showAddress: false,
      showPhone: false,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await setManageLinks(request, token, true);
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  test("AC1: un turno pendiente del salón ofrece confirmar (no espera la aprobación del salón)", async ({ request }) => {
    const t = await salonTurno(request);
    const view = (await (await getManage(request, slug, t.token)).json()) as Record<string, unknown>;
    expect(view).toMatchObject({ available: true, status: "PENDING", canConfirm: true, confirmedByClient: false, canCancel: true });
  });

  test("AC2: confirmar deja el turno CONFIRMED, registra su respuesta, queda auditado y es idempotente", async ({ request }) => {
    const t = await salonTurno(request);
    const first = await confirmManage(request, slug, t.token);
    expect(first.status(), await first.text()).toBe(200);
    expect(await first.json()).toMatchObject({ status: "CONFIRMED", canConfirm: false, confirmedByClient: true });
    expect(await statusOf(request, t.id)).toBe("CONFIRMED");

    const again = await confirmManage(request, slug, t.token);
    expect(again.status(), await again.text()).toBe(200);
    expect(await again.json()).toMatchObject({ status: "CONFIRMED", confirmedByClient: true });

    const rows = (await auditRowsApi(request, token, "appointments")).filter((r) => r.operation === "client-confirm" && r.entityId === String(t.id));
    expect(rows).toHaveLength(1); // the second call recorded nothing new
  });

  test("AC3: en la pantalla el botón confirma, avisa y el enlace sigue sirviendo para cancelar", async ({ page, request }) => {
    const t = await salonTurno(request);
    await page.goto(`/r/${slug}/turno/${t.token}`);
    await expect(page.getByTestId("public-manage-ready")).toBeVisible();
    await expect(page.getByTestId("public-manage-status")).toHaveText("Waiting for your confirmation");
    await expect(page.getByTestId("public-manage-summary")).toContainText(salon.serviceFullName);
    await expect(page.getByText("The salon has to approve your request")).toHaveCount(0);
    await expect(page.getByTestId("public-manage-confirm-card")).toContainText("Are you coming?");

    await page.getByTestId("public-manage-confirm").click();
    await expect(page.getByTestId("public-manage-confirmed")).toContainText("your appointment is confirmed");
    await expect(page.getByTestId("public-manage-status")).toHaveText("Confirmed");
    await expect(page.getByTestId("public-manage-confirm-card")).toHaveCount(0);
    expect(await statusOf(request, t.id)).toBe("CONFIRMED");

    // The link is not used up: she can still cancel from it.
    await page.reload();
    await expect(page.getByTestId("public-manage-confirmed")).toBeVisible();
    await expect(page.getByTestId("public-manage-cancel")).toBeVisible();
    await expect(page.getByTestId("public-manage-move")).toBeVisible();
  });

  test("AC4: una solicitud online que espera al salón no se puede confirmar", async ({ request }) => {
    expect((await put(request, { requireApproval: true })).ok()).toBeTruthy();
    try {
      const date = addDays(salonToday(), 3);
      const slots = ((await (await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date })).json()) as { slots: PublicSlot[] }).slots;
      const at = slots[0];
      const phone = uniquePhone();
      const email = `espera-${Date.now()}@example.com`;
      expect((await requestOtp(request, slug, { phone, channel: "EMAIL", email })).status()).toBe(200);
      const booked = await confirmBooking(request, slug, {
        serviceId: salon.serviceId,
        professionalId: salon.professionalId,
        startAt: at.startAt,
        fullName: "Clienta Espera",
        phone,
        email,
        whatsappOptIn: false,
        code: (await lastOtp(request, token, phone)).code,
      });
      expect(booked.status(), await booked.text()).toBe(200);
      const body = (await booked.json()) as { manageUrl: string; status: string };
      expect(body.status).toBe("PENDING");

      const t = tokenOf(body.manageUrl);
      expect(await (await getManage(request, slug, t)).json()).toMatchObject({ status: "PENDING", canConfirm: false });
      const res = await confirmManage(request, slug, t);
      expect(res.status()).toBe(409);
      expect(await res.json()).toMatchObject({ error: "CONFIRM_NOT_AVAILABLE" });
    } finally {
      await put(request, { requireApproval: false });
    }
  });

  test("AC5: un enlace malo o de un turno terminado responde el mismo 404; un salón inexistente, la página neutra", async ({ request }) => {
    const t = await salonTurno(request);
    const NOT_FOUND = { error: "MANAGE_LINK_NOT_FOUND" };
    for (const bad of ["garbage", `${t.token}x`, "1.deadbeef"]) {
      const res = await confirmManage(request, slug, bad);
      expect(res.status(), bad).toBe(404);
      expect(await res.json()).toMatchObject(NOT_FOUND);
    }
    // A salon that does not exist answers the one neutral page (RT-01), and the turno is untouched.
    const foreign = await confirmManage(request, "no-existe-este-salon", t.token);
    expect(foreign.status()).toBe(200);
    expect(await foreign.json()).toEqual({ available: false });
    expect(await statusOf(request, t.id)).toBe("PENDING");

    expect((await cancelManage(request, slug, t.token)).status()).toBe(200);
    const done = await confirmManage(request, slug, t.token);
    expect(done.status()).toBe(404);
    expect(await done.json()).toMatchObject(NOT_FOUND);
  });

  test("AC6: a 360 px no desborda y en tema oscuro se lee", async ({ page, request }) => {
    const t = await salonTurno(request);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/r/${slug}/turno/${t.token}`);
    await expect(page.getByTestId("public-manage-confirm")).toBeVisible();
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    const box = await page.getByTestId("public-manage-confirm").boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByTestId("public-manage-confirm-card")).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});
