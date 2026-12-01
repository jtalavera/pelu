import { describe, expect, it } from "vitest";
import { buildIcs } from "./publicBookingIcs";

const event = {
  uid: "2026-12-11T12:00:00Z-bella",
  title: "Corte en Salón Bella",
  startAt: "2026-12-11T12:00:00Z",
  endAt: "2026-12-11T13:00:00Z",
  location: "Av. Mcal. López 1234, Asunción",
  description: "Con Ana; trae, por favor, tu código",
};

describe("buildIcs", () => {
  const ics = buildIcs(event, new Date("2026-12-01T10:00:00Z"));

  it("is a calendar with one event in absolute UTC times", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("DTSTART:20261211T120000Z");
    expect(ics).toContain("DTEND:20261211T130000Z");
    expect(ics).toContain("DTSTAMP:20261201T100000Z");
    expect(ics).toContain("UID:2026-12-11T12:00:00Z-bella");
  });

  it("escapes commas and semicolons, and writes the address", () => {
    expect(ics).toContain("LOCATION:Av. Mcal. López 1234\\, Asunción");
    expect(ics).toContain("DESCRIPTION:Con Ana\\; trae\\, por favor\\, tu código");
  });

  it("uses CRLF line ends and folds long lines", () => {
    expect(ics).not.toMatch(/[^\r]\n/);
    const long = buildIcs({ ...event, description: "x".repeat(200) });
    expect(long.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });

  it("leaves out the optional lines it was not given", () => {
    const bare = buildIcs({ ...event, location: undefined, description: undefined });
    expect(bare).not.toContain("LOCATION");
    expect(bare).not.toContain("DESCRIPTION");
  });
});
