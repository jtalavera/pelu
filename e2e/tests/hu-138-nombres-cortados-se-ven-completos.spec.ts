import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiPostJson, loginAsDemoApi } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-138 · Los nombres cortados con «…» se ven completos al apuntarlos
 * (requirements/user_stories/HU-138-nombres-cortados-se-ven-completos.md).
 * Desde HU-141 el texto completo sale en una burbuja de la app (no en el tooltip del navegador).
 *
 * El elemento que se corta de verdad es la etiqueta de la profesional elegida en la agenda (`max-w-40` + `truncate`).
 */
test.describe.configure({ mode: "serial" });

async function newProfessional(request: APIRequestContext, name: string) {
  const token = await loginAsDemoApi(request);
  const prof = await apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
    fullName: name,
    phone: null,
    email: null,
    photoDataUrl: null,
  });
  return prof.fullName; // se guarda en MAYÚSCULAS
}

const bubble = (page: Page) => page.getByTestId("text-cut-tooltip");

async function pickProfessional(page: Page, fullName: string) {
  await page.goto("/app/calendar");
  const panel = page.getByTestId("calendar-prof-panel");
  if (!(await panel.isVisible())) await page.getByTestId("calendar-prof-trigger").click();
  await panel.getByRole("button", { name: fullName, exact: true }).click();
  await expect(page.getByTestId("calendar-prof-pill")).toContainText(fullName.slice(0, 12));
}

test("AC1 · un nombre cortado con «…» muestra el texto completo al apuntarlo", async ({ page, request }) => {
  const long = `E2E138 Profesional con un nombre larguísimo ${Date.now()}`;
  const stored = await newProfessional(request, long);
  await loginAsDemo(page);
  await pickProfessional(page, stored);

  const pill = page.getByTestId("calendar-prof-pill");
  // De verdad está cortado: no entra en su caja.
  expect(await pill.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(bubble(page)).toHaveCount(0);

  await pill.hover();
  await expect(bubble(page)).toContainText(stored);
});

test("AC2 y AC3 · si el nombre entra no hay aviso; al cambiar de profesional el aviso sigue lo que se ve", async ({ page, request }) => {
  const short = await newProfessional(request, `E2E138 ${String(Date.now()).slice(-5)}`);
  const long = await newProfessional(request, `E2E138 Otra profesional con nombre larguísimo ${Date.now()}`);
  await loginAsDemo(page);

  await pickProfessional(page, short);
  const pill = page.getByTestId("calendar-prof-pill");
  expect(await pill.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
  await pill.hover();
  await page.waitForTimeout(400);
  await expect(bubble(page)).toHaveCount(0);

  await pickProfessional(page, long);
  await page.getByTestId("calendar-prof-pill").hover();
  await expect(bubble(page)).toContainText(long);
});

test("AC4 · un aviso escrito a mano se conserva", async ({ page, request }) => {
  const stored = await newProfessional(request, `E2E138 Con aviso propio y nombre larguísimo ${Date.now()}`);
  await loginAsDemo(page);
  await pickProfessional(page, stored);
  const pill = page.getByTestId("calendar-prof-pill");
  await pill.evaluate((el) => el.setAttribute("title", "Aviso propio"));
  await pill.hover();
  await page.waitForTimeout(400);
  await expect(bubble(page)).toHaveCount(0);
  await expect(pill).toHaveAttribute("title", "Aviso propio");
});
