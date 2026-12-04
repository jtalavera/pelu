import { expect, test, type APIRequestContext } from "@playwright/test";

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

// HU-FTE-01 · Plantillas Barbería, Uñas, Tratamiento y Spa (B5)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// «Campos por plantilla (versión 1)» + criterios 1, 2, 3 y 9:
//  1  las cuatro plantillas se pueden asignar a una categoría (GET lista las seis; PUT las acepta)
//  2  «Barbería», «Uñas», «Tratamientos» y «Spa» proponen su plantilla por el nombre
//  3  la ficha ofrece «Registro técnico» y la pantalla dibuja los campos de la plantilla (listas y números incluidos)
//  9  el servidor valida tipos, listas, rangos y largos → 400 TECHNICAL_ENTRY_INVALID con el campo

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const TEMPLATES = `${API_BASE}/api/settings/technical-templates`;
const entriesOf = (recordId: number) => `${API_BASE}/api/service-records/${recordId}/technical-entries`;

type Case = { template: string; ok: Record<string, unknown>; bad: Array<[Record<string, unknown>, string]> };

const CASES: Case[] = [
  {
    template: "BARBERIA",
    ok: { comb: " 2 ", fade: "MEDIUM", topLength: "4 cm", beard: "Perfilada", products: "Cera mate", notes: "Sin tijera", generalNotes: "Viene cada 3 semanas" },
    bad: [
      [{ comb: "x".repeat(21) }, "comb"],
      [{ fade: "EXTREME" }, "fade"],
      [{ topLength: "x".repeat(41) }, "topLength"],
      [{ beard: "x".repeat(61) }, "beard"],
      [{ products: "x".repeat(121) }, "products"],
      [{ technique: "no existe" }, "technique"],
    ],
  },
  {
    template: "UNAS",
    ok: { system: "GEL", shape: "Almendra", length: "Corto", colorBrand: "OPI", design: "Líneas doradas", touchUpWeeks: 3, notes: "Alergia al acrílico" },
    bad: [
      [{ system: "PINTURA" }, "system"],
      [{ touchUpWeeks: 0 }, "touchUpWeeks"],
      [{ touchUpWeeks: 13 }, "touchUpWeeks"],
      [{ touchUpWeeks: 2.5 }, "touchUpWeeks"],
      [{ colorBrand: "x".repeat(81) }, "colorBrand"],
      [{ design: "x".repeat(121) }, "design"],
    ],
  },
  {
    template: "TRATAMIENTO",
    ok: { product: "Keratina", poseMinutes: 45, temperature: "180 °C", notes: "Cabello poroso" },
    bad: [
      [{ poseMinutes: 241 }, "poseMinutes"],
      [{ poseMinutes: -1 }, "poseMinutes"],
      [{ product: "x".repeat(81) }, "product"],
      [{ temperature: "x".repeat(21) }, "temperature"],
    ],
  },
  {
    template: "SPA",
    ok: { zone: "Espalda", method: "Piedras calientes", pressure: "FIRM", products: "Aceite de almendras", contraindications: "Várices", notes: "Prefiere silencio" },
    bad: [
      [{ pressure: "DURA" }, "pressure"],
      [{ zone: "x".repeat(81) }, "zone"],
      [{ method: "x".repeat(81) }, "method"],
      [{ contraindications: "x".repeat(201) }, "contraindications"],
    ],
  },
];

