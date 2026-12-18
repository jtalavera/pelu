import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  apiPostJson,
  loginAsDemoApi,
  putProfessionalSchedules,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  putBookingCatalogApi,
  resetBookingSettings,
  setBookingFlagGlobally,
} from "../fixtures/booking";
import { openBookingTab, openCatalogSection } from "../fixtures/ui";

// HU-87 · Configuración → Reservas online → «Qué se reserva» en dos secciones (Servicios / Profesionales).
// requirements/user_stories/HU-87-reservas-online-que-se-reserva-por-secciones.md
//
//  1  dos secciones con sus conteos        7  copiar de otra profesional
//  2  servicios por categoría, plegables   8  lo que no se ofrece no aparece (y se quita de todas)
//  3  todos / ninguno (categoría y general) 9  se guarda como antes (recargar y descartar)
//  4  buscar y «solo los que se ofrecen»   10 móvil: lista → detalle → volver
//  5  profesionales: lista + detalle        11 tema oscuro
//  6  servicios de una profesional por categoría
//
// El salón demo se comparte con otros specs, así que cada test ubica SUS filas por id y por el sello `STAMP` en
// el nombre. Que «con 10 servicios o menos todas las categorías abren solas» (criterio 2) depende de cuántos
// servicios haya en el salón, que acá no se controla: ese detalle lo prueba `BookingCatalogSection.test.tsx`.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const STAMP = `HU87 ${Date.now()}`;

type Seed = {
  catA: string; // category names are the group keys
  catB: string;
  a1: number;
  a2: number;
  b1: number;
  b2: number;
  b3: number;
  p1: { id: number; name: string };
  p2: { id: number; name: string };
  p3: { id: number; name: string }; // no working hours
};

