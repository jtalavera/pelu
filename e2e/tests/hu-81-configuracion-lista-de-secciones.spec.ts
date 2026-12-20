import { expect, test, type Page } from "@playwright/test";

import { setTenantFeatureFlag } from "../fixtures/api";
import { loginAsDemo, loginAsPlatformAdmin } from "../fixtures/auth";
import { ONLINE_BOOKING_FLAG, setBookingFlagGlobally } from "../fixtures/booking";

// HU-81 · Configuración: todas las secciones a la vista
// requirements/user_stories/HU-81-configuracion-lista-de-secciones.md
//
// Cobertura por criterio:
//  AC1 todo visible y agrupado, sin menú «More»      AC2 una sección a un clic, marcada y titulada
//  AC3 entrada y URLs directas                       AC4 permisos (sin ser ADMIN del tenant)
//  AC5 móvil: lista → sección → volver               AC6 la acción de la sección sigue en el encabezado
//  (flags SIFEN / ONLINE_BOOKING: sifen-config-tab-feature-flag.spec.ts y rsv-02b AC15 ya lo cubren con la lista nueva)

const settingsNav = (page: Page) => page.getByRole("navigation", { name: "Settings" });

const ALL_SECTIONS = [
  "Business",
  "Online booking",
  "Time off & closures",
  "Shared devices",
  "Sent notices",
  "Timbrado",
  "Taxes",
  "SIFEN",
  "Audit",
];

const TENANT_ID = 1;
const SIFEN_FLAG = "SIFEN_ELECTRONIC_INVOICING";

test.describe("HU-81 · Configuración: lista de secciones", () => {
  // «Online booking» and «SIFEN» only exist with their feature flags; AC1 expects every section to be listed.
  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setTenantFeatureFlag(request, TENANT_ID, SIFEN_FLAG, true);
  });

  test.afterAll(async ({ request }) => {
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  test("AC1: la lista agrupa todas las secciones a la vista y no hay menú «More»", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");

    const nav = settingsNav(page);
    await expect(nav).toBeVisible();
    for (const name of ALL_SECTIONS) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    // The three groups, in order, each heading its sections.
    await expect(nav.getByText("My salon", { exact: true })).toBeVisible();
    await expect(nav.getByText("Billing", { exact: true })).toBeVisible();
    await expect(nav.getByText("Security", { exact: true })).toBeVisible();
    // The old tabs + «⋯» menu are gone.
    await expect(page.getByRole("button", { name: "More", exact: true })).toHaveCount(0);
  });

  test("AC2: cada sección se abre con un clic, queda marcada y titula el contenido", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");

    const nav = settingsNav(page);
    for (const [name, path] of [
      ["Taxes", /\/app\/settings\/taxes$/],
      ["Audit", /\/app\/settings\/audit$/],
      ["Shared devices", /\/app\/settings\/devices$/],
      ["Time off & closures", /\/app\/settings\/time-off$/],
      ["Timbrado", /\/app\/settings\/fiscal-stamp$/],
    ] as const) {
      await nav.getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("settings-section-title")).toHaveText(name);
      // The list stays on screen: the rest is still one click away.
      await expect(nav.getByRole("link", { name: "Business", exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Business", exact: true })).not.toHaveAttribute("aria-current", "page");
  });

  test("AC3: /app/settings abre Negocio y las URLs directas siguen funcionando", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings");
    await expect(page).toHaveURL(/\/app\/settings\/business$/);
    await expect(settingsNav(page).getByRole("link", { name: "Business", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    for (const [path, name] of [
      ["/app/settings/taxes", "Taxes"],
      ["/app/settings/audit", "Audit"],
      ["/app/settings/devices", "Shared devices"],
      ["/app/settings/time-off", "Time off & closures"],
    ] as const) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(settingsNav(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    }
  });

  test("AC4: sin ser administrador del tenant solo se listan Timbrado e Impuestos, bajo «Billing»", async ({ page }) => {
    await loginAsPlatformAdmin(page);
    await page.goto("/app/settings/taxes");

    const nav = settingsNav(page);
    await expect(nav.getByRole("link", { name: "Taxes", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Timbrado", exact: true })).toBeVisible();
    await expect(nav.getByText("Billing", { exact: true })).toBeVisible();
    for (const name of ["Business", "Online booking", "Time off & closures", "Shared devices", "Sent notices", "SIFEN", "Audit"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
    // A group with nothing in it is not drawn.
    await expect(nav.getByText("My salon", { exact: true })).toHaveCount(0);
    await expect(nav.getByText("Security", { exact: true })).toHaveCount(0);
  });

  test("AC5: en el móvil /app/settings es la lista; una sección muestra solo su contenido y un enlace para volver", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsDemo(page);
    await page.goto("/app/settings");

    // The list is the screen: no section content, no back link, a description under each section.
    await expect(page).toHaveURL(/\/app\/settings$/);
    const nav = settingsNav(page);
    await expect(nav.getByRole("link", { name: "Taxes", exact: true })).toBeVisible();
    await expect(page.getByTestId("settings-back")).toHaveCount(0);
    await expect(page.getByTestId("settings-content")).toBeHidden();
    await expect(nav.getByText("Who changed what")).toBeVisible();
    // Touch targets are at least 44 px tall.
    const box = await nav.getByRole("link", { name: "Audit", exact: true }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Open a section: the list gives way to it, with «‹ Settings» to go back.
    await nav.getByRole("link", { name: "Taxes", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/settings\/taxes$/);
    await expect(page.getByTestId("settings-content")).toBeVisible();
    await expect(nav).toBeHidden();
    const back = page.getByTestId("settings-back");
    await expect(back).toBeVisible();
    await expect(back).toHaveText("Settings");

    await back.click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(nav).toBeVisible();
    await expect(page.getByTestId("settings-content")).toBeHidden();
  });

  test("AC6: la acción principal de la sección sigue en el encabezado", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/fiscal-stamp");
    await expect(settingsNav(page).getByRole("link", { name: "Timbrado", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // «Add» is rendered into the header slot next to the page title, outside the section content.
    const action = page.getByTestId("fiscal-stamp-add");
    await expect(action).toBeVisible();
    await expect(page.getByTestId("settings-content").getByTestId("fiscal-stamp-add")).toHaveCount(0);
  });
});
