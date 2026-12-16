import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Badge, Button, Label, Modal, Spinner, Textarea } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  deleteTechnicalEntry,
  getTechnicalEntries,
  saveTechnicalEntry,
  type TechnicalEntry,
  type TechnicalRecordView,
  type TechnicalSlot,
  type TechnicalValues,
} from "../api/technicalRecord";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";
import { TechnicalEntryModal } from "./TechnicalEntryModal";

const REASON_MAX = 500;

/** A one-line summary of a record's values, for the list. */
function summary(entry: TechnicalEntry): string {
  const v = entry.values;
  return [v.technique, v.result, v.notes, v.generalNotes]
    .filter((x) => x != null && String(x).trim() !== "" && typeof x !== "object")
    .map(String)
    .join(" · ");
}

/**
 * HU-FTE-01 criterios 3 a 7: «Registro técnico» inside the ficha. One row per service and professional
 * of the ficha whose category has a template, marked «Registrado» or «Falta»; tapping it opens the
 * record. Records whose service left the ficha are listed apart as «Registros sin servicio asociado»
 * and can be deleted. A charged ficha is read-only for a professional, and the administrator corrects
 * it with a reason; a voided one keeps its records read-only. Only with the `TECHNICAL_RECORD` flag.
 * `refreshKey` reloads it when the ficha's lines change.
 */
