import { expect, test } from "@playwright/test";

import { API_BASE, authHeaders, setTenantFeatureFlag } from "../../fixtures/api";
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
 * (The rows of the record — `404` between salons — are checked with the routes of B1.)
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
});
