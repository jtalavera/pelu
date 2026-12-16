import {
  FORMULA_MAX_BLOCKS,
  FORMULA_MAX_COMPONENTS,
  type FormulaBlock,
  type FormulaUnit,
  type FormulaVolume,
  type FormulaZone,
} from "../api/technicalRecord";

/**
 * HU-FTE-02: the color formula as the screen edits it. Numbers stay as the text the person typed
 * (so «12,» or an empty box are not lost mid-typing) and become numbers only when it is saved;
 * the limits repeat the server's schema, which has the last word and names the field that fails.
 */
export type ComponentDraft = {
  key: string;
  /** The catalog product, or null for free text («Otro»). */
  productId: number | null;
  /** Free text («Otro») instead of the catalog search. */
  free: boolean;
  name: string;
  tone: string;
  quantity: string;
  unit: FormulaUnit;
};

export type OxidizerDraft = {
  volume: FormulaVolume;
  volumeOther: string;
  quantity: string;
  unit: FormulaUnit;
  /** What the person typed over the calculated proportion, or null to show the calculated one. */
  ratio: string | null;
};

export type BlockDraft = {
  key: string;
  zone: FormulaZone;
  zoneName: string;
  components: ComponentDraft[];
  oxidizer: OxidizerDraft | null;
  poseMinutes: string;
};

export const ZONES: FormulaZone[] = ["ROOT", "LENGTHS", "ENDS", "TONER", "OTHER"];
export const VOLUMES: FormulaVolume[] = ["10", "20", "30", "40", "OTHER"];

let seq = 0;
const nextKey = () => `f${(seq += 1)}`;

export const newComponent = (): ComponentDraft => ({ key: nextKey(), productId: null, free: false, name: "", tone: "", quantity: "", unit: "g" });
export const newBlock = (zone: FormulaZone = "ROOT"): BlockDraft => ({
  key: nextKey(),
  zone,
  zoneName: "",
  components: [newComponent()],
  oxidizer: null,
  poseMinutes: "",
});
export const newOxidizer = (): OxidizerDraft => ({ volume: "20", volumeOther: "", quantity: "", unit: "ml", ratio: null });

