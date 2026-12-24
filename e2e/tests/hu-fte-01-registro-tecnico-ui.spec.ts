import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";
import { openFichaDialog } from "../fixtures/fichas";

// HU-FTE-01 · Registro técnico de la visita — pantallas (B1b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
//  1/2 plantilla por categoría + sugerencia ... Configuración → Catálogo → Servicios
//  3/4 dónde se carga ........................ la ficha: un lugar por (servicio, profesional), «Falta» / «Registrado»
//  6   ficha cobrada ......................... la administradora corrige con motivo obligatorio
//  8   aviso antes de cobrar ................. «Cobrar igual» / «Completar el registro»
//  9   validación ............................. regla + ejemplo en rojo, sin llamar al servidor
// (5 y 7 —profesional, PIN, anulada— se ejercen por API en hu-fte-01-registro-tecnico.spec.ts.)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;

test.describe("HU-FTE-01 · pantallas del registro técnico", () => {
  let admin: string;
  let salon: SeededSalon;

  const put = (request: APIRequestContext, data: unknown) =>
    request.put(TEMPLATES, { headers: authHeaders(admin), data });

  async function newFicha(request: APIRequestContext, label: string) {
    const client = await seedClient(request, admin, `E2E FTEUI ${label} ${Date.now()}`);
    const record = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId: client.id,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    return { client, recordId: record.id };
  }

  test.beforeAll(async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    const res = await put(request, { assignments: [{ categoryId: salon.categoryId, template: "COLOR" }], warnBeforeCharge: false });
    expect(res.status(), await res.text()).toBe(200);
  });

  test.afterAll(async ({ request }) => {
    await put(request, { assignments: [{ categoryId: salon.categoryId, template: null }], warnBeforeCharge: false });
    await setGlobalFlag(request, FLAG, false);
  });

  test("AC1/2/8: Configuración propone la plantilla por el nombre, la asigna y enciende el aviso", async ({ page, request }) => {
    const suggested = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", {
      name: `Coloración UI ${Date.now()}`,
      accentKey: "stone",
    });
    await loginAsDemo(page);
    await page.goto("/app/catalog");
    await page.getByTestId("catalog-view-services").click();
    await expect(page.getByTestId("technical-templates")).toBeVisible();
    // HU-134: the categories live in the dialog «Asignar plantillas».
    await page.getByTestId("technical-templates-open").click();

    await page.getByTestId(`technical-template-accept-${suggested.id}`).click();
    await expect(page.getByTestId(`technical-template-select-${suggested.id}`)).toHaveValue("COLOR");
    await page.getByTestId("technical-warn-switch").dispatchEvent("click");
    await page.getByTestId("technical-templates-save").click();
    await expect(page.getByTestId("technical-templates-saved")).toBeVisible();

    await page.reload();
    await page.getByTestId("catalog-view-services").click();
    await page.getByTestId("technical-templates-open").click();
    await expect(page.getByTestId(`technical-template-select-${salon.categoryId}`)).toHaveValue("COLOR");
    await expect(page.getByTestId(`technical-template-select-${suggested.id}`)).toHaveValue("COLOR");
    await expect(page.getByTestId("technical-warn-switch")).toBeChecked();

    await put(request, { assignments: [{ categoryId: suggested.id, template: null }], warnBeforeCharge: false });
  });

  test("AC3/4/9: la ficha ofrece «Falta», valida con regla y ejemplo, guarda y queda «Registrado»", async ({ page, request }) => {
    const { client } = await newFicha(request, "form");
    await loginAsDemo(page);
    const dialog = await openFichaDialog(page, client.fullName);

    const slot = dialog.getByTestId("technical-slot");
    await expect(slot).toHaveCount(1);
    await expect(slot.getByTestId("technical-slot-missing")).toBeVisible();
    await slot.getByTestId("technical-slot-open").click();

    // Rule + example, in red, no server call.
    const technique = page.getByLabel("Technique");
    await technique.fill("x".repeat(121));
    await page.getByTestId("technical-entry-save").click();
    const alert = page.getByRole("alert").filter({ hasText: "120" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Example");
    await expect(technique).toHaveAttribute("aria-invalid", "true");

    await technique.fill("Balayage");
    await page.getByTestId("technical-rating-4").click();
    await page.getByTestId("technical-entry-save").click();
    await expect(slot.getByTestId("technical-slot-done")).toBeVisible();
    await expect(slot).toContainText("Balayage");

    // It survives a reload.
    await page.reload();
    const again = await openFichaDialog(page, client.fullName);
    await expect(again.getByTestId("technical-slot-done")).toBeVisible();
  });

  test("AC8: con el aviso encendido, cobrar sin registro ofrece «Cobrar igual» o «Completar el registro»", async ({ page, request }) => {
    await put(request, { warnBeforeCharge: true });
    const { client } = await newFicha(request, "gate");
    await loginAsDemo(page);
    const dialog = await openFichaDialog(page, client.fullName);

    await dialog.getByTestId("service-record-generate-invoice").click();
    const missing = page.getByTestId("technical-charge-missing");
    await expect(missing).toContainText(/E2E Svc/i);
    await expect(missing).toContainText(salon.professionalFullName);

    // «Completar» stays on the ficha.
    await page.getByTestId("technical-charge-complete").click();
    await expect(missing).toBeHidden();
    await expect(page).not.toHaveURL(/billing|facturacion/i);

    // «Cobrar igual» goes on to billing.
    await dialog.getByTestId("service-record-generate-invoice").click();
    await page.getByTestId("technical-charge-anyway").click();
    await expect(page).toHaveURL(/billing|facturacion|invoice/i);

    await put(request, { warnBeforeCharge: false });
  });

  test("AC8: sin el aviso (por defecto) cobrar no pregunta nada", async ({ page, request }) => {
    const { client } = await newFicha(request, "nogate");
    await loginAsDemo(page);
    const dialog = await openFichaDialog(page, client.fullName);
    await dialog.getByTestId("service-record-generate-invoice").click();
    await expect(page.getByTestId("technical-charge-missing")).toHaveCount(0);
    await expect(page).toHaveURL(/billing|facturacion|invoice/i);
  });

  test("AC6: en una ficha cobrada la administradora corrige con motivo obligatorio", async ({ page, request }) => {
    const { client, recordId } = await newFicha(request, "charged");
    const saved = await request.put(`${API_BASE}/api/service-records/${recordId}/technical-entries`, {
      headers: authHeaders(admin),
      data: { serviceId: salon.serviceId, professionalId: salon.professionalId, values: { technique: "Original" } },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    await ensureActiveFiscalStampForInvoices(request, admin);
    await ensureCashSessionOpenApi(request, admin);
    await ensureValidSifenIssuerProfile(request, admin);
    await apiPostJson(request, admin, "/api/invoices", {
      clientId: client.id,
      clientDisplayName: null,
      clientRucOverride: null,
      discountType: null,
      discountValue: null,
      lines: [{ serviceId: salon.serviceId, description: "E2E FTEUI", quantity: 1, unitPrice: 50000, discountType: null, discountValue: null }],
      payments: [{ method: "CASH", amount: 50000 }],
      serviceRecordId: recordId,
      tipsAmount: 0,
    });

    await loginAsDemo(page);
    const dialog = await openFichaDialog(page, client.fullName);
    await dialog.getByTestId("technical-slot-open").click();
    await page.getByTestId("technical-entry-save").click();
    await expect(page.getByRole("alert").filter({ hasText: /reason for the correction/i }).first()).toBeVisible();

    await page.locator("#technical-correction-reason").fill("Error de tipeo");
    await page.getByLabel("Technique").fill("Corregida");
    await page.getByTestId("technical-entry-save").click();
    await expect(dialog.getByTestId("technical-slot")).toContainText("Corregida");
  });
});
