import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPutJson,
  authHeaders,
  loginAsDemoApi,
  loginPlatformAdminApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  createProfessionalWithLogin,
  getBookingAddressApi,
  getBookingCatalogApi,
  getBookingSettingsApi,
  getPublicBooking,
  putBookingAddressApi,
  putBookingCatalogApi,
  putBookingSettingsApi,
  putBookingSettingsRawApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
  type BookingCatalogApi,
  type BookingSettingsApi,
} from "../fixtures/booking";
import { WHATSAPP_FLAG, createClientApi, enableWhatsAppFlags, restoreWhatsAppFlags, setConsentApi } from "../fixtures/whatsapp";

// HU-RSV-02 · Configurar la reserva online (A2a: API)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio:
//  1 activación ............... «Aceptar reservas» enciende y apaga la página pública al instante
//  2 dirección propia ......... la fija SOLO la plataforma (RSV-02e): normalizada, formato, palabras reservadas, cada rechazo con su
//                               motivo; el salón no puede cambiarla (403); el duplicado entre salones: mt-isolation
//  3 servicios reservables .... casilla por servicio; solo servicios activos (nunca productos)
//  4 profesionales y servicios  qué servicios hace cada una; sin servicio no se puede ofrecer
//  5 «Cualquiera» ............. interruptor global del salón
//  6 reglas ................... anticipación, horizonte, paso, máximo de turnos: se guardan y se validan
//  7 aprobación ............... manual por defecto o automática, con horas para responder
//  8 cancelación .............. horas límite y texto de política (también rige para WhatsApp: ver hu-wap-06)
//  9 presentación ............. bienvenida y mostrar dirección / teléfono
// 10 avisos al salón .......... email de avisos (por defecto, el del negocio)
// 11 mensajes por WhatsApp .... cuántas clientas tienen consentimiento; solo con WHATSAPP_REMINDERS; el teléfono
//                               del salón exige uno cargado
// 12 teléfono en los mensajes . igual que el anterior
// 13 completitud .............. no se activa sin dirección, servicio, profesional y horario; dice qué falta
// 14 secretos del servidor .... PARCIAL: el e2e corre con el secreto de enlaces cargado, así que `BOOKING_NOT_CONFIGURED` y
//                               «WhatsApp no está configurado» se prueban solo con tests de unidad (BookingConfigTest)
// 15 dependencia de flags ..... sin ONLINE_BOOKING la configuración responde 403 ONLINE_BOOKING_DISABLED
//
// La pantalla tiene su propio spec (rsv-02b-pantalla-reservas-online.spec.ts); acá se prueba lo que el servidor garantiza.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-02 · Configurar la reserva online", () => {
  let token: string;
  let salon: SeededSalon;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
  });

  test.beforeEach(async ({ request }) => {
    await resetBookingSettings(request, token);
    await clearCatalog(request);
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await clearCatalog(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    await setBookingFlagGlobally(request, false);
    await restoreWhatsAppFlags(request);
  });

  async function clearCatalog(request: APIRequestContext) {
    const res = await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  const settings = async (request: APIRequestContext) => {
    const res = await getBookingSettingsApi(request, token);
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()) as BookingSettingsApi;
  };
  const catalog = async (request: APIRequestContext) =>
    (await (await getBookingCatalogApi(request, token)).json()) as BookingCatalogApi;
  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);
  const errorOf = async (res: { text(): Promise<string> }) => res.text();

  /** An address, one bookable service, her as the professional doing it, and working hours. */
  async function makeReady(request: APIRequestContext, slug = uniqueSlug("cfg")) {
    expect((await put(request, { slug })).ok()).toBeTruthy();
    const res = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return slug;
  }

  // ── Criterios 1 y 13: activación y completitud ──────────────────────────────────────────────

  test("AC13: no se puede activar sin lo mínimo y la respuesta dice qué falta", async ({ request }) => {
    const before = await settings(request);
    expect(before.acceptingBookings).toBe(false); // off by default
    expect(before.readiness.missing).toEqual(expect.arrayContaining(["SLUG", "SERVICE", "PROFESSIONAL"]));

    const refused = await put(request, { acceptingBookings: true });
    expect(refused.status()).toBe(409);
    expect(await errorOf(refused)).toContain("BOOKING_NOT_READY");
    expect((await settings(request)).acceptingBookings).toBe(false);

    await put(request, { slug: uniqueSlug("cfg") });
    expect((await settings(request)).readiness.missing).toEqual(expect.arrayContaining(["SERVICE", "PROFESSIONAL"]));
    expect((await settings(request)).readiness.missing).not.toContain("SLUG");
  });

  test("AC13: sin horario cargado de la profesional también falta algo (SCHEDULE)", async ({ request }) => {
    const other = await seedCategoryServiceProfessional(request, token); // a professional with no working hours
    await put(request, { slug: uniqueSlug("cfg") });
    const res = await putBookingCatalogApi(request, token, {
      serviceIds: [other.serviceId],
      professionals: [{ id: other.professionalId, bookable: true, serviceIds: [other.serviceId] }],
    });
    expect(res.ok(), await res.text()).toBeTruthy();

    expect((await settings(request)).readiness.missing).toEqual(["SCHEDULE"]);
    const refused = await put(request, { acceptingBookings: true });
    expect(refused.status()).toBe(409);
  });

  test("AC1: «Aceptar reservas» abre y cierra la página pública al instante", async ({ request }) => {
    const slug = await makeReady(request);
    expect((await settings(request)).readiness.ready).toBe(true);
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(false);

    const on = await put(request, { acceptingBookings: true });
    expect(on.ok(), await on.text()).toBeTruthy();
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(true);

    expect((await put(request, { acceptingBookings: false })).ok()).toBeTruthy();
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(false);
  });

  // ── Criterio 2: la dirección ────────────────────────────────────────────────────────────────

  test("AC2: la plataforma fija la dirección: se normaliza y arma el enlace", async ({ request }) => {
    const platform = await loginPlatformAdminApi(request);
    const slug = uniqueSlug("Mi-Salon").toUpperCase();
    const saved = await putBookingAddressApi(request, platform, TENANT_ID, slug);
    expect(saved.ok(), await saved.text()).toBeTruthy();
    expect(((await saved.json()) as { slug: string }).slug).toBe(slug.toLowerCase());

    // The salon sees it (read-only) in its own settings, and the platform can read it back.
    const s = await settings(request);
    expect(s.slug).toBe(slug.toLowerCase());
    expect(s.publicUrl).toMatch(new RegExp(`/r/${slug.toLowerCase()}$`));
    const read = await getBookingAddressApi(request, platform, TENANT_ID);
    expect(((await read.json()) as { publicUrl: string }).publicUrl).toMatch(new RegExp(`/r/${slug.toLowerCase()}$`));
  });

  test("AC2: cada dirección rechazada dice qué regla rompió (largo, formato o palabra reservada)", async ({ request }) => {
    const platform = await loginPlatformAdminApi(request);
    const slug = uniqueSlug("fija");
    expect((await putBookingAddressApi(request, platform, TENANT_ID, slug)).ok()).toBeTruthy();

    const cases: Array<[string, string]> = [
      ["ab", "BOOKING_SLUG_LENGTH_INVALID"],
      ["x".repeat(41), "BOOKING_SLUG_LENGTH_INVALID"],
      ["", "BOOKING_SLUG_LENGTH_INVALID"],
      // Enough letters, but not a valid shape: this is NOT a length problem.
      ["con espacios", "BOOKING_SLUG_FORMAT_INVALID"],
      ["tilde-ñ", "BOOKING_SLUG_FORMAT_INVALID"],
      ["-guion", "BOOKING_SLUG_FORMAT_INVALID"],
      ["salon_bella", "BOOKING_SLUG_FORMAT_INVALID"],
      // A word the app uses itself.
      ["admin", "BOOKING_SLUG_RESERVED"],
      ["reservas", "BOOKING_SLUG_RESERVED"],
    ];
    for (const [bad, code] of cases) {
      const res = await putBookingAddressApi(request, platform, TENANT_ID, bad);
      expect(res.status(), `«${bad}»`).toBe(400);
      expect(await errorOf(res), `«${bad}»`).toContain(code);
    }
    expect((await settings(request)).slug).toBe(slug); // none of those changed it
  });

  test("AC2: el administrador del salón no puede cambiar la dirección (403) y el resto de sus cambios la respetan", async ({
    request,
  }) => {
    const platform = await loginPlatformAdminApi(request);
    const slug = uniqueSlug("propia");
    expect((await putBookingAddressApi(request, platform, TENANT_ID, slug)).ok()).toBeTruthy();

    for (const attempt of [uniqueSlug("intento"), ""]) {
      const res = await putBookingSettingsRawApi(request, token, { slug: attempt });
      expect(res.status(), `«${attempt}»`).toBe(403);
      expect(await errorOf(res)).toContain("BOOKING_SLUG_PLATFORM_ONLY");
    }
    expect((await settings(request)).slug).toBe(slug);

    // Saving anything else keeps the address as it was.
    expect((await put(request, { minNoticeHours: 7 })).ok()).toBeTruthy();
    const after = await settings(request);
    expect(after.slug).toBe(slug);
    expect(after.minNoticeHours).toBe(7);
  });

  test("AC2: solo la plataforma llega al endpoint de la dirección (el salón recibe 403, sin sesión no entra)", async ({
    request,
  }) => {
    const asSalon = await request.put(`${API_BASE}/api/platform/tenants/${TENANT_ID}/booking-address`, {
      headers: authHeaders(token),
      data: { slug: uniqueSlug("colado") },
    });
    expect(asSalon.status()).toBe(403);
    expect((await getBookingAddressApi(request, token, TENANT_ID)).status()).toBe(403);

    const anonymous = await request.get(`${API_BASE}/api/platform/tenants/${TENANT_ID}/booking-address`);
    expect([401, 403]).toContain(anonymous.status()); // this app answers 403 to unauthenticated calls

    const platform = await loginPlatformAdminApi(request);
    const unknown = await putBookingAddressApi(request, platform, 99999999, uniqueSlug("nadie"));
    expect(unknown.status()).toBe(404);
    expect(await errorOf(unknown)).toContain("TENANT_NOT_FOUND");
  });

  // ── Criterios 3, 4 y 5: qué se reserva ──────────────────────────────────────────────────────

  test("AC3: nada se ofrece hasta que la administradora lo elige, y los productos nunca", async ({ request }) => {
    const c = await catalog(request);
    expect(c.services.find((x) => x.id === salon.serviceId)?.bookable).toBe(false);
    expect(c.professionals.find((x) => x.id === salon.professionalId)?.bookable).toBe(false);

    const bad = await putBookingCatalogApi(request, token, { serviceIds: [999_999_999], professionals: [] });
    expect(bad.status()).toBe(400);
    expect(await errorOf(bad)).toContain("BOOKING_SERVICE_INVALID");
  });

  test("AC4: cada profesional hace solo los servicios que se le asignan, y no puede ofrecerse sin ninguno", async ({
    request,
  }) => {
    const none = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [] }],
    });
    expect(none.status()).toBe(400);
    expect(await errorOf(none)).toContain("BOOKING_PROFESSIONAL_NO_SERVICES");

    await makeReady(request);
    const c = await catalog(request);
    const pro = c.professionals.find((x) => x.id === salon.professionalId)!;
    expect(pro.bookable).toBe(true);
    expect(pro.serviceIds).toEqual([salon.serviceId]);
    expect(pro.hasSchedule).toBe(true);
    expect(c.services.find((x) => x.id === salon.serviceId)?.bookable).toBe(true);
  });

  test("AC5: «Cualquiera» es un interruptor del salón, apagado por defecto", async ({ request }) => {
    expect((await settings(request)).allowAnyProfessional).toBe(false);
    await put(request, { allowAnyProfessional: true });
    expect((await settings(request)).allowAnyProfessional).toBe(true);
  });

  test("AC13: con las reservas abiertas no se puede dejar al salón sin nada que reservar", async ({ request }) => {
    await makeReady(request);
    await put(request, { acceptingBookings: true });

    const res = await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    expect(res.status()).toBe(409);
    expect(await errorOf(res)).toContain("BOOKING_NOT_READY");
    expect((await catalog(request)).services.find((x) => x.id === salon.serviceId)?.bookable).toBe(true); // unchanged
  });

  // ── Criterios 6 a 10: reglas, aprobación, cancelación, presentación y avisos ────────────────

  test("AC6: las reglas por defecto son las del spec y se pueden cambiar dentro de sus límites", async ({ request }) => {
    const d = await settings(request);
    expect([d.minNoticeHours, d.horizonDays, d.stepMinutes, d.maxFutureAppointments]).toEqual([2, 30, 30, 3]);

    const saved = await put(request, { minNoticeHours: 6, horizonDays: 60, stepMinutes: 15, maxFutureAppointments: 5 });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const s = await settings(request);
    expect([s.minNoticeHours, s.horizonDays, s.stepMinutes, s.maxFutureAppointments]).toEqual([6, 60, 15, 5]);

    const cases: Array<[Record<string, number>, string]> = [
      [{ stepMinutes: 20 }, "BOOKING_STEP_INVALID"],
      [{ horizonDays: 0 }, "BOOKING_HORIZON_INVALID"],
      [{ horizonDays: 366 }, "BOOKING_HORIZON_INVALID"],
      [{ minNoticeHours: -1 }, "BOOKING_MIN_NOTICE_INVALID"],
      [{ maxFutureAppointments: 0 }, "BOOKING_MAX_FUTURE_INVALID"],
    ];
    for (const [body, code] of cases) {
      const res = await put(request, body);
      expect(res.status(), code).toBe(400);
      expect(await errorOf(res)).toContain(code);
    }
  });

  test("AC7: la aprobación es manual por defecto y se puede pasar a automática con sus horas de espera", async ({
    request,
  }) => {
    const d = await settings(request);
    expect(d.requireApproval).toBe(true);
    expect(d.approvalExpiryHours).toBe(4);

    await put(request, { requireApproval: false, approvalExpiryHours: 8 });
    const s = await settings(request);
    expect(s.requireApproval).toBe(false);
    expect(s.approvalExpiryHours).toBe(8);
    const bad = await put(request, { approvalExpiryHours: 100 });
    expect(bad.status()).toBe(400);
    expect(await errorOf(bad)).toContain("BOOKING_EXPIRY_INVALID");
  });

  test("AC8: las horas límite y el texto de política se guardan", async ({ request }) => {
    expect((await settings(request)).cancelDeadlineHours).toBe(12);
    await put(request, { cancelDeadlineHours: 24, cancelPolicyText: "Avisá con un día de anticipación." });
    const s = await settings(request);
    expect(s.cancelDeadlineHours).toBe(24);
    expect(s.cancelPolicyText).toBe("Avisá con un día de anticipación.");
    expect((await put(request, { cancelDeadlineHours: 200 })).status()).toBe(400);
    expect((await put(request, { cancelPolicyText: "x".repeat(501) })).status()).toBe(400);
    await put(request, { cancelPolicyText: "" }); // an empty text clears it
    expect((await settings(request)).cancelPolicyText).toBeNull();
  });

  test("AC9+10: bienvenida, qué datos del negocio se muestran y a dónde van los avisos", async ({ request }) => {
    const d = await settings(request);
    expect(d.showAddress).toBe(false);
    expect(d.showPhone).toBe(false);

    await put(request, { welcomeMessage: "¡Bienvenida!", showAddress: true, showPhone: true, notifyEmail: "avisos@salon.test" });
    const s = await settings(request);
    expect(s.welcomeMessage).toBe("¡Bienvenida!");
    expect(s.showAddress).toBe(true);
    expect(s.showPhone).toBe(true);
    expect(s.notifyEmail).toBe("avisos@salon.test");

    expect((await put(request, { welcomeMessage: "x".repeat(301) })).status()).toBe(400);
    const badMail = await put(request, { notifyEmail: "no-es-un-email" });
    expect(badMail.status()).toBe(400);
    expect(await errorOf(badMail)).toContain("BOOKING_NOTIFY_EMAIL_INVALID");
  });

  // ── Criterios 11 y 12: WhatsApp ─────────────────────────────────────────────────────────────

  test("AC11: sin el flag de WhatsApp la sección no está disponible y sus interruptores se rechazan", async ({
    request,
  }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, false);

    const s = await settings(request);
    expect(s.whatsapp.available).toBe(false);
    const res = await put(request, { waReminders: true });
    expect(res.status()).toBe(403);
    expect(await errorOf(res)).toContain("WHATSAPP_REMINDERS_DISABLED");
  });

  test("AC11: con el flag, la sección cuenta las clientas con consentimiento y guarda los tres interruptores", async ({
    request,
  }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    const before = (await settings(request)).whatsapp;
    expect(before.available).toBe(true);
    expect(before.platformConfigured).toBe(true);

    const phone = `0981${String(Date.now()).slice(-6)}`;
    const client = await createClientApi(request, token, `E2E Cfg ${Date.now()}`, phone);
    expect((await setConsentApi(request, token, client.id, true)).ok()).toBeTruthy();
    const after = (await settings(request)).whatsapp;
    expect(after.consentCount).toBe(before.consentCount + 1);
    expect(after.clientCount).toBe(before.clientCount + 1);

    const saved = await put(request, { waBookingConfirmations: true, waReminders: false, waReplyButtons: true });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const wa = (await settings(request)).whatsapp;
    expect([wa.bookingConfirmations, wa.reminders, wa.replyButtons]).toEqual([true, false, true]);
  });

  test("AC12: el teléfono del salón solo se puede incluir si el perfil del negocio tiene uno", async ({ request }) => {
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, WHATSAPP_FLAG, true);
    const profile = await (await request.get(`${API_BASE}/api/business-profile`, { headers: authHeaders(token) })).json();
    const original = { ...profile };

    // Without a phone: refused.
    await apiPutJson(request, token, "/api/business-profile", { ...profile, phone: null });
    const refused = await put(request, { waShowSalonPhone: true });
    expect(refused.status()).toBe(409);
    expect(await errorOf(refused)).toContain("BOOKING_SALON_PHONE_MISSING");
    expect((await settings(request)).whatsapp.salonPhoneAvailable).toBe(false);

    // With one: accepted.
    await apiPutJson(request, token, "/api/business-profile", { ...profile, phone: "0981 123 456" });
    expect((await put(request, { waShowSalonPhone: true })).ok()).toBeTruthy();
    expect((await settings(request)).whatsapp.showSalonPhone).toBe(true);

    await apiPutJson(request, token, "/api/business-profile", original); // leave the profile as it was
  });

  // ── Criterio 15 y permisos ──────────────────────────────────────────────────────────────────

  test("AC15: sin el flag ONLINE_BOOKING la configuración responde 403 y la página pública es neutra", async ({
    request,
  }) => {
    const slug = await makeReady(request);
    await put(request, { acceptingBookings: true });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, false);

    for (const res of [await getBookingSettingsApi(request, token), await getBookingCatalogApi(request, token)]) {
      expect(res.status()).toBe(403);
      expect(await errorOf(res)).toContain("ONLINE_BOOKING_DISABLED");
    }
    expect(await (await getPublicBooking(request, slug)).json()).toEqual({ available: false });

    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    expect(((await (await getPublicBooking(request, slug)).json()) as { available: boolean }).available).toBe(true);
  });

  test("Permisos: una profesional no puede ver ni cambiar la configuración", async ({ request }) => {
    const email = `cfg-${Date.now()}@example.com`;
    const pro = await createProfessionalWithLogin(request, token, `E2E CfgPro ${Date.now()}`, email);

    for (const res of [
      await getBookingSettingsApi(request, pro.token),
      await getBookingCatalogApi(request, pro.token),
      await putBookingSettingsApi(request, pro.token, { acceptingBookings: false }),
      await putBookingCatalogApi(request, pro.token, { serviceIds: [], professionals: [] }),
    ]) {
      expect(res.status()).toBe(403);
    }
  });
});
