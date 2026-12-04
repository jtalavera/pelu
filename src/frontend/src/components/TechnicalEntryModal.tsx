import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, Modal, Select, Spinner, Textarea } from "@design-system";
import {
  getClientTechnicalHistory,
  technicalErrorField,
  technicalFields,
  type FormulaBlock,
  type TechnicalEntry,
  type TechnicalHistoryItem,
  type TechnicalTemplateName,
  type TechnicalValues,
} from "../api/technicalRecord";
import { blocksFromDrafts, draftsFromBlocks, unavailableCount, type BlockDraft } from "../lib/colorFormula";
import { formatParaguayDate } from "../lib/paraguayDateTime";
import { ColorFormulaEditor, formulaErrorMessages } from "./ColorFormulaEditor";
import { ColorFormulaSummary } from "./ColorFormulaSummary";
import { translateApiError } from "../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

const REASON_MAX = 500;

type Props = {
  open: boolean;
  serviceName: string;
  professionalName: string;
  template: TechnicalTemplateName;
  /** The saved record, or null while it is being created. */
  entry: TechnicalEntry | null;
  /** Whether the caller may change it (a charged ficha is read-only for a professional). */
  editable: boolean;
  /** A charged ficha: the administrator must give the reason of the correction. */
  correctionRequired: boolean;
  /** The ficha and its client: «Usar la fórmula de la última visita» draws from that client's history. */
  recordId?: number;
  clientId?: number;
  onClose: () => void;
  onSave: (values: TechnicalValues, correctionReason?: string, basedOnEntryId?: number | null) => Promise<void>;
  onDelete?: (correctionReason?: string) => Promise<void>;
};

/**
 * HU-FTE-01: the technical record of one service and professional on a ficha. The fields depend on
 * the category's template (Color: technique, result, rating; Libre: notes; both: general notes). The
 * server validates the same limits and names the field that failed; a charged ficha is corrected only
 * with a reason. Read-only (a charged or voided ficha, or another professional's record) shows the values.
 */
