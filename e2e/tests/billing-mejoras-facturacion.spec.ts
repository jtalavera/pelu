import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiGetJson, apiPostJson } from "../fixtures/api";
import { clickIssueInvoiceAndExpectSuccess, pickServiceLine } from "../fixtures/invoice";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { goToBillingHome, goToInvoiceHistory, openMoreOptions, pickInvoiceLineProfessional } from "../fixtures/billing";

/**
 * Mejoras de la página de Facturación:
 *  1. «Emitir» con un dato faltante o con error lleva al campo (foco + scroll) y muestra el error
 *     debajo de él, en el orden del formulario.
 *  2. El cliente tiene una «Razón social» propia (distinta del nombre). Al elegirlo en un
 *     comprobante se traen razón social y RUC; editarlos en el comprobante no cambia al cliente.
 *  3. El resumen lateral muestra los datos fiscales (razón social + RUC/documento).
 *  6. Una propina cobrada en efectivo al emitir suma al efectivo esperado de la caja abierta.
 *
 * Mundo propio por test (tenant nuevo, caja abierta, comisiones deshabilitadas).
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Mejoras facturacion", { commissionsEnabled: false });
});

type ClientDto = { id: number; fullName: string; ruc: string | null; businessName: string | null };

async function createClientApi(
  request: APIRequestContext,
  fullName: string,
  ruc: string | null,
  businessName: string | null,
): Promise<ClientDto> {
  return apiPostJson<ClientDto>(request, w.adminToken, "/api/clients", {
    fullName,
    phone: null,
    email: null,
    ruc,
    identityDocumentType: ruc ? "RUC" : null,
    taxpayerType: ruc ? "PERSONA_JURIDICA" : null,
    businessName,
  });
}

async function openNewInvoice(page: Page) {
  await page.goto("/app/billing");
  await goToBillingHome(page);
  await page.getByRole("button", { name: "New Invoice" }).click();
}

async function chooseClient(page: Page, fullName: string) {
  await page.getByLabel("Search or select client").fill(fullName.slice(0, 14));
  await page.getByRole("button", { name: fullName }).click();
}

async function chooseOccasional(page: Page) {
  await page.getByLabel("Search or select client").click();
  await page.getByRole("button", { name: "Occasional client" }).click();
}

test.describe("1 · «Emitir» lleva al campo que falta o tiene error", () => {
  test("sin ítems: el botón está habilitado y lleva al buscador de ítems", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    const submit = page.getByTestId("billing-invoice-submit");
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.locator("#billing-line-svc-0")).toBeFocused();
    await expect(page.locator("#line-svc-err-0")).toBeVisible();
  });

  test("RUC inválido: foco en el número de documento con el error debajo; al corregir se va", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseOccasional(page);
    await page.locator("#client-display-name").fill("Cliente RUC malo");
    await page.locator("#client-identity-document-number").fill("12345");
    await pickServiceLine(page, w.service.name, 0);
    await page.locator("#pay-method-CASH").click();
    // Scroll away from the client step, so the jump back is real.
    await page.getByTestId("billing-step-payment").scrollIntoViewIfNeeded();
    await page.getByTestId("billing-invoice-submit").click();

    const doc = page.locator("#client-identity-document-number");
    await expect(doc).toBeFocused();
    await expect(doc).toHaveAttribute("aria-invalid", "true");
    await expect(doc).toBeInViewport();
    await expect(page.locator("#client-identity-document-number-err")).toContainText("80000005-6");
    await doc.fill("80000005-6");
    await expect(page.locator("#client-identity-document-number-err")).toHaveCount(0);
  });

  test("RUC sin nombre: foco en «Nombre o Razón social» con el error debajo", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseOccasional(page);
    await page.locator("#client-identity-document-number").fill("80000005-6");
    await pickServiceLine(page, w.service.name, 0);
    await page.locator("#pay-method-CASH").click();
    await page.getByTestId("billing-invoice-submit").click();
    await expect(page.locator("#client-display-name")).toBeFocused();
    await expect(page.locator("#client-display-name-err")).toContainText(/required when a RUC is provided/i);
  });

  test("ítem sin método de pago: foco en los métodos de pago", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await pickServiceLine(page, w.service.name, 0);
    await page.getByTestId("billing-invoice-submit").click();
    await expect(page.locator("#pay-method-CASH")).toBeFocused();
    await expect(page.locator("#pay-method-err-0")).toBeVisible();
  });

  test("tarjeta sin marca: foco en «Marca de la tarjeta»", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await pickServiceLine(page, w.service.name, 0);
    await page.locator("#pay-method-CREDIT_CARD").click();
    await page.getByTestId("billing-invoice-submit").click();
    await expect(page.locator("#pay-card-brand-0")).toBeFocused();
    await expect(page.locator("#pay-card-brand-err-0")).toBeVisible();
  });

  test("descuento global inválido dentro de «Más opciones» plegado: se despliega y toma el foco", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await pickServiceLine(page, w.service.name, 0);
    await page.locator("#pay-method-CASH").click();
    await openMoreOptions(page);
    await page.locator("#discount-type").selectOption("PERCENT");
    await page.locator("#discount-value").fill("150");
    // Fold it again: the error must not stay hidden.
    await page.getByTestId("billing-more-options").locator("summary").click();
    await expect(page.getByTestId("billing-more-options")).not.toHaveAttribute("open", "");
    await page.getByTestId("billing-invoice-submit").click();
    await expect(page.getByTestId("billing-more-options")).toHaveAttribute("open", "");
    await expect(page.locator("#discount-value")).toBeFocused();
    await expect(page.locator("#discount-value-err")).toBeVisible();
  });

  test("con varios errores va al primero del formulario (cliente antes que pago)", async ({ page }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseOccasional(page);
    await page.locator("#client-display-name").fill("Varios errores");
    await page.locator("#client-identity-document-number").fill("abc");
    await pickServiceLine(page, w.service.name, 0);
    // No payment method chosen either.
    await page.getByTestId("billing-invoice-submit").click();
    await expect(page.locator("#client-identity-document-number")).toBeFocused();
  });
});

test.describe("2 · Razón social del cliente", () => {
  test("se carga al crear el cliente y queda guardada aparte del nombre", async ({ page, request }) => {
    await loginAdminUi(page, w);
    await page.goto("/app/clients");
    await page.getByRole("button", { name: "+ New client" }).first().click();
    const dlg = page.getByRole("dialog");
    const name = `Ana Razon ${Date.now()}`;
    await dlg.getByLabel("Full name").fill(name);
    await dlg.getByTestId("client-more-toggle").click();
    await dlg.getByLabel("Document number").fill("80000005-6");
    await dlg.getByLabel("Business name").fill("Acme Sociedad Anonima");
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/clients") && r.request().method() === "POST"),
      dlg.getByRole("button", { name: "Save" }).click(),
    ]);
    expect(res.ok(), await res.text()).toBeTruthy();
    const created = (await res.json()) as ClientDto;
    const stored = await apiGetJson<ClientDto>(request, w.adminToken, `/api/clients/${created.id}`);
    expect(stored.fullName).toBe(name.toUpperCase());
    expect(stored.businessName).toBe("ACME SOCIEDAD ANONIMA");
    expect(stored.ruc).toBe("80000005-6");
  });

  test("se edita en la ficha del cliente", async ({ page, request }) => {
    const client = await createClientApi(request, `Bea Ficha ${Date.now()}`, "80000005-6", null);
    await loginAdminUi(page, w);
    await page.goto(`/app/clients/${client.id}`);
    await page.getByTestId("client-section-fiscal-toggle").click();
    await page.locator("#detail-business-name").fill("Bea Servicios SRL");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => (await apiGetJson<ClientDto>(request, w.adminToken, `/api/clients/${client.id}`)).businessName)
      .toBe("BEA SERVICIOS SRL");
  });

  test("al elegir el cliente se traen razón social y RUC; editarlos en el comprobante no cambia al cliente", async ({
    page,
    request,
  }) => {
    const client = await createClientApi(request, `Carla Fiscal ${Date.now()}`, "80000005-6", "Carla Empresa SA");
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseClient(page, client.fullName);

    await expect(page.locator("#client-display-name")).toHaveValue("CARLA EMPRESA SA");
    await expect(page.locator("#client-identity-document-number")).toHaveValue("80.000.005-6");

    // Edited only for this comprobante.
    await page.locator("#client-display-name").fill("Otra Razon SRL");
    await page.locator("#client-identity-document-number").fill("80000006-4");
    await pickServiceLine(page, w.service.name, 0);
    const inv = await clickIssueInvoiceAndExpectSuccess(page);

    const issued = await apiGetJson<{ clientDisplayName: string; clientRucOverride: string | null }>(
      request,
      w.adminToken,
      `/api/invoices/${inv.id}`,
    );
    expect(issued.clientDisplayName).toBe("Otra Razon SRL");
    expect(issued.clientRucOverride).toBe("80000006-4");

    const after = await apiGetJson<ClientDto>(request, w.adminToken, `/api/clients/${client.id}`);
    expect(after.businessName).toBe("CARLA EMPRESA SA");
    expect(after.ruc).toBe("80000005-6");
    expect(after.fullName).toBe(client.fullName);
  });

  test("un cliente sin razón social se factura a su nombre", async ({ page, request }) => {
    const client = await createClientApi(request, `Dora Sin Razon ${Date.now()}`, "80000005-6", null);
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseClient(page, client.fullName);
    await expect(page.locator("#client-display-name")).toHaveValue(client.fullName);
  });
});

test.describe("3 · Resumen con los datos fiscales", () => {
  test("el resumen muestra razón social y RUC y sigue lo que se edita", async ({ page, request }) => {
    const client = await createClientApi(request, `Eva Resumen ${Date.now()}`, "80000005-6", "Eva Holding SA");
    await loginAdminUi(page, w);
    await openNewInvoice(page);

    const summary = page.getByRole("complementary", { name: "Summary" });
    // Anonymous invoice by default.
    await expect(summary.getByTestId("billing-summary-business-name")).toHaveText("No name");
    await expect(summary.getByTestId("billing-summary-document")).toHaveText("—");

    await chooseClient(page, client.fullName);
    await expect(summary.getByTestId("billing-summary-business-name")).toHaveText("EVA HOLDING SA");
    await expect(summary.getByTestId("billing-summary-document")).toHaveText("80.000.005-6");
    await expect(summary).toContainText("RUC / Document");

    await page.locator("#client-display-name").fill("Eva Editada");
    await expect(summary.getByTestId("billing-summary-business-name")).toHaveText("Eva Editada");

    // Another document type is named in the summary.
    await page.locator("#client-identity-document-type").selectOption("CEDULA_PARAGUAYA");
    await page.locator("#client-identity-document-number").fill("4123456");
    await expect(summary.getByTestId("billing-summary-document")).toHaveText("4.123.456");
    await expect(summary.getByTestId("billing-summary-fiscal")).toContainText(/Paraguayan ID|Cédula/i);
  });
});

test.describe("6 · Propina en efectivo y la caja", () => {
  test("la propina cobrada en efectivo al emitir suma al efectivo esperado de la caja abierta", async ({
    page,
    request,
  }) => {
    type CashDetail = { expectedCashAmount: string; paymentSummary: { method: string; total: string }[] };
    const cashDetail = async () => {
      const current = await apiGetJson<{ id: number }>(request, w.adminToken, "/api/cash-sessions/current");
      return apiGetJson<CashDetail>(request, w.adminToken, `/api/cash-sessions/${current.id}`);
    };
    const before = await cashDetail();

    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await pickServiceLine(page, w.service.name, 0);
    await pickInvoiceLineProfessional(page, 0, w.ana.name);
    await page.locator(`#billing-tip-${w.ana.id}`).fill("7000");
    await page.locator("#pay-method-CASH").click();
    const inv = await clickIssueInvoiceAndExpectSuccess(page);
    const issued = await apiGetJson<{ total: number; tipsAmount: number }>(
      request,
      w.adminToken,
      `/api/invoices/${inv.id}`,
    );
    expect(Number(issued.tipsAmount)).toBe(7000);

    const after = await cashDetail();
    expect(Number(after.expectedCashAmount) - Number(before.expectedCashAmount)).toBe(
      Number(issued.total) + 7000,
    );
  });
});

test.describe("4 · Ítems de servicio: lista numerada con el nombre resaltado", () => {
  test("cada ítem lleva número y nombre destacado; la cabecera de columnas aparece con el primer ítem", async ({
    page,
  }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await expect(page.getByTestId("billing-lines-header")).toHaveCount(0);

    await pickServiceLine(page, w.service.name, 0);
    await pickServiceLine(page, w.service2.name, 1);

    await expect(page.getByTestId("billing-lines-header")).toBeVisible();
    await expect(page.getByTestId("billing-line-number-0")).toHaveText("1");
    await expect(page.getByTestId("billing-line-number-1")).toHaveText("2");
    // The service name is heavier and larger than the field labels, so items tell apart at a glance.
    const nameWeight = await page
      .getByTestId("billing-line-name-0")
      .evaluate((el) => Number(getComputedStyle(el).fontWeight));
    const labelWeight = await page
      .locator("label[for='line-price-0']")
      .evaluate((el) => Number(getComputedStyle(el).fontWeight));
    expect(nameWeight).toBeGreaterThanOrEqual(800);
    expect(nameWeight).toBeGreaterThan(labelWeight);
    // Alternating row background.
    const bg0 = await page.getByTestId("billing-line-0").evaluate((el) => getComputedStyle(el).backgroundColor);
    const bg1 = await page.getByTestId("billing-line-1").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg0).not.toBe(bg1);

    // Removing the first renumbers the rest.
    await page.getByTestId("billing-line-0").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByTestId("billing-line-number-0")).toHaveText("1");
  });
});

test.describe("5 · Datos del cliente: una fila con razón social, tipo y número", () => {
  test("el cliente no se repite y razón social, tipo y número van en una fila bajo «Datos del comprobante»", async ({
    page,
    request,
  }) => {
    const client = await createClientApi(request, `Fina Bloque ${Date.now()}`, "80000005-6", "Fina Bloque SA");
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseClient(page, client.fullName);

    // The "Selected client: …" line is gone (the data is right below).
    await expect(page.getByText(/^Selected client:/)).toHaveCount(0);
    await expect(page.getByText("Invoice details", { exact: true })).toBeVisible();
    await expect(page.getByTestId("billing-client-fiscal-hint")).toHaveText("They don’t change the client’s record");

    const row = page.getByTestId("billing-client-fiscal-block");
    await expect(row.locator("#client-display-name")).toHaveValue("FINA BLOQUE SA");
    await expect(row.locator("#client-identity-document-type")).toHaveValue("RUC");
    await expect(row.locator("#client-identity-document-number")).toHaveValue("80.000.005-6");
    // Same row: the three controls share the same top edge.
    const tops = await Promise.all(
      ["#client-display-name", "#client-identity-document-type", "#client-identity-document-number"].map(
        async (sel) => (await row.locator(sel).boundingBox())!.y,
      ),
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
    // The taxpayer type stays editable below.
    await expect(page.getByTestId("billing-client-contact-row").locator("#client-taxpayer-type")).toBeVisible();
  });

  test("el número de documento se muestra con separador de miles y se envía sin puntos", async ({
    page,
    request,
  }) => {
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseOccasional(page);
    const number = page.locator("#client-identity-document-number");
    await page.locator("#client-display-name").fill("Cliente Miles");

    await number.fill("80000005-6");
    await expect(number).toHaveValue("80.000.005-6");
    await expect(page.getByTestId("billing-summary-document")).toHaveText("80.000.005-6");

    await page.locator("#client-identity-document-type").selectOption("CEDULA_PARAGUAYA");
    await number.fill("2254296");
    await expect(number).toHaveValue("2.254.296");

    // A passport has no separator.
    await page.locator("#client-identity-document-type").selectOption("PASAPORTE");
    await expect(number).toHaveValue("2254296");

    await page.locator("#client-identity-document-type").selectOption("RUC");
    await number.fill("80000005-6");
    await expect(number).toHaveValue("80.000.005-6");
    await pickServiceLine(page, w.service.name, 0);
    const inv = await clickIssueInvoiceAndExpectSuccess(page);
    const issued = await apiGetJson<{ clientRucOverride: string | null }>(
      request,
      w.adminToken,
      `/api/invoices/${inv.id}`,
    );
    expect(issued.clientRucOverride).toBe("80000005-6");
  });
});

test.describe("7 · Descuento sobre factura sin valor no se muestra", () => {
  test("un descuento elegido sin porcentaje no queda en el comprobante ni en su detalle", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const client = await createClientApi(request, `Gina Descuento ${Date.now()}`, null, null);
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await chooseClient(page, client.fullName);
    await pickServiceLine(page, w.service.name, 0);
    await page.locator("#pay-method-CASH").click();
    // «Invoice discount» chosen as a percentage but left empty.
    await openMoreOptions(page);
    await page.locator("#discount-type").selectOption("PERCENT");
    await expect(page.locator("#discount-value")).toHaveValue("");
    const inv = await clickIssueInvoiceAndExpectSuccess(page);

    const issued = await apiGetJson<{ discountType: string; discountValue: number | null }>(
      request,
      w.adminToken,
      `/api/invoices/${inv.id}`,
    );
    expect(issued.discountType).toBe("NONE");
    expect(issued.discountValue).toBeNull();

    // The detail shows the total without any «Invoice discount 0%» row.
    await page.goto("/app/billing");
    await goToInvoiceHistory(page);
    await page.locator('[data-testid^="invoice-history-row-"]').filter({ hasText: client.fullName }).first().click();
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible({ timeout: 15_000 });
    await expect(modal.getByText("Invoice discount")).toHaveCount(0);
    await expect(modal.getByText("0%", { exact: true })).toHaveCount(0);
  });

  test("un descuento con valor sí se muestra en el detalle", async ({ page, request }) => {
    test.setTimeout(120_000);
    const client = await createClientApi(request, `Hugo Descuento ${Date.now()}`, null, null);
    await apiPostJson(request, w.adminToken, "/api/invoices", {
      clientId: client.id,
      clientDisplayName: null,
      clientRucOverride: null,
      discountType: "PERCENT",
      discountValue: 10,
      lines: [
        { serviceId: w.service.id, description: "E2E dto", quantity: 1, unitPrice: 110_000, discountType: null, discountValue: null },
      ],
      payments: [{ method: "CASH", amount: 99_000 }],
      tipsAmount: 0,
    });
    await loginAdminUi(page, w);
    await page.goto("/app/billing");
    await goToInvoiceHistory(page);
    await page.locator('[data-testid^="invoice-history-row-"]').filter({ hasText: client.fullName }).first().click();
    const modal = page.getByRole("dialog");
    await expect(modal.getByText("Invoice discount")).toBeVisible({ timeout: 15_000 });
    await expect(modal.getByText("10%", { exact: true })).toBeVisible();
  });
});

test.describe("8 · Ítems: cantidad, precio, profesional y total alineados", () => {
  test("en pantalla ancha los tres campos tienen el mismo borde superior y el total queda centrado con ellos", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAdminUi(page, w);
    await openNewInvoice(page);
    await pickServiceLine(page, w.service.name, 0);

    const qty = (await page.locator("#line-qty-0").boundingBox())!;
    const price = (await page.locator("#line-price-0").boundingBox())!;
    const pro = (await page.locator("#line-professional-0").boundingBox())!;
    expect(Math.abs(qty.y - price.y)).toBeLessThan(1);
    expect(Math.abs(qty.y - pro.y)).toBeLessThan(1);
    expect(Math.abs(qty.height - pro.height)).toBeLessThan(1);

    // The row total is vertically centred on the fields. The total carries a top padding that
    // lowers its text, so the centre of its text (not of its padded box) is what is compared.
    const totalTextCentre = await page.getByTestId("line-total-0").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const padTop = parseFloat(getComputedStyle(el).paddingTop) || 0;
      return box.top + padTop + (box.height - padTop) / 2;
    });
    const fieldsCentre = qty.y + qty.height / 2;
    expect(Math.abs(totalTextCentre - fieldsCentre)).toBeLessThan(3);
  });
});
