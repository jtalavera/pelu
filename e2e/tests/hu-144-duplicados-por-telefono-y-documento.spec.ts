import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiBaseUrl, apiGetJson, apiPutJson, authHeaders } from "../fixtures/api";
import { loginAdminUi, PASSWORD, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";

/**
 * HU-144 · Un duplicado es el mismo teléfono Y el mismo CI o RUC (el nombre no cuenta).
 * requirements/user_stories/HU-144-duplicados-por-telefono-y-documento.md
 *
 * Cobertura por criterio:
 *  AC1–AC4  reserva online → rsv-a4a-reserva-con-codigo.spec.ts (API: documento obligatorio e INVALID_DOCUMENT sin gastar el
 *           código, misma ficha por celular + CI, otro CI / otro celular / ficha desactivada → ficha nueva, RUC archivado como
 *           RUC) y rsv-a4b-reserva-con-formulario.spec.ts (pantalla pública: campo «CI o RUC» obligatorio con ejemplo, una clienta
 *           que vuelve se reconoce y otra con distinto CI es una ficha nueva)
 *  AC5      Clientes → «Nuevo cliente» con el mismo teléfono y documento usa la ficha existente: la lista no cambia, el aviso
 *           lo dice y el servidor responde 200 con `existing: true`
 *  AC6      un solo dato en común (o faltante) no alcanza: ficha nueva sin avisos
 *  AC7      el nombre no cuenta («ANDREA DUARTE» / «ANDREA DUARTE RODRÍGUEZ»)
 *  AC8      alta rápida de «Nuevo turno» → hu-125-turno-nuevo-cliente-rapido.spec.ts (AC-03b, AC-04, AC-05)
 *  AC9      una ficha desactivada, archivada por fusión o de otro salón no se reutiliza
 *  AC10     «Posibles duplicados» marca a las del mismo teléfono y documento aunque difiera el nombre; no marca las que solo
 *           comparten nombre y teléfono → y el resto de la revisión en hu-112-clientes-posibles-duplicados.spec.ts
 *  AC11     la guarda de la fusión → hu-112 (AC7) y aquí (documentos distintos)
 *  AC12     español, tema oscuro y 360 px sin desplazamiento horizontal
 *  Extra    una ficha de tipo CI se reconoce por su CI y no por un RUC parecido (la regla de «el documento que muestra» con RUC y CI a la vez: ClientIdentityTest)
 */
let w: CommissionWorld;
let other: CommissionWorld;
let seq = 0;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Doc144", { commissionsEnabled: false });
  other = await provisionCommissionWorld(request, "Doc144B", { commissionsEnabled: false });
});

type Dto = {
  id: number;
  fullName: string;
  phone: string | null;
  email: string | null;
  active: boolean;
  ruc: string | null;
  notes?: string | null;
  existing?: boolean;
};

const uniqueCi = () => String(2_000_000 + ++seq * 7 + Math.floor(Math.random() * 5));
const uniquePhone = () => `0981${String(Math.floor(100000 + Math.random() * 899999))}`;

