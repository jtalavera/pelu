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

// HU-95 · Configuración → Reservas online: la tarjeta cuando la página está apagada (opción A de los mockups).
// requirements/user_stories/HU-95-reservas-online-tarjeta-apagada.md
//
//  1  lista para abrir: titular y frase nuevos, caja grande «Accept bookings» a la derecha con «Off · tap to open»
//  2  tres tarjetas iguales (dirección, servicios, profesionales) con su dato; «Change» en servicios y profesionales
//  3  el enlace se ve atenuado (sin Copy / Open) mientras está cerrada; abierta, vuelven Copy / Open / Share
//  4  le faltan pasos: titular con la cuenta de pasos, barra, caja del interruptor bloqueada y tarjetas ámbar con su botón
//  5  móvil: sin scroll horizontal, tarjetas apiladas, interruptor y botones de al menos 44 px
//  6  tema oscuro: el titular, la frase y las tarjetas se leen
//
// El salón demo se comparte con otros specs: los conteos («N de M») se comprueban por su forma. Cada test deja al
// salón «sin configurar» al terminar.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-95 · Tarjeta de estado con la página apagada", () => {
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

  /** A bookable service and professional, and (optionally) the platform's address: «ready to open» when both are set. */
  async function configure(request: APIRequestContext, opts: { catalog: boolean; address: boolean }) {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    if (opts.catalog) {
      const cat = await putBookingCatalogApi(request, token, {
        serviceIds: [salon.serviceId],
        professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
      });
      expect(cat.ok(), await cat.text()).toBeTruthy();
    }
    if (!opts.address) return null;
    const slug = uniqueSlug("apagada");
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
  const switchLabel = (page: Page) => card(page).getByTestId("booking-accepting").locator("xpath=ancestor::label[1]");

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: lista para abrir, el titular es nuevo y la caja «Accept bookings» está a la derecha con «Off · tap to open»", async ({ page, request }) => {
    await configure(request, { catalog: true, address: true });
    await openScreen(page);

    await expect(card(page)).toHaveAttribute("data-view", "ready");
    const headline = card(page).getByRole("heading", { name: "Your page is ready to open" });
    await expect(headline).toBeVisible();
    await expect(card(page).getByText("One step left: turn on «Accept bookings» and your clients can book from your link.")).toBeVisible();
    await expect(card(page).getByRole("progressbar")).toHaveCount(0);
    await expect(card(page)).toHaveClass(/border-primary/);

    const box = card(page).getByTestId("booking-switch-box");
    await expect(box).toContainText("Accept bookings");
    await expect(box).toContainText("Off · tap to open");
    await expect(card(page).getByLabel("Accept bookings")).toBeEnabled();
    await expect(card(page).getByLabel("Accept bookings")).not.toBeChecked();
    const h = (await headline.boundingBox())!;
    const b = (await box.boundingBox())!;
    expect(b.x, "la caja del interruptor está a la derecha del titular").toBeGreaterThan(h.x + 200);
    expect(b.width, "la caja es grande").toBeGreaterThanOrEqual(200);

    await setSwitch(page, true);
    await expect(card(page)).toHaveAttribute("data-view", "open");
    await setSwitch(page, false);
    await expect(card(page)).toHaveAttribute("data-view", "ready");
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: dirección, servicios y profesionales son tres tarjetas iguales, con su dato y «Change» donde se puede cambiar", async ({ page, request }) => {
    const slug = (await configure(request, { catalog: true, address: true }))!;
    await openScreen(page);

    const tiles = ["SLUG", "SERVICE", "PROFESSIONAL"].map((code) => card(page).getByTestId(`booking-done-${code}`));
    const boxes = [];
    for (const t of tiles) {
      await expect(t).toBeVisible();
      await expect(t).toHaveAttribute("data-status", "done");
      boxes.push((await t.boundingBox())!);
    }
    for (const b of boxes) {
      expect(Math.abs(b.width - boxes[0].width), "mismo ancho").toBeLessThanOrEqual(2);
      expect(Math.abs(b.height - boxes[0].height), "misma altura").toBeLessThanOrEqual(2);
      expect(Math.abs(b.y - boxes[0].y), "en la misma fila").toBeLessThanOrEqual(2);
    }
    await expect(tiles[0]).toContainText(slug);
    await expect(tiles[0]).toContainText("Flowbit sets it up.");
    await expect(tiles[1]).toContainText(/\d+ of \d+ services/);
    await expect(tiles[2]).toContainText(/\d+ of \d+ professionals/);
    await expect(card(page).getByTestId("booking-step-services")).toHaveText("Change");
    await expect(card(page).getByTestId("booking-step-professionals")).toHaveText("Change");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: cerrada, el enlace se ve atenuado y sin Copy / Open; al abrirla vuelven Copy / Open / Share", async ({ page, request }) => {
    const slug = (await configure(request, { catalog: true, address: true }))!;
    await openScreen(page);

    const link = card(page).getByTestId("booking-link-section");
    await expect(link).toBeVisible();
    await expect(link.getByTestId("booking-slug")).toContainText(`/r/${slug}`);
    await expect(link).toContainText("Goes live when you open your page");
    expect(await link.evaluate((el) => getComputedStyle(el).borderTopStyle), "borde punteado").toBe("dashed");
    for (const id of ["booking-copy", "booking-open", "booking-share-open"]) {
      await expect(card(page).getByTestId(id)).toHaveCount(0);
    }

    await setSwitch(page, true);
    await expect(card(page)).toHaveAttribute("data-view", "open");
    for (const id of ["booking-copy", "booking-open", "booking-share-open"]) {
      await expect(card(page).getByTestId(id)).toBeVisible();
    }
    await expect(card(page).getByText("Goes live when you open your page")).toHaveCount(0);
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: le faltan pasos, el titular cuenta los que faltan, la caja está bloqueada y las tarjetas pendientes traen su botón", async ({ page, request }) => {
    await configure(request, { catalog: false, address: false });
    await openScreen(page);

    await expect(card(page)).toHaveAttribute("data-view", "incomplete");
    await expect(card(page).getByRole("heading", { name: "3 steps left to open your page" })).toBeVisible();
    await expect(card(page).getByText("Complete them and you will be able to turn on «Accept bookings».")).toBeVisible();
    await expect(card(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await expect(card(page).getByText("0 of 3 steps")).toBeVisible();
    await expect(card(page).getByTestId("booking-switch-box")).toContainText("Turns on once the steps are done");
    await expect(card(page).getByTestId("booking-accepting")).toBeDisabled();

    const slugTile = card(page).getByTestId("booking-missing-SLUG");
    await expect(slugTile).toHaveAttribute("data-status", "todo");
    await expect(slugTile).toContainText("Pending");
    await expect(slugTile).toContainText("Flowbit does this");
    const serviceTile = card(page).getByTestId("booking-missing-SERVICE");
    await expect(serviceTile).toContainText("Not marked yet");
    await expect(serviceTile.getByTestId("booking-step-services")).toHaveText("Mark services");
    const proTile = card(page).getByTestId("booking-missing-PROFESSIONAL");
    await expect(proTile).toContainText("Not chosen yet");
    await expect(proTile.getByTestId("booking-step-professionals")).toHaveText("Choose professionals");
    await expect(card(page).getByTestId("booking-link-section")).toContainText("Your link will show up here");

    // Only the address is left: «1 step left».
    await configure(request, { catalog: true, address: false });
    await page.reload();
    await expect(card(page).getByRole("heading", { name: "1 step left to open your page" })).toBeVisible();
    await expect(card(page).getByText("Complete it and you will be able to turn on «Accept bookings».")).toBeVisible();
    await expect(card(page).getByText("2 of 3 steps")).toBeVisible();
    await expect(card(page).getByTestId("booking-done-SERVICE")).toBeVisible();
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: en el móvil las tarjetas se apilan, sin scroll horizontal y con interruptor y botones de al menos 44 px", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsDemo(page);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const touchable = async (ids: string[]) => {
      for (const id of ids) {
        const target = card(page).getByTestId(id);
        if ((await target.count()) === 0) continue;
        expect((await target.first().boundingBox())!.height, `${id} mide al menos 44 px de alto`).toBeGreaterThanOrEqual(43.5);
      }
      expect((await switchLabel(page).boundingBox())!.height, "el interruptor es tocable").toBeGreaterThanOrEqual(43.5);
    };

    await configure(request, { catalog: false, address: false });
    await page.goto("/app/settings/booking");
    await expect(card(page)).toHaveAttribute("data-view", "incomplete");
    expect(await overflow()).toBeLessThanOrEqual(1);
    await touchable(["booking-step-services", "booking-step-professionals"]);

    await configure(request, { catalog: true, address: true });
    await page.reload();
    await expect(card(page)).toHaveAttribute("data-view", "ready");
    expect(await overflow()).toBeLessThanOrEqual(1);
    await touchable(["booking-step-services", "booking-step-professionals"]);
    const tiles = [];
    for (const code of ["SLUG", "SERVICE", "PROFESSIONAL"]) tiles.push((await card(page).getByTestId(`booking-done-${code}`).boundingBox())!);
    expect(tiles[1].y, "las tarjetas se apilan").toBeGreaterThan(tiles[0].y + tiles[0].height - 1);
    expect(tiles[2].y, "las tarjetas se apilan").toBeGreaterThan(tiles[1].y + tiles[1].height - 1);
    expect(Math.abs(tiles[0].width - tiles[2].width), "del mismo ancho").toBeLessThanOrEqual(2);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: en tema oscuro el titular, la frase y las tarjetas se leen", async ({ page, request }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await configure(request, { catalog: true, address: true });
    await openScreen(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(card(page)).toHaveAttribute("data-view", "ready");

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
      card(page).getByRole("heading", { name: "Your page is ready to open" }),
      card(page).getByText("One step left: turn on"),
      card(page).getByTestId("booking-done-SERVICE").getByText(/\d+ of \d+ services/),
      card(page).getByTestId("booking-switch-box").getByText("Off · tap to open"),
    ]) {
      const c = await colors(target);
      expect(c.text, "el texto no se pierde en el fondo").not.toBe(c.bg);
    }
  });
});
