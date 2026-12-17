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
import {
  openManualVoidingForm,
  openVoidingRowMenu,
  openVoidingSendDialog,
  selectVoidingTab,
  unfoldSifen,
} from "../fixtures/ui";

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG_KEY = "SIFEN_ELECTRONIC_INVOICING";
const SUPPORT = "/api/admin/sifen-test-support/invoices";

// HU-84 · Lista compacta de numeración inutilizada (Configuración → SIFEN): pestañas con
// contadores, resumen, una línea por número, buscador, «Enviar a SIFEN» con diálogo, acciones
// secundarias en «⋯» y el botón «Inutilizar números». Como las demás specs de SIFEN, los resultados
// de SIFEN se fabrican con los endpoints e2e de sifen-test-support y cada test ubica SUS filas por
// número, porque el tenant demo es compartido (los contadores se comparan contra la API, no contra
// valores fijos).

type Counts = { action: number; approved: number; resolved: number; all: number };
type VoidingEvent = { id: number; status: string; invoiceId: number | null; rangeFrom: number };
type Paged = {
  content: VoidingEvent[];
  totalElements: number;
  pendingCount: number;
  counts: Counts;
  overdueActionCount: number;
  soonestActionDeadline: string | null;
};

type Seeded = { invoiceId: number; number: number; eventId: number };

async function createInvoice(request: APIRequestContext, token: string): Promise<number> {
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `E2E HU84 ${Date.now()}-${Math.random()}`);
  const invoice = await apiPostJson<{ id: number }>(request, token, "/api/invoices", {
    clientId: client.id,
    clientDisplayName: client.fullName,
    clientRucOverride: null,
    clientIdentityDocumentOverride: null,
    lines: [
      { serviceId: seed.serviceId, description: seed.serviceFullName, quantity: 1, unitPrice: 55000 },
    ],
    payments: [{ method: "CASH", amount: 55000 }],
  });
  return invoice.id;
}

async function support(request: APIRequestContext, path: string) {
  const res = await request.post(`${apiBaseUrl()}${SUPPORT}/${path}`);
  expect(res.ok(), await res.text()).toBeTruthy();
}

async function listVoidings(
  request: APIRequestContext,
  token: string,
  query: string,
): Promise<Paged> {
  return apiGetJson<Paged>(request, token, `/api/sifen/number-voiding?${query}`);
}

/** A rejected invoice and its voiding: `pending` (auto), `rejected`, `approved` or `resolved`. */
async function seedVoiding(
  request: APIRequestContext,
  token: string,
  kind: "pending" | "rejected" | "approved" | "resolved",
): Promise<Seeded> {
  const invoiceId = await createInvoice(request, token);
  await support(request, `${invoiceId}/simulate-sifen-rejection`);
  if (kind !== "pending") {
    await support(request, `${invoiceId}/fabricate-number-voiding-result/${kind === "approved"}`);
  }
  const detail = await apiGetJson<{ invoiceNumber: number }>(
    request,
    token,
    `/api/invoices/${invoiceId}`,
  );
  const found = await listVoidings(request, token, `filter=ALL&q=${detail.invoiceNumber}&size=50`);
  const event = found.content.find((e) => e.invoiceId === invoiceId);
  expect(event, "the voiding event of the invoice").toBeTruthy();
  if (kind === "resolved") {
    const res = await apiPostJsonStatus(request, token, `/api/sifen/number-voiding/${event!.id}/resolve`, {
      reasonCode: "NOT_APPLICABLE",
      detail: "Datos de prueba del e2e HU-84",
    });
    expect(res.status, res.text).toBe(200);
  }
  return { invoiceId, number: detail.invoiceNumber, eventId: event!.id };
}

function rowOf(page: Page, n: number): Locator {
  return page.getByTestId("sifen-number-voiding-row").filter({ hasText: new RegExp(`FACTURA ${n}(?!\\d)`) });
}

async function openList(page: Page) {
  await page.goto("/app/settings/sifen");
  await unfoldSifen(page, "numberVoiding");
  await expect(page.getByTestId("sifen-number-voiding-list")).toBeVisible();
}

