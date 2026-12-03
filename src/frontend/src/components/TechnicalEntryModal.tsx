import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, Modal, Spinner, Textarea } from "@design-system";
import {
  technicalErrorField,
  technicalFields,
  type TechnicalEntry,
  type TechnicalTemplateName,
  type TechnicalValues,
} from "../api/technicalRecord";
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
  onClose: () => void;
  onSave: (values: TechnicalValues, correctionReason?: string) => Promise<void>;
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
  onClose,
  onSave,
  onDelete,
}: Props) {
  const { t } = useTranslation();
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
    setReason("");
    setErrors({});
    setReasonError(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id, entry?.updatedAt, template]);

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
      } else {
        if (raw.length > f.max) {
          next[f.key] = t("femme.technical.entry.tooLong", { max: f.max, example: t(`femme.technical.entry.example.${f.key}`) });
          continue;
        }
        out[f.key] = raw;
      }
    }
    setErrors(next);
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
      await onSave(out, why);
    } catch (e) {
      const field = technicalErrorField(e);
      if (field && fields.some((f) => f.key === field)) {
        setErrors({ [field]: t("femme.technical.entry.fieldInvalid") });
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
        {entry && fields.some((f) => entry.values[f.key] != null) ? (
          <dl className="mt-3 flex flex-col gap-2" data-testid="technical-entry-values">
            {fields
              .filter((f) => entry.values[f.key] != null)
              .map((f) => (
                <div key={f.key}>
                  <dt className="text-sm text-ink-3">{t(`femme.technical.entry.field.${f.key}`)}</dt>
                  <dd className="m-0 whitespace-pre-wrap break-words text-ink">{String(entry.values[f.key])}</dd>
                </div>
              ))}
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
            <div key={f.key} className="flex min-w-0 flex-col gap-1">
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
