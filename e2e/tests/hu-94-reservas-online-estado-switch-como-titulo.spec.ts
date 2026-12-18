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
import { openSettingsSection } from "../fixtures/ui";

// HU-94 · Configuración → Reservas online: la tarjeta de estado con el interruptor como título (opción C de los
// mockups). requirements/user_stories/HU-94-reservas-online-estado-switch-como-titulo.md
//
//  1  abierta: el título es «Accept bookings» con su interruptor a la izquierda; no hay etiqueta «Open» ni el
//     titular «Your page is open»
//  2  abierta: una sola línea de ✓ (dirección, servicios, profesionales) con la nota de que Flowbit configura la
//     dirección, y el enlace con Copy / Open / Share
//  3  cerrada o lista: tampoco hay etiqueta «Closed»; el interruptor sigue a la izquierda, con su nombre accesible
//  4  apagar o encender el interruptor cambia la frase y deja el interruptor en el mismo lugar
//  5  móvil: sin scroll horizontal, interruptor y botones de al menos 44 px
//  6  tema oscuro: el título, la frase y los ✓ se leen
//
// El salón demo se comparte con otros specs: los conteos («N de M») se comprueban por su forma. Cada test deja al
// salón «sin configurar» al terminar.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-94 · Tarjeta de estado con el interruptor como título", () => {
  let token: string;
  let salon: SeededSalon;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  /** Everything done through the API: a bookable service, a bookable professional and the platform's address. */
  async function configure(request: APIRequestContext) {
    await resetBookingSettings(request, token);
    const cat = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(cat.ok(), await cat.text()).toBeTruthy();
    const slug = uniqueSlug("titulo");
    const res = await putBookingAddressApi(request, await loginPlatformAdminApi(request), TENANT_ID, slug);
    expect(res.ok(), await res.text()).toBeTruthy();
    return slug;
  }

  async function openScreen(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await openSettingsSection(page, "Online booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
  }

  /** The switch's input is visually hidden: click the label that wraps it. */
  async function setSwitch(page: Page, on: boolean) {
    const input = page.getByTestId("booking-accepting");
    if ((await input.isChecked()) !== on) await page.locator("label", { has: input }).click();
    if (on) await expect(input).toBeChecked();
    else await expect(input).not.toBeChecked();
  }

  const card = (page: Page) => page.getByTestId("booking-summary");

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: abierta, el título es «Accept bookings» con su interruptor a la izquierda, sin etiqueta «Open»", async ({ page, request }) => {
    await configure(request);
    await openScreen(page);
    await setSwitch(page, true);

    await expect(card(page)).toHaveAttribute("data-view", "open");
    const title = card(page).getByRole("heading", { name: "Accept bookings" });
    await expect(title).toBeVisible();
    await expect(card(page).getByText("Clients can book from your link.")).toBeVisible();
    await expect(card(page).getByRole("heading", { name: "Your page is open" })).toHaveCount(0);
    await expect(card(page).getByTestId("booking-status")).toHaveCount(0);
    await expect(card(page).getByTestId("booking-accepting-section").getByText("Open", { exact: true })).toHaveCount(0);

    const sw = (await card(page).getByTestId("booking-accepting").locator("xpath=ancestor::label[1]").boundingBox())!;
    const t = (await title.boundingBox())!;
    expect(sw.x + sw.width, "el interruptor va a la izquierda del título").toBeLessThanOrEqual(t.x + 1);
    // The title is the switch's name: tapping its text toggles it.
    await expect(card(page).getByLabel("Accept bookings")).toBeChecked();
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: abierta, una línea de ✓ con la nota de Flowbit, y el enlace con Copy / Open / Share", async ({ page, request }) => {
    const slug = await configure(request);
    await openScreen(page);
    await setSwitch(page, true);

    const line = card(page).getByTestId("booking-open-summary");
    await expect(line).toContainText("Address");
    await expect(line).toContainText(/\d+ of \d+ services/);
    await expect(line).toContainText(/\d+ of \d+ professionals/);
    await expect(line).toContainText("Flowbit sets your page address");
    // One line of plain ticks, not three boxed chips: nothing in it has a background of its own.
    const boxed = await line.evaluate((el) => [...el.children].some((c) => getComputedStyle(c).backgroundColor !== "rgba(0, 0, 0, 0)"));
    expect(boxed, "los ✓ son texto simple, sin cajitas").toBe(false);

    await expect(card(page).getByTestId("booking-slug")).toContainText(slug);
    await expect(card(page).getByTestId("booking-copy")).toBeVisible();
    await expect(card(page).getByTestId("booking-open")).toBeVisible();
    await expect(card(page).getByTestId("booking-share-open")).toBeVisible();
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: lista pero cerrada, tampoco hay etiqueta «Closed» y el interruptor tiene su nombre", async ({ page, request }) => {
    await configure(request);
    await openScreen(page);
    await setSwitch(page, false);

    await expect(card(page)).toHaveAttribute("data-view", "ready");
    await expect(card(page).getByRole("heading", { name: "Everything is ready to open your page" })).toBeVisible();
    await expect(card(page).getByTestId("booking-status")).toHaveCount(0);
    await expect(card(page).getByTestId("booking-accepting-section").getByText("Closed", { exact: true })).toHaveCount(0);
    await expect(card(page).getByLabel("Accept bookings")).not.toBeChecked();
    await expect(card(page).getByLabel("Accept bookings")).toBeEnabled();
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: encender y apagar cambia la frase y el interruptor no se mueve de lugar", async ({ page, request }) => {
    await configure(request);
    await openScreen(page);
    await setSwitch(page, false);
    const where = async () => {
      const b = (await card(page).getByTestId("booking-accepting").locator("xpath=ancestor::label[1]").boundingBox())!;
      return { x: Math.round(b.x), centre: Math.round(b.y + b.height / 2) };
    };
    const closedAt = await where();
    await expect(card(page).getByText("Once you turn on")).toBeVisible();

    await setSwitch(page, true);
    await expect(card(page).getByText("Clients can book from your link.")).toBeVisible();
    const openAt = await where();
    expect(openAt.x, "el interruptor sigue en la misma columna").toBe(closedAt.x);
    // The header is the same height in both states, so it sits at the top in the same way.
    expect(Math.abs(openAt.centre - closedAt.centre), "y a la misma altura del encabezado").toBeLessThanOrEqual(14);

    await setSwitch(page, false);
    await expect(card(page).getByText("Once you turn on")).toBeVisible();
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: en el móvil abierta no hay scroll horizontal y interruptor y botones miden al menos 44 px", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await configure(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    await setSwitch(page, true);

    await expect(card(page)).toHaveAttribute("data-view", "open");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const id of ["booking-copy", "booking-open", "booking-share-open"]) {
      const b = (await card(page).getByTestId(id).boundingBox())!;
      expect(b.height, `${id} mide al menos 44 px de alto`).toBeGreaterThanOrEqual(43.5);
    }
    const sw = (await card(page).getByTestId("booking-accepting").locator("xpath=ancestor::label[1]").boundingBox())!;
    expect(sw.height, "el interruptor es tocable").toBeGreaterThanOrEqual(43.5);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: en tema oscuro el título, la frase y los ✓ se leen", async ({ page, request }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await configure(request);
    await openScreen(page);
    await setSwitch(page, true);
    await expect(page.locator("html")).toHaveClass(/dark/);

    const colors = async (locator: ReturnType<Page["locator"]>) =>
      locator.evaluate((el) => {
        const text = getComputedStyle(el).color;
        let bg = "rgba(0, 0, 0, 0)";
        for (let node: Element | null = el; node; node = node.parentElement) {
          bg = getComputedStyle(node).backgroundColor;
          if (bg !== "rgba(0, 0, 0, 0)") break;
        }
        return { text, bg };
      });
    for (const target of [
      card(page).getByRole("heading", { name: "Accept bookings" }),
      card(page).getByText("Clients can book from your link."),
      card(page).getByTestId("booking-open-summary").getByText("Address", { exact: true }),
    ]) {
      const c = await colors(target);
      expect(c.text, "el texto no se pierde en el fondo").not.toBe(c.bg);
    }
  });
});
