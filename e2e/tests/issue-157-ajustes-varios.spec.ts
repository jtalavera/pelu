import { rucFor } from "../fixtures/ruc";
import { expect, test } from "@playwright/test";
import { loginAsDemoApi, seedCategoryServiceProfessional, seedClient } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { goToCatalog } from "../fixtures/catalog";
import { ensureCashSessionOpen, goToBillingHome, withThousands } from "../fixtures/billing";

test.describe("Issue #157 · Ajustes varios", () => {
  test("AC1 · el mensaje de éxito de edición se muestra una sola vez en la lista tras cerrar el formulario", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const seed = await seedCategoryServiceProfessional(request, token);

    await loginAsDemo(page);
    await goToCatalog(page, "services");
    await page.locator("#services-list-filter").fill(seed.serviceFullName);
    const card = page.getByTestId(`svc-row-${seed.serviceId}`);
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.click();
    const dlg = page.getByRole("dialog", { name: "Edit service" });
    await dlg.getByRole("button", { name: "Save" }).click();

    // Catalog redesign: the form closes on save and one passing notice confirms it on the list.
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toHaveCount(1, {
      timeout: 10_000,
    });
    await expect(dlg).toHaveCount(0);
  });

  test("AC2 · el formulario de edición de cliente no tiene un botón de cerrar propio; la ventana se cierra con su ×", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const client = await seedClient(request, token, `E2E157 Client ${Date.now()}`);

    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}`);
    await expect(page.getByTestId("client-detail-close")).toHaveCount(0);
    // HU-137: el detalle es una ventana; ya no hay «Back to clients», la × de la ventana es el camino de vuelta.
    await expect(page.getByRole("button", { name: "Back to clients" })).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/app\/clients$/);
  });

  test("AC3 · vaciar el buscador de cliente vuelve a 'Sin nombre' (vacía Nombre/Número); volver a elegirlo los restaura", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const ruc = rucFor(`800${Date.now()}`);
    const client = await seedClient(request, token, `E2E157 Billing ${Date.now()}`, undefined, ruc);

    await loginAsDemo(page);
    await ensureCashSessionOpen(page);
    await goToBillingHome(page);
    await page.getByRole("button", { name: "New Invoice" }).click();
    await page.getByLabel("Search or select client").fill(client.fullName.slice(0, 12));
    await page.getByRole("button", { name: client.fullName }).click();

    const nameInput = page.locator("#client-display-name");
    const numberInput = page.locator("#client-identity-document-number");
    const typeSelect = page.locator("#client-identity-document-type");

    await expect(nameInput).toHaveValue(client.fullName);
    await expect(numberInput).toHaveValue(withThousands(ruc));
    await expect(typeSelect).toHaveValue("RUC");

    // Redesign: instead of the "Unnamed invoice" checkbox, clearing the client search goes back to
    // the "No name" default (the identification fields are emptied and hidden)...
    await page.locator("#billing-client-search").fill("");
    await expect(page.getByTestId("billing-client-default")).toBeVisible();
    await expect(nameInput).toHaveCount(0);
    await expect(numberInput).toHaveCount(0);

    // ...and picking the client again restores them.
    await page.locator("#billing-client-search").fill(client.fullName.slice(0, 12));
    await page.getByRole("button", { name: client.fullName }).click();
    await expect(nameInput).toHaveValue(client.fullName);
    await expect(numberInput).toHaveValue(withThousands(ruc));
    await expect(typeSelect).toHaveValue("RUC");
  });
});
