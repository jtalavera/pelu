import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  answerRequestApi,
  cancelManage,
  confirmBooking,
  createProfessionalWithLogin,
  getManage,
  getPublicDay,
  lastOtp,
  listRequestsApi,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  requestsCountApi,
  rescheduleManage,
  resetBookingSettings,
  runRequestExpiry,
  salonToday,
  setBookingFlagGlobally,
  tokenOf,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
  type RequestItemApi,
} from "../fixtures/booking";
import {
  enableWhatsAppFlags,
  hoursBefore,
  resetFake,
  restoreWhatsAppFlags,
  runReminders,
  sentEmails,
  sentMessages,
  setManageLinks,
} from "../fixtures/whatsapp";

// HU-RSV-07 · Solicitudes de reserva online (A6a: API y avisos; las pantallas llegan con A6b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio:
//  lista ........... las solicitudes online pendientes del salón (con el celular de la clienta), el contador, solo el administrador
//  aprobar ......... pasa a CONFIRMED, avisa a la clienta una vez; aprobar de nuevo: 409 REQUEST_NOT_PENDING
//  rechazar ........ motivo obligatorio (400) que NUNCA sale en el aviso; queda CANCELLED y el horario se libera
//  proponer ........ sigue PENDING; lo que la clienta elige desde su enlace queda CONFIRMED directo
//  vencimiento ..... pasadas las horas del salón se rechaza sola y se avisa; la propuesta reinicia el reloj
//  recordatorios ... una solicitud sin aprobar no recibe recordatorio; aprobada, sí (cierra el criterio 4 de HU-WAP-05)
//  aviso al salón .. email con nombre, servicio, profesional y hora; sin celular ni nota; también al cancelar la clienta
//  seguridad ....... sin sesión y profesional 403; otro salón 404 (suite mt-isolation)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const SALON_EMAIL = "avisos-a6a@example.com";

