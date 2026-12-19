import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  apiGetJson,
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

// HU-91 · Configuración → Reservas online → «Qué se reserva»: «Servicios» como lista de categorías + detalle,
// «Profesionales» igual que en HU-87. requirements/user_stories/HU-91-reservas-online-categorias-lista-y-detalle.md
//
//  1  dos secciones con sus conteos         6  una categoría larga muestra las primeras 12 y «Ver los N»
//  2  lista de categorías, «Tratamientos»   7  «Profesionales» sigue igual (lista, detalle, copiar, lo que no se
//     al final, con «X de Y»                   ofrece, guardar y descartar)
//  3  casilla de categoría (todo / algunos) 8  móvil: categorías → detalle → volver (y profesionales)
//  4  detalle: buscar en la categoría,      9  tema oscuro
//     «solo los que se ofrecen», todos/ninguno  (los botones de la tarjeta de estado: hu-88)
//  5  buscar por categoría o servicio       10  cambiar de categoría no agranda ni achica la página (no «salta»)
//
// El salón demo se comparte con otros specs, así que cada test ubica SUS filas por id y por el sello `STAMP` en
// el nombre.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const STAMP = `HU91 ${Date.now()}`;

type Seed = {
  catA: string; // category names are the group keys
  catB: string;
  treat: string; // the salon's «Tratamientos» category (as the server names it)
  treatIds: number[]; // 13 services of this test in «Tratamientos»: more than the 12 shown at first
  a1: number;
  a2: number;
  b1: number;
  b2: number;
  b3: number;
  p1: { id: number; name: string };
  p2: { id: number; name: string };
  p3: { id: number; name: string }; // no working hours
};

