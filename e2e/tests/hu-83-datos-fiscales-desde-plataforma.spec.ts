import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  API_BASE,
  apiGetJson,
  authHeaders,
  impersonateTenantApi,
  loginAsDemoApi,
  loginPlatformAdminApi,
} from "../fixtures/api";
import { loginAsPlatformAdmin } from "../fixtures/auth";
import { openTenantEditSection } from "../fixtures/ui";

// HU-83 · Datos fiscales del negocio editables desde el administrador de tenants.
// Story: requirements/user_stories/HU-83-datos-fiscales-desde-el-administrador-de-tenants.md

test.describe.configure({ mode: "serial" });

type Fiscal = {
  ruc: string | null;
  taxpayerType: string | null;
  economicActivityCode: string | null;
  economicActivityDescription: string | null;
  sifenDepartmentCode: string | null;
  sifenDepartmentName: string | null;
  sifenCityCode: string | null;
  sifenCityName: string | null;
  lastChangedAt: string | null;
  lastChangedBy: string | null;
};
type AuditRow = { operation: string; entityId: string | null; userEmail: string | null; detail?: string | null };

const RUC = "80000005-6";
const input = (over: Partial<Record<string, unknown>> = {}) => ({
  ruc: RUC,
  taxpayerType: "INDIVIDUAL",
  economicActivityCode: "96021",
  economicActivityDescription: "Peluquería",
  sifenDepartmentCode: "12",
  sifenDepartmentName: "CENTRAL",
  sifenCityCode: "5044",
  sifenCityName: "FERNANDO DE LA MORA",
  reason: null,
  ...over,
});

