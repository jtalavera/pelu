import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button, Input, Label, Select } from "@design-system";
import { listServicesPaged } from "../api/services";
import { FORMULA_MAX_BLOCKS, FORMULA_MAX_COMPONENTS, type FormulaUnit, type FormulaVolume, type FormulaZone } from "../api/technicalRecord";
import {
  ZONES,
  VOLUMES,
  calculatedRatio,
  formatTotal,
  newBlock,
  newComponent,
  newOxidizer,
  productTotals,
  type BlockDraft,
  type ComponentDraft,
} from "../lib/colorFormula";
import { FieldValidationError } from "./FieldValidationError";

type ProductOption = { id: number; name: string };

/** Words a formula error by its path and the rule that failed, with the limit and an example. */
export function formulaErrorMessages(rules: Record<string, string>, t: TFunction): Record<string, string> {
  const limits: Record<string, number> = { name: 80, tone: 40, zoneName: 40, volumeOther: 20, ratio: 20 };
  const out: Record<string, string> = {};
  for (const [path, rule] of Object.entries(rules)) {
    const last = path.split(".").pop()!.replace(/\[\d+\]$/, "");
    out[path] =
      rule === "server"
        ? t("femme.technical.formula.error.server")
        : t(`femme.technical.formula.error.${rule}`, { max: limits[last] ?? 0, example: t(`femme.technical.formula.example.${last}`, { defaultValue: "" }) });
  }
  return out;
}

