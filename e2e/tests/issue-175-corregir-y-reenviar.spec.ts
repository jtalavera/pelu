import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  apiBaseUrl,
  apiGetJson,
  apiPostJson,
  authHeaders,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { goToInvoiceHistory, openInvoiceMainTab, openInvoiceSifenTab, searchInvoiceHistory, showPaymentAmounts } from "../fixtures/billing";
import { selectVoidingTab, unfoldSifen } from "../fixtures/ui";

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG_KEY = "SIFEN_ELECTRONIC_INVOICING";

// Issue #175: correct & resend a SIFEN-rejected invoice under the same CDC.
//   - "Corregir y reenviar" appears (row button + detail-modal accordion) only for REJECTED.
//   - Correcting resends the invoice: same CDC / number, status back to QUEUED, pending
//     inutilización CANCELLED, and the invoice can then be approved.
// Same pattern as sifen-rt25: the invoice is issued WITHOUT the SIFEN feature flag (so no async
// transmit can flip the status), then /api/admin/sifen-test-support/.../simulate-sifen-rejection
// fabricates the full REJECTED SIFEN state (CDC/QR + the pending inutilización), and
// .../prepare-as-approved fabricates approval. A fixture certificate is enough for the resend's
// re-sign (correct-and-resend never needs the flag, only a valid cert).

async function ensureCertificate(request: APIRequestContext) {
  const certRes = await request.post(
    `${apiBaseUrl()}/api/admin/sifen-test-support/ensure-valid-certificate`,
  );
  expect(certRes.ok(), await certRes.text()).toBeTruthy();
}

async function post(request: APIRequestContext, path: string) {
  const res = await request.post(`${apiBaseUrl()}${path}`);
  expect(res.ok(), await res.text()).toBeTruthy();
}

type InvoiceView = {
  id: number;
  sifenSubmissionStatus: string | null;
  sifenControlNumber: string | null;
  invoiceNumber: number;
  total: string;
  lines: { unitPrice: string }[];
};

async function issueRejectedInvoice(
  request: APIRequestContext,
  token: string,
  serviceId: number,
  serviceName: string,
  clientName: string,
) {
  const inv = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: null,
    clientDisplayName: clientName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    email: "corregir175@example.com",
    lines: [{ serviceId, description: serviceName, quantity: 1, unitPrice: 55000 }],
    payments: [{ method: "CASH", amount: 55000 }],
  });
  await post(request, `/api/admin/sifen-test-support/invoices/${inv.id}/simulate-sifen-rejection`);
  return inv.id;
}

