import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  calendarVisibleWeekSlotIso,
  createAppointmentApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { loginAs, loginAsDemo } from "../fixtures/auth";
import { createProfessionalWithLogin } from "../fixtures/booking";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";
import { addFichaLine, openFichaDialog, openNewFichaDialog, pickFichaClient } from "../fixtures/fichas";
import { openWeekWithAppointment } from "../fixtures/ui";
import type { Page } from "@playwright/test";

/** Picks the service of line 0 without the fixture's trailing click on the title: the alert modal may cover it. */
async function pickServiceOfLine0(page: Page, name: string): Promise<void> {
  await page.locator("#service-record-line-svc-0").fill(name);
  await page.locator("#service-record-line-svc-0-listbox").getByRole("button", { name, exact: false }).first().dispatchEvent("click");
}

// HU-FTE-06 · Alergias y test de parche — pantalla (B4b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// 1 alergias en la pestaña «Ficha técnica» · 2 tests de parche que solo se agregan, «cargado por error» ·
// 3/4 ajustes: vigencia y «Requiere test de parche vigente» por servicio · 5 banner no bloqueante en la pestaña,
// el editor de la ficha y el detalle del turno, y «Entendido» para agregar un servicio que lo exige ·
// 6 bloqueo opcional (409, API: hu-fte-06-alergias-test-parche-api.spec.ts) · 7 ícono en el calendario ·
// 9 la profesional ve y registra, sin acceso a los ajustes · 10 «Sin test de parche registrado»

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const SETTINGS = `${API_BASE}/api/settings/patch-tests`;
const today = () => new Date().toISOString().slice(0, 10);

