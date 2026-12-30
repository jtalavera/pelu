import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  apiBaseUrl,
  apiGetJson,
  apiPostJson,
  apiPutJson,
  apiPostJsonStatus,
  createAppointmentApi,
  tomorrowLocalIso,
} from "../fixtures/api";
import {
  loginAdminUi,
  loginApi,
  professionalWithAccess,
  provisionCommissionWorld,
  type CommissionWorld,
} from "../fixtures/commissions";

/**
 * HU-112 · Clientes: posibles duplicados y fusión de fichas.
 * requirements/user_stories/HU-112-clientes-posibles-duplicados.md
 * HU-144: un duplicado es el mismo teléfono Y el mismo CI o RUC (el nombre no cuenta).
 * requirements/user_stories/HU-144-duplicados-por-telefono-y-documento.md
 *
 * Cobertura por criterio:
 *  AC1 filtro «Possible duplicates» con contador y etiqueta solo en las fichas con mismo teléfono y mismo documento
 *  AC2 el filtro muestra el grupo con sus fichas y los dos botones
 *  AC3 «Review and merge» abre el diálogo lado a lado (más historial elegida, email resaltado y elegible)
 *  AC4 fusionar pide confirmación, mueve los turnos, archiva la otra ficha (que sale de la lista y la búsqueda, HU-117) y avisa
 *  HU-117 una ficha fusionada no se puede reactivar (409 CLIENT_MERGED)
 *  AC5 la ficha conservada termina con el email elegido y completa lo que solo tenía la otra
 *  AC6 «Not the same person» descarta el par para siempre
 *  AC7 el servidor rechaza lo que no es un duplicado, la misma ficha, una archivada y un email ajeno
 *  AC8 la profesional no ve ni fusiona (403)
 *  AC9 móvil (360 px) y tema oscuro: fichas apiladas, sin desplazamiento horizontal, botones de 44 px
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Duplicados", { commissionsEnabled: false });
});

type Dto = { id: number; email: string | null; active: boolean; ruc: string | null; address?: string | null; notes?: string | null };

/** The CI the twins share (HU-144: same phone + same document = same person). */
const CI = "4123456";
let uniqueCi = 7_000_000;

/**
 * Files a ficha through the alta. A client with a document of its own (a fresh one unless `document`
 * says otherwise) is never mistaken for another: the alta would reuse a ficha with the same phone AND document.
 */
async function client(
  request: APIRequestContext,
  name: string,
  phone: string | null,
  email: string | null,
  extra: Record<string, unknown> = {},
  document: string | null = String(uniqueCi++),
) {
  return apiPostJson<Dto>(request, w.adminToken, "/api/clients", {
    fullName: name,
    phone,
    email,
    ruc: null,
    ...(document ? { identityDocumentNumber: document, identityDocumentType: "CEDULA_PARAGUAYA" } : {}),
    ...extra,
  });
}

/**
 * Two fichas that really are the same person. The alta would reuse the first one, so the second is
 * filed with another CI and then EDITED to the shared one: an edit never merges, it only makes them duplicates.
 */
async function duplicateOf(
  request: APIRequestContext,
  original: Dto,
  name: string,
  phone: string,
  email: string | null,
  extra: Record<string, unknown> = {},
) {
  const twin = await client(request, name, phone, email, extra);
  await apiPutJson<Dto>(request, w.adminToken, `/api/clients/${twin.id}`, {
    fullName: name,
    phone,
    email,
    ruc: null,
    identityDocumentNumber: CI,
    identityDocumentType: "CEDULA_PARAGUAYA",
    ...extra,
  });
  expect(original.id).not.toBe(twin.id);
  return twin;
}