export function TechnicalRecordSection({ recordId, refreshKey }: { recordId: number; refreshKey?: string }) {
  const { t } = useTranslation();
  const enabled = useFeatureFlag("TECHNICAL_RECORD");
  const [view, setView] = useState<TechnicalRecordView | null>(null);
  const [open, setOpen] = useState<{ slot: TechnicalSlot; entry: TechnicalEntry | null } | null>(null);
  const [removing, setRemoving] = useState<TechnicalEntry | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await getTechnicalEntries(recordId));
    } catch {
      setView(null); // informational: never an error on the ficha
    }
  }, [recordId]);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [enabled, load, refreshKey]);

  if (!enabled || !view || (view.slots.length === 0 && view.orphans.length === 0)) return null;

  const entryOf = (slot: TechnicalSlot) => view.entries.find((e) => e.id === slot.entryId) ?? null;

  async function save(slot: TechnicalSlot, values: TechnicalValues, correctionReason?: string, basedOnEntryId?: number | null) {
    setView(
      await saveTechnicalEntry(recordId, {
        serviceId: slot.serviceId,
        professionalId: slot.professionalId,
        values,
        correctionReason,
        basedOnEntryId,
      }),
    );
    setOpen(null);
  }

  async function removeFromModal(entry: TechnicalEntry, correctionReason?: string) {
    setView(await deleteTechnicalEntry(recordId, entry.id, correctionReason));
    setOpen(null);
  }

  async function confirmRemoveOrphan() {
    if (!removing || !view) return;
    const why = reason.trim();
    if (view.correctionRequired) {
      if (why === "") {
        setReasonError(t("femme.technical.entry.reasonRequired"));
        return;
      }
      if (why.length > REASON_MAX) {
        setReasonError(t("femme.technical.entry.reasonTooLong", { max: REASON_MAX }));
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      setView(await deleteTechnicalEntry(recordId, removing.id, view.correctionRequired ? why : undefined));
      setRemoving(null);
      setReason("");
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2 border-t border-line pt-3" aria-labelledby="technical-record-h" data-testid="technical-record">
      <h3 id="technical-record-h" className="m-0 text-[11px] font-extrabold uppercase tracking-wider text-primary">
        {t("femme.technical.record.title")}
      </h3>
      {view.serviceRecordStatus === "VOIDED" ? (
        <p className="m-0 text-sm text-ink-3" data-testid="technical-record-voided">
          {t("femme.technical.record.voided")}
        </p>
      ) : null}
      {error ? (
        <Alert variant="destructive" data-testid="technical-record-error">
          <p role="alert">{error}</p>
        </Alert>
      ) : null}

      <ul className="m-0 flex list-none flex-col p-0">
        {view.slots.map((slot) => {
          const entry = entryOf(slot);
          return (
            <li
              key={`${slot.serviceId}-${slot.professionalId}`}
              data-testid="technical-slot"
              data-service-id={slot.serviceId}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-line py-2 first:border-t-0"
            >
              <div className="min-w-0 flex-1">
                <div className="break-words font-semibold text-ink">
                  {slot.serviceName} · {slot.professionalName}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {entry ? (
                    <Badge variant="success" data-testid="technical-slot-done">
                      {t("femme.technical.record.done")}
                    </Badge>
                  ) : (
                    <Badge variant="warning" data-testid="technical-slot-missing">
                      {t("femme.technical.record.missing")}
                    </Badge>
                  )}
                  {entry && summary(entry) ? <span className="min-w-0 truncate text-ink-3">{summary(entry)}</span> : null}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant={entry || !slot.editable ? "secondary" : "primary"}
                className={ACTION_BUTTON}
                data-testid="technical-slot-open"
                onClick={() => setOpen({ slot, entry })}
              >
                {!slot.editable
                  ? t("femme.technical.record.view")
                  : entry
                    ? t("femme.technical.record.edit")
                    : t("femme.technical.record.fill")}
              </Button>
            </li>
          );
        })}
      </ul>

      {view.orphans.length > 0 ? (
        <div className="mt-2 flex flex-col gap-2 rounded-card bg-bg p-3" data-testid="technical-orphans">
          <h4 className="m-0 font-heading text-sm font-extrabold text-ink">{t("femme.technical.record.orphansTitle")}</h4>
          <p className="m-0 text-sm text-ink-3">{t("femme.technical.record.orphansHint")}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {view.orphans.map((o) => (
              <li key={o.id} data-testid="technical-orphan" className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-sm text-ink">
                  {o.serviceName} · {o.professionalName}
                  {summary(o) ? <span className="text-ink-3"> — {summary(o)}</span> : null}
                </span>
                {o.editable ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    className={ACTION_BUTTON}
                    data-testid="technical-orphan-delete"
                    onClick={() => {
                      setRemoving(o);
                      setReason("");
                      setReasonError(null);
                      setError(null);
                    }}
                  >
                    {t("femme.technical.record.orphanDelete")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {open ? (
        <TechnicalEntryModal
          open
          serviceName={open.slot.serviceName}
          professionalName={open.slot.professionalName}
          template={open.slot.template}
          entry={open.entry}
          editable={open.slot.editable}
          correctionRequired={view.correctionRequired}
          recordId={recordId}
          clientId={view.clientId}
          onClose={() => setOpen(null)}
          onSave={(values, why, basedOn) => save(open.slot, values, why, basedOn)}
          onDelete={open.entry ? (why) => removeFromModal(open.entry as TechnicalEntry, why) : undefined}
        />
      ) : null}

      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("femme.technical.record.orphanDeleteTitle")}
        description={t("femme.technical.record.orphanDeleteText")}
        footer={
          <>
            <Button type="button" variant="secondary" className={`${ACTION_BUTTON} w-full sm:w-auto`} onClick={() => setRemoving(null)}>
              {t("femme.technical.entry.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className={`${ACTION_BUTTON} w-full sm:w-auto`}
              disabled={busy}
              data-testid="technical-orphan-delete-confirm"
              onClick={() => void confirmRemoveOrphan()}
            >
              {busy ? <Spinner size="sm" /> : t("femme.technical.record.orphanDeleteConfirm")}
            </Button>
          </>
        }
      >
        {view.correctionRequired ? (
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="technical-orphan-reason">{t("femme.technical.entry.reasonLabel")}</Label>
            <Textarea
              id="technical-orphan-reason"
              rows={2}
              value={reason}
              maxLength={REASON_MAX}
              aria-invalid={reasonError != null ? true : undefined}
              aria-describedby={reasonError ? "technical-orphan-reason-error" : undefined}
              placeholder={t("femme.technical.entry.reasonPlaceholder")}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
            />
            <FieldValidationError id="technical-orphan-reason-error">{reasonError}</FieldValidationError>
          </div>
        ) : (
          <></>
        )}
      </Modal>
    </section>
  );
}
