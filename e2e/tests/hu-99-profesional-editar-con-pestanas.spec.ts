import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { loginAsDemoApi, putProfessionalSchedules } from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import { openProfessionalMoreOptions, openProfessionalSchedule } from "../fixtures/catalog";
import { createProfessional } from "../fixtures/commissions";
import { professionalFormDialog } from "../fixtures/ui";

// HU-99 · «Editar profesional» con pestañas
//
//  1  tres pestañas y abre en «Details»
//  2  los días y el descanso solo en «Schedule and break»; «Edit» lleva ahí
//  3  correo, PIN y foto en «Access»
//  4  lo escrito se conserva al cambiar de pestaña
//  5  un error de otra pestaña lleva a esa pestaña
//  6  «Guardar» siempre a la vista (pie fijo) con el descanso abierto en 1440×900
//  7  celular sin scroll horizontal y tema oscuro legible

const SUFFIX = `${Date.now() % 100000}`;

test.describe("HU-99 · Editar profesional con pestañas", () => {
  let token: string;
  let n = 0;

  test.beforeAll(async ({ request }) => {
    token = await loginAsDemoApi(request);
  });

  async function newPro(request: APIRequestContext) {
    const pro = await createProfessional(request, token, `E2E Tabs ${SUFFIX} ${++n}`);
    await putProfessionalSchedules(request, token, pro.id, workingWeek());
    return pro;
  }

  async function openEdit(page: Page, proId: number, name: string) {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.locator("#professionals-inline-search").fill(name);
    await page.getByTestId(`prof-row-${proId}`).click();
    const dlg = professionalFormDialog(page);
    await expect(dlg).toBeVisible();
    return dlg;
  }

  test("AC1: tres pestañas y abre en «Details» con nombre, teléfono y resumen del horario", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.getByRole("tab")).toHaveText(["Details", "Schedule and break", "Access"]);
    await expect(dlg.getByTestId("prof-tab-data")).toHaveAttribute("aria-selected", "true");
    await expect(dlg.getByLabel("Full name")).toBeVisible();
    await expect(dlg.getByLabel("Phone")).toBeVisible();
    await expect(dlg.getByTestId("prof-schedule-summary")).toBeVisible();
    await expect(dlg.getByTestId("prof-schedule-toggle")).toHaveText("Edit");
  });

  test("AC2: los días y el descanso están solo en «Schedule and break»; «Edit» lleva ahí", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.getByTestId("prof-day-mon-row")).toHaveCount(0);
    await expect(dlg.getByTestId("prof-break-block")).toHaveCount(0);

    await dlg.getByTestId("prof-schedule-toggle").click();
    await expect(dlg.getByTestId("prof-tab-schedule")).toHaveAttribute("aria-selected", "true");
    await expect(dlg.getByTestId("prof-day-mon-row")).toBeVisible();
    await expect(dlg.getByTestId("prof-break-block")).toBeVisible();
    await expect(dlg.getByLabel("Full name")).toHaveCount(0);

    // The summary follows the break.
    await expect(dlg.getByTestId("prof-schedule-summary")).not.toContainText("13:00");
  });

  test("AC3: correo y PIN están en «Access», la foto en «Details» y ya no hay «More options»", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.getByText("More options")).toHaveCount(0);
    await expect(dlg.locator("#prof-email")).toHaveCount(0);
    // HU-101: the photo is not about signing in, so it lives with the other details.
    await expect(dlg.locator("#prof-photo-file")).toBeAttached();
    await openProfessionalMoreOptions(page);
    await expect(dlg.locator("#prof-email")).toBeVisible();
    await expect(dlg.locator("#prof-pin-enabled")).toBeAttached();
    await expect(dlg.locator("#prof-photo-file")).toHaveCount(0);
  });

  test("AC4: lo escrito se conserva al cambiar de pestaña", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await dlg.getByLabel(/Nickname/).fill("Cami");
    await openProfessionalSchedule(page);
    await openProfessionalMoreOptions(page);
    await dlg.getByTestId("prof-tab-data").click();
    await expect(dlg.getByLabel(/Nickname/)).toHaveValue("Cami");
  });

  test("AC5: un error de otra pestaña lleva a esa pestaña", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await openProfessionalMoreOptions(page);
    await dlg.locator("#prof-email").fill("correo-invalido");
    await dlg.getByTestId("prof-tab-data").click();
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByTestId("prof-tab-access")).toHaveAttribute("aria-selected", "true");
    await expect(dlg.locator("#prof-email")).toHaveAttribute("aria-invalid", "true");

    // A name left empty brings her back to «Details».
    await dlg.getByTestId("prof-tab-data").click();
    await dlg.getByLabel("Full name").fill("");
    await openProfessionalSchedule(page);
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByTestId("prof-tab-data")).toHaveAttribute("aria-selected", "true");
    await expect(dlg.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");
  });

  test("AC6: con el horario y el descanso abiertos en 1440×900 la ventana cabe y «Guardar» queda a la vista", async ({ page, request }) => {
    const pro = await newPro(request);
    await page.setViewportSize({ width: 1440, height: 900 });
    const dlg = await openEdit(page, pro.id, pro.name);
    await openProfessionalSchedule(page);
    const sw = dlg.getByTestId("prof-break-switch");
    if (!(await sw.isChecked())) await sw.evaluate((el: HTMLInputElement) => el.click());
    await expect(dlg.getByTestId("prof-break-start")).toBeVisible();
    const box = (await dlg.boundingBox())!;
    expect(box.y + box.height, "la ventana no se sale de la pantalla").toBeLessThanOrEqual(900 + 1);
    const save = (await dlg.getByTestId("prof-save").boundingBox())!;
    expect(save.y + save.height, "«Save» se ve sin bajar").toBeLessThanOrEqual(900);
  });

  test("AC7: en el celular no hay scroll horizontal y en tema oscuro las pestañas se leen", async ({ page, request }) => {
    const pro = await newPro(request);
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.setViewportSize({ width: 390, height: 800 });
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    for (const k of ["data", "schedule", "access"]) {
      const tab = dlg.getByTestId(`prof-tab-${k}`);
      const box = (await tab.boundingBox())!;
      expect(box.height, `${k}: alto táctil`).toBeGreaterThanOrEqual(44);
      const colors = await tab.evaluate((el) => {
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
      expect(colors.text, `${k}: el texto no se pierde en el fondo`).not.toBe(colors.bg);
    }
  });
});
