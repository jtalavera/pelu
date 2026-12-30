import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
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
  confirmBooking,
  getPublicDay,
  lastOtp,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniqueDocument,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";
import {
  createClientApi,
  enableWhatsAppFlags,
  getClientApi,
  resetFake,
  restoreWhatsAppFlags,
  sentEmails,
  sentMessages,
} from "../fixtures/whatsapp";

// HU-RSV-05 · Confirmar con datos y verificar el celular (A4a: API; el formulario llega con A4b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el API se llama SIN sesión, como una clienta; el código se lee con el soporte de e2e):
//  1 datos ............... celular normalizado (`0981 123 456`, `981123456`, `+595…`) y rechazo de uno inválido; email, nota (200) y términos
//  2 consentimiento ...... la casilla queda registrada en la clienta nueva (fuente y fecha) solo si se marcó
//  3 canal y código ...... WhatsApp por defecto, alternativa email; 6 dígitos; espera de reenvío; 5 intentos
//                          (vencimiento a los 10 min y tope de 3 por hora por celular: JUnit, por el tiempo que llevan)
//  4 sin WhatsApp ........ 409 OTP_CHANNEL_UNAVAILABLE y sigue valiendo pedirlo por email
//  5 límites ............. campo trampa, espera de reenvío y máximo de turnos futuros por celular
//  6 confirmación ........ crea el turno; si ya no está libre, 409 con los tres horarios más cercanos; dos a la vez: gana una
//  7 revalidaciones ...... pasado, fuera del horizonte, profesional que no atiende, servicio no reservable, «Cualquiera» no permitido
//  8 clienta ............. se vincula solo si coinciden teléfono y CI o RUC (HU-144; el nombre no cuenta y no se toca su ficha); si no, se crea con RESERVA_ONLINE
//  9 contacto del turno .. el aviso va al celular de la reserva (JUnit verifica los campos del turno)
// 10 turno ............... PENDING o CONFIRMED según la configuración del salón; aparece en la agenda
// 11 pantalla de éxito ... es de A4b (el enlace de gestión llega con A5)
// 12 mensaje ............. con enlace de gestión: WhatsApp con consentimiento; sin enlace: email con el mismo contenido
// 13 privacidad .......... un código de un celular desconocido da la misma respuesta que uno equivocado; nada revela si existía la clienta
// 14 errores ............. OTP_INVALID, OTP_ATTEMPTS_EXCEEDED, OTP_CHANNEL_UNAVAILABLE, SLOT_NO_LONGER_AVAILABLE, BOOKING_LIMIT_REACHED, RATE_LIMITED
// Auditoría: el alta online queda en audit_log (recurso `appointments`, operación `create`).

test.describe.configure({ mode: "serial" });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const TENANT_ID = 1;

