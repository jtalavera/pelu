import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useKeepScrollOnChange } from "../hooks/useKeepScrollOnChange";
import { createPortal } from "react-dom";
import { SearchInput } from "../components/ui/SearchInput";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Input,
  Label,
  Modal,
  Pagination,
  PageSizeSelect,
  Spinner,
  Switch,
  Text,
  TimeCombobox,
} from "@design-system";
import { femmePostJson, femmePutJson } from "../api/femmeClient";
import { listProfessionalsPaged } from "../api/professionals";
import { translateApiError, parseApiErrorMessage } from "../api/parseApiErrorMessage";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { unlockProfessionalPin } from "../api/sharedDevices";
import { FieldValidationError } from "../components/FieldValidationError";
import { AccessWayCard } from "../components/AccessWayCard";
import { ProfessionalSectionCard } from "../components/ProfessionalSectionCard";
import {
  ProfessionalAccessSection,
  type ProfessionalAccessStatus,
} from "../components/ProfessionalAccessSection";
import {
  formatParaguayPhone,
  isCompleteParaguayPhone,
} from "../lib/paraguayPhone";
import { isValidEmail } from "../lib/validateEmail";
import {
  PROFESSIONAL_PHOTO_ACCEPT,
  type ProfessionalPhotoValidationErrorCode,
  validateAndReadProfessionalPhotoFile,
} from "../utils/professionalPhotoUpload";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { useTour } from "../tour/useTour";
import { professionalsSteps } from "../tour/steps/professionals";

