import { describe, expect, it } from "vitest";
import { hasWrongRucCheckDigit } from "./validateRuc";

describe("hasWrongRucCheckDigit", () => {
  it.each(["1137152-8", "80000005-6", "80023456-1", " 12345678-9 "])("accepts %s", (ruc) => {
    expect(hasWrongRucCheckDigit(ruc)).toBe(false);
  });

  it.each(["80023456-7", "80000005-5", "1137152-18"])("flags %s", (ruc) => {
    expect(hasWrongRucCheckDigit(ruc)).toBe(true);
  });

  it("starts the weights over after eleven", () => {
    expect(hasWrongRucCheckDigit("100000000001-6")).toBe(false);
  });

  it.each(["80000005", "abc-1", ""])("leaves the badly formed %s to the format rule", (ruc) => {
    expect(hasWrongRucCheckDigit(ruc)).toBe(false);
  });
});
