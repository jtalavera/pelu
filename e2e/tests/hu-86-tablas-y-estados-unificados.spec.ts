import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import {
  apiBaseUrl,
  apiGetJson,
  loginPlatformAdminApi,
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
import { loginAsDemo, loginAsPlatformAdmin } from "../fixtures/auth";
import { ONLINE_BOOKING_FLAG, setBookingFlagGlobally } from "../fixtures/booking";
import { putSalonQuota, resetQuotas } from "../fixtures/quotas";
import {
  selectVoidingTab,
  unfoldSifen,
} from "../fixtures/ui";

const DEMO_TENANT_ID = 1;
const SIFEN_FLAG_KEY = "SIFEN_ELECTRONIC_INVOICING";
const SUPPORT = "/api/admin/sifen-test-support/invoices";

// HU-86 · Tablas y estados con un solo formato. Cubre los criterios con la numeración inutilizada
// (Configuración → SIFEN, tenant demo) y «Cupos mensuales» (Plataforma). Como en HU-84, los resultados
// de SIFEN se fabrican con los endpoints e2e de sifen-test-support y cada test ubica SUS filas por número,
// porque el tenant demo es compartido. El criterio 5 (Reservas online → Compartir) lo cubre
// `rsv-a6c-compartir-qr-y-origen.spec.ts`, que ya siembra reservas por origen.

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
      detail: "Datos de prueba del e2e HU-86",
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

const TENANT_ID = 1;

test.describe("HU-86 · Tablas y estados con un solo formato", () => {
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

  test("AC1 · «Aprobadas» tiene 4 columnas, sin columna de acción vacía, y una línea por fila", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const approved = await seedVoiding(request, token, "approved");
    await loginAsDemo(page);
    await openList(page);
    await selectVoidingTab(page, "APPROVED");
    await search(page, String(approved.number));

    const table = page.getByTestId("sifen-number-voiding-table");
    await expect(table.locator("thead th")).toHaveText(["Document", "Status", "SIFEN response", "Date"]);
    const row = rowOf(page, approved.number);
    await expect(row).toBeVisible();
    await expect(row.getByTestId("sifen-number-voiding-submit")).toHaveCount(0);
    await expect(row.getByTestId("sifen-number-voiding-more")).toHaveCount(0);
    const box = (await row.boundingBox())!;
    expect(box.height, "una sola línea por fila").toBeLessThanOrEqual(56);
  });

  test("AC1 · con acciones, el plazo va bajo el estado y la tabla no se desborda (envío y «⋯» a la vista)", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const rejected = await seedVoiding(request, token, "rejected");
    await loginAsDemo(page);
    await openList(page);
    await search(page, String(rejected.number));

    const table = page.getByTestId("sifen-number-voiding-table");
    const row = rowOf(page, rejected.number);
    await expect(row).toBeVisible();
    await expect(page.getByTestId("sifen-number-voiding-row")).toHaveCount(1); // the search has been applied
    // The deadline sits under the status pill (second cell), not in a column of its own.
    await expect(row.locator("td").nth(1).getByTestId("sifen-number-voiding-deadline")).toBeVisible();
    await expect(table.locator("thead th")).toHaveCount(5);
    // Nothing is cut off: the table fits its box and the actions are inside it.
    const wrapper = table.locator("xpath=..");
    const sizes = await wrapper.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(sizes.scroll, "sin desplazamiento horizontal").toBeLessThanOrEqual(sizes.client);
    const wrapBox = (await wrapper.boundingBox())!;
    for (const id of ["sifen-number-voiding-submit", "sifen-number-voiding-more"]) {
      const box = (await row.getByTestId(id).boundingBox())!;
      expect(box.x + box.width, `${id} dentro de la tabla`).toBeLessThanOrEqual(wrapBox.x + wrapBox.width + 1);
    }
  });

  test("AC2 · pendiente = ámbar, rechazada = rojo, aprobada = verde, resuelta a mano = gris, con la misma forma", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const pending = await seedVoiding(request, token, "pending");
    const rejected = await seedVoiding(request, token, "rejected");
    const approved = await seedVoiding(request, token, "approved");
    const resolved = await seedVoiding(request, token, "resolved");
    await loginAsDemo(page);
    await openList(page);
    await selectVoidingTab(page, "ALL");

    const expected: Array<[Seeded, string]> = [
      [pending, "warning"],
      [rejected, "danger"],
      [approved, "success"],
      [resolved, "neutral"],
    ];
    const shapes = new Set<string>();
    for (const [seeded, tone] of expected) {
      await search(page, String(seeded.number));
      const pill = rowOf(page, seeded.number).locator("[data-status-tone]").first();
      await expect(pill, `tono de la FACTURA ${seeded.number}`).toHaveAttribute("data-status-tone", tone);
      // The same pill everywhere: 12 px text, bold, with a coloured dot.
      const shape = await pill.evaluate((el) => {
        const cs = getComputedStyle(el);
        return `${cs.fontSize}/${Number(cs.fontWeight) >= 600 ? "bold" : "regular"}/${el.querySelectorAll("span[aria-hidden]").length}`;
      });
      shapes.add(shape);
    }
    expect([...shapes], "una sola forma de estado").toEqual(["12px/bold/1"]);
  });

  test("AC4 · en móvil las filas de la numeración inutilizada pasan a tarjetas cortas", async ({
    page,
    request,
  }) => {
    const token = await loginAsDemoApi(request);
    const rejected = await seedVoiding(request, token, "rejected");
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsDemo(page);
    await openList(page);
    await search(page, String(rejected.number));
    await expect(page.getByTestId("sifen-number-voiding-cards")).toBeVisible();
    await expect(page.getByTestId("sifen-number-voiding-table")).toHaveCount(0);
    const card = rowOf(page, rejected.number);
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(box.width, "la tarjeta cabe en la pantalla").toBeLessThanOrEqual(390);
  });

  test("AC6 · en tema oscuro el estado y la tabla se leen", async ({ page, request }) => {
    const token = await loginAsDemoApi(request);
    const approved = await seedVoiding(request, token, "approved");
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await loginAsDemo(page);
    await openList(page);
    await selectVoidingTab(page, "APPROVED");
    await search(page, String(approved.number));
    const pill = rowOf(page, approved.number).locator("[data-status-tone]").first();
    await expect(pill).toBeVisible();
    const colors = await pill.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { color: cs.color, background: cs.backgroundColor };
    });
    expect(colors.color, "el texto no se pierde en el fondo").not.toBe(colors.background);
    await expect(page.getByTestId("sifen-number-voiding-table").locator("thead th").first()).toBeVisible();
  });
});