/** The user's real case: the old ficha with history and the new one created from an online booking. */
async function twins(request: APIRequestContext) {
  const keep = await client(request, "JUAN TALAVERA", "(0971) 890-091", "juan@ejemplo.com", {}, CI);
  // Another way of writing the name and the phone, an address only this ficha has: same phone + same CI.
  const gone = await duplicateOf(request, keep, "Juan Talavera Gómez", "+595971890091", "j.talavera@ejemplo.com", {
    address: "Av. España 123",
  });
  // The old ficha has the history (2 turnos); the new one only tomorrow's.
  const when = (h: number) => tomorrowLocalIso(h, 0);
  const a1 = await createAppointmentApi(request, w.adminToken, { clientId: keep.id, professionalId: w.ana.id, serviceId: w.service.id, startAt: when(9) });
  const a2 = await createAppointmentApi(request, w.adminToken, { clientId: keep.id, professionalId: w.ana.id, serviceId: w.service.id, startAt: when(11) });
  const a3 = await createAppointmentApi(request, w.adminToken, { clientId: gone.id, professionalId: w.ana.id, serviceId: w.service.id, startAt: when(14) });
  return { keep, gone, appts: [a1.id, a2.id, a3.id] };
}

async function openClients(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/clients");
  await expect(page.getByTestId("clients-list")).toBeVisible({ timeout: 30_000 });
}

const getClient = (request: APIRequestContext, id: number) =>
  apiGetJson<Dto>(request, w.adminToken, `/api/clients/${id}`);

test("AC1 (HU-144) · filter with counter and chip only on same phone + same document, whatever the name", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  // Same name and same phone but ANOTHER document; same document but ANOTHER phone; same name and phone, no document.
  const otherDocument = await client(request, "JUAN TALAVERA", "0971 890 091", null);
  const otherPhone = await client(request, "JUAN TALAVERA", "0982 402 579", null, {}, CI);
  const noDocument = await client(request, "JUAN TALAVERA", "0971 890 091", null, {}, null);
  await openClients(page);

  const pill = page.getByTestId("clients-filter-duplicates");
  await expect(pill).toBeVisible();
  await expect(page.getByTestId("clients-duplicates-count")).toHaveText("1");
  for (const id of [keep.id, gone.id]) {
    await expect(page.getByTestId(`client-row-${id}`).getByTestId("client-duplicate-chip")).toBeVisible();
  }
  for (const id of [otherDocument.id, otherPhone.id, noDocument.id]) {
    await expect(page.getByTestId(`client-row-${id}`)).toBeVisible();
    await expect(page.getByTestId(`client-row-${id}`).getByTestId("client-duplicate-chip")).toHaveCount(0);
  }
});

test("AC1 · no duplicates, no filter", async ({ page, request }) => {
  await client(request, "ANA SOSA", "0981 111 222", null);
  await client(request, "LUIS ROJAS", "0981 333 444", null);
  await openClients(page);
  await expect(page.getByTestId("clients-filter-all")).toBeVisible();
  await expect(page.getByTestId("clients-filter-duplicates")).toHaveCount(0);
  await expect(page.getByTestId("client-duplicate-chip")).toHaveCount(0);
});

test("AC2 · the filter shows the group with its fichas and both buttons", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();

  const group = page.getByTestId("client-duplicate-group");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText("Same phone and same document");
  await expect(page.getByTestId(`client-duplicate-member-${keep.id}`)).toContainText("2 appointments");
  await expect(page.getByTestId(`client-duplicate-member-${keep.id}`)).toContainText("juan@ejemplo.com");
  await expect(page.getByTestId(`client-duplicate-member-${gone.id}`)).toContainText("1 appointments");
  await expect(page.getByTestId("client-duplicate-review")).toBeVisible();
  await expect(page.getByTestId("client-duplicate-dismiss")).toBeVisible();
  // The normal list is hidden while reviewing.
  await expect(page.getByTestId("clients-list")).toBeHidden();
});

test("AC3 · the review dialog shows both fichas side by side, most history preselected", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-review").click();

  const dialog = page.getByTestId("client-duplicate-dialog");
  await expect(dialog).toBeVisible();
  const keepOption = page.getByTestId(`client-duplicate-option-${keep.id}`);
  const goneOption = page.getByTestId(`client-duplicate-option-${gone.id}`);
  await expect(keepOption).toContainText("Most history");
  await expect(keepOption).toContainText("(0971) 890-091");
  await expect(keepOption).toContainText("juan@ejemplo.com");
  await expect(goneOption).toContainText("+595971890091");
  await expect(goneOption).toContainText("j.talavera@ejemplo.com");
  await expect(keepOption.getByRole("radio")).toBeChecked();
  await expect(goneOption.getByRole("radio")).not.toBeChecked();
  // The emails differ: the choice is offered, and what will happen is explained.
  const emailChoice = page.getByTestId("client-duplicate-email-choice");
  await expect(emailChoice).toContainText("The emails differ");
  await expect(emailChoice.getByRole("radio", { name: "juan@ejemplo.com" })).toBeChecked();
  await expect(dialog).toContainText("What happens when you merge");
});

