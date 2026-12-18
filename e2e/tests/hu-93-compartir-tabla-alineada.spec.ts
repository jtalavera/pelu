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

// HU-93 · Compartir: la lista se ve como una tabla alineada (Opción A de los mockups): una grilla con títulos de columna,
// el enlace en una línea, «Copiar enlace» siempre en el mismo lugar y las demás acciones en el menú «⋯» de la fila.
// requirements/user_stories/HU-93-compartir-tabla-alineada.md
//
//  1  títulos de columna y todo cae en la misma vertical en cada fila      4  el menú «⋯» solo donde hay más acciones; abre, elige y cierra
//  2  el enlace cabe en una línea y «Copiar enlace» mide lo mismo           5  móvil: nombre y reservas, enlace, botón y «⋯» sin scroll horizontal
//  3  «—» en lo que no tiene reservas, con su nota; número y barra en lo que sí  6  tema oscuro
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

test.describe("HU-93 · Compartir: tabla alineada", () => {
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
    const email = `tabla-${spot}-${Date.now()}@example.com`;
    expect((await requestOtp(request, slug, { phone, channel: "EMAIL", email })).status()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName: `Clienta Tabla ${spot} ${Date.now() % 100000}`,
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
    slug = uniqueSlug("tbl");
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
    // Some bookings so that rows have numbers: two from Instagram.
    await bookWithOrigin(request, "instagram");
    await bookWithOrigin(request, "instagram");
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: títulos de columna y cada columna cae en la misma vertical en todas las filas", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await openShare(page);

    const columns = page.getByTestId("booking-share-columns");
    await expect(columns).toBeVisible();
    await expect(columns).toContainText("Place");
    await expect(columns).toContainText("Bookings");

    const xs = async (testIdOf: (o: string) => string, edge: "left" | "right") => {
      const out: number[] = [];
      for (const o of ORIGINS) {
        const box = await page.getByTestId(testIdOf(o)).boundingBox();
        expect(box, testIdOf(o)).not.toBeNull();
        out.push(Math.round(edge === "left" ? box!.x : box!.x + box!.width));
      }
      return out;
    };
    const same = (values: number[], what: string) => {
      expect(Math.max(...values) - Math.min(...values), `${what} no cae en la misma vertical: ${values.join(", ")}`).toBeLessThanOrEqual(1);
    };
    same(await xs((o) => `booking-share-link-${o}`, "left"), "el enlace");
    same(await xs((o) => `booking-share-link-copy-${o}`, "left"), "«Copy link»");
    same(await xs((o) => `booking-share-link-copy-${o}`, "right"), "el borde derecho de «Copy link»");
    // The «⋯» menus of the rows that have one line up too.
    const menus: number[] = [];
    for (const o of ["instagram", "whatsapp", "local"]) menus.push(Math.round((await page.getByTestId(`booking-share-more-${o}`).boundingBox())!.x));
    same(menus, "«⋯»");
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: el enlace se lee en una sola línea y todos los «Copy link» miden lo mismo", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await openShare(page);

    const widths = new Set<number>();
    for (const o of ORIGINS) {
      const link = page.getByTestId(`booking-share-link-${o}`);
      const box = await link.boundingBox();
      expect(box!.height, `${o}: el enlace ocupa una sola línea`).toBeLessThan(30);
      // And it is not cut: its whole text fits at this width.
      expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${o}: el enlace entra completo`).toBe(true);
      widths.add(Math.round((await page.getByTestId(`booking-share-link-copy-${o}`).boundingBox())!.width));
    }
    expect(widths.size, `«Copy link» mide lo mismo en cada fila: ${[...widths].join(", ")}`).toBe(1);
    // All the rows are as tall as each other except for the open text panel (none is open): same height.
    // (the separator line the list draws between rows counts for 1 px in every row but the first).
    const heights: number[] = [];
    for (const o of ORIGINS) heights.push(Math.round((await page.getByTestId(`booking-share-link-row-${o}`).boundingBox())!.height));
    expect(Math.max(...heights) - Math.min(...heights), `las filas miden lo mismo: ${heights.join(", ")}`).toBeLessThanOrEqual(1);
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: «—» donde no hay reservas (con su nota); número y barra donde sí", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await openShare(page);

    // The demo salon keeps the bookings of earlier runs: at least the two this spec seeded.
    await expect(page.getByTestId("booking-share-count-instagram")).toHaveText(/^\d+$/);
    expect(Number(await page.getByTestId("booking-share-count-instagram").textContent())).toBeGreaterThanOrEqual(2);
    // (WhatsApp and the sign may have bookings from other specs that share the demo salon: those three never do.)
    for (const o of ["google", "facebook", "tiktok"]) {
      const none = page.getByTestId(`booking-share-none-${o}`);
      await expect(none).toHaveText("No bookings yet"); // what a screen reader says…
      expect(await none.evaluate((el) => getComputedStyle(el, "::before").content), `${o}: …and what is drawn`).toContain("—");
      await expect(page.getByTestId(`booking-share-count-${o}`)).toHaveCount(0);
    }
    await expect(page.getByTestId("booking-share-dash-note")).toContainText("«—»");
    // The right edge of the numbers and of the dashes is the same column.
    const rights = new Set<number>();
    for (const id of ["booking-share-count-instagram", "booking-share-none-google", "booking-share-none-tiktok"]) {
      const box = (await page.getByTestId(id).boundingBox())!;
      rights.add(Math.round(box.x + box.width));
    }
    expect(rights.size, `la columna «Bookings» se alinea a la derecha: ${[...rights].join(", ")}`).toBe(1);
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: el menú «⋯» solo está donde hay más acciones; abre, elige y se cierra", async ({ page }) => {
    await openShare(page);

    for (const o of ["google", "facebook", "tiktok"]) await expect(page.getByTestId(`booking-share-more-${o}`)).toHaveCount(0);
    // The actions are not loose on the row any more.
    await expect(page.getByTestId("booking-share-text-toggle-instagram")).toHaveCount(0);
    await expect(page.getByTestId("booking-share-download")).toHaveCount(0);

    await page.getByTestId("booking-share-more-instagram").click();
    const menu = page.getByRole("menu", { name: /More actions for Instagram/ });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText(["Bio text"]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    await page.getByTestId("booking-share-more-local").click();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Download QR", "Sign"]);
    await page.getByTestId("booking-share-print").click();
    await expect(page.getByRole("menu")).toHaveCount(0); // choosing closes the menu
    await expect(page.getByTestId("booking-poster")).toBeVisible();
    await page.keyboard.press("Escape");

    // Choosing an item that opens a text keeps it marked when the menu is opened again.
    await chooseShareAction(page, "whatsapp", "booking-share-text-toggle-whatsapp");
    await expect(page.getByTestId("booking-share-whatsapp-text")).toBeVisible();
    await page.getByTestId("booking-share-more-whatsapp").click();
    await expect(page.getByTestId("booking-share-text-toggle-whatsapp")).toHaveAttribute("aria-pressed", "true");
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: en el móvil cada lugar muestra nombre y reservas, el enlace, el botón y «⋯», sin scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openShare(page);

    await expect(page.getByTestId("booking-share-columns")).toBeHidden();
    const row = page.getByTestId("booking-share-link-row-instagram");
    const name = (await row.getByText("Instagram", { exact: true }).boundingBox())!;
    const count = (await row.getByTestId("booking-share-count-instagram").boundingBox())!;
    const link = (await row.getByTestId("booking-share-link-instagram").boundingBox())!;
    const copy = (await row.getByTestId("booking-share-link-copy-instagram").boundingBox())!;
    const more = (await row.getByTestId("booking-share-more-instagram").boundingBox())!;
    expect(count.y, "reservas a la altura del nombre").toBeLessThan(name.y + name.height);
    expect(link.y, "el enlace va debajo del nombre").toBeGreaterThan(name.y + name.height - 1);
    expect(copy.y, "el botón va debajo del enlace").toBeGreaterThan(link.y + link.height - 1);
    expect(Math.abs(more.y - copy.y), "«⋯» al lado del botón").toBeLessThan(8);
    expect(copy.width, "«Copy link» ocupa el ancho").toBeGreaterThan(200);
    for (const box of [copy, more]) {
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(box.width).toBeGreaterThanOrEqual(43.5);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: en una pantalla mediana (1280 px) cada lugar va apilado y el enlace se lee completo", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openShare(page);

    // The settings area is narrow here (the app menu and the settings list take their share): no table, no cut link.
    await expect(page.getByTestId("booking-share-columns")).toBeHidden();
    for (const o of ORIGINS) {
      const link = page.getByTestId(`booking-share-link-${o}`);
      expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${o}: el enlace entra completo`).toBe(true);
      expect((await link.boundingBox())!.width, `${o}: el enlace tiene lugar para leerse`).toBeGreaterThan(300);
    }
    const copy = (await page.getByTestId("booking-share-link-copy-instagram").boundingBox())!;
    expect(copy.height).toBeGreaterThanOrEqual(43.5);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: en tema oscuro los títulos, los enlaces, los números y el menú se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.setViewportSize({ width: 1800, height: 900 });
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
    for (const id of ["booking-share-columns", "booking-share-link-instagram", "booking-share-count-instagram", "booking-share-none-google", "booking-share-more-instagram"]) {
      const c = await colors(id);
      expect(c.text, `${id}: el texto no se pierde en el fondo`).not.toBe(c.bg);
    }
    await page.getByTestId("booking-share-more-local").click();
    const item = await colors("booking-share-download");
    expect(item.text, "el menú se lee").not.toBe(item.bg);
  });
});
