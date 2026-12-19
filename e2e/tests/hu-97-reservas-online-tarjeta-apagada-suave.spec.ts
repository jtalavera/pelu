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

// HU-97 · Configuración → Reservas online: la tarjeta apagada igual de «suave» que la encendida (opción A de los mockups).
// requirements/user_stories/HU-97-reservas-online-tarjeta-apagada-suave.md  (reemplaza a HU-95)
//
//  1  lista para abrir: el interruptor es el título (a la izquierda), frase «All set…», sin titular, sin barra y sin fondo de color
//  2  encender / apagar no mueve nada: el interruptor, el título y el enlace quedan en el mismo lugar
//  3  el enlace está en la misma fila que encendida, atenuado y con Copy / Open / Share desactivados; al abrirla se activan
//  4  la línea de datos muestra ✓ dirección, servicios y profesionales; le faltan pasos: «!» con su botón en la misma línea
//  5  móvil: sin scroll horizontal, interruptor y botones de al menos 44 px
//  6  tema oscuro: el título, la frase y la línea de datos se leen
//
// El salón demo se comparte con otros specs: los conteos («N de M») se comprueban por su forma. Cada test deja al
// salón «sin configurar» al terminar.

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-97 · Tarjeta de estado apagada, igual de suave que la encendida", () => {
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

  test("AC1: lista para abrir, el interruptor es el título (a la izquierda), con su frase y sin titular, barra ni fondo de color", async ({ page, request }) => {
    await configure(request, { catalog: true, address: true });
    await openScreen(page);

    await expect(card(page)).toHaveAttribute("data-view", "ready");
    const title = card(page).getByRole("heading", { name: "Accept bookings" });
    await expect(title).toBeVisible();
    await expect(card(page).getByTestId("booking-hint")).toHaveText("All set: turn it on and your clients can book from your link.");
    await expect(card(page).getByRole("progressbar")).toHaveCount(0);
    await expect(card(page).getByTestId("booking-switch-box")).toHaveCount(0);
    await expect(card(page).getByRole("heading", { name: "Your page is ready to open" })).toHaveCount(0);
    await expect(card(page)).not.toHaveClass(/border-primary/);
    await expect(card(page).getByLabel("Accept bookings")).toBeEnabled();
    await expect(card(page).getByLabel("Accept bookings")).not.toBeChecked();

    const sw = (await switchLabel(page).boundingBox())!;
    const t = (await title.boundingBox())!;
    expect(sw.x + sw.width, "el interruptor está a la izquierda del título").toBeLessThanOrEqual(t.x + 1);

    await setSwitch(page, true);
    await expect(card(page)).toHaveAttribute("data-view", "open");
    await setSwitch(page, false);
    await expect(card(page)).toHaveAttribute("data-view", "ready");
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: encender o apagar no mueve nada: el interruptor, el título y el enlace quedan en el mismo lugar", async ({ page, request }) => {
    await configure(request, { catalog: true, address: true });
    await openScreen(page);

    const where = async () => ({
      sw: (await switchLabel(page).boundingBox())!,
      title: (await card(page).getByRole("heading", { name: "Accept bookings" }).boundingBox())!,
      link: (await card(page).getByTestId("booking-link-section").boundingBox())!,
      slug: (await card(page).getByTestId("booking-slug").boundingBox())!,
      line: (await card(page).getByTestId("booking-done-SLUG").boundingBox())!,
    });
    const closed = await where();
    await setSwitch(page, true);
    await expect(card(page)).toHaveAttribute("data-view", "open");
    const open = await where();
    for (const k of ["sw", "title", "link", "slug", "line"] as const) {
      expect(Math.abs(open[k].x - closed[k].x), `${k}: misma posición horizontal`).toBeLessThanOrEqual(2);
      expect(Math.abs(open[k].y - closed[k].y), `${k}: misma posición vertical`).toBeLessThanOrEqual(2);
    }
    await setSwitch(page, false);
    await expect(card(page)).toHaveAttribute("data-view", "ready");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: cerrada, el enlace está en su fila atenuado y con Copy / Open / Share desactivados; al abrirla se activan", async ({ page, request }) => {
    const slug = (await configure(request, { catalog: true, address: true }))!;
    await openScreen(page);

    const link = card(page).getByTestId("booking-link-section");
    await expect(link).toHaveAttribute("data-live", "false");
    await expect(link.getByTestId("booking-slug")).toContainText(`/r/${slug}`);
    await expect(card(page).getByTestId("booking-copy")).toBeDisabled();
    await expect(card(page).getByTestId("booking-share-open")).toBeDisabled();
    await expect(card(page).getByTestId("booking-open")).toHaveAttribute("aria-disabled", "true");
    await expect(card(page).getByTestId("booking-open")).not.toHaveAttribute("href", /.+/);

    await setSwitch(page, true);
    await expect(card(page)).toHaveAttribute("data-view", "open");
    await expect(link).toHaveAttribute("data-live", "true");
    await expect(card(page).getByTestId("booking-copy")).toBeEnabled();
    await expect(card(page).getByTestId("booking-share-open")).toBeEnabled();
    await expect(card(page).getByTestId("booking-open")).toHaveAttribute("href", new RegExp(`/r/${slug}$`));
    await expect(card(page).getByTestId("booking-hint")).toHaveText("Clients can book from your link.");
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: la línea de datos muestra ✓ lo hecho y «!» con su botón lo que falta, siempre en el mismo lugar", async ({ page, request }) => {
    await configure(request, { catalog: true, address: true });
    await openScreen(page);
    for (const [code, text] of [
      ["SLUG", "Address"],
      ["SERVICE", /\d+ of \d+ services/],
      ["PROFESSIONAL", /\d+ of \d+ professionals/],
    ] as const) {
      const item = card(page).getByTestId(`booking-done-${code}`);
      await expect(item).toHaveAttribute("data-status", "done");
      await expect(item).toContainText(text);
    }
    await expect(card(page).getByTestId("booking-step-services")).toHaveCount(0);

    // Nothing set up: the hint changes, the switch is locked and each pending step has its button on the same line.
    await configure(request, { catalog: false, address: false });
    await page.reload();
    await expect(card(page)).toHaveAttribute("data-view", "incomplete");
    await expect(card(page).getByTestId("booking-hint")).toHaveText("Turns on once the steps that are left are done.");
    await expect(card(page).getByRole("progressbar")).toHaveCount(0);
    await expect(card(page).getByTestId("booking-accepting")).toBeDisabled();
    const slugItem = card(page).getByTestId("booking-missing-SLUG");
    await expect(slugItem).toHaveAttribute("data-status", "todo");
    await expect(slugItem).toContainText("Address: pending");
    await expect(slugItem).toContainText("Flowbit does this");
    await expect(card(page).getByTestId("booking-slug-unset")).toContainText("Ask Flowbit to set it up");
    const serviceItem = card(page).getByTestId("booking-missing-SERVICE");
    await expect(serviceItem).toContainText("Services: still to mark");
    await expect(serviceItem.getByTestId("booking-step-services")).toHaveText("Mark services");
    const proItem = card(page).getByTestId("booking-missing-PROFESSIONAL");
    await expect(proItem).toContainText("Professionals: still to choose");
    await expect(proItem.getByTestId("booking-step-professionals")).toHaveText("Choose professionals");
    await proItem.getByTestId("booking-step-professionals").click();
    await expect(page.getByTestId("booking-catalog-tab-professionals")).toHaveAttribute("aria-selected", "true");

    // Only the address is left: the services and professionals are ✓ and have no button.
    await configure(request, { catalog: true, address: false });
    await page.reload();
    await expect(card(page).getByTestId("booking-done-SERVICE")).toBeVisible();
    await expect(card(page).getByTestId("booking-done-PROFESSIONAL")).toBeVisible();
    await expect(card(page).getByTestId("booking-missing-SLUG")).toBeVisible();
    await expect(card(page).getByTestId("booking-step-services")).toHaveCount(0);
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: en el móvil no hay scroll horizontal y el interruptor y los botones miden al menos 44 px", async ({ page, request }) => {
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
    await touchable(["booking-copy", "booking-open", "booking-share-open"]);
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: en tema oscuro el título, la frase y la línea de datos se leen", async ({ page, request }) => {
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
      card(page).getByRole("heading", { name: "Accept bookings" }),
      card(page).getByTestId("booking-hint"),
      card(page).getByTestId("booking-done-SERVICE").getByText(/\d+ of \d+ services/),
    ]) {
      const c = await colors(target);
      expect(c.text, "el texto no se pierde en el fondo").not.toBe(c.bg);
    }
  });
});
