import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { loginAsDemoApi, setTenantFeatureFlag } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { ONLINE_BOOKING_FLAG, putBookingCatalogApi, resetBookingSettings, setBookingFlagGlobally } from "../fixtures/booking";
import { openBookingTab } from "../fixtures/ui";

// HU-92 · Configuración → Reservas online → «Reglas»: tres tarjetas con números con − / + y, al lado, el resumen
// «Así lo ven tus clientas» que se actualiza al escribir. requirements/user_stories/HU-92-reservas-online-reglas-con-resumen.md
//
//  1  tres tarjetas con icono + resumen al lado         6  cancelación: plazo (0 = hasta el momento) y política
//  2  números con − / + y la unidad; el resumen cambia  7  guardar y recargar conserva los valores
//  3  separación entre horarios: 15 / 30 / 60 (botones) 8  móvil: el resumen va primero y se pliega; sin scroll
//  4  un número inválido: resumen avisa y no se guarda     horizontal; botones de 44 px
//  5  tiempo para responder solo con aprobación manual  9  tema oscuro

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("HU-92 · «Reglas» con resumen en vivo", () => {
  let token: string;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
  });

  test.beforeEach(async ({ request }) => {
    await reset(request);
  });

  test.afterAll(async ({ request }) => {
    await reset(request);
    await setBookingFlagGlobally(request, false);
  });

  async function reset(request: APIRequestContext) {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
  }

  async function openRules(page: Page) {
    await loginAsDemo(page);
    await page.goto("/app/settings/booking"); // straight to the screen: on a phone the settings list is not on screen
    await expect(page.getByTestId("booking-settings-page")).toBeVisible();
    await openBookingTab(page, "rules");
    await expect(page.getByTestId("booking-rules")).toBeVisible();
  }

  /** The switch's input is visually hidden: click the label that wraps it, only when it must change. */
  async function chooseApproval(page: Page, mode: "manual" | "auto") {
    const input = page.getByTestId(`booking-approval-${mode}`);
    if (!(await input.isChecked())) await page.locator("label", { has: input }).click();
    await expect(input).toBeChecked();
  }

  const num = (page: Page, label: string) => page.getByLabel(label, { exact: true });
  const headline = (page: Page) => page.getByTestId("booking-rules-summary-headline");
  const summaryList = (page: Page) => page.getByTestId("booking-rules-summary-list");

  // ── 1 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC1: tres tarjetas con su título y, al lado, el resumen «As your clients see it»", async ({ page }) => {
    await openRules(page);
    for (const [id, title] of [
      ["booking-rules-section", "When it can be booked"],
      ["booking-approval-section", "Approval"],
      ["booking-cancel-section", "Cancellation by the client"],
    ] as const) {
      const card = page.getByTestId(id);
      await expect(card).toBeVisible();
      await expect(card.getByRole("heading", { name: title })).toBeVisible();
      await expect(card.locator("svg").first()).toBeVisible(); // the header icon
    }
    const summary = page.getByTestId("booking-rules-summary");
    await expect(summary.getByRole("heading", { name: "As your clients see it" })).toBeVisible();
    await expect(headline(page)).toHaveText("She can book from 2 hours from now up to 30 days from now.");
    await expect(page.getByTestId("booking-rules-timeline")).toBeVisible();

    // On a desktop the summary is a column at the right of the cards.
    const cards = await page.getByTestId("booking-rules-section").boundingBox();
    const side = await summary.boundingBox();
    expect(cards && side).toBeTruthy();
    expect(side!.x).toBeGreaterThan(cards!.x + cards!.width - 1);
  });

  // ── 2 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC2: los números tienen − / + y la unidad dentro; el resumen cambia al escribir", async ({ page }) => {
    await openRules(page);
    await expect(num(page, "Minimum notice")).toHaveValue("2");
    await expect(page.getByTestId("booking-rules-section")).toContainText("hours");
    await expect(page.getByTestId("booking-rules-section")).toContainText("days");

    await page.getByTestId("booking-min-notice-plus").click();
    await expect(num(page, "Minimum notice")).toHaveValue("3");
    await expect(headline(page)).toContainText("3 hours from now");
    await page.getByTestId("booking-min-notice-minus").click();
    await page.getByTestId("booking-min-notice-minus").click();
    await expect(num(page, "Minimum notice")).toHaveValue("1");
    await expect(headline(page)).toContainText("1 hour from now");
    await page.getByTestId("booking-min-notice-minus").click();
    await expect(headline(page)).toContainText("from right now");
    await expect(page.getByTestId("booking-min-notice-minus")).toBeDisabled(); // never below the minimum

    await num(page, "How many days ahead").fill("90");
    await expect(headline(page)).toContainText("90 days from now");
    await expect(page.getByTestId("booking-rules-timeline")).toContainText("+90 days");

    await num(page, "Future appointments per phone").fill("20");
    await expect(page.getByTestId("booking-max-future-plus")).toBeDisabled(); // never above the maximum
    await expect(summaryList(page)).toContainText("Up to 20 future appointments per phone.");
  });

  // ── 3 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC3: la separación entre horarios son tres botones (15 / 30 / 60 min) y el resumen la repite", async ({ page }) => {
    await openRules(page);
    for (const minutes of [15, 30, 60]) await expect(page.getByTestId(`booking-step-minutes-${minutes}`)).toBeAttached();
    await page.locator("label", { has: page.getByTestId("booking-step-minutes-15") }).click();
    await expect(page.getByTestId("booking-step-minutes-15")).toBeChecked();
    await expect(summaryList(page)).toContainText("every 15 minutes");
    await page.locator("label", { has: page.getByTestId("booking-step-minutes-60") }).click();
    await expect(page.getByTestId("booking-step-minutes-15")).not.toBeChecked();
    await expect(summaryList(page)).toContainText("every 60 minutes");
  });

  // ── 4 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC4: un número inválido lo avisa el resumen y no se guarda; el error dice la regla y un ejemplo", async ({ page }) => {
    await openRules(page);
    await num(page, "How many days ahead").fill("abc");
    await expect(page.getByTestId("booking-rules-summary-invalid")).toBeVisible();
    await expect(headline(page)).toHaveCount(0);
    await num(page, "Minimum notice").fill("999");
    await page.getByTestId("booking-save").click();
    await expect(page.getByText(/between 0 and 168\. Example: 2/)).toBeVisible();
    await expect(page.getByText(/between 1 and 365\. Example: 30/)).toBeVisible();
    await expect(num(page, "Minimum notice")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("booking-saved")).toHaveCount(0);
    await num(page, "How many days ahead").fill("30");
    await num(page, "Minimum notice").fill("2");
    await expect(page.getByTestId("booking-rules-summary-invalid")).toHaveCount(0);
  });

  // ── 5 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC5: «Time to answer» solo existe con aprobación manual y el resumen cuenta cada caso", async ({ page }) => {
    await openRules(page);
    await chooseApproval(page, "manual");
    await expect(num(page, "Time to answer")).toBeVisible();
    await num(page, "Time to answer").fill("6");
    await expect(summaryList(page)).toContainText("Your approval: you have 6 hours to answer.");
    await chooseApproval(page, "auto");
    await expect(num(page, "Time to answer")).toHaveCount(0);
    await expect(summaryList(page)).toContainText("The booking is confirmed right away.");

    await page.locator("label", { has: page.getByTestId("booking-any-professional") }).click();
    await expect(summaryList(page)).toContainText("She can pick «Any»");
  });

  // ── 6 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC6: cancelación: el plazo (0 = hasta el momento del turno) y la política se reflejan en el resumen", async ({ page }) => {
    await openRules(page);
    await num(page, "Time limit to cancel or reschedule").fill("12");
    await expect(summaryList(page)).toContainText("She can cancel or reschedule up to 12 hours before.");
    await num(page, "Time limit to cancel or reschedule").fill("0");
    await expect(summaryList(page)).toContainText("She can cancel or reschedule up to the appointment time.");
    await expect(summaryList(page)).not.toContainText("cancellation policy is shown");
    await page.getByLabel("Cancellation policy (optional)").fill("Avisá con un día de anticipación.");
    await expect(summaryList(page)).toContainText("Your cancellation policy is shown to her.");
  });

  // ── 7 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC7: guardar y recargar conserva todos los valores", async ({ page }) => {
    await openRules(page);
    await num(page, "Minimum notice").fill("6");
    await num(page, "How many days ahead").fill("60");
    await page.locator("label", { has: page.getByTestId("booking-step-minutes-15") }).click();
    await num(page, "Future appointments per phone").fill("5");
    await chooseApproval(page, "manual");
    await num(page, "Time to answer").fill("8");
    await num(page, "Time limit to cancel or reschedule").fill("24");
    await page.getByLabel("Cancellation policy (optional)").fill("Avisá con un día de anticipación.");
    await page.getByTestId("booking-save").click();
    await expect(page.getByTestId("booking-saved")).toBeVisible();

    await page.reload();
    await openBookingTab(page, "rules");
    await expect(num(page, "Minimum notice")).toHaveValue("6");
    await expect(num(page, "How many days ahead")).toHaveValue("60");
    await expect(page.getByTestId("booking-step-minutes-15")).toBeChecked();
    await expect(num(page, "Future appointments per phone")).toHaveValue("5");
    await expect(page.getByTestId("booking-approval-manual")).toBeChecked();
    await expect(num(page, "Time to answer")).toHaveValue("8");
    await expect(num(page, "Time limit to cancel or reschedule")).toHaveValue("24");
    await expect(page.getByLabel("Cancellation policy (optional)")).toHaveValue("Avisá con un día de anticipación.");
    await expect(headline(page)).toContainText("6 hours from now up to 60 days from now");
  });

  // ── 8 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC8: en el móvil el resumen va primero y se pliega; sin scroll horizontal y con botones de 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openRules(page);
    const summary = await page.getByTestId("booking-rules-summary").boundingBox();
    const firstCard = await page.getByTestId("booking-rules-section").boundingBox();
    expect(summary!.y).toBeLessThan(firstCard!.y); // the summary comes first

    await expect(headline(page)).toBeVisible();
    await expect(summaryList(page)).toBeHidden();
    const toggle = page.getByTestId("booking-rules-summary-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(summaryList(page)).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(summaryList(page)).toBeHidden();

    for (const id of ["booking-min-notice-minus", "booking-min-notice-plus", "booking-horizon-plus"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.width, id).toBeGreaterThanOrEqual(44);
      expect(box!.height, id).toBeGreaterThanOrEqual(44);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ── 9 ───────────────────────────────────────────────────────────────────────────────────────

  test("AC9: en tema oscuro el resumen y los números se leen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await openRules(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    const contrast = (locator: ReturnType<Page["getByTestId"]>) =>
      locator.first().evaluate((el) => {
        const text = getComputedStyle(el).color;
        let node: Element | null = el;
        let bg = "rgba(0, 0, 0, 0)";
        while (node) {
          const c = getComputedStyle(node).backgroundColor;
          if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
            bg = c;
            break;
          }
          node = node.parentElement;
        }
        return { text, bg };
      });
    const h = await contrast(headline(page));
    expect(h.text, "el titular del resumen no se pierde en el fondo").not.toBe(h.bg);
    const l = await contrast(summaryList(page));
    expect(l.text).not.toBe(l.bg);
    await expect(page.getByTestId("booking-min-notice-plus")).toBeVisible();
  });
});
