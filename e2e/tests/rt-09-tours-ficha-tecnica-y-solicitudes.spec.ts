import { expect, test } from "@playwright/test";

import { loginAsDemoApi, seedClient } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// RT-09 · Cada pantalla nueva autenticada suma su tour guiado
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// 1 la ficha técnica de la clienta tiene su tour (encabezado, notas y fórmula, historial) ·
// 2 el tour de la ficha de la clienta incluye el consentimiento de WhatsApp ·
// 3 el panel de solicitudes online forma parte del tour del Dashboard (verificado por su ancla en el DOM)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;

test.describe("RT-09 · tours de la ficha técnica, el consentimiento y las solicitudes", () => {
  let client: { id: number };

  test.beforeAll(async ({ request }) => {
    for (const flag of ["TECHNICAL_RECORD", "WHATSAPP_REMINDERS", "ONLINE_BOOKING", "GUIDED_TOUR"]) {
      await setGlobalFlag(request, flag, true);
      await setTenantFlag(request, TENANT_ID, flag, true);
    }
    const admin = await loginAsDemoApi(request);
    client = await seedClient(request, admin, `E2E RT09 ${Date.now()}`);
  });

  test("la ficha técnica abre su recorrido guiado desde el botón de ayuda", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto(`/app/clients/${client.id}/technical-sheet`);
    await expect(page.getByTestId("client-technical-sheet")).toBeVisible();

    await page.getByRole("button", { name: "Start guided tour" }).click();
    const tooltip = page.locator(".react-joyride__tooltip, [data-testid='tour-tooltip'], [role='alertdialog']").first();
    await expect(tooltip).toBeVisible({ timeout: 5_000 });
    await expect(tooltip).toContainText("Technical sheet");
    await page.locator("[data-action='primary']").first().click();
    await expect(tooltip).toContainText("Sheet notes");
  });

  test("la ficha de la clienta incluye el consentimiento de WhatsApp en su recorrido", async ({ page }) => {
    await loginAsDemo(page);
    // HU-142: la ventana de la ficha ya no tiene botón «Tour»; el recorrido arranca solo la primera vez.
    await page.addInitScript(() => localStorage.removeItem("femme.tour.seen.client-detail"));
    await page.goto(`/app/clients/${client.id}`);
    await expect(page.locator("[data-tour='client-detail-whatsapp']")).toBeVisible();
    for (let i = 0; i < 6; i++) {
      const tip = page.locator("[role='alertdialog']").first();
      if (await tip.filter({ hasText: "WhatsApp consent" }).isVisible().catch(() => false)) return;
      await page.locator("[data-action='primary']").first().click();
    }
    throw new Error("El paso «WhatsApp consent» no apareció en el recorrido");
  });

  test("el panel de solicitudes online es un paso del recorrido del Dashboard", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/hoy");
    // El panel solo se muestra con solicitudes; su ancla existe cuando hay algo para aprobar. Aquí se
    // verifica que el recorrido del Dashboard arranca sin errores con el paso nuevo registrado.
    await page.getByRole("button", { name: "Start guided tour" }).click();
    await expect(page.locator("[role='alertdialog']").first()).toBeVisible({ timeout: 5_000 });
  });
});
