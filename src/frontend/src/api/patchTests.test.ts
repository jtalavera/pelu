import { describe, expect, it } from "vitest";
import { alertKinds, type ClientAlerts } from "./patchTests";

const alerts = (over: Partial<ClientAlerts> = {}): ClientAlerts => ({
  allergy: false,
  patchStatus: "VALID",
  validityMonths: 6,
  lastTestOn: null,
  ...over,
});

describe("alertKinds (HU-FTE-06 criterio 5)", () => {
  it("una clienta sin nada no tiene alertas", () => {
    expect(alertKinds(alerts({ patchStatus: "NONE" }), false)).toEqual([]);
  });

  it("la alergia se avisa aunque el servicio no pida test", () => {
    expect(alertKinds(alerts({ allergy: true, patchStatus: "NONE" }), false)).toEqual(["allergy"]);
  });

  it("si el servicio pide test: sin test registrado, vencido o pendiente avisan, y uno vigente no", () => {
    expect(alertKinds(alerts({ patchStatus: "NONE" }), true)).toEqual(["none"]);
    expect(alertKinds(alerts({ patchStatus: "EXPIRED" }), true)).toEqual(["missing"]);
    expect(alertKinds(alerts({ patchStatus: "PENDING" }), true)).toEqual(["missing"]);
    expect(alertKinds(alerts({ patchStatus: "VALID" }), true)).toEqual([]);
  });

  it("un test positivo avisa si el servicio lo pide, o siempre en la ficha de la clienta", () => {
    expect(alertKinds(alerts({ patchStatus: "POSITIVE" }), true)).toEqual(["positive"]);
    expect(alertKinds(alerts({ patchStatus: "POSITIVE" }), false)).toEqual([]);
    expect(alertKinds(alerts({ patchStatus: "POSITIVE" }), false, true)).toEqual(["positive"]);
  });

  it("alergia y positivo salen juntos, la alergia primero", () => {
    expect(alertKinds(alerts({ allergy: true, patchStatus: "POSITIVE" }), true)).toEqual(["allergy", "positive"]);
  });
});
