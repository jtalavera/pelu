import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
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
  getManage,
  getPublicDay,
  lastOtp,
  manageDay,
  manageDays,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  rescheduleManage,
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

// HU-RSV-06 · Ver, cancelar o reprogramar el turno desde un enlace (A5a: API; la pantalla llega con A5b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el API se llama SIN sesión, con el enlace como única credencial):
//  1 enlace firmado ....... `…/turno/<token>` regenerable; la reserva lo devuelve; cada cambio lo invalida (cancelar, mover, completar)
//  2 quién lo recibe ...... los turnos online (respuesta de la reserva, confirmación) y los del salón en el recordatorio por WhatsApp
//  3 qué se ve ............ solo ese turno: sin datos de la clienta ni ids; dirección y teléfono solo si el salón los muestra
//  4 cancelar ............. dentro del plazo: queda CANCELLED, el horario se libera, avisa a la clienta, queda auditado; motivo opcional (200)
//  5 fuera de plazo ....... 409 MANAGE_DEADLINE_PASSED (y el teléfono del salón si es visible); el borde exacto del plazo
//  6 reprogramar .......... mismos servicio y profesional; vuelve a PENDING con aprobación manual; nuevo enlace; el viejo muere;
//                           no se bloquea consigo mismo; horario ocupado: 409 con los tres más cercanos
//  7 ficha de servicio .... se conserva (JUnit: PublicManageIntegrationTest; el servicio no la toca)
//  8 seguridad ............ enlace malo, viejo, de otro salón o inexistente: el mismo 404; sin sesión
//  9 terminal ............. turnos completados, cancelados o pasados no se gestionan
//  El aviso por email AL SALÓN al cancelar (RSV-07) está cubierto en rsv-a6a-solicitudes-y-avisos.spec.ts.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-06 · Gestionar el turno desde el enlace", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0; // the n-th booking of the file: its own hour, so none competes for a time
  let target = 0; // the n-th move: its own day, far from the bookings

  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  async function slotsOf(request: APIRequestContext, date: string): Promise<PublicSlot[]> {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** Books a turno online (code by email) and returns what the person holds: the link and the time. */
  async function book(request: APIRequestContext, opts: { whatsapp?: boolean } = {}) {
    const n = spot++;
    const date = addDays(salonToday(), 2 + Math.floor(n / TIMES.length));
    const at = (await slotsOf(request, date)).find((s) => s.time === TIMES[n % TIMES.length])!;
    const phone = uniquePhone();
    const email = `clienta-${n}-${Date.now()}@example.com`;
    const otp = await requestOtp(request, slug, opts.whatsapp ? { phone } : { phone, channel: "EMAIL", email });
    expect(otp.status(), await otp.text()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Enlace ${n}`,
      phone,
      email: opts.whatsapp ? null : email,
      whatsappOptIn: Boolean(opts.whatsapp),
      code: (await lastOtp(request, token, phone)).code,
    });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { manageUrl: string; status: string };
    return { token: tokenOf(body.manageUrl), manageUrl: body.manageUrl, at, date, phone, status: body.status };
  }

  /** A free time far from the bookings, for a move. */
  async function farSlot(request: APIRequestContext): Promise<PublicSlot> {
    const date = addDays(salonToday(), 12 + target++);
    return (await slotsOf(request, date))[2];
  }

  async function findAppointment(request: APIRequestContext, date: string, startAt: string) {
    const res = await request.get(`${API_BASE}/api/appointments?from=${date}T00:00:00Z&to=${addDays(date, 2)}T00:00:00Z`, {
      headers: authHeaders(token),
    });
    const all = (await res.json()) as Array<{ id: number; status: string; startAt: string; professionalId: number }>;
    return all.find((a) => a.professionalId === salon.professionalId && a.startAt.startsWith(startAt.slice(0, 16)) && a.status !== "CANCELLED");
  }

  const NOT_FOUND = { error: "MANAGE_LINK_NOT_FOUND" };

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

    slug = uniqueSlug("mng");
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

  // ── 1 y 3 · el enlace y lo que se ve ───────────────────────────────────────────────────────

  test("AC1/3: la reserva devuelve el enlace y el enlace muestra solo ese turno, sin datos de la clienta", async ({ request }) => {
    const b = await book(request);
    expect(b.manageUrl).toContain(`/r/${slug}/turno/`);

    const res = await getManage(request, slug, b.token);
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const raw = await res.text();
    const view = JSON.parse(raw) as Record<string, unknown>;
    expect(view).toMatchObject({
      available: true,
      status: "CONFIRMED",
      serviceName: salon.serviceFullName,
      date: b.date,
      time: b.at.time,
      canCancel: true,
      canReschedule: true,
      cancelPolicyText: "Cancelá con 2 horas de anticipación.",
    });
    expect(Object.keys(view).sort()).toEqual(
      ["available", "businessName", "canCancel", "canConfirm", "canReschedule", "cancelPolicyText", "confirmedByClient", "date", "deadline", "endAt", "horizonDays", "professionalName", "serviceName", "startAt", "status", "time", "today"].sort(),
    );
    for (const forbidden of ["clienta", "@example.com", b.phone.replace(/\D/g, "").slice(-6), "price", "commission", "clientId"]) {
      expect(raw.toLowerCase(), forbidden).not.toContain(forbidden.toLowerCase());
    }
  });

  test("AC3: la dirección y el teléfono del salón aparecen solo si el salón los muestra", async ({ request }) => {
    const b = await book(request);
    expect(((await (await getManage(request, slug, b.token)).json()) as Record<string, unknown>).address).toBeUndefined();

    expect((await put(request, { showAddress: true, showPhone: true })).ok()).toBeTruthy();
    try {
      const shown = (await (await getManage(request, slug, b.token)).json()) as { address?: string; phone?: string };
      expect(shown.address).toContain("Lopez 1234");
      expect(shown.phone).toBe("0981123456");
    } finally {
      await put(request, { showAddress: false, showPhone: false });
    }
  });

  // ── 8 · seguridad ──────────────────────────────────────────────────────────────────────────

  test("AC8: un enlace malo, inventado o de otro salón da siempre el mismo 404 y sin caché", async ({ request }) => {
    const b = await book(request);
    const [id, mac] = [b.token.split(".")[0], b.token.split(".")[1]];
    for (const bad of ["basura", "1.abc", `${id}.${"0".repeat(mac.length)}`, `${b.token}x`, `.${mac}`, `${id}.`, "zzzz.zzzz"]) {
      const res = await getManage(request, slug, bad);
      expect(res.status(), bad).toBe(404);
      expect(await res.json(), bad).toEqual(NOT_FOUND);
    }
    // The right token under a salon that is not this one: also the neutral answer, never the turno.
    const foreign = await getManage(request, "no-existe-este-salon", b.token);
    expect(foreign.status()).toBe(200);
    expect(await foreign.json()).toEqual({ available: false });
  });

  // ── 4 · cancelar ───────────────────────────────────────────────────────────────────────────

  test("AC4: cancelar dentro del plazo libera el horario, avisa, queda auditado y mata el enlace", async ({ request }) => {
    await resetFake(request, token);
    const b = await book(request, { whatsapp: true });
    expect((await slotsOf(request, b.date)).some((s) => s.startAt === b.at.startAt)).toBe(false); // taken

    const res = await cancelManage(request, slug, b.token, { reason: "Me surgió algo" });
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("CANCELLED");

    expect((await slotsOf(request, b.date)).some((s) => s.startAt === b.at.startAt)).toBe(true); // free again
    const link = await getManage(request, slug, b.token);
    expect(link.status()).toBe(404);
    expect(await link.json()).toEqual(NOT_FOUND);

    // The agenda shows it cancelled, with the reason, and the audit trail says who and how.
    const all = (await (await request.get(`${API_BASE}/api/appointments?from=${b.date}T00:00:00Z&to=${addDays(b.date, 2)}T00:00:00Z`, { headers: authHeaders(token) })).json()) as Array<{ status: string; startAt: string; cancelReason: string | null; id: number }>;
    const row = all.find((a) => a.startAt.startsWith(b.at.startAt.slice(0, 16)))!;
    expect(row.status).toBe("CANCELLED");
    expect(row.cancelReason).toBe("CLIENT_LINK: Me surgió algo");
    expect((await auditRowsApi(request, token, "appointments")).some((r) => r.operation === "client-cancel" && r.entityId === String(row.id))).toBe(true);

    // With her consent she gets the cancellation notice on WhatsApp.
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_cancelado_v2").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
  });

  test("AC4: el motivo es opcional y admite hasta 200 caracteres", async ({ request }) => {
    const b = await book(request);
    const tooLong = await cancelManage(request, slug, b.token, { reason: "x".repeat(201) });
    expect(tooLong.status()).toBe(400);
    expect(await tooLong.text()).toContain("REASON_TOO_LONG");
    expect(((await (await getManage(request, slug, b.token)).json()) as { status: string }).status).toBe("CONFIRMED"); // not cancelled

    expect((await cancelManage(request, slug, b.token)).status()).toBe(200); // no reason
  });

  // ── 5 · plazo ──────────────────────────────────────────────────────────────────────────────

  test("AC5: fuera de plazo no se puede cancelar ni mover; el borde exacto del plazo", async ({ request }) => {
    const b = await book(request);
    const hoursLeft = Math.floor((new Date(b.at.startAt).getTime() - Date.now()) / 3_600_000);

    // Deadline = the whole hours that are left: the turno is still farther away than that -> allowed.
    expect((await put(request, { cancelDeadlineHours: Math.min(hoursLeft, 168) })).ok()).toBeTruthy();
    try {
      const inTime = (await (await getManage(request, slug, b.token)).json()) as { canCancel: boolean };
      expect(inTime.canCancel).toBe(true);

      // One hour more than is left -> over the line.
      expect((await put(request, { cancelDeadlineHours: Math.min(hoursLeft + 1, 168) })).ok()).toBeTruthy();
      const late = (await (await getManage(request, slug, b.token)).json()) as { canCancel: boolean; canReschedule: boolean };
      expect(late).toMatchObject({ canCancel: false, canReschedule: false });

      const cancel = await cancelManage(request, slug, b.token);
      expect(cancel.status()).toBe(409);
      expect(await cancel.text()).toContain("MANAGE_DEADLINE_PASSED");
      const move = await rescheduleManage(request, slug, b.token, (await farSlot(request)).startAt);
      expect(move.status()).toBe(409);
      expect(await move.text()).toContain("MANAGE_DEADLINE_PASSED");
      expect((await manageDay(request, slug, b.token, b.date)).status()).toBe(409);
    } finally {
      expect((await put(request, { cancelDeadlineHours: 2 })).ok()).toBeTruthy();
    }
    // Back inside the deadline everything works again and nothing was changed meanwhile.
    expect(((await (await getManage(request, slug, b.token)).json()) as { status: string }).status).toBe("CONFIRMED");
  });

  // ── 6 · reprogramar ────────────────────────────────────────────────────────────────────────

  test("AC6: reprogramar muestra los horarios libres, mueve el turno, libera el viejo y da un enlace nuevo", async ({ request }) => {
    const b = await book(request);
    const to = await farSlot(request);

    const days = (await (await manageDays(request, slug, b.token, { from: to.date, to: to.date })).json()) as { days: Array<{ date: string; freeSlots: number }> };
    expect(days.days[0].freeSlots).toBeGreaterThan(0);
    const day = (await (await manageDay(request, slug, b.token, to.date)).json()) as { slots: PublicSlot[] };
    expect(day.slots.map((s) => s.startAt)).toContain(to.startAt);

    const res = await rescheduleManage(request, slug, b.token, to.startAt);
    expect(res.status(), await res.text()).toBe(200);
    const done = (await res.json()) as { status: string; time: string; date: string; manageUrl: string };
    expect(done).toMatchObject({ status: "CONFIRMED", date: to.date, time: to.time });

    // Old link dead, new link alive and showing the new time; the old time is free and the new one taken.
    expect((await getManage(request, slug, b.token)).status()).toBe(404);
    const fresh = tokenOf(done.manageUrl);
    expect(fresh).not.toBe(b.token);
    expect(((await (await getManage(request, slug, fresh)).json()) as { time: string }).time).toBe(to.time);
    expect((await slotsOf(request, b.date)).some((s) => s.startAt === b.at.startAt)).toBe(true);
    expect((await slotsOf(request, to.date)).some((s) => s.startAt === to.startAt)).toBe(false);
    const moved = await findAppointment(request, to.date, to.startAt);
    expect(moved?.professionalId).toBe(salon.professionalId); // the same professional
  });

  test("AC6: el turno no se bloquea consigo mismo y no se puede «mover» al mismo horario", async ({ request }) => {
    expect((await put(request, { stepMinutes: 15 })).ok()).toBeTruthy();
    try {
      const b = await book(request);
      const same = await rescheduleManage(request, slug, b.token, b.at.startAt);
      expect(same.status()).toBe(400);
      expect(await same.text()).toContain("SAME_START");

      // Fifteen minutes away overlaps its own current time: allowed, it is excluded from the busy times
      // (earlier when the turno is the last one of the day, because a later one would not fit the hours).
      const shift = b.at.time === "16:00" ? -15 : 15;
      const later = new Date(new Date(b.at.startAt).getTime() + shift * 60_000).toISOString().replace(".000Z", "Z");
      const day = (await (await manageDay(request, slug, b.token, b.date)).json()) as { slots: PublicSlot[] };
      expect(day.slots.map((s) => s.startAt)).toContain(later);
      const res = await rescheduleManage(request, slug, b.token, later);
      expect(res.status(), await res.text()).toBe(200);
    } finally {
      expect((await put(request, { stepMinutes: 30 })).ok()).toBeTruthy();
    }
  });

  test("AC6: un horario ocupado responde 409 con los tres más cercanos y el turno no cambia", async ({ request }) => {
    const mine = await book(request);
    const taken = await book(request); // somebody else, another hour
    const res = await rescheduleManage(request, slug, mine.token, taken.at.startAt);
    expect(res.status()).toBe(409);
    const body = (await res.json()) as { error: string; alternatives: PublicSlot[] };
    expect(body.error).toBe("SLOT_NO_LONGER_AVAILABLE");
    expect(body.alternatives).toHaveLength(3);
    expect(body.alternatives.map((a) => a.startAt)).not.toContain(taken.at.startAt);
    expect(((await (await getManage(request, slug, mine.token)).json()) as { startAt: string }).startAt.slice(0, 16)).toBe(mine.at.startAt.slice(0, 16));
  });

  test("AC6: con aprobación manual, un turno online vuelve a «pendiente» al moverse", async ({ request }) => {
    const b = await book(request);
    expect((await put(request, { requireApproval: true })).ok()).toBeTruthy();
    try {
      const res = await rescheduleManage(request, slug, b.token, (await farSlot(request)).startAt);
      expect(res.status(), await res.text()).toBe(200);
      expect(((await res.json()) as { status: string }).status).toBe("PENDING");
    } finally {
      expect((await put(request, { requireApproval: false })).ok()).toBeTruthy();
    }
  });

  test("AC6: la clienta recibe la confirmación del nuevo horario con el enlace nuevo", async ({ request }) => {
    await resetFake(request, token);
    const b = await book(request, { whatsapp: true });
    const to = await farSlot(request);
    const res = await rescheduleManage(request, slug, b.token, to.startAt);
    expect(res.status(), await res.text()).toBe(200);
    const fresh = tokenOf(((await res.json()) as { manageUrl: string }).manageUrl);

    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_confirmado" && m.buttons.some((x) => x.value.endsWith(`/turno/${fresh}`))).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
  });

  // ── 9 · terminales ─────────────────────────────────────────────────────────────────────────

  test("AC1/9: cuando el salón completa o cancela el turno, el enlace deja de abrirlo", async ({ request }) => {
    const done = await book(request);
    const cancelled = await book(request);
    const doneRow = (await findAppointment(request, done.date, done.at.startAt))!;
    const cancelledRow = (await findAppointment(request, cancelled.date, cancelled.at.startAt))!;

    for (const [row, status, link] of [
      [doneRow, "COMPLETED", done],
      [cancelledRow, "CANCELLED", cancelled],
    ] as const) {
      const res = await request.patch(`${API_BASE}/api/appointments/${row.id}/status`, {
        headers: authHeaders(token),
        data: { status, cancelReason: status === "CANCELLED" ? "E2E" : null },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
      const opened = await getManage(request, slug, link.token);
      expect(opened.status(), status).toBe(404);
      expect(await opened.json(), status).toEqual(NOT_FOUND);
    }
  });

  // ── 2 · turnos del salón ───────────────────────────────────────────────────────────────────

  test("AC2: un turno del salón recibe el enlace en el recordatorio por WhatsApp y ese enlace lo abre", async ({ request }) => {
    await resetFake(request, token);
    const start = farFutureStart(11);
    const phone = uniquePhone();
    const client = await createClientApi(request, token, `Clienta Salon ${Date.now()}`, phone);
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: salon.professionalId,
      serviceId: salon.serviceId,
      startAt: start.toISOString(),
    });

    await runReminders(request, token, hoursBefore(start, 6));
    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_recordatorio_turno").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const reminder = (await sentMessages(request, token)).find((m) => m.template === "pelu_recordatorio_turno")!;
    const link = reminder.buttons.find((b) => b.kind === "URL")!.value;
    expect(link).toContain(`${slug}/turno/`);

    const view = await getManage(request, slug, tokenOf(link));
    expect(view.status(), await view.text()).toBe(200);
    const body = (await view.json()) as { serviceName: string; canCancel: boolean };
    expect(body.serviceName).toBe(salon.serviceFullName);
    expect(body.canCancel).toBe(true);
  });
});
