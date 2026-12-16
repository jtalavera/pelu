import { describe, expect, it } from "vitest";
import {
  blocksFromDrafts,
  calculatedRatio,
  draftsFromBlocks,
  newBlock,
  newComponent,
  newOxidizer,
  parseAmount,
  productTotals,
  unavailableCount,
  type BlockDraft,
} from "./colorFormula";

function block(over: Partial<BlockDraft> = {}): BlockDraft {
  const b = newBlock("ROOT");
  b.components = [{ ...newComponent(), name: "Majirel 7.1", free: true, quantity: "30" }];
  return { ...b, ...over };
}

describe("parseAmount", () => {
  it("accepts a comma or a dot and refuses anything else", () => {
    expect(parseAmount("12,5")).toBe(12.5);
    expect(parseAmount(" 30 ")).toBe(30);
    for (const bad of ["", "abc", "1,2,3", "-5", "1e3"]) expect(parseAmount(bad)).toBeNull();
  });
});

describe("blocksFromDrafts (HU-FTE-02 criterios 1, 2, 4 y 5)", () => {
  it("builds the formula the server expects", () => {
    const b = block({ poseMinutes: "35", oxidizer: { ...newOxidizer(), quantity: "60", ratio: null } });
    const { blocks, errors } = blocksFromDrafts([b]);
    expect(errors).toEqual({});
    expect(blocks).toEqual([
      {
        zone: "ROOT",
        components: [{ name: "Majirel 7.1", quantity: 30, unit: "g" }],
        oxidizer: { volume: "20", quantity: 60, unit: "ml", ratio: "1 : 2" },
        poseMinutes: 35,
      },
    ]);
  });

  it("keeps the catalog product id and the typed tone", () => {
    const c = { ...newComponent(), productId: 7, name: "Majirel", tone: " 7.1 ", quantity: "12,5" };
    const { blocks } = blocksFromDrafts([block({ components: [c] })]);
    expect(blocks[0].components).toEqual([{ productId: 7, name: "Majirel", tone: "7.1", quantity: 12.5, unit: "g" }]);
  });

  it("names each failure by the server's path with the rule", () => {
    const bad = block({
      zone: "OTHER",
      zoneName: "",
      poseMinutes: "241",
      components: [
        { ...newComponent(), free: true, name: "", quantity: "0" },
        { ...newComponent(), free: true, name: "x", quantity: "1000,5", tone: "t".repeat(41) },
      ],
      oxidizer: { ...newOxidizer(), volume: "OTHER", volumeOther: "", quantity: "" },
    });
    const { errors } = blocksFromDrafts([bad]);
    expect(errors).toMatchObject({
      "blocks[0].zoneName": "required",
      "blocks[0].poseMinutes": "pose",
      "blocks[0].components[0].name": "name",
      "blocks[0].components[0].quantity": "quantity",
      "blocks[0].components[1].quantity": "quantity",
      "blocks[0].components[1].tone": "tooLong",
      "blocks[0].oxidizer.volumeOther": "required",
      "blocks[0].oxidizer.quantity": "quantity",
    });
  });

  it("accepts 0 and 240 minutes and refuses 12.5 or text", () => {
    expect(blocksFromDrafts([block({ poseMinutes: "0" })]).errors).toEqual({});
    expect(blocksFromDrafts([block({ poseMinutes: "240" })]).errors).toEqual({});
    expect(blocksFromDrafts([block({ poseMinutes: "12,5" })]).errors["blocks[0].poseMinutes"]).toBe("pose");
    expect(blocksFromDrafts([block({ poseMinutes: "x" })]).errors["blocks[0].poseMinutes"]).toBe("pose");
  });

  it("a typed proportion overrides the calculated one", () => {
    const b = block({ oxidizer: { ...newOxidizer(), quantity: "60", ratio: "1 : 1,5" } });
    expect(blocksFromDrafts([b]).blocks[0].oxidizer?.ratio).toBe("1 : 1,5");
  });
});

describe("calculatedRatio (criterio 4)", () => {
  it("is 1 : oxidizer / dye, rounded, and empty while it cannot be told", () => {
    const b = block({ components: [{ ...newComponent(), name: "a", quantity: "20" }, { ...newComponent(), name: "b", quantity: "20" }], oxidizer: { ...newOxidizer(), quantity: "60" } });
    expect(calculatedRatio(b)).toBe("1 : 1,5");
    expect(calculatedRatio({ ...b, oxidizer: null })).toBeNull();
    expect(calculatedRatio({ ...b, oxidizer: { ...newOxidizer(), quantity: "" } })).toBeNull();
    expect(calculatedRatio({ ...b, components: [] })).toBeNull();
  });
});

describe("productTotals (criterio 7)", () => {
  it("adds each product up across the blocks, by product and unit", () => {
    const a = { ...newComponent(), productId: 7, name: "Majirel", quantity: "30" };
    const b = { ...newComponent(), productId: 7, name: "Majirel", quantity: "12,5" };
    const c = { ...newComponent(), free: true, name: "Tóner", quantity: "10", unit: "ml" as const };
    const d = { ...newComponent(), name: "Sin cantidad", quantity: "" };
    const totals = productTotals([block({ components: [a, c] }), block({ zone: "ENDS", components: [b, d] })]);
    expect(totals.map((t) => [t.name, t.unit, t.total])).toEqual([
      ["Majirel", "g", 42.5],
      ["Tóner", "ml", 10],
    ]);
  });
});

describe("draftsFromBlocks (HU-FTE-03 criterio 4)", () => {
  const saved = [{ zone: "ROOT" as const, components: [{ productId: 7, name: "Majirel", quantity: 30, unit: "g" as const }, { productId: 8, name: "Viejo", quantity: 5, unit: "g" as const }] }];

  it("turns the products that are no longer available into free text, keeping their name", () => {
    const drafts = draftsFromBlocks(saved, [8]);
    expect(drafts[0].components.map((c) => [c.name, c.productId, c.free])).toEqual([
      ["Majirel", 7, false],
      ["Viejo", null, true],
    ]);
    expect(unavailableCount(saved, [8])).toBe(1);
    expect(unavailableCount(saved, [])).toBe(0);
  });

  it("shows amounts the way they are typed", () => {
    const d = draftsFromBlocks([{ zone: "TONER", components: [{ name: "x", quantity: 12.5, unit: "ml" }], poseMinutes: 35 }]);
    expect(d[0].components[0].quantity).toBe("12,5");
    expect(d[0].poseMinutes).toBe("35");
  });
});
