import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { apiGetJson, apiPostJson, loginAsDemoApi, putProfessionalSchedules, setTenantFeatureFlag } from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import { ONLINE_BOOKING_FLAG, putBookingCatalogApi, resetBookingSettings, setBookingFlagGlobally } from "../fixtures/booking";
import { openBookingTab, openCatalogStep, setSwitch } from "../fixtures/ui";

// HU-89 · Configuración → Reservas online → «Qué se reserva» como asistente de 3 pasos.
// requirements/user_stories/HU-89-reservas-online-que-se-reserva-asistente.md
//
//  1  paso 1: una ficha por categoría, en orden y con «Tratamientos» siempre al final
//  2  el interruptor de la ficha ofrece/quita toda la categoría; «Todas / Ninguna»; resumen
//  3  «Ajustar» abre el paso 2 con esa categoría abierta; solo se listan las ofrecidas; las parciales abren solas
//  4  paso 2: tildar servicios, «Todos / Ninguno» por categoría, buscar; la categoría no desaparece al vaciarla
//  5  paso 3: una fila por profesional (interruptor, «Hace X de Y», sin horario, fichas de categoría)
//  6  tocar una ficha de categoría la da o la quita; la parcial muestra N/M
//  7  «Todos / Ninguno», «Ajustar» (servicio por servicio) y «Copiar de otra profesional»
//  8  lo que no se ofrece no aparece, y apagar una categoría la quita de todas las profesionales
//  9  el stepper y «Atrás / Siguiente» mueven entre pasos; los botones de la tarjeta de estado abren el paso 1 y el 3
//  10 se guarda como antes (recargar y descartar)
//  11 móvil sin desborde, en los tres pasos
//  12 tema oscuro
//
// El salón demo se comparte con otros specs, así que cada test ubica SUS fichas y filas por nombre/id con el sello
// `STAMP`. Que las categorías de un salón real con 10 servicios o menos abran todas solas no aplica ya: en el paso 2
// solo abren las parciales; ese orden y esa regla los cubre también `BookingCatalogSection.test.tsx`.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const STAMP = `HU89 ${Date.now()}`;

type Seed = {
  catA: string; // category names are the tiles' keys
  catB: string;
  treat: string; // the salon's «Tratamientos» category (as the server names it)
  a1: number;
  a2: number;
  b1: number;
  b2: number;
  b3: number;
  p1: { id: number; name: string };
  p2: { id: number; name: string };
  p3: { id: number; name: string }; // no working hours
};