test("AC4 · merging asks to confirm, moves the turnos, archives the other and tells", async ({ page, request }) => {
  const { keep, gone, appts } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-review").click();
  await page.getByTestId("client-duplicate-merge").click();

  // Confirmation first: nothing has happened yet.
  await expect(page.getByRole("dialog", { name: /Merge 2 profiles of/ })).toBeVisible();
  expect((await getClient(request, gone.id)).active).toBe(true);
  await page.getByRole("button", { name: "Yes, merge" }).click();

  await expect(page.getByTestId("clients-duplicates-toast")).toContainText("Profiles merged");
  await expect(page.getByTestId("clients-duplicates-toast")).toContainText("1 appointments");
  // Only the merged ficha's turno moved (the kept one already had its two). Nothing left to review: back to the list.
  await expect(page.getByTestId("clients-filter-duplicates")).toHaveCount(0);
  await expect(page.getByTestId(`client-row-${keep.id}`).getByTestId("client-duplicate-chip")).toHaveCount(0);
  // HU-117: the archived ficha is no longer in the list nor in the search — only the kept one shows.
  await expect(page.getByTestId(`client-row-${keep.id}`)).toBeVisible();
  await expect(page.getByTestId(`client-row-${gone.id}`)).toHaveCount(0);
  await page.getByPlaceholder(/Search/i).first().fill("talavera");
  await expect(page.getByTestId(`client-row-${keep.id}`)).toBeVisible();
  await expect(page.getByTestId(`client-row-${gone.id}`)).toHaveCount(0);
  const found = await apiGetJson<{ id: number }[]>(request, w.adminToken, "/api/clients?q=talavera");
  expect(found.map((c) => c.id)).toEqual([keep.id]);
  const paged = await apiGetJson<{ content: { id: number }[] }>(request, w.adminToken, "/api/clients/page?q=talavera");
  expect(paged.content.map((c) => c.id)).toEqual([keep.id]);

  expect((await getClient(request, gone.id)).active).toBe(false);
  for (const id of appts) {
    const a = await apiGetJson<{ clientId: number }>(request, w.adminToken, `/api/appointments/${id}`);
    expect(a.clientId).toBe(keep.id);
  }
});

test("HU-117 · a merged ficha cannot be reactivated: the server answers CLIENT_MERGED and it stays archived", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-review").click();
  await page.getByTestId("client-duplicate-merge").click();
  await page.getByRole("button", { name: "Yes, merge" }).click();
  await expect(page.getByTestId("clients-duplicates-toast")).toContainText("Profiles merged");

  const res = await apiPostJsonStatus(request, w.adminToken, `/api/clients/${gone.id}/activate`, {});
  expect(res.status).toBe(409);
  expect(res.text).toContain("CLIENT_MERGED");
  expect((await getClient(request, gone.id)).active).toBe(false);
  expect((await getClient(request, keep.id)).active).toBe(true);
  // A fresh load of the list still shows only the kept ficha.
  await page.reload();
  await expect(page.getByTestId("clients-list")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`client-row-${keep.id}`)).toBeVisible();
  await expect(page.getByTestId(`client-row-${gone.id}`)).toHaveCount(0);
});

test("AC5 · the kept ficha ends with the chosen email and completes what only the other had", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-review").click();
  await page
    .getByTestId("client-duplicate-email-choice")
    .getByRole("radio", { name: "j.talavera@ejemplo.com" })
    .check();
  await page.getByTestId("client-duplicate-merge").click();
  await expect(page.getByRole("dialog", { name: /Merge 2 profiles of/ })).toContainText("j.talavera@ejemplo.com");
  await page.getByRole("button", { name: "Yes, merge" }).click();
  await expect(page.getByTestId("clients-duplicates-toast")).toBeVisible();

  const kept = await getClient(request, keep.id);
  expect(kept.active).toBe(true);
  expect(kept.email).toBe("j.talavera@ejemplo.com");
  expect(kept.address).toBe("Av. España 123"); // only the other ficha had it
  const notes = await apiGetJson<{ notes: string | null }>(request, w.adminToken, `/api/clients/${keep.id}/technical-sheet`);
  expect(notes.notes ?? "").toContain("Email anterior (ficha fusionada): juan@ejemplo.com");
  expect((await getClient(request, gone.id)).active).toBe(false);
});