async function createTenant(request: APIRequestContext, token: string, name: string) {
  const tiers = (await (
    await request.get(`${API_BASE}/api/platform/tenants/tiers`, { headers: authHeaders(token) })
  ).json()) as Array<{ id: number }>;
  const res = await request.post(`${API_BASE}/api/platform/tenants`, {
    headers: authHeaders(token),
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
  // HU-85: the fiscal data lives in the «Billing» section of the dialog.
  await openTenantEditSection(dlg, "billing");
  const section = dlg.getByTestId("tenant-fiscal-section");
  await expect(section.getByTestId("tenant-fiscal-ruc")).toBeVisible();
  return { dlg, section };
}

async function platformAudit(request: APIRequestContext, token: string) {
  const res = await request.get(`${API_BASE}/api/platform/audit?resource=tenants&size=50`, {
    headers: authHeaders(token),
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { content: AuditRow[] }).content;
}

test.describe("HU-83 · Datos fiscales desde el administrador de tenants", () => {
  let platformToken: string;
  let tenant: { id: number; name: string };

  test.beforeAll(async ({ request }) => {
    platformToken = await loginPlatformAdminApi(request);
    tenant = await createTenant(request, platformToken, `E2E HU83 ${Date.now()}`);
  });

  test("AC1 · «Editar tenant» muestra los datos fiscales de solo lectura, con «Sin completar» donde falta", async ({
    page,
  }) => {
    await loginAsPlatformAdmin(page);
    const { section } = await openTenantDialog(page, tenant.id);
    await expect(section.getByTestId("tenant-fiscal-ruc")).toHaveText("Not set");
    await expect(section.getByTestId("tenant-fiscal-taxpayer")).toHaveText("Not set");
    await expect(section.getByTestId("tenant-fiscal-locality")).toHaveText("Not set");
    await expect(section.getByTestId("tenant-fiscal-last-change")).toHaveCount(0);
    await expect(section.locator("input, select, textarea")).toHaveCount(0);
    await expect(section.getByTestId("tenant-fiscal-edit")).toBeVisible();
  });

  test("AC3+AC2 · se editan y guardan (con motivo), el resumen se actualiza y muestra el último cambio", async ({
    page,
    request,
  }) => {
    await loginAsPlatformAdmin(page);
    const { section } = await openTenantDialog(page, tenant.id);
    await section.getByTestId("tenant-fiscal-edit").click();
    const form = page.getByRole("dialog", { name: `Tax data · ${tenant.name}` });
    await expect(form).toBeVisible();

    await form.getByLabel("RUC", { exact: true }).fill(RUC);
    await form.getByLabel("Individual").check();
    await form.getByLabel("Economic activity code").fill("96021");
    await form.getByLabel("Economic activity description").fill("Peluquería");
    await form.getByLabel("Reason for the change").fill("  Alta del timbrado  ");
    await form.getByTestId("tenant-fiscal-save").click();

    await expect(section.getByTestId("tenant-fiscal-saved")).toBeVisible();
    await expect(section.getByTestId("tenant-fiscal-ruc")).toHaveText(RUC);
    await expect(section.getByTestId("tenant-fiscal-taxpayer")).toHaveText("Individual");
    await expect(section.getByTestId("tenant-fiscal-last-change")).toContainText("Last change:");

    // El salón ve lo mismo (y sigue sin poder cambiarlo: HU-82).
    const saved = await apiGetJson<Fiscal>(
      request,
      platformToken,
      `/api/platform/tenants/${tenant.id}/fiscal-data`,
    );
    expect(saved.ruc).toBe(RUC);
    expect(saved.economicActivityCode).toBe("96021");
    const salonToken = await impersonateTenantApi(request, tenant.id);
    const profile = await apiGetJson<Fiscal>(request, salonToken, "/api/business-profile");
    expect(profile.ruc).toBe(RUC);
  });

  test("AC4 · un RUC mal formado se rechaza en el campo con un ejemplo, y un motivo largo con su código", async ({
    page,
    request,
  }) => {
    await loginAsPlatformAdmin(page);
    const { section } = await openTenantDialog(page, tenant.id);
    await section.getByTestId("tenant-fiscal-edit").click();
    const form = page.getByRole("dialog", { name: `Tax data · ${tenant.name}` });
    await form.getByLabel("RUC", { exact: true }).fill("bad-ruc");
    await form.getByTestId("tenant-fiscal-save").click();
    const error = form.getByRole("alert").filter({ hasText: /80000005-6/ });
    await expect(error).toBeVisible();
    await expect(form.getByLabel("RUC", { exact: true })).toHaveAttribute("aria-invalid", "true");

    const res = await request.put(`${API_BASE}/api/platform/tenants/${tenant.id}/fiscal-data`, {
      headers: authHeaders(platformToken),
      data: input({ reason: "x".repeat(501) }),
    });
    expect(res.status()).toBe(400);
    expect(((await res.json()) as { error?: string }).error).toBe("FISCAL_REASON_TOO_LONG");
  });

  test("AC5 · el cambio queda en la auditoría con el motivo (solo en la vista de plataforma); sin cambios, sin rastro", async ({
    request,
  }) => {
    const before = (await platformAudit(request, platformToken)).filter(
      (r) => r.operation === "fiscal-data" && r.entityId === String(tenant.id),
    );
    expect(before.length).toBeGreaterThan(0);
    expect(before[0].userEmail).toBeTruthy();
    expect(before.some((r) => r.detail === "Alta del timbrado")).toBeTruthy();

    // Guardar exactamente lo que ya está no agrega ninguna fila.
    const { lastChangedAt: _at, lastChangedBy: _by, ...current } = await apiGetJson<Fiscal>(
      request,
      platformToken,
      `/api/platform/tenants/${tenant.id}/fiscal-data`,
    );
    const same = await request.put(`${API_BASE}/api/platform/tenants/${tenant.id}/fiscal-data`, {
      headers: authHeaders(platformToken),
      data: { ...current, reason: "sin cambios" },
    });
    expect(same.ok(), await same.text()).toBeTruthy();
    const after = (await platformAudit(request, platformToken)).filter(
      (r) => r.operation === "fiscal-data" && r.entityId === String(tenant.id),
    );
    expect(after.length).toBe(before.length);

    // En cambio, cambiar un dato sí deja una fila nueva, con su motivo.
    const changed = await request.put(`${API_BASE}/api/platform/tenants/${tenant.id}/fiscal-data`, {
      headers: authHeaders(platformToken),
      data: input({ reason: "Se mudó de ciudad" }),
    });
    expect(changed.ok(), await changed.text()).toBeTruthy();
    const afterChange = (await platformAudit(request, platformToken)).filter(
      (r) => r.operation === "fiscal-data" && r.entityId === String(tenant.id),
    );
    expect(afterChange.length).toBe(before.length + 1);
    expect(afterChange.some((r) => r.detail === "Se mudó de ciudad")).toBeTruthy();

    // La auditoría del salón no lleva el motivo.
    const salonToken = await impersonateTenantApi(request, tenant.id);
    const salon = await request.get(`${API_BASE}/api/audit?size=50`, { headers: authHeaders(salonToken) });
    expect(salon.ok(), await salon.text()).toBeTruthy();
    const rows = ((await salon.json()) as { content: AuditRow[] }).content;
    for (const r of rows) expect(r.detail ?? null).toBeNull();
  });

  test("AC5 (pantalla) · la auditoría de plataforma muestra «Changed a business's tax data» con el motivo", async ({
    page,
  }) => {
    await loginAsPlatformAdmin(page);
    await page.goto("/platform/audit");
    const row = page
      .getByTestId("audit-row")
      .filter({ hasText: "Changed a business's tax data" })
      .filter({ hasText: "Se mudó de ciudad" })
      .first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.getByTestId("audit-row-detail")).toHaveText("Reason: Se mudó de ciudad");
  });

  test("AC3 · el buscador de ubicaciones funciona con la sesión de plataforma", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/api/platform/tenants/${tenant.id}/fiscal-data/localities?q=fernando`,
      { headers: authHeaders(platformToken) },
    );
    expect(res.ok(), await res.text()).toBeTruthy();
    const items = (await res.json()) as Array<{ cityName: string }>;
    expect(items.some((i) => i.cityName.includes("FERNANDO"))).toBeTruthy();
  });

  test("AC6 · sin sesión y con el administrador del salón: 403 (datos y buscador)", async ({ request }) => {
    const base = `${API_BASE}/api/platform/tenants/${tenant.id}/fiscal-data`;
    for (const path of [base, `${base}/localities?q=a`]) {
      expect((await request.get(path)).status(), path).toBe(403);
    }
    const salonToken = await loginAsDemoApi(request);
    for (const path of [base, `${base}/localities?q=a`]) {
      const res = await request.get(path, { headers: authHeaders(salonToken) });
      expect(res.status(), path).toBe(403);
    }
    const put = await request.put(base, { headers: authHeaders(salonToken), data: input() });
    expect(put.status()).toBe(403);
  });
});