/** POST /api/clients as the alta does. */
async function post(request: APIRequestContext, token: string, body: Record<string, unknown>) {
  const res = await request.post(`${apiBaseUrl()}/api/clients`, {
    headers: authHeaders(token),
    data: { email: null, ruc: null, ...body },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return { status: res.status(), client: (await res.json()) as Dto };
}

const withCi = (fullName: string, phone: string | null, ci: string | null) => ({
  fullName,
  phone,
  ...(ci ? { identityDocumentNumber: ci, identityDocumentType: "CEDULA_PARAGUAYA" } : {}),
});

const list = (request: APIRequestContext, token: string, q: string) =>
  apiGetJson<Dto[]>(request, token, `/api/clients?q=${encodeURIComponent(q)}`);

async function openClients(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/clients");
  await expect(page.getByTestId("clients-list")).toBeVisible({ timeout: 30_000 });
}

async function fillAlta(page: Page, name: string, phone: string, document: string) {
  await page.getByRole("button", { name: "+ New client" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Full name").fill(name);
  await dlg.getByLabel("Phone").fill(phone);
  await dlg.getByTestId("client-more-toggle").click();
  await dlg.getByLabel("Document type").selectOption("CEDULA_PARAGUAYA");
  await dlg.getByLabel("Document number").fill(document);
  return dlg;
}

test("AC5 · «Nuevo cliente» con el mismo teléfono y CI usa la ficha existente, sin tocarla ni crear otra", async ({ page, request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  const first = await post(request, w.adminToken, { ...withCi("MARIA SOSA", phone, ci), email: "maria@ejemplo.com", notes: "Alérgica al amoníaco" });
  expect(first.status).toBe(200);
  expect(first.client.existing).toBe(false);

  await openClients(page);
  const dlg = await fillAlta(page, "Otro nombre cualquiera", phone, `${ci.slice(0, 1)}.${ci.slice(1, 4)}.${ci.slice(4)}`);
  await dlg.getByRole("button", { name: "Save" }).click();

  await expect(page.getByTestId("clients-toast")).toContainText("already existed");
  await expect(page.getByTestId("clients-toast")).toContainText("record was used");
  // Nothing new: one ficha with that phone, untouched.
  const found = await list(request, w.adminToken, phone);
  expect(found.map((c) => c.id)).toEqual([first.client.id]);
  expect(found[0].fullName).toBe("MARIA SOSA");
  expect(found[0].email).toBe("maria@ejemplo.com");
  expect(await list(request, w.adminToken, "Otro nombre cualquiera")).toHaveLength(0);

  // The server answers 200 with the existing ficha and `existing: true`.
  const again = await post(request, w.adminToken, withCi("OTRA MAS", phone, ci));
  expect(again.status).toBe(200);
  expect(again.client.existing).toBe(true);
  expect(again.client.id).toBe(first.client.id);
});

test("AC6 · un solo dato en común (o faltante) no alcanza: se crea una ficha nueva, sin avisos", async ({ request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  const base = await post(request, w.adminToken, withCi("BASE", phone, ci));

  const cases: Array<[string, Record<string, unknown>]> = [
    ["mismo teléfono, otro documento", withCi("A", phone, uniqueCi())],
    ["mismo documento, otro teléfono", withCi("B", uniquePhone(), ci)],
    ["mismo teléfono, sin documento", withCi("C", phone, null)],
    ["mismo documento, sin teléfono", withCi("D", null, ci)],
    ["sin teléfono ni documento", withCi("E", null, null)],
  ];
  for (const [label, body] of cases) {
    const res = await post(request, w.adminToken, body);
    expect(res.status, label).toBe(200);
    expect(res.client.existing, label).toBe(false);
    expect(res.client.id, label).not.toBe(base.client.id);
  }
});

test("AC7 · el nombre no cuenta: «ANDREA DUARTE» y «ANDREA DUARTE RODRÍGUEZ» con el mismo teléfono y CI son la misma persona", async ({ request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  const andrea = await post(request, w.adminToken, withCi("ANDREA DUARTE", phone, ci));
  const same = await post(request, w.adminToken, withCi("ANDREA DUARTE RODRÍGUEZ", phone, ci));
  expect(same.client.existing).toBe(true);
  expect(same.client.id).toBe(andrea.client.id);
  // The same name with another CI is somebody else.
  const homonym = await post(request, w.adminToken, withCi("ANDREA DUARTE", phone, uniqueCi()));
  expect(homonym.client.existing).toBe(false);
  expect(homonym.client.id).not.toBe(andrea.client.id);
});

test("AC9 · una ficha desactivada, fusionada o de otro salón no se reutiliza", async ({ request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();

  // Another salon with the very same phone and CI.
  const theirs = await post(request, other.adminToken, withCi("DE OTRO SALON", phone, ci));
  const mine = await post(request, w.adminToken, withCi("DE MI SALON", phone, ci));
  expect(mine.client.existing).toBe(false);
  expect(mine.client.id).not.toBe(theirs.client.id);

  // Deactivated: a new one is filed.
  const off = await request.post(`${apiBaseUrl()}/api/clients/${mine.client.id}/deactivate`, { headers: authHeaders(w.adminToken) });
  expect(off.ok()).toBeTruthy();
  const fresh = await post(request, w.adminToken, withCi("DE MI SALON", phone, ci));
  expect(fresh.client.existing).toBe(false);
  expect(fresh.client.id).not.toBe(mine.client.id);

  // Merged (archived): not reused either. Make a twin by editing, merge it, then file again.
  const twin = await post(request, w.adminToken, withCi("GEMELA", phone, uniqueCi()));
  await apiPutJson<Dto>(request, w.adminToken, `/api/clients/${twin.client.id}`, withCi("GEMELA", phone, ci));
  const merged = await request.post(`${apiBaseUrl()}/api/clients/${fresh.client.id}/merge`, {
    headers: authHeaders(w.adminToken),
    data: { mergeClientId: twin.client.id, email: null },
  });
  expect(merged.ok(), await merged.text()).toBeTruthy();
  const afterMerge = await post(request, w.adminToken, withCi("OTRA VEZ", phone, ci));
  expect(afterMerge.client.existing).toBe(true); // the kept ficha is active and matches
  expect(afterMerge.client.id).toBe(fresh.client.id);
  expect(afterMerge.client.id).not.toBe(twin.client.id); // never the archived one
});

test("AC10/11 · «Posibles duplicados» marca por teléfono y documento aunque difiera el nombre, y no por nombre y teléfono", async ({ page, request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  await post(request, w.adminToken, withCi("ANDREA DUARTE", phone, ci));
  // The alta would reuse her: file the other with another CI, then edit it to the same one.
  const second = await post(request, w.adminToken, withCi("ANDREA DUARTE RODRÍGUEZ", phone, uniqueCi()));
  await apiPutJson<Dto>(request, w.adminToken, `/api/clients/${second.client.id}`, withCi("ANDREA DUARTE RODRÍGUEZ", phone, ci));
  // Same name and phone but another CI, and one with no document: not duplicates.
  const lookalike = await post(request, w.adminToken, withCi("ANDREA DUARTE", phone, uniqueCi()));
  const noDoc = await post(request, w.adminToken, withCi("ANDREA DUARTE", phone, null));

  await openClients(page);
  // The label is on the two real twins only (whatever their names), not on the lookalikes.
  await expect(page.getByTestId("client-duplicate-chip")).toHaveCount(2);
  for (const id of [lookalike.client.id, noDoc.client.id]) {
    await expect(page.getByTestId(`client-row-${id}`).getByTestId("client-duplicate-chip")).toHaveCount(0);
  }
  await expect(page.getByTestId(`client-row-${second.client.id}`).getByTestId("client-duplicate-chip")).toBeVisible();
  await page.getByTestId("clients-filter-duplicates").click();
  const groups = page.getByTestId("client-duplicate-group");
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toContainText("Same phone and same document");
  await expect(groups.first()).toContainText("2 profiles");

  // The server's guard: only the real pair merges; same name and phone with another CI is refused.
  const refuse = await request.post(`${apiBaseUrl()}/api/clients/${second.client.id}/merge`, {
    headers: authHeaders(w.adminToken),
    data: { mergeClientId: lookalike.client.id, email: null },
  });
  expect(refuse.status()).toBe(409);
  expect(await refuse.text()).toContain("CLIENTS_NOT_DUPLICATES");
});

test("Extra · una ficha de tipo CI se reconoce por su CI y no por un RUC parecido", async ({ request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  const ruc = `${ci}-3`;
  // A ficha typed as CI that also carries a RUC number.
  const both = await post(request, w.adminToken, { fullName: "CON DOS", phone, identityDocumentNumber: ci, identityDocumentType: "CEDULA_PARAGUAYA", ruc });
  const byCi = await post(request, w.adminToken, withCi("QUIEN SEA", phone, ci));
  expect(byCi.client.existing).toBe(true);
  expect(byCi.client.id).toBe(both.client.id);
  // Her RUC is not what the screen shows, so it does not count.
  const byRuc = await post(request, w.adminToken, withCi("OTRA", phone, ruc));
  expect(byRuc.client.existing).toBe(false);
});

test("AC12 · en español, tema oscuro y 360 px: el aviso y el diálogo no se desbordan", async ({ page, request }) => {
  const phone = uniquePhone();
  const ci = uniqueCi();
  await post(request, w.adminToken, withCi("MARIA SOSA", phone, ci));
  await page.addInitScript(() => {
    localStorage.setItem("femme-theme", "dark");
    for (const k of ["clients", "dashboard", "calendar"]) localStorage.setItem(`femme.tour.seen.${k}`, "true");
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Español" }).click();
  await page.getByLabel("Correo electrónico").fill(w.adminEmail);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  // No reload: the language picked on the login screen lives in the session.
  await page.locator('a[href="/app/clients"]').first().click();
  await expect(page.getByTestId("clients-list")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.setViewportSize({ width: 360, height: 740 }); // narrow only now: the side menu is a drawer at this width

  await page.getByRole("button", { name: "+ Nuevo cliente" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nombre completo").fill("Otra persona");
  await dlg.getByLabel("Teléfono").fill(phone);
  await dlg.getByTestId("client-more-toggle").click();
  await dlg.getByLabel("Tipo de documento").selectOption("CEDULA_PARAGUAYA");
  await dlg.getByLabel("Número de documento").fill(ci);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(scroll).toBeLessThanOrEqual(0);
  const save = await dlg.getByRole("button", { name: "Guardar" }).boundingBox();
  expect(save?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  await dlg.getByRole("button", { name: "Guardar" }).click();

  await expect(page.getByTestId("clients-toast")).toContainText("Ya existía un cliente con ese teléfono y ese documento");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
