import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiPostJson } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";
import { openCashPanel } from "../fixtures/billing";

/**
 * HU-150 · Detalle de la caja: el diálogo no se mueve al cambiar de filtro.
 * requirements/user_stories/HU-150-detalle-caja-no-se-mueve.md
 *
 * Cobertura:
 *  AC1  cambiar de filtro o buscar no cambia la posición ni el alto del diálogo ni de los botones de filtro
 *  AC2  con pocas filas, «Total» queda al pie de la tabla
 *  AC3  una lista más larga hace crecer el diálogo una vez y no vuelve a achicarse (lo cubre el AC1 al volver a «Todos»)
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Caja fija", { commissionsEnabled: false });
});

async function postInvoice(request: APIRequestContext, client: string, method: "CASH" | "DEBIT_CARD", tip = 0) {
  return apiPostJson<{ id: number }>(request, w.adminToken, "/api/invoices", {
    clientId: null,
    clientDisplayName: client,
    clientRucOverride: null,
    discountType: "NONE",
    discountValue: null,
    lines: [
      {
        serviceId: w.service.id,
        description: w.service.name,
        quantity: 1,
        unitPrice: 110000,
        discountType: null,
        discountValue: null,
        professionalId: w.ana.id,
      },
    ],
    tips: tip > 0 ? [{ professionalId: w.ana.id, amount: tip }] : [],
    payments: [
      {
        method,
        amount: 110000 + tip,
        cardBrand: method === "DEBIT_CARD" ? "VISA" : null,
        cardBrandOtherDescription: null,
      },
    ],
  });
}

async function openDetail(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/billing");
  await openCashPanel(page);
  await page.getByTestId("cash-open-detail").click();
  await expect(page.getByTestId("cash-detail-modal")).toBeVisible();
  await expect(page.getByTestId("cash-detail-loading")).toHaveCount(0);
}

/** What must not move: the dialog (top and height), its title and the filter chips. */
async function layout(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Register invoices" });
  const [d, title, chip, search] = [
    (await dialog.boundingBox())!,
    (await dialog.getByRole("heading", { name: "Register invoices" }).boundingBox())!,
    (await page.getByTestId("cash-detail-filter-all").boundingBox())!,
    (await page.getByTestId("cash-detail-search").boundingBox())!,
  ];
  return { dialogY: d.y, dialogH: d.height, titleY: title.y, chipY: chip.y, searchY: search.y };
}

async function filtersDoNotMoveTheDialog(page: Page, request: APIRequestContext, viewport: { width: number; height: number }) {
  await postInvoice(request, "Ana Efectivo Propina", "CASH", 10000);
  await postInvoice(request, "Beatriz Tarjeta", "DEBIT_CARD");
  await postInvoice(request, "Carla Efectivo", "CASH");
  await postInvoice(request, "Diana Efectivo", "CASH");
  await postInvoice(request, "Elena Efectivo", "CASH");

  await page.setViewportSize(viewport);
  await openDetail(page);
  const rows = page.getByTestId("cash-detail-row");
  await expect(rows).toHaveCount(5);
  const base = await layout(page);

  const same = async (label: string) => {
    const now = await layout(page);
    for (const key of Object.keys(base) as (keyof typeof base)[]) {
      expect(Math.abs(now[key] - base[key]), `${label}: ${key} no cambia (antes ${base[key]}, ahora ${now[key]})`).toBeLessThanOrEqual(1);
    }
  };

  // AC1 — each filter leaves a different number of rows; nothing moves.
  await page.getByTestId("cash-detail-filter-card").click();
  await expect(rows).toHaveCount(1);
  await same("Tarjeta");
  // AC2 — with a single row the «Total» row stays at the foot of the table (not right under that row).
  const total = (await page.getByTestId("cash-detail-total").boundingBox())!;
  const only = (await rows.first().boundingBox())!;
  expect(total.y - (only.y + only.height)).toBeGreaterThan(40);

  await page.getByTestId("cash-detail-filter-withTip").click();
  await expect(rows).toHaveCount(1);
  await same("Con propina");

  await page.getByTestId("cash-detail-filter-cash").click();
  await expect(rows).toHaveCount(4);
  await same("Efectivo");

  // Searching for something that is not there leaves the «no results» message and still nothing moves.
  await page.getByTestId("cash-detail-search").fill("zzzz-no-existe");
  await expect(page.getByTestId("cash-detail-empty-filtered")).toBeVisible();
  await same("Búsqueda sin resultados");
  await page.getByTestId("cash-detail-search").fill("");

  // AC3 — back to «Todos»: the dialog is the same size it started with.
  await page.getByTestId("cash-detail-filter-all").click();
  await expect(rows).toHaveCount(5);
  await same("Todos");
}

test("AC1/AC2/AC3 · escritorio: cambiar de filtro o buscar no mueve el diálogo, y «Total» queda al pie", async ({ page, request }) => {
  test.setTimeout(120_000);
  await filtersDoNotMoveTheDialog(page, request, { width: 1280, height: 900 });
});

test("AC1 · celular (390 px): tampoco se mueve al cambiar de filtro", async ({ page, request }) => {
  test.setTimeout(120_000);
  await filtersDoNotMoveTheDialog(page, request, { width: 390, height: 844 });
});
