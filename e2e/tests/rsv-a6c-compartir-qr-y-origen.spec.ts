import { expect, test, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";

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
import { loginAsDemo } from "../fixtures/auth";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  confirmBooking,
  countOf,
  createProfessionalWithLogin,
  getPublicDay,
  getShareApi,
  getShareQrApi,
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
  type BookingShareApi,
  type PublicSlot,
} from "../fixtures/booking";
import { enableWhatsAppFlags, getClientApi, resetFake, restoreWhatsAppFlags, setManageLinks } from "../fixtures/whatsapp";
import { chooseShareAction, openBookingTab } from "../fixtures/ui";

// HU-RSV-10 · Enlace, QR y origen de la reserva
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio:
//  1 pantalla «Compartir» ... (HU-90: una lista con una fila por lugar) enlace con origen, texto para la biografía de Instagram (copiable), mensaje de WhatsApp (visible, copiable y botón wa.me, sin la API)
//                             y un enlace copiable por cada origen (Instagram, Facebook, TikTok, Google, local, WhatsApp)
//  2 QR ..................... PNG por API y descarga desde la pantalla; vista imprimible con el cartel (el contenido del QR: JUnit)
//  3 enlaces por origen ..... `?c=` se guarda en el turno y, si la clienta es nueva, como su canal; local → PASO_POR_EL_LOCAL;
//                             whatsapp → OTRO con detalle «WhatsApp»; la pantalla pública manda el origen al confirmar
//  4 origen desconocido ..... se ignora y la reserva funciona (canal RESERVA_ONLINE)
//  5 conteo ................. reservas por origen de los últimos 30 días, también en la pantalla
//  seguridad ................ sin sesión y profesional: 403; solo con la dirección configurada

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-RSV-10 · Compartir, QR y origen", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;

  const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];

  async function slotsOf(request: APIRequestContext, date: string): Promise<PublicSlot[]> {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  const nextSpot = () => {
    const n = spot++;
    return { date: addDays(salonToday(), 3 + Math.floor(n / TIMES.length)), time: TIMES[n % TIMES.length] };
  };

  const share = async (request: APIRequestContext): Promise<BookingShareApi> => {
    const res = await getShareApi(request, token);
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as BookingShareApi;
  };

  /** Books online (code by email) with this raw `origin`; returns the client that was linked or created. */
  async function bookWithOrigin(request: APIRequestContext, origin: string | null) {
    const s = nextSpot();
    const at = (await slotsOf(request, s.date)).find((x) => x.time === s.time)!;
    const phone = uniquePhone();
    const email = `origen-${spot}-${Date.now()}@example.com`;
    expect((await requestOtp(request, slug, { phone, channel: "EMAIL", email })).status()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Origen ${spot} ${Date.now() % 100000}`,
      phone,
      email,
      code: (await lastOtp(request, token, phone)).code,
      origin,
    });
    expect(res.status(), await res.text()).toBe(200);
    const list = await request.get(`${API_BASE}/api/appointments?from=${s.date}T00:00:00Z&to=${addDays(s.date, 2)}T00:00:00Z`, {
      headers: authHeaders(token),
    });
    const appt = ((await list.json()) as Array<{ clientId: number | null; startAt: string; professionalId: number; status: string }>).find(
      (a) => a.professionalId === salon.professionalId && a.startAt.startsWith(at.startAt.slice(0, 16)) && a.status !== "CANCELLED",
    )!;
    return getClientApi(request, token, appt.clientId!);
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
    slug = uniqueSlug("cmp");
    const res = await putBookingSettingsApi(request, token, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      maxFutureAppointments: 20,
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

  test("AC1 API: el enlace, los textos sugeridos y un enlace por origen", async ({ request }) => {
    const s = await share(request);
    expect(s.url).toMatch(new RegExp(`/r/${slug}$`));
    expect(s.links.map((l) => l.origin)).toEqual(["instagram", "facebook", "tiktok", "google", "local", "whatsapp"]);
    expect(s.links.find((l) => l.origin === "instagram")!.url).toBe(`${s.url}?c=instagram`);
    expect(s.instagramText).toContain(`${s.url}?c=instagram`);
    expect(s.whatsappText).toContain(`${s.url}?c=whatsapp`);
    expect(s.days).toBe(30);
  });

  test("AC1/2/5 pantalla: texto copiable, botón de WhatsApp, QR, descarga e impresión", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await openBookingTab(page, "share"); // «Share» is a tab of the screen
    const section = page.getByTestId("booking-share");
    await expect(section).toBeVisible({ timeout: 15_000 });

    // Instagram text: opens under its row (HU-90); the link with its origin, copied to the clipboard.
    await chooseShareAction(page, "instagram", "booking-share-text-toggle-instagram");
    await expect(page.getByTestId("booking-share-text")).toHaveValue(new RegExp(`/r/${slug}\\?c=instagram`));
    await page.getByTestId("booking-share-copy").click();
    await expect(page.getByTestId("booking-share-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/r/${slug}?c=instagram`);

    // WhatsApp: its message opens under its row (HU-90) with a button that opens wa.me — it does not use the WhatsApp API.
    await chooseShareAction(page, "whatsapp", "booking-share-text-toggle-whatsapp");
    const href = (await page.getByTestId("booking-share-whatsapp").getAttribute("href"))!;
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.slice("https://wa.me/?text=".length))).toContain(`/r/${slug}?c=whatsapp`);

    // QR: shown, downloadable as a PNG.
    const qr = page.getByTestId("booking-share-qr");
    await expect(qr).toBeVisible();
    await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
    await page.getByTestId("booking-share-more-local").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("booking-share-download").click()]);
    expect(download.suggestedFilename()).toBe("reservas-qr.png");
    const png = readFileSync((await download.path())!);
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // Printable sign: salon, heading, QR and address.
    await chooseShareAction(page, "local", "booking-share-print");
    const poster = page.getByTestId("booking-poster");
    await expect(poster).toBeVisible();
    await expect(poster).toContainText("Book your appointment online");
    await expect(poster).toContainText(`/r/${slug}`);
    await expect(poster.locator("img")).toBeVisible();
    await expect(page.getByTestId("booking-share-print-now")).toBeVisible();
  });

  test("AC1 pantalla: el mensaje de WhatsApp se ve y se copia, y hay un enlace copiable por cada origen", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await openBookingTab(page, "share");
    await expect(page.getByTestId("booking-share")).toBeVisible({ timeout: 15_000 });
    const api = await share(page.request);

    // WhatsApp: its message opens under its row (HU-90, not only behind the button), copyable and with its own origin.
    await chooseShareAction(page, "whatsapp", "booking-share-text-toggle-whatsapp");
    await expect(page.getByTestId("booking-share-whatsapp-text")).toHaveValue(new RegExp(`/r/${slug}\\?c=whatsapp`));
    await page.getByTestId("booking-share-whatsapp-copy").click();
    await expect(page.getByTestId("booking-share-whatsapp-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.whatsappText);

    // One link per origin, each with its own ?c=, and its button copies exactly that link.
    const origins = ["instagram", "facebook", "tiktok", "google", "local", "whatsapp"];
    await expect(page.getByTestId("booking-share-links").locator("li")).toHaveCount(origins.length);
    for (const origin of origins) {
      const link = page.getByTestId(`booking-share-link-${origin}`);
      await expect(link).toHaveText(new RegExp(`/r/${slug}\\?c=${origin}$`));
      await page.getByTestId(`booking-share-link-copy-${origin}`).click();
      await expect(page.getByTestId(`booking-share-link-copy-${origin}`)).toHaveText("Copied!");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.links.find((l) => l.origin === origin)!.url);
    }
    // Only the link just copied shows «Copied!»; the others keep «Copy».
    await expect(page.getByTestId("booking-share-link-copy-instagram")).toHaveText("Copy");
  });

  test("AC2 API: el QR es un PNG, solo para la administradora", async ({ request }) => {
    const res = await getShareQrApi(request, token, "local");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = await res.body();
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(body.length).toBeGreaterThan(500);
  });

  test("AC3: el origen del enlace queda en el canal de la clienta nueva (instagram, local, whatsapp)", async ({ request }) => {
    const before = await share(request);

    const insta = await bookWithOrigin(request, "instagram");
    expect(insta.acquisitionChannel).toBe("INSTAGRAM");
    const local = await bookWithOrigin(request, "local");
    expect(local.acquisitionChannel).toBe("PASO_POR_EL_LOCAL");
    const wa = await bookWithOrigin(request, "whatsapp");
    expect(wa.acquisitionChannel).toBe("OTRO");
    expect(((await (await request.get(`${API_BASE}/api/clients/${wa.id}`, { headers: authHeaders(token) })).json()) as { acquisitionChannelOther?: string }).acquisitionChannelOther).toBe("WhatsApp");

    const after = await share(request);
    expect(countOf(after, "instagram")).toBe(countOf(before, "instagram") + 1);
    expect(countOf(after, "local")).toBe(countOf(before, "local") + 1);
    expect(countOf(after, "whatsapp")).toBe(countOf(before, "whatsapp") + 1);
    expect(countOf(after, "facebook")).toBe(countOf(before, "facebook"));
  });

  test("AC4: un origen desconocido se ignora y la reserva funciona", async ({ request }) => {
    const before = await share(request);
    const c = await bookWithOrigin(request, "<script>alert(1)</script>");
    expect(c.acquisitionChannel).toBe("RESERVA_ONLINE");
    const none = await bookWithOrigin(request, null);
    expect(none.acquisitionChannel).toBe("RESERVA_ONLINE");
    const after = await share(request);
    expect(countOf(after, "direct")).toBe(countOf(before, "direct") + 2);
  });

  test("AC3/4 pantalla pública: la dirección con ?c= manda el origen al confirmar", async ({ page, request }) => {
    const s = nextSpot();
    const phone = uniquePhone();
    let sent: Record<string, unknown> | null = null;
    await page.route("**/api/public/booking/*/confirm", async (route) => {
      sent = route.request().postDataJSON() as Record<string, unknown>;
      await route.continue();
    });
    await page.goto(`/r/${slug}?c=facebook`);
    await page.getByTestId(`public-booking-service-${salon.serviceId}`).click();
    await page.getByTestId(`public-booking-professional-${salon.professionalId}`).click();
    await page.getByTestId(`public-booking-day-${s.date}`).click();
    await page.getByTestId(`public-booking-slot-${s.time}`).click();
    await page.getByTestId("public-booking-continue").click();
    await page.getByTestId("public-booking-name-input").fill("Clienta Pantalla Origen");
    await page.getByTestId("public-booking-phone-input").fill(phone);
    await page.getByTestId("public-booking-document-input").fill(uniqueDocument());
    await page.getByTestId("public-booking-email-channel").check();
    await page.getByTestId("public-booking-email-input").fill(`pantalla-${Date.now()}@example.com`);
    await page.getByTestId("public-booking-terms").check();
    await page.getByTestId("public-booking-send-code").click();
    await expect(page.getByTestId("public-booking-code-step")).toBeVisible();
    await page.getByTestId("public-booking-code-input").fill((await lastOtp(request, token, phone)).code);
    await page.getByTestId("public-booking-confirm").click();
    await expect(page.getByTestId("public-booking-done")).toBeVisible({ timeout: 15_000 });
    expect(sent).toMatchObject({ origin: "facebook" });
    expect(countOf(await share(request), "facebook")).toBeGreaterThanOrEqual(1);
  });

  test("AC5 pantalla: reservas por origen de los últimos 30 días", async ({ page, request }) => {
    const s = await share(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await openBookingTab(page, "share");
    const stats = page.getByTestId("booking-share-stats");
    await expect(stats).toContainText("last 30 days", { timeout: 15_000 });
    for (const origin of ["instagram", "local", "whatsapp", "facebook", "direct"]) {
      const expected = countOf(s, origin);
      if (expected > 0) await expect(page.getByTestId(`booking-share-count-${origin}`)).toContainText(String(expected));
    }
    const total = s.counts.reduce((sum, c) => sum + c.count, 0);
    await expect(page.getByTestId("booking-share-count-total")).toContainText(String(total));
    // HU-90 replaces the HU-86 AC5 table: the counts are now one per row of the list (see hu-90-compartir-lista-por-lugar.spec.ts).
    await expect(page.getByTestId("booking-share-stats-table")).toHaveCount(0);
  });

  test("seguridad: sin sesión o con una profesional, 403; sin dirección configurada, 409", async ({ request }) => {
    expect((await request.get(`${API_BASE}/api/booking/share`)).status()).toBe(403);
    expect((await request.get(`${API_BASE}/api/booking/share/qr`)).status()).toBe(403);
    const pro = await createProfessionalWithLogin(request, token, "Prof Compartir", `prof-cmp-${Date.now()}@example.com`);
    expect((await getShareApi(request, pro.token)).status()).toBe(403);
    expect((await getShareQrApi(request, pro.token, "local")).status()).toBe(403);

    await resetBookingSettings(request, token);
    try {
      const res = await getShareApi(request, token);
      expect(res.status()).toBe(409);
      expect(await res.json()).toEqual({ error: "BOOKING_NOT_READY" });
      expect((await getShareQrApi(request, token)).status()).toBe(409);
    } finally {
      await putBookingSettingsApi(request, token, {
        slug,
        minNoticeHours: 0,
        horizonDays: 30,
        stepMinutes: 30,
        allowAnyProfessional: false,
        requireApproval: false,
        maxFutureAppointments: 20,
        acceptingBookings: true,
      });
    }
  });
});

