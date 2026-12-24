import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Input, Label, Modal, Radio, RadioGroup, Select, Textarea } from "@design-system";
import {
  TIME_OFF_REASONS,
  fetchTimeOffConflicts,
  type TimeOffConflict,
  type TimeOffEntry,
  type TimeOffInput,
  type TimeOffReason,
} from "../api/timeOff";
import { translateApiError } from "../api/parseApiErrorMessage";
import { allDayRange, toLocalHm, toLocalYmd } from "../lib/timeOffFormat";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

export type TimeOffProfessional = { id: number; name: string };

type Props = {
  open: boolean;
  /** `absence`: one professional is away. `closure`: the whole salon is closed. */
  kind: "absence" | "closure";
  /** The block being edited; null to create a new one. */
  entry: TimeOffEntry | null;
  professionals: TimeOffProfessional[];
  onClose: () => void;
  /** Saves the block (`kind` is what was finally chosen); rejects with the server's error. */
  onSave: (input: TimeOffInput, kind: "absence" | "closure") => Promise<void>;
  /** From the calendar: let her choose between one professional and the whole salon. */
  allowKindSwitch?: boolean;
  /** `yyyy-MM-dd` the new block starts on (default: today). */
  initialDate?: string;
  /** The professional preselected for a new absence. */
  initialProfessionalId?: number | null;
};

const NOTE_MAX = 300;
/** A half day to start from when she switches to «Por horas». */
const DEFAULT_START_TIME = "09:00";
const DEFAULT_END_TIME = "13:00";

/**
 * RSV-01 criterio 1, 2, 6 and 8: create or edit an absence or a closure. Before saving, the turnos it
 * would fall on are listed (criterio 6): nothing is cancelled for her, she either goes to the
 * calendar to deal with each one or saves the block and leaves them as they are.
 */
