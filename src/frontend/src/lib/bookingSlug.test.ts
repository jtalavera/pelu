import { describe, expect, it } from "vitest";
import { slugProblem } from "./bookingSlug";

describe("slugProblem", () => {
  it("accepts a normal address, in any case and with spaces around", () => {
    expect(slugProblem("salon-bella")).toBeNull();
    expect(slugProblem("  Salon-Bella-2  ")).toBeNull();
    expect(slugProblem("abc")).toBeNull();
    expect(slugProblem("a".repeat(40))).toBeNull();
  });

  it("rejects what is too short or too long", () => {
    expect(slugProblem("ab")).toBe("LENGTH");
    expect(slugProblem("")).toBe("LENGTH");
    expect(slugProblem("a".repeat(41))).toBe("LENGTH");
  });

  it("rejects spaces, accents, symbols and misplaced hyphens", () => {
    for (const bad of ["con espacios", "tilde-ñ", "bella_salon", "-bella", "bella-", "be--lla", "bella.com"]) {
      expect(slugProblem(bad), bad).toBe("FORMAT");
    }
  });
});