test.describe("HU-86 · Cupos mensuales con la tabla estándar", () => {
  let platformToken: string;

  test.beforeAll(async ({ request }) => {
    platformToken = await loginPlatformAdminApi(request);
  });
  test.beforeEach(async ({ request }) => {
    await resetQuotas(request, platformToken, TENANT_ID);
  });
  test.afterAll(async ({ request }) => {
    await resetQuotas(request, platformToken, TENANT_ID);
  });

  async function openQuotas(page: Page) {
    await loginAsPlatformAdmin(page);
    await page.goto("/platform/quotas");
    await expect(page.getByTestId("platform-quotas")).toBeVisible({ timeout: 15_000 });
  }

  test("AC3 · «Cupos mensuales» usa la tabla estándar y los estados «Sin cupo» (gris) y «Dentro del cupo» (verde)", async ({
    page,
    request,
  }) => {
    expect((await putSalonQuota(request, platformToken, TENANT_ID, 0, 1_000_000)).ok()).toBeTruthy();
    await openQuotas(page);

    const table = page.getByTestId("quotas-table");
    await expect(table.locator("thead th").first()).toHaveText("Salon");
    const row = page.getByTestId(`quota-row-${TENANT_ID}`);
    await expect(row).toHaveAttribute("data-over", "false");
    const box = (await row.boundingBox())!;
    expect(box.height, "una sola línea de datos por fila").toBeLessThanOrEqual(64);

    const whatsapp = page.getByTestId(`quota-whatsapp-${TENANT_ID}`);
    await expect(whatsapp).toHaveAttribute("data-status", "none");
    await expect(whatsapp.locator("[data-status-tone]")).toHaveAttribute("data-status-tone", "neutral");
    await expect(whatsapp).toContainText("No quota");
    const invoices = page.getByTestId(`quota-invoices-${TENANT_ID}`);
    await expect(invoices).toHaveAttribute("data-status", "ok");
    await expect(invoices.locator("[data-status-tone]")).toHaveAttribute("data-status-tone", "success");
    await expect(invoices).toContainText("Within quota");
  });

  test("AC4 · en móvil cada salón de «Cupos mensuales» es una tarjeta con su botón de edición", async ({
    page,
    request,
  }) => {
    expect((await putSalonQuota(request, platformToken, TENANT_ID, 0, 0)).ok()).toBeTruthy();
    await page.setViewportSize({ width: 390, height: 844 });
    await openQuotas(page);
    await expect(page.getByTestId("quotas-table")).toBeVisible();
    await expect(page.locator("table[data-testid='quotas-table']")).toHaveCount(0);
    const card = page.getByTestId(`quota-row-${TENANT_ID}`);
    await expect(card).toBeVisible();
    await expect(card.getByTestId(`quota-edit-${TENANT_ID}`)).toBeVisible();
  });
});

test.describe("HU-86 · El menú de Configuración no se mueve al cambiar de sección", () => {
  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, true);
  });
  test.afterAll(async ({ request }) => {
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, SIFEN_FLAG_KEY, false);
    await setTenantFeatureFlag(request, DEMO_TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  test("AC7 · la lista queda en el mismo lugar al abrir cada sección (incluida «Reservas online»)", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    const business = page.getByTestId("settings-nav-business");
    await expect(business).toBeVisible();
    const origin = (await business.boundingBox())!;
    // The page keeps room for the scrollbar, so a long and a short section sit the same way.
    expect(await page.evaluate(() => document.documentElement.style.scrollbarGutter)).toBe("stable");

    for (const id of ["booking", "time-off", "devices", "fiscal-stamp", "taxes", "sifen", "audit", "business"]) {
      await page.getByTestId(`settings-nav-${id}`).click();
      await expect(page.getByTestId("settings-section-title")).toBeVisible();
      await expect(page.getByTestId(`settings-nav-${id}`)).toHaveAttribute("aria-current", "page");
      const box = (await business.boundingBox())!;
      expect(box.x, `la lista no se mueve en horizontal al abrir «${id}»`).toBeCloseTo(origin.x, 0);
      expect(box.width, `la lista no cambia de ancho al abrir «${id}»`).toBeCloseTo(origin.width, 0);
    }
  });
});
