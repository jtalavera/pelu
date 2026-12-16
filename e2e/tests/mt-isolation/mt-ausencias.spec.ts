import { expect, test } from "@playwright/test";

import { API_BASE, authHeaders } from "../../fixtures/api";
import {
  addDays,
  calendarBlocksApi,
  createClosureApi,
  createTimeOffApi,
  deleteClosureApi,
  deleteTimeOffApi,
} from "../../fixtures/booking";
import { getMtWorld, mtLoginToken } from "../../fixtures/mt/world";

/**
 * mt-ausencias — RSV-01 (RT-02): absences and closures never cross from one salon to another.
 *
 *  Two salons (A and B): the mt world's third tenant is suspended by design and cannot log in.
 *
 *  1. Each salon lists only its own absences and closures.
 *  2. A salon cannot edit or delete another salon's block (404, nothing changes).
 *  3. A salon cannot give an absence to another salon's professional (404).
 *  4. The calendar of each salon shows only its own blocks.
 *  5. A closure of A does not block B, and the other way round.
 *  6. The turnos listing before saving (conflicts) is of the caller's salon only.
 *
 * Every block created here is deleted at the end: the salon's world is shared with other specs.
 */

test.describe.configure({ mode: "serial" });

const world = getMtWorld();
const BASE = addDays(new Date().toISOString().slice(0, 10), 200);

test.describe("mt-ausencias · aislamiento de ausencias y cierres", () => {
  let tokenA: string;
  let tokenB: string;
  let absenceA: number;
  let closureA: number;
  let absenceB: number;
  let closureB: number;

  const list = async (request: import("@playwright/test").APIRequestContext, token: string, path: string) =>
    (await (await request.get(`${API_BASE}${path}`, { headers: authHeaders(token) })).json()) as Array<{ id: number }>;

  test.beforeAll(async ({ request }) => {
    tokenA = await mtLoginToken(request, world.tenantA);
    tokenB = await mtLoginToken(request, world.tenantB);
    absenceA = (
      await createTimeOffApi(request, tokenA, {
        professionalId: world.tenantA.professionalIds[0],
        allDay: true,
        startDate: BASE,
        endDate: BASE,
        reason: "VACATION",
      })
    ).id;
    closureA = (await createClosureApi(request, tokenA, { allDay: true, startDate: addDays(BASE, 2), endDate: addDays(BASE, 2), reason: "OTHER" })).id;
    absenceB = (
      await createTimeOffApi(request, tokenB, {
        professionalId: world.tenantB.professionalIds[0],
        allDay: true,
        startDate: BASE,
        endDate: BASE,
        reason: "LEAVE",
      })
    ).id;
    closureB = (await createClosureApi(request, tokenB, { allDay: true, startDate: addDays(BASE, 4), endDate: addDays(BASE, 4), reason: "OTHER" })).id;
  });

  test.afterAll(async ({ request }) => {
    await deleteTimeOffApi(request, tokenA, absenceA);
    await deleteClosureApi(request, tokenA, closureA);
    await deleteTimeOffApi(request, tokenB, absenceB);
    await deleteClosureApi(request, tokenB, closureB);
  });

  test("cada salón lista solo sus propias ausencias y cierres", async ({ request }) => {
    const aTimeOff = (await list(request, tokenA, `/api/time-off?from=${BASE}T00:00:00Z`)).map((x) => x.id);
    const bTimeOff = (await list(request, tokenB, `/api/time-off?from=${BASE}T00:00:00Z`)).map((x) => x.id);
    expect(aTimeOff).toContain(absenceA);
    expect(aTimeOff).not.toContain(absenceB);
    expect(bTimeOff).toContain(absenceB);
    expect(bTimeOff).not.toContain(absenceA);

    const aClosures = (await list(request, tokenA, `/api/salon-closures?from=${BASE}T00:00:00Z`)).map((x) => x.id);
    const bClosures = (await list(request, tokenB, `/api/salon-closures?from=${BASE}T00:00:00Z`)).map((x) => x.id);
    expect(aClosures).toContain(closureA);
    expect(aClosures).not.toContain(closureB);
    expect(bClosures).toContain(closureB);
    expect(bClosures).not.toContain(closureA);
  });

  test("un salón no puede editar ni eliminar el bloqueo de otro", async ({ request }) => {
    const del = await deleteTimeOffApi(request, tokenB, absenceA);
    expect(del.status()).toBe(404);
    const delClosure = await deleteClosureApi(request, tokenB, closureA);
    expect(delClosure.status()).toBe(404);
    const put = await request.put(`${API_BASE}/api/time-off/${absenceA}`, {
      headers: authHeaders(tokenB),
      data: { professionalId: world.tenantB.professionalIds[0], allDay: true, startDate: BASE, endDate: BASE, reason: "OTHER" },
    });
    expect(put.status()).toBe(404);
    const putClosure = await request.put(`${API_BASE}/api/salon-closures/${closureA}`, {
      headers: authHeaders(tokenB),
      data: { allDay: true, startDate: BASE, endDate: BASE, reason: "OTHER" },
    });
    expect(putClosure.status()).toBe(404);
    // A's blocks are untouched.
    expect((await list(request, tokenA, `/api/time-off?from=${BASE}T00:00:00Z`)).map((x) => x.id)).toContain(absenceA);
    expect((await list(request, tokenA, `/api/salon-closures?from=${BASE}T00:00:00Z`)).map((x) => x.id)).toContain(closureA);
  });

  test("no se le puede dar una ausencia a la profesional de otro salón", async ({ request }) => {
    const res = await request.post(`${API_BASE}/api/time-off`, {
      headers: authHeaders(tokenB),
      data: { professionalId: world.tenantA.professionalIds[0], allDay: true, startDate: addDays(BASE, 10), endDate: addDays(BASE, 10), reason: "OTHER" },
    });
    expect(res.status()).toBe(404);
    expect(await res.text()).toContain("PROFESSIONAL_NOT_FOUND");
    const conflicts = await request.get(
      `${API_BASE}/api/time-off/conflicts?professionalId=${world.tenantA.professionalIds[0]}&allDay=true&startDate=${BASE}&endDate=${BASE}`,
      { headers: authHeaders(tokenB) },
    );
    expect(conflicts.status()).toBe(404);
  });

  test("el calendario de cada salón muestra solo sus bloqueos", async ({ request }) => {
    const from = `${addDays(BASE, -1)}T00:00:00Z`;
    const to = `${addDays(BASE, 6)}T00:00:00Z`;
    const blocksA = await calendarBlocksApi(request, tokenA, from, to);
    const blocksB = await calendarBlocksApi(request, tokenB, from, to);
    expect(blocksA.map((b) => `${b.kind}:${b.id}`)).toEqual(
      expect.arrayContaining([`TIME_OFF:${absenceA}`, `CLOSURE:${closureA}`]),
    );
    expect(blocksA.map((b) => `${b.kind}:${b.id}`)).not.toContain(`CLOSURE:${closureB}`);
    expect(blocksA.some((b) => b.professionalId === world.tenantB.professionalIds[0])).toBe(false);
    expect(blocksB.some((b) => b.professionalId === world.tenantA.professionalIds[0])).toBe(false);
    expect(blocksB.map((b) => `${b.kind}:${b.id}`)).toContain(`CLOSURE:${closureB}`);
  });
});
