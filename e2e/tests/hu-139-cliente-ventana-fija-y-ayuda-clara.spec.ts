import { expect, test, type Page } from "@playwright/test";
import { loginAsDemoApi, seedClient } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-139 · La ventana del cliente mantiene su tamaño y su ayuda se entiende
 * (requirements/user_stories/HU-139-cliente-ventana-fija-y-ayuda-clara.md).
 */
test.describe.configure({ mode: "serial" });

const TABS = ["Details", "Appointments", "Invoices", "Technical sheet", "✦ History"];

async function openClientWindow(page: Page, request: Parameters<typeof loginAsDemoApi>[0]) {
  const token = await loginAsDemoApi(request);
  const name = `E2E139 ${Date.now()}`;
  const c = await seedClient(request, token, name, `098${String(Date.now()).slice(-7)}`);
  await loginAsDemo(page);
  await page.goto(`/app/clients/${c.id}`);
  const dialog = page.getByRole("dialog", { name: new RegExp(name, "i") });
  await expect(dialog).toBeVisible({ timeout: 25_000 });
  await expect(dialog.getByTestId("client-active-switch")).toBeAttached();
  return dialog;
}

async function heightOf(page: Page, dialog: ReturnType<Page["getByRole"]>) {
  await page.waitForTimeout(400); // that tab's content has finished loading
  const box = await dialog.boundingBox();
  return Math.round(box!.height);
}

test("AC1 · la ventana mide lo mismo en las cinco pestañas y los botones quedan fijos en «Datos»", async ({ page, request }) => {
  const dialog = await openClientWindow(page, request);
  const heights: number[] = [];
  for (const tab of TABS) {
    await dialog.getByRole("tab", { name: tab, exact: true }).click();
    heights.push(await heightOf(page, dialog));
  }
  expect(new Set(heights).size, `alturas por pestaña: ${heights.join(", ")}`).toBe(1);

  await dialog.getByRole("tab", { name: "Details", exact: true }).click();
  const save = dialog.getByTestId("client-edit-save");
  await expect(save).toBeVisible();
  const winBox = (await dialog.boundingBox())!;
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(winBox.y + winBox.height);
});

test("AC2 · en el celular la ventana entra en la pantalla, sin scroll de lado, y mide lo mismo en cada pestaña", async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const dialog = await openClientWindow(page, request);
  const heights: number[] = [];
  for (const tab of TABS) {
    await dialog.getByRole("tab", { name: tab, exact: true }).click();
    heights.push(await heightOf(page, dialog));
  }
  expect(new Set(heights).size, `alturas por pestaña: ${heights.join(", ")}`).toBe(1);
  expect(heights[0]).toBeLessThanOrEqual(700);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
});

test("AC3 · el botón del recorrido es un botón con borde, el «?» y el texto «Tour», y inicia el recorrido", async ({ page, request }) => {
  const dialog = await openClientWindow(page, request);
  const tour = dialog.getByTestId("client-window-tour");
  await expect(tour).toContainText("Tour");
  await expect(tour).toContainText("?");
  expect(await tour.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe("0px");
  await tour.click();
  await expect(page.getByRole("button", { name: /Next \(1 of/ })).toBeVisible();
});
