import { expect, test, type Page } from "@playwright/test";
import { apiGetJson, loginAsDemoApi, seedClient } from "../fixtures/api";
import { loginAs, loginAsDemo } from "../fixtures/auth";
import { PASSWORD, professionalWithAccess } from "../fixtures/commissions";
import { bookingAppointmentDialog } from "../fixtures/ui";

/**
 * HU-125 · «Nuevo turno»: crear un cliente sin salir del formulario.
 * La lista de clientes termina siempre en «+ Nuevo cliente» (o «Crear cliente «texto»» si ya se
 * escribió algo); abre un alta rápida (nombre, teléfono, correo) y, al guardar, el cliente queda
 * elegido en el turno. Si el teléfono ya existe se ofrece usar ese cliente.
 */
test.describe.configure({ mode: "serial" });

type ClientRow = { id: number; fullName: string; phone: string | null };

/** The backend files client names in capitals. */
const filed = (name: string) => name.toUpperCase();

/** A phone nobody has: 0981 + 6 random digits, typed as digits (the field formats it). */
function freshPhone(): { digits: string; formatted: string } {
  const tail = String(Math.floor(100000 + Math.random() * 899999));
  const digits = `0981${tail}`;
  return { digits, formatted: `(0981) ${tail.slice(0, 3)}-${tail.slice(3)}` };
}

async function openBookingForm(page: Page) {
  await loginAsDemo(page);
  await page.goto("/app/calendar?view=week");
  await page.getByRole("button", { name: "New appointment" }).first().click();
  const dlg = bookingAppointmentDialog(page);
  await expect(dlg).toBeVisible();
  return dlg;
}

test("AC-01 la lista de clientes termina en «+ Nuevo cliente» y, al escribir, en «Crear cliente «texto»»", async ({ page }) => {
  const dlg = await openBookingForm(page);
  const client = dlg.locator("#form-client");
  await client.click();
  const create = page.getByTestId("form-client-create");
  await expect(create).toBeVisible();
  await expect(create).toHaveText("+ New client");

  // It stays at the bottom whatever is typed, and now names what was typed.
  const typed = `Zzqx Nadie ${Date.now()}`;
  await client.fill(typed);
  await expect(page.getByText("No matching options.")).toBeVisible();
  await expect(create).toHaveText(`Create client “${typed}”`);

  // The row is the last one of the list and a comfortable touch target.
  const box = await create.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(43);
  const listbox = page.getByRole("listbox", { name: "Client" });
  const lb = await listbox.boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(lb!.y + lb!.height - 4);
});

test("AC-02 guardar crea el cliente, lo deja elegido en el turno y avisa que es nuevo", async ({ page, request }) => {
  const dlg = await openBookingForm(page);
  const name = `E2E Rapido ${Date.now()}`;
  const phone = freshPhone();
  await dlg.locator("#form-client").click();
  await dlg.locator("#form-client").fill(name);
  await page.getByTestId("form-client-create").click();

  // The quick dialog opens with the typed name already in it; the booking form stays behind it.
  const quick = page.getByTestId("quick-client-dialog");
  await expect(quick).toBeVisible();
  await expect(page.getByTestId("quick-client-name")).toHaveValue(name);
  await expect(quick).toContainText("Only what is needed to book");
  await page.getByTestId("quick-client-phone").fill(phone.digits);
  await expect(page.getByTestId("quick-client-phone")).toHaveValue(phone.formatted);
  await page.getByTestId("quick-client-save").click();

  await expect(quick).toBeHidden();
  await expect(bookingAppointmentDialog(page)).toBeVisible();
  await expect(dlg.locator("#form-client")).toHaveValue(filed(name));
  const hint = dlg.getByTestId("form-client-created-hint");
  await expect(hint).toContainText("New");
  await expect(hint).toContainText(phone.formatted);
  await expect(hint).toContainText("add the RUC");

  const admin = await loginAsDemoApi(request);
  const rows = await apiGetJson<ClientRow[]>(request, admin, `/api/clients?q=${encodeURIComponent(name)}`);
  expect(rows.filter((r) => r.fullName === filed(name))).toHaveLength(1);
  expect(rows.find((r) => r.fullName === filed(name))!.phone).toBe(phone.formatted);

  // Picking another client (or the occasional one) takes the «New» note away.
  await dlg.locator("#form-client").click();
  await page.getByRole("button", { name: "Occasional client (no registration)" }).click();
  await expect(dlg.getByTestId("form-client-created-hint")).toHaveCount(0);
});

