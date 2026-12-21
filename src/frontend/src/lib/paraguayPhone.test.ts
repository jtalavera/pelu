import { describe, expect, it } from "vitest";
import {
  digitsOnly,
  formatParaguayPhone,
  isCompleteParaguayPhone,
  toLocalParaguayPhone,
} from "./paraguayPhone";

describe("digitsOnly", () => {
  it("strips spaces, parens, and hyphens", () => {
    expect(digitsOnly("(0981) 123-456")).toBe("0981123456");
  });

  it("returns empty for null-ish", () => {
    expect(digitsOnly("")).toBe("");
  });
});

describe("formatParaguayPhone", () => {
  it.each([
    ["", ""],
    ["0", "(0"],
    ["09", "(09"],
    ["098", "(098"],
    ["0981", "(0981"],
    ["09811", "(0981) 1"],
    ["0981123", "(0981) 123"],
    ["09811234", "(0981) 123-4"],
    ["098112345", "(0981) 123-45"],
    ["0981123456", "(0981) 123-456"],
  ])("formats %s -> %s", (input, expected) => {
    expect(formatParaguayPhone(input)).toBe(expected);
  });

  it("ignores characters past 10 digits", () => {
    expect(formatParaguayPhone("09811234567890")).toBe("(0981) 123-456");
  });

  it("ignores non-digits already present", () => {
    expect(formatParaguayPhone("(0981) 123-456 ext 12")).toBe("(0981) 123-456");
  });
});

describe("isCompleteParaguayPhone", () => {
  it("accepts full 10-digit numbers", () => {
    expect(isCompleteParaguayPhone("(0981) 123-456")).toBe(true);
    expect(isCompleteParaguayPhone("0981123456")).toBe(true);
  });

  it("rejects partial numbers", () => {
    expect(isCompleteParaguayPhone("(0981) 123-4")).toBe(false);
    expect(isCompleteParaguayPhone("")).toBe(false);
  });
});

describe("toLocalParaguayPhone", () => {
  it.each([
    ["+595982402579", "(0982) 402-579"],
    ["595982402579", "(0982) 402-579"],
    ["+595 982 402 579", "(0982) 402-579"],
  ])("turns the international %s into %s (the form accepts it)", (input, expected) => {
    expect(toLocalParaguayPhone(input)).toBe(expected);
    expect(isCompleteParaguayPhone(toLocalParaguayPhone(input))).toBe(true);
  });

  it("leaves a number already in local shape, foreign or partial, as it is", () => {
    expect(toLocalParaguayPhone("0982402579")).toBe("0982402579");
    expect(toLocalParaguayPhone("(0982) 402-579")).toBe("(0982) 402-579");
    expect(toLocalParaguayPhone("+14155550123")).toBe("+14155550123");
    expect(toLocalParaguayPhone("021 123")).toBe("021 123");
  });

  it("returns an empty string for null, undefined or blank", () => {
    expect(toLocalParaguayPhone(null)).toBe("");
    expect(toLocalParaguayPhone(undefined)).toBe("");
    expect(toLocalParaguayPhone("  ")).toBe("");
  });
});
