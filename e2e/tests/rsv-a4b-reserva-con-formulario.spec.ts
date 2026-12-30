import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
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
import { createClientApi, enableWhatsAppFlags, getClientApi, resetFake, restoreWhatsAppFlags, setManageLinks } from "../fixtures/whatsapp";

// HU-RSV-05 · La pantalla de la reserva: datos, código y confirmación (A4b). El API está en `rsv-a4a-…`.
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el navegador corre en inglés; el español se prueba con el selector de idioma):
//  1 datos ............... nombre, celular (varias formas), email, nota de 200 y términos, con el motivo y un ejemplo en cada error
//  2 consentimiento ...... la casilla de WhatsApp está desmarcada y solo se ofrece si el salón de verdad envía WhatsApp
//  3 canal y código ...... por WhatsApp por defecto; «prefiero email» exige el email; reenviar espera; el error de un código equivocado
//  4 sin WhatsApp ........ se ofrece el email sin mostrar el error técnico
//  5 campo trampa ........ invisible; si un robot lo llena, la pantalla «tiene éxito» pero no se crea nada
//  6 confirmación ........ crea el turno; si el horario se perdió, ofrece los tres más cercanos y sigue con el mismo código
//  10 turno .............. confirmado o pendiente de aprobación, según el salón
//  11 pantalla de éxito .. resumen, estado, dirección si es visible, «Agregar a mi calendario» (.ics) y el aviso de guardar los datos
//                          y el enlace de gestión visible y copiable (A5b: `rsv-a5b-pantalla-gestionar-turno.spec.ts`)
//  14 errores ............. límite de turnos, código inválido y agotado, traducidos
//  RT-05 .................. sin scroll horizontal a 360 px en todos los pasos; claro y oscuro

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test.describe("HU-RSV-05 · Pantalla de reserva con código", () => {
  let token: string;
  let salon: SeededSalon;
  let betoId: number;
  let slug: string;
  let spotCursor = 0;

  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);
  /** Every test books its own time (60-minute service: 09:00, 10:00 … 16:00), eight per day, so none competes for one. */
  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
  const nextSpot = () => {
    const n = spotCursor++;
    return { date: addDays(salonToday(), 2 + Math.floor(n / TIMES.length)), time: TIMES[n % TIMES.length] };
  };

  async function slotsOf(request: APIRequestContext, date: string) {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** Opens the page and picks service, professional, day and time, then goes on to the form. */
  async function toForm(page: Page, spot: { date: string; time: string }) {
    await page.goto(`/r/${slug}`);
    await page.getByTestId(`public-booking-service-${salon.serviceId}`).click();
    await page.getByTestId(`public-booking-professional-${salon.professionalId}`).click();
    await page.getByTestId(`public-booking-day-${spot.date}`).click();
    await page.getByTestId(`public-booking-slot-${spot.time}`).click();
    await page.getByTestId("public-booking-continue").click();
    await expect(page.getByTestId("public-booking-details-step")).toBeVisible();
  }

  async function fill(page: Page, f: { name?: string; phone: string; document?: string | null; email?: string; note?: string; optIn?: boolean; terms?: boolean; byEmail?: boolean }) {
    await page.getByTestId("public-booking-name-input").fill(f.name ?? "María Online");
    await page.getByTestId("public-booking-phone-input").fill(f.phone);
    // HU-144: the CI or RUC is required; pass `document: null` to leave it empty.
    if (f.document !== null) await page.getByTestId("public-booking-document-input").fill(f.document ?? uniqueDocument());
    if (f.email) await page.getByTestId("public-booking-email-input").fill(f.email);
    if (f.note) await page.getByTestId("public-booking-note-input").fill(f.note);
    if (f.byEmail) await page.getByTestId("public-booking-email-channel").check();
    if (f.optIn) await page.getByTestId("public-booking-optin").check();
    if (f.terms !== false) await page.getByTestId("public-booking-terms").check();
  }

  /** Sends the code and types the one the e2e support read back. */
  async function verify(page: Page, request: APIRequestContext, phone: string) {
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    const { code } = await lastOtp(request, token, phone);
    await page.getByTestId("public-booking-code-input").fill(code);
    return code;
  }

  async function appointmentsOf(request: APIRequestContext, date: string) {
    const res = await request.get(`${API_BASE}/api/appointments?from=${date}T00:00:00Z&to=${addDays(date, 2)}T00:00:00Z`, {
      headers: authHeaders(token),
    });
    return (await res.json()) as Array<{ id: number; status: string; startAt: string; clientId: number | null }>;
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    await resetFake(request, token);
    await setManageLinks(request, token, true);
    await ensureValidSifenIssuerProfile(request, token); // address and phone of the salon

    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const beto = await apiPostJson<{ id: number }>(request, token, "/api/professionals", {
      fullName: `E2E Beto ${Date.now()}`,
      phone: null,
      email: null,
      photoDataUrl: null,
    });
    betoId = beto.id;
    await putProfessionalSchedules(request, token, betoId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] },
        { id: betoId, bookable: true, serviceIds: [salon.serviceId] },
      ],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("frm");
    const res = await put(request, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      maxFutureAppointments: 10,
      showAddress: true,
      showPhone: false,
      cancelPolicyText: "Cancelá con 12 horas de anticipación.",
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

  // ── 1 · datos ──────────────────────────────────────────────────────────────────────────────

  test("AC1: un formulario incompleto dice qué falta, con la regla y un ejemplo, y no envía nada", async ({ page }) => {
    await toForm(page, nextSpot());
    await page.getByTestId("public-booking-send-code").click();

    await expect(page.getByRole("alert").filter({ hasText: "first and last name, e.g. Maria Perez" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "e.g. 0981 123 456" })).toBeVisible();
    // HU-144: the CI or RUC is required, with its rule and an example.
    await expect(page.getByRole("alert").filter({ hasText: "Enter your CI or RUC" }).filter({ hasText: "80000005-6" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Tick the box to continue" })).toBeVisible();
    await expect(page.getByTestId("public-booking-code-step")).toHaveCount(0);

    await page.getByTestId("public-booking-email-input").fill("no-es-un-email");
    await expect(page.getByRole("alert").filter({ hasText: "e.g. name@mail.com" })).toBeVisible();
  });

  test("AC1: la nota admite 200 caracteres y lo dice", async ({ page }) => {
    await toForm(page, nextSpot());
    await page.getByTestId("public-booking-note-input").fill("x".repeat(201));
    await expect(page.getByRole("alert").filter({ hasText: "up to 200 characters" })).toBeVisible();
    await page.getByTestId("public-booking-note-input").fill("x".repeat(40));
    await expect(page.getByText("40/200")).toBeVisible();
  });

  test("AC1: el celular se acepta en las formas habituales y el servidor lo normaliza", async ({ page, request }) => {
    const digits = uniquePhone().replace(/\D/g, "").slice(1); // 981xxxxxx
    await toForm(page, nextSpot());
    await fill(page, { phone: digits }); // «981123456», without the leading 0
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    // The code is findable through the other spelling: the same number.
    expect((await lastOtp(request, token, `+595${digits}`)).code).toMatch(/^\d{6}$/);
  });

  // ── 2 · consentimiento ─────────────────────────────────────────────────────────────────────

  test("AC2: la casilla de WhatsApp está desmarcada y solo aparece si el salón de verdad envía WhatsApp", async ({ page, request }) => {
    await toForm(page, nextSpot());
    const box = page.getByTestId("public-booking-optin");
    await expect(box).toBeVisible();
    await expect(box).not.toBeChecked();

    // Without a link to manage the turno no WhatsApp message can be sent: the box is not offered.
    await setManageLinks(request, token, false);
    try {
      await toForm(page, nextSpot());
      await expect(page.getByTestId("public-booking-optin")).toHaveCount(0);
    } finally {
      await setManageLinks(request, token, true);
    }
  });

  test("AC2: la política de cancelación del salón se muestra antes de aceptar", async ({ page }) => {
    await toForm(page, nextSpot());
    await expect(page.getByTestId("public-booking-cancel-policy")).toContainText("Cancelá con 12 horas");
  });

  // ── 3/6/11 · código, confirmación y éxito ──────────────────────────────────────────────────

  test("AC3/6/11: por WhatsApp: se pide el código, se confirma y aparece la pantalla de éxito completa", async ({ page, request }) => {
    const spot = nextSpot();
    const date = spot.date;
    const phone = uniquePhone();
    await toForm(page, spot);
    await fill(page, { phone, name: "Lucía Online", email: "lucia@example.com", note: "Primera vez", optIn: true });
    await verify(page, request, phone);
    await expect(page.getByTestId("public-booking-code-sent")).toContainText(`on WhatsApp to ${phone}`);
    await page.getByTestId("public-booking-confirm").click();

    await expect(page.getByTestId("public-booking-done")).toBeVisible();
    await expect(page.getByTestId("public-booking-done-title")).toContainText("confirmed");
    await expect(page.getByTestId("public-booking-done-status")).toHaveText("Confirmed");
    await expect(page.getByTestId("public-booking-done-when")).toContainText(spot.time);
    await expect(page.getByTestId("public-booking-done-address")).toContainText("Avda. Mcal. Lopez 1234");
    // Redesigned confirmation: date block, and every step of the progress line done.
    await expect(page.getByTestId("public-booking-done-details")).toContainText(String(Number(date.slice(8, 10))));
    const steps = page.getByTestId("public-booking-done-steps").locator("li");
    await expect(steps).toHaveText(["Request sent", "Pending approval", "Confirmed"]);
    await expect(page.getByTestId("public-booking-done-steps").locator("[aria-current]")).toHaveCount(0);
    await expect(page.getByTestId("public-booking-save-notice")).toContainText("Save this link");
    await expect(page.getByTestId("public-booking-save-notice")).toContainText("lucia@example.com");

    // «Add to my calendar»: an .ics with the time in UTC and the salon's address.
    const ics = page.getByTestId("public-booking-ics");
    await expect(ics).toHaveAttribute("download", "turno.ics");
    const href = (await ics.getAttribute("href")) ?? "";
    const file = decodeURIComponent(href.replace("data:text/calendar;charset=utf-8,", ""));
    expect(file).toContain("BEGIN:VEVENT");
    expect(file).toMatch(/DTSTART:\d{8}T\d{6}Z/);
    expect(file).toContain("LOCATION:Avda. Mcal. Lopez 1234");

    // The turno is on the agenda and the client has the consent that was given.
    const appt = (await appointmentsOf(request, date)).find((a) => a.status === "CONFIRMED");
    expect(appt, "el turno aparece en la agenda").toBeTruthy();
    const client = await getClientApi(request, token, appt!.clientId!);
    expect(client.whatsappOptIn).toBe(true);
    expect(client.whatsappOptInSource).toBe("ONLINE_BOOKING");
  });

  test("HU-144: una clienta que vuelve se reconoce por celular y CI (aunque escriba otro nombre); con otro CI es una ficha nueva", async ({ page, request }) => {
    const phone = uniquePhone();
    const ci = uniqueDocument();
    const existing = await createClientApi(request, token, "Lucía Romero", phone, ci);

    // 1. Same phone and CI, another name, the CI written with dots: the turno goes to HER ficha.
    const spot = nextSpot();
    await toForm(page, spot);
    await fill(page, { phone, name: "Lu Romero Benítez", document: `${ci.slice(0, 1)}.${ci.slice(1, 4)}.${ci.slice(4)}`, email: "otro@example.com" });
    await verify(page, request, phone);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible();
    const latest = async (date: string) =>
      (await appointmentsOf(request, date)).sort((a, b) => b.id - a.id)[0];
    expect((await latest(spot.date))?.clientId).toBe(existing.id);
    const after = await getClientApi(request, token, existing.id);
    expect(after.fullName).toBe("LUCÍA ROMERO"); // her ficha was not touched
    expect(after.phone).toBe(phone);

    // 2. Same phone and name, ANOTHER CI: a different person, a new ficha.
    const spot2 = nextSpot();
    await page.goto("about:blank");
    await toForm(page, spot2);
    await fill(page, { phone, name: "Lucía Romero", document: uniqueDocument() });
    await verify(page, request, phone);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible();
    const second = await latest(spot2.date);
    expect(second?.clientId).toBeTruthy();
    expect(second?.clientId).not.toBe(existing.id);
  });

  test("AC3: «Prefiero email» exige el email, manda el código por email y se puede confirmar", async ({ page, request }) => {
    const spot = nextSpot();
    const date = spot.date;
    const phone = uniquePhone();
    await toForm(page, spot);
    await fill(page, { phone, byEmail: true });
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByRole("alert").filter({ hasText: "to receive the code" })).toBeVisible();

    await page.getByTestId("public-booking-email-input").fill("por-correo@example.com");
    await verify(page, request, phone);
    await expect(page.getByTestId("public-booking-code-sent")).toContainText("por-correo@example.com");
    expect((await lastOtp(request, token, phone)).channel).toBe("EMAIL");
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible();
  });

  test("AC4: si WhatsApp no puede enviar, se ofrece el email sin mostrar el error técnico", async ({ page, request }) => {
    const spot = nextSpot();
    const date = spot.date;
    const phone = uniquePhone();
    await toForm(page, spot);
    await fill(page, { phone });
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, true);
    try {
      await page.getByTestId("public-booking-send-code").click();
      await expect(page.getByTestId("public-booking-notice")).toContainText("by email");
      await expect(page.getByTestId("public-booking-email-channel")).toBeChecked();
      await expect(page.getByTestId("public-booking-code-step")).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText("OTP_CHANNEL_UNAVAILABLE");

      await page.getByTestId("public-booking-email-input").fill("alternativa@example.com");
      await verify(page, request, phone);
      await page.getByTestId("public-booking-confirm").click();
      await expect(page.getByTestId("public-booking-done")).toBeVisible();
    } finally {
      await enableWhatsAppFlags(request);
    }
  });

  test("AC3/14: un código equivocado se explica; a los 5 intentos se agota; reenviar espera y luego sirve uno nuevo", async ({ page, request }) => {
    const spot = nextSpot();
    const date = spot.date;
    const phone = uniquePhone();
    await toForm(page, spot);
    await fill(page, { phone });
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    const { code } = await lastOtp(request, token, phone);
    const wrong = code === "000000" ? "111111" : "000000";

    await page.getByTestId("public-booking-code-input").fill("12");
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByRole("alert").filter({ hasText: "6 digits, e.g. 123456" })).toBeVisible();

    await page.getByTestId("public-booking-code-input").fill(wrong);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-error")).toContainText("The code is not correct");
    for (let i = 0; i < 4; i++) {
      await page.getByTestId("public-booking-confirm").click();
      await expect(page.getByTestId("public-booking-error")).toBeVisible();
    }
    await page.getByTestId("public-booking-code-input").fill(code);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-error")).toContainText("exceeded the allowed attempts");

    // The resend button waits (2 s in the e2e backend, 60 s for real) and then sends a fresh code.
    const resend = page.getByTestId("public-booking-resend");
    await expect(resend).toBeEnabled({ timeout: 10_000 });
    await resend.click();
    await expect(page.getByText("We sent you a new code.")).toBeVisible();
    await page.getByTestId("public-booking-code-input").fill((await lastOtp(request, token, phone)).code);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible();
  });

  test("AC6: si el horario se perdió, ofrece los más cercanos y sigue con el mismo código", async ({ page, request }) => {
    // Its own day: the person takes one of the closest times, which must not be another test's.
    const spot = { date: addDays(salonToday(), 10), time: "11:00" };
    const date = spot.date;
    const phone = uniquePhone();
    await toForm(page, spot);
    await fill(page, { phone });
    await verify(page, request, phone);

    // Somebody else takes 09:00 while this person types the code.
    const other = uniquePhone();
    await requestOtp(request, slug, { phone: other, channel: "EMAIL", email: "otra@example.com" });
    const taken = (await slotsOf(request, date)).find((x) => x.time === spot.time)!;
    const stolen = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: taken.startAt,
      fullName: "Otra Persona",
      phone: other,
      email: "otra@example.com",
      code: (await lastOtp(request, token, other)).code,
    });
    expect(stolen.status(), await stolen.text()).toBe(200);

    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-slot-lost")).toContainText("no longer available");
    await expect(page.locator('[data-testid^="public-booking-alternative-"]')).toHaveCount(3);
    await page.getByTestId("public-booking-alternative-0").click();

    await expect(page.getByTestId("public-booking-done")).toBeVisible();
    await expect(page.getByTestId("public-booking-done-when")).not.toContainText(spot.time);
  });

  test("AC10: con aprobación manual el éxito dice «Pending approval» y que el salón tiene que aprobar", async ({ page, request }) => {
    expect((await put(request, { requireApproval: true })).ok()).toBeTruthy();
    try {
      const phone = uniquePhone();
      await toForm(page, nextSpot());
      await fill(page, { phone });
      await verify(page, request, phone);
      await page.getByTestId("public-booking-confirm").click();
      await expect(page.getByTestId("public-booking-done-status")).toHaveText("Pending approval");
      await expect(page.getByTestId("public-booking-done-title")).toContainText("received your request");
      await expect(page.getByTestId("public-booking-done")).toContainText("has to approve");
      // The progress line waits on the second step: the salon has not approved yet.
      await expect(page.getByTestId("public-booking-done-steps").locator("li").nth(1)).toHaveAttribute("aria-current", "step");
    } finally {
      expect((await put(request, { requireApproval: false })).ok()).toBeTruthy();
    }
  });

  test("AC11: sin email ni consentimiento la pantalla no promete ningún mensaje y pide guardar los datos", async ({ page, request }) => {
    const phone = uniquePhone();
    await toForm(page, nextSpot());
    await fill(page, { phone });
    await verify(page, request, phone);
    await page.getByTestId("public-booking-confirm").click();
    const notice = page.getByTestId("public-booking-save-notice");
    await expect(notice).toContainText("You will not receive any message");
    await expect(notice).toContainText("Save this link");
    await expect(notice).toContainText("only way to see or change your appointment"); // no email, no consent: the link is all she has
  });

  test("AC14: el máximo de turnos futuros por celular se explica", async ({ page, request }) => {
    expect((await put(request, { maxFutureAppointments: 1 })).ok()).toBeTruthy();
    try {
      const phone = uniquePhone();
      await toForm(page, nextSpot());
      await fill(page, { phone });
      await verify(page, request, phone);
      await page.getByTestId("public-booking-confirm").click();
      await expect(page.getByTestId("public-booking-done")).toBeVisible();

      await sleep(2_200); // the resend wait of the e2e backend
      await page.getByTestId("public-booking-restart").click();
      await toForm(page, nextSpot());
      await fill(page, { phone });
      await verify(page, request, phone);
      await page.getByTestId("public-booking-confirm").click();
      await expect(page.getByTestId("public-booking-error")).toContainText("maximum number of future appointments");
    } finally {
      expect((await put(request, { maxFutureAppointments: 10 })).ok()).toBeTruthy();
    }
  });

  // ── 5 · campo trampa ───────────────────────────────────────────────────────────────────────

  test("AC5: el campo trampa no se ve; si un robot lo llena, parece que funcionó pero no se crea nada", async ({ page, request }) => {
    const spot = nextSpot();
    const date = spot.date;
    const phone = uniquePhone();
    const target = (await slotsOf(request, date)).find((x) => x.time === spot.time)!;
    await toForm(page, spot);
    await expect(page.getByTestId("public-booking-honeypot")).not.toBeInViewport();
    await expect(page.getByTestId("public-booking-honeypot")).toHaveAttribute("tabindex", "-1");

    await fill(page, { phone });
    await page.getByTestId("public-booking-honeypot").evaluate((el: HTMLInputElement) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(el, "http://spam.example");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    await page.getByTestId("public-booking-code-input").fill("123456");
    await page.getByTestId("public-booking-confirm").click();

    await expect(page.getByTestId("public-booking-done")).toBeVisible(); // «success» for the robot
    // …but nothing was created at that time (other tests share the day).
    const created = (await appointmentsOf(request, date)).filter((a) => a.startAt.startsWith(target.startAt.slice(0, 16)));
    expect(created).toEqual([]);
    expect((await slotsOf(request, date)).some((x) => x.startAt === target.startAt)).toBe(true); // still free
  });

  // ── Idioma y mobile ────────────────────────────────────────────────────────────────────────

  test("el formulario también está en español", async ({ page }) => {
    await toForm(page, nextSpot());
    await page.getByRole("button", { name: "Español" }).click();
    await expect(page.getByRole("heading", { name: "5. Tus datos" })).toBeVisible();
    await expect(page.getByLabel("Nombre y apellido")).toBeVisible();
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByRole("alert").filter({ hasText: "ej.: María Pérez" })).toBeVisible();
  });

  test("RT-05: en un celular no hay scroll horizontal en el formulario, el código ni el éxito, en claro y oscuro", async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const phone = uniquePhone();
    await toForm(page, nextSpot());
    expect(await overflow()).toBeLessThanOrEqual(0);

    await fill(page, { phone, optIn: true });
    const box = await page.getByTestId("public-booking-phone-input").boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await overflow()).toBeLessThanOrEqual(0);

    await verify(page, request, phone);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
});
