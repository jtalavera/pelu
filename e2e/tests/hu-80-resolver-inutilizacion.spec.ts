import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import {
  apiBaseUrl,
  apiGetJson,
  apiPostJson,
  apiPostJsonStatus,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  setTenantFeatureFlag,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { openVoidingRowMenu, openVoidingSendDialog, selectVoidingTab, unfoldSifen } from "../fixtures/ui";

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG_KEY = "SIFEN_ELECTRONIC_INVOICING";
const SUPPORT = "/api/admin/sifen-test-support/invoices";

// HU-80: an administrator can declare a REJECTED "inutilización de numeración" resolved outside the
// app (reported through SIFEN's own portal, or not applicable), and the row explains why SIFEN
// rejected it. Like sifen-rt25-inutilizacion.spec.ts, the SIFEN outcomes are fabricated through
// the e2e-only sifen-test-support endpoints (application-e2e.properties points SIFEN at an
// unreachable endpoint): `simulate-sifen-rejection` leaves a PENDING voiding, `fabricate-number-
// voiding-result/false` a generic REJECTED one, and `fabricate-number-voiding-stamp-rejection` the
// real-world rejection «Número de timbrado no corresponde al contribuyente».
//
// Each test creates its own invoice and finds its row by number, since every SIFEN spec shares the
// same demo tenant.

type Kind = "pending" | "rejected" | "stamp";
type VoidingEvent = { id: number; status: string; invoiceId: number | null };

async function createInvoice(request: APIRequestContext, token: string): Promise<number> {
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU80 ${Date.now()}-${Math.random()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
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
  });
  return invoice.id;
}

async function support(request: APIRequestContext, path: string) {
  const res = await request.post(`${apiBaseUrl()}${SUPPORT}/${path}`);
  expect(res.ok(), await res.text()).toBeTruthy();
}

/** Creates a rejected invoice whose voiding is in the given state; returns its API/UI handles. */
async function seedVoiding(request: APIRequestContext, token: string, kind: Kind) {
  const invoiceId = await createInvoice(request, token);
  await support(request, `${invoiceId}/simulate-sifen-rejection`);
  if (kind === "rejected") await support(request, `${invoiceId}/fabricate-number-voiding-result/false`);
  if (kind === "stamp") await support(request, `${invoiceId}/fabricate-number-voiding-stamp-rejection`);
  const detail = await apiGetJson<{ invoiceNumber: number }>(request, token, `/api/invoices/${invoiceId}`);
  const page = await apiGetJson<{ content: VoidingEvent[] }>(
    request,
    token,
    "/api/sifen/number-voiding?page=0&size=200",
  );
  const event = page.content.find((e) => e.invoiceId === invoiceId);
  expect(event, "the voiding event of the invoice").toBeTruthy();
  return { invoiceId, invoiceNumber: detail.invoiceNumber, eventId: event!.id };
}

async function openRow(page: Page, invoiceNumber: number): Promise<Locator> {
  await loginAsDemo(page);
  await page.goto("/app/settings/sifen");
  await unfoldSifen(page, "numberVoiding");
  const row = page
    .getByTestId("sifen-number-voiding-row")
    .filter({ hasText: `FACTURA ${invoiceNumber}` });
  await expect(row).toBeVisible();
  return row;
}

/** HU-84: a row lives in the tab of its state, so look it up again after a state change. */
function rowOf(page: Page, invoiceNumber: number): Locator {
  return page.getByTestId("sifen-number-voiding-row").filter({ hasText: `FACTURA ${invoiceNumber}` });
}

async function resolveViaUi(page: Page, row: Locator, detail: string) {
  await openVoidingRowMenu(row);
  await page.getByTestId("sifen-number-voiding-resolve").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Details").fill(detail);
  await dialog.getByTestId("sifen-number-voiding-resolve-confirm").click();
  await expect(dialog).toBeHidden();
}