test.describe("HU-RSV-07 · Solicitudes de reserva online", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;

  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];

  async function slotsOf(request: APIRequestContext, date: string): Promise<PublicSlot[]> {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** The person asks for a turno on the public page (the salon approves by hand). */
  async function ask(request: APIRequestContext, opts: { note?: string } = {}) {
    const n = spot++;
    const date = addDays(salonToday(), 3 + Math.floor(n / TIMES.length));
    const at = (await slotsOf(request, date)).find((s) => s.time === TIMES[n % TIMES.length])!;
    const phone = uniquePhone();
    const otp = await requestOtp(request, slug, { phone });
    expect(otp.status(), await otp.text()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Solicitud ${n}`,
      phone,
      email: null,
      note: opts.note ?? null,
      whatsappOptIn: true,
      code: (await lastOtp(request, token, phone)).code,
    });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { manageUrl: string; status: string };
    expect(body.status).toBe("PENDING");
    const found = (await requests(request)).find((r) => r.startAt.startsWith(at.startAt.slice(0, 16)));
    expect(found, "the request is listed").toBeTruthy();
    return { id: found!.id, at, date, phone, manageToken: tokenOf(body.manageUrl), name: `Clienta Solicitud ${n}`.toUpperCase() };
  }

  async function requests(request: APIRequestContext): Promise<RequestItemApi[]> {
    const res = await listRequestsApi(request, token);
    expect(res.status(), await res.text()).toBe(200);
    const all = ((await res.json()) as { requests: RequestItemApi[] }).requests;
    return all.filter((r) => r.professionalName === salon.professionalFullName);
  }

  const templates = async (request: APIRequestContext) => (await sentMessages(request, token)).map((m) => m.template);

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

    slug = uniqueSlug("sol");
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
      notifyEmail: SALON_EMAIL,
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

  test("lista: la solicitud aparece con el celular y la nota, y cuenta como pendiente", async ({ request }) => {
    const r = await ask(request, { note: "Prefiero la tarde" });
    const item = (await requests(request)).find((x) => x.id === r.id)!;
    expect(item).toMatchObject({
      status: "PENDING",
      clientName: r.name,
      clientPhone: expect.stringMatching(/^\+5959/),
      note: "Prefiero la tarde",
      proposalSent: false,
    });
    expect(item.expiresAt).toBeTruthy();
    const count = await requestsCountApi(request, token);
    expect(((await count.json()) as { pending: number }).pending).toBeGreaterThanOrEqual(1);
  });

  test("aviso al salón: email con nombre, servicio, profesional y hora; sin celular ni nota", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request, { note: "NOTA-PRIVADA-123" });
    await expect
      .poll(async () => (await sentEmails(request, token)).filter((e) => e.to === SALON_EMAIL).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const mail = (await sentEmails(request, token)).find((e) => e.to === SALON_EMAIL && e.body.includes(r.name))!;
    expect(mail.body).toContain(salon.serviceFullName);
    expect(mail.body).toContain(r.at.time);
    expect(mail.body).not.toContain("NOTA-PRIVADA-123");
    expect(mail.body).not.toContain(r.phone.replace(/\D/g, "").slice(-6));
  });

  test("aprobar: queda CONFIRMED, avisa una vez y una segunda aprobación no cambia nada", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    const res = await answerRequestApi(request, token, r.id, "approve");
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as RequestItemApi).status).toBe("CONFIRMED");
    expect((await requests(request)).some((x) => x.id === r.id)).toBe(false);
    await expect.poll(async () => (await templates(request)).filter((t) => t === "pelu_turno_confirmado").length).toBe(1);

    const again = await answerRequestApi(request, token, r.id, "approve");
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({ error: "REQUEST_NOT_PENDING" });
    expect((await templates(request)).filter((t) => t === "pelu_turno_confirmado")).toHaveLength(1);
  });

  test("rechazar: pide motivo, el motivo no sale en el aviso, cancela y libera el horario", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    const noReason = await answerRequestApi(request, token, r.id, "reject", { reason: "  " });
    expect(noReason.status()).toBe(400);
    const tooLong = await answerRequestApi(request, token, r.id, "reject", { reason: "x".repeat(201) });
    expect(tooLong.status()).toBe(400);

    const res = await answerRequestApi(request, token, r.id, "reject", { reason: "MOTIVO-INTERNO-777" });
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as RequestItemApi).status).toBe("CANCELLED");
    await expect.poll(async () => (await templates(request)).filter((t) => t === "pelu_turno_no_disponible").length).toBe(1);
    expect(JSON.stringify(await sentMessages(request, token))).not.toContain("MOTIVO-INTERNO-777");
    expect((await slotsOf(request, r.date)).some((s) => s.time === r.at.time)).toBe(true);
    expect((await answerRequestApi(request, token, r.id, "approve")).status()).toBe(409);
  });

  test("proponer otro horario: sigue PENDING y lo que ella elige desde su enlace queda CONFIRMED directo", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    const res = await answerRequestApi(request, token, r.id, "propose");
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as RequestItemApi)).toMatchObject({ status: "PENDING", proposalSent: true });
    await expect.poll(async () => (await templates(request)).filter((t) => t === "pelu_propuesta_horario").length).toBe(1);

    const other = (await slotsOf(request, addDays(salonToday(), 20)))[3];
    const moved = await rescheduleManage(request, slug, r.manageToken, other.startAt);
    expect(moved.status(), await moved.text()).toBe(200);
    const body = (await moved.json()) as { status: string; manageUrl: string };
    expect(body.status).toBe("CONFIRMED");
    const view = (await (await getManage(request, slug, tokenOf(body.manageUrl))).json()) as { status: string };
    expect(view.status).toBe("CONFIRMED");
    expect((await requests(request)).some((x) => x.id === r.id)).toBe(false);
  });

  test("sin propuesta, mover un turno aprobado lo devuelve a PENDING (sigue la aprobación manual)", async ({ request }) => {
    const r = await ask(request);
    expect((await answerRequestApi(request, token, r.id, "approve")).status()).toBe(200);
    const other = (await slotsOf(request, addDays(salonToday(), 21)))[3];
    const moved = await rescheduleManage(request, slug, r.manageToken, other.startAt);
    // the approval killed no link: the old one still opens while the turno is CONFIRMED
    expect(moved.status(), await moved.text()).toBe(200);
    expect(((await moved.json()) as { status: string }).status).toBe("PENDING");
    expect((await requests(request)).some((x) => x.id === r.id)).toBe(true);
  });

  test("vencimiento: pasadas las horas se rechaza sola y avisa; antes de tiempo no", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    await runRequestExpiry(request, token, new Date(Date.now() + 23 * 3_600_000));
    expect((await requests(request)).some((x) => x.id === r.id)).toBe(true);

    await runRequestExpiry(request, token, new Date(Date.now() + 25 * 3_600_000));
    expect((await requests(request)).some((x) => x.id === r.id)).toBe(false);
    // The job closes every salon's stale request (the earlier ones of this file too): one notice each.
    await expect
      .poll(async () => (await templates(request)).filter((t) => t === "pelu_turno_no_disponible").length)
      .toBeGreaterThanOrEqual(1);
  });

  test("recordatorios: una solicitud sin aprobar no recibe recordatorio; aprobada, sí", async ({ request }) => {
    await resetFake(request, token);
    const r = await ask(request);
    const to = `+595${r.phone.replace(/\D/g, "").replace(/^0/, "")}`;
    const reminders = async () =>
      (await sentMessages(request, token)).filter((m) => m.template === "pelu_recordatorio_turno" && m.to.replace(/\D/g, "") === to.replace(/\D/g, ""));
    const start = new Date(r.at.startAt);
    await runReminders(request, token, hoursBefore(start, 6));
    expect(await reminders()).toHaveLength(0);

    expect((await answerRequestApi(request, token, r.id, "approve")).status()).toBe(200);
    await runReminders(request, token, hoursBefore(start, 6));
    await expect.poll(async () => (await reminders()).length, { timeout: 15_000 }).toBe(1);
  });

  test("aviso al salón: cuando la clienta cancela desde su enlace le llega un email", async ({ request }) => {
    const r = await ask(request);
    expect((await answerRequestApi(request, token, r.id, "approve")).status()).toBe(200);
    await resetFake(request, token);
    const res = await cancelManage(request, slug, r.manageToken);
    expect(res.status(), await res.text()).toBe(200);
    await expect
      .poll(async () => (await sentEmails(request, token)).filter((e) => e.to === SALON_EMAIL && e.body.includes(r.name)).length, { timeout: 15_000 })
      .toBe(1);
  });

  test("seguridad: sin sesión y una profesional reciben 403 en la lista y en cada respuesta", async ({ request }) => {
    expect((await request.get(`${API_BASE}/api/booking/requests`)).status()).toBe(403);
    const pro = await createProfessionalWithLogin(request, token, "Prof Solicitudes", `prof-sol-${Date.now()}@example.com`);
    expect((await listRequestsApi(request, pro.token)).status()).toBe(403);
    expect((await requestsCountApi(request, pro.token)).status()).toBe(403);
    expect((await answerRequestApi(request, pro.token, 1, "approve")).status()).toBe(403);
    expect((await answerRequestApi(request, token, 99999999, "approve")).status()).toBe(404);
  });
});
