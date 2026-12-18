import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  loginAsDemoApi,
  loginPlatformAdminApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  putBookingAddressApi,
  putBookingCatalogApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
} from "../fixtures/booking";
import { openBookingTab, openCatalogSection, openSettingsSection } from "../fixtures/ui";

// HU-88 · Configuración → Reservas online: el estado de la página con pasos (Opción A de los mockups).
// requirements/user_stories/HU-88-reservas-online-estado-con-pasos.md
//
//  1  sin completar: titular «cerrada», progreso «0 de 3», interruptor bloqueado y 3 pasos pendientes con su botón
//  2  «Marcar servicios» / «Elegir profesionales» llevan a la sección donde se resuelve cada paso
//  3  cada paso hecho se marca y muestra su resumen («N de M servicios / profesionales»), el progreso avanza
//  4  todo listo (todavía cerrada): titular de «lista para abrir», interruptor habilitado y resaltado
//  5  abierta: titular «abierta», enlace con Copiar / Abrir / Compartir y chips; «Compartir» abre su pestaña
//  6  apagar la página la deja otra vez «lista para abrir»
//  7  el texto introductorio es más corto
//  8  móvil: sin scroll horizontal y botones de al menos 44 px en los tres estados
//  9  tema oscuro: el titular y los pasos se leen
//
// El salón demo se comparte con otros specs, así que los conteos («N de M») se comprueban por su forma y no por su
// valor. Cada test deja al salón «sin configurar» al terminar (la configuración afecta a los demás specs).

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-88 · Estado de «Reservas online» con pasos", () => {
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
    await reset(request);
  });

  test.afterAll(async ({ request }) => {
    await reset(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  async function reset(request: APIRequestContext) {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
  }

  /** The switch's input is visually hidden: click the label that wraps it, only when it must change. */
  async function setSwitch(page: Page, testId: string, on: boolean) {
    const input = page.getByTestId(testId);
    if ((await input.isChecked()) !== on) {
      await page.locator("label", { has: input }).click();
    }
    if (on) await expect(input).toBeChecked();
    else await expect(input).not.toBeChecked();
  }

  async function openScreen(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await openSettingsSection(page, "Online booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
  }

  /** The demo salon collects services from other specs: search by the seeded one so its category opens. */
  async function chooseWhatIsBookable(page: Page) {
    await openBookingTab(page, "catalog");
    await openCatalogSection(page, "services");
    await page.getByTestId("booking-services-search").fill(salon.serviceFullName);
    // On a phone the categories and the services of one are two screens: open the category first.
    await page.getByTestId(`booking-category-open-${salon.categoryName}`).click();
    await expect(page.getByTestId(`booking-service-${salon.serviceId}`)).toBeVisible();
    await page.getByTestId(`booking-service-${salon.serviceId}`).check();
    await openCatalogSection(page, "professionals");
    await setSwitch(page, `booking-pro-check-${salon.professionalId}`, true);
    await page.getByTestId(`booking-pro-open-${salon.professionalId}`).click();
    await page.getByTestId(`booking-pro-all-${salon.professionalId}`).click();
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();
  }

  /** The address is the platform's: the Platform Admin assigns it, then the salon's screen shows it. */
  async function assignSlug(page: Page, request: APIRequestContext, slug: string) {
    const res = await putBookingAddressApi(request, await loginPlatformAdminApi(request), TENANT_ID, slug);
    expect(res.ok(), await res.text()).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId("booking-slug")).toContainText(slug);
  }

  const summary = (page: Page) => page.getByTestId("booking-summary");

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: sin completar, el titular dice «cerrada», el interruptor está bloqueado y hay 3 pasos pendientes", async ({ page }) => {
    await openScreen(page);
    const card = summary(page);

    await expect(card).toHaveAttribute("data-view", "incomplete");
    await expect(card.getByRole("heading", { name: "Your page is closed" })).toBeVisible();
    await expect(card.getByTestId("booking-status")).toHaveText("Closed");
    await expect(card.getByText("Nobody can book yet. Complete the 3 steps to be able to open it.")).toBeVisible();

    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await expect(card.getByText("0 of 3 steps")).toBeVisible();

    await expect(page.getByTestId("booking-accepting")).toBeDisabled();
    await expect(card.getByText("Turns on once the steps are done")).toBeVisible();

    const missing = page.getByTestId("booking-missing");
    for (const code of ["SLUG", "SERVICE", "PROFESSIONAL"]) {
      await expect(missing.getByTestId(`booking-missing-${code}`)).toBeVisible();
    }
    // Each pending step says what to do: the address is Flowbit's, the other two have their button.
    await expect(missing.getByTestId("booking-missing-SLUG")).toContainText("Flowbit does this");
    await expect(missing.getByTestId("booking-slug-unset")).toContainText("Ask Flowbit to set it up");
    await expect(missing.getByTestId("booking-step-services")).toHaveText("Mark services");
    await expect(missing.getByTestId("booking-step-professionals")).toHaveText("Choose professionals");
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: «Marcar servicios» y «Elegir profesionales» abren la sección donde se resuelve cada paso", async ({ page }) => {
    await openScreen(page);

    await page.getByTestId("booking-step-professionals").click();
    await expect(page.getByTestId("booking-tab-catalog")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-catalog-tab-professionals")).toHaveAttribute("aria-selected", "true");

    await page.getByTestId("booking-step-services").click();
    await expect(page.getByTestId("booking-catalog-tab-services")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-services-search")).toBeVisible();

    // From another tab, the button brings the person back to «What can be booked».
    await openBookingTab(page, "rules");
    await page.getByTestId("booking-step-professionals").click();
    await expect(page.getByTestId("booking-tab-catalog")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("booking-catalog-tab-professionals")).toHaveAttribute("aria-selected", "true");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: cada paso hecho se marca con su resumen y el progreso avanza", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);

    const card = summary(page);
    await expect(card.getByTestId("booking-missing-SERVICE")).toHaveCount(0);
    await expect(card.getByTestId("booking-missing-PROFESSIONAL")).toHaveCount(0);
    await expect(card.getByTestId("booking-done-SERVICE")).toContainText(/\d+ of \d+ services/);
    await expect(card.getByTestId("booking-done-PROFESSIONAL")).toContainText(/\d+ of \d+ professionals/);
    // Done steps keep a «Change» button that goes to the same place.
    await expect(card.getByTestId("booking-step-services")).toHaveText("Change");
    await expect(card.getByTestId("booking-step-professionals")).toHaveText("Change");

    // Only the address is left: 2 of 3, and the switch is still locked.
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    await expect(card.getByText("2 of 3 steps")).toBeVisible();
    await expect(card.getByText("Nobody can book yet. Complete the missing step to be able to open it.")).toBeVisible();
    await expect(card.getByTestId("booking-missing-SLUG")).toBeVisible();
    await expect(page.getByTestId("booking-accepting")).toBeDisabled();

    await assignSlug(page, request, uniqueSlug("pasos"));
    await expect(card.getByTestId("booking-done-SLUG")).toBeVisible();
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: con todo hecho y la página cerrada, dice «todo listo» y el interruptor se habilita", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    const slug = uniqueSlug("listo");
    await assignSlug(page, request, slug);

    const card = summary(page);
    await expect(card).toHaveAttribute("data-view", "ready");
    await expect(card.getByRole("heading", { name: "Everything is ready to open your page" })).toBeVisible();
    await expect(card.getByTestId("booking-status")).toHaveText("Closed");
    await expect(card.getByRole("progressbar")).toHaveCount(0);
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);

    await expect(page.getByTestId("booking-accepting")).toBeEnabled();
    const ready = page.getByTestId("booking-ready");
    for (const code of ["SLUG", "SERVICE", "PROFESSIONAL"]) {
      await expect(ready.getByTestId(`booking-done-${code}`)).toBeVisible();
    }
    // The address step shows the link with its copy / open actions.
    await expect(ready.getByTestId("booking-slug")).toContainText(slug);
    await expect(ready.getByTestId("booking-copy")).toBeVisible();
    await expect(ready.getByTestId("booking-open")).toBeVisible();
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: abierta, muestra el enlace con Copiar, Abrir y Compartir, y los chips de lo configurado", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    const slug = uniqueSlug("abierta");
    await assignSlug(page, request, slug);

    await setSwitch(page, "booking-accepting", true);
    const card = summary(page);
    await expect(card).toHaveAttribute("data-view", "open");
    await expect(card.getByRole("heading", { name: "Your page is open" })).toBeVisible();
    await expect(card.getByTestId("booking-status")).toHaveText("Open");
    await expect(card.getByTestId("booking-slug")).toContainText(slug);
    await expect(card.getByTestId("booking-open")).toHaveAttribute("href", new RegExp(`/r/${slug}$`));

    const chips = card.getByTestId("booking-open-summary");
    await expect(chips).toContainText("Address");
    await expect(chips).toContainText(/\d+ of \d+ services/);
    await expect(chips).toContainText(/\d+ of \d+ professionals/);
    await expect(page.getByTestId("booking-missing")).toHaveCount(0);

    await card.getByTestId("booking-copy").click();
    await expect(card.getByTestId("booking-copy")).toHaveText("Copied!");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/r/${slug}$`));

    await card.getByTestId("booking-share-open").click();
    await expect(page.getByTestId("booking-tab-share")).toHaveAttribute("aria-selected", "true");
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: apagar «Aceptar reservas» deja la página cerrada y lista para volver a abrir", async ({ page, request }) => {
    await openScreen(page);
    await chooseWhatIsBookable(page);
    await assignSlug(page, request, uniqueSlug("apaga"));

    await setSwitch(page, "booking-accepting", true);
    await expect(summary(page)).toHaveAttribute("data-view", "open");
    await setSwitch(page, "booking-accepting", false);

    const card = summary(page);
    await expect(card).toHaveAttribute("data-view", "ready");
    await expect(card.getByRole("heading", { name: "Everything is ready to open your page" })).toBeVisible();
    await expect(card.getByTestId("booking-status")).toHaveText("Closed");
    await expect(page.getByTestId("booking-accepting")).toBeEnabled();
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: el texto introductorio es corto y ya no repite lo que dice el estado", async ({ page }) => {
    await openScreen(page);
    await expect(page.getByTestId("booking-settings-page").getByText("Set up how your clients book on their own.")).toBeVisible();
    await expect(page.getByText("Your page is closed: nobody can book.")).toHaveCount(0);
  });

  // ── 8 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC8: en el móvil los tres estados no tienen scroll horizontal y los botones son tocables", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // The settings list is not on screen on a phone: open the screen by its address.
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();

    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const buttonsAreTouchable = async () => {
      for (const id of ["booking-step-services", "booking-step-professionals", "booking-copy", "booking-open", "booking-share-open"]) {
        const target = page.getByTestId(id);
        if ((await target.count()) === 0) continue;
        const box = await target.first().boundingBox();
        expect(box?.height ?? 0, `${id} mide al menos 44 px de alto`).toBeGreaterThanOrEqual(43.5);
      }
    };

    await expect(summary(page)).toHaveAttribute("data-view", "incomplete");
    expect(await overflow()).toBeLessThanOrEqual(1);
    await buttonsAreTouchable();

    await chooseWhatIsBookable(page);
    await assignSlug(page, request, uniqueSlug("movil"));
    await expect(summary(page)).toHaveAttribute("data-view", "ready");
    expect(await overflow()).toBeLessThanOrEqual(1);
    await buttonsAreTouchable();

    await setSwitch(page, "booking-accepting", true);
    await expect(summary(page)).toHaveAttribute("data-view", "open");
    expect(await overflow()).toBeLessThanOrEqual(1);
    await buttonsAreTouchable();
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC9: en tema oscuro el titular, los pasos y los botones se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await openScreen(page);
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

    for (const id of ["booking-status", "booking-missing-SERVICE", "booking-step-professionals"]) {
      const c = await colors(id);
      expect(c.text, `${id}: el texto no se pierde en el fondo`).not.toBe(c.bg);
    }
    const title = await summary(page).getByRole("heading", { name: "Your page is closed" }).evaluate((el) => {
      return getComputedStyle(el).color;
    });
    const card = await summary(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(title, "el titular no se pierde en el fondo de la tarjeta").not.toBe(card);
  });
});