/** Types in the search box and submits the form (Enter, like the project's other search fields). */
async function search(page: Page, text: string) {
  const input = page.getByTestId("sifen-number-voiding-search");
  await input.fill(text);
  await input.press("Enter");
}

test.describe("HU-84 · Lista compacta de numeración inutilizada", () => {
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

  test("AC1 · las pestañas muestran su cantidad, abre en «Para resolver» y cada una filtra su estado", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");
    const approved = await seedVoiding(request, token, "approved");
    const resolved = await seedVoiding(request, token, "resolved");
    const counts = (await listVoidings(request, token, "filter=ALL&size=1")).counts;

    await loginAsDemo(page);
    await openList(page);

    // Opens in «To resolve»; every tab carries the server's count.
    await expect(page.getByTestId("sifen-number-voiding-tab-ACTION")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("sifen-number-voiding-tab-ACTION")).toContainText("To resolve");
    for (const [tab, n] of [
      ["ACTION", counts.action],
      ["APPROVED", counts.approved],
      ["RESOLVED", counts.resolved],
      ["ALL", counts.all],
    ] as const) {
      await expect(page.getByTestId(`sifen-number-voiding-tab-${tab}-count`)).toHaveText(String(n));
    }
    expect(counts.all).toBe(counts.action + counts.approved + counts.resolved);

    // Each tab keeps only its own states (the search narrows the shared tenant down to our rows).
    const probe = async (tab: "ACTION" | "APPROVED" | "RESOLVED" | "ALL", n: number, shown: boolean) => {
      await selectVoidingTab(page, tab);
      await search(page, String(n));
      await expect(rowOf(page, n)).toHaveCount(shown ? 1 : 0);
    };
    await probe("ACTION", pending.number, true);
    await probe("ACTION", rejected.number, true);
    await probe("ACTION", approved.number, false);
    await probe("ACTION", resolved.number, false);
    await probe("APPROVED", approved.number, true);
    await probe("APPROVED", rejected.number, false);
    await probe("RESOLVED", resolved.number, true);
    await probe("RESOLVED", pending.number, false);
    await probe("ALL", pending.number, true);
    await probe("ALL", approved.number, true);
    await probe("ALL", resolved.number, true);
  });

  test("AC2 · el resumen dice cuántas faltan y el pliegue muestra esa misma cantidad", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    await seedVoiding(request, token, "pending");
    const body = await listVoidings(request, token, "filter=ALL&size=1");
    expect(body.counts.action).toBeGreaterThan(0);

    await loginAsDemo(page);
    await openList(page);

    const summary = page.getByTestId("sifen-number-voiding-summary");
    await expect(summary).toContainText(`${body.counts.action} to resolve`);
    await expect(summary).toContainText("next deadline");
    if (body.overdueActionCount > 0) {
      await expect(summary).toContainText(`${body.overdueActionCount} past`);
    } else {
      await expect(summary).not.toContainText("past");
    }
    await expect(page.getByTestId("sifen-fold-numberVoiding-count")).toHaveText(String(body.counts.action));
  });

  test("AC3 · cada número ocupa una línea, sin cuadros de texto; en móvil es una tarjeta con el botón a todo el ancho", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const rejected = await seedVoiding(request, token, "rejected");

    await loginAsDemo(page);
    await openList(page);
    await search(page, String(rejected.number));
    const row = rowOf(page, rejected.number);
    await expect(row).toBeVisible();
    await expect(row.getByText("Rejected", { exact: true })).toBeVisible();
    await expect(row.getByTestId("sifen-number-voiding-deadline")).toBeVisible();
    await expect(row.getByRole("button", { name: "Submit to SIFEN" })).toBeVisible();
    await expect(row.getByTestId("sifen-number-voiding-more")).toBeVisible();
    await expect(row.getByRole("textbox")).toHaveCount(0);
    // Compact: a row fits on one line of the desktop list (the old card was well over 150 px tall).
    expect((await row.boundingBox())!.height).toBeLessThan(110);

    // Mobile: the row becomes a short card with the full-width «Submit to SIFEN».
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row).toBeVisible();
    const rowBox = (await row.boundingBox())!;
    const buttonBox = (await row.getByRole("button", { name: "Submit to SIFEN" }).boundingBox())!;
    expect(buttonBox.width).toBeGreaterThan(rowBox.width * 0.6);
    expect(buttonBox.height).toBeGreaterThanOrEqual(44);
    expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test("AC4 · el buscador filtra al enviar (Enter), no al escribir, y dice cuando no encuentra nada", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const a = await seedVoiding(request, token, "rejected");
    await seedVoiding(request, token, "rejected");

    await loginAsDemo(page);
    await openList(page);
    await selectVoidingTab(page, "ALL");
    const countsBefore = (await listVoidings(request, token, "filter=ALL&size=1")).counts;
    const rowsBefore = await page.getByTestId("sifen-number-voiding-row").count();

    // Typing alone does not filter.
    await page.getByTestId("sifen-number-voiding-search").fill(String(a.number));
    await expect(page.getByTestId("sifen-number-voiding-row")).toHaveCount(rowsBefore);

    // Submitting (button) filters; the tab counts do not follow the search.
    await page.getByTestId("sifen-number-voiding-search-submit").click();
    await expect(page.getByTestId("sifen-number-voiding-row")).toHaveCount(1);
    await expect(rowOf(page, a.number)).toBeVisible();
    await expect(page.getByTestId("sifen-number-voiding-tab-ALL-count")).toHaveText(String(countsBefore.all));

    // By reason too, and Enter submits as well.
    await search(page, "e2e-sin-coincidencias-zzz");
    await expect(page.getByTestId("sifen-number-voiding-empty")).toHaveText(
      "No voiding matches the search.",
    );

    // Clearing the field and submitting brings the list back.
    await search(page, "");
    await expect(page.getByTestId("sifen-number-voiding-row").first()).toBeVisible();
  });

  test("AC5 · «Enviar a SIFEN» abre un diálogo con el motivo precargado que exige 5 caracteres", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const base = 8_000_000 + (Date.now() % 300_000);
    await apiPostJson(request, token, "/api/sifen/number-voiding", {
      rangeFrom: base,
      rangeTo: base,
      reason: "Número saltado por un error (HU-84)",
    });

    await loginAsDemo(page);
    await openList(page);
    await search(page, String(base));
    const row = rowOf(page, base);
    await expect(row).toBeVisible();

    const dialog = await openVoidingSendDialog(page, row);
    await expect(dialog.getByLabel("Reason")).toHaveValue("Número saltado por un error (HU-84)");

    // Too short: the rule is stated in red and nothing is sent.
    await dialog.getByLabel("Reason").fill("ab");
    await dialog.getByTestId("sifen-number-voiding-send-confirm").click();
    await expect(dialog.getByText("Enter a reason of at least 5 characters.")).toBeVisible();

    // Valid: the real (unreachable in e2e) attempt answers «temporary»; the dialog stays open to retry.
    await dialog.getByLabel("Reason").fill("Número saltado por un error (HU-84)");
    await dialog.getByTestId("sifen-number-voiding-send-confirm").click();
    await expect(dialog.getByTestId("sifen-number-voiding-no-response")).toContainText("This is temporary");
    await expect(dialog.getByRole("button", { name: "Retry sending" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(row.getByRole("button", { name: "Retry sending" })).toBeVisible();
  });

  test("AC6 · «Marcar como resuelta» y «Reabrir» están en el menú «⋯»; la fila cambia de pestaña", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");

    await loginAsDemo(page);
    await openList(page);

    // A pending one has no menu; a rejected one has «Mark as resolved».
    await search(page, String(pending.number));
    await expect(rowOf(page, pending.number)).toBeVisible();
    await expect(rowOf(page, pending.number).getByTestId("sifen-number-voiding-more")).toHaveCount(0);

    await search(page, String(rejected.number));
    const row = rowOf(page, rejected.number);
    await openVoidingRowMenu(row);
    await expect(page.getByTestId("sifen-number-voiding-resolve")).toHaveText("Mark as resolved");
    await page.getByTestId("sifen-number-voiding-resolve").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Details").fill("Ya la reporté desde el portal e-Kuatia");
    await dialog.getByTestId("sifen-number-voiding-resolve-confirm").click();
    await expect(dialog).toBeHidden();

    // It left «To resolve» and is now in «Resolved», where the menu offers «Reopen».
    await expect(rowOf(page, rejected.number)).toHaveCount(0);
    await selectVoidingTab(page, "RESOLVED");
    await search(page, String(rejected.number));
    const resolvedRow = rowOf(page, rejected.number);
    await expect(resolvedRow.getByText("Manually resolved", { exact: true })).toBeVisible();
    await openVoidingRowMenu(resolvedRow);
    await expect(page.getByTestId("sifen-number-voiding-reopen")).toHaveText("Reopen");
    await page.getByTestId("sifen-number-voiding-reopen").click();

    // Back in «To resolve».
    await expect(rowOf(page, rejected.number)).toHaveCount(0);
    await selectVoidingTab(page, "ACTION");
    await search(page, String(rejected.number));
    await expect(rowOf(page, rejected.number).getByText("Rejected", { exact: true })).toBeVisible();
  });

  test("AC7 · «Inutilizar números» es un botón arriba de la lista; el diálogo anticipa cuántos números se inutilizan", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    await seedVoiding(request, token, "pending");
    const from = 8_400_000 + (Date.now() % 300_000);

    await loginAsDemo(page);
    await openList(page);
    const open = page.getByTestId("sifen-number-voiding-manual-open");
    await expect(open).toHaveText(/Void numbers/);
    await expect(page.getByRole("button", { name: /Register a manual voiding/ })).toHaveCount(0);
    const openBox = (await open.boundingBox())!;
    const firstRowBox = (await page.getByTestId("sifen-number-voiding-row").first().boundingBox())!;
    expect(openBox.y).toBeLessThan(firstRowBox.y);

    const form = await openManualVoidingForm(page);
    await expect(page.getByTestId("sifen-number-voiding-manual-preview")).toHaveCount(0);
    await form.locator("#manual-range-from").fill(String(from));
    await form.locator("#manual-range-to").fill(String(from + 4));
    await expect(page.getByTestId("sifen-number-voiding-manual-preview")).toHaveText(
      `5 numbers will be voided: ${from} to ${from + 4}`,
    );
    await form.locator("#manual-range-to").fill(String(from));
    await expect(page.getByTestId("sifen-number-voiding-manual-preview")).toHaveText(
      `1 number will be voided: ${from}`,
    );
    await form.locator("#manual-range-to").fill(String(from + 2));
    await form.getByLabel("Reason").fill("Numeración saltada por un error del sistema");
    await page.getByRole("dialog").getByRole("button", { name: "Register voiding", exact: true }).click();

    await expect(page.getByTestId("sifen-number-voiding-manual-success")).toBeVisible();
    await search(page, String(from));
    await expect(rowOf(page, from)).toBeVisible();
    await expect(rowOf(page, from).getByText("Pending submission")).toBeVisible();
  });

  test("AC8 · la lista sigue paginada, con filas por página, sobre el resultado de la pestaña", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const base = 8_800_000 + (Date.now() % 100_000);
    for (let i = 0; i < 11; i++) {
      await apiPostJson(request, token, "/api/sifen/number-voiding", {
        rangeFrom: base + i * 10,
        rangeTo: base + i * 10,
        reason: `Rango no utilizado ${i} (HU-84 e2e)`,
      });
    }
    const counts = (await listVoidings(request, token, "filter=ACTION&size=1")).counts;
    expect(counts.action).toBeGreaterThanOrEqual(11);

    await loginAsDemo(page);
    await openList(page);
    const list = page.getByTestId("sifen-number-voiding-list");
    await expect(page.getByTestId("sifen-number-voiding-row")).toHaveCount(10);
    const pageSize = list.getByRole("combobox");
    await expect(pageSize.locator("option")).toHaveText(["10", "25", "50"]);
    await expect(list.getByText(new RegExp(`1–10 of ${counts.action}`))).toBeVisible();

    await list.getByRole("button", { name: "Next" }).click();
    await expect(list.getByText(new RegExp(`11–(20|${counts.action}) of ${counts.action}`))).toBeVisible();
    await pageSize.selectOption("25");
    // Changing the page size goes back to the first page and shows more rows at once.
    await expect(list.getByText(new RegExp(`1–${Math.min(25, counts.action)} of ${counts.action}`))).toBeVisible();
    await expect
      .poll(async () => page.getByTestId("sifen-number-voiding-row").count())
      .toBeGreaterThan(10);
  });

  test("AC9 · el servidor filtra por `filter` y `q` y responde los contadores", async ({ request }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");
    const approved = await seedVoiding(request, token, "approved");
    const resolved = await seedVoiding(request, token, "resolved");
    const ids = (body: Paged) => body.content.map((e) => e.id);
    const q = async (filter: string, n: number) =>
      ids(await listVoidings(request, token, `filter=${filter}&q=${n}&size=50`));

    expect(await q("ACTION", pending.number)).toContain(pending.eventId);
    expect(await q("ACTION", rejected.number)).toContain(rejected.eventId);
    expect(await q("ACTION", approved.number)).not.toContain(approved.eventId);
    expect(await q("APPROVED", approved.number)).toContain(approved.eventId);
    expect(await q("RESOLVED", resolved.number)).toContain(resolved.eventId);
    expect(await q("RESOLVED", pending.number)).not.toContain(pending.eventId);
    expect(await q("ALL", resolved.number)).toContain(resolved.eventId);

    // Missing or unknown filter behaves like ALL (backwards compatible); `q` narrows it.
    const all = await listVoidings(request, token, `q=${approved.number}&size=50`);
    expect(ids(all)).toContain(approved.eventId);
    const unknown = await listVoidings(request, token, `filter=NOPE&q=${approved.number}&size=50`);
    expect(ids(unknown)).toEqual(ids(all));

    // Counts are tenant-wide (not affected by `q`) and add up; the legacy pending fields remain.
    const total = await listVoidings(request, token, "filter=ALL&size=1");
    const narrowed = await listVoidings(request, token, `filter=ALL&q=${approved.number}&size=1`);
    expect(narrowed.counts).toEqual(total.counts);
    expect(total.counts.all).toBe(total.counts.action + total.counts.approved + total.counts.resolved);
    expect(total.counts.action).toBeGreaterThanOrEqual(2);
    expect(total.counts.approved).toBeGreaterThanOrEqual(1);
    expect(total.counts.resolved).toBeGreaterThanOrEqual(1);
    expect(total.overdueActionCount).toBeGreaterThanOrEqual(0);
    expect(total.pendingCount).toBeGreaterThanOrEqual(1);
    expect(total.soonestActionDeadline).toBeTruthy();
  });

  test("AC10 · el texto está en español y la lista se ve en tema oscuro", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    const rejected = await seedVoiding(request, token, "rejected");

    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await loginAsDemo(page);
    await openList(page);
    await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: /^es$/i }).click();
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);

    await expect(page.getByTestId("sifen-number-voiding-tab-ACTION")).toContainText("Para resolver");
    await expect(page.getByTestId("sifen-number-voiding-tab-APPROVED")).toContainText("Aprobadas");
    await expect(page.getByTestId("sifen-number-voiding-tab-RESOLVED")).toContainText("Resueltas");
    await expect(page.getByTestId("sifen-number-voiding-tab-ALL")).toContainText("Todas");
    await expect(page.getByTestId("sifen-number-voiding-manual-open")).toContainText("Inutilizar números");
    await expect(page.getByTestId("sifen-number-voiding-search")).toHaveAttribute(
      "placeholder",
      "Buscar por número o motivo",
    );
    await expect(page.getByTestId("sifen-number-voiding-summary")).toContainText("para resolver");

    await search(page, String(rejected.number));
    const row = rowOf(page, rejected.number);
    await expect(row.getByRole("button", { name: "Enviar a SIFEN" })).toBeVisible();
    await openVoidingRowMenu(row);
    await expect(page.getByTestId("sifen-number-voiding-resolve")).toHaveText("Marcar como resuelta");
    await page.keyboard.press("Escape");

    const form = await openManualVoidingForm(page);
    await form.locator("#manual-range-from").fill("8999000");
    await form.locator("#manual-range-to").fill("8999002");
    await expect(page.getByTestId("sifen-number-voiding-manual-preview")).toHaveText(
      "Se inutilizarán 3 números: 8999000 a 8999002",
    );
    await expect(page.getByRole("dialog").getByRole("button", { name: "Registrar inutilización" })).toBeVisible();
  });
});