test.describe("HU-91 · «Qué se reserva»: categorías en lista y detalle", () => {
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
    // «Tratamientos» is the one that must always come last: use the salon's own if it has it, else create it.
    const existing = await apiGetJson<{ id: number; name: string }[]>(request, token, "/api/service-categories");
    const treatments =
      existing.find((c) => c.name.trim().toLowerCase() === "tratamientos") ??
      (await apiPostJson<{ id: number; name: string }>(request, token, "/api/service-categories", { name: "Tratamientos", accentKey: "stone" }));
    const treatIds: number[] = [];
    for (let i = 1; i <= 13; i++) treatIds.push(await seedService(request, treatments.id, `${STAMP} Ritual ${i}`));
    seed = {
      catA,
      catB,
      treat: treatments.name,
      treatIds,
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

  /** The list shows only this test's categories: a search by text matches their services' names. */
  async function onlyMyServices(page: Page) {
    await page.getByTestId("booking-services-search").fill(STAMP);
    await expect(page.getByTestId(`booking-category-open-${seed.catA}`)).toBeVisible();
  }

  /** Which of this test's categories holds each seeded service. */
  function categoryOf(id: number): string {
    if (id === seed.a1 || id === seed.a2) return seed.catA;
    return seed.catB;
  }

  /** Offers these services through the screen (picks each one's category first). */
  async function offer(page: Page, ids: number[]) {
    await openCatalogSection(page, "services");
    await onlyMyServices(page);
    for (const id of ids) {
      await page.getByTestId(`booking-category-open-${categoryOf(id)}`).click();
      await page.getByTestId(`booking-service-${id}`).check();
    }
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

  test("AC2: la lista de categorías va ordenada, con «X de Y» y «Tratamientos» siempre al final", async ({ page }) => {
    await openScreen(page);
    const ids = await page.locator('[data-testid^="booking-category-open-"]').evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-testid")!.replace("booking-category-open-", "")),
    );
    expect(ids.indexOf(seed.catA), "alphabetical: Cabello before Unas").toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(seed.catA)).toBeLessThan(ids.indexOf(seed.catB));
    expect(ids[ids.length - 1], "«Tratamientos» is always last").toBe(seed.treat);
    await expect(page.getByTestId("booking-category-last-divider")).toBeVisible();

    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("0 of 2 offered");
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("0 of 3 offered");
    await page.getByTestId(`booking-category-open-${seed.catA}`).click();
    await expect(page.getByTestId("booking-category-detail-title")).toHaveText(seed.catA);
    await expect(page.getByTestId(`booking-service-${seed.a1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toHaveCount(0); // only the category picked
    await page.getByTestId(`booking-service-${seed.a1}`).check();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("1 of 2 offered");
    await expect(page.getByTestId("booking-category-detail-count")).toHaveText("1 of 2 offered online");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: la casilla de la categoría ofrece todo, quita todo y muestra «algunos»", async ({ page }) => {
    await openScreen(page);
    await onlyMyServices(page);
    const check = page.getByTestId(`booking-category-check-${seed.catA}`);
    await check.check();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("2 of 2 offered");
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("0 of 3 offered");
    await expect(check).toBeChecked();

    await page.getByTestId(`booking-category-open-${seed.catA}`).click();
    await page.getByTestId(`booking-service-${seed.a1}`).uncheck();
    expect(await check.evaluate((el: HTMLInputElement) => el.indeterminate), "some of it: the box says «some»").toBe(true);
    expect(await page.getByTestId("booking-category-detail-check").evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);

    await check.click(); // some → all
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("2 of 2 offered");
    await check.click(); // all → none
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("0 of 2 offered");
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^0 of \d+$/);
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: en el detalle se busca en la categoría, «Only the ones offered» y «All» / «None» actúan sobre lo que se ve", async ({ page }) => {
    await openScreen(page);
    await onlyMyServices(page);
    await page.getByTestId(`booking-category-open-${seed.catB}`).click();
    await page.getByTestId("booking-category-search").fill(`${STAMP} Manic`);
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).toHaveCount(0);
    await page.getByTestId("booking-services-all").click(); // only what the search shows
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("1 of 3 offered");
    await page.getByTestId("booking-category-search").fill("zzz no existe zzz");
    await expect(page.getByTestId("booking-category-empty")).toHaveText("Nothing matches the search.");
    await page.getByTestId("booking-category-search").fill("");

    await setSwitch(page, "booking-services-only-offered", true);
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).toHaveCount(0);
    await setSwitch(page, "booking-services-only-offered", false);

    await page.getByTestId("booking-services-all").click();
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("3 of 3 offered");
    await page.getByTestId("booking-services-none").click();
    await expect(page.getByTestId(`booking-category-count-${seed.catB}`)).toHaveText("0 of 3 offered");
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: el buscador de la lista encuentra por categoría o por servicio y, sin resultados, lo dice", async ({ page }) => {
    await openScreen(page);
    await page.getByTestId("booking-services-search").fill(`${STAMP} Manic`);
    await expect(page.getByTestId("booking-category")).toHaveCount(1); // by a service's name
    await expect(page.getByTestId("booking-category-detail-title")).toHaveText(seed.catB);
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();

    await page.getByTestId("booking-services-search").fill(`${STAMP} Cabello`);
    await expect(page.getByTestId("booking-category")).toHaveCount(1); // by the category's name
    await expect(page.getByTestId(`booking-service-${seed.a2}`)).toBeVisible();

    await page.getByTestId("booking-services-search").fill("zzz no existe zzz");
    await expect(page.getByTestId("booking-services-empty")).toHaveText("Nothing matches the search.");
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: una categoría larga muestra las primeras 12 y el resto con «See all»", async ({ page }) => {
    await openScreen(page);
    await page.getByTestId(`booking-category-open-${seed.treat}`).click();
    await expect(page.locator('[data-testid^="booking-service-"]:not([data-testid^="booking-services-"])')).toHaveCount(12);
    await expect(page.getByTestId("booking-category-truncated")).toContainText(/Showing 12 of \d+/);
    await page.getByTestId("booking-category-show-all").click();
    await expect(page.getByTestId("booking-category-truncated")).toHaveCount(0);
    await expect(page.getByTestId(`booking-service-${seed.treatIds[12]}`)).toBeVisible();
    await page.getByTestId(`booking-service-${seed.treatIds[12]}`).check();
    await expect(page.getByTestId("booking-catalog-tab-services-count")).toHaveText(/^1 of \d+$/);
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: «Professionals» muestra la lista con lo que hace cada una y el detalle de la elegida", async ({ page }) => {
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

  test("AC7: el detalle agrupa por categoría solo lo que se ofrece, con «All» / «None», y guía si falta algo", async ({ page }) => {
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

  test("AC7: si no se ofrece ningún servicio lo avisa y lleva a «Services»", async ({ page }) => {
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

  test("AC7: lo que no se ofrece no aparece, un aviso lo cuenta y deja de ofrecerse a todas", async ({ page }) => {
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
    await page.getByTestId(`booking-category-open-${categoryOf(seed.a1)}`).click();
    await page.getByTestId(`booking-service-${seed.a1}`).uncheck();
    await openCatalogSection(page, "professionals");
    await expect(proCount(page, seed.p1.id)).toHaveText(/^Does 1 of 1 services$/);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`)).toHaveCount(0);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b1}`)).toBeChecked();
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: se guarda con el «Save» de la pantalla, se conserva al recargar y «Discard» lo deshace", async ({ page }) => {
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

  test("AC8: en el móvil «Services» y «Professionals» son dos pasos: la lista y su detalle con un botón para volver", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openScreen(page);
    await onlyMyServices(page);
    const catDetail = page.getByTestId(`booking-category-detail-${seed.catA}`);
    await expect(page.getByTestId(`booking-category-open-${seed.catA}`)).toBeVisible();
    await expect(catDetail).toBeHidden();
    await expect(page.getByTestId("booking-category-back")).toBeHidden();
    await page.getByTestId(`booking-category-open-${seed.catA}`).click();
    await expect(catDetail).toBeVisible();
    await expect(page.getByTestId(`booking-category-open-${seed.catA}`)).toBeHidden();
    await page.getByTestId(`booking-service-${seed.a1}`).check();
    await page.getByTestId("booking-category-back").click();
    await expect(page.getByTestId(`booking-category-count-${seed.catA}`)).toHaveText("1 of 2 offered");
    await expect(catDetail).toBeHidden();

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

  test("AC9: en tema oscuro las dos secciones se leen", async ({ page }) => {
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

  // ── 10 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC10: cambiar entre una categoría corta y una larga no agranda ni achica la pantalla", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScreen(page);
    await openCatalogSection(page, "services");

    const heights = async () => ({
      section: (await page.getByTestId("booking-services-section").boundingBox())!.height,
      page: await page.evaluate(() => document.documentElement.scrollHeight),
    });
    // A category with 2 services, one with 3 and one with 13 (12 shown + the «Showing 12 of 13» line): the same size.
    const sizes: { section: number; page: number }[] = [];
    for (const cat of [seed.catA, seed.catB, seed.treat, seed.catA]) {
      await page.getByTestId(`booking-category-open-${cat}`).click();
      await expect(page.getByTestId("booking-category-detail-title")).toBeVisible();
      sizes.push(await heights());
    }
    for (const size of sizes) {
      expect(Math.abs(size.section - sizes[0].section), "la sección de servicios mide lo mismo en todas las categorías").toBeLessThanOrEqual(2);
      expect(Math.abs(size.page - sizes[0].page), "la página mide lo mismo en todas las categorías").toBeLessThanOrEqual(2);
    }
  });
});