test.describe("HU-87 · «Qué se reserva» por secciones", () => {
  let token: string;
  let seed: Seed;

  async function seedService(request: APIRequestContext, categoryId: number, name: string): Promise<number> {
    const svc = await apiPostJson<{ id: number }>(request, token, "/api/services", {
      name,
      categoryId,
      priceMinor: 50000,
      durationMinutes: 45,
    });
    return svc.id;
  }

  async function seedProfessional(request: APIRequestContext, name: string, withHours: boolean) {
    const prof = await apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
      fullName: name,
      phone: null,
      email: null,
      photoDataUrl: null,
    });
    if (withHours) await putProfessionalSchedules(request, token, prof.id, workingWeek());
    return { id: prof.id, name: prof.fullName };
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    const catA = `${STAMP} Cabello`;
    const catB = `${STAMP} Unas`;
    const a = await apiPostJson<{ id: number }>(request, token, "/api/service-categories", { name: catA, accentKey: "stone" });
    const b = await apiPostJson<{ id: number }>(request, token, "/api/service-categories", { name: catB, accentKey: "stone" });
    seed = {
      catA,
      catB,
      a1: await seedService(request, a.id, `${STAMP} Corte`),
      a2: await seedService(request, a.id, `${STAMP} Peinado`),
      b1: await seedService(request, b.id, `${STAMP} Manicura`),
      b2: await seedService(request, b.id, `${STAMP} Pedicura`),
      b3: await seedService(request, b.id, `${STAMP} Esmaltado`),
      p1: await seedProfessional(request, `${STAMP} Uno`, true),
      p2: await seedProfessional(request, `${STAMP} Dos`, true),
      p3: await seedProfessional(request, `${STAMP} Tres`, false),
    };
  });

  test.beforeEach(async ({ request }) => {
    await reset(request);
  });

  test.afterAll(async ({ request }) => {
    await reset(request);
    await setBookingFlagGlobally(request, false);
  });

  async function reset(request: APIRequestContext) {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
  }

  /** The switch's input is visually hidden: click the label that wraps it, only when it must change. */
  async function setSwitch(page: Page, testId: string, on: boolean) {
    const input = page.getByTestId(testId);
    if ((await input.isChecked()) !== on) await page.locator("label", { has: input }).click();
    if (on) await expect(input).toBeChecked();
    else await expect(input).not.toBeChecked();
  }

  async function openScreen(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking"); // straight to the screen: on a phone the settings list is not on screen
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    await openBookingTab(page, "catalog");
  }

  /** Shows only this test's services (and opens their categories): a search opens the groups that match. */
  async function onlyMyServices(page: Page) {
    await page.getByTestId("booking-services-search").fill(STAMP);
    await expect(page.getByTestId(`booking-service-${seed.a1}`)).toBeVisible();
  }

  /** Offers these services through the screen. */
  async function offer(page: Page, ids: number[]) {
    await openCatalogSection(page, "services");
    await onlyMyServices(page);
    for (const id of ids) await page.getByTestId(`booking-service-${id}`).check();
  }

  const proCount = (page: Page, id: number) => page.getByTestId(`booking-pro-count-${id}`);

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: hay dos secciones, «Servicios» con cuántos se ofrecen y «Profesionales» con cuántas hay", async ({ page }) => {
    await openScreen(page);
    const tabs = page.getByRole("tablist", { name: "What is being set up" }).getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await expect(page.getByTestId("booking-catalog-tab-services")).toContainText("Services");
    await expect(page.getByTestId("booking-catalog-tab-professionals")).toContainText("Professionals");
    await expect(page.getByTestId("booking-catalog-tab-services")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^0 of \d+$/);
    await expect(page.getByTestId("booking-catalog-tab-professionals-count")).toHaveText(/^\d+$/);

    await offer(page, [seed.a1, seed.b1]);
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^2 of \d+$/);

    await openCatalogSection(page, "professionals");
    await expect(page.getByTestId("booking-professionals-section")).toBeVisible();
    await expect(page.getByTestId("booking-services-section")).toBeHidden();
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: los servicios van agrupados por categoría, cada una plegable y con «X de Y ofrecidos»", async ({ page }) => {
    await openScreen(page);
    await page.getByTestId("booking-services-search").fill(STAMP);
    const cats = page.getByTestId("booking-category");
    await expect(cats).toHaveCount(2);
    await expect(cats.nth(0)).toContainText(seed.catA);
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("0 of 2 offered");
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("0 of 3 offered");

    // Folding: the search opens them, so clear it and fold/unfold by hand.
    await page.getByTestId("booking-services-search").fill("");
    const toggle = page.getByTestId(`booking-category-toggle-${seed.catA}`);
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId(`booking-service-${seed.a1}`)).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId(`booking-service-${seed.a1}`)).toHaveCount(0);
    await toggle.click();
    await expect(page.getByTestId(`booking-service-${seed.a1}`)).toBeVisible();

    await page.getByTestId(`booking-service-${seed.a1}`).check();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("1 of 2 offered");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: «All» y «None» por categoría y en general (el general respeta la búsqueda)", async ({ page }) => {
    await openScreen(page);
    await onlyMyServices(page);
    await page.getByTestId(`booking-category-${seed.catA}-all`).click();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("2 of 2 offered");
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("0 of 3 offered");
    await page.getByTestId(`booking-category-${seed.catA}-none`).click();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("0 of 2 offered");

    // The general button acts on what is showing: only this test's five services, not the whole salon.
    await page.getByTestId("booking-services-all").click();
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^5 of \d+$/);
    await page.getByTestId("booking-services-none").click();
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^0 of \d+$/);
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: el buscador y «Only the ones offered» reducen la lista y, sin resultados, lo dice", async ({ page }) => {
    await openScreen(page);
    await page.getByTestId("booking-services-search").fill(`${STAMP} Manic`);
    await expect(page.getByTestId("booking-category")).toHaveCount(1);
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).toHaveCount(0);

    await page.getByTestId("booking-services-search").fill("zzz no existe zzz");
    await expect(page.getByTestId("booking-services-empty")).toHaveText("Nothing matches the search.");

    await page.getByTestId("booking-services-search").fill(`${STAMP} Manic`);
    await page.getByTestId(`booking-service-${seed.b1}`).check();
    await page.getByTestId("booking-services-search").fill("");
    await setSwitch(page, "booking-services-only-offered", true);
    await expect(page.getByTestId("booking-category")).toHaveCount(1);
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).toHaveCount(0);
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: «Professionals» muestra la lista con lo que hace cada una y el detalle de la elegida", async ({ page }) => {
    await openScreen(page);
    await offer(page, [seed.a1, seed.b1]);
    await openCatalogSection(page, "professionals");

    for (const p of [seed.p1, seed.p2, seed.p3]) await expect(page.getByTestId(`booking-pro-${p.id}`)).toBeVisible();
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 0 of \d+ services$/);
    await expect(page.getByTestId(`booking-pro-no-schedule-${seed.p3.id}`)).toHaveText("No schedule");
    await expect(page.getByTestId(`booking-pro-no-schedule-${seed.p1.id}`)).toHaveCount(0);

    await page.getByTestId("booking-professionals-search").fill(`${STAMP} Dos`);
    await expect(page.getByTestId(`booking-pro-${seed.p2.id}`)).toBeVisible();
    await expect(page.getByTestId(`booking-pro-${seed.p1.id}`)).toHaveCount(0);
    await page.getByTestId("booking-professionals-search").fill("");

    await setSwitch(page, `booking-pro-check-${seed.p1.id}`, true);
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    const detail = page.getByTestId(`booking-pro-detail-${seed.p1.id}`);
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(seed.p1.name);
    await expect(page.getByTestId(`booking-pro-detail-check-${seed.p1.id}`)).toBeChecked();

    await page.getByTestId(`booking-pro-open-${seed.p3.id}`).click();
    await expect(page.getByTestId(`booking-pro-detail-${seed.p3.id}`)).toBeVisible();
    await expect(page.getByTestId(`booking-pro-detail-no-schedule-${seed.p3.id}`)).toContainText("No working hours entered");
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: el detalle agrupa por categoría solo lo que se ofrece, con «All» / «None», y guía si falta algo", async ({ page }) => {
    await openScreen(page);
    await offer(page, [seed.a1, seed.a2, seed.b1]);
    await openCatalogSection(page, "professionals");

    // Not marked yet: it says how to turn her on instead of listing services.
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await expect(page.getByTestId("booking-pro-not-bookable")).toContainText("Turn on «Can be chosen online»");
    await setSwitch(page, `booking-pro-detail-check-${seed.p1.id}`, true);

    await expect(page.getByTestId("booking-pro-group")).toHaveCount(2);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b2}`)).toHaveCount(0); // not offered, not shown

    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`).check();
    await expect(page.getByTestId("booking-pro-detail-count")).toHaveText(/^Does 1 of 3 services$/);
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(page.getByTestId("booking-pro-detail-count")).toHaveText(/^Does 3 of 3 services$/);
    await page.getByTestId(`booking-pro-none-${seed.p1.id}`).click();
    await expect(page.getByTestId("booking-pro-detail-count")).toHaveText(/^Does 0 of 3 services$/);

    await page.getByTestId("booking-pro-service-search").fill(`${STAMP} Manic`);
    await expect(page.getByTestId("booking-pro-group")).toHaveCount(1);
    await page.getByTestId("booking-pro-service-search").fill("");
    await page.getByRole("button", { name: `All: ${seed.catA}` }).click();
    await expect(page.getByTestId("booking-pro-detail-count")).toHaveText(/^Does 2 of 3 services$/);
  });

  test("AC6: si no se ofrece ningún servicio lo avisa y lleva a «Services»", async ({ page }) => {
    await openScreen(page);
    await openCatalogSection(page, "professionals");
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await setSwitch(page, `booking-pro-detail-check-${seed.p1.id}`, true);
    const empty = page.getByTestId("booking-pro-no-offered");
    await expect(empty).toContainText("You do not offer any service online yet");
    await empty.getByRole("button", { name: "Go to «Services»" }).click();
    await expect(page.getByTestId("booking-catalog-tab-services")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-services-section")).toBeVisible();
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: «Copy from another professional» le pone los mismos servicios", async ({ page }) => {
    await openScreen(page);
    await offer(page, [seed.a1, seed.b1, seed.b2]);
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${seed.p1.id}`, true);
    await setSwitch(page, `booking-pro-check-${seed.p2.id}`, true);

    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`).check();
    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b1}`).check();

    await page.getByTestId(`booking-pro-open-${seed.p2.id}`).click();
    await expect(proCount(page, seed.p2.id)).toHaveText(/^Does 0 of 3 services$/);
    await page.getByTestId(`booking-pro-copy-${seed.p2.id}`).selectOption({ value: String(seed.p1.id) });
    await expect(proCount(page, seed.p2.id)).toHaveText(/^Does 2 of 3 services$/);
    await expect(page.getByTestId(`booking-pro-service-${seed.p2.id}-${seed.a1}`)).toBeChecked();
    await expect(page.getByTestId(`booking-pro-service-${seed.p2.id}-${seed.b1}`)).toBeChecked();
    await expect(page.getByTestId(`booking-pro-service-${seed.p2.id}-${seed.b2}`)).not.toBeChecked();
  });

  // ── 8 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC8: lo que no se ofrece no aparece, un aviso lo cuenta y deja de ofrecerse a todas", async ({ page }) => {
    await openScreen(page);
    await offer(page, [seed.a1, seed.b1]);
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${seed.p1.id}`, true);
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 2 of 2 services$/);
    await expect(page.getByTestId("booking-pro-hidden-note")).toContainText("not offered online and do not show here");

    await page.getByTestId("booking-pro-hidden-note").getByRole("button", { name: "Go to «Services»" }).click();
    await expect(page.getByTestId("booking-services-section")).toBeVisible();

    // Stop offering one: it disappears from her list.
    await page.getByTestId("booking-services-search").fill(STAMP);
    await page.getByTestId(`booking-service-${seed.a1}`).uncheck();
    await openCatalogSection(page, "professionals");
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 1 of 1 services$/);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`)).toHaveCount(0);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b1}`)).toBeChecked();
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC9: se guarda con el «Save» de la pantalla, se conserva al recargar y «Discard» lo deshace", async ({ page }) => {
    await openScreen(page);
    await offer(page, [seed.a1, seed.b1]);
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${seed.p1.id}`, true);
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(page.getByTestId("booking-unsaved")).toBeVisible();
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();

    await page.reload();
    await openBookingTab(page, "catalog");
    await openCatalogSection(page, "professionals");
    await expect(page.getByTestId(`booking-pro-check-${seed.p1.id}`)).toBeChecked();
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 2 of 2 services$/);

    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await page.getByTestId(`booking-pro-none-${seed.p1.id}`).click();
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 0 of 2 services$/);
    await page.getByTestId("booking-discard").click();
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 2 of 2 services$/);

    // The server's refusal (a professional with no service) is covered by rsv-02b «C4».
  });

  // ── 10 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC10: en el móvil «Professionals» son dos pasos: la lista y su detalle con un botón para volver", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openScreen(page);
    await offer(page, [seed.a1]);
    await openCatalogSection(page, "professionals");

    const detail = page.getByTestId(`booking-pro-detail-${seed.p1.id}`);
    await expect(page.getByTestId(`booking-pro-${seed.p1.id}`)).toBeVisible();
    await expect(detail).toBeHidden();
    await expect(page.getByTestId("booking-pro-back")).toBeHidden();

    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await expect(detail).toBeVisible();
    await expect(page.getByTestId(`booking-pro-${seed.p1.id}`)).toBeHidden();
    await page.getByTestId("booking-pro-back").click();
    await expect(page.getByTestId(`booking-pro-${seed.p1.id}`)).toBeVisible();
    await expect(detail).toBeHidden();

    // No horizontal scroll on the page.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ── 11 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC11: en tema oscuro las dos secciones se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await openScreen(page);
    await offer(page, [seed.a1]);

    const contrast = (testId: string) =>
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

    for (const id of [`booking-category-count-${seed.catA}`, "booking-services-count"]) {
      await onlyMyServices(page);
      const c = await contrast(id);
      expect(c.text, `${id}: el texto no se pierde en el fondo`).not.toBe(c.bg);
    }
    await openCatalogSection(page, "professionals");
    const c = await contrast(`booking-pro-count-${seed.p1.id}`);
    expect(c.text, "el texto de la lista de profesionales no se pierde en el fondo").not.toBe(c.bg);
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
