import { expect, test, type Page } from "@playwright/test";

import {
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
} from "../fixtures/booking";
import { openBookingTab } from "../fixtures/ui";

// HU-98 · «Compartir»: botón «Copiar» compacto
//
//  1  una sola línea en pantalla ancha
//  2  compacto y parejo en todas las filas
//  3  sigue copiando el enlace de la fila y avisa «Copied!»
//  4  celular: ocupa el ancho de la fila, sin scroll horizontal

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const ORIGINS = ["instagram", "whatsapp", "local", "google", "facebook", "tiktok"];

test.describe("HU-98 · Compartir: botón «Copiar» compacto", () => {
  let token: string;
  let salon: SeededSalon;

  async function openShare(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking");
    await openBookingTab(page, "share");
    await expect(page.getByTestId("booking-share")).toBeVisible({ timeout: 15_000 });
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    const res = await putBookingSettingsApi(request, token, {
      slug: uniqueSlug("cpy"),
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
  });

  test("AC1 y AC2: «Copy» entra en una línea, mide poco y lo mismo en todas las filas", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await openShare(page);

    const sizes = new Set<string>();
    for (const o of ORIGINS) {
      const btn = page.getByTestId(`booking-share-link-copy-${o}`);
      await expect(btn, o).toHaveText("Copy");
      const box = (await btn.boundingBox())!;
      expect(box.width, `${o}: el botón es angosto`).toBeLessThan(120);
      expect(Math.round(box.height), `${o}: el botón mide 44 px de alto`).toBe(44);
      expect(await btn.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${o}: el texto entra completo`).toBe(true);
      sizes.add(`${Math.round(box.width)}x${Math.round(box.height)}`);
    }
    expect(sizes.size, `mismo tamaño en cada fila: ${[...sizes].join(", ")}`).toBe(1);
  });

  test("AC3: copia el enlace de la fila, avisa «Copied!» en una línea y conserva su nombre accesible", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await openShare(page);

    const btn = page.getByTestId("booking-share-link-copy-instagram");
    await expect(btn).toHaveAttribute("aria-label", /Instagram|instagram/);
    await btn.click();
    await expect(btn).toHaveText("Copied!");
    expect((await btn.boundingBox())!.height, "«Copied!» sigue en una línea").toBeLessThan(50);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip, "copia un enlace (el contenido exacto lo cubre HU-90 AC4)").toMatch(/^https?:\/\//);
  });

  test("AC4: en el celular el botón ocupa el ancho de la fila y no hay scroll horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await openShare(page);

    const box = (await page.getByTestId("booking-share-link-copy-instagram").boundingBox())!;
    expect(box.width, "«Copy» ocupa el ancho").toBeGreaterThan(200);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
