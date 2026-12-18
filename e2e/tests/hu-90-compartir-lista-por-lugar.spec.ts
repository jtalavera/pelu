import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

import {
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  confirmBooking,
  countOf,
  getPublicDay,
  getShareApi,
  lastOtp,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniquePhone,
  uniqueSlug,
  type BookingShareApi,
  type PublicSlot,
} from "../fixtures/booking";
import { chooseShareAction, openBookingTab } from "../fixtures/ui";

// HU-90 · Configuración → Reservas online → Compartir: una sola lista, un lugar por fila (Opción A de los mockups).
// requirements/user_stories/HU-90-compartir-lista-por-lugar.md
//
//  1  una sola lista: seis filas en orden, cada una con su enlace con `?c=`; sin tarjetas sueltas ni tabla
//  2  resultados a la vista: el total y las reservas de la primera fila se ven sin bajar
//  3  reservas por fila: el número o «No bookings yet»; la nota de las directas solo si hay
//  4  «Copy link» copia exactamente el enlace de la fila
//  5  Instagram: «Bio text» abre el texto bajo su fila, copiable; «Close» lo oculta
//  6  WhatsApp: «WhatsApp message» abre el mensaje con copiar y wa.me; un solo texto abierto a la vez
//  7  cartel: QR en su fila, descarga del PNG y vista para imprimir
//  8  sin reservas todavía: aviso arriba y «No bookings yet» en cada fila
//  9  móvil: sin scroll horizontal y botones de al menos 44 px
// 10  tema oscuro: el total, los nombres, los enlaces y los botones se leen
//
// El salón demo se comparte con otros specs: los conteos se comparan con los de la API, nunca con un valor fijo.

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const ORIGINS = ["instagram", "whatsapp", "local", "google", "facebook", "tiktok"];
const TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];

