import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_TOKEN_STORAGE_KEY } from "./baseUrl";
import { femmeJson } from "./femmeClient";
import { onSessionExpired } from "../auth/sessionExpired";

function reply(status: number, body = ""): Response {
  return new Response(body, { status });
}

describe("femmeJson · una sesión vencida", () => {
  let expired: ReturnType<typeof vi.fn<() => void>>;
  let off: () => void;

  beforeEach(() => {
    sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, "dead-token");
    expired = vi.fn<() => void>();
    off = onSessionExpired(expired);
  });

  afterEach(() => {
    off();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("avisa que la sesión venció cuando la llamada y /api/me responden 401", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(401));
    await expect(femmeJson("/api/appointments?from=a&to=b")).rejects.toThrow();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("avisa una sola vez aunque fallen varias llamadas juntas", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(401));
    await Promise.allSettled([femmeJson("/api/a"), femmeJson("/api/b"), femmeJson("/api/c")]);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("no cierra la sesión si el 401 es solo de esa llamada y /api/me sigue bien", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("/api/me") ? reply(200, "{}") : reply(401, '{"error":"X"}'),
    );
    await expect(femmeJson("/api/algo")).rejects.toThrow();
    expect(expired).not.toHaveBeenCalled();
  });

  it("no avisa cuando no hay sesión iniciada", async () => {
    sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(401));
    await expect(femmeJson("/api/algo")).rejects.toThrow();
    expect(expired).not.toHaveBeenCalled();
  });

  it("un error 500 sigue siendo un error de la pantalla, no una sesión vencida", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(500, "boom"));
    await expect(femmeJson("/api/algo")).rejects.toThrow("boom");
    expect(expired).not.toHaveBeenCalled();
  });
});
