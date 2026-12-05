import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  apiPutJson,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  createClosureApi,
  deleteClosureApi,
  getPublicDay,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniqueSlug,
} from "../fixtures/booking";

// HU-RSV-03 y HU-RSV-04 · La pantalla pública `/r/:slug` (A3b). El API está en `rsv-a3a-…`.
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el navegador corre en inglés; el español se prueba con el selector de idioma):
// RSV-03
//  1 ruta pública ......... `/r/:slug` abre sin sesión y no redirige al login
//  2 marca ................ nombre del salón, logo y skin (A3c) y selector es/en
//  3 servicios ............ agrupados por categoría, con duración y precio del catálogo (A3c)
//  4 profesional .......... las que hacen ese servicio, con su foto o sus iniciales (A3c), y «Cualquiera» si el salón lo permite
//  5 sin datos sensibles .. dirección y teléfono solo si el salón los muestra
//  6 estados neutros ...... ya cubierto en `rsv-a0-pagina-publica.spec.ts`
//  7 cliente HTTP propio .. los pedidos a `/api/public/booking` no llevan `Authorization` ni cookies, aunque haya sesión
//  8 mobile first ......... sin scroll horizontal a 360 px recorriendo todos los pasos; tema claro y oscuro
// RSV-04
//  1/2 días y horarios .... la tira de días con su cantidad y los horarios del día, los mismos que da el API
//  3 lo antes posible ..... preselecciona el primer horario
//  4 «Cualquiera» ......... se ve el nombre de la profesional asignada antes de confirmar
//  5 sin horarios ......... mensaje con el teléfono del salón y botón al siguiente día con disponibilidad
//  7 zona horaria ......... los horarios se muestran en la hora local del salón, como los devuelve el API

test.describe.configure({ mode: "serial" });

// A 1x1 PNG, for the logo and a professional's photo.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const TENANT_ID = 1;