test.describe("HU-FTE-06 · alergias y test de parche (pantalla)", () => {
  let admin: string;
  let salon: SeededSalon;
  let pro: { id: number; email: string; password: string; token: string };
  let suffix: number;

  const configure = async (request: APIRequestContext, data: Record<string, unknown>) => {
    const res = await request.put(SETTINGS, { headers: authHeaders(admin), data });
    expect(res.status(), await res.text()).toBe(200);
  };

  test.beforeAll(async ({ request }) => {
    suffix = Date.now();
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    pro = await createProfessionalWithLogin(request, admin, `Pro Parche ${suffix}`, `fte06ui-${suffix}@test.com`);
    await configure(request, { validityMonths: 6, blockOnPositive: false, requiredServiceIds: [] });
  });

  test.afterAll(async ({ request }) => {
    await configure(request, { validityMonths: 6, blockOnPositive: false, requiredServiceIds: [] });
    await setGlobalFlag(request, FLAG, false);
  });

  test("AC1, AC2 y AC5: alergias y tests en la pestaña, con el banner, la validación con ejemplo y «cargado por error»", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE06UI hoja ${suffix}`);
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}?tab=sheet`);
    const health = page.getByTestId("client-health");
    await expect(health).toBeVisible();
    await expect(page.getByTestId("patch-alerts")).toHaveCount(0);
    await expect(health.getByTestId("patch-tests-empty")).toBeVisible();

    // AC1: quick list + free text → «Alergia registrada», with the survey date.
    await health.getByTestId("allergy-code-PPD").check();
    await health.getByLabel(/Details \(optional\)|Detalle \(opcional\)/).fill("Reacciona al amoníaco");
    await health.getByTestId("allergy-save").click();
    await expect(health.getByTestId("allergy-message")).toBeVisible();
    await expect(page.getByTestId("patch-alert-allergy")).toBeVisible();
    await expect(health.getByTestId("allergy-surveyed")).toContainText(/Last survey|Último relevamiento/);
    const saved = await (await request.get(`${API_BASE}/api/clients/${client.id}/allergies`, { headers: authHeaders(admin) })).json();
    expect(saved.allergens).toEqual(["PPD"]);

    // AC2: a test with no product shows the rule and an example, in red, and calls nothing.
    await health.getByTestId("patch-test-add").click();
    const err = health.locator("#patch-test-product-err");
    await expect(err).toContainText(/Example|Ejemplo/);
    await expect(err).toHaveAttribute("role", "alert");

    // A positive test → «Test de parche positivo» on the sheet.
    await health.getByLabel(/^(Product|Producto)$/).fill("Tinte rubio 7.1");
    await health.getByLabel(/^(Result|Resultado)$/).selectOption("POSITIVE");
    await health.getByTestId("patch-test-add").click();
    await expect(health.getByTestId("patch-test-row")).toHaveCount(1);
    await expect(health.getByTestId("patch-test-row")).toContainText("Tinte rubio 7.1");
    await expect(page.getByTestId("patch-alert-positive")).toBeVisible();

    // «Cargado por error» needs a reason, keeps the row, and stops counting.
    await health.getByTestId("patch-test-void").click();
    await health.getByTestId("patch-test-void-confirm").click();
    await expect(health.locator("[id^=void-reason-err]")).toBeVisible();
    await health.getByLabel(/^(Reason|Motivo)$/).fill("Se cargó a la clienta equivocada");
    await health.getByTestId("patch-test-void-confirm").click();
    await expect(health.getByTestId("patch-test-voided")).toContainText(/Se cargó a la clienta equivocada/);
    await expect(health.getByTestId("patch-test-row")).toHaveCount(1);
    await expect(page.getByTestId("patch-alert-positive")).toHaveCount(0);
    await expect(page.getByTestId("patch-alert-allergy")).toBeVisible();
  });

  test("AC3 y AC4: Configuración guarda la vigencia y los servicios que exigen test, con la regla y el ejemplo si está fuera de rango", async ({ page, request }) => {
    await loginAsDemo(page);
    await page.goto("/app/catalog");
    await page.getByTestId("catalog-view-services").click();
    const section = page.getByTestId("patch-settings");
    await expect(section).toBeVisible();
    await expect(section.getByLabel(/Test validity|Vigencia del test/)).toHaveValue("6");

    await section.getByLabel(/Test validity|Vigencia del test/).fill("99");
    await section.getByTestId("patch-settings-save").click();
    const err = section.locator("#patch-validity-err");
    await expect(err).toContainText(/Example|Ejemplo/);
    await expect(err).toHaveAttribute("role", "alert");

    await section.getByLabel(/Test validity|Vigencia del test/).fill("3");
    await section.getByTestId(`patch-required-${salon.serviceId}`).check();
    await section.getByTestId("patch-settings-save").click();
    await expect(section.getByTestId("patch-settings-saved")).toBeVisible();

    const view = await (await request.get(SETTINGS, { headers: authHeaders(admin) })).json();
    expect(view.validityMonths).toBe(3);
    expect(view.services.find((s: { id: number }) => s.id === salon.serviceId).requiresPatchTest).toBe(true);
    await configure(request, { validityMonths: 6 });
  });

  test("AC5 y AC10: en la ficha, agregar un servicio que exige test pide «Entendido»; «No agregarlo» no lo agrega", async ({ page, request }) => {
    await configure(request, { requiredServiceIds: [salon.serviceId] });
    const client = await seedClient(request, admin, `E2E FTE06UI ficha ${suffix}`);
    await loginAsDemo(page);
    const dlg = await openNewFichaDialog(page);
    await pickFichaClient(page, dlg, client.fullName);
    await addFichaLine(dlg);

    // Without any test: «Sin test de parche registrado», acknowledged to add the service.
    await pickServiceOfLine0(page, salon.serviceFullName);
    const ack = page.getByTestId("patch-ack-alerts");
    await expect(ack.getByTestId("patch-ack-none")).toBeVisible();
    await page.getByTestId("patch-ack-cancel").dispatchEvent("click");
    // Not added: picking a service fills the line's price, and it stayed empty.
    await expect(page.locator("#service-record-line-price-0")).toHaveValue("");

    await pickServiceOfLine0(page, salon.serviceFullName);
    await page.getByTestId("patch-ack-confirm").dispatchEvent("click");
    await expect(page.locator("#service-record-line-price-0")).not.toHaveValue("");
    // The editor keeps the banner (it does not block).
    await expect(dlg.getByTestId("patch-alert-none")).toBeVisible();
  });

  test("AC5: con un test negativo vigente no hay alerta ni «Entendido»", async ({ page, request }) => {
    await configure(request, { requiredServiceIds: [salon.serviceId] });
    const client = await seedClient(request, admin, `E2E FTE06UI vigente ${suffix}`);
    const add = await request.post(`${API_BASE}/api/clients/${client.id}/patch-tests`, {
      headers: authHeaders(admin),
      data: { performedOn: today(), product: "Tinte", result: "NEGATIVE" },
    });
    expect(add.status(), await add.text()).toBe(200);
    await loginAsDemo(page);
    const dlg = await openNewFichaDialog(page);
    await pickFichaClient(page, dlg, client.fullName);
    await addFichaLine(dlg);
    await pickServiceOfLine0(page, salon.serviceFullName);
    await expect(page.getByTestId("patch-ack-confirm")).toHaveCount(0);
    await expect(page.locator("#service-record-line-price-0")).not.toHaveValue("");
    await expect(dlg.getByTestId("patch-alerts")).toHaveCount(0);
  });

  test("AC5 y AC7: el turno trae el banner en su detalle y el ícono de advertencia en el calendario", async ({ page, request }) => {
    await configure(request, { requiredServiceIds: [salon.serviceId] });
    const client = await seedClient(request, admin, `E2E FTE06UI turno ${suffix}`);
    await request.put(`${API_BASE}/api/clients/${client.id}/allergies`, { headers: authHeaders(admin), data: { allergens: ["LATEX"] } });
    const appt = await createAppointmentApi(request, admin, {
      clientId: client.id,
      professionalId: salon.professionalId,
      serviceId: salon.serviceId,
      startAt: calendarVisibleWeekSlotIso(11, 0),
    });
    await loginAsDemo(page);
    await openWeekWithAppointment(page, appt.id);
    const badge = page.getByTestId(`patch-alert-badge-${appt.id}`);
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute("data-patch-alert", "NO_VALID_TEST"); // the service asks for a test and there is none

    await page.getByTestId(`calendar-appt-${appt.id}`).click();
    await expect(page.getByTestId("patch-alert-allergy")).toBeVisible();
    await expect(page.getByTestId("patch-alert-none")).toBeVisible();
  });

  test("AC8: la clienta ocasional no tiene alertas", async ({ page, request }) => {
    const rec = await apiPostJson<{ id: number; clientGeneric: boolean }>(request, admin, "/api/service-records", {
      clientId: null,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    expect(rec.clientGeneric).toBe(true);
    await loginAsDemo(page);
    await page.goto("/app/service-records");
    const dlg = await openFichaDialog(page, "OCASIONAL");
    await expect(dlg.getByTestId("patch-alerts")).toHaveCount(0);
  });

  test("AC9: la profesional ve y registra desde la ficha de la clienta, pero no tiene los ajustes del salón", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE06UI prof ${suffix}`);
    await loginAs(page, pro.email, pro.password);
    await page.goto(`/app/clients/${client.id}/technical-sheet`);
    const health = page.getByTestId("client-health");
    await expect(health).toBeVisible();
    await health.getByLabel(/^(Product|Producto)$/).fill("Decolorante");
    await health.getByTestId("patch-test-add").click();
    await expect(health.getByTestId("patch-test-row")).toHaveCount(1);
    await expect(health.getByTestId("patch-test-row")).not.toContainText(/Gs\.|\$/);
    expect((await request.get(SETTINGS, { headers: authHeaders(pro.token) })).status()).toBe(403);
  });

  test("AC9: una clienta inactiva muestra sus alertas y su historial, pero no se le agrega nada", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE06UI inactiva ${suffix}`);
    await request.post(`${API_BASE}/api/clients/${client.id}/patch-tests`, {
      headers: authHeaders(admin),
      data: { performedOn: today(), product: "Tinte", result: "POSITIVE" },
    });
    const deact = await request.post(`${API_BASE}/api/clients/${client.id}/deactivate`, { headers: authHeaders(admin) });
    expect(deact.ok(), await deact.text()).toBeTruthy();
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}?tab=sheet`);
    await expect(page.getByTestId("patch-alert-positive")).toBeVisible();
    await expect(page.getByTestId("patch-test-row")).toHaveCount(1);
    await expect(page.getByTestId("patch-test-form")).toHaveCount(0);
    await expect(page.getByTestId("allergy-save")).toHaveCount(0);
    await expect(page.getByTestId("allergy-code-PPD")).toBeDisabled();
  });

  test("con el módulo apagado no hay alergias, tests, ajustes ni ícono", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE06UI apagado ${suffix}`);
    await setTenantFlag(request, TENANT_ID, FLAG, false);
    try {
      await loginAsDemo(page);
      await page.goto(`/app/clients/${client.id}?tab=sheet`);
      await expect(page.getByTestId("client-technical-sheet")).toBeVisible();
      await expect(page.getByTestId("client-health")).toHaveCount(0);
      await page.goto("/app/catalog");
      await page.getByTestId("catalog-view-services").click();
      await expect(page.getByTestId("patch-settings")).toHaveCount(0);
    } finally {
      await setTenantFlag(request, TENANT_ID, FLAG, true);
    }
  });
});