export function TimeOffFormDialog({
  open,
  kind: initialKind,
  entry,
  professionals,
  onClose,
  onSave,
  allowKindSwitch = false,
  initialDate,
  initialProfessionalId = null,
}: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [kind, setKind] = useState<"absence" | "closure">(initialKind);

  const [professionalId, setProfessionalId] = useState("");
  const [allDay, setAllDay] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState(DEFAULT_START_TIME);
  const [endTime, setEndTime] = useState(DEFAULT_END_TIME);
  const [reason, setReason] = useState<TimeOffReason>("VACATION");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ professional?: string; period?: string; other?: string }>({});
  const [conflicts, setConflicts] = useState<TimeOffConflict[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setConflicts(null);
    setBusy(false);
    setKind(initialKind);
    if (entry) {
      setProfessionalId(entry.professionalId != null ? String(entry.professionalId) : "");
      setAllDay(entry.allDay);
      setReason(entry.reason);
      setNote(entry.note ?? "");
      if (entry.allDay) {
        const r = allDayRange(entry.startAt, entry.endAt);
        setStartDate(r.first);
        setEndDate(r.last);
        setStartTime(DEFAULT_START_TIME);
        setEndTime(DEFAULT_END_TIME);
      } else {
        const start = new Date(entry.startAt);
        const end = new Date(entry.endAt);
        setStartDate(toLocalYmd(start));
        setEndDate(toLocalYmd(end));
        setStartTime(toLocalHm(start));
        setEndTime(toLocalHm(end));
      }
    } else {
      const today = initialDate ?? toLocalYmd(new Date());
      setProfessionalId(initialProfessionalId != null ? String(initialProfessionalId) : "");
      setAllDay(true);
      setStartDate(today);
      setEndDate(today);
      setStartTime(DEFAULT_START_TIME);
      setEndTime(DEFAULT_END_TIME);
      setReason("VACATION");
      setNote("");
    }
  }, [open, entry, initialKind, initialDate, initialProfessionalId]);

  function buildInput(): TimeOffInput | null {
    const next: typeof errors = {};
    if (kind === "absence" && !professionalId) {
      next.professional = t("femme.timeOff.form.errorProfessional");
    }
    if (!startDate || !endDate) {
      next.period = t("femme.timeOff.form.errorDates");
    } else if (allDay) {
      if (endDate < startDate) next.period = t("femme.timeOff.form.errorEndBeforeStart");
    } else if (!startTime || !endTime) {
      next.period = t("femme.timeOff.form.errorTimes");
    } else if (
      new Date(`${endDate}T${endTime}`).getTime() <= new Date(`${startDate}T${startTime}`).getTime()
    ) {
      next.period = t("femme.timeOff.form.errorEndBeforeStartHours");
    }
    setErrors(next);
    if (next.professional || next.period) return null;
    return {
      professionalId: kind === "absence" ? Number(professionalId) : null,
      allDay,
      ...(allDay
        ? { startDate, endDate }
        : {
            startAt: new Date(`${startDate}T${startTime}`).toISOString(),
            endAt: new Date(`${endDate}T${endTime}`).toISOString(),
          }),
      // HU-130: a closure has no reason in the UI; the server still wants a known one.
      reason: kind === "closure" ? "OTHER" : reason,
      note: note.trim() || null,
    };
  }

  /** Moving the first day drags the last one along while she is still on a single day. */
  function changeStartDate(value: string) {
    setStartDate(value);
    if (!endDate || endDate < value || endDate === startDate) setEndDate(value);
    setConflicts(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const input = buildInput();
    if (!input) return;
    setBusy(true);
    setErrors({});
    try {
      if (conflicts === null) {
        const found = await fetchTimeOffConflicts(input);
        if (found.length > 0) {
          setConflicts(found);
          return; // she decides: review them in the calendar, or save anyway
        }
      }
      await onSave(input, kind);
    } catch (err) {
      setErrors({ other: translateApiError(err, t, "femme.apiErrors.GENERIC") });
    } finally {
      setBusy(false);
    }
  }

  async function saveAnyway() {
    const input = buildInput();
    if (!input) return;
    setBusy(true);
    try {
      await onSave(input, kind);
    } catch (err) {
      setErrors({ other: translateApiError(err, t, "femme.apiErrors.GENERIC") });
    } finally {
      setBusy(false);
    }
  }

  function reviewInCalendar() {
    const first = conflicts?.[0];
    onClose();
    // The calendar reads the day as yyyy-MM-dd (local), not as an instant.
    navigate("/app/calendar", {
      state: { selectedDate: first ? toLocalYmd(new Date(first.startAt)) : undefined },
    });
  }

  const dateFmt = (iso: string) =>
    new Date(iso).toLocaleString(i18n.resolvedLanguage ?? "es", {
      dateStyle: "short",
      timeStyle: "short",
    });

  const title =
    kind === "absence"
      ? entry
        ? t("femme.timeOff.form.titleEditAbsence")
        : t("femme.timeOff.form.titleNewAbsence")
      : entry
        ? t("femme.timeOff.form.titleEditClosure")
        : t("femme.timeOff.form.titleNewClosure");

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form onSubmit={submit} className="flex min-w-0 flex-col gap-4" data-testid="time-off-form" noValidate>
        {allowKindSwitch && !entry ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="time-off-kind">{t("femme.timeOff.form.appliesTo")}</Label>
            <Select
              id="time-off-kind"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as "absence" | "closure");
                setConflicts(null);
              }}
            >
              <option value="absence">{t("femme.timeOff.form.appliesToProfessional")}</option>
              <option value="closure">{t("femme.timeOff.form.appliesToSalon")}</option>
            </Select>
          </div>
        ) : null}

        {kind === "absence" ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="time-off-professional">{t("femme.timeOff.form.professional")}</Label>
            <Select
              id="time-off-professional"
              value={professionalId}
              invalid={Boolean(errors.professional)}
              aria-invalid={Boolean(errors.professional)}
              aria-describedby={errors.professional ? "time-off-professional-error" : undefined}
              onChange={(e) => setProfessionalId(e.target.value)}
            >
              <option value="">{t("femme.timeOff.form.selectProfessional")}</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            {errors.professional ? (
              <FieldValidationError id="time-off-professional-error">{errors.professional}</FieldValidationError>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-1">
          <Label id="time-off-span-label">{t("femme.timeOff.form.span")}</Label>
          <RadioGroup
            name="time-off-span"
            value={allDay ? "day" : "hours"}
            onChange={(v) => {
              setAllDay(v === "day");
              setConflicts(null);
            }}
            aria-labelledby="time-off-span-label"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            {(["day", "hours"] as const).map((mode) => {
              const selected = (mode === "day") === allDay;
              return (
                <label
                  key={mode}
                  className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 transition-colors ${
                    selected ? "border-primary bg-primary-lt" : "border-line hover:bg-primary-lt/50"
                  }`}
                >
                  <Radio value={mode} data-testid={`time-off-span-${mode}`} />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{t(`femme.timeOff.form.span_${mode}`)}</span>
                    <span className="block text-sm text-ink-3">{t(`femme.timeOff.form.span_${mode}Hint`)}</span>
                  </span>
                </label>
              );
            })}
          </RadioGroup>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="time-off-start-date">{t("femme.timeOff.form.startDate")}</Label>
            <Input
              id="time-off-start-date"
              type="date"
              value={startDate}
              aria-invalid={Boolean(errors.period)}
              aria-describedby={errors.period ? "time-off-period-error" : undefined}
              onChange={(e) => changeStartDate(e.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="time-off-end-date">{t("femme.timeOff.form.endDate")}</Label>
            <Input
              id="time-off-end-date"
              type="date"
              value={endDate}
              aria-invalid={Boolean(errors.period)}
              aria-describedby={errors.period ? "time-off-period-error" : undefined}
              onChange={(e) => {
                setEndDate(e.target.value);
                setConflicts(null);
              }}
            />
          </div>
          {allDay ? null : (
            <>
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="time-off-start-time">{t("femme.timeOff.form.startTime")}</Label>
                <Input
                  id="time-off-start-time"
                  type="time"
                  value={startTime}
                  aria-invalid={Boolean(errors.period)}
                  aria-describedby={errors.period ? "time-off-period-error" : undefined}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setConflicts(null);
                  }}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="time-off-end-time">{t("femme.timeOff.form.endTime")}</Label>
                <Input
                  id="time-off-end-time"
                  type="time"
                  value={endTime}
                  aria-invalid={Boolean(errors.period)}
                  aria-describedby={errors.period ? "time-off-period-error" : undefined}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    setConflicts(null);
                  }}
                />
              </div>
            </>
          )}
        </div>
        {errors.period ? <FieldValidationError id="time-off-period-error">{errors.period}</FieldValidationError> : null}

        {kind === "absence" ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="time-off-reason">{t("femme.timeOff.form.reason")}</Label>
            <Select
              id="time-off-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as TimeOffReason)}
            >
              {TIME_OFF_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`femme.timeOff.reason.${r}`)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <Label htmlFor="time-off-note">{t("femme.timeOff.form.note")}</Label>
          <Textarea
            id="time-off-note"
            rows={2}
            maxLength={NOTE_MAX}
            value={note}
            placeholder={t("femme.timeOff.form.notePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {conflicts && conflicts.length > 0 ? (
          <Alert variant="warning" title={t("femme.timeOff.conflicts.title", { count: conflicts.length })}>
            <p className="mb-2 text-sm">{t("femme.timeOff.conflicts.intro")}</p>
            <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm" data-testid="time-off-conflicts">
              {conflicts.map((c) => (
                <li key={c.appointmentId} className="min-w-0 break-words">
                  {t("femme.timeOff.conflicts.item", {
                    when: dateFmt(c.startAt),
                    who: c.clientName ?? t("femme.calendar.detail.occasionalClient"),
                    service: c.serviceName,
                    professional: c.professionalName,
                  })}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}

        {errors.other ? (
          <Alert variant="destructive" role="alert">
            {errors.other}
          </Alert>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onClose} disabled={busy}>
            {t("femme.timeOff.form.cancel")}
          </Button>
          {conflicts && conflicts.length > 0 ? (
            <>
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={reviewInCalendar}
                disabled={busy}
                data-testid="time-off-review"
              >
                {t("femme.timeOff.conflicts.review")}
              </Button>
              <Button
                type="button"
                className={ACTION_BUTTON}
                onClick={() => void saveAnyway()}
                disabled={busy}
                data-testid="time-off-save-anyway"
              >
                {busy ? t("femme.timeOff.form.saving") : t("femme.timeOff.conflicts.saveAnyway")}
              </Button>
            </>
          ) : (
            <Button type="submit" className={ACTION_BUTTON} disabled={busy} data-testid="time-off-save">
              {busy ? t("femme.timeOff.form.saving") : t("femme.timeOff.form.save")}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
