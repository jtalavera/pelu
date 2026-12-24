import { expect, test, type Page } from "@playwright/test";
import { loginAsDemoApi } from "../fixtures/api";
import { businessTomorrow } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import { createClosureApi, deleteClosureApi } from "../fixtures/booking";

/**
 * HU-130 · Un cierre del salón no muestra su motivo en ningún lado
 * (requirements/user_stories/HU-130-cierre-salon-sin-motivo.md).
 * El aviso al agendar sobre un cierre («¿Agendar igual?», AC1) está en rsv-01b-bloqueos-en-calendario.spec.ts (AC5).
 */
test.use({ timezoneId: "America/Asuncion" });
test.describe.configure({ mode: "serial" });

const TOMORROW = businessTomorrow();
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const TOMORROW_KEY = WEEKDAYS[new Date(`${TOMORROW}T12:00:00Z`).getUTCDay()];

let token: string;
let closureId: number;

test.beforeAll(async ({ request }) => {
  token = await loginAsDemoApi(request);
  // «Training» is the reason the old screens showed: if it leaks anywhere the tests below say so.
  const closure = await createClosureApi(request, token, { allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "TRAINING" });
  closureId = closure.id;
});

test.afterAll(async ({ request }) => {
  await deleteClosureApi(request, token, closureId).catch(() => undefined);
});

async function openWeekWithTomorrow(page: Page) {
  await page.goto("/app/calendar?view=week");
  const column = page.getByTestId(`calendar-day-col-${TOMORROW_KEY}`);
  await expect(page.getByTestId("calendar-range-label")).toBeVisible();
  if (TOMORROW_KEY === "mon") await page.getByRole("button", { name: "Next week" }).click();
  await expect(column).toBeVisible();
}

test("AC2 · el aviso del calendario y el sombreado dicen «Todo el salón» y «No disponible», sin el motivo", async ({ page }) => {
  await loginAsDemo(page);
  await openWeekWithTomorrow(page);

  const banner = page.getByTestId(`calendar-block-closure-${closureId}`);
  await expect(banner).toContainText("Whole salon");
  await expect(banner).toContainText("Not available");
  await expect(banner).not.toContainText("Training");

  const shade = page.getByTestId(`calendar-block-shade-closure-${closureId}-${TOMORROW_KEY}`);
  await expect(shade).toBeAttached();
  const title = (await shade.getAttribute("title")) ?? "";
  expect(title).toContain("Whole salon");
  expect(title).not.toContain("Training");
});

test("AC3 · la lista de Ausencias y cierres muestra el cierre sin motivo", async ({ page }) => {
  await loginAsDemo(page);
  await page.goto("/app/settings/time-off");
  const list = page.getByTestId("time-off-closure-list");
  const row = list.locator("li", { hasText: "Whole salon" }).first();
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Training");
  await expect(row).not.toContainText("Other");
});

test("AC4 · el formulario de un cierre no pide motivo; el de una ausencia sí", async ({ page }) => {
  await loginAsDemo(page);
  await page.goto("/app/settings/time-off");

  await page.getByTestId("time-off-new-closure").click();
  await expect(page.getByTestId("time-off-form").getByLabel("Reason")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByTestId("time-off-new-absence").click();
  await expect(page.getByTestId("time-off-form").getByLabel("Reason")).toBeVisible();
  await page.keyboard.press("Escape");

  // From the calendar the same form switches between both: the reason goes away with «Whole salon».
  await page.goto("/app/calendar");
  await page.getByTestId("calendar-block-time").click();
  const form = page.getByTestId("time-off-form");
  await expect(form.getByLabel("Reason")).toBeVisible();
  await form.getByLabel("Applies to").selectOption("closure");
  await expect(form.getByLabel("Reason")).toHaveCount(0);
  await form.getByLabel("Applies to").selectOption("absence");
  await expect(form.getByLabel("Reason")).toBeVisible();
});
