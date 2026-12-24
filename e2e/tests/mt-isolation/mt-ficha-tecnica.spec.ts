import { expect, test } from "@playwright/test";

import { API_BASE, apiPostJson, authHeaders, seedCategoryServiceProfessional, seedClient, setTenantFeatureFlag } from "../../fixtures/api";
import { setGlobalFlag } from "../../fixtures/commissions";
import { getMtWorld, mtLoginToken } from "../../fixtures/mt/world";

/**
 * mt-ficha-tecnica — Épica B: the technical record (flag `TECHNICAL_RECORD`) never mixes salons.
 *
 *  Two salons (A and B): the mt world's third tenant is suspended by design and cannot log in.
 *
 *  1. The flag is per salon: on for A and off for B opens the feature for A only, even when it is on globally.
 *  2. Turning it off for A closes A and leaves B as it was.
 *
 *  3. The record of a ficha of A is a 404 for B (read, write and delete), and B cannot touch A's category templates.
 *  4. Each salon's templates list only its own categories.
 *  5. The client's technical history (HU-FTE-03) of a client of A is a 404 for B, and B cannot use A's record as the base of its own.
 *  (HU-FTE-06, allergies and patch tests, was removed in HU-135: its isolation checks went with it.)
 */

test.describe.configure({ mode: "serial" });

const world = getMtWorld();
const FLAG = "TECHNICAL_RECORD";
const ACCESS = `${API_BASE}/api/technical-record/access`;

