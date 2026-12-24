import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiPostJson, loginAsDemoApi } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";

/**
 * HU-141 · Los textos cortados se notan (subrayado punteado) y se ven completos al instante (burbuja; hoja inferior
 * al mantener apretado en el celular). requirements/user_stories/HU-141-textos-cortados-subrayado-y-burbuja.md
 *
 * El elemento que se corta de verdad es la etiqueta de la profesional elegida en la agenda (`max-w-40` + `truncate`).
 */
test.describe.configure({ mode: "serial" });

const bubble = (page: Page) => page.getByTestId("text-cut-tooltip");
const pill = (page: Page) => page.getByTestId("calendar-prof-pill");

async function newProfessional(request: APIRequestContext, name: string) {
  const token = await loginAsDemoApi(request);
  const prof = await apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
    fullName: name,
    phone: null,
    email: null,
    photoDataUrl: null,
  });
  return prof.fullName; // se guarda en MAYÚSCULAS
}

async function pickProfessional(page: Page, fullName: string) {
  await page.goto("/app/calendar");
  const panel = page.getByTestId("calendar-prof-panel");
  if (!(await panel.isVisible())) await page.getByTestId("calendar-prof-trigger").click();
  await panel.getByRole("button", { name: fullName, exact: true }).click();
  await expect(pill(page)).toContainText(fullName.slice(0, 12));
}

const LONG = () => `E2E141 Profesional con un nombre larguísimo para cortar ${Date.now()}`;

test("AC1 · lo cortado se subraya con puntos; lo que entra no; en un botón solo hay burbuja", async ({ page, request }) => {
  const long = await newProfessional(request, LONG());
  await loginAsDemo(page);
  await pickProfessional(page, long);

  // Un texto cortado fuera de un botón (la agenda no trae uno a mano: se pone uno con la clase `truncate` de la app).
  await page.evaluate(() => {
    const wrap = document.createElement("div");
    wrap.innerHTML =
      '<div data-testid="cut-a" class="truncate" style="width:90px">Un nombre de cliente larguísimo que no entra</div>' +
      '<div data-testid="fits-a" class="truncate" style="width:400px">Corto</div>' +
      '<button type="button"><span data-testid="cut-in-button" class="truncate inline-block" style="width:60px">Etiqueta larguísima de un botón</span></button>';
    document.body.append(wrap);
  });
  const cut = page.getByTestId("cut-a");
  await expect(cut).toHaveAttribute("data-text-cut", "");
  await expect(cut).toHaveCSS("text-decoration-line", "underline");
  await expect(cut).toHaveCSS("text-decoration-style", "dotted");
  await expect(page.getByTestId("fits-a")).not.toHaveAttribute("data-text-cut", "");
  await expect(page.getByTestId("fits-a")).toHaveCSS("text-decoration-line", "none");

  // La etiqueta de un botón no se subraya (parecería un enlace) pero la burbuja sí funciona.
  await expect(page.getByTestId("cut-in-button")).not.toHaveAttribute("data-text-cut", "");
  await expect(pill(page)).not.toHaveAttribute("data-text-cut", "");
  await pill(page).hover();
  await expect(bubble(page)).toContainText(long);

  // Si la caja se agranda y el texto entra, el subrayado se va solo.
  await cut.evaluate((el) => ((el as HTMLElement).style.width = "600px"));
  await expect(cut).not.toHaveAttribute("data-text-cut", "");
});

test("AC2 y AC3 · la burbuja sale enseguida con el texto completo y se cierra al sacar el mouse", async ({ page, request }) => {
  const stored = await newProfessional(request, LONG());
  await loginAsDemo(page);
  await pickProfessional(page, stored);

  await expect(bubble(page)).toHaveCount(0);
  await pill(page).hover();
  const b = bubble(page);
  await expect(b).toBeVisible({ timeout: 1000 }); // el tooltip nativo tarda más de 1 s
  await expect(b).toContainText("Full text");
  await expect(b).toContainText(stored);
  await expect(b).toHaveAttribute("role", "tooltip");
  await expect(pill(page)).toHaveAttribute("aria-describedby", "text-cut-tooltip");

  // Siempre dentro de la ventana.
  const box = (await b.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);

  await page.mouse.move(5, vp.height - 5);
  await expect(bubble(page)).toHaveCount(0);

  // También se cierra con un clic y con una tecla.
  await pill(page).hover();
  await expect(bubble(page)).toBeVisible();
  await page.keyboard.press("Shift");
  await expect(bubble(page)).toHaveCount(0);
});

