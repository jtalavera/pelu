import { describe, expect, it } from "vitest";
import { formatDocumentNumber, stripDocumentSeparators } from "./documentNumberMask";

describe("documentNumberMask", () => {
  it("groups a RUC by thousands and keeps the check digit", () => {
    expect(formatDocumentNumber("RUC", "80000005-6")).toBe("80.000.005-6");
    expect(formatDocumentNumber("RUC", "80.000.005-6")).toBe("80.000.005-6");
    expect(formatDocumentNumber("RUC", "8000000")).toBe("8.000.000");
    expect(formatDocumentNumber("RUC", "80000005-")).toBe("80.000.005-");
  });

  it("groups a Paraguayan cédula", () => {
    expect(formatDocumentNumber("CEDULA_PARAGUAYA", "2254296")).toBe("2.254.296");
    expect(formatDocumentNumber("CEDULA_PARAGUAYA", "123")).toBe("123");
  });

  it("leaves other document types without separators", () => {
    expect(formatDocumentNumber("PASAPORTE", "AB.123.456")).toBe("AB123456");
  });

  it("does not hide non-numeric input, so validation can report it", () => {
    expect(formatDocumentNumber("RUC", "abc")).toBe("abc");
    expect(formatDocumentNumber("RUC", "12a45")).toBe("12a45");
  });

  it("strips the dots", () => {
    expect(stripDocumentSeparators("80.000.005-6")).toBe("80000005-6");
    expect(formatDocumentNumber("RUC", "")).toBe("");
  });
});
