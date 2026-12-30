import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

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
  confirmBooking,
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
  uniqueDocument,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";
import { enableWhatsAppFlags, restoreWhatsAppFlags, setManageLinks } from "../fixtures/whatsapp";

// HU-RSV-06 · La pantalla del enlace de gestión (A5b). El API está en `rsv-a5a-…`.
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el navegador corre en inglés; el español se prueba con el selector de idioma):
//  1 enlace ............... la pantalla `/r/:slug/turno/:token` abre sin sesión; la de éxito de la reserva lo muestra visible, copiable y abrible
//  3 qué se ve ............ solo ese turno (servicio, profesional, fecha y hora, estado, dirección si es visible, política de cancelación)
//  4 cancelar ............. con motivo opcional y confirmación; el turno queda cancelado y el enlace deja de abrirlo
//  5 fuera de plazo ....... mensaje con el teléfono del salón y sin acciones
//  6 reprogramar .......... elegir día y horario, confirmar, el enlace nuevo reemplaza al viejo; horario perdido: los más cercanos; aprobación manual
//  8 seguridad ............ un enlace malo muestra la misma página, con cómo reservar de nuevo
//  RT-05 .................. sin scroll horizontal a 360 px, claro y oscuro, botones de al menos 44 px

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-06 · Pantalla del enlace de gestión", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;
  let target = 0;

  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  async function slotsOf(request: APIRequestContext, date: string): Promise<PublicSlot[]> {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  /** A turno booked online (code by email); returns the link she holds. */
  async function book(request: APIRequestContext) {
    const n = spot++;
    const date = addDays(salonToday(), 2 + Math.floor(n / TIMES.length));
    const at = (await slotsOf(request, date)).find((s) => s.time === TIMES[n % TIMES.length])!;
    const phone = uniquePhone();
    const email = `clienta-${n}-${Date.now()}@example.com`;
    expect((await requestOtp(request, slug, { phone, channel: "EMAIL", email })).status()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Pantalla ${n}`,
      phone,
      email,
      code: (await lastOtp(request, token, phone)).code,
    });
    expect(res.status(), await res.text()).toBe(200);
    const link = ((await res.json()) as { manageUrl: string }).manageUrl;
    return { token: tokenOf(link), path: new URL(link).pathname, at, date };
  }

  /** The 2nd free time of a day far from the bookings (its own day per call), for a move. */
  async function farSlot(request: APIRequestContext): Promise<PublicSlot> {
    return (await slotsOf(request, addDays(salonToday(), 10 + target++)))[1];
  }

  /** Opens the move panel and picks a day and a time (by their test ids). */
  async function pickMove(page: Page, to: PublicSlot) {
    await page.getByTestId("public-manage-move").click();
    await page.getByTestId(`public-manage-day-${to.date}`).click();
    await page.getByTestId(`public-manage-slot-${to.time}`).click();
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    await setManageLinks(request, token, true);
    await ensureValidSifenIssuerProfile(request, token);

    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("pnt");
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
      showAddress: true,
      showPhone: true,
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

  // ── 1 y 3 · abrir el enlace y lo que se ve ─────────────────────────────────────────────────

  test("AC1/3: el enlace abre sin sesión y muestra solo ese turno", async ({ page, request }) => {
    const b = await book(request);
    await page.goto(b.path);

    await expect(page.getByTestId("public-manage-ready")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(b.path); // no redirect to the login
    await expect(page.getByTestId("public-manage-status")).toHaveText("Confirmed");
    await expect(page.getByTestId("public-manage-summary")).toContainText(salon.serviceFullName);
    await expect(page.getByTestId("public-manage-when")).toContainText(b.at.time);
    await expect(page.getByTestId("public-manage-address")).toContainText("Avda. Mcal. Lopez 1234");
    await expect(page.getByTestId("public-manage-policy")).toContainText("Cancelá con 2 horas");
    await expect(page.getByTestId("public-manage-deadline")).toContainText("You can change or cancel it until");

    // Nothing of the client herself on the page.
    const text = (await page.locator("main").innerText()).toLowerCase();
    expect(text).not.toContain("clienta pantalla");
    expect(text).not.toContain("@example.com");
  });

  test("AC1: la pantalla de éxito de la reserva muestra el enlace, se copia y se abre", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const date = addDays(salonToday(), 6);
    const phone = uniquePhone();
    await page.goto(`/r/${slug}`);
    await page.getByTestId(`public-booking-service-${salon.serviceId}`).click();
    await page.getByTestId(`public-booking-professional-${salon.professionalId}`).click();
    await page.getByTestId(`public-booking-day-${date}`).click();
    await page.getByTestId("public-booking-slot-09:00").click();
    await page.getByTestId("public-booking-continue").click();
    await page.getByTestId("public-booking-name-input").fill("Lucía Enlace");
    await page.getByTestId("public-booking-phone-input").fill(phone);
    await page.getByTestId("public-booking-document-input").fill(uniqueDocument());
    await page.getByTestId("public-booking-email-input").fill("lucia-enlace@example.com");
    await page.getByTestId("public-booking-email-channel").check();
    await page.getByTestId("public-booking-terms").check();
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    await page.getByTestId("public-booking-code-input").fill((await lastOtp(page.request, token, phone)).code);
    await page.getByTestId("public-booking-confirm").click();

    const link = page.getByTestId("public-booking-manage-link");
    await expect(link).toContainText(`/r/${slug}/turno/`);
    await expect(page.getByTestId("public-booking-save-notice")).toContainText("Save this link");
    const url = (await link.innerText()).trim();

    await page.getByTestId("public-booking-copy-link").click();
    await expect(page.getByTestId("public-booking-copied")).toHaveText("Link copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

    await page.getByTestId("public-booking-open-manage").click();
    await expect(page.getByTestId("public-manage-ready")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(new URL(url).pathname);
    await expect(page.getByTestId("public-manage-summary")).toContainText(salon.serviceFullName);
  });

  // ── 8 · enlace malo ────────────────────────────────────────────────────────────────────────

  test("AC8: un enlace malo muestra siempre la misma página, con cómo reservar de nuevo", async ({ page, request }) => {
    const b = await book(request);
    const bad = [`/r/${slug}/turno/basura`, `/r/${slug}/turno/${b.token}x`, `/r/${slug}/turno/1.abc`];
    for (const path of bad) {
      await page.goto(path);
      await expect(page.getByTestId("public-manage-gone")).toContainText("This link no longer works");
      await expect(page.getByTestId("public-manage-ready")).toHaveCount(0);
    }
    await page.getByTestId("public-manage-book-again").click();
    await expect(page.getByTestId("public-booking-open")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/r/${slug}`);
  });

  // ── 4 · cancelar ───────────────────────────────────────────────────────────────────────────

  test("AC4: cancelar con motivo deja el turno cancelado, libera el horario y el enlace deja de abrirlo", async ({ page, request }) => {
    const b = await book(request);
    await page.goto(b.path);
    await page.getByTestId("public-manage-cancel").click();
    await expect(page.getByTestId("public-manage-cancel-panel")).toContainText("Are you sure");
    await page.getByTestId("public-manage-reason").fill("Me surgió algo");
    await page.getByTestId("public-manage-confirm-cancel").click();

    await expect(page.getByTestId("public-manage-cancelled")).toBeVisible();
    await expect(page.getByTestId("public-manage-cancelled")).toContainText(salon.serviceFullName);
    expect((await slotsOf(request, b.date)).some((s) => s.startAt === b.at.startAt)).toBe(true); // free again
    expect((await getManage(request, slug, b.token)).status()).toBe(404);
    const row = ((await (await request.get(`${API_BASE}/api/appointments?from=${b.date}T00:00:00Z&to=${addDays(b.date, 2)}T00:00:00Z`, { headers: authHeaders(token) })).json()) as Array<{ status: string; startAt: string; cancelReason: string | null; professionalId: number }>).find((a) => a.professionalId === salon.professionalId && a.startAt.startsWith(b.at.startAt.slice(0, 16)))!;
    expect(row.status).toBe("CANCELLED");
    expect(row.cancelReason).toBe("CLIENT_LINK: Me surgió algo");

    await page.reload();
    await expect(page.getByTestId("public-manage-gone")).toBeVisible(); // the link no longer opens it
  });

  test("AC4: el motivo es opcional, admite 200 caracteres y «No, volver» no cambia nada", async ({ page, request }) => {
    const b = await book(request);
    await page.goto(b.path);
    await page.getByTestId("public-manage-cancel").click();
    await page.getByTestId("public-manage-reason").fill("x".repeat(201));
    await expect(page.getByRole("alert").filter({ hasText: "up to 200 characters" })).toBeVisible();
    await expect(page.getByTestId("public-manage-confirm-cancel")).toBeDisabled();

    await page.getByTestId("public-manage-keep").click();
    await expect(page.getByTestId("public-manage-cancel-panel")).toHaveCount(0);
    expect(((await (await getManage(request, slug, b.token)).json()) as { status: string }).status).toBe("CONFIRMED");

    await page.getByTestId("public-manage-cancel").click();
    await page.getByTestId("public-manage-confirm-cancel").click(); // without a reason
    await expect(page.getByTestId("public-manage-cancelled")).toBeVisible();
  });

  // ── 5 · plazo ──────────────────────────────────────────────────────────────────────────────

  test("AC5: fuera de plazo dice por qué, con el teléfono del salón, y no ofrece acciones", async ({ page, request }) => {
    const b = await book(request);
    expect((await put(request, { cancelDeadlineHours: 168 })).ok()).toBeTruthy();
    try {
      await page.goto(b.path);
      await expect(page.getByTestId("public-manage-late")).toContainText("The deadline to change or cancel has passed");
      await expect(page.getByTestId("public-manage-late-phone")).toContainText("0981123456");
      await expect(page.getByTestId("public-manage-cancel")).toHaveCount(0);
      await expect(page.getByTestId("public-manage-move")).toHaveCount(0);
    } finally {
      expect((await put(request, { cancelDeadlineHours: 2 })).ok()).toBeTruthy();
    }
  });

  // ── 6 · reprogramar ────────────────────────────────────────────────────────────────────────

  test("AC6: reprogramar: elegir otro día y horario, confirmar, y el enlace nuevo reemplaza al viejo", async ({ page, request }) => {
    const b = await book(request);
    const to = await farSlot(request);
    await page.goto(b.path);
    await pickMove(page, to);
    await expect(page.getByTestId("public-manage-confirm-move")).toContainText(to.time);
    await page.getByTestId("public-manage-confirm-move").click();

    await expect(page.getByTestId("public-manage-moved")).toBeVisible();
    await expect(page.getByTestId("public-manage-moved-status")).toHaveText("Confirmed");
    await expect(page.getByTestId("public-manage-moved-when")).toContainText(to.time);
    await expect(page.getByTestId("public-manage-moved")).toContainText("previous link stopped working");

    // The old link is dead; «See my appointment» goes to the new one, which shows the new time.
    expect((await getManage(request, slug, b.token)).status()).toBe(404);
    await page.getByTestId("public-manage-see-turno").click();
    await expect(page.getByTestId("public-manage-ready")).toBeVisible();
    expect(new URL(page.url()).pathname).not.toBe(b.path);
    await expect(page.getByTestId("public-manage-when")).toContainText(to.time);
    expect((await slotsOf(request, b.date)).some((s) => s.startAt === b.at.startAt)).toBe(true); // the old time is free
  });

  test("AC6: si el horario se perdió mientras elegía, ofrece los más cercanos y sigue", async ({ page, request }) => {
    const b = await book(request);
    const to = await farSlot(request);
    await page.goto(b.path);
    await pickMove(page, to);

    // Somebody else takes that time while she decides.
    const other = uniquePhone();
    await requestOtp(request, slug, { phone: other, channel: "EMAIL", email: "otra-pantalla@example.com" });
    const stolen = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: to.startAt,
      fullName: "Otra Persona",
      phone: other,
      email: "otra-pantalla@example.com",
      code: (await lastOtp(request, token, other)).code,
    });
    expect(stolen.status(), await stolen.text()).toBe(200);

    await page.getByTestId("public-manage-confirm-move").click();
    await expect(page.getByTestId("public-manage-slot-lost")).toContainText("no longer available");
    await expect(page.locator('[data-testid^="public-manage-alternative-"]')).toHaveCount(3);
    await page.getByTestId("public-manage-alternative-0").click();
    await expect(page.getByTestId("public-manage-moved")).toBeVisible();
  });

  test("AC6: con aprobación manual, al mover el turno queda «Pending approval»", async ({ page, request }) => {
    const b = await book(request);
    const to = await farSlot(request);
    expect((await put(request, { requireApproval: true })).ok()).toBeTruthy();
    try {
      await page.goto(b.path);
      await pickMove(page, to);
      await page.getByTestId("public-manage-confirm-move").click();
      await expect(page.getByTestId("public-manage-moved-status")).toHaveText("Pending approval");
      await expect(page.getByTestId("public-manage-moved")).toContainText("has to approve");
    } finally {
      expect((await put(request, { requireApproval: false })).ok()).toBeTruthy();
    }
  });

  // ── Idioma y mobile ────────────────────────────────────────────────────────────────────────

  test("la pantalla también está en español", async ({ page, request }) => {
    const b = await book(request);
    await page.goto(b.path);
    await page.getByRole("button", { name: "Español" }).click();
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible();
    await expect(page.getByTestId("public-manage-status")).toHaveText("Confirmado");
    await expect(page.getByTestId("public-manage-cancel")).toHaveText("Cancelar turno");
    await expect(page.getByTestId("public-manage-move")).toHaveText("Cambiar horario");
  });

  test("RT-05: en un celular no hay scroll horizontal en ningún paso, con botones de 44 px, en claro y oscuro", async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const b = await book(request);
    const to = await farSlot(request);

    await page.goto(b.path);
    await expect(page.getByTestId("public-manage-ready")).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect((await page.getByTestId("public-manage-move").boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await pickMove(page, to);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await overflow()).toBeLessThanOrEqual(0);

    await page.getByTestId("public-manage-keep").click();
    await page.getByTestId("public-manage-cancel").click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
});
