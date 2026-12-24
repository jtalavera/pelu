import { expect, test, type Locator, type Page } from "@playwright/test";

import { loginAsDemoApi, seedCategoryServiceProfessional, setTenantFeatureFlag } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { ONLINE_BOOKING_FLAG, resetBookingSettings, setBookingFlagGlobally } from "../fixtures/booking";
import { openBookingTab } from "../fixtures/ui";

/**
 * HU-132 · Configuración › Reservas online: al cambiar de solapa, la solapa que se tocó se queda donde está
 * (requirements/user_stories/HU-132-reservas-online-solapas-no-saltan.md).
 *
 * «Reglas» es la solapa más alta (unos 2.300 px) y «Presentación y avisos» y «Qué se reserva» son bajas (unos 1.000 px):
 * con la ventana alta y la pantalla un poco bajada, al pasar de la alta a una baja la página se acorta y el navegador
 * tira todo hacia abajo.
 */
const TENANT_ID = 1;
let token: string;

test.beforeAll(async ({ request }) => {
  await setBookingFlagGlobally(request, true);
  await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
  token = await loginAsDemoApi(request);
  // «Qué se reserva» lists every service of the salon: with a few of them it is a tall tab next to the short ones.
  for (let i = 0; i < 8; i++) await seedCategoryServiceProfessional(request, token);
});

test.afterAll(async ({ request }) => {
  await resetBookingSettings(request, token);
  await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
  await setBookingFlagGlobally(request, false);
});

async function openScreen(page: Page) {
  await loginAsDemo(page);
  await page.goto("/app/settings/booking");
  await expect(page.getByTestId("booking-settings-page")).toBeVisible();
}

/** Scrolls the page so that `el` sits `y` px from the top of the window. */
async function scrollTabsTo(page: Page, el: Locator, y: number) {
  await el.evaluate((node, target) => window.scrollBy(0, node.getBoundingClientRect().top - target), y);
  await expect.poll(async () => Math.round((await el.boundingBox())!.y)).toBeGreaterThan(y - 4);
}

const topOf = async (el: Locator) => (await el.boundingBox())!.y;

async function jumpCheck(page: Page, from: "rules", to: "presentation" | "catalog", y: number) {
  await openBookingTab(page, from);
  const tab = page.getByTestId(`booking-tab-${to}`);
  await scrollTabsTo(page, tab, y);
  const before = await topOf(tab);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50); // the screen really was scrolled
  await openBookingTab(page, to);
  await page.waitForTimeout(400);
  expect(Math.abs((await topOf(tab)) - before)).toBeLessThan(3);
}

test("AC1 · de «Reglas» a «Presentación y avisos», la solapa tocada no se mueve", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openScreen(page);
  await jumpCheck(page, "rules", "presentation", 200);
});

test("AC2 · de «Reglas» a «Qué se reserva», la solapa tocada no se mueve", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openScreen(page);
  await jumpCheck(page, "rules", "catalog", 200);
});

test("AC3 · de una solapa baja a otra baja (y de vuelta a la alta) tampoco mueve nada", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openScreen(page);
  await openBookingTab(page, "presentation");
  const rules = page.getByTestId("booking-tab-rules");
  await scrollTabsTo(page, rules, 150);
  const before = await topOf(rules);
  await openBookingTab(page, "rules"); // the page grows: nothing moves
  await page.waitForTimeout(400);
  expect(Math.abs((await topOf(rules)) - before)).toBeLessThan(3);
});

test("AC4 · en el celular (360 px) tampoco salta", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await openScreen(page);
  await jumpCheck(page, "rules", "presentation", 220);
});
