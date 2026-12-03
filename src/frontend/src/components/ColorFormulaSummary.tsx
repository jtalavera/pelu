import { useTranslation } from "react-i18next";
import type { FormulaBlock } from "../api/technicalRecord";
import { formatTotal } from "../lib/colorFormula";

/** HU-FTE-02: a saved formula, read-only (a charged ficha for a professional, or a voided one). */
export function ColorFormulaSummary({ blocks }: { blocks: FormulaBlock[] }) {
  const { t } = useTranslation();
  if (blocks.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="technical-formula-summary">
      <dt className="text-sm text-ink-3">{t("femme.technical.formula.title")}</dt>
      {blocks.map((b, i) => (
        <dd key={i} className="m-0 rounded-card border border-line p-2 text-sm text-ink" data-testid="formula-summary-block">
          <p className="m-0 font-medium">{b.zone === "OTHER" ? b.zoneName : t(`femme.technical.formula.zones.${b.zone}`)}</p>
          <ul className="m-0 list-none p-0">
            {(b.components ?? []).map((c, j) => (
              <li key={j}>
                {c.name}
                {c.tone ? ` ${c.tone}` : ""} · {formatTotal(c.quantity)} {c.unit}
              </li>
            ))}
          </ul>
          {b.oxidizer ? (
            <p className="m-0">
              {t("femme.technical.formula.oxidizer")}: {b.oxidizer.volume === "OTHER" ? b.oxidizer.volumeOther : `${b.oxidizer.volume} vol`} · {formatTotal(b.oxidizer.quantity)} {b.oxidizer.unit}
              {b.oxidizer.ratio ? ` (${b.oxidizer.ratio})` : ""}
            </p>
          ) : null}
          {b.poseMinutes != null ? <p className="m-0">{t("femme.technical.formula.pose")}: {b.poseMinutes}</p> : null}
        </dd>
      ))}
    </div>
  );
}