test("AC-03 el alta rápida valida nombre, teléfono y correo con la regla y un ejemplo", async ({ page }) => {
  const dlg = await openBookingForm(page);
  await dlg.locator("#form-client").click();
  await page.getByTestId("form-client-create").click();
  const quick = page.getByTestId("quick-client-dialog");
  await expect(page.getByTestId("quick-client-name")).toHaveValue("");

  await page.getByTestId("quick-client-phone").fill("098112");
  await page.getByTestId("quick-client-email").fill("sin-arroba");
  await page.getByTestId("quick-client-save").click();

  await expect(quick.getByRole("alert").filter({ hasText: /Enter the client.s full name/  })).toBeVisible();
  await expect(quick.getByRole("alert").filter({ hasText: "(0981) 123-456" })).toBeVisible();
  await expect(quick.getByRole("alert").filter({ hasText: "ana@example.com" })).toBeVisible();
  await expect(page.getByTestId("quick-client-name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("quick-client-phone")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("quick-client-email")).toHaveAttribute("aria-invalid", "true");
  // Nothing was created: the dialog is still there.
  await expect(quick).toBeVisible();
});

test("AC-04 si el teléfono ya existe se avisa y se puede usar ese cliente (sin duplicarlo)", async ({ page, request }) => {
  const admin = await loginAsDemoApi(request);
  const phone = freshPhone();
  const existingName = `E2E Existente ${Date.now()}`;
  await seedClient(request, admin, existingName, phone.formatted);

  const dlg = await openBookingForm(page);
  await dlg.locator("#form-client").click();
  await dlg.locator("#form-client").fill("Otra Persona Nueva");
  await page.getByTestId("form-client-create").click();
  await page.getByTestId("quick-client-phone").fill(phone.digits);
  await page.getByTestId("quick-client-save").click();

  const warning = page.getByTestId("quick-client-duplicate");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("A client with that phone already exists");
  await expect(warning).toContainText(filed(existingName));
  await expect(warning).toContainText(phone.formatted);
  // While the warning shows, the plain save button gives way to the two choices.
  await expect(page.getByTestId("quick-client-save")).toHaveCount(0);

  await page.getByTestId("quick-client-use-existing").click();
  await expect(page.getByTestId("quick-client-dialog")).toBeHidden();
  await expect(dlg.locator("#form-client")).toHaveValue(filed(existingName));
  // It is an existing client: no «New» note, and nobody named like the typed text was created.
  await expect(dlg.getByTestId("form-client-created-hint")).toHaveCount(0);
  const none = await apiGetJson<ClientRow[]>(request, admin, `/api/clients?q=${encodeURIComponent("Otra Persona Nueva")}`);
  expect(none.filter((r) => r.fullName === filed("Otra Persona Nueva"))).toHaveLength(0);
});

test("AC-05 «Es otra persona, crear igual» crea un cliente aparte con el mismo teléfono", async ({ page, request }) => {
  const admin = await loginAsDemoApi(request);
  const phone = freshPhone();
  await seedClient(request, admin, `E2E Gemelo ${Date.now()}`, phone.formatted);
  const name = `E2E Otra ${Date.now()}`;

  const dlg = await openBookingForm(page);
  await dlg.locator("#form-client").click();
  await dlg.locator("#form-client").fill(name);
  await page.getByTestId("form-client-create").click();
  await page.getByTestId("quick-client-phone").fill(phone.digits);
  await page.getByTestId("quick-client-save").click();
  await page.getByTestId("quick-client-create-anyway").click();

  await expect(page.getByTestId("quick-client-dialog")).toBeHidden();
  await expect(dlg.locator("#form-client")).toHaveValue(filed(name));
  await expect(dlg.getByTestId("form-client-created-hint")).toContainText("New");
  const rows = await apiGetJson<ClientRow[]>(request, admin, `/api/clients?q=${encodeURIComponent(name)}`);
  expect(rows.filter((r) => r.fullName === filed(name))).toHaveLength(1);
});

test("AC-06 Cancelar y Escape cierran solo el alta rápida: el turno y lo cargado siguen ahí", async ({ page }) => {
  const dlg = await openBookingForm(page);
  const quick = page.getByTestId("quick-client-dialog");

  await dlg.locator("#form-client").click();
  await page.getByTestId("form-client-create").click();
  await expect(quick).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quick).toBeHidden();
  await expect(bookingAppointmentDialog(page)).toBeVisible();

  await dlg.locator("#form-client").click();
  await page.getByTestId("form-client-create").click();
  await expect(quick).toBeVisible();
  await page.getByTestId("quick-client-cancel").click();
  await expect(quick).toBeHidden();
  await expect(bookingAppointmentDialog(page)).toBeVisible();
  // Nothing changed in the field.
  await expect(dlg.locator("#form-client")).toHaveValue("Occasional client (no registration)");
});

test("AC-07 en el celular (390 px) el alta rápida entra sin desplazamiento horizontal y con botones de 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const dlg = await openBookingForm(page);
  await dlg.locator("#form-client").click();
  await page.getByTestId("form-client-create").click();
  const quick = page.getByTestId("quick-client-dialog");
  await expect(quick).toBeVisible();

  const qb = await quick.boundingBox();
  expect(qb!.x).toBeGreaterThanOrEqual(0);
  expect(qb!.x + qb!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const id of ["quick-client-save", "quick-client-cancel"]) {
    const b = await page.getByTestId(id).boundingBox();
    expect(b!.height).toBeGreaterThanOrEqual(43);
  }
  for (const id of ["quick-client-name", "quick-client-phone", "quick-client-email"]) {
    const b = await page.getByTestId(id).boundingBox();
    expect(b!.width).toBeGreaterThan(250);
  }
});

test("AC-08 la profesional no ve «+ Nuevo cliente» en el formulario de turno", async ({ page, request }) => {
  const admin = await loginAsDemoApi(request);
  const prof = await professionalWithAccess(request, admin, `E2E Prof HU125 ${Date.now()}`);
  await loginAs(page, prof.email, PASSWORD);
  await page.goto("/app/calendar?view=week");
  await page.getByRole("button", { name: "New appointment" }).first().click();
  const dlg = bookingAppointmentDialog(page);
  await expect(dlg).toBeVisible();
  await dlg.locator("#form-client").click();
  await expect(page.getByRole("listbox", { name: "Client" })).toBeVisible();
  await expect(page.getByTestId("form-client-create")).toHaveCount(0);
});