/** HU-FTE-02 criterio 3: the catalog's products, searched as the person types. */
function ProductPicker({ onPick, invalid, describedBy, id }: { onPick: (p: ProductOption) => void; invalid: boolean; describedBy?: string; id: string }) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ProductOption[]>([]);
  const [searched, setSearched] = useState(false);
  const stale = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term === "") {
      setResults([]);
      setSearched(false);
      return;
    }
    const mine = (stale.current += 1);
    const timer = window.setTimeout(() => {
      listServicesPaged<ProductOption>({ q: term, kind: "PRODUCT", active: true, size: 8 })
        .then((page) => {
          if (mine !== stale.current) return;
          setResults(page.content);
          setSearched(true);
        })
        .catch(() => {
          if (mine === stale.current) setSearched(true);
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Input
        id={id}
        type="search"
        value={q}
        invalid={invalid}
        aria-describedby={describedBy}
        placeholder={t("femme.technical.formula.productSearch")}
        data-testid="formula-component-product-search"
        onChange={(e) => setQ(e.target.value)}
      />
      {results.length > 0 ? (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-xl border border-line bg-surface p-0" role="listbox" aria-label={t("femme.technical.formula.productResults")}>
          {results.map((p) => (
            <li key={p.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="min-h-11 w-full px-3 text-left text-sm text-ink hover:bg-page"
                data-testid="formula-component-product-option"
                onClick={() => onPick(p)}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      ) : searched ? (
        <p className="m-0 text-sm text-ink-3" data-testid="formula-component-product-none">
          {t("femme.technical.formula.productNone")}
        </p>
      ) : null}
    </div>
  );
}

type Props = {
  blocks: BlockDraft[];
  onChange: (next: BlockDraft[]) => void;
  /** Messages by path (`blocks[0].components[1].quantity`). */
  errors: Record<string, string>;
};

/**
 * HU-FTE-02: the structured color formula — up to 4 blocks by zone, each with up to 6 components
 * (catalog product or free text, tone, amount, unit), an oxidizer whose proportion is calculated and
 * can be overwritten, and a pose time; below, what each product adds up to. Numeric boxes bring up
 * the numeric keyboard and every control is at least 44 px tall (RT-05). No costs, no stock.
 */
export function ColorFormulaEditor({ blocks, onChange, errors }: Props) {
  const { t } = useTranslation();
  const setBlock = (i: number, patch: Partial<BlockDraft>) => onChange(blocks.map((b, k) => (k === i ? { ...b, ...patch } : b)));
  const setComponent = (i: number, j: number, patch: Partial<ComponentDraft>) =>
    setBlock(i, { components: blocks[i].components.map((c, k) => (k === j ? { ...c, ...patch } : c)) });
  const totals = productTotals(blocks);

  return (
    <div className="flex flex-col gap-3" data-testid="technical-formula">
      <h3 className="m-0 text-base font-semibold text-ink">{t("femme.technical.formula.title")}</h3>
      {blocks.map((b, i) => {
        const path = `blocks[${i}]`;
        const ratio = b.oxidizer ? (b.oxidizer.ratio ?? calculatedRatio(b) ?? "") : "";
        return (
          <section key={b.key} className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-3" data-testid="formula-block" aria-label={t("femme.technical.formula.blockLabel", { n: i + 1 })}>
            <div className="flex min-w-0 items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Label htmlFor={`formula-zone-${b.key}`}>{t("femme.technical.formula.zone")}</Label>
                <Select id={`formula-zone-${b.key}`} value={b.zone} data-testid="formula-block-zone" onChange={(e) => setBlock(i, { zone: e.target.value as FormulaZone })}>
                  {ZONES.map((z) => (
                    <option key={z} value={z}>
                      {t(`femme.technical.formula.zones.${z}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="button" variant="secondary" className="min-h-11" data-testid="formula-block-remove" aria-label={t("femme.technical.formula.removeBlock", { n: i + 1 })} onClick={() => onChange(blocks.filter((_, k) => k !== i))}>
                {t("femme.technical.formula.remove")}
              </Button>
            </div>
            {b.zone === "OTHER" ? (
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`formula-zone-name-${b.key}`}>{t("femme.technical.formula.zoneName")}</Label>
                <Input
                  id={`formula-zone-name-${b.key}`}
                  value={b.zoneName}
                  invalid={errors[`${path}.zoneName`] != null}
                  aria-describedby={errors[`${path}.zoneName`] ? `${path}-zn-err` : undefined}
                  placeholder={t("femme.technical.formula.example.zoneName")}
                  data-testid="formula-block-zone-name"
                  onChange={(e) => setBlock(i, { zoneName: e.target.value })}
                />
                <FieldValidationError id={`${path}-zn-err`}>{errors[`${path}.zoneName`]}</FieldValidationError>
              </div>
            ) : null}

            {b.components.map((c, j) => {
              const cp = `${path}.components[${j}]`;
              const nameErr = errors[`${cp}.name`] ?? errors[`${cp}.productId`];
              const qtyErr = errors[`${cp}.quantity`];
              const toneErr = errors[`${cp}.tone`];
              return (
                <div key={c.key} className="flex min-w-0 flex-col gap-2 border-t border-line pt-3" data-testid="formula-component">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label htmlFor={`formula-name-${c.key}`}>{t("femme.technical.formula.product")}</Label>
                    {c.productId != null ? (
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="min-w-0 break-words font-medium text-ink" data-testid="formula-component-product">
                          {c.name}
                        </span>
                        <Button type="button" variant="secondary" className="min-h-11" data-testid="formula-component-change" onClick={() => setComponent(i, j, { productId: null, free: false, name: "" })}>
                          {t("femme.technical.formula.change")}
                        </Button>
                      </div>
                    ) : c.free ? (
                      <div className="flex min-w-0 flex-col gap-1 sm:flex-row">
                        <Input
                          id={`formula-name-${c.key}`}
                          value={c.name}
                          invalid={nameErr != null}
                          aria-describedby={nameErr ? `${cp}-name-err` : undefined}
                          placeholder={t("femme.technical.formula.example.name")}
                          data-testid="formula-component-name"
                          onChange={(e) => setComponent(i, j, { name: e.target.value })}
                        />
                        <Button type="button" variant="secondary" className="min-h-11" data-testid="formula-component-catalog" onClick={() => setComponent(i, j, { free: false, name: "" })}>
                          {t("femme.technical.formula.fromCatalog")}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-col gap-1">
                        <ProductPicker id={`formula-name-${c.key}`} invalid={nameErr != null} describedBy={nameErr ? `${cp}-name-err` : undefined} onPick={(p) => setComponent(i, j, { productId: p.id, name: p.name })} />
                        <Button type="button" variant="secondary" className="min-h-11 self-start" data-testid="formula-component-other" onClick={() => setComponent(i, j, { free: true })}>
                          {t("femme.technical.formula.other")}
                        </Button>
                      </div>
                    )}
                    <FieldValidationError id={`${cp}-name-err`}>{nameErr}</FieldValidationError>
                  </div>
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[1fr_7rem_6rem]">
                    <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
                      <Label htmlFor={`formula-tone-${c.key}`}>{t("femme.technical.formula.tone")}</Label>
                      <Input
                        id={`formula-tone-${c.key}`}
                        value={c.tone}
                        invalid={toneErr != null}
                        aria-describedby={toneErr ? `${cp}-tone-err` : undefined}
                        placeholder={t("femme.technical.formula.example.tone")}
                        data-testid="formula-component-tone"
                        onChange={(e) => setComponent(i, j, { tone: e.target.value })}
                      />
                      <FieldValidationError id={`${cp}-tone-err`}>{toneErr}</FieldValidationError>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor={`formula-qty-${c.key}`}>{t("femme.technical.formula.quantity")}</Label>
                      <Input
                        id={`formula-qty-${c.key}`}
                        inputMode="decimal"
                        value={c.quantity}
                        invalid={qtyErr != null}
                        aria-describedby={qtyErr ? `${cp}-qty-err` : undefined}
                        placeholder="30"
                        data-testid="formula-component-quantity"
                        onChange={(e) => setComponent(i, j, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor={`formula-unit-${c.key}`}>{t("femme.technical.formula.unit")}</Label>
                      <Select id={`formula-unit-${c.key}`} value={c.unit} data-testid="formula-component-unit" onChange={(e) => setComponent(i, j, { unit: e.target.value as FormulaUnit })}>
                        <option value="g">g</option>
                        <option value="ml">ml</option>
                      </Select>
                    </div>
                    <div className="col-span-2 sm:col-span-3">
                      <FieldValidationError id={`${cp}-qty-err`}>{qtyErr}</FieldValidationError>
                    </div>
                  </div>
                  <Button type="button" variant="secondary" className="min-h-11 self-start" data-testid="formula-component-remove" onClick={() => setBlock(i, { components: b.components.filter((_, k) => k !== j) })}>
                    {t("femme.technical.formula.removeComponent")}
                  </Button>
                </div>
              );
            })}
            <Button type="button" variant="secondary" className="min-h-11 self-start" disabled={b.components.length >= FORMULA_MAX_COMPONENTS} data-testid="formula-add-component" onClick={() => setBlock(i, { components: [...b.components, newComponent()] })}>
              {t("femme.technical.formula.addComponent")}
            </Button>
            {b.components.length >= FORMULA_MAX_COMPONENTS ? <p className="m-0 text-sm text-ink-3">{t("femme.technical.formula.maxComponents", { max: FORMULA_MAX_COMPONENTS })}</p> : null}

            {b.oxidizer ? (
              <div className="flex min-w-0 flex-col gap-2 border-t border-line pt-3" data-testid="formula-oxidizer">
                <p className="m-0 font-medium text-ink">{t("femme.technical.formula.oxidizer")}</p>
                <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label htmlFor={`formula-ox-vol-${b.key}`}>{t("femme.technical.formula.volume")}</Label>
                    <Select id={`formula-ox-vol-${b.key}`} value={b.oxidizer.volume} data-testid="formula-oxidizer-volume" onChange={(e) => setBlock(i, { oxidizer: { ...b.oxidizer!, volume: e.target.value as FormulaVolume } })}>
                      {VOLUMES.map((v) => (
                        <option key={v} value={v}>
                          {v === "OTHER" ? t("femme.technical.formula.volumeOther") : `${v} vol`}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {b.oxidizer.volume === "OTHER" ? (
                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor={`formula-ox-other-${b.key}`}>{t("femme.technical.formula.volumeOtherLabel")}</Label>
                      <Input
                        id={`formula-ox-other-${b.key}`}
                        value={b.oxidizer.volumeOther}
                        invalid={errors[`${path}.oxidizer.volumeOther`] != null}
                        aria-describedby={errors[`${path}.oxidizer.volumeOther`] ? `${path}-ox-other-err` : undefined}
                        placeholder={t("femme.technical.formula.example.volumeOther")}
                        data-testid="formula-oxidizer-volume-other"
                        onChange={(e) => setBlock(i, { oxidizer: { ...b.oxidizer!, volumeOther: e.target.value } })}
                      />
                    </div>
                  ) : null}
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label htmlFor={`formula-ox-qty-${b.key}`}>{t("femme.technical.formula.quantity")}</Label>
                    <Input
                      id={`formula-ox-qty-${b.key}`}
                      inputMode="decimal"
                      value={b.oxidizer.quantity}
                      invalid={errors[`${path}.oxidizer.quantity`] != null}
                      aria-describedby={errors[`${path}.oxidizer.quantity`] ? `${path}-ox-qty-err` : undefined}
                      placeholder="60"
                      data-testid="formula-oxidizer-quantity"
                      onChange={(e) => setBlock(i, { oxidizer: { ...b.oxidizer!, quantity: e.target.value } })}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <Label htmlFor={`formula-ox-unit-${b.key}`}>{t("femme.technical.formula.unit")}</Label>
                    <Select id={`formula-ox-unit-${b.key}`} value={b.oxidizer.unit} data-testid="formula-oxidizer-unit" onChange={(e) => setBlock(i, { oxidizer: { ...b.oxidizer!, unit: e.target.value as FormulaUnit } })}>
                      <option value="ml">ml</option>
                      <option value="g">g</option>
                    </Select>
                  </div>
                </div>
                <FieldValidationError id={`${path}-ox-qty-err`}>{errors[`${path}.oxidizer.quantity`]}</FieldValidationError>
                <FieldValidationError id={`${path}-ox-other-err`}>{errors[`${path}.oxidizer.volumeOther`]}</FieldValidationError>
                <div className="flex min-w-0 flex-col gap-1">
                  <Label htmlFor={`formula-ox-ratio-${b.key}`}>{t("femme.technical.formula.ratio")}</Label>
                  <Input
                    id={`formula-ox-ratio-${b.key}`}
                    value={ratio}
                    invalid={errors[`${path}.oxidizer.ratio`] != null}
                    aria-describedby={errors[`${path}.oxidizer.ratio`] ? `${path}-ox-ratio-err` : `${path}-ox-ratio-hint`}
                    placeholder="1 : 1,5"
                    data-testid="formula-oxidizer-ratio"
                    onChange={(e) => setBlock(i, { oxidizer: { ...b.oxidizer!, ratio: e.target.value } })}
                  />
                  <p id={`${path}-ox-ratio-hint`} className="m-0 text-sm text-ink-3">
                    {b.oxidizer.ratio == null ? t("femme.technical.formula.ratioAuto") : t("femme.technical.formula.ratioManual")}
                  </p>
                  <FieldValidationError id={`${path}-ox-ratio-err`}>{errors[`${path}.oxidizer.ratio`]}</FieldValidationError>
                </div>
                <Button type="button" variant="secondary" className="min-h-11 self-start" data-testid="formula-oxidizer-remove" onClick={() => setBlock(i, { oxidizer: null })}>
                  {t("femme.technical.formula.removeOxidizer")}
                </Button>
              </div>
            ) : (
              <Button type="button" variant="secondary" className="min-h-11 self-start" data-testid="formula-oxidizer-add" onClick={() => setBlock(i, { oxidizer: newOxidizer() })}>
                {t("femme.technical.formula.addOxidizer")}
              </Button>
            )}

            <div className="flex min-w-0 flex-col gap-1 sm:max-w-48">
              <Label htmlFor={`formula-pose-${b.key}`}>{t("femme.technical.formula.pose")}</Label>
              <Input
                id={`formula-pose-${b.key}`}
                inputMode="numeric"
                value={b.poseMinutes}
                invalid={errors[`${path}.poseMinutes`] != null}
                aria-describedby={errors[`${path}.poseMinutes`] ? `${path}-pose-err` : undefined}
                placeholder="35"
                data-testid="formula-pose-minutes"
                onChange={(e) => setBlock(i, { poseMinutes: e.target.value })}
              />
              <FieldValidationError id={`${path}-pose-err`}>{errors[`${path}.poseMinutes`]}</FieldValidationError>
            </div>
          </section>
        );
      })}
      <FieldValidationError id="formula-blocks-err">{errors.blocks}</FieldValidationError>
      <Button type="button" variant="secondary" className="min-h-11 self-start" disabled={blocks.length >= FORMULA_MAX_BLOCKS} data-testid="formula-add-block" onClick={() => onChange([...blocks, newBlock(blocks.length === 0 ? "ROOT" : "LENGTHS")])}>
        {t("femme.technical.formula.addBlock")}
      </Button>
      {blocks.length >= FORMULA_MAX_BLOCKS ? <p className="m-0 text-sm text-ink-3">{t("femme.technical.formula.maxBlocks", { max: FORMULA_MAX_BLOCKS })}</p> : null}

      {totals.length > 0 ? (
        <div className="rounded-card bg-bg p-3" data-testid="formula-totals">
          <p className="m-0 font-medium text-ink">{t("femme.technical.formula.totals")}</p>
          <ul className="m-0 mt-1 list-none p-0 text-sm text-ink-2">
            {totals.map((row) => (
              <li key={row.key} data-testid="formula-total">
                {row.name}: {formatTotal(row.total)} {row.unit}
              </li>
            ))}
          </ul>
          <p className="m-0 mt-1 text-sm text-ink-3">{t("femme.technical.formula.totalsHint")}</p>
        </div>
      ) : null}
    </div>
  );
}
