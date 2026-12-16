import { describe, expect, it } from "vitest";
import { originFromAddress } from "./publicBooking";

describe("originFromAddress (RSV-10)", () => {
  it("reads the ?c= of the page address", () => {
    expect(originFromAddress("?c=instagram")).toBe("instagram");
    expect(originFromAddress("?x=1&c=local")).toBe("local");
  });

  it("is null without it, and never sends anything odd or long", () => {
    expect(originFromAddress("")).toBeNull();
    expect(originFromAddress("?c=")).toBeNull();
    expect(originFromAddress("?c=<script>")).toBeNull();
    expect(originFromAddress(`?c=${"x".repeat(40)}`)).toBeNull();
  });
});
