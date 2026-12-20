import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  calendarVisibleWeekSlotIso,
  createAppointmentApi,
  loginAsDemoApi,
  loginPlatformAdminApi,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { setBookingSettings, uniqueSlug } from "../fixtures/booking";
import { putSalonQuota, resetQuotas, salonQuota } from "../fixtures/quotas";
import {
  BOOKING_FLAG,
  WHATSAPP_FLAG,
  createClientApi,
  enableWhatsAppFlags,
  resetFake,
  restoreWhatsAppFlags,
  sentEmails,
  sentMessages,
  setConsentApi,
  setManageLinks,
  uniqueRecipient,
} from "../fixtures/whatsapp";

// HU-WAP-04 · criterio 10: el salón cambia o cancela un turno desde la agenda y la clienta se entera
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
//  10a nueva hora ................. confirmación nueva (plantilla «confirmado») con la hora nueva
//  10b otro profesional / servicio  la misma hora, pero cambió lo que la clienta espera: avisa
//  10c dos cambios seguidos ....... son dos avisos, el segundo no se descarta por repetido
//  10d nada relevante cambió ...... no avisa (mismo horario, profesional y servicio)
//  10e cancelación del salón ...... plantilla «cancelado», con el enlace para reservar de nuevo
//  10f otro estado (en curso) ..... no avisa
//  10g sin consentimiento ......... va por email
//  10h cupo mensual de WhatsApp ... agotado, el aviso sale por email y la edición se guarda igual
//  10i sin enlace de gestión ...... el aviso va por email, sin enlace, y la edición se guarda igual
//  8   crear un turno ............. sigue sin avisar (cubierto en hu-wap-04)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

/** The hour the notice shows: the salon's clock (Asunción), not the machine running the test. */
const salonTime = (iso: string) =>
  new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit", hour12: false }).format(
    new Date(iso),
  );

