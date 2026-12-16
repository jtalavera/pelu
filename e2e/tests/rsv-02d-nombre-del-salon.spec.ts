import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPutJson,
  authHeaders,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  getPublicBooking,
  getShareApi,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
  type BookingShareApi,
} from "../fixtures/booking";

/**
 * RSV-02d · El nombre del salón es el de fantasía.
 *
 * Donde el salón se muestra (encabezado de la app, reservas online, textos para compartir,
 * mensajes y recordatorios) se usa el «Nombre de fantasía» de Ajustes del negocio, no la razón
 * social. Sin nombre de fantasía se usa la razón social. Los documentos fiscales (SIFEN) siguen
 * con la razón social.
 */
const TENANT_ID = 1;
const SUFFIX = String(Date.now()).slice(-7);
const LEGAL_NAME = `Razon Social ${SUFFIX} S.A.`;
const FANTASY_NAME = `Fantasia ${SUFFIX}`;

test.describe.configure({ mode: "serial" });

test.describe("RSV-02d · El nombre del salón es el de fantasía", () => {
  let token: string;
  let slug: string;

  async function putProfile(request: APIRequestContext, fantasyName: string | null) {
    await apiPutJson(request, token, "/api/business-profile", {
      businessName: LEGAL_NAME,
      ruc: null,
      address: null,
      phone: null,
      contactEmail: null,
      logoDataUrl: null,
      taxpayerType: null,
      economicActivityCode: null,
      economicActivityDescription: null,
      sifenDepartmentCode: null,
      sifenDepartmentName: null,
      sifenCityCode: null,
      sifenCityName: null,
      sifenFantasyName: fantasyName,
      kudeFooterMessage: null,
    });
  }

  const publicName = async (request: APIRequestContext) =>
    ((await (await getPublicBooking(request, slug)).json()) as { businessName?: string }).businessName;

  const share = async (request: APIRequestContext) => {
    const res = await getShareApi(request, token);
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as BookingShareApi;
  };

  const me = async (request: APIRequestContext) =>
    (await (await request.get(`${API_BASE}/api/me`, { headers: authHeaders(token) })).json()) as { tenantName: string | null };

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    // The page only opens with something bookable.
    const salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    slug = uniqueSlug("nom");
    const res = await putBookingSettingsApi(request, token, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      maxFutureAppointments: 20,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
    await ensureValidSifenIssuerProfile(request, token); // fantasy name back to none
  });

  test("con nombre de fantasía: la página pública y los textos para compartir lo usan, no la razón social", async ({ request }) => {
    await putProfile(request, FANTASY_NAME);

    expect(await publicName(request)).toBe(FANTASY_NAME);
    const s = await share(request);
    expect(s.salonName).toBe(FANTASY_NAME);
    expect(s.instagramText).toContain(FANTASY_NAME);
    expect(s.whatsappText).toContain(FANTASY_NAME);
    expect(s.instagramText).not.toContain(LEGAL_NAME);
    expect(s.whatsappText).not.toContain(LEGAL_NAME);
  });

  test("con nombre de fantasía: /api/me y el encabezado de la app muestran ese nombre", async ({ page, request }) => {
    await putProfile(request, FANTASY_NAME);
    expect((await me(request)).tenantName).toBe(FANTASY_NAME);

    await loginAsDemo(page);
    const header = page.getByText(FANTASY_NAME, { exact: true }).first();
    await expect(header).toBeVisible();
    await expect(page.getByText(LEGAL_NAME)).toHaveCount(0);
  });

  test("con nombre de fantasía: la pantalla pública de reservas lleva ese nombre", async ({ page, request }) => {
    await putProfile(request, FANTASY_NAME);
    await page.goto(`/r/${slug}`);
    await expect(page).toHaveTitle(FANTASY_NAME);
  });

  test("sin nombre de fantasía (o en blanco) se usa la razón social", async ({ request }) => {
    await putProfile(request, null);
    expect(await publicName(request)).toBe(LEGAL_NAME);
    expect((await share(request)).salonName).toBe(LEGAL_NAME);

    await putProfile(request, "   ");
    expect(await publicName(request)).toBe(LEGAL_NAME);
    expect((await me(request)).tenantName).toBe(LEGAL_NAME);
  });
});
