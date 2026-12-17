import { expect, type Page } from "@playwright/test";

/**
 * HU-58: provisioned dynamically by `global-setup.ts` (once, before the whole suite runs) via the
 * real Platform Admin API — creates a tenant, invites this email as its admin, and activates it —
 * instead of a hardcoded backend boot seed. `FemmeDataInitializer` no longer creates any tenant or
 * user.
 */
export const DEMO_EMAIL = "isabelzymanscki@gmail.com";
export const DEMO_PASSWORD = "Demo123!";
/**
 * HU-41 follow-up: an invited tenant ADMIN sets a required full name when activating. The demo
 * admin's is provisioned here and surfaces in the topbar user chip and the dashboard greeting.
 */
export const DEMO_FULL_NAME = "Isabel Zymanscki";

/**
 * HU-34: a tenant-independent PLATFORM_ADMIN used by HU-35's login-routing tests. Bootstrapped by
 * `PlatformAdminBootstrap` (HU-57) on every boot with zero PLATFORM_ADMIN users — see
 * application-e2e.properties' app.femme.platform-admin.* for these exact credentials.
 */
export const PLATFORM_ADMIN_EMAIL = "platform-admin@pelu";
export const PLATFORM_ADMIN_PASSWORD = ".The.Platform@admin.2026";

/**
 * Injected before every page navigation to mark all guided tours as "seen".
 * This prevents the Joyride auto-start (700 ms setTimeout in useTour) from
 * covering the page with its overlay (z-index 10000) and blocking test interactions.
 */
function markToursSeenScript() {
  const PREFIX = "femme.tour.seen.";
  const keys = [
    "billing",
    "booking-settings",
    "business-settings",
    "calendar",
    "client-detail",
    "client-technical-sheet",
    "clients",
    "dashboard",
    "fiscal-stamp",
    "login",
    "products",
    "professionals",
    "services",
  ];
  for (const k of keys) {
    localStorage.setItem(PREFIX + k, "true");
  }
  /** Keep UI strings aligned with assertions (navigator may be es-* by default). */
  localStorage.setItem("cursor_poc.i18n.language", "en");
}

export async function loginAsDemo(page: Page) {
  // Mark all guided tours as "seen" so useTour's auto-start timer never fires
  // and the Joyride overlay (z-index 10000) never blocks test interactions.
  await page.addInitScript(markToursSeenScript);
  await page.goto("/login");
  await page.getByLabel("Email").fill(DEMO_EMAIL);
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  const loginPromise = page.waitForResponse((r) => {
    try {
      const u = new URL(r.url());
      return u.pathname.endsWith("/api/auth/login") && r.request().method() === "POST";
    } catch {
      return false;
    }
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  const loginResp = await loginPromise;
  expect(loginResp.ok(), `login failed (${loginResp.status()}): ${loginResp.statusText()}`).toBeTruthy();
  await expect(page).toHaveURL(/\/app/, { timeout: 25_000 });
  // The admin lands on «Resumen» (HU-77).
  await expect(page.getByTestId("resumen-title")).toBeVisible({
    timeout: 20_000,
  });
}

export async function loginAs(page: Page, email: string, password: string) {
  await page.addInitScript(markToursSeenScript);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  const loginPromise = page.waitForResponse((r) => {
    try {
      const u = new URL(r.url());
      return u.pathname.endsWith("/api/auth/login") && r.request().method() === "POST";
    } catch {
      return false;
    }
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  const loginResp = await loginPromise;
  expect(loginResp.ok(), `login failed (${loginResp.status()}): ${loginResp.statusText()}`).toBeTruthy();
  await expect(page).toHaveURL(/\/app/, { timeout: 25_000 });
}

/**
 * HU-35 AC-2: logs in through the single, shared login screen and expects the Platform Admin
 * routing destination (`/platform`), not the tenant business panel (`/app`).
 */
export async function loginAsPlatformAdmin(page: Page) {
  await page.addInitScript(markToursSeenScript);
  await page.goto("/login");
  await page.getByLabel("Email").fill(PLATFORM_ADMIN_EMAIL);
  await page.getByLabel("Password").fill(PLATFORM_ADMIN_PASSWORD);
  const loginPromise = page.waitForResponse((r) => {
    try {
      const u = new URL(r.url());
      return u.pathname.endsWith("/api/auth/login") && r.request().method() === "POST";
    } catch {
      return false;
    }
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  const loginResp = await loginPromise;
  expect(loginResp.ok(), `login failed (${loginResp.status()}): ${loginResp.statusText()}`).toBeTruthy();
  await expect(page).toHaveURL(/\/platform/, { timeout: 25_000 });
  // PlatformAdminRoute gates rendering behind an async /api/me fetch (unlike ProtectedRoute's
  // synchronous sessionStorage check for /app), so the URL can change before PlatformShell — and
  // its useIdleLogout timer — actually mounts. Wait for real dashboard content, same as
  // loginAsDemo does for /app, so callers relying on the idle timer's clock starting immediately
  // (e.g. tests using page.clock) aren't racing this fetch.
  await expect(page.getByRole("heading", { name: "Platform Admin", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
}


/**
 * Enters the demo tenant as its administrator the way the Platform Admin's "Open as administrator"
 * does (issue #310), but in THIS page: mints the impersonation token through the API and opens the
 * `/impersonate#token=…` handoff. The session is flagged as an impersonation (`/api/me`), which is
 * what unlocks the business fiscal data (HU-82).
 */
export async function loginAsDemoImpersonation(
  page: Page,
  request: import("@playwright/test").APIRequestContext,
  tenantId = 1,
) {
  const { impersonateTenantApi } = await import("./api");
  const token = await impersonateTenantApi(request, tenantId);
  await page.addInitScript(markToursSeenScript);
  await page.goto(`/impersonate#token=${encodeURIComponent(token)}`);
  await expect(page).toHaveURL(/\/app/, { timeout: 25_000 });
  await expect(page.getByTestId("impersonation-banner")).toBeVisible({ timeout: 20_000 });
}