test.describe("mt-ficha-tecnica · aislamiento de la ficha técnica", () => {
  let tokenA: string;
  let tokenB: string;

  const status = async (request: import("@playwright/test").APIRequestContext, token: string) =>
    (await request.get(ACCESS, { headers: authHeaders(token) })).status();

  test.beforeAll(async ({ request }) => {
    tokenA = await mtLoginToken(request, world.tenantA);
    tokenB = await mtLoginToken(request, world.tenantB);
    await setGlobalFlag(request, FLAG, true);
  });

  test.afterAll(async ({ request }) => {
    for (const t of [world.tenantA, world.tenantB]) {
      await setTenantFeatureFlag(request, t.id, FLAG, true);
    }
    await setGlobalFlag(request, FLAG, false);
  });

  test("el flag es de cada salón: encendido en A y apagado en B abre solo A", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantA.id, FLAG, true);
    await setTenantFeatureFlag(request, world.tenantB.id, FLAG, false);

    expect(await status(request, tokenA)).toBe(200);
    const closed = await request.get(ACCESS, { headers: authHeaders(tokenB) });
    expect(closed.status()).toBe(403);
    expect(await closed.json()).toEqual({ error: "TECHNICAL_RECORD_DISABLED" });
  });

  test("apagarlo en A cierra A y no toca a B", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantB.id, FLAG, true);
    expect(await status(request, tokenB)).toBe(200);

    await setTenantFeatureFlag(request, world.tenantA.id, FLAG, false);
    expect(await status(request, tokenA)).toBe(403);
    expect(await status(request, tokenB)).toBe(200);
  });

  test("el registro de una ficha de A es 404 para B y B no toca las plantillas de A", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantA.id, FLAG, true);
    await setTenantFeatureFlag(request, world.tenantB.id, FLAG, true);
    const templates = `${API_BASE}/api/settings/technical-templates`;
    const seed = await seedCategoryServiceProfessional(request, tokenA);
    const client = await seedClient(request, tokenA, `MT FTE ${Date.now()}`);
    const set = await request.put(templates, { headers: authHeaders(tokenA), data: { assignments: [{ categoryId: seed.categoryId, template: "COLOR" }] } });
    expect(set.status(), await set.text()).toBe(200);
    const record = await apiPostJson<{ id: number }>(request, tokenA, "/api/service-records", {
      clientId: client.id,
      lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId, quantity: 1, unitPrice: 50000 }],
    });
    const url = `${API_BASE}/api/service-records/${record.id}/technical-entries`;
    const saved = await request.put(url, { headers: authHeaders(tokenA), data: { serviceId: seed.serviceId, professionalId: seed.professionalId, values: { technique: "De A" } } });
    expect(saved.status(), await saved.text()).toBe(200);
    const entryId = ((await saved.json()) as { entries: Array<{ id: number }> }).entries[0].id;

    // B: every call about A's ficha is the same 404.
    const asB = { headers: authHeaders(tokenB) };
    for (const res of [
      await request.get(url, asB),
      await request.put(url, { ...asB, data: { serviceId: seed.serviceId, professionalId: seed.professionalId, values: { technique: "De B" } } }),
      await request.delete(`${url}/${entryId}`, asB),
    ]) {
      expect(res.status()).toBe(404);
      expect(await res.json()).toEqual({ error: "SERVICE_RECORD_NOT_FOUND" });
    }
    // A's record is untouched.
    const own = (await (await request.get(url, { headers: authHeaders(tokenA) })).json()) as { entries: Array<{ values: Record<string, unknown> }> };
    expect(own.entries[0].values).toEqual({ technique: "De A" });

    // B cannot assign a template to A's category, and does not list it.
    const steal = await request.put(templates, { ...asB, data: { assignments: [{ categoryId: seed.categoryId, template: "LIBRE" }] } });
    expect(steal.status()).toBe(404);
    expect(await steal.json()).toEqual({ error: "CATEGORY_NOT_FOUND" });
    const listB = (await (await request.get(templates, asB)).json()) as { categories: Array<{ id: number }> };
    expect(listB.categories.map((c) => c.id)).not.toContain(seed.categoryId);
    const listA = (await (await request.get(templates, { headers: authHeaders(tokenA) })).json()) as { categories: Array<{ id: number; template: string | null }> };
    expect(listA.categories.find((c) => c.id === seed.categoryId)!.template).toBe("COLOR");

    await request.put(templates, { headers: authHeaders(tokenA), data: { assignments: [{ categoryId: seed.categoryId, template: null }] } });
  });

  test("la historia técnica de una clienta de A es 404 para B y B no puede usar un registro de A como base", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantA.id, FLAG, true);
    await setTenantFeatureFlag(request, world.tenantB.id, FLAG, true);
    const templates = `${API_BASE}/api/settings/technical-templates`;
    const seedA = await seedCategoryServiceProfessional(request, tokenA);
    const seedB = await seedCategoryServiceProfessional(request, tokenB);
    for (const [token, seed] of [[tokenA, seedA], [tokenB, seedB]] as const) {
      const set = await request.put(templates, { headers: authHeaders(token), data: { assignments: [{ categoryId: seed.categoryId, template: "COLOR" }] } });
      expect(set.status(), await set.text()).toBe(200);
    }
    const clientA = await seedClient(request, tokenA, `MT FTE hist A ${Date.now()}`);
    const clientB = await seedClient(request, tokenB, `MT FTE hist B ${Date.now()}`);
    const recordOf = async (token: string, seed: typeof seedA, clientId: number) =>
      (await apiPostJson<{ id: number }>(request, token, "/api/service-records", {
        clientId,
        lines: [{ serviceId: seed.serviceId, professionalId: seed.professionalId, quantity: 1, unitPrice: 50000 }],
      })).id;
    const recordA = await recordOf(tokenA, seedA, clientA.id);
    const saved = await request.put(`${API_BASE}/api/service-records/${recordA}/technical-entries`, {
      headers: authHeaders(tokenA),
      data: { serviceId: seedA.serviceId, professionalId: seedA.professionalId, values: { technique: "De A" } },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    const entryA = ((await saved.json()) as { entries: Array<{ id: number }> }).entries[0].id;

    // B asks for the history of A's client: the client does not exist for B.
    const hist = await request.get(`${API_BASE}/api/clients/${clientA.id}/technical-entries`, { headers: authHeaders(tokenB) });
    expect(hist.status()).toBe(404);
    expect(await hist.json()).toEqual({ error: "CLIENT_NOT_FOUND" });
    // HU-FTE-04: the paged history of A's client is 404 for B too; A sees its own page.
    const pagedB = await request.get(`${API_BASE}/api/clients/${clientA.id}/technical-entries?page=0&size=5`, { headers: authHeaders(tokenB) });
    expect(pagedB.status()).toBe(404);
    const pagedA = (await (await request.get(`${API_BASE}/api/clients/${clientA.id}/technical-entries?page=0&size=5`, { headers: authHeaders(tokenA) })).json()) as { content: Array<{ entryId: number }>; totalElements: number };
    expect(pagedA.content.map((h) => h.entryId)).toContain(entryA);
    // A sees its own.
    const own = (await (await request.get(`${API_BASE}/api/clients/${clientA.id}/technical-entries`, { headers: authHeaders(tokenA) })).json()) as Array<{ entryId: number }>;
    expect(own.map((h) => h.entryId)).toContain(entryA);

    // B cannot start from A's record: it is not a valid base.
    const recordB = await recordOf(tokenB, seedB, clientB.id);
    const steal = await request.put(`${API_BASE}/api/service-records/${recordB}/technical-entries`, {
      headers: authHeaders(tokenB),
      data: { serviceId: seedB.serviceId, professionalId: seedB.professionalId, values: {}, basedOnEntryId: entryA },
    });
    expect(steal.status()).toBe(400);
    expect(await steal.json()).toEqual({ error: "TECHNICAL_ENTRY_BASE_INVALID" });

    for (const [token, seed] of [[tokenA, seedA], [tokenB, seedB]] as const) {
      await request.put(templates, { headers: authHeaders(token), data: { assignments: [{ categoryId: seed.categoryId, template: null }] } });
    }
  });
});
