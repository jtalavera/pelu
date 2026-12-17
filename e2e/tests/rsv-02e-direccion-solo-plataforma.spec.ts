import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { apiBaseUrl, authHeaders, loginPlatformAdminApi } from "../fixtures/api";
import { loginAsPlatformAdmin } from "../fixtures/auth";
import { getBookingAddressApi, uniqueSlug } from "../fixtures/booking";
import { openTenantEditSection } from "../fixtures/ui";

// RSV-02e · La dirección de «Reservas online» la fija solo la plataforma
//
// El administrador del salón ve la dirección en solo lectura (rsv-02b, AC2) y el servidor le responde 403 si intenta
// cambiarla (rsv-02, AC2). Acá, lo que ve y hace el administrador de la plataforma (root) en el diálogo del tenant:
//  1 la sección «Online bookings» del diálogo carga la dirección actual y la guarda
//  2 cada error dice la regla que se rompió: largo, formato (con espacios/tildes y letras de sobra NO es un problema
//    de largo) o palabra reservada, siempre con un ejemplo
//  3 una dirección de otro salón se rechaza con su propio mensaje
//  4 cambiar una dirección existente avisa que el enlace anterior (y los QR ya impresos) dejan de funcionar

test.describe.configure({ mode: "serial" });

async function createTenant(request: APIRequestContext, platformToken: string, name: string) {
  const tiers = (await (
    await request.get(`${apiBaseUrl()}/api/platform/tenants/tiers`, { headers: authHeaders(platformToken) })
  ).json()) as Array<{ id: number; name: string }>;
  const res = await request.post(`${apiBaseUrl()}/api/platform/tenants`, {
    headers: authHeaders(platformToken),
    data: { name, domain: null, tierId: tiers[0].id },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { id: number; name: string };
}

async function openTenantDialog(page: Page, tenantId: number) {
  await page.goto("/platform/tenants");
  const row = page.getByTestId(`platform-tenant-row-${tenantId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.click();
  const dlg = page.getByRole("dialog", { name: "Edit tenant" });
  await expect(dlg).toBeVisible();
  // HU-85: the booking address lives in the «Online booking» section of the dialog.
  await openTenantEditSection(dlg, "booking");
  await expect(dlg.getByTestId("tenant-booking-address-section")).toBeVisible();
  return dlg;
}

test.describe("RSV-02e · Dirección de reservas online, solo plataforma", () => {
  let platformToken: string;
  let tenantX: { id: number; name: string };
  let tenantY: { id: number; name: string };

  test.beforeAll(async ({ request }) => {
    platformToken = await loginPlatformAdminApi(request);
    const stamp = Date.now();
    tenantX = await createTenant(request, platformToken, `E2E RSV02e X ${stamp}`);
    tenantY = await createTenant(request, platformToken, `E2E RSV02e Y ${stamp}`);
  });

  test("AC1+2: la plataforma carga la dirección y cada error dice la regla que se rompió", async ({
    page,
    request,
  }) => {
    await loginAsPlatformAdmin(page);
    const dlg = await openTenantDialog(page, tenantX.id);
    const field = dlg.getByLabel("Booking page address");
    const save = dlg.getByTestId("tenant-booking-save");
    await expect(field).toHaveValue(""); // no address yet

    // Too short: a length problem, with an example.
    await field.fill("ab");
    await save.click();
    const length = dlg.getByText(/between 3 and 40 characters.*Example: salon-bella/);
    await expect(length).toBeVisible();
    await expect(length).toHaveAttribute("role", "alert");

    // Enough letters but spaces / accents / underscores: the message is about the FORMAT, never about the length.
    for (const bad of ["Con Espacios", "salón-bella", "salon_bella"]) {
      await field.fill(bad);
      await save.click();
      const format = dlg.getByText(/Use only lower-case letters without accents.*Example: salon-bella/);
      await expect(format, bad).toBeVisible();
      await expect(dlg.getByText(/between 3 and 40 characters/), bad).toHaveCount(0);
    }

    // A word the app uses itself: the server says so, not "3 to 40 characters".
    await field.fill("admin");
    await save.click();
    await expect(dlg.getByText(/reserved by the application/)).toBeVisible();
    await expect(dlg.getByText(/between 3 and 40 characters/)).toHaveCount(0);
    expect((await (await getBookingAddressApi(request, platformToken, tenantX.id)).json()).slug).toBeNull();

    // A valid one is saved, confirmed, and read back from the server.
    const slug = uniqueSlug("rsv02e");
    await field.fill(slug.toUpperCase());
    await save.click();
    await expect(dlg.getByTestId("tenant-booking-saved")).toBeVisible();
    await expect(field).toHaveValue(slug);
    await expect(dlg.getByTestId("tenant-booking-url")).toContainText(`/r/${slug}`);
    const stored = (await (await getBookingAddressApi(request, platformToken, tenantX.id)).json()) as {
      slug: string;
      publicUrl: string;
    };
    expect(stored.slug).toBe(slug);
    expect(stored.publicUrl).toMatch(new RegExp(`/r/${slug}$`));
  });

  test("AC1: Enter en el campo guarda igual que el botón y la dirección sigue ahí al reabrir", async ({
    page,
    request,
  }) => {
    await loginAsPlatformAdmin(page);
    let dlg = await openTenantDialog(page, tenantY.id);
    const slug = uniqueSlug("enter");
    await dlg.getByLabel("Booking page address").fill(slug);
    await dlg.getByLabel("Booking page address").press("Enter");
    await expect(dlg.getByTestId("tenant-booking-saved")).toBeVisible();

    await page.reload();
    dlg = await openTenantDialog(page, tenantY.id);
    await expect(dlg.getByLabel("Booking page address")).toHaveValue(slug);
    expect((await (await getBookingAddressApi(request, platformToken, tenantY.id)).json()).slug).toBe(slug);
  });

  test("AC3+4: la dirección de otro salón se rechaza, y cambiar la propia avisa que el enlace anterior deja de funcionar", async ({
    page,
    request,
  }) => {
    const taken = (await (await getBookingAddressApi(request, platformToken, tenantX.id)).json()) as { slug: string };
    await loginAsPlatformAdmin(page);
    const dlg = await openTenantDialog(page, tenantY.id);
    const field = dlg.getByLabel("Booking page address");

    await expect(dlg.getByTestId("tenant-booking-change-warning")).toHaveCount(0);
    await field.fill(taken.slug); // the one tenant X already has
    await expect(dlg.getByTestId("tenant-booking-change-warning")).toBeVisible();
    await expect(dlg.getByTestId("tenant-booking-change-warning")).toContainText("stops working");
    await dlg.getByTestId("tenant-booking-save").click();
    await expect(dlg.getByText(/already used by another salon/)).toBeVisible();
    await expect(dlg.getByTestId("tenant-booking-saved")).toHaveCount(0);
  });

  test("RT-05: el diálogo con la sección nueva se ve en celular y tema oscuro sin scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await loginAsPlatformAdmin(page);
    const dlg = await openTenantDialog(page, tenantX.id);
    await expect(dlg.getByTestId("tenant-booking-save")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