function getInitials(name: string): string {
  const p = name.trim().split(/\s+/);
  return p.length >= 2 ? (p[0][0] + p[1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
}

type Schedule = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
};
type ProfTab = "data" | "schedule" | "access";

type Professional = {
  id: number;
  fullName: string;
  /** Optional nickname: lists elsewhere show it instead of the full name. */
  nickname?: string | null;
  phone: string | null;
  email: string | null;
  photoDataUrl: string | null;
  active: boolean;
  schedules: Schedule[];
  hasPinSet: boolean;
  systemAccessAllowed: boolean;
  hasUserAccount: boolean;
  // Issue #38 (4)/(5)
  accessStatus: ProfessionalAccessStatus | null;
  accessLoginEmail: string | null;
  invitationSentAt: string | null;
  invitationExpiresAt: string | null;
  resendAvailableAt: string | null;
  // HU-66: shared devices where her PIN login is locked right now
  pinLocks?: Array<{ deviceId: number; deviceName: string; lockedUntil: string }>;
  // HU-79: her daily break (lunch…), null when she has none
  dailyBreak?: { startTime: string; endTime: string; label: string | null; days: number[] } | null;
};

type DetailErrors = {
  fullName?: string;
  phone?: string;
  email?: string;
  photo?: string;
  pin?: string;
} | null;
type ScheduleErrors = { schedules?: string } | null;

/** HU-79: the daily break defaults (lunch, Monday to Friday). */
const DEFAULT_BREAK_START = "12:00";
const DEFAULT_BREAK_END = "13:00";
const DEFAULT_BREAK_DAYS = [1, 2, 3, 4, 5];
const BREAK_LABEL_MAX = 40;

const DAYS: Array<{ value: number; key: string }> = [
  { value: 1, key: "mon" },
  { value: 2, key: "tue" },
  { value: 3, key: "wed" },
  { value: 4, key: "thu" },
  { value: 5, key: "fri" },
  { value: 6, key: "sat" },
  { value: 7, key: "sun" },
];

/** Normalizes API time strings (e.g. "09:00:00") to HH:MM for inputs. */
function formatTimeFromApi(time: unknown): string {
  if (time == null) return "";
  const s = String(time).trim();
  if (!s) return "";
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return "";
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** Catalog redesign: a new professional starts with Monday to Saturday, 09:00 to 18:00. */
function defaultSchedules(): Schedule[] {
  return DAYS.map((d) => ({
    dayOfWeek: d.value,
    startTime: d.value <= 6 ? "09:00" : "",
    endTime: d.value <= 6 ? "18:00" : "",
    active: d.value <= 6,
  }));
}

function schedulesFromProfessional(p: Professional | null): Schedule[] {
  if (p === null) return defaultSchedules();
  const byDay = new Map<number, { startTime: string; endTime: string }>();
  if (p?.schedules?.length) {
    for (const s of p.schedules) {
      byDay.set(s.dayOfWeek, {
        startTime: formatTimeFromApi(s.startTime),
        endTime: formatTimeFromApi(s.endTime),
      });
    }
  }
  return DAYS.map((d) => {
    const existing = byDay.get(d.value);
    const start = existing?.startTime ?? "";
    const end = existing?.endTime ?? "";
    return {
      dayOfWeek: d.value,
      startTime: start,
      endTime: end,
      active: Boolean(start && end),
    };
  });
}

function normalizeTime(s: string): string | null {
  const t = s.trim();
  if (!/^\d{2}:\d{2}$/.test(t)) return null;
  const [hh, mm] = t.split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export default function ProfessionalsPage({ actionsSlot }: { actionsSlot?: HTMLElement | null } = {}) {
  const { t, i18n } = useTranslation();
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  useTour("professionals", professionalsSteps, undefined, guidedTourEnabled);

  const [pageError, setPageError] = useState<string | null>(null);

  // ── Server-side pagination ─────────────────────────────────────────────────
  type ProfPage = { content: Professional[]; page: number; size: number; totalElements: number; totalPages: number };
  const [profPageData, setProfPageData] = useState<ProfPage | null>(null);
  const [profPageLoading, setProfPageLoading] = useState(true);
  const [listQuery, setListQuery] = useState("");
  const [profPage, setProfPage] = useState(0); // 0-based
  const [profPageSize, setProfPageSize] = useState(10);
  const [profReloadTick, setProfReloadTick] = useState(0);
  const profDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepScroll = useKeepScrollOnChange([listQuery, profPage, profPageSize, profPageData]);
  // ─────────────────────────────────────────────────────────────────────────

  // modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [savedProfessional, setSavedProfessional] = useState<Professional | null>(null);
  // HU-99: the edit dialog has three tabs so it never grows past one screen.
  const [tab, setTab] = useState<ProfTab>("data");

  // form
  const [fullName, setFullName] = useState("");
  const [nickname, setNickname] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState("");
  const [pin, setPin] = useState("");
  const [pinTouched, setPinTouched] = useState(false);
  /** HU-101: the «PIN» switch. Off = no PIN (a saved one is deleted on save). */
  const [pinEnabled, setPinEnabled] = useState(false);
  const [systemAccessAllowed, setSystemAccessAllowed] = useState(false);
  const [accessGrantedMessage, setAccessGrantedMessage] = useState<string | null>(null);
  // Issue #38 (2): confirmation before saving an email change of a professional with access.
  const [emailChangeConfirmOpen, setEmailChangeConfirmOpen] = useState(false);
  const [pinUnlockedMessage, setPinUnlockedMessage] = useState<string | null>(null);
  const [detailErrors, setDetailErrors] = useState<DetailErrors>(null);
  const [detailSaveError, setDetailSaveError] = useState<string | null>(null);
  const [detailSaving, setDetailSaving] = useState(false);

  // schedule (summary + "Cambiar")
  const [schedules, setSchedules] = useState<Schedule[]>(() => schedulesFromProfessional(null));
  const [scheduleErrors, setScheduleErrors] = useState<ScheduleErrors>(null);
  const [scheduleSaveError, setScheduleSaveError] = useState<string | null>(null);
  // HU-79: daily break (switch, from/to, optional name, weekdays it repeats on)
  const [breakEnabled, setBreakEnabled] = useState(false);
  const [breakStart, setBreakStart] = useState(DEFAULT_BREAK_START);
  const [breakEnd, setBreakEnd] = useState(DEFAULT_BREAK_END);
  const [breakLabel, setBreakLabel] = useState("");
  const [breakDays, setBreakDays] = useState<number[]>(DEFAULT_BREAK_DAYS);
  const [breakErrors, setBreakErrors] = useState<{ time?: string; days?: string; name?: string } | null>(null);

  const [deactivateTarget, setDeactivateTarget] = useState<Professional | null>(null);
  const [activateTarget, setActivateTarget] = useState<Professional | null>(null);
  const [editSuccess, setEditSuccess] = useState(false);
  const [createSuccess, setCreateSuccess] = useState(false);
  /** Saving an edit closes the form and says so here, on the list screen. */
  const [updateSuccess, setUpdateSuccess] = useState(false);
  const [statusChangeSuccess, setStatusChangeSuccess] = useState<"activated" | "deactivated" | null>(
    null,
  );

  const photoFileInputRef = useRef<HTMLInputElement>(null);

  const photoValidationMessage = useCallback(
    (code: ProfessionalPhotoValidationErrorCode) => {
      switch (code) {
        case "EXTENSION_INVALID":
          return t("femme.professionals.form.photoErrorExtensionInvalid");
        case "FILE_TOO_LARGE":
          return t("femme.professionals.form.photoErrorFileTooLarge");
        case "DIMENSIONS_TOO_LARGE":
          return t("femme.professionals.form.photoErrorDimensionsTooLarge");
        case "IMAGE_LOAD_FAILED":
          return t("femme.professionals.form.photoErrorImageLoadFailed");
      }
    },
    [t],
  );

  const daysByValue = useMemo(() => new Map(DAYS.map((d) => [d.value, d.key] as const)), []);

  const loadPagedProfessionals = useCallback(
    async (q: string, page: number, size: number) => {
      setProfPageLoading(true);
      setPageError(null);
      try {
        const data = await listProfessionalsPaged<Professional>({
          q: q.trim() || undefined,
          page,
          size,
        });
        setProfPageData(data);
      } catch (err) {
        setPageError(translateApiError(err, t, "femme.professionals.loadError"));
      } finally {
        setProfPageLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (profDebounceRef.current) clearTimeout(profDebounceRef.current);
    profDebounceRef.current = setTimeout(() => {
      void loadPagedProfessionals(listQuery, profPage, profPageSize);
    }, 350);
    return () => {
      if (profDebounceRef.current) clearTimeout(profDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listQuery, profPage, profPageSize, profReloadTick, loadPagedProfessionals]);

  // Errors of fields that live under "Más opciones" must never stay hidden.
  useEffect(() => {
    if (detailErrors?.email || detailErrors?.pin) setTab("access");
    else if (detailErrors?.photo) setTab("data");
  }, [detailErrors]);

  function resetDetailForm(p: Professional | null) {
    setFullName(p?.fullName ?? "");
    setNickname(p?.nickname ?? "");
    setPhone(p?.phone ?? "");
    setEmail(p?.email ?? "");
    setPhotoDataUrl(p?.photoDataUrl ?? "");
    setPin("");
    setPinTouched(false);
    setPinEnabled(p?.hasPinSet ?? false);
    setSystemAccessAllowed(p?.systemAccessAllowed ?? false);
    setAccessGrantedMessage(null);
    setPinUnlockedMessage(null);
    setDetailErrors(null);
    setDetailSaveError(null);
    if (photoFileInputRef.current) {
      photoFileInputRef.current.value = "";
    }
  }

  function resetScheduleForm(p: Professional | null) {
    setSchedules(schedulesFromProfessional(p));
    setScheduleErrors(null);
    setScheduleSaveError(null);
    const b = p?.dailyBreak ?? null;
    setBreakEnabled(b !== null);
    setBreakStart(b ? formatTimeFromApi(b.startTime) : DEFAULT_BREAK_START);
    setBreakEnd(b ? formatTimeFromApi(b.endTime) : DEFAULT_BREAK_END);
    setBreakLabel(b?.label ?? "");
    setBreakDays(b ? [...b.days] : DEFAULT_BREAK_DAYS);
    setBreakErrors(null);
  }

  function dismissProfessionalsPageSuccess() {
    setCreateSuccess(false);
    setUpdateSuccess(false);
    setStatusChangeSuccess(null);
  }

  function openNew() {
    setSavedProfessional(null);
    setTab("data");
    resetDetailForm(null);
    resetScheduleForm(null);
    setEditSuccess(false);
    dismissProfessionalsPageSuccess();
    setModalOpen(true);
  }

  function openEdit(p: Professional) {
    setSavedProfessional(p);
    setTab("data");
    resetDetailForm(p);
    resetScheduleForm(p);
    setEditSuccess(false);
    dismissProfessionalsPageSuccess();
    setModalOpen(true);
  }

  const onRowKeyOpenEdit =
    (p: Professional) => (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openEdit(p);
      }
    };

  function closeModal() {
    setModalOpen(false);
    setSavedProfessional(null);
  }

  /**
   * Issue #38 (2): the saved email already backs a system user or a pending invitation, and the
   * form now has a different one — saving moves the access to the new email.
   */
  const savedEmailHasAccess =
    savedProfessional != null &&
    (savedProfessional.hasUserAccount ||
      (savedProfessional.accessStatus != null && savedProfessional.accessStatus !== "NO_ACCESS"));
  const emailChangesAccess =
    savedEmailHasAccess &&
    (savedProfessional?.email ?? "").trim().toLowerCase() !== email.trim().toLowerCase();

  /** Validates the schedule draft; returns the payload or null (and shows the error). */
  function buildScheduleOrError(): Array<{ dayOfWeek: number; startTime: string; endTime: string }> | null {
    setScheduleErrors(null);
    setScheduleSaveError(null);
    const normalized: Array<{ dayOfWeek: number; startTime: string; endTime: string }> = [];
    for (const d of DAYS) {
      const row = schedules.find((s) => s.dayOfWeek === d.value);
      if (!row?.active) continue;
      const rawStart = row.startTime.trim();
      const rawEnd = row.endTime.trim();
      const fail = (msg: string) => {
        setScheduleErrors({ schedules: msg });
        setTab("schedule");
        return null;
      };
      if (!rawStart || !rawEnd) return fail(t("femme.professionals.form.scheduleDayIncomplete"));
      const start = normalizeTime(rawStart);
      const end = normalizeTime(rawEnd);
      if (!start || !end) return fail(t("femme.professionals.form.scheduleInvalid"));
      if (start >= end) return fail(t("femme.professionals.form.scheduleRangeInvalid"));
      normalized.push({ dayOfWeek: d.value, startTime: start, endTime: end });
    }
    return normalized;
  }

  /** HU-79: validates the break draft; returns the payload (or null when it is switched off). */
  function buildBreakOrError(): { enabled: boolean; startTime?: string; endTime?: string; label?: string | null; days?: number[] } | "invalid" {
    setBreakErrors(null);
    if (!breakEnabled) return { enabled: false };
    const fail = (errs: { time?: string; days?: string; name?: string }) => {
      setBreakErrors(errs);
      setTab("schedule");
      return "invalid" as const;
    };
    const start = normalizeTime(breakStart);
    const end = normalizeTime(breakEnd);
    if (!start || !end) return fail({ time: t("femme.professionals.dailyBreak.errorTime") });
    if (start >= end) return fail({ time: t("femme.professionals.dailyBreak.errorRange") });
    if (breakDays.length === 0) return fail({ days: t("femme.professionals.dailyBreak.errorDays") });
    const label = breakLabel.trim();
    if (label.length > BREAK_LABEL_MAX) return fail({ name: t("femme.professionals.dailyBreak.errorName") });
    return { enabled: true, startTime: start, endTime: end, label: label || null, days: [...breakDays].sort() };
  }

  async function saveDetails(emailChangeConfirmed = false) {
    setDetailSaveError(null);
    setAccessGrantedMessage(null);
    const nameTrim = fullName.trim();
    const phoneTrim = phone.trim();
    const emailTrim = email.trim();
    const errs: NonNullable<DetailErrors> = {};
    if (!nameTrim) {
      errs.fullName = t("femme.professionals.form.fullNameRequired");
    }
    if (phoneTrim && !isCompleteParaguayPhone(phoneTrim)) {
      errs.phone = t("femme.professionals.form.phoneInvalid");
    }
    if (emailTrim && !isValidEmail(emailTrim)) {
      errs.email = t("femme.professionals.form.emailInvalid");
    } else if (systemAccessAllowed && !emailTrim) {
      // Issue #38 (1): access always needs a valid email — whatever the sequence of steps.
      errs.email = t("femme.professionals.form.systemAccessNoEmail");
    }
    if (errs.fullName || errs.phone || errs.email) {
      if (errs.fullName || errs.phone) setTab("data");
      else if (errs.email) setTab("access");
      setDetailErrors((prev) => ({
        ...errs,
        ...(prev?.photo ? { photo: prev.photo } : {}),
      }));
      return;
    }
    const pinTrim = pin.trim();
    if (pinEnabled && pinTouched && pinTrim && !/^\d{4,7}$/.test(pinTrim)) {
      setTab("access");
      setDetailErrors((prev) => ({ ...(prev ?? {}), pin: t("femme.professionals.form.pinErrorFormat") }));
      return;
    }
    // HU-101: with the switch on there must be a PIN — a saved one, or a new one typed now.
    if (pinEnabled && !pinTrim && (!savedProfessional?.hasPinSet || pinTouched)) {
      setTab("access");
      setDetailErrors((prev) => ({ ...(prev ?? {}), pin: t("femme.professionals.access.pinRequired") }));
      return;
    }
    if (detailErrors?.photo) {
      setTab("data");
      return;
    }
    const scheduleBody = buildScheduleOrError();
    if (scheduleBody === null) return;
    const breakBody = buildBreakOrError();
    if (breakBody === "invalid") return;
    if (emailChangesAccess && !emailChangeConfirmed) {
      setEmailChangeConfirmOpen(true);
      return;
    }
    setDetailSaving(true);
    try {
      const previousStatus = savedProfessional?.accessStatus ?? "NO_ACCESS";
      const previousEmail = (savedProfessional?.email ?? "").trim().toLowerCase();
      const payload = {
        fullName: nameTrim,
        nickname: nickname.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        photoDataUrl: photoDataUrl.trim(),
        // Switch off deletes a saved PIN; switch on only sends a PIN she typed now.
        pin: !pinEnabled ? (savedProfessional?.hasPinSet ? "" : undefined) : pinTouched ? pinTrim : undefined,
        systemAccessAllowed,
      };
      const isNew = savedProfessional === null;
      let saved: Professional;
      if (savedProfessional) {
        saved = await femmePutJson<Professional>(`/api/professionals/${savedProfessional.id}`, payload);
      } else {
        saved = await femmePostJson<Professional>("/api/professionals", payload);
      }
      // Catalog redesign: details and schedule are one form — the schedule is saved right after.
      const accessInfo = saved;
      saved = await femmePutJson<Professional>(
        `/api/professionals/${saved.id}/schedules`,
        scheduleBody,
      );
      // HU-79: the daily break is saved right after the schedule (switch off removes it).
      saved = await femmePutJson<Professional>(`/api/professionals/${saved.id}/break`, breakBody);
      saved = { ...accessInfo, ...saved };

      // Issue #38: the backend grants / revokes / re-invites atomically with the save.
      const newInvitation =
        saved.accessStatus === "INVITATION_SENT" &&
        (previousStatus === "NO_ACCESS" ||
          previousEmail !== (saved.email ?? "").trim().toLowerCase());
      if (newInvitation) {
        setAccessGrantedMessage(
          t("femme.professionals.form.systemAccessGranted", { email: saved.accessLoginEmail ?? saved.email }),
        );
      }

      setSavedProfessional(saved);
      setDetailErrors(null);
      setPin("");
      setPinTouched(false);
      setProfReloadTick((n) => n + 1);
      if (isNew) {
        closeModal();
        setCreateSuccess(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        closeModal();
        setUpdateSuccess(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      const rawCode = parseApiErrorMessage(e);
      if (rawCode === "PIN_ALREADY_IN_USE") {
        setDetailErrors((prev) => ({ ...(prev ?? {}), pin: t("femme.professionals.form.pinErrorDuplicate") }));
      } else if (rawCode === "PROFESSIONAL_EMAIL_DUPLICATE") {
        setDetailErrors((prev) => ({
          ...(prev ?? {}),
          email: t("femme.apiErrors.PROFESSIONAL_EMAIL_DUPLICATE"),
        }));
      } else if (
        rawCode === "PROFESSIONAL_EMAIL_REQUIRED_FOR_ACCESS" ||
        rawCode === "PROFESSIONAL_EMAIL_INVALID_FOR_ACCESS" ||
        rawCode === "PROFESSIONAL_EMAIL_USED_BY_ANOTHER_USER"
      ) {
        setDetailErrors((prev) => ({ ...(prev ?? {}), email: t(`femme.apiErrors.${rawCode}`) }));
      } else if (rawCode === "INVALID_PIN_FORMAT") {
        setDetailErrors((prev) => ({ ...(prev ?? {}), pin: t("femme.apiErrors.INVALID_PIN_FORMAT") }));
      } else {
        setDetailSaveError(translateApiError(e, t, "femme.professionals.saveError"));
      }
    } finally {
      setDetailSaving(false);
    }
  }

  /** HU-66: "Desbloquear PIN" — lifts her PIN lock on every shared device. */
  async function unlockPin() {
    if (!savedProfessional) return;
    try {
      const updated = await unlockProfessionalPin<Professional>(savedProfessional.id);
      setSavedProfessional(updated);
      setPinUnlockedMessage(t("femme.professionals.form.pinUnlocked"));
      setProfReloadTick((n) => n + 1);
    } catch (e) {
      setDetailSaveError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }

  function setScheduleTime(
    dow: number,
    patch: Partial<Pick<Schedule, "startTime" | "endTime">>,
  ) {
    setSchedules((prev) => prev.map((s) => (s.dayOfWeek === dow ? { ...s, ...patch } : s)));
  }

  function toggleScheduleDay(dow: number, active: boolean) {
    setSchedules((prev) =>
      prev.map((s) => {
        if (s.dayOfWeek !== dow) return s;
        if (active) {
          return {
            ...s,
            active: true,
            startTime: s.startTime || "09:00",
            endTime: s.endTime || "19:00",
          };
        }
        return { ...s, active: false };
      }),
    );
  }

  const onPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setDetailErrors((prev) => {
      if (!prev?.photo) return prev;
      return prev.fullName ? { fullName: prev.fullName } : null;
    });
    if (!file) return;
    const res = await validateAndReadProfessionalPhotoFile(file);
    if (!res.ok) {
      setDetailErrors((prev) => ({
        fullName: prev?.fullName,
        photo: photoValidationMessage(res.code),
      }));
      e.target.value = "";
      return;
    }
    setPhotoDataUrl(res.dataUrl);
  };

  const clearProfessionalPhoto = () => {
    setPhotoDataUrl("");
    if (photoFileInputRef.current) {
      photoFileInputRef.current.value = "";
    }
    setDetailErrors((prev) => (prev?.fullName ? { fullName: prev.fullName } : null));
  };

  function requestDeactivate(p: Professional) {
    setDeactivateTarget(p);
  }

  async function confirmDeactivate() {
    const p = deactivateTarget;
    if (!p) return;
    setDeactivateTarget(null);
    setCreateSuccess(false);
    try {
      await femmePostJson<Professional>(`/api/professionals/${p.id}/deactivate`, {});
      setProfReloadTick((n) => n + 1);
      setStatusChangeSuccess("deactivated");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setPageError(translateApiError(e, t, "femme.professionals.saveError"));
    }
  }

  function requestActivate(p: Professional) {
    setActivateTarget(p);
  }

  async function confirmActivate() {
    const p = activateTarget;
    if (!p) return;
    setActivateTarget(null);
    setCreateSuccess(false);
    try {
      await femmePostJson<Professional>(`/api/professionals/${p.id}/activate`, {});
      setProfReloadTick((n) => n + 1);
      setStatusChangeSuccess("activated");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setPageError(translateApiError(e, t, "femme.professionals.saveError"));
    }
  }

  const profContent = profPageData?.content ?? [];
  const profTotalElements = profPageData?.totalElements ?? 0;
  const profTotalPages = profPageData?.totalPages ?? 1;
  const profShowingFrom = profTotalElements === 0 ? 0 : profPage * profPageSize + 1;
  const profShowingTo = Math.min((profPage + 1) * profPageSize, profTotalElements);

  if (profPageLoading && !profPageData) {
    return (
      <div style={{ display: "flex", minHeight: "40vh", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <Spinner size="lg" />
        <Text>{t("femme.professionals.loading")}</Text>
      </div>
    );
  }

  // Matches the search input's text size (SearchInput.tsx) so the page-header message
  // boxes read as a smaller, secondary element instead of competing with the list.
  const pageAlertStyle: React.CSSProperties = { fontSize: 12, padding: "8px 12px" };

  const actionsNode = (
    <Button
      type="button"
      variant="primary"
      className="min-h-11"
      data-tour="professionals-new"
      data-testid="catalog-new-button"
      onClick={openNew}
    >
      {t("femme.professionals.addNew")}
    </Button>
  );

  /** "Lunes a sábado · de 09:00 a 18:00" — or a generic label when the days differ. */
  const activeScheduleRows = schedules.filter((r) => r.active);
  const scheduleSummary = (() => {
    const base = scheduleSummaryBase();
    if (!breakEnabled || activeScheduleRows.length === 0) return base;
    // HU-79: «… · Almuerzo 12:00–13:00»
    const name = breakLabel.trim() || t("femme.professionals.dailyBreak.defaultName");
    return `${base} · ${t("femme.professionals.dailyBreak.summary", { name, start: breakStart, end: breakEnd })}`;
  })();
  function scheduleSummaryBase(): string {
    if (activeScheduleRows.length === 0) return t("femme.professionals.dayOff");
    const sameHours = activeScheduleRows.every(
      (r) => r.startTime === activeScheduleRows[0].startTime && r.endTime === activeScheduleRows[0].endTime,
    );
    const monToSat =
      activeScheduleRows.length === 6 && activeScheduleRows.every((r) => r.dayOfWeek >= 1 && r.dayOfWeek <= 6);
    if (!sameHours || !monToSat) return t("femme.catalog.scheduleCustom");
    return t("femme.catalog.scheduleSummary", {
      days: t("femme.catalog.scheduleDefault"),
      start: activeScheduleRows[0].startTime,
      end: activeScheduleRows[0].endTime,
    });
  }

  return (
    <div ref={keepScroll} className="flex min-w-0 flex-col">
      {actionsSlot === undefined ? (
        <div className="mb-3 flex justify-end">{actionsNode}</div>
      ) : actionsSlot ? (
        createPortal(actionsNode, actionsSlot)
      ) : null}

      {/* ── Success / Error ── */}
      {(createSuccess || updateSuccess || statusChangeSuccess || pageError) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {createSuccess && (
            <Alert variant="success" style={pageAlertStyle}>
              {t("femme.professionals.createSuccess")}
            </Alert>
          )}
          {updateSuccess && (
            <Alert variant="success" style={pageAlertStyle} data-testid="catalog-update-success">
              {t("femme.professionals.editSuccess")}
            </Alert>
          )}
          {statusChangeSuccess && (
            <Alert variant="success" style={pageAlertStyle}>
              {statusChangeSuccess === "activated"
                ? t("femme.professionals.activateSuccess")
                : t("femme.professionals.deactivateSuccess")}
            </Alert>
          )}
          {pageError && (
            <Alert variant="destructive" title={t("femme.professionals.errorTitle")} style={pageAlertStyle}>
              {pageError}
            </Alert>
          )}
        </div>
      )}
      <div data-tour="professionals-search" style={{ marginBottom: 12 }}>
        <SearchInput
          id="professionals-inline-search"
          value={listQuery}
          onChange={(q) => { setListQuery(q); setProfPage(0); }}
          placeholder={t("femme.professionals.searchInlinePlaceholder")}
          resultCount={profTotalElements}
          totalCount={profTotalElements}
        />
      </div>

      {/* ── List ── */}
      <div
        data-tour="professionals-list"
        data-testid="catalog-professionals-list"
        className="overflow-hidden rounded-card border border-line bg-surface"
      >
        {profTotalElements === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-ink-3">
            {listQuery ? t("femme.listFilter.noMatches") : t("femme.professionals.emptyBody")}
          </div>
        ) : (
          <ul className="flex flex-col px-1 sm:px-2">
            {profContent.map((p) => (
              <li
                key={p.id}
                role="button"
                tabIndex={0}
                aria-label={t("femme.professionals.openEdit", { name: p.fullName })}
                data-testid={`prof-row-${p.id}`}
                data-active={p.active ? "true" : "false"}
                onClick={() => openEdit(p)}
                onKeyDown={onRowKeyOpenEdit(p)}
                className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0 hover:bg-bg"
              >
                <span
                  aria-hidden="true"
                  className={`flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-lt font-heading font-extrabold text-primary ${
                    p.active ? "" : "opacity-60"
                  }`}
                >
                  {getInitials(p.fullName)}
                </span>
                <div className={`min-w-0 flex-1 ${p.active ? "" : "opacity-60"}`}>
                  <div className="break-words font-semibold text-ink">
                    {p.fullName}
                    {p.nickname ? <span className="ml-1.5 font-normal text-ink-3">«{p.nickname}»</span> : null}
                  </div>
                  <div className="break-words text-sm text-ink-3">
                    {[p.phone || t("femme.catalog.noPhone"), p.active ? null : t("femme.status.INACTIVE")]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div
                  className="shrink-0"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <Switch
                    className="min-h-11 min-w-11 justify-center"
                    checked={p.active}
                    aria-label={t("femme.catalog.toggleAria", { name: p.fullName })}
                    data-testid={`prof-switch-${p.id}`}
                    onChange={() => (p.active ? requestDeactivate(p) : requestActivate(p))}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* ── Pagination footer ── */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderTop: "var(--border-default)" }}
        >
          <PageSizeSelect
            value={profPageSize}
            onChange={(s) => { setProfPageSize(s); setProfPage(0); }}
            label={t("femme.pagination.rowsPerPage")}
          />
          <Text variant="small" className="text-[var(--color-ink-3)]">
            {t("femme.pagination.showingRange", { from: profShowingFrom, to: profShowingTo, total: profTotalElements })}
          </Text>
          <Pagination
            page={profPage + 1}
            pageCount={Math.max(1, profTotalPages)}
            onPageChange={(p) => setProfPage(p - 1)}
            previousLabel={t("femme.pagination.previous")}
            nextLabel={t("femme.pagination.next")}
          />
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={
          savedProfessional
            ? t("femme.professionals.editTitle")
            : t("femme.professionals.addTitle")
        }
        // HU-99: the buttons live in the dialog's own footer, so «Guardar» is in sight on any tab, scrolled or not.
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeModal} className="min-h-11">
              {t("femme.professionals.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void saveDetails()}
              disabled={detailSaving}
              className="min-h-11"
              data-testid="prof-save"
            >
              {detailSaving ? t("femme.professionals.saving") : t("femme.catalog.save")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {editSuccess ? <Alert variant="success">{t("femme.professionals.editSuccess")}</Alert> : null}
          {detailSaveError ? (
            <Alert variant="destructive" title={t("femme.professionals.errorTitle")}>
              {detailSaveError}
            </Alert>
          ) : null}
          {scheduleSaveError ? (
            <Alert variant="destructive" title={t("femme.professionals.errorTitle")}>
              {scheduleSaveError}
            </Alert>
          ) : null}

          <div role="tablist" aria-label={t("femme.professionals.editTabs.aria")} className="flex gap-1 overflow-x-auto border-b border-line">
            {(["data", "schedule", "access"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                id={`prof-tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`prof-panel-${k}`}
                data-testid={`prof-tab-${k}`}
                tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
                onKeyDown={(e) => {
                  const order = ["data", "schedule", "access"] as const;
                  const i = order.indexOf(k);
                  const next = e.key === "ArrowRight" ? order[(i + 1) % 3] : e.key === "ArrowLeft" ? order[(i + 2) % 3] : null;
                  if (!next) return;
                  e.preventDefault();
                  setTab(next);
                  document.getElementById(`prof-tab-${next}`)?.focus();
                }}
                className={`-mb-px min-h-11 shrink-0 whitespace-nowrap border-b-[3px] px-3 text-sm font-semibold transition-colors sm:px-4 sm:text-base ${
                  tab === k ? "border-primary font-extrabold text-primary" : "border-transparent text-ink-2 hover:text-ink"
                }`}
              >
                {t(`femme.professionals.editTabs.${k}`)}
              </button>
            ))}
          </div>

          {tab === "data" ? (
          <div id="prof-panel-data" role="tabpanel" aria-labelledby="prof-tab-data" className="flex flex-col gap-3">
            <Text variant="muted" className="text-sm" data-testid="prof-data-lead">
              {t("femme.professionals.sections.data.lead")}
            </Text>

            <ProfessionalSectionCard
              icon="user"
              title={t("femme.professionals.sections.data.personalTitle")}
              description={t("femme.professionals.sections.data.personalDesc")}
              testId="prof-personal-card"
            >
              <div>
                <Label htmlFor="prof-name">{t("femme.professionals.form.fullName")}</Label>
                <Input
                  id="prof-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("femme.professionals.form.fullNamePlaceholder")}
                  aria-invalid={detailErrors?.fullName ? "true" : "false"}
                  aria-describedby={detailErrors?.fullName ? "prof-name-err" : undefined}
                />
                <FieldValidationError id="prof-name-err">
                  {detailErrors?.fullName}
                </FieldValidationError>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="prof-nickname">{t("femme.professionals.form.nickname")}</Label>
                <Input
                  id="prof-nickname"
                  value={nickname}
                  maxLength={60}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder={t("femme.professionals.form.nicknamePlaceholder")}
                  aria-describedby="prof-nickname-hint"
                />
                <p id="prof-nickname-hint" className="mt-1 text-xs text-ink-3">
                  {t("femme.professionals.form.nicknameHint")}
                </p>
              </div>
              <div>
                <Label htmlFor="prof-phone">{t("femme.professionals.form.phone")}</Label>
                <Input
                  id="prof-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(formatParaguayPhone(e.target.value));
                    setDetailErrors((prev) => (prev ? { ...prev, phone: undefined } : prev));
                  }}
                  onBlur={() => {
                    const trimmed = phone.trim();
                    if (trimmed && !isCompleteParaguayPhone(trimmed)) {
                      setDetailErrors((prev) => ({
                        ...(prev ?? {}),
                        phone: t("femme.professionals.form.phoneInvalid"),
                      }));
                    }
                  }}
                  placeholder={t("femme.professionals.form.phonePlaceholder")}
                  aria-invalid={detailErrors?.phone ? "true" : "false"}
                  aria-describedby={detailErrors?.phone ? "prof-phone-err" : undefined}
                />
                <FieldValidationError id="prof-phone-err">{detailErrors?.phone}</FieldValidationError>
              </div>
              </div>
            </ProfessionalSectionCard>

            <ProfessionalSectionCard
              icon="camera"
              title={t("femme.professionals.form.photoDataUrl")}
              description={t("femme.professionals.sections.data.photoDesc")}
              testId="prof-photo-card"
              right={
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => photoFileInputRef.current?.click()}
                >
                  {photoDataUrl
                    ? t("femme.professionals.form.photoChangeFile")
                    : t("femme.professionals.form.photoChooseFile")}
                </Button>
              }
            >
              <input
                ref={photoFileInputRef}
                id="prof-photo-file"
                type="file"
                accept={PROFESSIONAL_PHOTO_ACCEPT}
                className="sr-only"
                aria-invalid={detailErrors?.photo ? true : undefined}
                aria-describedby={
                  [detailErrors?.photo && "prof-photo-err", "prof-photo-help"].filter(Boolean).join(" ") ||
                  "prof-photo-help"
                }
                aria-label={t("femme.professionals.form.photoChooseFile")}
                onChange={(e) => void onPhotoFileChange(e)}
              />
              {photoDataUrl ? (
                <div className="flex flex-wrap items-center gap-3">
                  <img
                    src={photoDataUrl}
                    alt={t("femme.professionals.form.photoPreviewAlt")}
                    className="size-16 rounded-full border border-line object-cover object-center"
                  />
                  <Button type="button" variant="ghost" className="min-h-11" onClick={clearProfessionalPhoto}>
                    {t("femme.professionals.form.photoRemove")}
                  </Button>
                </div>
              ) : null}
              <FieldValidationError id="prof-photo-err">{detailErrors?.photo}</FieldValidationError>
              <Text variant="muted" className="text-xs" id="prof-photo-help">
                {t("femme.professionals.form.photoHelp")}
              </Text>
            </ProfessionalSectionCard>

            {/* The days and the break are edited in the «Horario y descanso» tab. */}
            <ProfessionalSectionCard
              icon="clock"
              title={t("femme.catalog.scheduleLabel")}
              description={<span data-testid="prof-schedule-summary">{scheduleSummary}</span>}
              testId="prof-schedule-block"
              right={
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  data-testid="prof-schedule-toggle"
                  onClick={() => setTab("schedule")}
                >
                  {t("femme.professionals.editTabs.scheduleEdit")}
                </Button>
              }
            >
              {scheduleErrors?.schedules ? (
                <FieldValidationError id="prof-sched-err-summary">{scheduleErrors.schedules}</FieldValidationError>
              ) : null}
            </ProfessionalSectionCard>
          </div>
          ) : null}

          {tab === "schedule" ? (
          <div id="prof-panel-schedule" role="tabpanel" aria-labelledby="prof-tab-schedule" data-testid="prof-schedule-panel" className="flex flex-col gap-3">
            <Text variant="muted" className="text-sm" data-testid="prof-schedule-lead">
              {t("femme.professionals.sections.schedule.lead")}
            </Text>

            <ProfessionalSectionCard
              icon="calendar"
              title={t("femme.professionals.sections.schedule.daysTitle")}
              description={<span data-testid="prof-schedule-summary">{scheduleSummary}</span>}
              testId="prof-days-card"
            >
              <div className="flex flex-col divide-y divide-line">
                {DAYS.map((d) => {
                  const row = schedules.find((s) => s.dayOfWeek === d.value) ?? {
                    dayOfWeek: d.value,
                    startTime: "",
                    endTime: "",
                    active: false,
                  };
                  const dayLabel = t(`femme.professionals.days.${daysByValue.get(d.value)}`);
                  const checkboxId = `prof-${d.value}-active`;
                  return (
                    <div
                      key={d.value}
                      className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5"
                      data-testid={`prof-day-${d.key}-row`}
                    >
                      <Switch
                        id={checkboxId}
                        checked={row.active}
                        onChange={(e) => toggleScheduleDay(d.value, e.target.checked)}
                        aria-label={`${dayLabel} — ${t("femme.professionals.form.scheduleDayActive")}`}
                        data-testid={`prof-day-${d.key}-active`}
                      />
                      <span className="w-24 shrink-0 text-sm font-bold text-ink">{dayLabel}</span>
                      {row.active ? (
                        <div className="ml-auto flex items-center gap-2">
                          <TimeCombobox
                            id={`prof-${d.value}-start`}
                            value={row.startTime}
                            onChange={(next) => setScheduleTime(d.value, { startTime: next })}
                            placeholder={t("femme.professionals.form.timePlaceholderStart")}
                            invalid={!!scheduleErrors?.schedules}
                            aria-invalid={!!scheduleErrors?.schedules}
                            aria-label={`${dayLabel} — ${t("femme.professionals.form.start")}`}
                            data-testid={`prof-day-${d.key}-start`}
                            className="w-24 sm:w-28"
                          />
                          <Text variant="muted" aria-hidden="true" className="shrink-0 text-sm">
                            –
                          </Text>
                          <TimeCombobox
                            id={`prof-${d.value}-end`}
                            value={row.endTime}
                            onChange={(next) => setScheduleTime(d.value, { endTime: next })}
                            placeholder={t("femme.professionals.form.timePlaceholderEnd")}
                            invalid={!!scheduleErrors?.schedules}
                            aria-invalid={!!scheduleErrors?.schedules}
                            aria-label={`${dayLabel} — ${t("femme.professionals.form.end")}`}
                            data-testid={`prof-day-${d.key}-end`}
                            className="w-24 sm:w-28"
                          />
                        </div>
                      ) : (
                        <Text variant="muted" className="ml-auto text-sm">
                          {t("femme.professionals.dayOff")}
                        </Text>
                      )}
                    </div>
                  );
                })}
              </div>
              <FieldValidationError id="prof-sched-err">{scheduleErrors?.schedules}</FieldValidationError>
            </ProfessionalSectionCard>

            {/* HU-79: daily break inside the working hours (lunch…) */}
            <ProfessionalSectionCard
              icon="coffee"
              title={t("femme.professionals.dailyBreak.label")}
              description={t("femme.professionals.dailyBreak.cardDesc")}
              testId="prof-break-block"
              on={breakEnabled}
              right={
                <Switch
                  checked={breakEnabled}
                  onChange={(e) => {
                    setBreakEnabled(e.target.checked);
                    setBreakErrors(null);
                  }}
                  aria-label={t("femme.professionals.dailyBreak.enable")}
                  data-testid="prof-break-switch"
                />
              }
            >
              {breakEnabled ? (
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-end gap-3">
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="prof-break-start">{t("femme.professionals.dailyBreak.start")}</Label>
                            <TimeCombobox
                              id="prof-break-start"
                              value={breakStart}
                              onChange={setBreakStart}
                              placeholder={t("femme.professionals.form.timePlaceholderStart")}
                              invalid={!!breakErrors?.time}
                              aria-invalid={!!breakErrors?.time}
                              aria-describedby={breakErrors?.time ? "prof-break-time-err" : undefined}
                              data-testid="prof-break-start"
                              className="w-28"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="prof-break-end">{t("femme.professionals.dailyBreak.end")}</Label>
                            <TimeCombobox
                              id="prof-break-end"
                              value={breakEnd}
                              onChange={setBreakEnd}
                              placeholder={t("femme.professionals.form.timePlaceholderEnd")}
                              invalid={!!breakErrors?.time}
                              aria-invalid={!!breakErrors?.time}
                              aria-describedby={breakErrors?.time ? "prof-break-time-err" : undefined}
                              data-testid="prof-break-end"
                              className="w-28"
                            />
                          </div>
                        </div>
                        <FieldValidationError id="prof-break-time-err">{breakErrors?.time}</FieldValidationError>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="prof-break-name">{t("femme.professionals.dailyBreak.name")}</Label>
                          <Input
                            id="prof-break-name"
                            value={breakLabel}
                            onChange={(e) => setBreakLabel(e.target.value)}
                            placeholder={t("femme.professionals.dailyBreak.namePlaceholder")}
                            aria-invalid={!!breakErrors?.name}
                            aria-describedby={breakErrors?.name ? "prof-break-name-err" : undefined}
                            data-testid="prof-break-name"
                          />
                          <FieldValidationError id="prof-break-name-err">{breakErrors?.name}</FieldValidationError>
                        </div>
                        <div className="flex flex-col gap-1" role="group" aria-label={t("femme.professionals.dailyBreak.daysLabel")}>
                          <Label>{t("femme.professionals.dailyBreak.daysLabel")}</Label>
                          <div className="flex flex-wrap gap-2">
                            {DAYS.map((d) => {
                              const on = breakDays.includes(d.value);
                              return (
                                <button
                                  key={d.value}
                                  type="button"
                                  aria-pressed={on}
                                  aria-label={t(`femme.professionals.days.${d.key}`)}
                                  data-testid={`prof-break-day-${d.key}`}
                                  onClick={() =>
                                    setBreakDays((prev) =>
                                      prev.includes(d.value)
                                        ? prev.filter((x) => x !== d.value)
                                        : [...prev, d.value],
                                    )
                                  }
                                  className={`inline-flex size-11 items-center justify-center rounded-full border text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                    on
                                      ? "border-primary bg-primary text-primary-fg"
                                      : "border-line bg-surface text-ink hover:bg-primary-lt"
                                  }`}
                                >
                                  {t(`femme.professionals.dailyBreak.daysShort.${d.key}`)}
                                </button>
                              );
                            })}
                          </div>
                          <FieldValidationError id="prof-break-days-err">{breakErrors?.days}</FieldValidationError>
                        </div>
                        <Text variant="muted" className="text-xs">
                          {t("femme.professionals.dailyBreak.hint")}
                        </Text>
                      </div>
              ) : null}
            </ProfessionalSectionCard>
          </div>
          ) : null}

          {/* ── «Acceso» (HU-101, HU-103): the two ways of signing in, each a card with its own switch ── */}
          {tab === "access" ? (
              <div id="prof-panel-access" role="tabpanel" aria-labelledby="prof-tab-access" data-testid="prof-access-panel" className="flex flex-col gap-3">
                <Text variant="muted" className="text-sm" data-testid="prof-access-lead">
                  {t("femme.professionals.access.lead")}
                </Text>

                {/* ── PIN: sign in on the salon's shared device (the hash is only updated if she types a new one) ── */}
                <AccessWayCard
                  icon="tablet"
                  title={t("femme.professionals.access.pinTitle")}
                  description={t("femme.professionals.access.pinDesc")}
                  checked={pinEnabled}
                  onCheckedChange={(on) => {
                    setPinEnabled(on);
                    if (!on) {
                      setPin("");
                      setPinTouched(false);
                    }
                    setDetailErrors((prev) => (prev ? { ...prev, pin: undefined } : prev));
                  }}
                  switchId="prof-pin-enabled"
                  testId="prof-pin-card"
                  whenOff={
                    savedProfessional?.hasPinSet ? (
                      <Alert variant="warning" data-testid="prof-pin-off-warning">
                        {t("femme.professionals.access.pinOffWarning")}
                      </Alert>
                    ) : null
                  }
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-3">
                    <Label htmlFor="prof-pin" className="w-14 shrink-0 font-bold text-ink">{t("femme.professionals.access.pinLabel")}</Label>
                    <Input
                      id="prof-pin"
                      className="min-w-0 flex-1"
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value);
                        setPinTouched(true);
                        setDetailErrors((prev) => (prev ? { ...prev, pin: undefined } : prev));
                      }}
                      placeholder={
                        savedProfessional?.hasPinSet && !pinTouched
                          ? t("femme.professionals.form.pinMaskPlaceholder")
                          : t("femme.professionals.form.pinPlaceholder")
                      }
                      aria-invalid={detailErrors?.pin ? "true" : "false"}
                      aria-describedby="prof-pin-help prof-pin-err"
                    />
                    </div>
                    <div className="pl-[4.25rem]">
                    <FieldValidationError id="prof-pin-err">{detailErrors?.pin}</FieldValidationError>
                    <Text variant="muted" className="text-xs" id="prof-pin-help">
                      {savedProfessional?.hasPinSet
                        ? t("femme.professionals.access.pinHelpSaved")
                        : t("femme.professionals.access.pinHelpNew")}
                    </Text>
                    </div>
                    {/* HU-66: PIN locked on shared devices → the administrator can lift it now. */}
                {savedProfessional?.pinLocks && savedProfessional.pinLocks.length > 0 ? (
                  <Alert variant="warning" className="mt-2" data-testid="prof-pin-locked">
                    <div className="flex flex-col gap-2">
                      <span>
                        {t("femme.professionals.form.pinLocked", {
                          devices: savedProfessional.pinLocks
                            .map((l) =>
                              t("femme.professionals.form.pinLockedDevice", {
                                name: l.deviceName,
                                time: new Date(l.lockedUntil).toLocaleTimeString(
                                  i18n.resolvedLanguage ?? "es",
                                  { hour: "2-digit", minute: "2-digit" },
                                ),
                              }),
                            )
                            .join(", "),
                        })}
                      </span>
                      <div>
                        <Button
                          type="button"
                          variant="secondary"
                          className="min-h-11"
                          data-testid="prof-pin-unlock"
                          onClick={() => void unlockPin()}
                        >
                          {t("femme.professionals.form.pinUnlock")}
                        </Button>
                      </div>
                    </div>
                  </Alert>
                ) : null}
                {pinUnlockedMessage ? (
                  <Text className="mt-2 text-xs" style={{ color: "var(--color-success)" }} data-testid="prof-pin-unlocked">
                    {pinUnlockedMessage}
                  </Text>
                ) : null}
                  </div>
                </AccessWayCard>

                {/* ── Own email + password (HU-23 + issue #38) ── */}
                <ProfessionalAccessSection<Professional>
                  checked={systemAccessAllowed}
                  onCheckedChange={(checked) => {
                    setSystemAccessAllowed(checked);
                    if (checked) {
                      setDetailErrors((prev) => (prev ? { ...prev, email: undefined } : prev));
                    }
                  }}
                  email={email}
                  emailValid={email.trim() !== "" && isValidEmail(email.trim())}
                  saved={savedProfessional}
                  onResent={(updated) => {
                    setSavedProfessional(updated);
                    setProfReloadTick((n) => n + 1);
                  }}
                  message={accessGrantedMessage}
                  emailField={
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-3">
                      <Label htmlFor="prof-email" className="w-14 shrink-0 font-bold text-ink">{t("femme.professionals.form.email")}</Label>
                      <Input
                        id="prof-email"
                        className="min-w-0 flex-1"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setDetailErrors((prev) => (prev ? { ...prev, email: undefined } : prev));
                        }}
                        onBlur={() => {
                          const trimmed = email.trim();
                          if (trimmed && !isValidEmail(trimmed)) {
                            setDetailErrors((prev) => ({
                              ...(prev ?? {}),
                              email: t("femme.professionals.form.emailInvalid"),
                            }));
                          }
                        }}
                        placeholder={t("femme.professionals.form.emailPlaceholder")}
                        aria-invalid={detailErrors?.email ? "true" : "false"}
                        aria-describedby={detailErrors?.email ? "prof-email-err" : undefined}
                      />
                      </div>
                      <div className="pl-[4.25rem]">
                      <FieldValidationError id="prof-email-err">{detailErrors?.email}</FieldValidationError>
                      </div>
                      {emailChangesAccess ? (
                        <Alert variant="warning" data-testid="prof-email-change-warning">
                          {systemAccessAllowed
                            ? t("femme.professionals.form.emailChangeWarningAccessOn", {
                                oldEmail: savedProfessional?.email ?? "",
                                newEmail: email.trim() || "—",
                              })
                            : t("femme.professionals.form.emailChangeWarningAccessOff", {
                                oldEmail: savedProfessional?.email ?? "",
                              })}
                        </Alert>
                      ) : null}
                    </div>
                  }
                />
              </div>
          ) : null}

        </div>
      </Modal>

      {emailChangeConfirmOpen ? (
        <ConfirmDialog
          open
          title={t("femme.professionals.form.emailChangeConfirmTitle")}
          description={
            systemAccessAllowed
              ? t("femme.professionals.form.emailChangeWarningAccessOn", {
                  oldEmail: savedProfessional?.email ?? "",
                  newEmail: email.trim() || "—",
                })
              : t("femme.professionals.form.emailChangeWarningAccessOff", {
                  oldEmail: savedProfessional?.email ?? "",
                })
          }
          cancelLabel={t("femme.professionals.cancel")}
          confirmLabel={t("femme.professionals.form.emailChangeConfirm")}
          confirmVariant="primary"
          onCancel={() => setEmailChangeConfirmOpen(false)}
          onConfirm={() => {
            setEmailChangeConfirmOpen(false);
            void saveDetails(true);
          }}
        />
      ) : null}

      {deactivateTarget ? (
        <ConfirmDialog
          open
          title={t("femme.professionals.deactivateDialogTitle")}
          description={t("femme.professionals.deactivateDialogDescription", {
            name: deactivateTarget.fullName,
          })}
          cancelLabel={t("femme.professionals.cancel")}
          confirmLabel={t("femme.professionals.deactivate")}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={() => void confirmDeactivate()}
        />
      ) : null}

      {activateTarget ? (
        <ConfirmDialog
          open
          title={t("femme.professionals.activateDialogTitle")}
          description={t("femme.professionals.activateDialogDescription", {
            name: activateTarget.fullName,
          })}
          cancelLabel={t("femme.professionals.cancel")}
          confirmLabel={t("femme.professionals.activate")}
          confirmVariant="primary"
          onCancel={() => setActivateTarget(null)}
          onConfirm={() => void confirmActivate()}
        />
      ) : null}
    </div>
  );
}