test.describe("HU-WAP-04 · Cambios del salón en el turno", () => {
  let token: string;
  let platformToken: string;
  let n = 0;

  test.beforeAll(async ({ request }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    platformToken = await loginPlatformAdminApi(request);
    await resetFake(request, token);
    await setManageLinks(request, token, true);
    await setBookingSettings(request, token, { slug: uniqueSlug("chg"), accepting: true });
    await resetQuotas(request, platformToken, TENANT_ID);
  });

  test.afterAll(async ({ request }) => {
    await resetQuotas(request, platformToken, TENANT_ID);
    await setManageLinks(request, token, true);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    await setTenantFeatureFlag(request, TENANT_ID, BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
  });

  type World = {
    to: ReturnType<typeof uniqueRecipient>;
    clientId: number;
    appointmentId: number;
    professionalId: number;
    serviceId: number;
    professionalName: string;
  };

  /** A client with phone, email and (unless told otherwise) consent, and a CONFIRMED turno at 11:00. */
  async function world(request: APIRequestContext, opts: { consent?: boolean } = {}): Promise<World> {
    const to = uniqueRecipient();
    const seed = await seedCategoryServiceProfessional(request, token);
    const name = `E2E Cambio ${Date.now()}${++n}`;
    // The turno is booked while the client has no contact: HU-110 confirms a turno the salon books,
    // and that confirmation must not count among the notices of the changes under test.
    const client = await createClientApi(request, token, name, null);
    const appt = await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      startAt: calendarVisibleWeekSlotIso(11, 0),
    });
    await request.put(`${API_BASE}/api/clients/${client.id}`, {
      headers: authHeaders(token),
      data: { fullName: name, phone: to.phoneForm, email: to.email, ruc: null },
    });
    if (opts.consent !== false) {
      expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    }
    const confirm = await request.patch(`${API_BASE}/api/appointments/${appt.id}/status`, {
      headers: authHeaders(token),
      data: { status: "CONFIRMED" },
    });
    expect(confirm.ok(), await confirm.text()).toBeTruthy();
    return {
      to,
      clientId: client.id,
      appointmentId: appt.id,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      professionalName: seed.professionalFullName,
    };
  }

  const edit = (request: APIRequestContext, w: World, body: { professionalId?: number; startAt?: string }) =>
    request.put(`${API_BASE}/api/appointments/${w.appointmentId}`, {
      headers: authHeaders(token),
      data: {
        clientId: w.clientId,
        professionalId: body.professionalId ?? w.professionalId,
        serviceId: w.serviceId,
        startAt: body.startAt ?? calendarVisibleWeekSlotIso(11, 0),
      },
    });

  const setStatus = (request: APIRequestContext, w: World, status: string) =>
    request.patch(`${API_BASE}/api/appointments/${w.appointmentId}/status`, {
      headers: authHeaders(token),
      data: { status },
    });

  const toMe = async (request: APIRequestContext, w: World) =>
    (await sentMessages(request, token)).filter((m) => m.to === w.to.phoneE164);
  const emailsToMe = async (request: APIRequestContext, w: World) =>
    (await sentEmails(request, token)).filter((e) => e.to === w.to.email);
  const quiet = () => new Promise((r) => setTimeout(r, 1500));

  /** The professional of a second, different person in the same salon (for the «otro profesional» case). */
  async function anotherProfessional(request: APIRequestContext): Promise<number> {
    const other = await seedCategoryServiceProfessional(request, token);
    return other.professionalId;
  }

  test("10a: una hora nueva envía una confirmación con la hora nueva", async ({ request }) => {
    const w = await world(request);
    const newStart = calendarVisibleWeekSlotIso(14, 0);
    const res = await edit(request, w, { startAt: newStart });
    expect(res.ok(), await res.text()).toBeTruthy();

    await expect.poll(async () => (await toMe(request, w)).length).toBe(1);
    const sent = (await toMe(request, w))[0];
    expect(sent.template).toBe("pelu_turno_confirmado");
    expect(sent.bodyParameters[4]).toBe(salonTime(newStart));
    expect(sent.buttons).toHaveLength(1);
    expect(sent.buttons[0].kind).toBe("URL");
    expect(await emailsToMe(request, w)).toHaveLength(0);
  });

  test("10b: otro profesional a la misma hora también avisa, con el profesional nuevo", async ({ request }) => {
    const w = await world(request);
    const otherId = await anotherProfessional(request);
    const res = await edit(request, w, { professionalId: otherId });
    expect(res.ok(), await res.text()).toBeTruthy();

    await expect.poll(async () => (await toMe(request, w)).length).toBe(1);
    const sent = (await toMe(request, w))[0];
    expect(sent.template).toBe("pelu_turno_confirmado");
    expect(sent.bodyParameters[4]).toBe(salonTime(calendarVisibleWeekSlotIso(11, 0)));
    expect(sent.bodyParameters[5]).not.toBe(w.professionalName);
  });

  test("10c: dos cambios seguidos de la misma hora son dos avisos", async ({ request }) => {
    const w = await world(request);
    const otherId = await anotherProfessional(request);
    expect((await edit(request, w, { professionalId: otherId })).ok()).toBeTruthy();
    expect((await edit(request, w, { professionalId: w.professionalId })).ok()).toBeTruthy();

    await expect.poll(async () => (await toMe(request, w)).length).toBe(2);
    const [first, second] = await toMe(request, w);
    expect(first.bodyParameters[5]).not.toBe(second.bodyParameters[5]);
    expect(second.bodyParameters[5]).toBe(w.professionalName);
  });

  test("10d: si nada relevante cambió no avisa", async ({ request }) => {
    const w = await world(request);
    expect((await edit(request, w, {})).ok()).toBeTruthy();
    await quiet();
    expect(await toMe(request, w)).toHaveLength(0);
    expect(await emailsToMe(request, w)).toHaveLength(0);
  });

  test("10e: cancelar desde la agenda envía el aviso de cancelado con el enlace para reservar de nuevo", async ({ request }) => {
    const w = await world(request);
    expect((await setStatus(request, w, "CANCELLED")).ok()).toBeTruthy();

    await expect.poll(async () => (await toMe(request, w)).length).toBe(1);
    const sent = (await toMe(request, w))[0];
    expect(sent.template).toBe("pelu_turno_cancelado_v2");
    expect(sent.bodyParameters).toHaveLength(4);
    expect(sent.buttons[0].value).not.toContain("/turno/");
  });

  test("10f: pasar el turno a «En curso» no avisa a la clienta", async ({ request }) => {
    const w = await world(request);
    expect((await setStatus(request, w, "IN_PROGRESS")).ok()).toBeTruthy();
    await quiet();
    expect(await toMe(request, w)).toHaveLength(0);
    expect(await emailsToMe(request, w)).toHaveLength(0);
  });

  test("10g: sin consentimiento de WhatsApp el aviso va por email", async ({ request }) => {
    const w = await world(request, { consent: false });
    expect((await edit(request, w, { startAt: calendarVisibleWeekSlotIso(15, 0) })).ok()).toBeTruthy();

    await expect.poll(async () => (await emailsToMe(request, w)).length).toBe(1);
    expect(await toMe(request, w)).toHaveLength(0);
  });

  test("10h: con el cupo mensual de WhatsApp agotado el aviso sale por email y el cambio se guarda", async ({ request }) => {
    const w = await world(request);
    // El cupo deja exactamente un envío más este mes: el primer aviso lo consume.
    const used = (await salonQuota(request, platformToken, TENANT_ID)).whatsappUsed;
    expect((await putSalonQuota(request, platformToken, TENANT_ID, used + 1, null)).ok()).toBeTruthy();
    const first = await world(request);
    expect((await edit(request, first, { startAt: calendarVisibleWeekSlotIso(14, 0) })).ok()).toBeTruthy();
    await expect.poll(async () => (await toMe(request, first)).length).toBe(1);

    const res = await edit(request, w, { startAt: calendarVisibleWeekSlotIso(14, 0) });
    expect(res.ok(), await res.text()).toBeTruthy();
    expect((await res.json()).startAt).toContain("T");

    await expect.poll(async () => (await emailsToMe(request, w)).length).toBe(1);
    expect(await toMe(request, w)).toHaveLength(0);
    await resetQuotas(request, platformToken, TENANT_ID);
  });

  test("10i: sin dirección de reservas ni enlace el aviso va por email, sin enlace, y el cambio se guarda", async ({ request }) => {
    const w = await world(request);
    await setManageLinks(request, token, false);
    try {
      const res = await edit(request, w, { startAt: calendarVisibleWeekSlotIso(15, 0) });
      expect(res.ok(), await res.text()).toBeTruthy();

      await expect.poll(async () => (await emailsToMe(request, w)).length).toBe(1);
      const mail = (await emailsToMe(request, w))[0];
      expect(mail.subject).toBe("Tu turno está confirmado");
      expect(mail.body).not.toContain("botón");
      expect(mail.body).not.toContain("/r/");
      // La plantilla de WhatsApp necesita un enlace: sin él no sale por WhatsApp.
      expect(await toMe(request, w)).toHaveLength(0);
    } finally {
      await setManageLinks(request, token, true);
    }
  });
});