test("AC3 · se ve bien y dentro de la ventana en tema oscuro y en una ventana angosta", async ({ page, request }) => {
  const stored = await newProfessional(request, LONG());
  await page.setViewportSize({ width: 660, height: 800 });
  await loginAsDemo(page);
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await pickProfessional(page, stored);
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await pill(page).hover();
  const b = bubble(page);
  await expect(b).toBeVisible();
  await expect(b).toHaveCSS("background-color", "rgb(31, 42, 48)");
  const box = (await b.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(660);
});

test("AC4 · si el texto entra no hay burbuja", async ({ page, request }) => {
  const short = await newProfessional(request, `E2E141 ${String(Date.now()).slice(-5)}`);
  await loginAsDemo(page);
  await pickProfessional(page, short);
  await pill(page).hover();
  await page.waitForTimeout(500);
  await expect(bubble(page)).toHaveCount(0);
});

test.describe("celular", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  /** Un dedo: pointerdown, espera, pointerup (Playwright no tiene «mantener apretado» táctil). */
  async function finger(page: Page, testId: string, holdMs: number) {
    await page.getByTestId(testId).evaluate(async (el, ms) => {
      const r = el.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, pointerType: "touch", clientX: r.left + 10, clientY: r.top + 10 };
      el.dispatchEvent(new PointerEvent("pointerdown", init));
      await new Promise((res) => setTimeout(res, ms));
      el.dispatchEvent(new PointerEvent("pointerup", init));
    }, holdMs);
  }

  test("AC5 · mantener apretado abre la hoja con el texto completo; un toque corto no", async ({ page, request }) => {
    // En el celular la etiqueta de la agenda no se ve: se usa un texto cortado puesto en la pantalla.
    const stored = "Un nombre de cliente larguísimo que no entra en su caja";
    await loginAsDemo(page);
    await page.goto("/app/calendar");
    await page.evaluate((text) => {
      const el = document.createElement("div");
      el.setAttribute("data-testid", "cut-touch");
      el.className = "truncate";
      el.style.cssText = "position:fixed;top:120px;left:16px;width:110px;z-index:50;background:#fff";
      el.textContent = text;
      document.body.append(el);
    }, stored);
    const sheet = page.getByTestId("text-cut-sheet");

    await finger(page, "cut-touch", 150);
    await page.waitForTimeout(600);
    await expect(sheet).toHaveCount(0);

    await finger(page, "cut-touch", 700);
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Full text");
    await expect(sheet).toContainText(stored);
    const close = page.getByTestId("text-cut-sheet-close");
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(sheet).toHaveCount(0);

    // También se cierra tocando fuera de la hoja.
    await finger(page, "cut-touch", 700);
    await expect(sheet).toBeVisible();
    await sheet.click({ position: { x: 20, y: 20 } });
    await expect(sheet).toHaveCount(0);
  });
});

test("AC6 · un aviso escrito a mano se conserva, sin subrayado ni burbuja", async ({ page, request }) => {
  const stored = await newProfessional(request, LONG());
  await loginAsDemo(page);
  await pickProfessional(page, stored);
  await pill(page).evaluate((el) => el.setAttribute("title", "Aviso propio"));
  await page.waitForTimeout(400);
  await expect(pill(page)).not.toHaveAttribute("data-text-cut", "");
  await pill(page).hover();
  await page.waitForTimeout(400);
  await expect(bubble(page)).toHaveCount(0);
  await expect(pill(page)).toHaveAttribute("title", "Aviso propio");
});

test("AC7 · los rótulos están en español", async ({ page, request }) => {
  const stored = await newProfessional(request, LONG());
  await loginAsDemo(page);
  await pickProfessional(page, stored);
  await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: /^es$/i }).click();
  await pill(page).hover();
  await expect(bubble(page)).toContainText("Texto completo");
});
