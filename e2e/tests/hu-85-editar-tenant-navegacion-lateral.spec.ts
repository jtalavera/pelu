import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_BASE, authHeaders, loginPlatformAdminApi } from "../fixtures/api";
import { loginAsPlatformAdmin } from "../fixtures/auth";
import { openTenantEditSection } from "../fixtures/ui";

// HU-85 · «Editar tenant»: navegación lateral por secciones
// requirements/user_stories/HU-85-editar-tenant-navegacion-lateral.md
//
// Cobertura por criterio:
//  AC1 secciones a la vista, abre en General   AC2 qué hay en cada sección      AC3 encabezado fijo
//  AC4 pie fijo con su nota                    AC5 error de validación → General  AC6 teclado y ARIA
//  AC7 móvil: píldoras y pie visible           AC8 idiomas y tema oscuro

test.describe.configure({ mode: "serial" });

const SECTIONS = ["general", "users", "billing", "booking"] as const;

async function createTenant(request: APIRequestContext, token: string, name: string) {
  const tiers = (await (
    await request.get(`${API_BASE}/api/platform/tenants/tiers`, { headers: authHeaders(token) })
  ).json()) as Array<{ id: number; name: string }>;
  const res = await request.post(`${API_BASE}/api/platform/tenants`, {
    headers: authHeaders(token),
    data: { name, domain: null, tierId: tiers[0].id },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return { ...((await res.json()) as { id: number; name: string }), tierName: tiers[0].name };
}

async function openDialog(page: Page, tenantId: number) {
  await page.goto("/platform/tenants");
  const row = page.getByTestId(`platform-tenant-row-${tenantId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.click();
  const dlg = page.getByRole("dialog", { name: "Edit tenant" });
  await expect(dlg).toBeVisible();
  return dlg;
}

test.describe("HU-85 · Editar tenant con navegación lateral", () => {
  let tenant: { id: number; name: string; tierName: string };

  test.beforeAll(async ({ request }) => {
    const token = await loginPlatformAdminApi(request);
    tenant = await createTenant(request, token, `HU85 Salón ${Date.now()}`);
  });

  test.beforeEach(async ({ page }) => {
    await loginAsPlatformAdmin(page);
  });

  test("AC1: lista de secciones a la vista, abre en General y muestra solo la sección elegida", async ({ page }) => {
    const dlg = await openDialog(page, tenant.id);

    const nav = dlg.getByRole("tablist", { name: "Tenant sections" });
    await expect(nav).toBeVisible();
    for (const name of ["General", "Users", "Billing", "Online booking"]) {
      await expect(nav.getByRole("tab", { name })).toBeVisible();
    }
    // A salon whose tier has no Stock has no «Stock» section.
    await expect(nav.getByRole("tab", { name: "Stock" })).toHaveCount(0);

    await expect(nav.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    for (const id of SECTIONS) {
      const panel = dlg.getByTestId(`tenant-edit-panel-${id}`);
      if (id === "general") await expect(panel).toBeVisible();
      else await expect(panel).toBeHidden();
    }

    await nav.getByRole("tab", { name: "Billing" }).click();
    await expect(dlg.getByTestId("tenant-edit-panel-billing")).toBeVisible();
    await expect(dlg.getByTestId("tenant-edit-panel-general")).toBeHidden();
    await expect(nav.getByRole("tab", { name: "Billing" })).toHaveAttribute("aria-selected", "true");
  });

  test("AC2: cada sección trae su contenido", async ({ page }) => {
    const dlg = await openDialog(page, tenant.id);

    // General: Name, Domain, Tier, Status.
    await expect(dlg.locator("#tenant-edit-name")).toBeVisible();
    await expect(dlg.locator("#tenant-edit-domain")).toBeVisible();
    await expect(dlg.locator("#tenant-edit-tier")).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Suspend tenant" })).toBeVisible();
    await expect(dlg.locator("#tenant-admin-email")).toBeHidden();

    await openTenantEditSection(dlg, "users");
    await expect(dlg.getByText("Tenant administrators")).toBeVisible();
    await expect(dlg.locator("#tenant-admin-email")).toBeVisible();
    await expect(dlg.locator("#tenant-edit-name")).toBeHidden();

    await openTenantEditSection(dlg, "billing");
    await expect(dlg.getByTestId("tenant-fiscal-section")).toBeVisible();
    await expect(dlg.getByTestId("platform-tenant-sifen-link")).toBeVisible();

    await openTenantEditSection(dlg, "booking");
    await expect(dlg.getByTestId("tenant-booking-address-section")).toBeVisible();

    // Going back keeps what was typed (the sections stay mounted).
    await openTenantEditSection(dlg, "general");
    await dlg.locator("#tenant-edit-name").fill("Nombre a medias");
    await openTenantEditSection(dlg, "users");
    await openTenantEditSection(dlg, "general");
    await expect(dlg.locator("#tenant-edit-name")).toHaveValue("Nombre a medias");
  });

  test("AC2: «Users» muestra su cantidad junto al nombre de la sección", async ({ page, request }) => {
    const token = await loginPlatformAdminApi(request);
    const withUsers = await createTenant(request, token, `HU85 Con usuarios ${Date.now()}`);
    const email = `hu85-${Date.now()}@example.com`;
    const invited = await request.post(`${API_BASE}/api/platform/tenants/${withUsers.id}/admins`, {
      headers: authHeaders(token),
      data: { email },
    });
    expect(invited.ok(), await invited.text()).toBeTruthy();

    const dlg = await openDialog(page, withUsers.id);
    await expect(dlg.getByTestId("tenant-edit-tab-users-count")).toHaveText("1");
    await openTenantEditSection(dlg, "users");
    await expect(dlg.getByText(email)).toBeVisible();
  });

  test("AC3: el encabezado muestra nombre, estado, tier y administradores, y «Open as administrator»", async ({
    page,
  }) => {
    const dlg = await openDialog(page, tenant.id);
    const header = dlg.getByTestId("tenant-edit-header");
    await expect(header).toContainText(tenant.name);
    await expect(header).toContainText("Active");
    await expect(dlg.getByTestId("tenant-edit-header-tier")).toHaveText(tenant.tierName);
    await expect(dlg.getByTestId("tenant-edit-header-users")).toContainText("administrators");

    const banner = dlg.getByTestId("platform-tenant-impersonation");
    await expect(banner).toContainText("Access as administrator");
    await expect(banner.getByRole("button", { name: "Open as administrator" })).toBeEnabled();

    // The header and the banner stay in every section.
    await openTenantEditSection(dlg, "billing");
    await expect(header).toBeVisible();
    await expect(banner).toBeVisible();
  });

  test("AC4: «Cancel» y «Save changes» están siempre al pie, con la nota de qué guarda", async ({ page }) => {
    const dlg = await openDialog(page, tenant.id);
    const note = dlg.getByTestId("tenant-edit-footer-note");
    await expect(note).toContainText("Name, Domain and Tier");
    for (const id of ["users", "billing", "booking"] as const) {
      await openTenantEditSection(dlg, id);
      await expect(dlg.getByRole("button", { name: "Save changes" })).toBeVisible();
      await expect(dlg.getByRole("button", { name: "Cancel" })).toBeVisible();
      await expect(note).toBeVisible();
    }
    // The footer is outside the scrolling body: the dialog fits the viewport.
    const box = await dlg.boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport && box.y >= 0 && box.y + box.height <= viewport.height).toBeTruthy();
  });

  test("AC5: un error de validación en «Save changes» devuelve a General", async ({ page }) => {
    const dlg = await openDialog(page, tenant.id);
    await dlg.locator("#tenant-edit-name").fill("");
    await openTenantEditSection(dlg, "booking");
    await dlg.getByRole("button", { name: "Save changes" }).click();

    await expect(dlg.getByTestId("tenant-edit-panel-general")).toBeVisible();
    await expect(dlg.locator("#tenant-edit-name-err")).toBeVisible();
    await expect(dlg.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  });

  test("AC6: las flechas, Inicio y Fin cambian de sección y marcan la activa", async ({ page }) => {
    const dlg = await openDialog(page, tenant.id);
    const nav = dlg.getByRole("tablist", { name: "Tenant sections" });
    await expect(nav).toHaveAttribute("aria-orientation", "vertical");

    await nav.getByRole("tab", { name: "General" }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(nav.getByRole("tab", { name: /Users/ })).toHaveAttribute("aria-selected", "true");
    await expect(nav.getByRole("tab", { name: /Users/ })).toBeFocused();
    await expect(dlg.getByTestId("tenant-edit-panel-users")).toBeVisible();

    await page.keyboard.press("End");
    await expect(nav.getByRole("tab", { name: "Online booking" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(nav.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(nav.getByRole("tab", { name: "Online booking" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(nav.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");

    // Each tab points at its panel.
    await expect(nav.getByRole("tab", { name: "General" })).toHaveAttribute(
      "aria-controls",
      "tenant-edit-panel-general",
    );
  });

  test("AC7: en el móvil las secciones son píldoras táctiles y el pie sigue visible", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const dlg = await openDialog(page, tenant.id);
    const nav = dlg.getByRole("tablist", { name: "Tenant sections" });
    await expect(nav).toHaveAttribute("aria-orientation", "horizontal");

    for (const name of ["General", "Users", "Billing", "Online booking"]) {
      const box = await nav.getByRole("tab", { name }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }
    // The pills sit in one row.
    const first = await nav.getByRole("tab", { name: "General" }).boundingBox();
    const second = await nav.getByRole("tab", { name: /Users/ }).boundingBox();
    expect(Math.abs((first?.y ?? 0) - (second?.y ?? 99))).toBeLessThan(2);
    // And the list does not make the page scroll sideways.
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflows).toBe(false);

    await openTenantEditSection(dlg, "billing");
    await expect(dlg.getByRole("button", { name: "Save changes" })).toBeInViewport();
    await expect(dlg.getByRole("button", { name: "Cancel" })).toBeInViewport();
  });

  test("AC8: en español las secciones se traducen; también se ve en tema oscuro", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.goto("/platform/tenants");
    // The e2e build always starts in English: switch from the platform's language menu, before the dialog opens.
    await page.getByRole("button", { name: "Language" }).click();
    await page.getByRole("menuitem", { name: "Español" }).click();
    const row = page.getByTestId(`platform-tenant-row-${tenant.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.click();

    await expect(page.locator("html")).toHaveClass(/dark/);
    const dlg = page.getByRole("dialog", { name: "Editar tenant" });
    await expect(dlg).toBeVisible();
    const nav = dlg.getByRole("tablist", { name: "Secciones del tenant" });
    for (const name of ["General", "Usuarios", "Facturación", "Reservas online"]) {
      await expect(nav.getByRole("tab", { name })).toBeVisible();
    }
    await expect(dlg.getByTestId("tenant-edit-footer-note")).toContainText("Nombre, Dominio y Tier");
    await expect(dlg.getByRole("button", { name: "Guardar cambios" })).toBeVisible();
  });
});
