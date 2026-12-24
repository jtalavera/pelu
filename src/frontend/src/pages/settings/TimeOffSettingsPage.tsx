import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Spinner, Text } from "@design-system";
import {
  createClosure,
  createTimeOff,
  deleteClosure,
  deleteTimeOff,
  listClosures,
  listTimeOff,
  updateClosure,
  updateTimeOff,
  type TimeOffEntry,
  type TimeOffInput,
} from "../../api/timeOff";
import { fetchProfessionalOptions } from "../../api/professionalOptions";
import { translateApiError } from "../../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "../../components/actionButtons";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { TimeOffFormDialog, type TimeOffProfessional } from "../../components/TimeOffFormDialog";
import { useFeatureFlag } from "../../hooks/useFeatureFlags";
import { allDayRange } from "../../lib/timeOffFormat";
import { timeOffSettingsSteps } from "../../tour/steps/timeOffSettings";
import { useTour } from "../../tour/useTour";

type Editing = { kind: "absence" | "closure"; entry: TimeOffEntry | null } | null;
type Removing = { kind: "absence" | "closure"; entry: TimeOffEntry } | null;

/**
 * Configuración → Ausencias y cierres (RSV-01, administrator only): vacations, leave and training of
 * each professional, and days the whole salon is closed. Nothing here cancels a turno: the ones a
 * block falls on are listed when saving, and dealt with from the calendar.
 */
export default function TimeOffSettingsPage() {
  const { t, i18n } = useTranslation();
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  useTour("time-off-settings", timeOffSettingsSteps, undefined, guidedTourEnabled);

  const [absences, setAbsences] = useState<TimeOffEntry[] | null>(null);
  const [closures, setClosures] = useState<TimeOffEntry[] | null>(null);
  const [professionals, setProfessionals] = useState<TimeOffProfessional[]>([]);
  const [pageError, setPageError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<Removing>(null);

  const load = useCallback(async () => {
    try {
      const [a, c, pros] = await Promise.all([listTimeOff(), listClosures(), fetchProfessionalOptions()]);
      setAbsences(a);
      setClosures(c);
      setProfessionals(pros.map((p) => ({ id: p.id, name: p.fullName })));
      setPageError(null);
    } catch (e) {
      setPageError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const locale = i18n.resolvedLanguage ?? "es";
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: "medium" });
  const dateTime = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });

  function when(e: TimeOffEntry): string {
    if (e.allDay) {
      const r = allDayRange(e.startAt, e.endAt);
      return r.first === r.last
        ? day(e.startAt)
        : t("femme.timeOff.range", { from: day(e.startAt), to: day(new Date(new Date(e.endAt).getTime() - 1).toISOString()) });
    }
    return t("femme.timeOff.range", { from: dateTime(e.startAt), to: dateTime(e.endAt) });
  }

  async function save(input: TimeOffInput) {
    if (!editing) return;
    const { kind, entry } = editing;
    if (kind === "absence") {
      await (entry ? updateTimeOff(entry.id, input) : createTimeOff(input));
    } else {
      await (entry ? updateClosure(entry.id, input) : createClosure(input));
    }
    setEditing(null);
    setMessage(t("femme.timeOff.saved"));
    await load();
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    try {
      if (target.kind === "absence") await deleteTimeOff(target.entry.id);
      else await deleteClosure(target.entry.id);
      setMessage(t("femme.timeOff.deleted"));
      await load();
    } catch (e) {
      setPageError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }

  function renderRows(list: TimeOffEntry[], kind: "absence" | "closure") {
    return (
      <ul className="flex flex-col divide-y divide-line" data-testid={`time-off-${kind}-list`}>
        {list.map((e) => (
          <li key={`${kind}-${e.id}`} className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="break-words text-sm font-bold text-ink">
                {kind === "absence" ? e.professionalName : t("femme.timeOff.wholeSalon")}
              </p>
              <p className="text-sm text-ink-2">
                {when(e)}
                {kind === "absence" ? ` · ${t(`femme.timeOff.reason.${e.reason}`)}` : ""}
                {e.allDay ? ` · ${t("femme.timeOff.allDayTag")}` : ""}
              </p>
              {e.note ? <p className="break-words text-sm text-ink-2">{e.note}</p> : null}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => setEditing({ kind, entry: e })}
                data-testid={`time-off-edit-${kind}-${e.id}`}
              >
                {t("femme.timeOff.edit")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => setRemoving({ kind, entry: e })}
                data-testid={`time-off-delete-${kind}-${e.id}`}
              >
                {t("femme.timeOff.delete")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  const loading = absences === null || closures === null;

  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="time-off-settings-page">
      <Text variant="muted">{t("femme.timeOff.lead")}</Text>

      {pageError ? (
        <Alert variant="destructive" role="alert">
          {pageError}
        </Alert>
      ) : null}
      {message ? (
        <Alert variant="success" role="status">
          {message}
        </Alert>
      ) : null}

      {loading && !pageError ? (
        <div className="flex justify-center py-8" role="status">
          <Spinner />
        </div>
      ) : null}

      {!loading ? (
        <>
          <section className="flex min-w-0 flex-col gap-3" data-tour="time-off-absences" aria-labelledby="time-off-absences-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="time-off-absences-title" className="font-heading text-lg font-extrabold text-ink">
                {t("femme.timeOff.absencesTitle")}
              </h2>
              <Button
                type="button"
                className={ACTION_BUTTON}
                onClick={() => setEditing({ kind: "absence", entry: null })}
                data-testid="time-off-new-absence"
              >
                {t("femme.timeOff.newAbsence")}
              </Button>
            </div>
            {absences.length === 0 ? (
              <Text variant="muted" data-testid="time-off-absence-empty">
                {t("femme.timeOff.absencesEmpty")}
              </Text>
            ) : (
              renderRows(absences, "absence")
            )}
          </section>

          <section className="flex min-w-0 flex-col gap-3" data-tour="time-off-closures" aria-labelledby="time-off-closures-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="time-off-closures-title" className="font-heading text-lg font-extrabold text-ink">
                {t("femme.timeOff.closuresTitle")}
              </h2>
              <Button
                type="button"
                className={ACTION_BUTTON}
                onClick={() => setEditing({ kind: "closure", entry: null })}
                data-testid="time-off-new-closure"
              >
                {t("femme.timeOff.newClosure")}
              </Button>
            </div>
            {closures.length === 0 ? (
              <Text variant="muted" data-testid="time-off-closure-empty">
                {t("femme.timeOff.closuresEmpty")}
              </Text>
            ) : (
              renderRows(closures, "closure")
            )}
          </section>
        </>
      ) : null}

      {editing ? (
        <TimeOffFormDialog
          open
          kind={editing.kind}
          entry={editing.entry}
          professionals={professionals}
          onClose={() => setEditing(null)}
          onSave={save}
        />
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        title={t("femme.timeOff.deleteConfirm.title")}
        description={
          removing?.kind === "closure"
            ? t("femme.timeOff.deleteConfirm.closure")
            : t("femme.timeOff.deleteConfirm.absence")
        }
        cancelLabel={t("femme.timeOff.form.cancel")}
        confirmLabel={t("femme.timeOff.delete")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}