test.describe("HU-89 · «Qué se reserva» como asistente de 3 pasos", () => {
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
    await seedService(request, treatments.id, `${STAMP} Botox`);
    seed = {
      catA,
      catB,
      treat: treatments.name,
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

  async function openScreen(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking"); // straight to the screen: on a phone the settings list is not on screen
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    await openBookingTab(page, "catalog");
  }

  const tile = (page: Page, cat: string) => page.getByTestId(`booking-cat-tile-${cat}`);
  const catSwitch = (cat: string) => `booking-cat-switch-${cat}`;
  const proCount = (page: Page, id: number) => page.getByTestId(`booking-pro-count-${id}`);
  const summary = (page: Page) => page.getByTestId("booking-categories-summary");

  /** Step 1: offers these categories (their whole services). */
  async function offerCategories(page: Page, ...cats: string[]) {
    await openCatalogStep(page, 1);
    for (const c of cats) await setSwitch(page, catSwitch(c), true);
  }

  /** Step 3: turns a professional on. */
  async function turnProOn(page: Page, id: number) {
    await openCatalogStep(page, 3);
    await setSwitch(page, `booking-pro-check-${id}`, true);
  }

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: el paso 1 muestra una ficha por categoría, en orden, con «Tratamientos» siempre al final", async ({ page }) => {
    await openScreen(page);
    const stepper = page.getByRole("navigation", { name: "Steps to set up what can be booked" });
    await expect(stepper.getByRole("button")).toHaveText([/Categories/, /Adjustments/, /Professionals/]);
    await expect(page.getByTestId("booking-catalog-step-1")).toHaveAttribute("aria-current", "step");

    const ids = await page.locator('[data-testid^="booking-cat-tile-"]').evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-testid")!.replace("booking-cat-tile-", "")),
    );
    expect(ids.indexOf(seed.catA), "alphabetical: Cabello before Unas").toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(seed.catA)).toBeLessThan(ids.indexOf(seed.catB));
    expect(ids[ids.length - 1], "«Tratamientos» is always last").toBe(seed.treat);

    await expect(tile(page, seed.catA)).toContainText("2 services");
    await expect(tile(page, seed.catB)).toContainText("3 services");
    await expect(page.getByTestId(`booking-cat-status-${seed.catA}`)).toHaveText("Not offered");
    await expect(page.getByTestId(catSwitch(seed.catA))).not.toBeChecked();
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: el interruptor de una ficha ofrece o quita toda la categoría, y el resumen lo cuenta", async ({ page }) => {
    await openScreen(page);
    await setSwitch(page, catSwitch(seed.catA), true);
    await expect(page.getByTestId(`booking-cat-status-${seed.catA}`)).toHaveText("All offered");
    await expect(tile(page, seed.catA)).toHaveAttribute("data-state", "all");
    await expect(summary(page)).toHaveText("2 services offered in 1 categories");

    await setSwitch(page, catSwitch(seed.catB), true);
    await expect(summary(page)).toHaveText("5 services offered in 2 categories");
    await setSwitch(page, catSwitch(seed.catA), false);
    await expect(tile(page, seed.catA)).toHaveAttribute("data-state", "none");
    await expect(summary(page)).toHaveText("3 services offered in 1 categories");

    // «All» / «None» on every category at once.
    await page.getByTestId("booking-categories-all").click();
    await expect(page.getByTestId(catSwitch(seed.catA))).toBeChecked();
    await expect(page.getByTestId(catSwitch(seed.treat))).toBeChecked();
    await page.getByTestId("booking-categories-none").click();
    await expect(summary(page)).toHaveText("0 services offered in 0 categories");
    await expect(page.getByTestId(catSwitch(seed.catB))).not.toBeChecked();
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: «Ajustar» abre el paso 2 con esa categoría abierta; solo se listan las ofrecidas y las parciales abren solas", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA, seed.catB);
    await expect(page.getByTestId(`booking-cat-adjust-${seed.catA}`)).toBeVisible();
    await expect(page.getByTestId(`booking-cat-adjust-${seed.treat}`)).toHaveCount(0); // not offered: nothing to adjust

    await page.getByTestId(`booking-cat-adjust-${seed.catB}`).click();
    await expect(page.getByTestId("booking-catalog-step-2")).toHaveAttribute("aria-current", "step");
    await expect(page.getByTestId(`booking-category-toggle-${seed.catB}`)).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId(`booking-category-toggle-${seed.catA}`)).toHaveAttribute("aria-expanded", "false"); // complete
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    await expect(page.getByTestId(`booking-category-toggle-${seed.treat}`)).toHaveCount(0); // not offered: not listed

    // Offered in part → it opens by itself the next time the step is opened.
    await page.getByTestId(`booking-service-${seed.b2}`).uncheck();
    await openCatalogStep(page, 1);
    await expect(page.getByTestId(`booking-cat-status-${seed.catB}`)).toHaveText("2 of 3 · some offered");
    await expect(tile(page, seed.catB)).toHaveAttribute("data-state", "some");
    await page.getByTestId("booking-step-next").click();
    await expect(page.getByTestId("booking-catalog-step-2")).toHaveAttribute("aria-current", "step");
    await expect(page.getByTestId(`booking-category-toggle-${seed.catB}`)).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId(`booking-category-toggle-${seed.catA}`)).toHaveAttribute("aria-expanded", "false");
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: en el paso 2 se tildan servicios, «Todos / Ninguno» actúan por categoría y buscar; vaciar una categoría no la hace desaparecer", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catB);
    await page.getByTestId("booking-step-next").click();
    const count = page.getByTestId(`booking-category-count-${seed.catB}`);
    await page.getByTestId(`booking-category-toggle-${seed.catB}`).click(); // complete → starts folded
    await expect(count).toContainText("3 of 3 offered");

    await page.getByTestId(`booking-category-${seed.catB}-none`).click();
    await expect(count).toContainText("0 of 3 offered");
    await page.getByTestId(`booking-category-${seed.catB}-all`).click();
    await expect(count).toContainText("3 of 3 offered");

    // Search: only what matches, and «None» acts on what the search shows.
    await page.getByTestId("booking-services-search").fill(`${STAMP} Pedicura`);
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).toBeVisible();
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toHaveCount(0);
    await page.getByTestId(`booking-category-${seed.catB}-none`).click();
    await expect(page.getByTestId(`booking-service-${seed.b2}`)).not.toBeChecked();
    await page.getByTestId("booking-services-search").fill(`${STAMP} zzz`);
    await expect(page.getByTestId("booking-services-empty")).toContainText("Nothing matches the search.");
    await page.getByTestId("booking-services-search").fill("");
    await expect(count).toContainText("2 of 3 offered");

    // Unticking the last services does not make the category vanish from the step.
    await page.getByTestId(`booking-service-${seed.b1}`).uncheck();
    await page.getByTestId(`booking-service-${seed.b3}`).uncheck();
    await expect(count).toContainText("0 of 3 offered");
    await expect(page.getByTestId(`booking-category-toggle-${seed.catB}`)).toBeVisible();
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: el paso 3 tiene una fila por profesional con su interruptor, cuántos servicios hace y el aviso «Sin horario»", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA);
    await openCatalogStep(page, 3);
    for (const p of [seed.p1, seed.p2, seed.p3]) await expect(page.getByTestId(`booking-pro-${p.id}`)).toBeVisible();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 0 of 2 services");
    await expect(page.getByTestId(`booking-pro-no-schedule-${seed.p3.id}`)).toContainText("No schedule");
    await expect(page.getByTestId(`booking-pro-no-schedule-${seed.p1.id}`)).toHaveCount(0);

    // Off: no chips, only the way to turn her on. On: one chip per offered category.
    await expect(page.getByTestId(`booking-pro-not-bookable-${seed.p1.id}`)).toContainText("Turn on «Can be chosen online»");
    await expect(page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catA}`)).toHaveCount(0);
    await setSwitch(page, `booking-pro-check-${seed.p1.id}`, true);
    await expect(page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catA}`)).toBeVisible();
    await expect(page.getByTestId(`booking-pro-not-bookable-${seed.p1.id}`)).toHaveCount(0);

    await page.getByTestId("booking-professionals-search").fill(seed.p2.name);
    await expect(page.getByTestId(`booking-pro-${seed.p2.id}`)).toBeVisible();
    await expect(page.getByTestId(`booking-pro-${seed.p1.id}`)).toHaveCount(0);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: tocar una ficha de categoría se la da a la profesional o se la quita, y la parcial muestra N/M", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA, seed.catB);
    await turnProOn(page, seed.p1.id);
    const chipA = page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catA}`);
    const chipB = page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catB}`);
    await expect(chipA).toHaveAttribute("data-state", "none");

    await chipA.click();
    await expect(chipA).toHaveAttribute("data-state", "all");
    await expect(chipA).toHaveAttribute("aria-pressed", "true");
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 2 of 5 services");
    await chipB.click();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 5 of 5 services");
    await chipA.click();
    await expect(chipA).toHaveAttribute("data-state", "none");
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 3 of 5 services");

    // One service less in a category → the chip shows «2/3».
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b3}`).uncheck();
    await expect(chipB).toHaveAttribute("data-state", "some");
    await expect(chipB).toContainText("2/3");
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: «Todos / Ninguno», «Ajustar» servicio por servicio y «Copiar de otra profesional»", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA, seed.catB);
    await turnProOn(page, seed.p1.id);
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 5 of 5 services");
    await page.getByTestId(`booking-pro-none-${seed.p1.id}`).click();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 0 of 5 services");

    // «Adjust»: her services one by one, grouped by category, with a search.
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    const detail = page.getByTestId(`booking-pro-detail-${seed.p1.id}`);
    await expect(detail.getByTestId("booking-pro-group")).not.toHaveCount(0);
    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.a1}`).check();
    await page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b2}`).check();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 2 of 5 services");
    await page.getByTestId("booking-pro-service-search").fill(`${STAMP} Pedicura`);
    await expect(page.getByTestId(`booking-pro-service-${seed.p1.id}-${seed.b1}`)).toHaveCount(0);
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click(); // closes it
    await expect(detail).toHaveCount(0);

    // «Copy from another professional».
    await setSwitch(page, `booking-pro-check-${seed.p2.id}`, true);
    await page.getByTestId(`booking-pro-open-${seed.p2.id}`).click();
    await page.getByTestId(`booking-pro-copy-${seed.p2.id}`).selectOption({ value: String(seed.p1.id) });
    await expect(proCount(page, seed.p2.id)).toHaveText("Does 2 of 5 services");
  });

  // ── 8 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC8: lo que no se ofrece no aparece en el paso 3, y apagar una categoría se la quita a todas las profesionales", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA);
    await turnProOn(page, seed.p1.id);
    await expect(page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catB}`)).toHaveCount(0);
    await expect(page.getByTestId("booking-pro-hidden-note")).toContainText("services are not offered online");
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 2 of 2 services");

    await openCatalogStep(page, 1);
    await setSwitch(page, catSwitch(seed.catA), false);
    await openCatalogStep(page, 3);
    await expect(page.getByTestId("booking-pro-no-offered")).toContainText("You do not offer any service online yet");
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 0 of 0 services");
    await page.getByTestId("booking-pro-go-categories").click();
    await expect(page.getByTestId("booking-catalog-step-1")).toHaveAttribute("aria-current", "step");

    // Offered again, she does not do it any more: turning the category off took it from her.
    await setSwitch(page, catSwitch(seed.catA), true);
    await openCatalogStep(page, 3);
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 0 of 2 services");
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC9: el stepper y «Atrás / Siguiente» mueven entre pasos; los botones de la tarjeta de estado abren el paso 1 y el 3", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA);
    await page.getByTestId("booking-step-next").click();
    await expect(page.getByTestId("booking-services-section")).toBeVisible();
    await page.getByTestId("booking-step-next").click();
    await expect(page.getByTestId("booking-professionals-section")).toBeVisible();
    await expect(page.getByTestId("booking-catalog-step-3")).toHaveAttribute("aria-current", "step");
    await page.getByTestId("booking-step-back").click();
    await expect(page.getByTestId("booking-services-section")).toBeVisible();
    await openCatalogStep(page, 1);
    await expect(page.getByTestId("booking-categories-section")).toBeVisible();

    await page.getByTestId("booking-step-professionals").click();
    await expect(page.getByTestId("booking-catalog-step-3")).toHaveAttribute("aria-current", "step");
    await page.getByTestId("booking-step-services").click();
    await expect(page.getByTestId("booking-catalog-step-1")).toHaveAttribute("aria-current", "step");
    // From another tab, the button brings the person back to «What can be booked».
    await openBookingTab(page, "rules");
    await page.getByTestId("booking-step-professionals").click();
    await expect(page.getByTestId("booking-tab-catalog")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-catalog-step-3")).toHaveAttribute("aria-current", "step");
  });

  // ── 10 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC10: se guarda con «Guardar cambios», se ve al recargar y «Descartar» devuelve lo guardado", async ({ page }) => {
    await openScreen(page);
    await offerCategories(page, seed.catA);
    await turnProOn(page, seed.p1.id);
    await page.getByTestId(`booking-pro-all-${seed.p1.id}`).click();
    await expect(page.getByTestId("booking-unsaved")).toBeVisible();
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId(catSwitch(seed.catA))).toBeChecked();
    await expect(page.getByTestId(catSwitch(seed.catB))).not.toBeChecked();
    await openCatalogStep(page, 3);
    await expect(page.getByTestId(`booking-pro-check-${seed.p1.id}`)).toBeChecked();
    await expect(proCount(page, seed.p1.id)).toHaveText("Does 2 of 2 services");

    // Discard brings back what was saved, in every step.
    await openCatalogStep(page, 1);
    await setSwitch(page, catSwitch(seed.catB), true);
    await expect(page.getByTestId("booking-unsaved")).toBeVisible();
    await page.getByTestId("booking-discard").click();
    await expect(page.getByTestId("booking-unsaved")).toHaveCount(0);
    await expect(page.getByTestId(catSwitch(seed.catB))).not.toBeChecked();
    await expect(page.getByTestId(catSwitch(seed.catA))).toBeChecked();
  });

  // ── 11 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC11: en el móvil los tres pasos entran en la pantalla, sin desplazamiento horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openScreen(page);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    await offerCategories(page, seed.catA, seed.catB);
    await expect(tile(page, seed.catA)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
    const box = await tile(page, seed.catA).boundingBox();
    expect(box!.width, "one tile per row on a phone").toBeGreaterThan(300);

    await page.getByTestId(`booking-cat-adjust-${seed.catB}`).click();
    await expect(page.getByTestId(`booking-service-${seed.b1}`)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);

    await turnProOn(page, seed.p1.id);
    await page.getByTestId(`booking-pro-open-${seed.p1.id}`).click();
    await expect(page.getByTestId(`booking-pro-detail-${seed.p1.id}`)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
    const chip = await page.getByTestId(`booking-pro-cat-${seed.p1.id}-${seed.catA}`).boundingBox();
    expect(chip!.height, "touch target of at least 44 px").toBeGreaterThanOrEqual(43);
  });

  // ── 12 ──────────────────────────────────────────────────────────────────────────────────────

  test("AC12: en tema oscuro los tres pasos se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await openScreen(page);
    await offerCategories(page, seed.catA);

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

    const c1 = await contrast(`booking-cat-status-${seed.catA}`);
    expect(c1.text, "the status of a tile does not get lost in its background").not.toBe(c1.bg);
    await page.getByTestId("booking-step-next").click();
    const c2 = await contrast("booking-services-count");
    expect(c2.text, "the count of step 2 does not get lost in its background").not.toBe(c2.bg);
    await openCatalogStep(page, 3);
    const c3 = await contrast(`booking-pro-count-${seed.p1.id}`);
    expect(c3.text, "the professionals' counts do not get lost in their background").not.toBe(c3.bg);
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
