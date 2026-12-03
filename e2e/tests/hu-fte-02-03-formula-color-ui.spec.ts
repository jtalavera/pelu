import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";
import { openFichaDialog } from "../fixtures/fichas";

// HU-FTE-02 · Fórmula de color estructurada  y  HU-FTE-03 · Repetir o ajustar la fórmula anterior — pantallas (B2b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// HU-FTE-02: 1 bloques por zona · 2 componentes (catálogo con buscador u «Otro») · 3 producto del catálogo ·
//   4 oxidante con proporción calculada y sobrescribible · 5 tiempo de pose · 7 totales por producto ·
//   8 carga en celular (teclado numérico, áreas ≥ 44 px) · 9 «Fórmula general (nota permanente)» de HU-68
// HU-FTE-03: 1 botón · 2 copia editable «Basada en la visita del dd/mm/aaaa» · 3 «Ver historial» ·
//   4 productos que ya no están · 5 sin historial no hay botón · 6 misma clienta (API: hu-fte-02-03-formula-color.spec.ts)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;

test.describe("HU-FTE-02/03 · pantalla de la fórmula de color", () => {
  let admin: string;
  let salon: SeededSalon;
  let majirel: { id: number; name: string };
  let toner: { id: number; name: string; categoryId: number };
  let suffix: number;

  const entries = (recordId: number) => `${API_BASE}/api/service-records/${recordId}/technical-entries`;

  async function ficha(request: APIRequestContext, clientId: number) {
    const rec = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    return rec.id;
  }

  /** A past visit with a saved formula, charged so it counts as history. */
  async function pastVisit(request: APIRequestContext, clientId: number, productIds: number[]) {
    const recordId = await ficha(request, clientId);
    const res = await request.put(entries(recordId), {
      headers: authHeaders(admin),
      data: {
        serviceId: salon.serviceId,
        professionalId: salon.professionalId,
        values: {
          technique: "Balayage",
          result: "Rubio ceniza",
          blocks: [
            {
              zone: "ROOT",
              components: productIds.map((productId, i) => ({ productId, tone: `7.${i + 1}`, quantity: 30, unit: "g" })),
              oxidizer: { volume: 20, quantity: 45, unit: "ml" },
              poseMinutes: 35,
            },
          ],
        },
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { entries: Array<{ id: number }> }).entries[0].id;
  }

  async function openRecord(page: Page, clientName: string) {
    const dialog = await openFichaDialog(page, clientName);
    await dialog.getByTestId("technical-slot-open").click();
    return page.getByRole("dialog", { name: /Technical record|Registro técnico/ });
  }

  test.beforeAll(async ({ request }) => {
    suffix = Date.now();
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
    const set = await request.put(TEMPLATES, { headers: authHeaders(admin), data: { assignments: [{ categoryId: salon.categoryId, template: "COLOR" }] } });
    expect(set.status(), await set.text()).toBe(200);
    const cat = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", { name: `Tintes UI ${suffix}`, accentKey: "stone", kind: "PRODUCT" });
    const product = (name: string) =>
      apiPostJson<{ id: number; name: string; categoryId: number }>(request, admin, "/api/services", { name, categoryId: cat.id, priceMinor: 90000, durationMinutes: 1, kind: "PRODUCT", sku: `${name.slice(0, 3)}-${suffix}` });
    majirel = await product(`Majirel ${suffix}`);
    toner = await product(`Tonalizador ${suffix}`);
  });

  test.afterAll(async ({ request }) => {
    await request.put(TEMPLATES, { headers: authHeaders(admin), data: { assignments: [{ categoryId: salon.categoryId, template: null }] } });
    await setGlobalFlag(request, FLAG, false);
  });

  test("HU-FTE-02 AC1–5/7: bloques, componentes del catálogo y libres, oxidante con proporción, pose y totales", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE02UI ${suffix}`);
    const recordId = await ficha(request, client.id);
    await loginAsDemo(page);
    const modal = await openRecord(page, client.fullName);

    // AC5 (HU-FTE-03): a first visit has no history, so no «Usar la fórmula de la última visita».
    await expect(modal.getByTestId("technical-formula")).toBeVisible();
    await expect(modal.getByTestId("technical-use-last")).toHaveCount(0);

    // Block 1 · Raíz: a catalog product found with the search, and the oxidizer.
    await modal.getByTestId("formula-add-block").click();
    const root = modal.getByTestId("formula-block").first();
    await root.getByTestId("formula-component-product-search").fill(`Majirel ${suffix}`);
    await root.getByTestId("formula-component-product-option").filter({ hasText: majirel.name }).click();
    await expect(root.getByTestId("formula-component-product")).toHaveText(majirel.name);
    await root.getByTestId("formula-component-tone").fill("7.1");
    await root.getByTestId("formula-component-quantity").fill("30");
    await root.getByTestId("formula-oxidizer-add").click();
    await root.getByTestId("formula-oxidizer-quantity").fill("45");
    await expect(root.getByTestId("formula-oxidizer-ratio")).toHaveValue("1 : 1,5"); // calculated
    await root.getByTestId("formula-pose-minutes").fill("35");

    // Block 2 · Puntas: free text («Otro») and the same product again; the totals add it up.
    await modal.getByTestId("formula-add-block").click();
    const ends = modal.getByTestId("formula-block").nth(1);
    await ends.getByTestId("formula-block-zone").selectOption("ENDS");
    await ends.getByTestId("formula-component-other").click();
    await ends.getByTestId("formula-component-name").fill("Tóner casero");
    await ends.getByTestId("formula-component-quantity").fill("12,5");
    await ends.getByTestId("formula-component-unit").selectOption("ml");
    await ends.getByTestId("formula-add-component").click();
    await ends.getByTestId("formula-component").nth(1).getByTestId("formula-component-product-search").fill(`Majirel ${suffix}`);
    await ends.getByTestId("formula-component-product-option").filter({ hasText: majirel.name }).click();
    await ends.getByTestId("formula-component").nth(1).getByTestId("formula-component-quantity").fill("10");
    await expect(modal.getByTestId("formula-total").filter({ hasText: majirel.name })).toHaveText(`${majirel.name}: 40 g`);
    await expect(modal.getByTestId("formula-total").filter({ hasText: "Tóner casero" })).toHaveText("Tóner casero: 12,5 ml");

    await modal.getByTestId("technical-entry-save").click();
    await expect(modal).toBeHidden();

    // Saved with the product's name of that moment, the proportion and the pose time.
    const res = await request.get(entries(recordId), { headers: authHeaders(admin) });
    const saved = ((await res.json()) as { entries: Array<{ values: { blocks: Array<Record<string, unknown> & { components: Array<Record<string, unknown>> }> } }> }).entries[0].values;
    expect(saved.blocks).toHaveLength(2);
    expect(saved.blocks[0].components[0]).toMatchObject({ productId: majirel.id, name: majirel.name, tone: "7.1", quantity: 30, unit: "g" });
    expect(saved.blocks[0].oxidizer).toMatchObject({ volume: "20", quantity: 45, unit: "ml", ratio: "1 : 1,5" });
    expect(saved.blocks[0].poseMinutes).toBe(35);
    expect(saved.blocks[1]).toMatchObject({ zone: "ENDS" });
    expect(saved.blocks[1].components[0]).toMatchObject({ name: "Tóner casero", quantity: 12.5, unit: "ml" });

    // Reopened, the formula is there and editable.
    const again = await openRecord(page, client.fullName);
    await expect(again.getByTestId("formula-block")).toHaveCount(2);
    await expect(again.getByTestId("formula-block").first().getByTestId("formula-component-product")).toHaveText(majirel.name);
    await expect(again.getByTestId("formula-block").first().getByTestId("formula-pose-minutes")).toHaveValue("35");
  });

  test("HU-FTE-02: el oxidante se puede sobrescribir y los límites muestran la regla con un ejemplo", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE02UI lim ${suffix}`);
    const recordId = await ficha(request, client.id);
    await loginAsDemo(page);
    const modal = await openRecord(page, client.fullName);
    await modal.getByTestId("formula-add-block").click();
    const block = modal.getByTestId("formula-block").first();
    await block.getByTestId("formula-component-other").click();
    await block.getByTestId("formula-component-name").fill("Tinte");

    // Validation: an amount over 1000 is refused here, in red, with the rule and an example.
    await block.getByTestId("formula-component-quantity").fill("5000");
    await modal.getByTestId("technical-entry-save").click();
    const alert = modal.getByRole("alert").filter({ hasText: "1000" });
    await expect(alert).toContainText("Example: 30 or 12.5");
    await expect(block.getByTestId("formula-component-quantity")).toHaveAttribute("aria-invalid", "true");
    await block.getByTestId("formula-pose-minutes").fill("241");
    await modal.getByTestId("technical-entry-save").click();
    await expect(modal.getByRole("alert").filter({ hasText: "0 to 240" })).toBeVisible();

    // A proportion typed by hand wins over the calculated one.
    await block.getByTestId("formula-component-quantity").fill("20");
    await block.getByTestId("formula-pose-minutes").fill("40");
    await block.getByTestId("formula-oxidizer-add").click();
    await block.getByTestId("formula-oxidizer-quantity").fill("40");
    await expect(block.getByTestId("formula-oxidizer-ratio")).toHaveValue("1 : 2");
    await block.getByTestId("formula-oxidizer-ratio").fill("1 : 2,5");
    await modal.getByTestId("technical-entry-save").click();
    await expect(modal).toBeHidden();
    const saved = ((await (await request.get(entries(recordId), { headers: authHeaders(admin) })).json()) as { entries: Array<{ values: { blocks: Array<{ oxidizer: { ratio: string } }> } }> }).entries[0].values;
    expect(saved.blocks[0].oxidizer.ratio).toBe("1 : 2,5");
  });

  test("HU-FTE-03 AC1/2/4: «Usar la fórmula de la última visita» copia la fórmula, editable, y pasa a texto libre lo que ya no está", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE03UI ${suffix}`);
    // A product that was used and later deactivated (its own, so the other tests keep theirs).
    const gone = await apiPostJson<{ id: number; name: string }>(request, admin, "/api/services", {
      name: `Descontinuado ${suffix}`,
      categoryId: toner.categoryId,
      priceMinor: 50000,
      durationMinutes: 1,
      kind: "PRODUCT",
      sku: `DES-${suffix}`,
    });
    const baseId = await pastVisit(request, client.id, [majirel.id, gone.id]);
    await request.post(`${API_BASE}/api/services/${gone.id}/deactivate`, { headers: authHeaders(admin) });
    const recordId = await ficha(request, client.id);
    await loginAsDemo(page);
    const modal = await openRecord(page, client.fullName);

    await modal.getByTestId("technical-use-last").click();
    await expect(modal.getByTestId("technical-based-on")).toHaveText(/Based on the visit of \d{2}\/\d{2}\/\d{4}/);
    await expect(modal.getByLabel("Technique")).toHaveValue("Balayage");
    await expect(modal.getByLabel("Result achieved")).toHaveValue(""); // the past result is not this visit's
    await expect(modal.getByTestId("technical-formula-unavailable")).toContainText("1 product is no longer available");
    const comps = modal.getByTestId("formula-component");
    await expect(comps).toHaveCount(2);
    await expect(comps.nth(0).getByTestId("formula-component-product")).toHaveText(majirel.name);
    await expect(comps.nth(1).getByTestId("formula-component-name")).toHaveValue(gone.name); // free text now

    // Editable: change an amount and save.
    await comps.nth(0).getByTestId("formula-component-quantity").fill("32");
    await modal.getByTestId("technical-entry-save").click();
    await expect(modal).toBeHidden();

    const body = (await (await request.get(entries(recordId), { headers: authHeaders(admin) })).json()) as {
      entries: Array<{ basedOnEntryId: number; values: { technique: string; blocks: Array<{ components: Array<Record<string, unknown>> }> } }>;
    };
    expect(body.entries[0].basedOnEntryId).toBe(baseId);
    expect(body.entries[0].values.blocks[0].components[0]).toMatchObject({ productId: majirel.id, quantity: 32 });
    expect(body.entries[0].values.blocks[0].components[1]).toMatchObject({ name: gone.name, quantity: 30 });
    expect(body.entries[0].values.blocks[0].components[1].productId).toBeUndefined();

    // Reopened: it still says which visit it came from.
    const again = await openRecord(page, client.fullName);
    await expect(again.getByTestId("technical-based-on")).toHaveText(/Based on the visit of/);
  });

  test("HU-FTE-03 AC3: «Ver historial» ofrece cualquier visita anterior de la clienta", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE03UI hist ${suffix}`);
    await pastVisit(request, client.id, [majirel.id]);
    const second = await pastVisit(request, client.id, [majirel.id, toner.id]);
    await ficha(request, client.id);
    await loginAsDemo(page);
    const modal = await openRecord(page, client.fullName);

    await modal.getByTestId("technical-history-toggle").click();
    const items = modal.getByTestId("technical-history-item");
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText(salon.serviceFullName);
    await expect(items.first()).toContainText("Balayage");
    // The newest comes first; the older one is picked.
    await items.nth(1).getByTestId("technical-history-use").click();
    await expect(modal.getByTestId("formula-component")).toHaveCount(1);
    await expect(modal.getByTestId("technical-history-item")).toHaveCount(0);
    expect(second).toBeGreaterThan(0);
  });

  test("HU-FTE-02 AC8: en un celular la carga es táctil (≥ 44 px) y con teclado numérico", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE02UI mob ${suffix}`);
    await ficha(request, client.id);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsDemo(page);
    const modal = await openRecord(page, client.fullName);
    await modal.getByTestId("formula-add-block").click();
    const block = modal.getByTestId("formula-block").first();
    await block.getByTestId("formula-component-other").click();
    await block.getByTestId("formula-oxidizer-add").click();

    for (const id of ["formula-component-quantity", "formula-component-unit", "formula-component-tone", "formula-oxidizer-quantity", "formula-pose-minutes", "formula-add-component", "formula-component-remove", "formula-block-remove"]) {
      const box = await block.getByTestId(id).first().boundingBox();
      expect(box, id).not.toBeNull();
      expect(box!.height, id).toBeGreaterThanOrEqual(43.5);
    }
    await expect(block.getByTestId("formula-component-quantity")).toHaveAttribute("inputmode", "decimal");
    await expect(block.getByTestId("formula-pose-minutes")).toHaveAttribute("inputmode", "numeric");
    // Nothing spills sideways.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("HU-FTE-02 AC9: la fórmula permanente de la clienta se rotula «Fórmula general (nota permanente)» y se conserva", async ({ page, request }) => {
    const client = await seedClient(request, admin, `E2E FTE02UI 68 ${suffix}`, "0981123456");
    await request.put(`${API_BASE}/api/clients/${client.id}/technical-sheet`, { headers: authHeaders(admin), data: { notes: "Nota", colorFormula: "6.0 + 20 vol" } });
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}?tab=sheet`);
    const sheet = page.getByTestId("client-technical-sheet");
    await expect(sheet.getByLabel("General formula (permanent note)")).toHaveValue("6.0 + 20 vol");
    await expect(sheet.getByLabel("Color formula")).toHaveCount(0);

    // Without the flag the label is the original one (HU-68 unchanged).
    await setTenantFlag(request, TENANT_ID, FLAG, false);
    await page.reload();
    await expect(page.getByTestId("client-technical-sheet").getByLabel("Color formula")).toHaveValue("6.0 + 20 vol");
    await setTenantFlag(request, TENANT_ID, FLAG, true);
  });
});