test.describe("HU-FTE-01 · plantillas de otros rubros (B5)", () => {
  let admin: string;
  let salon: SeededSalon;

  const put = (request: APIRequestContext, url: string, data: unknown) =>
    request.put(url, { headers: authHeaders(admin), data });

  async function ficha(request: APIRequestContext, label: string) {
    const client = await seedClient(request, admin, `E2E FTE01B5 ${label} ${Date.now()}`);
    const record = await apiPostJson<{ id: number }>(request, admin, "/api/service-records", {
      clientId: client.id,
      lines: [{ serviceId: salon.serviceId, professionalId: salon.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    return { client, recordId: record.id };
  }

  const assign = async (request: APIRequestContext, template: string | null) => {
    const res = await put(request, TEMPLATES, { assignments: [{ categoryId: salon.categoryId, template }] });
    expect(res.status(), await res.text()).toBe(200);
  };

  test.beforeAll(async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    admin = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, admin);
  });

  test.afterAll(async ({ request }) => {
    await put(request, TEMPLATES, { assignments: [{ categoryId: salon.categoryId, template: null }], warnBeforeCharge: false });
    await setGlobalFlag(request, FLAG, false);
  });

  test("AC1/2: las seis plantillas se pueden asignar y el nombre de la categoría propone la de su rubro", async ({ request }) => {
    const names: Array<[string, string]> = [
      ["Barbería", "BARBERIA"],
      ["Uñas esculpidas", "UNAS"],
      ["Tratamientos capilares", "TRATAMIENTO"],
      ["Spa y masajes", "SPA"],
    ];
    const ids: Record<string, number> = {};
    for (const [name, expected] of names) {
      const cat = await apiPostJson<{ id: number }>(request, admin, "/api/service-categories", { name: `${name} E2E ${Date.now()}`, accentKey: "stone" });
      ids[expected] = cat.id;
    }
    const res = await request.get(TEMPLATES, { headers: authHeaders(admin) });
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { categories: Array<{ id: number; suggestion: string | null }>; availableTemplates: string[] };
    expect(body.availableTemplates).toEqual(["COLOR", "BARBERIA", "UNAS", "TRATAMIENTO", "SPA", "LIBRE"]);
    for (const [, expected] of names) {
      expect(body.categories.find((c) => c.id === ids[expected])?.suggestion, expected).toBe(expected);
    }
    for (const template of ["BARBERIA", "UNAS", "TRATAMIENTO", "SPA"]) await assign(request, template);
  });

  for (const c of CASES) {
    test(`AC9: ${c.template} guarda sus campos normalizados y rechaza lo que sale del esquema nombrando el campo`, async ({ request }) => {
      await assign(request, c.template);
      const { recordId } = await ficha(request, c.template);
      const url = entriesOf(recordId);
      const key = { serviceId: salon.serviceId, professionalId: salon.professionalId };

      const slots = (await (await request.get(url, { headers: authHeaders(admin) })).json()) as { slots: Array<{ template: string }> };
      expect(slots.slots.map((s) => s.template)).toEqual([c.template]);

      const saved = await put(request, url, { ...key, values: c.ok });
      expect(saved.status(), await saved.text()).toBe(200);
      const body = (await saved.json()) as { entries: Array<{ template: string; values: Record<string, unknown> }> };
      expect(body.entries).toHaveLength(1);
      const entry = body.entries[0];
      expect(entry.template).toBe(c.template);
      for (const [k, v] of Object.entries(c.ok)) {
        expect(entry.values[k], k).toBe(typeof v === "string" ? v.trim() : v);
      }
      expect(JSON.stringify(body)).not.toMatch(/unitPrice|price|cost/i); // RT-10: sin montos

      for (const [values, field] of c.bad) {
        const res = await put(request, url, { ...key, values });
        expect(res.status(), JSON.stringify(values)).toBe(400);
        expect(await res.json()).toMatchObject({ error: "TECHNICAL_ENTRY_INVALID", field });
      }
      // A failed save leaves the saved record as it was.
      const after = (await (await request.get(url, { headers: authHeaders(admin) })).json()) as { entries: Array<{ values: Record<string, unknown> }> };
      expect(after.entries[0].values).toEqual(entry.values);
    });
  }

  test("AC3/9 (pantalla): Uñas dibuja una lista y un número, valida con regla y ejemplo, guarda y sobrevive a recargar", async ({ page, request }) => {
    await assign(request, "UNAS");
    const { client } = await ficha(request, "ui-unas");
    await loginAsDemo(page);
    const dialog = await openFichaDialog(page, client.fullName);
    const slot = dialog.getByTestId("technical-slot");
    await expect(slot.getByTestId("technical-slot-missing")).toBeVisible();
    await slot.getByTestId("technical-slot-open").click();

    // The number outside 1–12: rule + example, in red, no server call.
    const weeks = page.locator("#technical-field-touchUpWeeks");
    await weeks.fill("13");
    await page.getByTestId("technical-entry-save").click();
    const alert = page.getByRole("alert").filter({ hasText: "12" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/Example|Ejemplo/);
    await expect(weeks).toHaveAttribute("aria-invalid", "true");

    await weeks.fill("3");
    await page.locator("#technical-field-system").selectOption("GEL");
    await page.locator("#technical-field-colorBrand").fill("OPI");
    await page.getByTestId("technical-entry-save").click();
    await expect(slot.getByTestId("technical-slot-done")).toBeVisible();

    await page.reload();
    const again = await openFichaDialog(page, client.fullName);
    await again.getByTestId("technical-slot-open").click();
    await expect(page.locator("#technical-field-system")).toHaveValue("GEL");
    await expect(page.locator("#technical-field-touchUpWeeks")).toHaveValue("3");
    await expect(page.locator("#technical-field-colorBrand")).toHaveValue("OPI");
  });

  test("AC3 (pantalla): Barbería, Tratamiento y Spa dibujan sus campos y guardan", async ({ page, request }) => {
    const plan: Array<{ template: string; fill: Array<[string, string, "text" | "select"]>; expectDone: string }> = [
      { template: "BARBERIA", fill: [["comb", "2", "text"], ["fade", "HIGH", "select"], ["beard", "Perfilada", "text"]], expectDone: "BARBERIA" },
      { template: "TRATAMIENTO", fill: [["product", "Keratina", "text"], ["poseMinutes", "45", "text"]], expectDone: "TRATAMIENTO" },
      { template: "SPA", fill: [["zone", "Espalda", "text"], ["pressure", "SOFT", "select"]], expectDone: "SPA" },
    ];
    await loginAsDemo(page);
    for (const p of plan) {
      await assign(request, p.template);
      const { client } = await ficha(request, `ui-${p.template}`);
      await page.goto("/app/service-records");
      const dialog = await openFichaDialog(page, client.fullName);
      const slot = dialog.getByTestId("technical-slot");
      await slot.getByTestId("technical-slot-open").click();
      for (const [key, value, kind] of p.fill) {
        const field = page.locator(`#technical-field-${key}`);
        await expect(field, `${p.template}.${key}`).toBeVisible();
        if (kind === "select") await field.selectOption(value);
        else await field.fill(value);
      }
      await page.getByTestId("technical-entry-save").click();
      await expect(slot.getByTestId("technical-slot-done")).toBeVisible();
    }
  });
});