/** «12,5» and «12.5» are the same amount. */
export function parseAmount(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "" || !/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const show = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/** Drafts from a saved formula; products that are no longer available turn into free text. */
export function draftsFromBlocks(blocks: FormulaBlock[] | undefined, unavailable: number[] = []): BlockDraft[] {
  return (blocks ?? []).map((b) => ({
    key: nextKey(),
    zone: b.zone,
    zoneName: b.zoneName ?? "",
    components: (b.components ?? []).map((c) => {
      const productId = c.productId != null && !unavailable.includes(c.productId) ? c.productId : null;
      return {
      key: nextKey(),
      productId,
      free: productId == null,
      name: c.name,
      tone: c.tone ?? "",
      quantity: show(c.quantity),
      unit: c.unit,
      };
    }),
    oxidizer: b.oxidizer
      ? {
          volume: b.oxidizer.volume,
          volumeOther: b.oxidizer.volumeOther ?? "",
          quantity: show(b.oxidizer.quantity),
          unit: b.oxidizer.unit,
          ratio: b.oxidizer.ratio ?? null,
        }
      : null,
    poseMinutes: b.poseMinutes == null ? "" : String(b.poseMinutes),
  }));
}

/** How many of a copied formula's catalog products are no longer available. */
export function unavailableCount(blocks: FormulaBlock[] | undefined, unavailable: number[]): number {
  return (blocks ?? []).flatMap((b) => b.components ?? []).filter((c) => c.productId != null && unavailable.includes(c.productId)).length;
}

/** The proportion 1 : x between the dye of a block and its oxidizer, or null while it cannot be told. */
export function calculatedRatio(block: BlockDraft): string | null {
  const ox = block.oxidizer ? parseAmount(block.oxidizer.quantity) : null;
  if (ox == null || ox <= 0) return null;
  const dye = block.components.reduce((sum, c) => sum + (parseAmount(c.quantity) ?? 0), 0);
  if (dye <= 0) return null;
  return `1 : ${show(ox / dye)}`;
}

export type FormulaErrors = Record<string, string>;
type Rule = "required" | "quantity" | "tooLong" | "pose" | "name";

/**
 * The formula to send, or the errors by path (`blocks[0].components[1].quantity`, like the server's)
 * with the rule that failed; the screen words each one with its example.
 */
export function blocksFromDrafts(drafts: BlockDraft[]): { blocks: FormulaBlock[]; errors: Record<string, Rule> } {
  const errors: Record<string, Rule> = {};
  const blocks: FormulaBlock[] = [];
  if (drafts.length > FORMULA_MAX_BLOCKS) errors.blocks = "tooLong";
  drafts.forEach((d, i) => {
    const path = `blocks[${i}]`;
    const block: FormulaBlock = { zone: d.zone };
    if (d.zone === "OTHER") {
      const name = d.zoneName.trim();
      if (name === "") errors[`${path}.zoneName`] = "required";
      else if (name.length > 40) errors[`${path}.zoneName`] = "tooLong";
      else block.zoneName = name;
    }
    if (d.components.length > FORMULA_MAX_COMPONENTS) errors[`${path}.components`] = "tooLong";
    const components = d.components.map((c, j) => {
      const cp = `${path}.components[${j}]`;
      const name = c.name.trim();
      if (c.productId == null) {
        if (name === "") errors[`${cp}.name`] = "name";
        else if (name.length > 80) errors[`${cp}.name`] = "tooLong";
      }
      if (c.tone.trim().length > 40) errors[`${cp}.tone`] = "tooLong";
      const q = parseAmount(c.quantity);
      if (q == null || q <= 0 || q > 1000) errors[`${cp}.quantity`] = "quantity";
      return {
        ...(c.productId != null ? { productId: c.productId } : {}),
        name,
        ...(c.tone.trim() ? { tone: c.tone.trim() } : {}),
        quantity: q ?? 0,
        unit: c.unit,
      };
    });
    if (components.length > 0) block.components = components;
    if (d.oxidizer) {
      const op = `${path}.oxidizer`;
      const q = parseAmount(d.oxidizer.quantity);
      if (q == null || q <= 0 || q > 1000) errors[`${op}.quantity`] = "quantity";
      const other = d.oxidizer.volumeOther.trim();
      if (d.oxidizer.volume === "OTHER" && (other === "" || other.length > 20)) errors[`${op}.volumeOther`] = other === "" ? "required" : "tooLong";
      const ratio = (d.oxidizer.ratio ?? calculatedRatio(d) ?? "").trim();
      if (ratio.length > 20) errors[`${op}.ratio`] = "tooLong";
      block.oxidizer = {
        volume: d.oxidizer.volume,
        ...(d.oxidizer.volume === "OTHER" ? { volumeOther: other } : {}),
        quantity: q ?? 0,
        unit: d.oxidizer.unit,
        ...(ratio ? { ratio } : {}),
      };
    }
    const pose = d.poseMinutes.trim();
    if (pose !== "") {
      const n = Number(pose);
      if (!/^\d+$/.test(pose) || n > 240) errors[`${path}.poseMinutes`] = "pose";
      else block.poseMinutes = n;
    }
    blocks.push(block);
  });
  return { blocks, errors };
}

export type ProductTotal = { key: string; name: string; unit: FormulaUnit; total: number };

/** HU-FTE-02 criterio 7: what each product adds up to across all the blocks (no stock moves). */
export function productTotals(drafts: BlockDraft[]): ProductTotal[] {
  const totals = new Map<string, ProductTotal>();
  for (const b of drafts) {
    for (const c of b.components) {
      const q = parseAmount(c.quantity);
      const name = c.name.trim();
      if (q == null || q <= 0 || name === "") continue;
      const key = `${c.productId ?? `n:${name.toLowerCase()}`}|${c.unit}`;
      const row = totals.get(key) ?? { key, name, unit: c.unit, total: 0 };
      row.total += q;
      totals.set(key, row);
    }
  }
  return [...totals.values()];
}

export const formatTotal = show;
