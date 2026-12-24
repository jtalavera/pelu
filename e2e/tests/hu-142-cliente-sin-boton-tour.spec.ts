import { expect, test, type Page } from "@playwright/test";
import { loginAsDemoApi, seedClient } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-142 · La ventana del cliente sin el botón «?» / «Tour»
 * (requirements/user_stories/HU-142-cliente-sin-boton-tour.md).
 */
test.describe.configure({ mode: "serial" });

async function openClientWindow(page: Page, request: Parameters<typeof loginAsDemoApi>[0], opts: { freshTour?: boolean } = {}) {
  const token = await loginAsDemoApi(request);
  const name = `E2E142 ${Date.now()}`;
  const c = await seedClient(request, token, name, `098${String(Date.now()).slice(-7)}`);
  await loginAsDemo(page);
  // El fixture marca todos los recorridos como vistos; acá se puede desmarcar el de la ficha.
  if (opts.freshTour) await page.addInitScript(() => localStorage.removeItem("femme.tour.seen.client-detail"));
  await page.goto(`/app/clients/${c.id}`);
  const dialog = page.getByRole("dialog", { name: new RegExp(name, "i") });
  await expect(dialog).toBeVisible({ timeout: 25_000 });
  await expect(dialog.getByTestId("client-active-switch")).toBeAttached();
  return dialog;
}

test("AC1 · la ventana del cliente no muestra el botón «?» ni «Tour»", async ({ page, request }) => {
  const dialog = await openClientWindow(page, request);
  await expect(dialog.getByTestId("client-window-tour")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /tour|guided/i })).toHaveCount(0);
  await expect(dialog.getByText("Tour", { exact: true })).toHaveCount(0);
});

test("AC2 · «Activo» queda en la misma línea que las visitas, y la ventana sigue con su tamaño fijo", async ({ page, request }) => {
  const dialog = await openClientWindow(page, request);
  const facts = (await dialog.getByTestId("client-header-facts").boundingBox())!;
  const sw = (await dialog.getByTestId("client-active-switch").boundingBox())!;
  const swCenter = sw.y + sw.height / 2;
  expect(swCenter).toBeGreaterThanOrEqual(facts.y - 30);
  expect(swCenter).toBeLessThanOrEqual(facts.y + facts.height + 30);
  // Está a la derecha de las visitas, no debajo.
  expect(sw.x).toBeGreaterThan(facts.x + facts.width - 1);

  // Las cinco pestañas siguen midiendo lo mismo (HU-139).
  const heights = new Set<number>();
  for (const name of ["Details", "Appointments", "Invoices", "Technical sheet", "✦ History"]) {
    await dialog.getByRole("tab", { name, exact: true }).click();
    await page.waitForTimeout(300);
    heights.add(Math.round((await dialog.boundingBox())!.height));
  }
  expect(heights.size).toBe(1);
});

test("AC2 · en el celular la ventana entra en la pantalla, sin scroll de lado", async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const dialog = await openClientWindow(page, request);
  await expect(dialog.getByTestId("client-active-label")).toBeInViewport();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
});

test("AC3 · el recorrido arranca solo la primera vez y al saltarlo queda como visto", async ({ page, request }) => {
  await openClientWindow(page, request, { freshTour: true });
  await expect(page.getByRole("button", { name: /Next \(1 of/ })).toBeVisible({ timeout: 10_000 });
  // Al saltarlo queda como visto (esa marca es la que evita que vuelva a arrancar).
  await page.getByRole("button", { name: /skip/i }).first().click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("femme.tour.seen.client-detail"))).toBe("true");
});