export function TechnicalEntryModal({
  open,
  serviceName,
  professionalName,
  template,
  entry,
  editable,
  correctionRequired,
  recordId,
  clientId,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const { t, i18n } = useTranslation();
  const isColor = template === "COLOR";
  const [blocks, setBlocks] = useState<BlockDraft[]>([]);
  const [formulaErrors, setFormulaErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<TechnicalHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [basedOnId, setBasedOnId] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(0);
  const dateOf = (iso: string) => formatParaguayDate(iso, i18n.language.startsWith("es") ? "es-PY" : "en-GB");
  const fields = technicalFields(template);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(fields.map((f) => [f.key, entry?.values[f.key] == null ? "" : String(entry.values[f.key])])));
    setBlocks(isColor ? draftsFromBlocks(entry?.values.blocks as FormulaBlock[] | undefined) : []);
    setFormulaErrors({});
    setBasedOnId(entry?.basedOnEntryId ?? null);
    setUnavailable(0);
    setShowHistory(false);
    setReason("");
    setErrors({});
    setReasonError(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id, entry?.updatedAt, template]);

  // HU-FTE-03: the client's earlier color records (none on a first visit: no button is shown).
  useEffect(() => {
    if (!open || !editable || !isColor || clientId == null) return;
    let live = true;
    getClientTechnicalHistory(clientId, { template: "COLOR", excludeRecordId: recordId, limit: 20 })
      .then((items) => live && setHistory(items))
      .catch(() => live && setHistory([]));
    return () => {
      live = false;
    };
  }, [open, editable, isColor, clientId, recordId]);

  /** HU-FTE-03 criterio 2: copies a past visit's technique and formula, all of it editable. */
  function applyFormulaOf(item: TechnicalHistoryItem) {
    setValues((v) => ({ ...v, technique: item.values.technique == null ? "" : String(item.values.technique) }));
    const copied = item.values.blocks as FormulaBlock[] | undefined;
    setBlocks(draftsFromBlocks(copied, item.unavailableProductIds));
    setUnavailable(unavailableCount(copied, item.unavailableProductIds));
    setFormulaErrors({});
    setBasedOnId(item.entryId);
    setShowHistory(false);
  }
  const basedOn = basedOnId == null ? null : (history.find((h) => h.entryId === basedOnId) ?? null);

  function validate(): TechnicalValues | null {
    const next: Record<string, string> = {};
    const out: TechnicalValues = {};
    for (const f of fields) {
      const raw = (values[f.key] ?? "").trim();
      if (raw === "") continue;
      if (f.kind === "rating") {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1 || n > 5) {
          next[f.key] = t("femme.technical.entry.ratingInvalid");
          continue;
        }
        out[f.key] = n;
      } else if (f.kind === "integer") {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < f.min || n > f.max) {
          next[f.key] = t("femme.technical.entry.integerInvalid", {
            min: f.min,
            max: f.max,
            example: t(`femme.technical.entry.example.${f.key}`),
          });
          continue;
        }
        out[f.key] = n;
      } else if (f.kind === "select") {
        if (!f.options.includes(raw)) {
          next[f.key] = t("femme.technical.entry.fieldInvalid");
          continue;
        }
        out[f.key] = raw;
      } else {
        if (raw.length > f.max) {
          next[f.key] = t("femme.technical.entry.tooLong", { max: f.max, example: t(`femme.technical.entry.example.${f.key}`) });
          continue;
        }
        out[f.key] = raw;
      }
    }
    setErrors(next);
    if (isColor) {
      const formula = blocksFromDrafts(blocks);
      const words = formulaErrorMessages(formula.errors, t);
      setFormulaErrors(words);
      if (Object.keys(words).length > 0) return null;
      if (formula.blocks.length > 0) out.blocks = formula.blocks;
    }
    return Object.keys(next).length > 0 ? null : out;
  }

  function requireReason(): string | undefined | null {
    if (!correctionRequired) return undefined;
    const why = reason.trim();
    if (why === "") {
      setReasonError(t("femme.technical.entry.reasonRequired"));
      return null;
    }
    if (why.length > REASON_MAX) {
      setReasonError(t("femme.technical.entry.reasonTooLong", { max: REASON_MAX }));
      return null;
    }
    setReasonError(null);
    return why;
  }

  async function submit() {
    const out = validate();
    const why = requireReason();
    if (out == null || why === null) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(out, why, basedOnId);
    } catch (e) {
      const field = technicalErrorField(e);
      if (field && fields.some((f) => f.key === field)) {
        setErrors({ [field]: t("femme.technical.entry.fieldInvalid") });
      } else if (field && field.startsWith("blocks")) {
        setFormulaErrors({ [field]: t("femme.technical.formula.error.server") });
      } else {
        setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete) return;
    const why = requireReason();
    if (why === null) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(why);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setBusy(false);
    }
  }

  const title = t("femme.technical.entry.title", { service: serviceName, professional: professionalName });

  if (!editable) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        footer={
          <Button type="button" variant="secondary" className={`${ACTION_BUTTON} w-full sm:w-auto`} onClick={onClose} data-testid="technical-entry-close">
            {t("femme.technical.entry.close")}
          </Button>
        }
      >
        <p className="m-0 text-sm text-ink-3">{t("femme.technical.entry.readOnly")}</p>
        {entry && (fields.some((f) => entry.values[f.key] != null) || entry.values.blocks != null) ? (
          <dl className="mt-3 flex flex-col gap-2" data-testid="technical-entry-values">
            {fields
              .filter((f) => entry.values[f.key] != null)
              .map((f) => (
                <div key={f.key}>
                  <dt className="text-sm text-ink-3">{t(`femme.technical.entry.field.${f.key}`)}</dt>
                  <dd className="m-0 whitespace-pre-wrap break-words text-ink">
                    {f.kind === "select" ? t(`femme.technical.entry.option.${f.key}.${String(entry.values[f.key])}`) : String(entry.values[f.key])}
                  </dd>
                </div>
              ))}
            {isColor && entry.values.blocks != null ? <ColorFormulaSummary blocks={entry.values.blocks as FormulaBlock[]} /> : null}
          </dl>
        ) : (
          <p className="mt-3 text-ink-2" data-testid="technical-entry-empty">
            {t("femme.technical.entry.empty")}
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          {entry && onDelete ? (
            <Button
              type="button"
              variant="danger"
              className={`${ACTION_BUTTON} w-full sm:mr-auto sm:w-auto`}
              disabled={busy}
              data-testid="technical-entry-delete"
              onClick={() => void remove()}
            >
              {t("femme.technical.entry.delete")}
            </Button>
          ) : null}
          <Button type="button" variant="secondary" className={`${ACTION_BUTTON} w-full sm:w-auto`} disabled={busy} onClick={onClose}>
            {t("femme.technical.entry.cancel")}
          </Button>
          <Button type="button" className={`${ACTION_BUTTON} w-full sm:w-auto`} disabled={busy} data-testid="technical-entry-save" onClick={() => void submit()}>
            {busy ? <Spinner size="sm" /> : t("femme.technical.entry.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {correctionRequired ? (
          <Alert variant="warning" data-testid="technical-entry-correction">
            {t("femme.technical.entry.correctionLead")}
          </Alert>
        ) : null}
        {fields.map((f) => {
          const id = `technical-field-${f.key}`;
          const err = errors[f.key];
          return (
            <Fragment key={f.key}>
            {isColor && f.key === "generalNotes" ? (
              <div className="flex flex-col gap-3">
                {history.length > 0 ? (
                  <div className="flex flex-col gap-2" data-testid="technical-history">
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="secondary" className={ACTION_BUTTON} data-testid="technical-use-last" onClick={() => applyFormulaOf(history[0])}>
                        {t("femme.technical.history.useLast")}
                      </Button>
                      <Button type="button" variant="secondary" className={ACTION_BUTTON} aria-expanded={showHistory} data-testid="technical-history-toggle" onClick={() => setShowHistory((v) => !v)}>
                        {t("femme.technical.history.view")}
                      </Button>
                    </div>
                    {showHistory ? (
                      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("femme.technical.history.list")}>
                        {history.map((h) => (
                          <li key={h.entryId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-card border border-line p-2" data-testid="technical-history-item">
                            <span className="min-w-0 break-words text-sm text-ink">
                              {dateOf(h.visitDate)} · {h.serviceName} · {h.professionalName}
                              {h.values.technique ? ` · ${String(h.values.technique)}` : ""}
                            </span>
                            <Button type="button" variant="secondary" className={ACTION_BUTTON} data-testid="technical-history-use" onClick={() => applyFormulaOf(h)}>
                              {t("femme.technical.history.use")}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
                {basedOnId != null ? (
                  <p className="m-0 text-sm text-ink-2" data-testid="technical-based-on">
                    {basedOn ? t("femme.technical.history.basedOn", { date: dateOf(basedOn.visitDate) }) : t("femme.technical.history.basedOnUnknown")}
                  </p>
                ) : null}
                {unavailable > 0 ? (
                  <Alert variant="warning" data-testid="technical-formula-unavailable">
                    {t("femme.technical.history.unavailable", { count: unavailable })}
                  </Alert>
                ) : null}
                <ColorFormulaEditor blocks={blocks} onChange={setBlocks} errors={formulaErrors} />
              </div>
            ) : null}
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor={id}>{t(`femme.technical.entry.field.${f.key}`)}</Label>
              {f.kind === "text" ? (
                <Input
                  id={id}
                  value={values[f.key] ?? ""}
                  invalid={err != null}
                  aria-describedby={err ? `${id}-error` : undefined}
                  placeholder={t(`femme.technical.entry.example.${f.key}`)}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : null}
              {f.kind === "textarea" ? (
                <Textarea
                  id={id}
                  rows={3}
                  value={values[f.key] ?? ""}
                  aria-invalid={err != null ? true : undefined}
                  aria-describedby={err ? `${id}-error` : undefined}
                  placeholder={t(`femme.technical.entry.example.${f.key}`)}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : null}
              {f.kind === "select" ? (
                <Select
                  id={id}
                  value={values[f.key] ?? ""}
                  invalid={err != null}
                  aria-describedby={err ? `${id}-error` : undefined}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                >
                  <option value="">{t("femme.technical.entry.optionNone")}</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {t(`femme.technical.entry.option.${f.key}.${o}`)}
                    </option>
                  ))}
                </Select>
              ) : null}
              {f.kind === "integer" ? (
                <Input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={f.min}
                  max={f.max}
                  step={1}
                  value={values[f.key] ?? ""}
                  invalid={err != null}
                  aria-describedby={err ? `${id}-error` : undefined}
                  placeholder={t(`femme.technical.entry.example.${f.key}`)}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : null}
              {f.kind === "rating" ? (
                <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2" data-testid="technical-rating">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = values[f.key] === String(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-testid={`technical-rating-${n}`}
                        className={`min-h-11 min-w-11 rounded-full border px-3 text-sm font-bold ${
                          on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface text-ink"
                        }`}
                        onClick={() => setValues((v) => ({ ...v, [f.key]: on ? "" : String(n) }))}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <FieldValidationError id={`${id}-error`}>{err}</FieldValidationError>
            </div>
            </Fragment>
          );
        })}
        {correctionRequired ? (
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="technical-correction-reason">{t("femme.technical.entry.reasonLabel")}</Label>
            <Textarea
              id="technical-correction-reason"
              rows={2}
              value={reason}
              maxLength={REASON_MAX}
              aria-invalid={reasonError != null ? true : undefined}
              aria-describedby={reasonError ? "technical-correction-reason-error" : undefined}
              placeholder={t("femme.technical.entry.reasonPlaceholder")}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
            />
            <FieldValidationError id="technical-correction-reason-error">{reasonError}</FieldValidationError>
          </div>
        ) : null}
        {error ? (
          <Alert variant="destructive" data-testid="technical-entry-error">
            <p role="alert">{error}</p>
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}
