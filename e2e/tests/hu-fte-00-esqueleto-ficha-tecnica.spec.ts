import { expect, test, type APIRequestContext } from "@playwright/test";

import { API_BASE, apiPostJson, authHeaders, loginAsDemoApi, loginPlatformAdminApi } from "../fixtures/api";
import { DEMO_PASSWORD } from "../fixtures/auth";
import { createProfessionalWithLogin } from "../fixtures/booking";
import { setGlobalFlag, setTenantFlag } from "../fixtures/commissions";

// Épica B · B0 — el esqueleto de la ficha técnica detrás de su flag
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md (§7.1 y §7.2, B0)
//
// B0 no tiene pantallas: deja listo el flag y el acceso. Cobertura:
//  flag .............. `TECHNICAL_RECORD` nace apagado; valor efectivo = global ∧ tier ∧ tenant (como el resto)
//  acceso ............ apagado: `403 TECHNICAL_RECORD_DISABLED` para la administradora y para la profesional;
//                      encendido: pasan las dos (y también una sesión por PIN de un dispositivo compartido)
//  sin sesión ........ no entra
//  rutas de la profesional ... las de la ficha técnica están en la lista blanca (JUnit: ProfessionalAccessPolicyTest); las plantillas del salón, no
//  (el aislamiento entre salones: mt-isolation/mt-ficha-tecnica.spec.ts)

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const FLAG = "TECHNICAL_RECORD";
const ACCESS = `${API_BASE}/api/technical-record/access`;

test.describe("Épica B · B0 · Esqueleto de la ficha técnica", () => {
  let admin: string;

  const get = (request: APIRequestContext, token: string, path = ACCESS) =>
    request.get(path, { headers: authHeaders(token) });

  test.beforeAll(async ({ request }) => {
    admin = await loginAsDemoApi(request);
  });

  test.afterAll(async ({ request }) => {
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    await setGlobalFlag(request, FLAG, false);
  });

  test("el flag existe y arranca apagado: la ficha técnica responde 403 TECHNICAL_RECORD_DISABLED", async ({ request }) => {
    // The flag is registered (the platform can list it) and nothing turns it on by itself.
    const platform = await loginPlatformAdminApi(request);
    const flags = await request.get(`${API_BASE}/api/admin/feature-flags`, { headers: authHeaders(platform) });
    expect(flags.ok(), await flags.text()).toBeTruthy();
    expect(JSON.stringify(await flags.json())).toContain(FLAG);

    await setGlobalFlag(request, FLAG, false);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    const res = await get(request, admin);
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({ error: "TECHNICAL_RECORD_DISABLED" });
  });

  test("el valor efectivo es global y salón: con uno apagado sigue cerrado, con los dos encendidos abre", async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, false);
    expect((await get(request, admin)).status()).toBe(403); // global on, this salon off

    await setTenantFlag(request, TENANT_ID, FLAG, true);
    const ok = await get(request, admin);
    expect(ok.status(), await ok.text()).toBe(200);
    expect(await ok.json()).toEqual({ enabled: true });

    await setGlobalFlag(request, FLAG, false);
    expect((await get(request, admin)).status()).toBe(403); // salon on, global off
  });

  test("encendido, la profesional también pasa; apagado, también se cierra para ella", async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    const pro = await createProfessionalWithLogin(request, admin, "Prof Esqueleto", `prof-fte0-${Date.now()}@example.com`);
    expect((await get(request, pro.token)).status()).toBe(200);

    await setTenantFlag(request, TENANT_ID, FLAG, false);
    const closed = await get(request, pro.token);
    expect(closed.status()).toBe(403);
    expect(await closed.json()).toEqual({ error: "TECHNICAL_RECORD_DISABLED" });
  });

  test("una sesión por PIN de un dispositivo compartido también usa la ficha técnica", async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    const pin = String(100000 + Math.floor(Math.random() * 899999));
    const pro = await apiPostJson<{ id: number }>(request, admin, "/api/professionals", {
      fullName: `E2E Pin FTE0 ${Date.now()}`,
      pin,
      email: null,
    });
    const device = await apiPostJson<{ deviceToken: string }>(request, admin, "/api/shared-devices", {
      name: `E2E Dispositivo FTE0 ${Date.now()}`,
      password: DEMO_PASSWORD,
    });
    const login = await request.post(`${API_BASE}/api/shared-device/pin-login`, {
      headers: { "X-Femme-Device": device.deviceToken, "Content-Type": "application/json" },
      data: { professionalId: pro.id, pin },
    });
    expect(login.ok(), await login.text()).toBeTruthy();
    const session = (await login.json()) as { accessToken: string };

    const res = await request.get(ACCESS, {
      headers: { ...authHeaders(session.accessToken), "X-Femme-Device": device.deviceToken },
    });
    expect(res.status(), await res.text()).toBe(200);
  });

  test("sin sesión no entra", async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    expect([401, 403]).toContain((await request.get(ACCESS)).status());
  });

  test("las plantillas del salón son solo de la administradora (las rutas de la profesional: ProfessionalAccessPolicyTest)", async ({ request }) => {
    await setGlobalFlag(request, FLAG, true);
    await setTenantFlag(request, TENANT_ID, FLAG, true);
    const pro = await createProfessionalWithLogin(request, admin, "Prof Lista", `prof-fte0b-${Date.now()}@example.com`);

    // The routes of the record itself (B1/B3) do not exist yet, so only the policy can be checked
    // from outside: the professional never reaches the salon's templates.
    for (const method of ["get", "put"] as const) {
      const res = await request[method](`${API_BASE}/api/settings/technical-templates`, { headers: authHeaders(pro.token), data: {} });
      expect(res.status(), method).toBe(403);
    }
  });
});