test.describe("HU-80 · Resolver a mano una inutilización rechazada", () => {
  test.beforeEach(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureActiveFiscalStampForInvoices(request, token);
    await ensureCashSessionOpenApi(request, token);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, true);
    await ensureValidSifenIssuerProfile(request, token);
    await request.post(`${apiBaseUrl()}/api/admin/sifen-test-support/ensure-valid-certificate`);
  });
  test.afterEach(async ({ request }) => {
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, false);
  });

  test("HU-80 · AC-1 solo una inutilización rechazada ofrece 'Marcar como resuelta'", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");

    const rejectedRow = await openRow(page, rejected.invoiceNumber);
    await expect(rejectedRow.getByText("Rejected", { exact: true })).toBeVisible();
    await expect(rejectedRow.getByRole("button", { name: "Submit to SIFEN" })).toBeVisible();
    // HU-84: «Mark as resolved» is in the row's «⋯» menu.
    await openVoidingRowMenu(rejectedRow);
    await expect(page.getByTestId("sifen-number-voiding-resolve")).toBeVisible();
    await page.keyboard.press("Escape");

    const pendingRow = page
      .getByTestId("sifen-number-voiding-row")
      .filter({ hasText: `FACTURA ${pending.invoiceNumber}` });
    await expect(pendingRow.getByRole("button", { name: "Submit to SIFEN" })).toBeVisible();
    // A pending one cannot be declared resolved: its row has no «⋯» menu at all.
    await expect(pendingRow.getByTestId("sifen-number-voiding-more")).toHaveCount(0);
  });

  test("HU-80 · AC-2 el diálogo avisa que no envía nada a SIFEN y exige un detalle de 10 caracteres", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const { invoiceNumber, eventId } = await seedVoiding(request, token, "rejected");
    const row = await openRow(page, invoiceNumber);

    await openVoidingRowMenu(row);
    await page.getByTestId("sifen-number-voiding-resolve").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/does not send anything to SIFEN/)).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await expect(dialog.getByRole("radio", { name: /I reported it to SIFEN another way/ })).toBeChecked();

    // Too short: the red error states the rule with an example, and nothing is saved.
    await dialog.getByLabel("Details").fill("corto");
    await dialog.getByTestId("sifen-number-voiding-resolve-confirm").click();
    const error = dialog.locator("#resolve-detail-err");
    await expect(error).toContainText("at least 10 characters");
    await expect(error).toContainText("e.g.:");
    await expect(dialog.getByLabel("Details")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog).toBeVisible();

    // Cancel closes it with no change.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(row.getByText("Rejected", { exact: true })).toBeVisible();
    const events = await apiGetJson<{ content: VoidingEvent[] }>(
      request,
      token,
      "/api/sifen/number-voiding?page=0&size=200",
    );
    expect(events.content.find((e) => e.id === eventId)?.status).toBe("REJECTED");
  });

  test("HU-80 · AC-3 al confirmar queda 'Resuelta manualmente' con quién, cuándo y por qué, sin enviarse a SIFEN", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const { invoiceId, invoiceNumber, eventId } = await seedVoiding(request, token, "rejected");
    const row = await openRow(page, invoiceNumber);
    // Snapshot AFTER the page is up, right before resolving: the invoice's own queued submission
    // attempt (unreachable SIFEN in e2e) can still land a moment after it was created, and under a
    // busier suite that would move its status before we look — unrelated to resolving the voiding.
    const invoiceBefore = await apiGetJson<{ status: string; sifenSubmissionStatus: string }>(
      request,
      token,
      `/api/invoices/${invoiceId}`,
    );

    await resolveViaUi(page, row, "Ya la reporté desde el portal e-Kuatia");

    // HU-84: it leaves «To resolve» and shows up in «Resolved».
    await expect(rowOf(page, invoiceNumber)).toHaveCount(0);
    await selectVoidingTab(page, "RESOLVED");
    const resolvedRow = rowOf(page, invoiceNumber);
    await expect(resolvedRow.getByText("Manually resolved", { exact: true })).toBeVisible();
    const info = resolvedRow.getByTestId("sifen-number-voiding-resolved-info");
    await expect(info).toContainText("Ya la reporté desde el portal e-Kuatia");
    // Who: the demo administrator's name (or e-mail); when: today's date.
    await expect(info).toContainText(String(new Date().getFullYear()));
    await expect(info).toContainText(/^By \S+/);
    // It can no longer be sent, and the deadline line no longer counts down.
    await expect(resolvedRow.getByRole("button", { name: "Submit to SIFEN" })).toHaveCount(0);
    await expect(resolvedRow.getByTestId("sifen-number-voiding-resolve")).toHaveCount(0);

    // Only the voiding record changed: the invoice keeps its SIFEN status and its state.
    const events = await apiGetJson<{
      content: { id: number; status: string; resolutionReasonCode: string; resolutionDetail: string }[];
    }>(request, token, "/api/sifen/number-voiding?page=0&size=200");
    const event = events.content.find((e) => e.id === eventId);
    expect(event?.status).toBe("RESOLVED_MANUALLY");
    expect(event?.resolutionReasonCode).toBe("ALREADY_REPORTED");
    expect(event?.resolutionDetail).toBe("Ya la reporté desde el portal e-Kuatia");
    const invoice = await apiGetJson<{ status: string; sifenSubmissionStatus: string }>(
      request,
      token,
      `/api/invoices/${invoiceId}`,
    );
    expect(invoice.sifenSubmissionStatus).toBe(invoiceBefore.sifenSubmissionStatus);
    expect(invoice.status).toBe(invoiceBefore.status);
    expect(invoice.status).not.toBe("VOIDED");
  });

  test("HU-80 · AC-4 'Reabrir' devuelve la inutilización a Rechazada y vuelve a ser accionable", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const { invoiceNumber } = await seedVoiding(request, token, "rejected");
    const row = await openRow(page, invoiceNumber);
    await resolveViaUi(page, row, "Datos de demostración del salón");
    await selectVoidingTab(page, "RESOLVED");
    const resolvedRow = rowOf(page, invoiceNumber);
    await expect(resolvedRow.getByText("Manually resolved", { exact: true })).toBeVisible();

    await openVoidingRowMenu(resolvedRow);
    await page.getByTestId("sifen-number-voiding-reopen").click();

    // Back in «To resolve»: rejected again, actionable again.
    await expect(rowOf(page, invoiceNumber)).toHaveCount(0);
    await selectVoidingTab(page, "ACTION");
    const reopened = rowOf(page, invoiceNumber);
    await expect(reopened.getByText("Rejected", { exact: true })).toBeVisible();
    await expect(reopened.getByTestId("sifen-number-voiding-resolved-info")).toHaveCount(0);
    await expect(reopened.getByRole("button", { name: "Submit to SIFEN" })).toBeVisible();
    await openVoidingRowMenu(reopened);
    await expect(page.getByTestId("sifen-number-voiding-resolve")).toBeVisible();
  });

  test("HU-80 · AC-5 un rechazo por timbrado explica la causa y enlaza a Timbrado; otras causas no", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const stamp = await seedVoiding(request, token, "stamp");
    const other = await seedVoiding(request, token, "rejected");

    // HU-84: the row carries a one-line hint with the link; the full explanation opens with the
    // row's «Submit to SIFEN» (the dialog where the person decides what to do).
    const stampRow = await openRow(page, stamp.invoiceNumber);
    await expect(stampRow.getByTestId("sifen-number-voiding-stamp-hint")).toContainText(
      "does not belong to the salon's RUC",
    );
    const otherRow = rowOf(page, other.invoiceNumber);
    await expect(otherRow.getByTestId("sifen-number-voiding-stamp-hint")).toHaveCount(0);

    const dialog = await openVoidingSendDialog(page, stampRow);
    const help = dialog.getByTestId("sifen-number-voiding-stamp-help");
    await expect(help).toContainText("does not belong to your salon's RUC");
    await expect(help).toContainText("returns the same rejection");
    await expect(help.getByRole("listitem")).toHaveCount(2);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    const otherDialog = await openVoidingSendDialog(page, otherRow);
    await expect(otherDialog.getByTestId("sifen-number-voiding-stamp-help")).toHaveCount(0);
    await otherDialog.getByRole("button", { name: "Cancel" }).click();

    await stampRow
      .getByTestId("sifen-number-voiding-stamp-hint")
      .getByRole("link", { name: "Check timbrado" })
      .click();
    await expect(page).toHaveURL(/\/app\/settings\/fiscal-stamp$/);
  });

  test("HU-80 · AC-6 si SIFEN no responde avisa que es temporal y ofrece 'Reintentar envío'", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const { invoiceNumber } = await seedVoiding(request, token, "pending");
    const row = await openRow(page, invoiceNumber);

    const dialog = await openVoidingSendDialog(page, row);
    await dialog.getByLabel("Reason").fill("Factura rechazada, numeración inutilizada por prueba e2e");
    await dialog.getByTestId("sifen-number-voiding-send-confirm").click();

    // application-e2e.properties points SIFEN at an unreachable endpoint: the real 502 is surfaced
    // as a calm «temporary» notice, not a red error.
    const notice = dialog.getByTestId("sifen-number-voiding-no-response");
    await expect(notice).toContainText("This is temporary");
    await expect(notice).toContainText("Nothing needs to change");
    await expect(dialog.getByRole("button", { name: "Retry sending" })).toBeVisible();
    await expect(dialog.getByText("SIFEN did not respond to the voiding request")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(row.getByRole("button", { name: "Retry sending" })).toBeVisible();
  });

  test("HU-80 · AC-7 el servidor valida el motivo, el detalle y el estado, y bloquea el envío mientras está resuelta", async ({
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");
    const resolve = (id: number, body: unknown) =>
      apiPostJsonStatus(request, token, `/api/sifen/number-voiding/${id}/resolve`, body);

    // Validation: unknown reason, detail too short / too long.
    expect((await resolve(rejected.eventId, { reasonCode: "WHATEVER", detail: "Detalle suficiente" })).text).toContain(
      "INVALID_RESOLUTION_REASON",
    );
    const short = await resolve(rejected.eventId, { reasonCode: "OTHER", detail: "corto" });
    expect(short.status).toBe(400);
    const long = await resolve(rejected.eventId, { reasonCode: "OTHER", detail: "x".repeat(501) });
    expect(long.status).toBe(400);

    // Only a rejected voiding can be resolved; reopening needs a resolved one.
    const notRejected = await resolve(pending.eventId, { reasonCode: "OTHER", detail: "Detalle suficiente" });
    expect(notRejected.status).toBe(409);
    expect(notRejected.text).toContain("SIFEN_NUMBER_VOIDING_NOT_RESOLVABLE");
    const reopenIdle = await apiPostJsonStatus(
      request,
      token,
      `/api/sifen/number-voiding/${rejected.eventId}/reopen`,
      {},
    );
    expect(reopenIdle.status).toBe(409);
    expect(reopenIdle.text).toContain("SIFEN_NUMBER_VOIDING_NOT_RESOLVED");

    // Resolved: it cannot be sent to SIFEN until reopened.
    const ok = await resolve(rejected.eventId, { reasonCode: "NOT_APPLICABLE", detail: "Datos de prueba" });
    expect(ok.status).toBe(200);
    const send = await apiPostJsonStatus(request, token, `/api/sifen/number-voiding/${rejected.eventId}/submit`, {
      reason: "Motivo válido de prueba",
    });
    expect(send.status).toBe(409);
    expect(send.text).toContain("SIFEN_NUMBER_VOIDING_ALREADY_RESOLVED");
    const again = await resolve(rejected.eventId, { reasonCode: "OTHER", detail: "Detalle suficiente" });
    expect(again.status).toBe(409);

    const reopen = await apiPostJsonStatus(
      request,
      token,
      `/api/sifen/number-voiding/${rejected.eventId}/reopen`,
      {},
    );
    expect(reopen.status).toBe(200);
  });

  test("HU-80 · AC-8 el texto nuevo está en español", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    const { invoiceNumber } = await seedVoiding(request, token, "stamp");
    const row = await openRow(page, invoiceNumber);
    await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: /^es$/i }).click();

    await expect(row.getByTestId("sifen-number-voiding-stamp-hint")).toContainText("no pertenece al RUC del salón");
    const sendDialog = await openVoidingSendDialog(page, row);
    await expect(sendDialog.getByTestId("sifen-number-voiding-stamp-help")).toContainText(
      "no pertenece al RUC de tu salón",
    );
    await sendDialog.getByRole("button", { name: "Cancelar" }).click();
    await openVoidingRowMenu(row);
    await expect(page.getByTestId("sifen-number-voiding-resolve")).toHaveText("Marcar como resuelta");
    await page.getByTestId("sifen-number-voiding-resolve").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/No envía nada a SIFEN/)).toBeVisible();
    await dialog.getByLabel("Detalle").fill("corto");
    await dialog.getByTestId("sifen-number-voiding-resolve-confirm").click();
    await expect(dialog.locator("#resolve-detail-err")).toContainText("al menos 10 caracteres");
    await dialog.getByLabel("Detalle").fill("Ya la reporté desde el portal e-Kuatia");
    await dialog.getByTestId("sifen-number-voiding-resolve-confirm").click();
    await expect(dialog).toBeHidden();
    await selectVoidingTab(page, "RESOLVED");
    const resolvedRow = rowOf(page, invoiceNumber);
    await expect(resolvedRow.getByText("Resuelta manualmente", { exact: true })).toBeVisible();
    await openVoidingRowMenu(resolvedRow);
    await expect(page.getByTestId("sifen-number-voiding-reopen")).toHaveText("Reabrir");
  });
});
