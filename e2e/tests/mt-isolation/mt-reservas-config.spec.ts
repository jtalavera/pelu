import { expect, test } from "@playwright/test";

import { loginPlatformAdminApi, setTenantFeatureFlag } from "../../fixtures/api";
import {
  ONLINE_BOOKING_FLAG,
  getBookingCatalogApi,
  getBookingSettingsApi,
  putBookingAddressApi,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
  type BookingCatalogApi,
  type BookingSettingsApi,
} from "../../fixtures/booking";
import { getMtWorld, mtLoginToken } from "../../fixtures/mt/world";

/**
 * mt-reservas-config — RSV-02 (RT-02): the configuration of the online booking never crosses salons.
 *
 *  Two salons (A and B): the mt world's third tenant is suspended by design and cannot log in.
 *
 *  1. An address is unique across the WHOLE platform: B cannot take the one A has (409), whatever the case.
 *  2. Each salon reads and changes only its own rules, and its own link.
 *  3. A salon cannot make another salon's service or professional bookable (nothing changes there).
 *  4. The booking flag is per salon: with it off for B, B is refused and A keeps working.
 */

test.describe.configure({ mode: "serial" });

const world = getMtWorld();

test.describe("mt-reservas-config · aislamiento de la configuración de reservas", () => {
  let tokenA: string;
  let tokenB: string;
  let slugA: string;

  const settings = async (request: import("@playwright/test").APIRequestContext, token: string) =>
    (await (await getBookingSettingsApi(request, token)).json()) as BookingSettingsApi;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    for (const t of [world.tenantA, world.tenantB]) {
      await setTenantFeatureFlag(request, t.id, ONLINE_BOOKING_FLAG, true);
    }
    tokenA = await mtLoginToken(request, world.tenantA);
    tokenB = await mtLoginToken(request, world.tenantB);
    await resetBookingSettings(request, tokenA);
    await resetBookingSettings(request, tokenB);
    slugA = uniqueSlug("mt-cfg-a");
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, tokenA);
    await resetBookingSettings(request, tokenB);
    for (const t of [world.tenantA, world.tenantB]) {
      await putBookingCatalogApi(request, t === world.tenantA ? tokenA : tokenB, { serviceIds: [], professionals: [] });
      await setTenantFeatureFlag(request, t.id, ONLINE_BOOKING_FLAG, true);
    }
    await setBookingFlagGlobally(request, false);
  });

  test("una dirección es única en toda la plataforma, sin importar mayúsculas", async ({ request }) => {
    // The address belongs to the platform: only the Platform Admin sets it, for each salon.
    const platform = await loginPlatformAdminApi(request);
    expect((await putBookingAddressApi(request, platform, world.tenantA.id, slugA)).ok()).toBeTruthy();

    const taken = await putBookingAddressApi(request, platform, world.tenantB.id, slugA.toUpperCase());
    expect(taken.status()).toBe(409);
    expect(await taken.text()).toContain("BOOKING_SLUG_TAKEN");
    expect((await settings(request, tokenB)).slug).toBeNull(); // B got nothing

    // A can have its own address saved again, and B can be given another.
    expect((await putBookingAddressApi(request, platform, world.tenantA.id, slugA)).ok()).toBeTruthy();
    expect((await putBookingAddressApi(request, platform, world.tenantB.id, uniqueSlug("mt-cfg-b"))).ok()).toBeTruthy();
  });

  test("cada salón lee y cambia solo sus propias reglas y su propio enlace", async ({ request }) => {
    await putBookingSettingsApi(request, tokenA, { minNoticeHours: 5, welcomeMessage: "Hola desde A" });
    await putBookingSettingsApi(request, tokenB, { minNoticeHours: 9, welcomeMessage: "Hola desde B" });

    const a = await settings(request, tokenA);
    const b = await settings(request, tokenB);
    expect([a.minNoticeHours, a.welcomeMessage]).toEqual([5, "Hola desde A"]);
    expect([b.minNoticeHours, b.welcomeMessage]).toEqual([9, "Hola desde B"]);
    expect(a.publicUrl).toContain(`/r/${slugA}`);
    expect(b.publicUrl).not.toContain(slugA);
  });

  test("un salón no puede volver reservable un servicio o una profesional de otro", async ({ request }) => {
    const serviceOfA = world.tenantA.catalog.serviceIds[0];
    const professionalOfA = world.tenantA.professionalIds[0];

    const service = await putBookingCatalogApi(request, tokenB, { serviceIds: [serviceOfA], professionals: [] });
    expect(service.status()).toBe(400);
    expect(await service.text()).toContain("BOOKING_SERVICE_INVALID");

    const professional = await putBookingCatalogApi(request, tokenB, {
      serviceIds: [],
      professionals: [{ id: professionalOfA, bookable: true, serviceIds: [] }],
    });
    expect(professional.status()).toBe(404);
    expect(await professional.text()).toContain("PROFESSIONAL_NOT_FOUND");

    // A's own catalog is untouched, and B's lists only B's things.
    const catalogB = (await (await getBookingCatalogApi(request, tokenB)).json()) as BookingCatalogApi;
    expect(catalogB.services.map((s) => s.id)).not.toContain(serviceOfA);
    expect(catalogB.professionals.map((p) => p.id)).not.toContain(professionalOfA);
  });

  test("el flag de reservas es de cada salón", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantB.id, ONLINE_BOOKING_FLAG, false);

    const refused = await getBookingSettingsApi(request, tokenB);
    expect(refused.status()).toBe(403);
    expect(await refused.text()).toContain("ONLINE_BOOKING_DISABLED");
    expect((await getBookingSettingsApi(request, tokenA)).ok()).toBeTruthy();

    await setTenantFeatureFlag(request, world.tenantB.id, ONLINE_BOOKING_FLAG, true);
    expect((await getBookingSettingsApi(request, tokenB)).ok()).toBeTruthy();
  });
});