test.describe("HU-90 · Compartir: una lista, un lugar por fila", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let spot = 0;

  const nextSpot = () => {
    const n = spot++;
    return { date: addDays(salonToday(), 3 + Math.floor(n / TIMES.length)), time: TIMES[n % TIMES.length] };
  };

  const share = async (request: APIRequestContext): Promise<BookingShareApi> => {
    const res = await getShareApi(request, token);
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as BookingShareApi;
  };

  /** Books online (code by email) with this raw `origin`. */
  async function bookWithOrigin(request: APIRequestContext, origin: string | null) {
    const s = nextSpot();
    const day = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date: s.date });
    const at = ((await day.json()) as { slots: PublicSlot[] }).slots.find((x) => x.time === s.time)!;
    const phone = uniquePhone();
    const email = `lista-${spot}-${Date.now()}@example.com`;
    expect((await requestOtp(request, slug, { phone, channel: "EMAIL", email })).status()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Lista ${spot} ${Date.now() % 100000}`,
      phone,
      email,
      code: (await lastOtp(request, token, phone)).code,
      origin,
    });
    expect(res.status(), await res.text()).toBe(200);
  }

  async function openShare(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await openBookingTab(page, "share");
    await expect(page.getByTestId("booking-share")).toBeVisible({ timeout: 15_000 });
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    slug = uniqueSlug("lst");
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
    // Some bookings so that the rows have numbers: two from Instagram and one from the sign.
    await bookWithOrigin(request, "instagram");
    await bookWithOrigin(request, "instagram");
    await bookWithOrigin(request, "local");
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: una sola lista con una fila por lugar, en orden, con su enlace con ?c=", async ({ page, request }) => {
    const api = await share(request);
    await openShare(page);

    const rows = page.getByTestId("booking-share-links").locator(":scope > li");
    await expect(rows).toHaveCount(ORIGINS.length);
    for (const [i, origin] of ORIGINS.entries()) {
      await expect(rows.nth(i)).toHaveAttribute("data-testid", `booking-share-link-row-${origin}`);
      await expect(page.getByTestId(`booking-share-link-${origin}`)).toHaveText(
        api.links.find((l) => l.origin === origin)!.url,
      );
      await expect(page.getByTestId(`booking-share-link-${origin}`)).toHaveText(new RegExp(`/r/${slug}\\?c=${origin}$`));
    }
    await expect(rows.nth(2)).toContainText("Sign or salon");

    // No loose cards, no «Bookings by origin» table.
    await expect(page.getByTestId("booking-share-stats-table")).toHaveCount(0);
    await expect(page.getByText("Links to share")).toHaveCount(0);
    await expect(page.getByText("QR code for the salon")).toHaveCount(0);
    await expect(page.getByText("Bookings by origin")).toHaveCount(0);
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: el total y las reservas de la primera fila se ven sin bajar al final", async ({ page, request }) => {
    const api = await share(request);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openShare(page);

    const total = api.counts.reduce((sum, c) => sum + c.count, 0);
    const totalBox = page.getByTestId("booking-share-count-total");
    await expect(totalBox).toContainText(String(total));
    await expect(totalBox).toContainText("last 30 days");
    const inView = async (testId: string) => {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, `${testId} está en pantalla`).not.toBeNull();
      expect(box!.y + box!.height, `${testId} se ve sin bajar`).toBeLessThanOrEqual(800);
    };
    await inView("booking-share-count-total");
    await inView("booking-share-count-instagram");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: cada fila dice cuántas reservas trajo o «No bookings yet»; la nota de las directas solo si hay", async ({ page, request }) => {
    const api = await share(request);
    await openShare(page);

    for (const origin of ORIGINS) {
      const n = countOf(api, origin);
      if (n > 0) {
        await expect(page.getByTestId(`booking-share-count-${origin}`)).toHaveText(String(n));
        await expect(page.getByTestId(`booking-share-none-${origin}`)).toHaveCount(0);
      } else {
        await expect(page.getByTestId(`booking-share-none-${origin}`)).toHaveText("No bookings yet");
        await expect(page.getByTestId(`booking-share-count-${origin}`)).toHaveCount(0);
      }
    }
    expect(countOf(api, "instagram")).toBeGreaterThanOrEqual(2);
    expect(countOf(api, "local")).toBeGreaterThanOrEqual(1);

    const direct = countOf(api, "direct");
    if (direct > 0) {
      await expect(page.getByTestId("booking-share-count-direct")).toContainText(String(direct));
      await expect(page.getByTestId("booking-share-count-direct")).toContainText("direct link");
    } else {
      await expect(page.getByTestId("booking-share-count-direct")).toHaveCount(0);
    }

    // A booking through the plain address shows up in the note.
    await bookWithOrigin(request, null);
    const after = await share(request);
    expect(countOf(after, "direct")).toBe(direct + 1);
    await page.reload();
    await openBookingTab(page, "share");
    await expect(page.getByTestId("booking-share-count-direct")).toContainText(String(direct + 1));
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: «Copy link» copia exactamente el enlace de la fila y solo esa fila pasa a «Copied!»", async ({ page, request }) => {
    const api = await share(request);
    await openShare(page);

    for (const origin of ORIGINS) {
      const button = page.getByTestId(`booking-share-link-copy-${origin}`);
      await button.click();
      await expect(button).toHaveText("Copied!");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.links.find((l) => l.origin === origin)!.url);
    }
    // Only the last copied shows «Copied!»; the first one is back to «Copy link».
    await expect(page.getByTestId("booking-share-link-copy-instagram")).toHaveText("Copy link");
    await expect(page.getByRole("button", { name: "Copy the TikTok link" })).toBeVisible();
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: «Bio text» abre el texto de Instagram bajo su fila, copiable, y «Close» lo oculta", async ({ page, request }) => {
    const api = await share(request);
    await openShare(page);

    await expect(page.getByTestId("booking-share-text")).toHaveCount(0);
    await chooseShareAction(page, "instagram", "booking-share-text-toggle-instagram");

    const row = page.getByTestId("booking-share-link-row-instagram");
    const text = row.getByTestId("booking-share-text");
    await expect(text).toBeVisible();
    await expect(text).toHaveValue(new RegExp(`/r/${slug}\\?c=instagram`));
    await row.getByTestId("booking-share-copy").click();
    await expect(row.getByTestId("booking-share-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.instagramText);

    await row.getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("booking-share-text")).toHaveCount(0);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: «WhatsApp message» abre el mensaje bajo su fila con copiar y wa.me; solo un texto abierto a la vez", async ({ page, request }) => {
    const api = await share(request);
    await openShare(page);

    await chooseShareAction(page, "instagram", "booking-share-text-toggle-instagram");
    await expect(page.getByTestId("booking-share-text")).toBeVisible();
    await chooseShareAction(page, "whatsapp", "booking-share-text-toggle-whatsapp");
    await expect(page.getByTestId("booking-share-text")).toHaveCount(0);

    const row = page.getByTestId("booking-share-link-row-whatsapp");
    await expect(row.getByTestId("booking-share-whatsapp-text")).toHaveValue(new RegExp(`/r/${slug}\\?c=whatsapp`));
    await row.getByTestId("booking-share-whatsapp-copy").click();
    await expect(row.getByTestId("booking-share-whatsapp-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.whatsappText);

    // It opens wa.me with the text ready — it does not use the WhatsApp API.
    const href = (await row.getByTestId("booking-share-whatsapp").getAttribute("href"))!;
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.slice("https://wa.me/?text=".length))).toBe(api.whatsappText);
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: la fila del cartel muestra el QR, descarga el PNG y abre la vista para imprimir", async ({ page }) => {
    await openShare(page);

    const row = page.getByTestId("booking-share-link-row-local");
    const qr = row.getByTestId("booking-share-qr");
    await expect(qr).toBeVisible();
    await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);

    await page.getByTestId("booking-share-more-local").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("booking-share-download").click()]);
    expect(download.suggestedFilename()).toBe("reservas-qr.png");
    expect([...readFileSync((await download.path())!).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    await chooseShareAction(page, "local", "booking-share-print");
    const poster = page.getByTestId("booking-poster");
    await expect(poster).toBeVisible();
    await expect(poster).toContainText("Book your appointment online");
    await expect(poster).toContainText(`/r/${slug}`);
    await expect(poster.locator("img")).toBeVisible();
    await expect(page.getByTestId("booking-share-print-now")).toBeVisible();
  });

  // ── 8 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC8: sin reservas todavía, un aviso lo dice arriba y cada fila muestra «No bookings yet»", async ({ page }) => {
    // The demo salon is shared with other specs: the answer is emptied here so the state is deterministic.
    await page.route("**/api/booking/share", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as BookingShareApi;
      await route.fulfill({ response, json: { ...body, counts: body.counts.map((c) => ({ ...c, count: 0 })) } });
    });
    await openShare(page);

    await expect(page.getByTestId("booking-share-stats-empty")).toBeVisible();
    await expect(page.getByTestId("booking-share-count-total")).toContainText("0");
    for (const origin of ORIGINS) {
      await expect(page.getByTestId(`booking-share-none-${origin}`)).toHaveText("No bookings yet");
    }
    await expect(page.getByTestId("booking-share-count-direct")).toHaveCount(0);
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC9: en el móvil la lista no tiene scroll horizontal y los botones miden al menos 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openShare(page);
    await chooseShareAction(page, "whatsapp", "booking-share-text-toggle-whatsapp");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const ids = [
      ...ORIGINS.map((o) => `booking-share-link-copy-${o}`),
      "booking-share-more-instagram",
      "booking-share-more-whatsapp",
      "booking-share-more-local",
      "booking-share-whatsapp-copy",
      "booking-share-whatsapp",
    ];
    for (const id of ids) {
      const box = await page.getByTestId(id).first().boundingBox();
      expect(box?.height ?? 0, `${id} mide al menos 44 px de alto`).toBeGreaterThanOrEqual(43.5);
    }
    // The items of the «⋯» menu too.
    await page.getByTestId("booking-share-more-local").click();
    for (const id of ["booking-share-download", "booking-share-print"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box?.height ?? 0, `${id} mide al menos 44 px de alto`).toBeGreaterThanOrEqual(43.5);
    }
  });

  // ── 10 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC10: en tema oscuro el total, los nombres, los enlaces y los botones se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await openShare(page);
    await expect(page.locator("html")).toHaveClass(/dark/);

    const colors = (testId: string) =>
      page.getByTestId(testId).first().evaluate((el) => {
        const text = getComputedStyle(el).color;
        let node: Element | null = el;
        let bg = "rgba(0, 0, 0, 0)";
        while (node) {
          const c = getComputedStyle(node).backgroundColor;
          if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
            bg = c;
            break;
          }
          node = node.parentElement;
        }
        return { text, bg };
      });

    for (const id of [
      "booking-share-count-total",
      "booking-share-link-instagram",
      "booking-share-count-instagram",
      "booking-share-link-copy-instagram",
      "booking-share-more-instagram",
    ]) {
      const c = await colors(id);
      expect(c.text, `${id}: el texto no se pierde en el fondo`).not.toBe(c.bg);
    }
  });
});