test.describe("HU-RSV-03/04 · Pantalla pública de reservas", () => {
  let token: string;
  let salon: SeededSalon;
  let other: SeededSalon; // second category and service, same professional pool
  let slug: string;
  let tomorrow: string;
  let pricedId: number;
  let photoProfessionalId: number;

  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  async function openPage(page: Page) {
    await page.goto(`/r/${slug}`);
    await expect(page.getByTestId("public-booking-open")).toBeVisible();
  }

  async function choose(page: Page, serviceId: number, professional: number | "any") {
    await page.getByTestId(`public-booking-service-${serviceId}`).click();
    await page.getByTestId(`public-booking-professional-${professional}`).click();
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);

    salon = await seedCategoryServiceProfessional(request, token);
    other = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    await putProfessionalSchedules(request, token, other.professionalId, workingWeek());
    await ensureValidSifenIssuerProfile(request, token);
    const priced = await apiPostJson<{ id: number }>(request, token, "/api/services", {
      name: `E2E Con precio ${Date.now()}`,
      categoryId: salon.categoryId,
      priceMinor: 987654,
      durationMinutes: 45,
    });

    pricedId = priced.id;
    // A professional with a photo, offered only for the priced service (the others keep their pool).
    const photoPro = await apiPostJson<{ id: number }>(request, token, "/api/professionals", {
      fullName: `E2E Con foto ${Date.now()}`,
      phone: null,
      email: null,
      photoDataUrl: PNG,
    });
    photoProfessionalId = photoPro.id;
    await putProfessionalSchedules(request, token, photoProfessionalId, workingWeek());

    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId, other.serviceId, priced.id],
      professionals: [
        { id: photoProfessionalId, bookable: true, serviceIds: [priced.id] },
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId, priced.id] },
        { id: other.professionalId, bookable: true, serviceIds: [salon.serviceId, other.serviceId] },
      ],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("ui");
    const res = await put(request, {
      slug,
      welcomeMessage: "Bienvenida E2E",
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: true,
      showAddress: false,
      showPhone: false,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    tomorrow = addDays(salonToday(), 1);
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  // ── RSV-03 ─────────────────────────────────────────────────────────────────────────────────

  test("RSV-03 AC1/2: abre sin sesión, muestra el nombre y la bienvenida, y cambia de idioma", async ({ page }) => {
    await openPage(page);
    expect(new URL(page.url()).pathname).toBe(`/r/${slug}`); // no redirect to the login
    await expect(page.getByTestId("public-booking-name")).not.toHaveText("");
    await expect(page.getByTestId("public-booking-welcome")).toHaveText("Bienvenida E2E");

    await expect(page.getByRole("heading", { name: "1. Choose the service" })).toBeVisible();
    await page.getByRole("button", { name: "Español" }).click();
    await expect(page.getByRole("heading", { name: "1. Elegí el servicio" })).toBeVisible();
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { name: "1. Choose the service" })).toBeVisible();
  });

  test("RSV-03 AC3: los servicios van agrupados por categoría y muestran su duración y su precio", async ({ page }) => {
    await openPage(page);
    const groups = page.getByTestId("public-booking-category");
    await expect(groups).toHaveCount(2);

    const text = (await page.getByTestId("public-booking-picker").innerText()).toLowerCase();
    expect(text).toContain(salon.serviceFullName.toLowerCase());
    expect(text).toContain(other.serviceFullName.toLowerCase());
    // The priced service (987654 Gs., 45 min) shows both, in guaraníes with thousands separators.
    const meta = (await page.getByTestId(`public-booking-service-meta-${pricedId}`).innerText()).toLowerCase();
    expect(meta).toContain("45 min");
    expect(meta).toMatch(/987[.,\s]?654/);
    expect(meta).toMatch(/gs\.?|₲/);
    expect(meta).not.toMatch(/commission|comisi/);

    await expect(groups.filter({ hasText: salon.serviceFullName })).toHaveCount(1);
    await expect(groups.filter({ hasText: other.serviceFullName })).toHaveCount(1);
  });

  test("RSV-03 AC2: el salón muestra su logo y viste su skin; sin logo no hay imagen", async ({ page, request }) => {
    await openPage(page);
    await expect(page.getByTestId("public-booking-logo")).toHaveCount(0);
    const info = (await (await request.get(`${API_BASE}/api/public/booking/${slug}`)).json()) as { skin: string };
    await expect(page.locator("html")).toHaveAttribute("data-skin", info.skin);

    await apiPutJson(request, token, "/api/business-profile", {
      businessName: "Peluqueria E2E SIFEN",
      ruc: "80000005-6",
      address: "Avda. Mcal. Lopez 1234",
      phone: "0981123456",
      contactEmail: "contacto@e2e-sifen.test",
      logoDataUrl: PNG,
      taxpayerType: "INDIVIDUAL",
      economicActivityCode: "96020",
      economicActivityDescription: "Peluqueria y otros tratamientos de belleza",
      sifenDepartmentCode: "12",
      sifenDepartmentName: "CENTRAL",
      sifenCityCode: "5044",
      sifenCityName: "FERNANDO DE LA MORA",
      sifenFantasyName: null,
      kudeFooterMessage: null,
    });
    try {
      await page.reload();
      const logo = page.getByTestId("public-booking-logo");
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute("src", new RegExp(`/api/public/booking/${slug}/logo$`));
      await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0); // la imagen cargó
    } finally {
      await ensureValidSifenIssuerProfile(request, token);
    }
  });

  test("RSV-03 AC4: la profesional con foto la muestra; sin foto, sus iniciales", async ({ page }) => {
    await openPage(page);
    await page.getByTestId(`public-booking-service-${pricedId}`).click();
    const photo = page.getByTestId(`public-booking-professional-photo-${photoProfessionalId}`);
    await expect(photo).toBeVisible();
    await expect(photo).toHaveAttribute("src", new RegExp(`/professionals/${photoProfessionalId}/photo$`));
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // The other one has no photo: no <img>, but her initials.
    await expect(page.getByTestId(`public-booking-professional-photo-${salon.professionalId}`)).toHaveCount(0);
    await expect(page.getByTestId(`public-booking-professional-${salon.professionalId}`)).toContainText(/\S/);
  });

  test("RSV-03 AC4: ofrece las profesionales de ese servicio y «Cualquiera» si el salón lo permite", async ({ page, request }) => {
    await openPage(page);
    await page.getByTestId(`public-booking-service-${other.serviceId}`).click();
    await expect(page.getByTestId("public-booking-professional-any")).toContainText("Anyone");
    await expect(page.getByTestId(`public-booking-professional-${other.professionalId}`)).toBeVisible();
    await expect(page.getByTestId(`public-booking-professional-${salon.professionalId}`)).toHaveCount(0);

    expect((await put(request, { allowAnyProfessional: false })).ok()).toBeTruthy();
    await page.reload();
    await page.getByTestId(`public-booking-service-${salon.serviceId}`).click();
    await expect(page.getByTestId("public-booking-professional-any")).toHaveCount(0);
    await expect(page.getByTestId(`public-booking-professional-${salon.professionalId}`)).toBeVisible();
    await expect(page.getByTestId(`public-booking-professional-${other.professionalId}`)).toBeVisible();
    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
  });

  test("RSV-03 AC4: un servicio con una sola profesional y sin «Cualquiera» no pide elegir", async ({ page, request }) => {
    expect((await put(request, { allowAnyProfessional: false })).ok()).toBeTruthy();
    await openPage(page);
    await page.getByTestId(`public-booking-service-${other.serviceId}`).click();
    await expect(page.getByTestId(`public-booking-day-${tomorrow}`)).toBeVisible();
    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
  });

  test("RSV-03 AC5: la dirección y el teléfono aparecen solo si el salón los muestra", async ({ page, request }) => {
    await openPage(page);
    await expect(page.getByTestId("public-booking-address")).toHaveCount(0);
    await expect(page.getByTestId("public-booking-phone")).toHaveCount(0);

    expect((await put(request, { showAddress: true, showPhone: true })).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId("public-booking-address")).toContainText("Avda. Mcal. Lopez 1234");
    await expect(page.getByTestId("public-booking-phone")).toContainText("0981123456");
    expect((await put(request, { showAddress: false, showPhone: false })).ok()).toBeTruthy();
  });

  test("RSV-03 AC7: los pedidos públicos no llevan credenciales ni cookies, aunque haya sesión en el navegador", async ({
    page,
  }) => {
    await page.addInitScript((t) => window.localStorage.setItem("accessToken", t), token);
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/")) seen.push({ url: r.url(), headers: r.headers() });
    });

    await openPage(page);
    await choose(page, salon.serviceId, salon.professionalId);
    await expect(page.getByTestId(`public-booking-day-${tomorrow}`)).toBeVisible();

    const publicCalls = seen.filter((s) => s.url.includes("/api/public/booking"));
    expect(publicCalls.length).toBeGreaterThanOrEqual(2); // catalog + availability
    for (const call of publicCalls) {
      expect(call.headers["authorization"], call.url).toBeUndefined();
      expect(call.headers["cookie"], call.url).toBeUndefined();
    }
    // (The app-wide tour provider may call `/api/me/tour-state` when a session exists; that is not this page's client.)
  });

  // ── RSV-04 ─────────────────────────────────────────────────────────────────────────────────

  test("RSV-04 AC1/2/7: la tira de días muestra cuántos horarios hay y el día muestra los mismos horarios que el API, en hora local", async ({
    page,
    request,
  }) => {
    await openPage(page);
    await choose(page, salon.serviceId, salon.professionalId);

    const dayButton = page.getByTestId(`public-booking-day-${tomorrow}`);
    await expect(dayButton).toContainText("15 times"); // 09:00–17:00, service of 60 min, step 30
    await dayButton.click();

    const api = await getPublicDay(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      date: tomorrow,
    });
    const expected = ((await api.json()) as { slots: Array<{ time: string }> }).slots.map((s) => s.time);
    expect(expected[0]).toBe("09:00");
    for (const time of expected) {
      await expect(page.getByTestId(`public-booking-slot-${time}`)).toBeVisible();
    }
    await expect(page.locator('[data-testid^="public-booking-slot-"]')).toHaveCount(expected.length);
  });

  test("RSV-04 AC3: «Lo antes posible» preselecciona el primer horario", async ({ page, request }) => {
    await openPage(page);
    await choose(page, salon.serviceId, salon.professionalId);
    await page.getByTestId("public-booking-earliest").click();

    await expect(page.getByTestId("public-booking-summary")).toBeVisible();
    const first = await (
      await getPublicDay(request, slug, {
        serviceId: salon.serviceId,
        professionalId: salon.professionalId,
        date: salonToday(),
      })
    ).json();
    // The earliest slot is the first free time of the whole window (today's if any is left, else tomorrow's).
    const summary = await page.getByTestId("public-booking-summary-when").innerText();
    const firstSlot = (first as { slots: Array<{ time: string }> }).slots[0];
    expect(summary).toContain(firstSlot ? firstSlot.time : "09:00");
  });

  test("RSV-04 AC4: con «Cualquiera» se ve el nombre de la profesional asignada antes de confirmar", async ({ page }) => {
    await openPage(page);
    await choose(page, salon.serviceId, "any");
    await page.getByTestId(`public-booking-day-${tomorrow}`).click();
    await page.getByTestId("public-booking-slot-09:00").click();

    await expect(page.getByTestId("public-booking-summary-professional")).toContainText("will take care of you");
    const who = await page.getByTestId("public-booking-summary-professional").innerText();
    const names = [salon.professionalFullName, other.professionalFullName].map((n) => n.toLowerCase());
    expect(names.some((n) => who.toLowerCase().includes(n))).toBe(true);
  });

  test("RSV-04 AC5: si el día se llena mientras se mira, avisa con el teléfono del salón y ofrece el siguiente día", async ({
    page,
    request,
  }) => {
    expect((await put(request, { showPhone: true })).ok()).toBeTruthy();
    await openPage(page);
    await choose(page, salon.serviceId, salon.professionalId);
    await expect(page.getByTestId(`public-booking-day-${tomorrow}`)).toBeEnabled();

    // The day closes after the page loaded it: the salon is shut tomorrow.
    const closure = await createClosureApi(request, token, { allDay: true, startDate: tomorrow, endDate: tomorrow, reason: "OTHER" });
    try {
      await page.getByTestId(`public-booking-day-${tomorrow}`).click();
      await expect(page.getByTestId("public-booking-no-slots")).toContainText("No free times left that day");
      await expect(page.getByTestId("public-booking-phone-hint")).toContainText("0981123456");

      await page.getByTestId("public-booking-next-day").click();
      await expect(page.getByTestId("public-booking-slot-09:00")).toBeVisible();
    } finally {
      await deleteClosureApi(request, token, closure.id);
      await put(request, { showPhone: false });
    }
  });

  test("RSV-04 AC5: sin ningún horario en el horizonte lo dice, con el teléfono si el salón lo muestra", async ({ page, request }) => {
    expect((await put(request, { showPhone: true, minNoticeHours: 168, horizonDays: 3 })).ok()).toBeTruthy();
    try {
      await openPage(page);
      await choose(page, salon.serviceId, salon.professionalId);
      const none = page.getByTestId("public-booking-no-availability");
      await expect(none).toContainText("no times available");
      await expect(none).toContainText("0981123456");
      await expect(page.getByTestId("public-booking-earliest")).toHaveCount(0);
    } finally {
      await put(request, { showPhone: false, minNoticeHours: 0, horizonDays: 30 });
    }
  });

  test("RSV-04 AC1: «Ver más días» agrega la ventana siguiente dentro del horizonte", async ({ page }) => {
    await openPage(page);
    await choose(page, salon.serviceId, salon.professionalId);
    await expect(page.getByTestId(`public-booking-day-${tomorrow}`)).toBeVisible();
    const farDay = addDays(salonToday(), 16);
    await expect(page.getByTestId(`public-booking-day-${farDay}`)).toHaveCount(0);
    await page.getByTestId("public-booking-more-days").click();
    await expect(page.getByTestId(`public-booking-day-${farDay}`)).toBeVisible();
  });

  // ── RSV-03 AC8 ─────────────────────────────────────────────────────────────────────────────

  test("RSV-03 AC8: en un celular no hay scroll horizontal en ningún paso, con tema claro y oscuro", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    await openPage(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await choose(page, salon.serviceId, "any");
    await page.getByTestId(`public-booking-day-${tomorrow}`).click();
    await page.getByTestId("public-booking-slot-09:00").click();
    await expect(page.getByTestId("public-booking-summary")).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);

    // The touch targets of the choices are at least 44 px tall.
    const box = await page.getByTestId("public-booking-slot-09:00").boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
});
