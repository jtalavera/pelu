import { describe, expect, it } from "vitest";
import { technicalErrorField, technicalFields } from "./technicalRecord";

describe("technicalErrorField", () => {
  it("returns the field a TECHNICAL_ENTRY_INVALID names, and null for anything else", () => {
    expect(technicalErrorField(new Error(JSON.stringify({ error: "TECHNICAL_ENTRY_INVALID", field: "rating" })))).toBe("rating");
    expect(technicalErrorField(new Error(JSON.stringify({ error: "OTHER", field: "rating" })))).toBeNull();
    expect(technicalErrorField(new Error(JSON.stringify({ error: "TECHNICAL_ENTRY_INVALID" })))).toBeNull();
    expect(technicalErrorField(new Error("not json"))).toBeNull();
    expect(technicalErrorField(undefined)).toBeNull();
  });
});

describe("technicalFields", () => {
  it("Color: technique, result, rating and general notes, with the server's limits", () => {
    expect(technicalFields("COLOR")).toEqual([
      { key: "technique", kind: "text", max: 120 },
      { key: "result", kind: "text", max: 120 },
      { key: "rating", kind: "rating" },
      { key: "generalNotes", kind: "textarea", max: 1000 },
    ]);
  });

  it("Libre: notes (2000) and general notes (1000)", () => {
    expect(technicalFields("LIBRE")).toEqual([
      { key: "notes", kind: "textarea", max: 2000 },
      { key: "generalNotes", kind: "textarea", max: 1000 },
    ]);
  });
});