test.describe("HU-RSV-05 · Reserva con código de verificación", () => {
  let token: string;
  let salon: SeededSalon;
  let beto: number; // second professional, same service
  let slug: string;
  let day: string; // a day with room

  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  /** Every free start of `date` for a professional, as a stranger sees them. */
  async function slotsOf(request: APIRequestContext, professionalId: number | null, date = day) {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** Asks for a code by `channel` and returns it (read through the e2e support). */
  async function codeFor(request: APIRequestContext, phone: string, channel: "WHATSAPP" | "EMAIL" = "WHATSAPP", email?: string) {
    const res = await requestOtp(request, slug, { phone, channel, email: email ?? null });
    expect(res.status(), await res.text()).toBe(200);
    return (await lastOtp(request, token, phone)).code;
  }

  const confirm = (request: APIRequestContext, phone: string, code: string, slot: PublicSlot, extra: Record<string, unknown> = {}) =>
    confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: slot.startAt,
      fullName: "Cliente Online",
      phone,
      code,
      ...extra,
    });

  async function appointmentsOf(request: APIRequestContext, date = day) {
    const res = await request.get(
      `${API_BASE}/api/appointments?from=${date}T00:00:00Z&to=${addDays(date, 2)}T00:00:00Z`,
      { headers: authHeaders(token) },
    );
    expect(res.ok(), await res.text()).toBeTruthy();
    const all = (await res.json()) as Array<{ id: number; status: string; startAt: string; clientId: number | null; professionalId: number }>;
    return all.filter((a) => a.professionalId === salon.professionalId || a.professionalId === beto); // other specs share the demo salon
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    await resetFake(request, token);

    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const other = await apiPostJson<{ id: number }>(request, token, "/api/professionals", {
      fullName: `E2E Beto ${Date.now()}`,
      phone: null,
      email: null,
      photoDataUrl: null,
    });
    beto = other.id;
    await putProfessionalSchedules(request, token, beto, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] },
        { id: beto, bookable: true, serviceIds: [salon.serviceId] },
      ],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("otp");
    const res = await put(request, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      maxFutureAppointments: 10,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    day = addDays(salonToday(), 3);
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  // ── 1 · datos ──────────────────────────────────────────────────────────────────────────────

  test("AC1: el celular se normaliza (las tres formas habituales dan el mismo número) y uno inválido se rechaza", async ({ request }) => {
    const digits = uniquePhone().replace(/\D/g, "").slice(1); // 981xxxxxx
    const res = await requestOtp(request, slug, { phone: `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` });
    expect(res.status(), await res.text()).toBe(200);

    // Read back through the other two spellings: the same number, so the same code.
    const a = await lastOtp(request, token, `0${digits}`);
    const b = await lastOtp(request, token, digits);
    const c = await lastOtp(request, token, `+595${digits}`);
    expect(a.code).toMatch(/^\d{6}$/);
    expect([b.code, c.code]).toEqual([a.code, a.code]);

    const bad = await requestOtp(request, slug, { phone: "12" });
    expect(bad.status()).toBe(400);
    expect(await bad.text()).toContain("INVALID_PHONE");
  });

  test("AC1: términos, nombre, nota de 200 caracteres y email se validan", async ({ request }) => {
    const phone = uniquePhone();
    const code = await codeFor(request, phone);
    const slot = (await slotsOf(request, salon.professionalId))[0];
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ termsAccepted: false }, "TERMS_REQUIRED"],
      [{ fullName: "A" }, "INVALID_NAME"],
      [{ note: "x".repeat(201) }, "NOTE_TOO_LONG"],
      [{ email: "no-es-un-email" }, "INVALID_EMAIL"],
    ];
    for (const [extra, expected] of cases) {
      const res = await confirm(request, phone, code, slot, extra);
      expect(res.status(), expected).toBe(400);
      expect(await res.text(), expected).toContain(expected);
    }
  });

  // ── 2/3 · consentimiento, canal y código ───────────────────────────────────────────────────

  test("AC3: el código sale por WhatsApp por defecto, con 6 dígitos, y la respuesta no lo trae", async ({ request }) => {
    await resetFake(request, token);
    const phone = uniquePhone();
    const res = await requestOtp(request, slug, { phone });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    // (the e2e backend shortens the resend wait to 2 s; the real one is 60 s and is covered by JUnit)
    expect(body).toEqual({ available: true, channel: "WHATSAPP", expiresInSeconds: 600, resendAfterSeconds: 2 });

    const { code } = await lastOtp(request, token, phone);
    expect(code).toMatch(/^\d{6}$/);
    const sent = (await sentMessages(request, token)).filter((m) => m.template === "pelu_codigo_verificacion");
    expect(sent).toHaveLength(1);
    expect(sent[0].bodyParameters).toEqual([code]);
  });

  test("AC3: la alternativa es el email (necesita uno) y no sale nada por WhatsApp", async ({ request }) => {
    await resetFake(request, token);
    const phone = uniquePhone();
    const noEmail = await requestOtp(request, slug, { phone, channel: "EMAIL" });
    expect(noEmail.status()).toBe(400);
    expect(await noEmail.text()).toContain("INVALID_EMAIL");

    const res = await requestOtp(request, slug, { phone, channel: "EMAIL", email: "clienta@example.com" });
    expect(res.status(), await res.text()).toBe(200);
    expect(((await res.json()) as { channel: string }).channel).toBe("EMAIL");
    expect((await lastOtp(request, token, phone)).channel).toBe("EMAIL");
    expect((await sentMessages(request, token)).filter((m) => m.template === "pelu_codigo_verificacion")).toHaveLength(0);
  });

  test("AC3/5: un segundo código antes de la espera de reenvío se rechaza (RATE_LIMITED)", async ({ request }) => {
    const phone = uniquePhone();
    await codeFor(request, phone);
    const again = await requestOtp(request, slug, { phone });
    expect(again.status()).toBe(429);
    expect(await again.text()).toContain("RATE_LIMITED");
  });

  test("AC3/14: un código equivocado cuenta un intento y a los 5 ni el correcto sirve (OTP_ATTEMPTS_EXCEEDED)", async ({ request }) => {
    const phone = uniquePhone();
    const code = await codeFor(request, phone);
    const wrong = code === "000000" ? "111111" : "000000";
    const slot = (await slotsOf(request, salon.professionalId))[0];

    for (let i = 0; i < 5; i++) {
      const res = await confirm(request, phone, wrong, slot);
      expect(res.status()).toBe(400);
      expect(await res.text()).toContain("OTP_INVALID");
    }
    const right = await confirm(request, phone, code, slot);
    expect(right.status()).toBe(400);
    expect(await right.text()).toContain("OTP_ATTEMPTS_EXCEEDED");
    expect(await appointmentsOf(request)).toEqual([]); // nothing was booked
  });

  test("AC4: sin WhatsApp responde 409 OTP_CHANNEL_UNAVAILABLE y el email sigue funcionando", async ({ request }) => {
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, true); // the booking itself stays on
    try {
      const phone = uniquePhone();
      const res = await requestOtp(request, slug, { phone });
      expect(res.status()).toBe(409);
      expect(await res.text()).toContain("OTP_CHANNEL_UNAVAILABLE");

      const viaEmail = await requestOtp(request, slug, { phone, channel: "EMAIL", email: "clienta@example.com" });
      expect(viaEmail.status(), await viaEmail.text()).toBe(200);
    } finally {
      await enableWhatsAppFlags(request);
    }
  });

  // ── 5 · límites ────────────────────────────────────────────────────────────────────────────

  test("AC5: el campo trampa responde como éxito sin enviar ni crear nada", async ({ request }) => {
    await resetFake(request, token);
    const phone = uniquePhone();
    const res = await requestOtp(request, slug, { phone, website: "http://spam.example" });
    expect(res.status()).toBe(200);
    expect(await sentMessages(request, token)).toHaveLength(0);

    const slot = (await slotsOf(request, salon.professionalId))[0];
    const confirmed = await confirm(request, phone, "123456", slot, { website: "x" });
    expect(confirmed.status()).toBe(200);
    expect(await appointmentsOf(request)).toEqual([]);
  });

  test("AC5: un celular no puede tener más turnos futuros que el máximo del salón (BOOKING_LIMIT_REACHED)", async ({ request }) => {
    expect((await put(request, { maxFutureAppointments: 1 })).ok()).toBeTruthy();
    try {
      const phone = uniquePhone();
      const slots = await slotsOf(request, salon.professionalId, addDays(day, 5));
      const first = await confirm(request, phone, await codeFor(request, phone), slots[0]);
      expect(first.status(), await first.text()).toBe(200);

      await sleep(2_200); // the resend wait of the e2e backend
      const second = await confirm(request, phone, await codeFor(request, phone), slots[4]);
      expect(second.status()).toBe(409);
      expect(await second.text()).toContain("BOOKING_LIMIT_REACHED");
    } finally {
      expect((await put(request, { maxFutureAppointments: 10 })).ok()).toBeTruthy();
    }
  });

  // ── 6/10 · confirmación y turno ────────────────────────────────────────────────────────────

  test("AC6/10: confirmar con el código crea el turno confirmado, lo muestra la agenda y queda auditado", async ({ request }) => {
    const phone = uniquePhone();
    const code = await codeFor(request, phone);
    const slot = (await slotsOf(request, salon.professionalId))[0];

    const res = await confirm(request, phone, code, slot, { fullName: "María Online", email: "maria@example.com", note: "Primera vez" });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ available: true, status: "CONFIRMED", serviceName: salon.serviceFullName, date: day, time: slot.time });
    expect(Object.keys(body)).not.toContain("id"); // nothing to enumerate

    const appointment = (await appointmentsOf(request)).find((a) => a.startAt.startsWith(slot.startAt.slice(0, 16)));
    expect(appointment, "el turno aparece en la agenda").toBeTruthy();
    expect(appointment!.status).toBe("CONFIRMED");

    const audit = await auditRowsApi(request, token, "appointments");
    expect(audit.some((r) => r.operation === "create" && r.entityId === String(appointment!.id))).toBe(true);

    // The code works once.
    const again = await confirm(request, phone, code, (await slotsOf(request, salon.professionalId))[3]);
    expect(again.status()).toBe(400);
    expect(await again.text()).toContain("OTP_INVALID");
  });

  test("AC10: con aprobación manual queda pendiente", async ({ request }) => {
    expect((await put(request, { requireApproval: true })).ok()).toBeTruthy();
    try {
      const phone = uniquePhone();
      const slot = (await slotsOf(request, salon.professionalId, addDays(day, 1)))[0];
      const res = await confirm(request, phone, await codeFor(request, phone), slot);
      expect(res.status(), await res.text()).toBe(200);
      expect(((await res.json()) as { status: string }).status).toBe("PENDING");
    } finally {
      expect((await put(request, { requireApproval: false })).ok()).toBeTruthy();
    }
  });

  test("AC6/14: si el horario ya no está libre, 409 con los tres más cercanos y el código sigue sirviendo", async ({ request }) => {
    const date = addDays(day, 2);
    const slots = await slotsOf(request, salon.professionalId, date);
    const target = slots[4];

    const p1 = uniquePhone();
    const p2 = uniquePhone();
    const c1 = await codeFor(request, p1);
    const c2 = await codeFor(request, p2);
    expect((await confirm(request, p1, c1, target, { fullName: "Primera Persona" })).status()).toBe(200);

    const lost = await confirm(request, p2, c2, target, { fullName: "Segunda Persona" });
    expect(lost.status()).toBe(409);
    const body = (await lost.json()) as { error: string; alternatives: PublicSlot[] };
    expect(body.error).toBe("SLOT_NO_LONGER_AVAILABLE");
    expect(body.alternatives).toHaveLength(3);
    expect(body.alternatives.map((a) => a.startAt)).not.toContain(target.startAt);

    // The same code books one of the alternatives.
    const retry = await confirm(request, p2, c2, body.alternatives[0], { fullName: "Segunda Persona" });
    expect(retry.status(), await retry.text()).toBe(200);
  });

  test("AC6: dos confirmaciones simultáneas del mismo horario: gana exactamente una", async ({ request }) => {
    const date = addDays(day, 4);
    const target = (await slotsOf(request, salon.professionalId, date))[6];
    const p1 = uniquePhone();
    const p2 = uniquePhone();
    const c1 = await codeFor(request, p1);
    const c2 = await codeFor(request, p2);

    const [r1, r2] = await Promise.all([
      confirm(request, p1, c1, target, { fullName: "Persona Uno" }),
      confirm(request, p2, c2, target, { fullName: "Persona Dos" }),
    ]);
    expect([r1.status(), r2.status()].sort()).toEqual([200, 409]);
    const same = (await appointmentsOf(request, date)).filter((a) => a.startAt.startsWith(target.startAt.slice(0, 16)) && a.professionalId === salon.professionalId);
    expect(same).toHaveLength(1);
  });

  // ── 7 · revalidaciones ─────────────────────────────────────────────────────────────────────

  test("AC7: el servidor vuelve a comprobar todo: pasado, horizonte, profesional, servicio y «Cualquiera»", async ({ request }) => {
    const phone = uniquePhone();
    const code = await codeFor(request, phone);
    const slot = (await slotsOf(request, salon.professionalId))[0];

    const past = await confirm(request, phone, code, { ...slot, startAt: new Date(Date.now() - 86_400_000).toISOString() });
    expect(past.status()).toBe(409);
    expect(await past.text()).toContain("SLOT_NO_LONGER_AVAILABLE");

    const far = await confirm(request, phone, code, { ...slot, startAt: new Date(Date.now() + 90 * 86_400_000).toISOString() });
    expect(far.status()).toBe(409);

    const noService = await confirm(request, phone, code, slot, { serviceId: 999_999_999 });
    expect(noService.status()).toBe(404);
    expect(await noService.text()).toContain("BOOKING_SERVICE_NOT_FOUND");

    const noProfessional = await confirm(request, phone, code, slot, { professionalId: 999_999_999 });
    expect(noProfessional.status()).toBe(404);
    expect(await noProfessional.text()).toContain("BOOKING_PROFESSIONAL_NOT_FOUND");

    const any = await confirm(request, phone, code, slot, { professionalId: null });
    expect(any.status()).toBe(400);
    expect(await any.text()).toContain("BOOKING_PROFESSIONAL_REQUIRED");
  });

  test("AC7/D6: con «Cualquiera» se asigna a la profesional con menos turnos ese día", async ({ request }) => {
    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
    try {
      const date = addDays(day, 6);
      // The first professional already has one turno that day.
      const busy = (await slotsOf(request, salon.professionalId, date))[10];
      const pA = uniquePhone();
      expect((await confirm(request, pA, await codeFor(request, pA), busy, { fullName: "Ocupa A Ana" })).status()).toBe(200);

      const pB = uniquePhone();
      const target = (await slotsOf(request, null, date))[0];
      const res = await confirmBooking(request, slug, {
        serviceId: salon.serviceId,
        professionalId: null,
        startAt: target.startAt,
        fullName: "Cualquiera Persona",
        phone: pB,
        code: await codeFor(request, pB),
      });
      expect(res.status(), await res.text()).toBe(200);
      const mine = (await appointmentsOf(request, date)).find((a) => a.startAt.startsWith(target.startAt.slice(0, 16)));
      expect(mine?.professionalId).toBe(beto);
    } finally {
      expect((await put(request, { allowAnyProfessional: false })).ok()).toBeTruthy();
    }
  });

  // ── 8 · clienta ────────────────────────────────────────────────────────────────────────────

  test("AC8 (HU-144): se vincula a la clienta existente solo si coinciden celular y CI o RUC, sin tocar su ficha", async ({ request }) => {
    const phone = uniquePhone();
    const ci = uniqueDocument();
    const existing = await createClientApi(request, token, "Lucía Romero", phone, ci);
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 7));

    // Another name, same phone and CI: the name decides nothing, she is the client on file.
    const linked = await confirm(request, phone, await codeFor(request, phone), slots[0], { fullName: "Lu Romero Benítez", document: ci, email: "otro@example.com", whatsappOptIn: true });
    expect(linked.status(), await linked.text()).toBe(200);
    const apt = (await appointmentsOf(request, addDays(day, 7))).find((a) => a.startAt.startsWith(slots[0].startAt.slice(0, 16)));
    expect(apt!.clientId).toBe(existing.id);
    const after = await getClientApi(request, token, existing.id);
    expect(after.whatsappOptIn).toBe(false); // her file was not touched
    expect(after.phone).toBe(phone);
    expect(after.fullName).toBe("LUCÍA ROMERO");

    // The same verified phone and name with ANOTHER document is a different person: a new client.
    await sleep(2_200);
    const other = await confirm(request, phone, await codeFor(request, phone), slots[2], { fullName: "Lucía Romero", document: uniqueDocument() });
    expect(other.status(), await other.text()).toBe(200);
    const apt2 = (await appointmentsOf(request, addDays(day, 7))).find((a) => a.startAt.startsWith(slots[2].startAt.slice(0, 16)));
    expect(apt2!.clientId).not.toBe(existing.id);
    expect((await getClientApi(request, token, apt2!.clientId!)).fullName).toBe("LUCÍA ROMERO");
  });

  test("AC8 (HU-144): mismo CI con otro celular, o una ficha desactivada, no se reutilizan; un RUC se archiva como RUC", async ({ request }) => {
    const phone = uniquePhone();
    const ci = uniqueDocument();
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 10));
    const clientOfSlot = async (slot: PublicSlot) => {
      const a = (await appointmentsOf(request, addDays(day, 10))).find((x) => x.startAt.startsWith(slot.startAt.slice(0, 16)))!;
      return a.clientId!;
    };

    // Same document, ANOTHER phone: not the same person.
    const owner = await createClientApi(request, token, "Dueña del CI", uniquePhone(), ci);
    const otherPhone = uniquePhone();
    const r1 = await confirm(request, otherPhone, await codeFor(request, otherPhone), slots[0], { fullName: "Otra Persona", document: ci });
    expect(r1.status(), await r1.text()).toBe(200);
    expect(await clientOfSlot(slots[0])).not.toBe(owner.id);

    // A deactivated ficha with the same phone and CI is not used: a new one is filed.
    const gonePhone = uniquePhone();
    const goneCi = uniqueDocument();
    const gone = await createClientApi(request, token, "Ficha Desactivada", gonePhone, goneCi);
    const off = await request.post(`${API_BASE}/api/clients/${gone.id}/deactivate`, { headers: authHeaders(token) });
    expect(off.ok(), await off.text()).toBeTruthy();
    await sleep(2_200);
    const r2 = await confirm(request, gonePhone, await codeFor(request, gonePhone), slots[2], { fullName: "Ficha Desactivada", document: goneCi });
    expect(r2.status(), await r2.text()).toBe(200);
    expect(await clientOfSlot(slots[2])).not.toBe(gone.id);

    // A document written like a RUC (digits-hyphen-digit) is filed as a RUC; any other is a CI.
    const rucPhone = uniquePhone();
    await sleep(2_200);
    const r3 = await confirm(request, rucPhone, await codeFor(request, rucPhone), slots[4], { fullName: "Con RUC", document: "80000005-6" });
    expect(r3.status(), await r3.text()).toBe(200);
    const withRuc = await getClientApi(request, token, await clientOfSlot(slots[4]));
    expect(withRuc.ruc).toBe("80000005-6");
    const ciClient = await getClientApi(request, token, await clientOfSlot(slots[0]));
    expect(ciClient.ruc).toBeNull();
  });

  test("AC8 (HU-144): con código por email solo se reutiliza la ficha si tiene ese mismo email (el código no prueba el celular)", async ({ request }) => {
    const phone = uniquePhone();
    const ci = uniqueDocument();
    const existing = await apiPostJson<{ id: number }>(request, token, "/api/clients", {
      fullName: "Marta Gómez",
      phone,
      email: "marta@example.com",
      ruc: null,
      identityDocumentNumber: ci,
      identityDocumentType: "CEDULA_PARAGUAYA",
    });
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 11));
    const clientOfSlot = async (slot: PublicSlot) => {
      const a = (await appointmentsOf(request, addDays(day, 11))).find((x) => x.startAt.startsWith(slot.startAt.slice(0, 16)))!;
      return a.clientId!;
    };

    // Someone who knows her phone and CI, but receives the code at HIS email: her ficha is not used.
    const intruder = await confirm(request, phone, await codeFor(request, phone, "EMAIL", "intruso@example.com"), slots[0], {
      fullName: "Intruso",
      document: ci,
      email: "intruso@example.com",
    });
    expect(intruder.status(), await intruder.text()).toBe(200);
    expect(await clientOfSlot(slots[0])).not.toBe(existing.id);

    // She herself, with the code sent to the email on her ficha (any letter case): her ficha.
    await sleep(2_200);
    const herself = await confirm(request, phone, await codeFor(request, phone, "EMAIL", "Marta@Example.com"), slots[2], {
      fullName: "Marta G.",
      document: ci,
      email: "Marta@Example.com",
    });
    expect(herself.status(), await herself.text()).toBe(200);
    expect(await clientOfSlot(slots[2])).toBe(existing.id);
  });

  test("AC8 (HU-144): el CI o RUC es obligatorio y se rechaza lo mal escrito sin gastar el código", async ({ request }) => {
    const phone = uniquePhone();
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 9));
    const code = await codeFor(request, phone);
    for (const bad of [undefined, "", "  ", "12", "41@23456"]) {
      const res = await confirm(request, phone, code, slots[0], { document: bad });
      expect(res.status(), `document=${String(bad)}`).toBe(400);
      expect(await res.text()).toContain("INVALID_DOCUMENT");
    }
    // The same code still works with a valid document.
    const ok = await confirm(request, phone, code, slots[0], { document: "4.123.456" });
    expect(ok.status(), await ok.text()).toBe(200);
  });

  test("AC2/8: una clienta nueva queda con canal RESERVA_ONLINE y el consentimiento solo si marcó la casilla", async ({ request }) => {
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 8));
    const consenting = uniquePhone();
    const silent = uniquePhone();

    const yes = await confirm(request, consenting, await codeFor(request, consenting), slots[0], { fullName: "Con Consentimiento", whatsappOptIn: true });
    const no = await confirm(request, silent, await codeFor(request, silent), slots[2], { fullName: "Sin Consentimiento", whatsappOptIn: false });
    expect(yes.status(), await yes.text()).toBe(200);
    expect(no.status(), await no.text()).toBe(200);

    const appts = await appointmentsOf(request, addDays(day, 8));
    const clientOf = async (slot: PublicSlot) => {
      const a = appts.find((x) => x.startAt.startsWith(slot.startAt.slice(0, 16)))!;
      return getClientApi(request, token, a.clientId!);
    };
    const withConsent = await clientOf(slots[0]);
    expect(withConsent.acquisitionChannel).toBe("RESERVA_ONLINE");
    expect(withConsent.whatsappOptIn).toBe(true);
    expect(withConsent.whatsappOptInSource).toBe("ONLINE_BOOKING");
    expect(withConsent.whatsappOptInAt).toBeTruthy();
    expect((await clientOf(slots[2])).whatsappOptIn).toBe(false);
  });

  test("AC2: el consentimiento de WhatsApp no vale cuando el celular se verificó por email", async ({ request }) => {
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 9));
    const phone = uniquePhone();
    const code = await codeFor(request, phone, "EMAIL", "porcorreo@example.com");
    const res = await confirm(request, phone, code, slots[0], { fullName: "Por Correo", email: "porcorreo@example.com", whatsappOptIn: true });
    expect(res.status(), await res.text()).toBe(200);
    const apt = (await appointmentsOf(request, addDays(day, 9))).find((a) => a.startAt.startsWith(slots[0].startAt.slice(0, 16)));
    expect((await getClientApi(request, token, apt!.clientId!)).whatsappOptIn).toBe(false);
  });

  // ── 12 · mensaje ───────────────────────────────────────────────────────────────────────────

  test("AC12: con consentimiento la confirmación va por WhatsApp al celular de la reserva; con solo email, por email", async ({ request }) => {
    await resetFake(request, token);
    const slots = await slotsOf(request, salon.professionalId, addDays(day, 10));
    const withConsent = uniquePhone();
    const res = await confirm(request, withConsent, await codeFor(request, withConsent), slots[0], { fullName: "Aviso WhatsApp", whatsappOptIn: true });
    expect(res.status(), await res.text()).toBe(200);

    await expect
      .poll(async () => (await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_confirmado").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const msg = (await sentMessages(request, token)).find((m) => m.template === "pelu_turno_confirmado")!;
    expect(msg.to.replace(/\D/g, "")).toBe(`595${withConsent.replace(/\D/g, "").slice(1)}`);
    expect(msg.bodyParameters[0]).toBe("Aviso"); // first name only
    expect(msg.buttons).toHaveLength(1);

    // Without consent but with an email, the same content goes by email.
    await resetFake(request, token);
    const emailOnly = uniquePhone();
    const res2 = await confirm(request, emailOnly, await codeFor(request, emailOnly, "EMAIL", "solo-email@example.com"), slots[2], { fullName: "Aviso Correo", email: "solo-email@example.com" });
    expect(res2.status(), await res2.text()).toBe(200);
    await expect
      .poll(async () => (await sentEmails(request, token)).filter((e) => e.to === "solo-email@example.com").length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const email = (await sentEmails(request, token)).find((e) => e.to === "solo-email@example.com")!;
    expect(email.body).toContain(salon.serviceFullName);
    expect((await sentMessages(request, token)).filter((m) => m.template === "pelu_turno_confirmado")).toHaveLength(0);
  });

  // ── 13 · privacidad ────────────────────────────────────────────────────────────────────────

  test("AC13: pedir el código con un celular conocido o desconocido responde igual, y un código de un celular que nunca pidió uno da OTP_INVALID", async ({ request }) => {
    const known = uniquePhone();
    await createClientApi(request, token, "Conocida Cliente", known);
    const unknown = uniquePhone();
    const a = await requestOtp(request, slug, { phone: known });
    const b = await requestOtp(request, slug, { phone: unknown });
    expect(a.status()).toBe(b.status());
    expect(await a.json()).toEqual(await b.json());

    const slot = (await slotsOf(request, salon.professionalId))[0];
    const never = await confirm(request, uniquePhone(), "123456", slot);
    expect(never.status()).toBe(400);
    expect(await never.text()).toContain("OTP_INVALID");
  });
});
