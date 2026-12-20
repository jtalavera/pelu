import { expect, test } from "@playwright/test";

import { loginAsDemo } from "../fixtures/auth";

// HU-105 · Una sesión vencida lleva al login (no al error genérico)
//
//  1  llamada 401 + /api/me 401 → se cierra la sesión y se va al login con «Your session expired»
//  2  llamada 401 pero /api/me bien → la pantalla queda y muestra el error de siempre
//  3  un 500 se muestra como error de la pantalla y la sesión sigue
//  (4 renovar al volver a la pestaña: misma ruta de código que `focus`; ver la historia)

const APPOINTMENTS = "**/api/appointments?*";

test.describe("HU-105 · Sesión vencida", () => {
  test("AC1 · con la sesión muerta, pasar de semana en la Agenda lleva al login con el aviso", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/calendar?view=week");
    await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();

    await page.route(APPOINTMENTS, (route) => route.fulfill({ status: 401, body: "" }));
    await page.route("**/api/me", (route) => route.fulfill({ status: 401, body: "" }));
    await page.getByRole("button", { name: "Next week" }).click();

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText("Your session expired. Please sign in again.")).toBeVisible();
    // The error of a screen that does not know what happened is not the answer.
    await expect(page.getByText("An unexpected error occurred")).toHaveCount(0);
  });

  test("AC2 · un 401 solo de esa llamada no cierra la sesión", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/calendar?view=week");
    await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();

    await page.route(APPOINTMENTS, (route) => route.fulfill({ status: 401, body: "" }));
    await page.getByRole("button", { name: "Next week" }).click();

    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page).toHaveURL(/\/app\/calendar/);
  });

  test("AC3 · un error del servidor se muestra en la pantalla y la sesión sigue", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/calendar?view=week");
    await expect(page.getByRole("heading", { name: "Appointments" })).toBeVisible();

    await page.route(APPOINTMENTS, (route) => route.fulfill({ status: 500, body: "boom" }));
    await page.getByRole("button", { name: "Next week" }).click();

    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page).toHaveURL(/\/app\/calendar/);
  });
});