test("AC6 · «Not the same person» drops the pair for good", async ({ page, request }) => {
  const { keep, gone } = await twins(request);
  await openClients(page);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-dismiss").click();

  await expect(page.getByTestId("clients-duplicates-toast")).toContainText("We won't flag these profiles");
  await expect(page.getByTestId("clients-filter-duplicates")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("clients-list")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("clients-filter-duplicates")).toHaveCount(0);
  await expect(page.getByTestId("client-duplicate-chip")).toHaveCount(0);
  // Both fichas are untouched.
  expect((await getClient(request, keep.id)).active).toBe(true);
  expect((await getClient(request, gone.id)).active).toBe(true);
});

test("AC7 · the server only merges real duplicates", async ({ request }) => {
  const { keep, gone } = await twins(request);
  const otherPhone = await client(request, "JUAN TALAVERA", "0982 402 579", null);
  const otherDocument = await client(request, "JUAN TALAVERA", "(0971) 890-091", null); // same name and phone, another CI
  const merge = (id: number, mergeClientId: number, email: string | null = null) =>
    apiPostJsonStatus(request, w.adminToken, `/api/clients/${id}/merge`, { mergeClientId, email });

  expect((await merge(keep.id, keep.id)).status).toBe(400);
  for (const stranger of [otherPhone, otherDocument]) {
    const notDup = await merge(keep.id, stranger.id);
    expect(notDup.status).toBe(409);
    expect(notDup.text).toContain("CLIENTS_NOT_DUPLICATES");
  }
  const badEmail = await merge(keep.id, gone.id, "otro@ejemplo.com");
  expect(badEmail.status).toBe(400);
  expect(badEmail.text).toContain("CLIENT_MERGE_EMAIL_INVALID");
  expect((await merge(keep.id, 99_999_999)).status).toBe(404);

  expect((await merge(keep.id, gone.id)).status).toBe(200);
  const twice = await merge(keep.id, gone.id);
  expect(twice.status).toBe(409);
  expect(twice.text).toContain("CLIENT_INACTIVE");
});

test("AC8 · the professional neither sees nor merges duplicates", async ({ request }) => {
  const { keep, gone } = await twins(request);
  const prof = await professionalWithAccess(request, w.adminToken, "Profe Dup");
  const token = await loginApi(request, prof.email);
  const list = await request.get(`${apiBaseUrl()}/api/clients/duplicates`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(list.status()).toBe(403);
  const merge = await apiPostJsonStatus(request, token, `/api/clients/${keep.id}/merge`, { mergeClientId: gone.id, email: null });
  expect(merge.status).toBe(403);
  const dismiss = await apiPostJsonStatus(request, token, `/api/clients/${keep.id}/not-duplicate`, { otherClientId: gone.id });
  expect(dismiss.status).toBe(403);
  expect((await getClient(request, gone.id)).active).toBe(true);
});

test("AC9 · mobile and dark theme: fichas stacked, no horizontal scroll, 44 px buttons", async ({ page, request }) => {
  await twins(request);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openClients(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByTestId("clients-filter-duplicates").click();
  await page.getByTestId("client-duplicate-review").click();

  const dialog = page.getByTestId("client-duplicate-dialog");
  await expect(dialog).toBeVisible();
  const boxes = await page.locator('[data-testid^="client-duplicate-option-"]').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width };
    }),
  );
  expect(boxes).toHaveLength(2);
  expect(boxes[1].top).toBeGreaterThan(boxes[0].top); // stacked, not side by side
  expect(Math.abs(boxes[1].left - boxes[0].left)).toBeLessThan(2);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(scroll).toBeLessThanOrEqual(0);
  for (const id of ["client-duplicate-merge", "client-duplicate-dismiss-dialog"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  }
});