test.describe("Issue #175 · SIFEN — corregir y reenviar una factura rechazada", () => {

  test("the detail modal's 'Corregir y reenviar' accordion is REJECTED-only", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await ensureCertificate(request);
    const seed = await seedCategoryServiceProfessional(request, token);

    const rejectedName = `E2E 175 RECHAZADA ${Date.now()}`;
    await issueRejectedInvoice(request, token, seed.serviceId, seed.serviceFullName, rejectedName);

    const okName = `E2E 175 APROBADA ${Date.now()}`;
    const okId = await issueRejectedInvoice(request, token, seed.serviceId, seed.serviceFullName, okName);
    await post(request, `/api/admin/sifen-test-support/invoices/${okId}/prepare-as-approved`);

    await loginAsDemo(page);
    await page.goto("/app/billing");
    await goToInvoiceHistory(page);

    // Rejected → accordion present, and the row shows the shortcut button.
    await searchInvoiceHistory(page, rejectedName);
    const rejectedRow = page
      .locator('[data-testid^="invoice-history-row-"]', { hasText: rejectedName })
      .filter({ visible: true });
    await expect(rejectedRow.locator('[data-testid^="invoice-row-correct-resend-"]')).toBeVisible();
    await rejectedRow.click();
    // Redesign: an unresolved rejection puts the "resolve" section on top of the detail, no menu needed.
    await expect(page.getByRole("dialog").getByTestId("sifen-tab-correct-resend")).toBeVisible();
    // HU-123: the status is one soft line («Sent to SIFEN» + a red «Rejected» pill), not a card.
    await expect(page.getByRole("dialog").getByTestId("invoice-status-line")).toHaveAttribute("data-invoice-state", "attention");
    await expect(page.getByRole("dialog").getByTestId("invoice-status-line-pill")).toHaveText("Rejected");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Approved → no "resolve" section, no row button.
    await searchInvoiceHistory(page, okName);
    const okRow = page
      .locator('[data-testid^="invoice-history-row-"]', { hasText: okName })
      .filter({ visible: true });
    await expect(okRow).toBeVisible({ timeout: 30_000 });
    await expect(okRow.locator('[data-testid^="invoice-row-correct-resend-"]')).toHaveCount(0);
    await okRow.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await openInvoiceSifenTab(page);
    await expect(page.getByRole("dialog").getByTestId("sifen-tab-correct-resend")).toHaveCount(0);
  });

  test("correcting a rejected invoice resends it under the same CDC and it can be approved", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await ensureCertificate(request);
    const seed = await seedCategoryServiceProfessional(request, token);

    const clientName = `E2E 175 CORREGIR ${Date.now()}`;
    const invoiceId = await issueRejectedInvoice(
      request,
      token,
      seed.serviceId,
      seed.serviceFullName,
      clientName,
    );

    const before = await apiGetJson<InvoiceView>(request, token, `/api/invoices/${invoiceId}`);
    expect(before.sifenSubmissionStatus).toBe("REJECTED");
    const cdcBefore = before.sifenControlNumber;
    expect(cdcBefore).toBeTruthy();

    // The pending inutilización was recorded by simulate-sifen-rejection. Issue #194: the list
    // endpoint is now paged ({ content, page, size, … }).
    const voidingBefore = await apiGetJson<{
      content: { invoiceId: number; status: string }[];
    }>(request, token, "/api/sifen/number-voiding?size=200");
    expect(voidingBefore.content.find((v) => v.invoiceId === invoiceId)?.status).toBe("PENDING");

    await loginAsDemo(page);
    await page.goto("/app/billing");
    await goToInvoiceHistory(page);
    await searchInvoiceHistory(page, clientName);

    // Row button (visible only for REJECTED).
    const row = page
      .locator('[data-testid^="invoice-history-row-"]', { hasText: clientName })
      .filter({ visible: true });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.locator('[data-testid^="invoice-row-correct-resend-"]').click();

    // Correction form — prefilled from the rejected invoice; fix the unit price.
    const form = page.getByRole("dialog", { name: /^Correct and resend/ });
    // Issue #186 · AC4 — the correction form matches the ficha-de-servicio detail dialog size (max-w-xl after the redesign).
    await expect(form).toHaveClass(/max-w-xl/);
    // Issue #190 — the invoice number is in the title, and the emission date shows read-only.
    await expect(form.getByRole("heading", { name: /Correct and resend — Invoice #\d+/ })).toBeVisible();
    await expect(form.getByTestId("sifen-correct-resend-emission-date")).toBeVisible();
    const priceField = form.locator("#line-price-0");
    await expect(priceField).toHaveValue("55.000");
    await priceField.fill("60000");
    // Issue #174 AC-02: the first payment amount follows the new total.
    await showPaymentAmounts(form);
    await expect(form.locator("#pay-amount-0")).toHaveValue("60.000");

    const [resendResponse] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/sifen/correct-and-resend") && r.request().method() === "POST",
        { timeout: 30_000 },
      ),
      form.getByTestId("sifen-correct-resend-confirm-button").click(),
    ]);
    expect(resendResponse.ok(), await resendResponse.text()).toBeTruthy();

    // Same CDC / number, back in the pipeline.
    const after = await apiGetJson<InvoiceView>(request, token, `/api/invoices/${invoiceId}`);
    expect(after.sifenControlNumber).toBe(cdcBefore);
    expect(after.invoiceNumber).toBe(before.invoiceNumber);
    expect(["QUEUED", "PENDING_VERIFICATION"]).toContain(after.sifenSubmissionStatus);
    expect(Number(after.total)).toBe(60000);
    expect(Number(after.lines[0].unitPrice)).toBe(60000);

    // The pending inutilización was called off.
    const voidingAfter = await apiGetJson<{
      content: { invoiceId: number; status: string }[];
    }>(request, token, "/api/sifen/number-voiding?size=200");
    expect(voidingAfter.content.find((v) => v.invoiceId === invoiceId)?.status).toBe("CANCELLED");

    // UI: the "Voided document numbers" tab reflects it as Cancelled — not the misleading "Pending
    // submission" the badge used to fall back to for any non-approved/rejected status — with no
    // deadline countdown and no "Submit to SIFEN" action, since there is nothing left to report.
    // Configuración → SIFEN is itself gated on this tenant flag (independent of the rest of this
    // test, which deliberately issues WITHOUT it) — self-contained rather than relying on some
    // earlier spec having left it on.
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, true);
    try {
      await page.goto("/app/settings/sifen");
      await unfoldSifen(page, "numberVoiding");
      // HU-84: a cancelled voiding is nothing left to do, so it lives in the «Resolved» tab.
      await selectVoidingTab(page, "RESOLVED");
      const voidingRow = page
        .getByTestId("sifen-number-voiding-row")
        .filter({ hasText: `FACTURA ${before.invoiceNumber}` });
      await expect(voidingRow).toBeVisible();
      await expect(voidingRow.getByText("Cancelled", { exact: true })).toBeVisible();
      await expect(voidingRow.getByText("Pending submission")).toHaveCount(0);
      // No deadline countdown once cancelled.
      await expect(voidingRow.getByText(/days? left|overdue/i)).toHaveCount(0);
      await expect(voidingRow.getByRole("button", { name: "Submit to SIFEN" })).toHaveCount(0);
    } finally {
      await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, false);
    }

    // And the corrected document can now be approved.
    await post(request, `/api/admin/sifen-test-support/invoices/${invoiceId}/prepare-as-approved`);
    const approved = await apiGetJson<InvoiceView>(request, token, `/api/invoices/${invoiceId}`);
    expect(approved.sifenSubmissionStatus).toBe("APPROVED");
    expect(approved.sifenControlNumber).toBe(cdcBefore);
  });

  for (const before of ["pending", "refused by SIFEN", "resolved by hand"] as const) {
  test(`with the inutilización ${before}, later rejections after a resend leave it pending again`, async ({
    request,
  }) => {
    test.setTimeout(180_000);
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await ensureCertificate(request);
    await ensureValidSifenIssuerProfile(request, token);

    const seed = await seedCategoryServiceProfessional(request, token);
    const client = await seedClient(request, token, `E2E Second Reject ${Date.now()}`);
    const body = {
      clientId: client.id,
      clientDisplayName: client.fullName,
      clientRucOverride: null,
      clientIdentityDocumentOverride: null,
      lines: [
        {
          serviceId: seed.serviceId,
          description: seed.serviceFullName,
          quantity: 1,
          unitPrice: 55000,
        },
      ],
      payments: [{ method: "CASH", amount: 55000 }],
    };
    const { id } = await apiPostJson<{ id: number }>(request, token, "/api/invoices", body);
    const reject = `/api/admin/sifen-test-support/invoices/${id}/simulate-sifen-rejection`;
    const voiding = async () => {
      const list = await apiGetJson<{
        content: { id: number; invoiceId: number; status: string }[];
      }>(request, token, "/api/sifen/number-voiding?size=200");
      return list.content.find((v) => v.invoiceId === id);
    };

    await post(request, reject);
    // Second and third rejection.
    for (let rejection = 2; rejection <= 3; rejection++) {
      if (before !== "pending") {
        await post(
          request,
          `/api/admin/sifen-test-support/invoices/${id}/fabricate-number-voiding-result/false`,
        );
      }
      if (before === "resolved by hand") {
        await apiPostJson(
          request,
          token,
          `/api/sifen/number-voiding/${(await voiding())!.id}/resolve`,
          { reasonCode: "OTHER", detail: "Resuelto en el portal de la SET" },
        );
      }
      await apiPostJson(request, token, `/api/invoices/${id}/sifen/correct-and-resend`, body);
      expect((await voiding())?.status).toBe("CANCELLED");
      // Let the resend finish (SIFEN is unreachable here) so it cannot overwrite the rejection.
      await expect
        .poll(
          async () =>
            (await apiGetJson<InvoiceView>(request, token, `/api/invoices/${id}`))
              .sifenSubmissionStatus,
          { timeout: 45_000 },
        )
        .toBe("PENDING_VERIFICATION");

      await post(request, reject);

      expect((await voiding())?.status).toBe("PENDING");
    }
  });
  }

  test("the backend rejects correct-and-resend for an invoice that is not REJECTED", async ({
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await ensureCertificate(request);
    const seed = await seedCategoryServiceProfessional(request, token);

    const inv = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
      clientId: null,
      clientDisplayName: `E2E 175 NO RECHAZADA ${Date.now()}`,
      email: "noreject175@example.com",
      lines: [
        { serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 30000 },
      ],
      payments: [{ method: "CASH", amount: 30000 }],
    });
    await post(request, `/api/admin/sifen-test-support/invoices/${inv.id}/prepare-as-approved`);

    const res = await request.post(
      `${apiBaseUrl()}/api/invoices/${inv.id}/sifen/correct-and-resend`,
      {
        headers: authHeaders(token),
        data: {
          clientId: null,
          clientDisplayName: "X",
          email: "noreject175@example.com",
          lines: [
            { serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 30000 },
          ],
          payments: [{ method: "CASH", amount: 30000 }],
        },
      },
    );
    expect(res.status()).toBe(409);
    expect(await res.text()).toContain("INVOICE_NOT_REJECTED");
  });

  // Follow-up: "Anular comprobante" on a rejected invoice = inutilizar its numeración ante SIFEN,
  // and once the number is dead "Corregir y reenviar" must disappear (row + detail + backend).
  test("'Anular comprobante' de una rechazada inutiliza la numeración y bloquea corregir y reenviar", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await ensureCertificate(request);
    const seed = await seedCategoryServiceProfessional(request, token);

    const clientName = `E2E 186 ANULAR RECHAZADA ${Date.now()}`;
    const invoiceId = await issueRejectedInvoice(
      request,
      token,
      seed.serviceId,
      seed.serviceFullName,
      clientName,
    );

    await loginAsDemo(page);
    await page.goto("/app/billing");
    await goToInvoiceHistory(page);
    await searchInvoiceHistory(page, clientName);
    const row = page
      .locator('[data-testid^="invoice-history-row-"]', { hasText: clientName })
      .filter({ visible: true });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();

    const dialog = page.getByRole("dialog");
    await openInvoiceSifenTab(page);
    // HU-120: the technical detail is a sheet over the invoice; the «corregir y reenviar» section
    // is on the invoice itself, so the sheet is closed before using it.
    await openInvoiceMainTab(page);
    const resolve = dialog.getByTestId("sifen-tab-correct-resend");
    await expect(resolve.getByTestId("sifen-correct-resend-button")).toBeVisible();
    await expect(resolve.getByTestId("sifen-nullify-number-button")).toBeVisible();
    // The only "Void invoice" affordance is inside this section — no generic footer button.
    await expect(dialog.getByRole("button", { name: "Void invoice", exact: true })).toHaveCount(1);

    await resolve.getByTestId("sifen-nullify-number-button").click();
    await resolve.getByLabel("Reason").fill("Venta cargada por error, no se va a reenviar");
    await resolve.getByTestId("sifen-nullify-number-confirm").click();
    // application-e2e points SIFEN at an unreachable endpoint — the synchronous submit surfaces 502.
    await expect(
      resolve.getByText("SIFEN did not respond to the voiding request. Try again shortly."),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Fabricate SIFEN approving the inutilización → the invoice is voided automatically.
    const fab = await request.post(
      `${apiBaseUrl()}/api/admin/sifen-test-support/invoices/${invoiceId}/fabricate-number-voiding-result/true`,
    );
    expect(fab.ok(), await fab.text()).toBeTruthy();

    const after = await apiGetJson<InvoiceView & { status: string }>(
      request,
      token,
      `/api/invoices/${invoiceId}`,
    );
    expect(after.status).toBe("VOIDED");

    // Row: no correct-resend shortcut anymore.
    await page.reload();
    await goToInvoiceHistory(page);
    await searchInvoiceHistory(page, clientName);
    const row2 = page
      .locator('[data-testid^="invoice-history-row-"]', { hasText: clientName })
      .filter({ visible: true });
    await expect(row2).toBeVisible({ timeout: 30_000 });
    await expect(
      row2.locator('[data-testid^="invoice-row-correct-resend-"]'),
    ).toHaveCount(0);

    // Detail: the section shows the "resolved" note instead of the actions.
    await row2.click();
    // Resolved (number inutilizado) → the SIFEN tab is no longer flagged.
    await expect(page.getByTestId("invoice-detail-tab-sifen-attention")).toHaveCount(0);
    await openInvoiceSifenTab(page);
    const resolve2 = page.getByRole("dialog").getByTestId("sifen-tab-correct-resend");
    await expect(resolve2.getByTestId("sifen-rejected-resolved-note")).toBeVisible();
    await expect(resolve2.getByTestId("sifen-correct-resend-button")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Backend: correct-and-resend is refused for a voided invoice.
    const resend = await request.post(
      `${apiBaseUrl()}/api/invoices/${invoiceId}/sifen/correct-and-resend`,
      {
        headers: authHeaders(token),
        data: {
          clientId: null,
          clientDisplayName: "X",
          email: "anular186@example.com",
          lines: [
            {
              serviceId: seed.serviceId,
              description: seed.serviceFullName,
              quantity: 1,
              unitPrice: 55000,
            },
          ],
          payments: [{ method: "CASH", amount: 55000 }],
        },
      },
    );
    expect(resend.status()).toBe(409);
    expect(await resend.text()).toContain("INVOICE_ALREADY_VOIDED");
  });
});
