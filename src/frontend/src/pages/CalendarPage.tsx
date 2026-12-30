import { withDisplayNames } from "../lib/professionalDisplay";
import { OnlineBadge } from "../components/OnlineBadge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Spinner } from "@design-system";
import { useTour } from "../tour/useTour";
import { calendarSteps } from "../tour/steps/calendar";
import { Appointment, CALENDAR_GRID_STATUSES, listAppointments } from "../api/appointments";
import { layoutWithOverflow } from "../calendar/calendarAppointmentLayout";
import { femmeJson } from "../api/femmeClient";
import { translateApiError } from "../api/parseApiErrorMessage";
import { AppointmentDetailModal } from "../components/AppointmentDetailModal";
import { usePrefetchAppointmentNotices } from "../components/AppointmentNoticeLine";
import { AppointmentFormModal } from "../components/AppointmentFormModal";
import { CalendarBlocksBanner } from "../components/CalendarBlocksBanner";
import { TimeOffFormDialog } from "../components/TimeOffFormDialog";
import {
  createClosure,
  createTimeOff,
  fetchCalendarBlocks,
  type CalendarBlock,
  type TimeOffInput,
} from "../api/timeOff";
import { appliesToProfessional, blockSegmentPx, blocksInRange } from "../lib/calendarBlocks";
import { breakOnDay, isoWeekday, toMinutes, type DailyBreak } from "../lib/professionalBreak";
import { getDateLocale } from "../i18n/dateLocale";
import { findQueryMatch, matchesListQuery } from "../util/matchesListQuery";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { useMe } from "../hooks/useMe";
import { isPinSession } from "../auth/sharedDevice";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

// ── Calendar constants ────────────────────────────────────────────────────────
// Week grid hour range: one hour before the first turno of the week to one hour after the last one
// (08:00–18:00 when the week is empty), always within 07–21.
const DEFAULT_START = 8;
const DEFAULT_END = 18;
const MIN_HOUR = 7;
const MAX_HOUR = 21;
const PX_PER_HOUR = 64;
const PX_PER_HALF_HOUR = PX_PER_HOUR / 2;
/** Below this day-column width the week grid scrolls sideways instead of squeezing the cards. */
const MIN_DAY_COL_PX = 120;
/** More than this many turnos at once fold into ONE group card that opens the list of that hour. */
const MAX_SIDE_BY_SIDE = 2;
/** Every turno card has the same height (45 minutes of the scale); its duration shows on hover. */
const CARD_MINUTES = 45;
const CARD_H = (CARD_MINUTES / 60) * PX_PER_HOUR;
/** Approximate height of the hover detail box, to decide whether it opens below or above the card. */
const TIP_H = 132;

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

// ── Helpers ───────────────────────────────────────────────────────────────────
function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function formatDate(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

function formatLocalYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function appointmentTopPx(startAt: string, gridStart: number): number {
  const d = new Date(startAt);
  const hours = d.getHours() + d.getMinutes() / 60;
  return Math.max(0, (hours - gridStart) * PX_PER_HOUR);
}

const MORE_POP_W = 260;

/**
 * Where the group list opens, in screen coordinates: beside the group card (to its right, or to its left when
 * there is no room), aligned with the card's top and moved up just enough to fit; on a screen too narrow for
 * either side it goes under the card. It never needs the page to scroll.
 */
function popoverPlacement(
  rect: { left: number; right: number; top: number; bottom: number },
  members: number,
): { left: number; top: number } {
  const gap = 8;
  const margin = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const h = Math.min(vh - 2 * margin, 44 + members * 52);
  let left: number;
  let sideways = true;
  if (rect.right + gap + MORE_POP_W <= vw - margin) left = rect.right + gap;
  else if (rect.left - gap - MORE_POP_W >= margin) left = rect.left - gap - MORE_POP_W;
  else {
    left = Math.max(margin, Math.min(rect.left, vw - MORE_POP_W - margin));
    sideways = false;
  }
  const top = Math.max(margin, Math.min(sideways ? rect.top : rect.bottom + gap, vh - h - margin));
  return { left, top };
}

/** Exposed for the unit test of the placement rule. */
export const __testPopoverPlacement = popoverPlacement;

/** «TANIA NUÑEZ Z» → «Tania N.»; a client without a record uses `occasional`. */
function shortClientName(name: string | null | undefined, occasional: string): string {
  if (!name) return occasional;
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return occasional;
  const cap = (w: string) => w.charAt(0).toLocaleUpperCase() + w.slice(1).toLocaleLowerCase();
  return words.length > 1 ? `${cap(words[0])} ${words[1].charAt(0).toLocaleUpperCase()}.` : cap(words[0]);
}

function isSameDay(isoString: string, day: Date): boolean {
  const d = new Date(isoString);
  return (
    d.getFullYear() === day.getFullYear() &&
    d.getMonth() === day.getMonth() &&
    d.getDate() === day.getDate()
  );
}

// ── Professional color palette for calendar blocks ────────────────────────────
// Solid blocks in the four brand colors (teal, durazno, celeste, rosa), as in the brand's agenda
// mockups; the left border is a darker shade of the fill (dotted when the appointment is PENDING).
// Same values in light and dark mode: the pastels and the teal all hold their contrast on both.
const PROF_COLORS = [
  { bg: "rgb(var(--fb-teal))",    border: "#0A545B", color: "rgb(var(--fb-lino))"  },
  { bg: "rgb(var(--fb-durazno))", border: "#D9976F", color: "rgb(var(--fb-tinta))" },
  { bg: "rgb(var(--fb-celeste))", border: "#7FA3C0", color: "rgb(var(--fb-tinta))" },
  { bg: "rgb(var(--fb-rosa))",    border: "#D9708F", color: "rgb(var(--fb-tinta))" },
] as const;

type ProfColor = (typeof PROF_COLORS)[number];

function profColor(professionalId: number, professionals: Professional[]): ProfColor {
  const idx = professionals.findIndex((p) => p.id === professionalId);
  return PROF_COLORS[(idx === -1 ? 0 : idx) % PROF_COLORS.length];
}

// ── Status icons of the week grid ─────────────────────────────────────────────
type GlyphKind = "COMPLETED_CHARGED" | "COMPLETED" | "IN_PROGRESS" | "CONFIRMED" | "PENDING";

/** Round 18px icon: filled green ✓ charged, amber ✓ completed (not charged), ● in progress, green ✓ confirmed, dashed ◔ pending. */
function StatusGlyph({ kind, size = 18 }: { kind: GlyphKind; size?: number }) {
  const check = (
    <path d="M5 9.5l2.7 2.7L13 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  );
  if (kind === "COMPLETED_CHARGED") {
    return (
      <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" style={{ color: "rgb(var(--fb-on-primary))" }}>
        <circle cx="9" cy="9" r="9" fill="rgb(var(--fb-success))" />
        {check}
      </svg>
    );
  }
  if (kind === "COMPLETED") {
    return (
      <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" style={{ color: "rgb(var(--fb-warning))" }}>
        <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        {check}
      </svg>
    );
  }
  if (kind === "IN_PROGRESS") {
    return (
      <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="9" fill="rgb(var(--fb-primary))" />
        <circle cx="9" cy="9" r="3.2" fill="rgb(var(--fb-on-primary))" />
      </svg>
    );
  }
  if (kind === "CONFIRMED") {
    return (
      <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" style={{ color: "rgb(var(--fb-success))" }}>
        <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        {check}
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" style={{ color: "rgb(var(--fb-ink-3))" }}>
      <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.5" />
      <path d="M9 9V4.5A4.5 4.5 0 0 1 13.5 9Z" fill="currentColor" />
    </svg>
  );
}

/** The glyph a turno shows for its status, or null for a status the grid draws no icon for. */
function glyphKindOf(status: string, charged: boolean): GlyphKind | null {
  if (status === "COMPLETED") return charged ? "COMPLETED_CHARGED" : "COMPLETED";
  if (status === "IN_PROGRESS" || status === "CONFIRMED" || status === "PENDING") return status;
  return null;
}

/** Order of the status counts on a group card. */
const GROUP_COUNT_KINDS: GlyphKind[] = ["CONFIRMED", "PENDING", "IN_PROGRESS", "COMPLETED", "COMPLETED_CHARGED"];

function StatusIcon({
  status,
  charged,
  apptId,
  label,
  doneLabel,
  size = 18,
}: {
  status: string;
  charged: boolean;
  apptId: number;
  label: string;
  doneLabel: string;
  size?: number;
}) {
  if (status === "COMPLETED") {
    return (
      <span
        role="img"
        data-testid={`calendar-done-badge-${apptId}`}
        data-charged={charged ? "true" : "false"}
        aria-label={doneLabel}
        title={doneLabel}
        style={{ display: "inline-flex" }}
      >
        <StatusGlyph kind={charged ? "COMPLETED_CHARGED" : "COMPLETED"} size={size} />
      </span>
    );
  }
  if (status === "CONFIRMED") {
    return (
      <span role="img" data-testid={`confirmed-check-${apptId}`} aria-label={label} title={label} style={{ display: "inline-flex" }}>
        <StatusGlyph kind="CONFIRMED" size={size} />
      </span>
    );
  }
  if (status === "IN_PROGRESS" || status === "PENDING") {
    return (
      <span role="img" data-testid={`status-icon-${apptId}`} data-status={status} aria-label={label} title={label} style={{ display: "inline-flex" }}>
        <StatusGlyph kind={status} size={size} />
      </span>
    );
  }
  return null;
}

// ── Types ─────────────────────────────────────────────────────────────────────
type ProfSchedule = { dayOfWeek: number; startTime: string; endTime: string; active: boolean };
type Professional = {
  id: number;
  fullName: string;
  displayName?: string | null;
  active: boolean;
  schedules?: ProfSchedule[];
  // HU-79: her daily break (lunch…), shown as a hatched strip while she is the chosen professional
  dailyBreak?: DailyBreak | null;
};

// ── Main component ────────────────────────────────────────────────────────────
export default function CalendarPage() {
  const { t, i18n } = useTranslation();
  const locale = getDateLocale(i18n);
  const { me } = useMe();
  // HU-66: no guided tour on a shared device's PIN session (it keeps no per-user state).
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR") && !isPinSession();
  const tourRole =
    !guidedTourEnabled
      ? undefined
      : me?.role === "PROFESSIONAL"
        ? "PROFESSIONAL"
        : "ADMIN";
  useTour("calendar", calendarSteps, tourRole, guidedTourEnabled);

  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Agenda redesign: the day is the main view and the cursor is the day being looked at; the week is
  // the same agenda as a grid, one tap away (`?view=week` also opens it directly).
  const [cursor, setCursor] = useState<Date>(() => {
    const selectedDate = (location.state as { selectedDate?: string } | null)?.selectedDate;
    if (selectedDate) {
      const d = new Date(selectedDate + "T00:00:00");
      if (!isNaN(d.getTime())) return d;
    }
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  });
  const [view, setView] = useState<"day" | "week">(searchParams.get("view") === "week" ? "week" : "day");
  const weekStartMs = startOfWeek(cursor).getTime();
  const weekStart = useMemo(() => new Date(weekStartMs), [weekStartMs]);
  const [pendingOpenApptId, setPendingOpenApptId] = useState<number | null>(
    () => (location.state as { openAppointmentId?: number } | null)?.openAppointmentId ?? null,
  );
  const [selectedProfessionalId, setSelectedProfessionalId] = useState<number | null>(null);
  // Search by client or service: filters the day list and dims the non-matching blocks of the week.
  const [searchQuery, setSearchQuery] = useState("");
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  // RSV-01: absences and closures of the loaded week (the server trims what a professional may see).
  const [blocks, setBlocks] = useState<CalendarBlock[]>([]);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [blockSaved, setBlockSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  // Detail modal (shared with Inicio: AppointmentDetailModal owns its actions and sub-dialogs)
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);

  // New appointment modal (editing happens from the detail modal)
  const [formOpen, setFormOpen] = useState(false);
  const [formInitialDate, setFormInitialDate] = useState<string | undefined>(undefined);
  const [formInitialHour, setFormInitialHour] = useState<number | undefined>(undefined);

  // Week grid «+N» chip: the overlap group whose list is open.
  const [morePop, setMorePop] = useState<{
    dayKey: string;
    anchorId: number;
    /** The group card's position on the screen, to place the list beside it. */
    rect: { left: number; right: number; top: number; bottom: number };
  } | null>(null);
  useEffect(() => {
    if (!morePop) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.("[data-more-pop], [data-testid='calendar-more-chip']")) setMorePop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMorePop(null);
    };
    // The list is placed from the card's position on the screen, so it follows the card when the page moves
    // (and closes if the card leaves the screen).
    const follow = () => {
      const el = document.querySelector(`[data-testid='calendar-more-chip'][data-group='${morePop.dayKey}-${morePop.anchorId}']`);
      const r = el?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
        setMorePop(null);
        return;
      }
      setMorePop((cur) =>
        cur && (cur.rect.top !== r.top || cur.rect.left !== r.left)
          ? { ...cur, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } }
          : cur,
      );
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [morePop]);
  // Professional filter menu (inside the search field).
  const [profOpen, setProfOpen] = useState(false);
  const [profQuery, setProfQuery] = useState("");
  const profFilterRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!profOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!profFilterRef.current?.contains(e.target as Node)) setProfOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [profOpen]);
  const [hoveredApptId, setHoveredApptId] = useState<number | null>(null);
  const [dayGridHover, setDayGridHover] = useState<{
    colKey: (typeof DAY_KEYS)[number];
    slot: number;
  } | null>(null);
  // Mobile single-day view (AC-9)
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Load professionals and services once
  useEffect(() => {
    femmeJson<Professional[]>("/api/professionals")
      .then((profs) => {
        const active = withDisplayNames(profs).filter((p) => p.active);
        setProfessionals(active);
        if (me?.role === "PROFESSIONAL" && me.professionalId != null) {
          setSelectedProfessionalId(me.professionalId);
        }
      })
      .catch(() => {});
  }, [me?.role, me?.professionalId]);

  const fetchAppointments = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const from = weekStart.toISOString();
      const to = addDays(weekStart, 7).toISOString();
      const appts = await listAppointments(from, to, selectedProfessionalId);
      setAppointments(appts);
    } catch (err) {
      setPageError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setLoading(false);
    }
  }, [weekStart, selectedProfessionalId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchAppointments();
  }, [fetchAppointments]);

  // Absences and closures of the same week. Never blocks the agenda: without them it just shows none.
  const fetchBlocks = useCallback(async () => {
    try {
      setBlocks(await fetchCalendarBlocks(weekStart.toISOString(), addDays(weekStart, 7).toISOString()));
    } catch {
      setBlocks([]);
    }
  }, [weekStart]);

  useEffect(() => {
    void fetchBlocks();
  }, [fetchBlocks]);

  // Deep-link support: open a specific appointment's detail modal when navigated here
  // (e.g. from the Panel principal's today's-turnos list) once it's loaded for the week.
  useEffect(() => {
    if (pendingOpenApptId == null) return;
    const appt = appointments.find((a) => a.id === pendingOpenApptId);
    if (appt) {
      setDetailAppt(appt);
      setPendingOpenApptId(null);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [appointments, pendingOpenApptId, navigate, location.pathname]);

  // The same route navigated to AGAIN with a new target (e.g. «Ver en la agenda» from the assistant
  // while the agenda is already open): the state initializers above only run on mount, so follow
  // the new state here.
  const appliedLocationKey = useRef(location.key);
  useEffect(() => {
    if (appliedLocationKey.current === location.key) return;
    appliedLocationKey.current = location.key;
    const target = location.state as { selectedDate?: string; openAppointmentId?: number } | null;
    if (!target) return;
    if (target.selectedDate) {
      const d = new Date(target.selectedDate + "T00:00:00");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!isNaN(d.getTime())) setCursor(d);
    }
    if (target.openAppointmentId != null) {
      setPendingOpenApptId(target.openAppointmentId);
      // The week may already be loaded without an appointment created a moment ago (the assistant
      // just booked it): reload so the pending id can be found.
      fetchAppointments();
    }
  }, [location.key, location.state, fetchAppointments]);

  // ── Navigation ──────────────────────────────────────────────────────────────
  const activeView: "day" | "week" = isMobile ? "day" : view;
  const stepDays = activeView === "week" ? 7 : 1;
  const goPrev = () => setCursor((c) => addDays(c, -stepDays));
  const goNext = () => setCursor((c) => addDays(c, stepDays));
  const goToday = () => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    setCursor(now);
  };

  // ── Week days ───────────────────────────────────────────────────────────────
  const weekDays = DAY_KEYS.map((key, i) => ({
    key,
    label: t(`femme.calendar.days.${key}`),
    date: addDays(weekStart, i),
  }));

  const isToday = (date: Date) => {
    const now = new Date();
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  };

  // ── Appointment click → detail ──────────────────────────────────────────────
  // HU-102: the «Aviso al cliente» of a turno that shows a reminder is warmed up when the pointer reaches its
  // block (or a finger touches it), so the detail dialog usually has it by the time it opens.
  const prefetchNotices = usePrefetchAppointmentNotices();
  const warmUp = (appt: Appointment) => {
    if (appt.reminderSentAt) prefetchNotices(appt.id);
  };
  const openDetail = (appt: Appointment) => {
    setDetailAppt(appt);
  };

  // After the turno's ficha is created / assigned the list reloads: keep the open detail in sync.
  useEffect(() => {
    setDetailAppt((prev) => (prev ? (appointments.find((a) => a.id === prev.id) ?? prev) : prev));
  }, [appointments]);

  const closeDetail = () => setDetailAppt(null);

  /** The detail dialog changed the turno (status, edit, ficha): keep the grid and the dialog in sync. */
  const onDetailChanged = (updated?: Appointment, kind?: "status" | "edited") => {
    if (!updated) {
      void fetchAppointments();
      return;
    }
    setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setDetailAppt(updated);
    if (kind === "edited") {
      // Show the day of the turno that was just saved.
      const savedDay = new Date(updated.startAt);
      savedDay.setHours(0, 0, 0, 0);
      setCursor(savedDay);
    }
  };

  // ── New appointment ─────────────────────────────────────────────────────────
  const openNewForm = (date?: Date, hour?: number) => {
    setFormInitialDate(formatLocalYmd(date ?? cursor));
    setFormInitialHour(hour);
    setFormOpen(true);
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  const longDateLabel = (() => {
    const l = cursor.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
    return l.charAt(0).toUpperCase() + l.slice(1);
  })();
  const weekLabel = `${formatDate(weekStart, locale)} – ${formatDate(addDays(weekStart, 6), locale)}`;
  const rangeLabel = activeView === "week" ? weekLabel : longDateLabel;
  // Same appointments the grid shows (cancelled and no-shows are not listed).
  const fullDayList = appointments
    .filter((a) => isSameDay(a.startAt, cursor) && CALENDAR_GRID_STATUSES.includes(a.status))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const selectedProfessional = professionals.find((p) => p.id === selectedProfessionalId) ?? null;
  const searching = searchQuery.trim() !== "";
  /** The search looks at the client (or «Cliente ocasional») and the service of the turno. */
  const clientLabelOf = (a: Appointment) => a.clientName ?? t("femme.calendar.detail.occasionalClient");
  const matchesSearch = (a: Appointment) =>
    matchesListQuery(clientLabelOf(a), searchQuery) || matchesListQuery(a.serviceName, searchQuery);
  const dayList = searching ? fullDayList.filter(matchesSearch) : fullDayList;
  const weekAppts = appointments.filter((a) => CALENDAR_GRID_STATUSES.includes(a.status));
  const weekMatchCount = searching ? weekAppts.filter(matchesSearch).length : weekAppts.length;
  // Week grid: per-day layout (at most two turnos side by side) and hour range.
  const weekDayData = weekDays.map(({ date }) => {
    const appts = appointments
      .filter((a) => isSameDay(a.startAt, date))
      .filter((a) => CALENDAR_GRID_STATUSES.includes(a.status));
    // Cards all have the same height, so two turnos share the width when their cards would touch.
    const { layout, groups } = layoutWithOverflow(
      appts.map((a) => ({ ...a, durationMinutes: CARD_MINUTES })),
      MAX_SIDE_BY_SIDE,
    );
    const hidden = new Set<number>();
    for (const g of groups) for (const m of g.members) if (!layout.has(m.id)) hidden.add(m.id);
    return { appts: appts.filter((a) => !hidden.has(a.id)), total: appts.length, layout, groups };
  });
  let gridStart = DEFAULT_START;
  let gridEnd = DEFAULT_END;
  if (weekAppts.length > 0) {
    gridStart = MAX_HOUR;
    gridEnd = MIN_HOUR;
    for (const a of weekAppts) {
      const s = new Date(a.startAt);
      const startMin = s.getHours() * 60 + s.getMinutes();
      gridStart = Math.min(gridStart, Math.floor(startMin / 60) - 1);
      gridEnd = Math.max(gridEnd, Math.ceil((startMin + a.durationMinutes) / 60) + 1);
    }
  }
  gridStart = Math.max(MIN_HOUR, gridStart);
  gridEnd = Math.min(MAX_HOUR, Math.max(gridEnd, gridStart + 4));
  gridStart = Math.min(gridStart, gridEnd - 4);
  const totalHours = gridEnd - gridStart;
  const gridHeight = totalHours * PX_PER_HOUR;
  const slotsPerDay = totalHours * 2;
  const weekGridColumns = `52px repeat(${weekDays.length}, minmax(0, 1fr))`;
  const weekGridMinWidth = 52 + weekDays.length * MIN_DAY_COL_PX;
  /** The text with the part that matches the search highlighted. */
  const highlight = (text: string) => {
    const range = searching ? findQueryMatch(text, searchQuery) : null;
    if (!range) return text;
    return (
      <>
        {text.slice(0, range[0])}
        <mark className="rounded bg-warning-lt px-px text-inherit">{text.slice(range[0], range[1])}</mark>
        {text.slice(range[1])}
      </>
    );
  };
  const visibleDays = weekDays;
  const selectedProfessionalName =
    professionals.find((p) => p.id === selectedProfessionalId)?.fullName ?? null;

  // RSV-01: only the administrator (never on a shared device) creates blocks from the agenda.
  const canBlockTime = me?.role === "ADMIN" && !isPinSession();
  const dayStartMs = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()).getTime();
  const visibleFromMs = activeView === "week" ? weekStartMs : dayStartMs;
  const visibleToMs =
    activeView === "week"
      ? addDays(weekStart, 7).getTime()
      : new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1).getTime();
  // With a professional chosen, her absences and the closures; otherwise everything of the period.
  const visibleBlocks = blocksInRange(blocks, visibleFromMs, visibleToMs).filter(
    (b) => selectedProfessionalId == null || appliesToProfessional(b, selectedProfessionalId),
  );
  const professionalNames = new Map(professionals.map((p) => [p.id, p.fullName]));

  const STATUS_TEXT: Record<string, string> = {
    PENDING: "text-warning",
    CONFIRMED: "text-success",
    IN_PROGRESS: "text-primary",
    COMPLETED: "text-ink-3",
  };

  const navBtn =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-surface text-lg leading-none text-ink-2 hover:bg-primary-lt";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* ── Page topbar ── */}
      <div data-tour="calendar-header" className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-extrabold text-ink">{t("femme.calendar.title")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {canBlockTime ? (
            <Button
              data-tour="calendar-block-time"
              data-testid="calendar-block-time"
              type="button"
              variant="outline"
              className="min-h-11 sm:h-11 sm:min-h-11"
              onClick={() => setBlockDialogOpen(true)}
            >
              {t("femme.calendar.blocks.blockTime")}
            </Button>
          ) : null}
          <Button
            data-tour="calendar-new-appointment"
            type="button"
            variant="primary"
            className="min-h-11 sm:h-11 sm:min-h-11"
            onClick={() => openNewForm()}
          >
            {t("femme.calendar.newAppointment")}
          </Button>
        </div>
      </div>

      {blockSaved ? (
        <Alert variant="success" role="status" data-testid="calendar-block-saved">
          {t("femme.calendar.blocks.saved")}
        </Alert>
      ) : null}

      {/* Navigation + Day | Week */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-tour="calendar-week-nav" className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={goPrev}
            aria-label={activeView === "week" ? t("femme.calendar.prev") : t("femme.calendar.prevDay")}
            className={navBtn}
          >
            ‹
          </button>
          <Button
            data-tour="calendar-today"
            type="button"
            variant="outline"
            className="min-h-11 sm:h-11 sm:min-h-11"
            onClick={goToday}
          >
            {t("femme.calendar.today")}
          </Button>
          <button
            type="button"
            onClick={goNext}
            aria-label={activeView === "week" ? t("femme.calendar.next") : t("femme.calendar.nextDay")}
            className={navBtn}
          >
            ›
          </button>
          <span className="min-w-0 truncate font-heading text-lg font-extrabold text-ink" data-testid="calendar-range-label">
            {rangeLabel}
          </span>
        </div>
        {!isMobile && (
          <div
            role="tablist"
            aria-label={t("femme.calendar.views.label")}
            data-tour="calendar-views"
            className="grid min-w-[200px] grid-cols-2 gap-1 rounded-2xl bg-primary-lt p-1"
          >
            {(["day", "week"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                data-testid={`calendar-view-${v}`}
                onClick={() => setView(v)}
                className={`min-h-10 rounded-xl text-sm font-bold ${
                  view === v ? "bg-surface text-primary shadow" : "text-ink-2"
                }`}
              >
                {t(`femme.calendar.views.${v}`)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Search field and professional filter: two controls of the same height (the filter is a button of its
          own, next to the field). The professional role can browse every agenda but only modify her own. */}
      <div className="flex w-full max-w-2xl items-center gap-2">
        <div
          data-tour="calendar-search"
          className="relative flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border-[1.5px] border-line bg-bg pl-4 pr-2 focus-within:border-primary focus-within:bg-surface"
        >
          <label htmlFor="calendar-search" className="sr-only">
            {t("femme.calendar.search.label")}
          </label>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
            className="pointer-events-none shrink-0 text-ink-3"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            id="calendar-search"
            data-testid="calendar-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("femme.calendar.search.placeholder")}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <button
              type="button"
              data-testid="calendar-search-clear"
              aria-label={t("femme.calendar.search.clear")}
              onClick={() => setSearchQuery("")}
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-lg text-ink-3 hover:bg-primary-lt"
            >
              ×
            </button>
          )}
        </div>
        <div data-tour="calendar-prof-filter" className="relative shrink-0" ref={profFilterRef}>
          <div
            className={`relative flex h-12 items-center rounded-full border-[1.5px] ${
              selectedProfessional || profOpen ? "border-primary text-primary" : "border-line text-ink"
            } ${selectedProfessional ? "bg-primary-lt" : "bg-surface"}`}
          >
            <button
              type="button"
              data-testid="calendar-prof-trigger"
              aria-haspopup="listbox"
              aria-expanded={profOpen}
              aria-label={
                selectedProfessional
                  ? `${t("femme.calendar.profTrigger")}: ${selectedProfessional.fullName}`
                  : t("femme.calendar.profTrigger")
              }
              onClick={() => {
                setProfOpen((o) => !o);
                setProfQuery("");
              }}
              className={`relative inline-flex h-full min-w-12 items-center justify-center gap-2 rounded-full text-sm font-bold hover:bg-primary-lt/60 sm:pl-3.5 ${
                selectedProfessional ? "sm:pr-1" : "sm:pr-4"
              }`}
            >
              {selectedProfessional ? (
                <span
                  aria-hidden
                  className="hidden h-4 w-1 rounded-sm sm:inline-block"
                  style={{ background: profColor(selectedProfessional.id, professionals).border }}
                />
              ) : null}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={selectedProfessional ? "sm:hidden" : ""}>
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.3c2 .8 3.5 2.7 3.5 5.7" />
              </svg>
              {selectedProfessional ? (
                <>
                  <span data-testid="calendar-prof-pill" className="hidden max-w-40 truncate sm:inline">
                    {selectedProfessional.fullName}
                  </span>
                  {/* On a phone the button is only the icon; this dot says a filter is on. */}
                  <span aria-hidden className="absolute right-2 top-2 size-2.5 rounded-full border-2 border-bg bg-primary sm:hidden" />
                </>
              ) : (
                <>
                  <span className="hidden sm:inline">{t("femme.calendar.profTrigger")}</span>
                  <span aria-hidden className="hidden text-[10px] text-ink-3 sm:inline">
                    ▾
                  </span>
                </>
              )}
            </button>
            {selectedProfessional && (
              <button
                type="button"
                data-testid="calendar-prof-pill-clear"
                aria-label={t("femme.calendar.profClear", { name: selectedProfessional.fullName })}
                onClick={() => setSelectedProfessionalId(null)}
                className="mr-2 hidden size-7 items-center justify-center rounded-full bg-surface text-base leading-none text-ink-2 hover:bg-primary-lt sm:flex"
              >
                ×
              </button>
            )}
          </div>
            {profOpen && (
              <div
                data-testid="calendar-prof-panel"
                role="group"
                aria-label={t("femme.calendar.filterByProfessional")}
                className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-32px)] rounded-xl border border-line bg-surface p-2 shadow-xl"
              >
                <input
                  data-testid="calendar-prof-search"
                  type="search"
                  value={profQuery}
                  onChange={(e) => setProfQuery(e.target.value)}
                  placeholder={t("femme.calendar.profSearch")}
                  aria-label={t("femme.calendar.profSearch")}
                  autoComplete="off"
                  autoFocus
                  className="mb-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-ink placeholder:text-ink-3 focus:border-primary focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                <div className="max-h-72 overflow-y-auto">
                  {profQuery.trim() === "" && (
                    <button
                      type="button"
                      aria-pressed={selectedProfessionalId === null}
                      data-testid="calendar-prof-chip-all"
                      onClick={() => {
                        setSelectedProfessionalId(null);
                        setProfOpen(false);
                      }}
                      className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm font-semibold hover:bg-primary-lt ${
                        selectedProfessionalId === null ? "bg-primary-lt text-primary" : "text-ink"
                      }`}
                    >
                      <span aria-hidden className="h-[18px] w-1 rounded-sm bg-ink-3" />
                      {t("femme.calendar.allProfessionals")}
                    </button>
                  )}
                  {professionals
                    .filter((p) => matchesListQuery(p.fullName, profQuery))
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={selectedProfessionalId === p.id}
                        data-testid={`calendar-prof-chip-${p.id}`}
                        onClick={() => {
                          setSelectedProfessionalId(p.id);
                          setProfOpen(false);
                        }}
                        className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm font-semibold hover:bg-primary-lt ${
                          selectedProfessionalId === p.id ? "bg-primary-lt text-primary" : "text-ink"
                        }`}
                      >
                        <span aria-hidden className="h-[18px] w-1 rounded-sm" style={{ background: profColor(p.id, professionals).border }} />
                        <span className="min-w-0 truncate">{p.fullName}</span>
                      </button>
                    ))}
                  {profQuery.trim() !== "" && professionals.every((p) => !matchesListQuery(p.fullName, profQuery)) && (
                    <p className="px-2 py-3 text-sm text-ink-3">{t("femme.calendar.profNone")}</p>
                  )}
                </div>
              </div>
            )}
        </div>
      </div>

      {/* Week strip: jump between the days of the week, with how busy each one is */}
      {activeView === "day" && (
        <div className="grid grid-cols-7 gap-1.5" data-testid="calendar-week-strip">
          {weekDays.map(({ key, label, date }) => {
            const n = appointments.filter(
              (a) => isSameDay(a.startAt, date) && CALENDAR_GRID_STATUSES.includes(a.status),
            ).length;
            const selected = formatLocalYmd(cursor) === formatLocalYmd(date);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                data-testid={`calendar-strip-${key}`}
                onClick={() => setCursor(new Date(date.getFullYear(), date.getMonth(), date.getDate()))}
                className={`flex min-h-16 flex-col items-center gap-0.5 rounded-2xl border px-0.5 py-2 ${
                  selected ? "border-primary bg-primary text-primary-fg" : "border-line bg-surface text-ink"
                }`}
              >
                <small className={`text-[11px] font-bold uppercase tracking-wider ${selected ? "opacity-85" : "text-ink-3"}`}>
                  {label}
                </small>
                <b className="font-heading text-lg tabular-nums">{date.getDate()}</b>
                {isToday(date) && (
                  <span aria-hidden className={`h-[3px] w-4 rounded ${selected ? "bg-primary-fg" : "bg-primary"}`} />
                )}
                <i className={`text-[11px] not-italic ${selected ? "opacity-85" : "text-ink-3"}`}>
                  {n > 0 ? t("femme.calendar.count", { count: n }) : t("femme.calendar.free")}
                </i>
              </button>
            );
          })}
        </div>
      )}

      {/* How many turnos match the search */}
      {searching && !loading && (
        <p data-testid="calendar-search-count" aria-live="polite" className="text-sm tabular-nums text-ink-3">
          {activeView === "week"
            ? t("femme.calendar.search.countWeek", { shown: weekMatchCount, total: weekAppts.length })
            : t("femme.calendar.search.countDay", { shown: dayList.length, total: fullDayList.length })}
        </p>
      )}

      {/* Errors */}
      {pageError && (
        <Alert variant="destructive">
          <p>{pageError}</p>
        </Alert>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
          <Spinner size="lg" />
        </div>
      )}

      {!loading ? <CalendarBlocksBanner blocks={visibleBlocks} professionalNames={professionalNames} /> : null}

      {/* ── Day list ── */}
      {!loading && activeView === "day" && (
        <section
          data-tour="calendar-grid"
          className="rounded-card border border-line bg-surface shadow-sm"
          data-testid="calendar-day-list"
        >
          {dayList.length === 0 && searching && fullDayList.length > 0 ? (
            <div
              data-testid="calendar-search-empty"
              className="flex flex-col items-center gap-1 px-5 py-8 text-center text-ink-3"
            >
              <p className="font-heading text-base font-extrabold text-ink">
                {t("femme.calendar.search.noMatchesTitle")}
              </p>
              <p>{t("femme.calendar.search.noMatchesBody", { term: searchQuery.trim() })}</p>
              <Button type="button" variant="outline" className="mt-2 min-h-11" onClick={() => setSearchQuery("")}>
                {t("femme.calendar.search.reset")}
              </Button>
            </div>
          ) : dayList.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-8 text-center text-ink-3">
              <p>
                {selectedProfessionalName
                  ? t("femme.calendar.emptyDayFor", { name: selectedProfessionalName })
                  : t("femme.calendar.emptyDay")}
              </p>
              <Button type="button" variant="primary" className="min-h-11" onClick={() => openNewForm()}>
                {t("femme.calendar.newAppointment")}
              </Button>
            </div>
          ) : (
            <ul className="flex flex-col px-2 py-1">
              {dayList.map((appt) => {
                const start = new Date(appt.startAt);
                const time = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
                const clientLabel = appt.clientName ?? t("femme.calendar.detail.occasionalClient");
                return (
                  <li key={appt.id} className="border-t border-line first:border-t-0">
                    <button
                      type="button"
                      data-testid={`calendar-appt-${appt.id}`}
                      onPointerEnter={() => warmUp(appt)}
                      onPointerDown={() => warmUp(appt)}
                      onClick={() => openDetail(appt)}
                      aria-label={`${clientLabel} – ${appt.serviceName}${appt.clientBirthdayOnDay ? ` – ${t("femme.calendar.clientBirthday")}` : ""}`}
                      className={`grid w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-2 py-3 text-left hover:bg-bg ${
                        appt.status === "COMPLETED" ? "opacity-80" : ""
                      }`}
                    >
                      <span className="col-start-1 row-span-2 row-start-1 font-heading text-[17px] font-extrabold tabular-nums text-ink">
                        {time}
                      </span>
                      <span className="col-start-2 row-start-1 min-w-0 self-end break-words font-semibold text-ink">
                        {highlight(clientLabel)}
                        {appt.status === "IN_PROGRESS" && (
                          <span className="ml-1.5 whitespace-nowrap text-[11px] font-extrabold uppercase tracking-wider text-primary">
                            · {t("femme.calendar.now")}
                          </span>
                        )}
                        {appt.source === "ONLINE" && <OnlineBadge appointmentId={appt.id} />}
                        {appt.clientBirthdayOnDay && (
                          <span
                            data-testid={`birthday-badge-${appt.id}`}
                            role="img"
                            aria-label={t("femme.calendar.clientBirthday")}
                            title={t("femme.calendar.clientBirthday")}
                            className="ml-1.5 whitespace-nowrap text-[11px] font-extrabold uppercase tracking-wider text-primary"
                          >
                            🎂
                          </span>
                        )}
                        {appt.status === "COMPLETED" && (
                          <span
                            data-testid={`calendar-done-badge-${appt.id}`}
                            data-charged={appt.invoiceId != null ? "true" : "false"}
                            className={`ml-1.5 whitespace-nowrap rounded-full px-2 py-px text-[11px] font-extrabold ${
                              appt.invoiceId != null
                                ? "bg-success-lt text-success"
                                : "border border-line bg-page text-ink-2"
                            }`}
                          >
                            ✓ {t(appt.invoiceId != null ? "femme.calendar.badge.charged" : "femme.calendar.badge.completed")}
                          </span>
                        )}
                      </span>
                      <span className="col-start-2 row-start-2 min-w-0 self-start break-words text-sm text-ink-3">
                        {appt.status !== "COMPLETED" && (
                          <span className={`font-semibold ${STATUS_TEXT[appt.status] ?? "text-ink-3"}`}>
                            {t(`femme.calendar.status.${appt.status}`)}
                          </span>
                        )}
                        {appt.status === "CONFIRMED" && (
                          <span aria-hidden data-testid={`confirmed-check-${appt.id}`} className="ml-1 text-success">
                            ✓
                          </span>
                        )}
                        {appt.reminderSentAt && (
                          <span
                            data-testid={`reminder-sent-badge-${appt.id}`}
                            title={t("femme.calendar.detail.reminderSent")}
                            className="ml-1"
                          >
                            ·{" "}
                            <span aria-hidden>🔔</span>
                          </span>
                        )}{" "}
                        {appt.status !== "COMPLETED" ? "· " : ""}
                        {highlight(appt.serviceName)} · {appt.professionalName}
                      </span>
                      <span aria-hidden className="col-start-3 row-span-2 row-start-1 text-xl text-ink-3">
                        ›
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* ── Calendar grid (week) ── */}
      {!loading && activeView === "week" && (
        <div data-tour="calendar-grid">
          <div
            style={{
              background: "var(--color-white)",
              borderRadius: "var(--radius-xl)",
              border: "var(--border-default)",
              overflow: "hidden",
            }}
          >
            <div style={{ overflowX: "auto" }}>
              <div style={{ minWidth: weekGridMinWidth }}>
                {/* Day header row */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: weekGridColumns,
                    borderBottom: "var(--border-default)",
                  }}
                >
                  <div
                    style={{
                      borderRight: "var(--border-default)",
                      background: "var(--color-stone)",
                    }}
                  />
                  {visibleDays.map(({ key, label, date }, dayIdx) => {
                    const today = isToday(date);
                    const count = weekDayData[dayIdx].total;
                    return (
                      <div
                        key={key}
                        data-testid={`calendar-day-head-${key}`}
                        style={{
                          padding: "8px 6px",
                          textAlign: "center",
                          fontSize: 11,
                          color: "var(--color-ink-3)",
                          background: "var(--color-stone)",
                          borderRight: dayIdx < visibleDays.length - 1 ? "var(--border-default)" : "none",
                        }}
                      >
                        <div
                          style={{
                            textTransform: "uppercase",
                            fontSize: 9,
                            letterSpacing: "0.06em",
                            marginBottom: 4,
                          }}
                        >
                          {label}
                        </div>
                        <div
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: "50%",
                            background: today ? "var(--color-rose)" : "transparent",
                            color: today ? "var(--color-on-primary)" : "var(--color-ink)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontWeight: today ? 500 : 400,
                            fontSize: 12,
                            lineHeight: 1,
                          }}
                        >
                          {date.getDate()}
                        </div>
                        <div style={{ fontSize: 10, marginTop: 2 }}>
                          {count > 0 ? t("femme.calendar.count", { count }) : t("femme.calendar.free")}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Scrollable time grid */}
                <div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: weekGridColumns,
                      height: gridHeight,
                    }}
                  >
                    {/* Hour labels */}
                    <div style={{ position: "relative", borderRight: "var(--border-default)" }}>
                      {Array.from({ length: totalHours }).map((_, i) => {
                        const hour = gridStart + i;
                        return (
                          <div
                            key={hour}
                            style={{
                              position: "absolute",
                              top: i * PX_PER_HOUR,
                              right: 10,
                              transform: "translateY(-50%)",
                              fontSize: 11,
                              color: "var(--color-ink-3)",
                              textAlign: "right",
                              paddingTop: 8,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {String(hour).padStart(2, "0")}:00
                          </div>
                        );
                      })}
                    </div>

                    {/* Day columns */}
                    {visibleDays.map(({ key, date }, dayIdx) => {
                      const { appts: dayAppts, layout: overlapLayout, groups: overflowGroups } = weekDayData[dayIdx];
                      const today = isToday(date);
                      return (
                        <div
                          key={key}
                          data-testid={`calendar-day-col-${key}`}
                          data-today={today ? "true" : undefined}
                          onMouseMove={(e) => {
                            const col = e.currentTarget as HTMLDivElement;
                            const relY = e.clientY - col.getBoundingClientRect().top;
                            const slot = Math.min(
                              slotsPerDay - 1,
                              Math.max(0, Math.floor(relY / PX_PER_HALF_HOUR)),
                            );
                            setDayGridHover({ colKey: key, slot });
                          }}
                          onMouseLeave={() => {
                            setDayGridHover((h) => (h?.colKey === key ? null : h));
                          }}
                          style={{
                            position: "relative",
                            height: gridHeight,
                            borderLeft: "var(--border-default)",
                            background: today ? "var(--color-rose-lt)" : undefined,
                            overflow: "visible",
                            // The hover box and the «+N» list float over the next columns.
                            zIndex: dayAppts.some((a) => a.id === hoveredApptId) || morePop?.dayKey === key ? 50 : 0,
                          }}
                        >
                          {/* Hour lines */}
                          {Array.from({ length: totalHours }).map((_, i) => (
                            <div
                              key={i}
                              style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                top: i * PX_PER_HOUR,
                                borderTop: "var(--border-default)",
                              }}
                            />
                          ))}
                          {/* Half-hour dashed lines */}
                          {Array.from({ length: totalHours }).map((_, i) => (
                            <div
                              key={`h${i}`}
                              style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                top: i * PX_PER_HOUR + PX_PER_HOUR / 2,
                                borderTop: "0.5px dashed var(--color-stone-md)",
                              }}
                            />
                          ))}

                          {/* RSV-01: shaded absences and closures (the click-to-create overlay stays on top: staff may still book here) */}
                          {blocks
                            .filter(
                              (b) =>
                                b.kind === "CLOSURE" ||
                                (selectedProfessionalId != null && appliesToProfessional(b, selectedProfessionalId)),
                            )
                            .map((b) => {
                              const seg = blockSegmentPx(b, date, gridStart, gridEnd, PX_PER_HOUR);
                              if (!seg) return null;
                              const who =
                                b.kind === "CLOSURE"
                                  ? t("femme.calendar.blocks.wholeSalon")
                                  : (b.professionalId != null ? professionalNames.get(b.professionalId) : null) ?? "";
                              const what = b.kind !== "CLOSURE" && b.reason
                                ? t(`femme.timeOff.reason.${b.reason}`)
                                : t("femme.calendar.blocks.unavailable");
                              return (
                                <div
                                  key={`${b.kind}-${b.id}`}
                                  data-testid={`calendar-block-shade-${b.kind === "CLOSURE" ? "closure" : "absence"}-${b.id}-${key}`}
                                  title={`${who} · ${what}`.replace(/^ · /, "")}
                                  style={{
                                    position: "absolute",
                                    left: 0,
                                    right: 0,
                                    top: seg.top,
                                    height: seg.height,
                                    background:
                                      "repeating-linear-gradient(135deg, var(--color-stone-md) 0 6px, transparent 6px 12px)",
                                    opacity: 0.55,
                                    zIndex: 0,
                                    pointerEvents: "none",
                                    overflow: "hidden",
                                  }}
                                  aria-hidden
                                >
                                  <span className="block truncate px-1 text-[10px] font-bold text-ink-2">
                                    {`${who} · ${what}`.replace(/^ · /, "")}
                                  </span>
                                </div>
                              );
                            })}

                          {/* HU-79: the chosen professional's daily break (lunch…) as a hatched strip */}
                          {(() => {
                            const dailyBreak = breakOnDay(selectedProfessional?.dailyBreak, isoWeekday(date));
                            if (!dailyBreak) return null;
                            const from = Math.max(toMinutes(dailyBreak.startTime) / 60, gridStart);
                            const to = Math.min(toMinutes(dailyBreak.endTime) / 60, gridEnd);
                            if (to <= from) return null;
                            const name = dailyBreak.label || t("femme.professionals.dailyBreak.defaultName");
                            return (
                              <div
                                data-testid={`calendar-break-${key}`}
                                title={name}
                                style={{
                                  position: "absolute",
                                  left: 0,
                                  right: 0,
                                  top: (from - gridStart) * PX_PER_HOUR,
                                  height: (to - from) * PX_PER_HOUR,
                                  background:
                                    "repeating-linear-gradient(135deg, var(--color-stone-md) 0 6px, transparent 6px 12px)",
                                  opacity: 0.55,
                                  zIndex: 0,
                                  pointerEvents: "none",
                                  overflow: "hidden",
                                }}
                                aria-hidden
                              >
                                <span className="block truncate px-1 text-[10px] font-bold text-ink-2">{name}</span>
                              </div>
                            );
                          })()}

                          {dayGridHover?.colKey === key ? (
                            <div
                              data-testid="calendar-hover-slot"
                              style={{
                                position: "absolute",
                                left: 0,
                                right: 0,
                                top: dayGridHover.slot * PX_PER_HALF_HOUR,
                                height: PX_PER_HALF_HOUR,
                                background: "var(--color-rose-lt)",
                                zIndex: 1,
                                pointerEvents: "none",
                              }}
                              aria-hidden
                            />
                          ) : null}
                          {/* Click-to-create overlay */}
                          <button
                            type="button"
                            style={{
                              position: "absolute",
                              inset: 0,
                              width: "100%",
                              zIndex: 0,
                              background: "transparent",
                              border: "none",
                              cursor: "pointer",
                            }}
                            onClick={(e) => {
                              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              const relY = e.clientY - rect.top;
                              const hour = Math.floor(relY / PX_PER_HOUR) + gridStart;
                              openNewForm(date, hour);
                            }}
                            aria-label={t("femme.calendar.newAppointment")}
                          />

                          {/* Appointment blocks: clean cards, the professional's colour is the left stripe */}
                          {dayAppts.map((appt) => {
                            const top = appointmentTopPx(appt.startAt, gridStart);
                            const pc = profColor(appt.professionalId, professionals);
                            const slot = overlapLayout.get(appt.id) ?? { col: 0, slotCount: 1 };
                            const { col, slotCount } = slot;
                            const leftPct = (col / slotCount) * 100;
                            const widthPct = 100 / slotCount;
                            const hovered = hoveredApptId === appt.id;
                            const done = appt.status === "COMPLETED";
                            const charged = done && appt.invoiceId != null;
                            const dimmed = searching && !matchesSearch(appt);
                            const start = new Date(appt.startAt);
                            const timeLabel = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
                            const clientLabel = clientLabelOf(appt);
                            const shortName = shortClientName(appt.clientName, t("femme.calendar.occasionalShort"));
                            // Half-width cards put the name on its own line so it is never squeezed out by the icons.
                            const narrow = slotCount > 1;
                            const statusEl = (size: number) => (
                              <StatusIcon
                                status={appt.status}
                                charged={charged}
                                apptId={appt.id}
                                label={t(`femme.calendar.status.${appt.status}`)}
                                doneLabel={t(charged ? "femme.calendar.badge.charged" : "femme.calendar.badge.completed")}
                                size={size}
                              />
                            );
                            const nameEl = (
                              <b
                                data-testid={`calendar-appt-name-${appt.id}`}
                                style={{
                                  display: "block",
                                  flex: 1,
                                  minWidth: 0,
                                  fontWeight: 700,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {highlight(shortName)}
                              </b>
                            );
                            return (
                              <button
                                key={appt.id}
                                type="button"
                                data-testid={`calendar-appt-${appt.id}`}
                                data-done={done ? (charged ? "charged" : "completed") : undefined}
                                data-dimmed={dimmed ? "true" : undefined}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDetail(appt);
                                }}
                                onPointerEnter={() => warmUp(appt)}
                                onPointerDown={() => warmUp(appt)}
                                onMouseEnter={() => setHoveredApptId(appt.id)}
                                onMouseLeave={() => setHoveredApptId(null)}
                                onFocus={() => {
                                  setHoveredApptId(appt.id);
                                  warmUp(appt);
                                }}
                                onBlur={() => setHoveredApptId(null)}
                                style={{
                                  position: "absolute",
                                  left: `${leftPct}%`,
                                  width: `calc(${widthPct}% - 4px)`,
                                  marginLeft: 2,
                                  top,
                                  height: CARD_H,
                                  zIndex: hovered ? 40 : 10,
                                  opacity: dimmed && !hovered ? 0.3 : 1,
                                  transition: "opacity 0.15s",
                                  borderRadius: "var(--radius-md)",
                                  padding: "3px 5px 3px 6px",
                                  fontSize: 12,
                                  lineHeight: 1.2,
                                  cursor: "pointer",
                                  background: "rgb(var(--fb-surface))",
                                  border: "1px solid rgb(var(--fb-border))",
                                  borderLeft: `4px solid ${pc.border}`,
                                  color: "rgb(var(--fb-ink))",
                                  textAlign: "left",
                                  overflow: "hidden",
                                }}
                                aria-label={`${clientLabel} – ${appt.serviceName}${appt.clientBirthdayOnDay ? ` – ${t("femme.calendar.clientBirthday")}` : ""}`}
                              >
                                {/* HU-145: a narrow card (two side by side) leads with the status and the time, so the status is never
                                    the part that gets cut. The bell and the birthday live in the hover detail and in the turno panel. */}
                                {narrow && (
                                  <span style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                                    {statusEl(18)}
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: "rgb(var(--fb-ink-2))", flex: "none" }}>
                                      {timeLabel}
                                    </span>
                                  </span>
                                )}
                                {!narrow && (
                                <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, justifyContent: "space-between" }}>
                                  {/* HU-148: every card leads with the status, then the time (same place as the narrow cards). */}
                                  <span style={{ display: "flex", alignItems: "center", gap: 4, flex: "none" }}>
                                    {statusEl(18)}
                                    <span style={{ fontSize: 10.5, fontWeight: 600, color: "rgb(var(--fb-ink-2))" }}>{timeLabel}</span>
                                  </span>
                                  {nameEl}
                                  <span style={{ display: "flex", alignItems: "center", gap: 3, flex: "none" }}>
                                    {appt.clientBirthdayOnDay && (
                                      <span
                                        role="img"
                                        data-testid={`birthday-badge-${appt.id}`}
                                        aria-label={t("femme.calendar.clientBirthday")}
                                        title={t("femme.calendar.clientBirthday")}
                                        style={{ fontSize: 11, lineHeight: "12px" }}
                                      >
                                        🎂
                                      </span>
                                    )}
                                    {appt.reminderSentAt && (
                                      <span
                                        data-testid={`reminder-sent-badge-${appt.id}`}
                                        title={t("femme.calendar.detail.reminderSent")}
                                        style={{
                                          width: 12,
                                          height: 12,
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "center",
                                          opacity: 0.85,
                                        }}
                                      >
                                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                          <path
                                            d="M8 1.5c-.6 0-1 .45-1 1v.55C4.9 3.5 3.5 5.35 3.5 7.5v2.5L2 12h12l-1.5-2V7.5c0-2.15-1.4-4-3.5-4.45V2.5c0-.55-.45-1-1-1Z"
                                            stroke="currentColor"
                                            strokeWidth="1.1"
                                            strokeLinejoin="round"
                                          />
                                          <path d="M6.5 13a1.5 1.5 0 0 0 3 0" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
                                        </svg>
                                      </span>
                                    )}
                                  </span>
                                </span>
                                )}
                                {narrow && (
                                  <span style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                                    {nameEl}
                                    {appt.source === "ONLINE" && <OnlineBadge appointmentId={appt.id} compact />}
                                  </span>
                                )}
                                {!narrow && (
                                  <span style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 2, minWidth: 0 }}>
                                    {appt.source === "ONLINE" && (
                                      <span style={{ display: "inline-flex", flex: "none" }}>
                                        <OnlineBadge appointmentId={appt.id} flush />
                                      </span>
                                    )}
                                    <span
                                      style={{
                                        display: "block",
                                        minWidth: 0,
                                        fontSize: 11,
                                        color: "rgb(var(--fb-ink-3))",
                                        whiteSpace: "nowrap",
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                      }}
                                    >
                                      {highlight(appt.serviceName)}
                                    </span>
                                  </span>
                                )}
                              </button>
                            );
                          })}

                          {/* Full detail of the hovered turno: a floating box, the card never changes size */}
                          {(() => {
                            const hv = dayAppts.find((a) => a.id === hoveredApptId);
                            if (!hv || morePop) return null;
                            const slot = overlapLayout.get(hv.id) ?? { col: 0, slotCount: 1 };
                            const cardTop = appointmentTopPx(hv.startAt, gridStart);
                            const above = cardTop + CARD_H + TIP_H > gridHeight && cardTop - TIP_H - 4 >= 0;
                            const hvStart = new Date(hv.startAt);
                            const hvEnd = new Date(hvStart.getTime() + hv.durationMinutes * 60_000);
                            const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
                            const hvCharged = hv.status === "COMPLETED" && hv.invoiceId != null;
                            return (
                              <div
                                role="tooltip"
                                data-testid={`calendar-appt-tip-${hv.id}`}
                                style={{
                                  position: "absolute",
                                  top: above ? cardTop - TIP_H - 4 : cardTop + CARD_H + 4,
                                  ...(dayIdx < 4
                                    ? { left: `calc(${(slot.col / slot.slotCount) * 100}% + 2px)` }
                                    : { right: 2 }),
                                  width: 232,
                                  maxWidth: "calc(100vw - 32px)",
                                  minHeight: TIP_H - 40,
                                  zIndex: 60,
                                  pointerEvents: "none",
                                  background: "rgb(var(--fb-surface))",
                                  border: "1px solid rgb(var(--fb-border))",
                                  borderRadius: "var(--radius-lg)",
                                  boxShadow: "0 12px 30px rgba(0, 0, 0, 0.28)",
                                  padding: "9px 11px",
                                  fontSize: 12,
                                  color: "rgb(var(--fb-ink-2))",
                                }}
                              >
                                <b style={{ display: "block", fontSize: 13, color: "rgb(var(--fb-ink))", wordBreak: "break-word" }}>
                                  {clientLabelOf(hv)}
                                </b>
                                <div style={{ marginTop: 2, wordBreak: "break-word" }}>
                                  {hv.serviceName} · {hv.professionalName}
                                </div>
                                <div style={{ marginTop: 2 }}>
                                  {hm(hvStart)} – {hm(hvEnd)} ({t("femme.calendar.minutes", { count: hv.durationMinutes })})
                                </div>
                                <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 6, fontWeight: 700, color: "rgb(var(--fb-ink))" }}>
                                  <StatusGlyph
                                    kind={
                                      hv.status === "COMPLETED"
                                        ? hvCharged
                                          ? "COMPLETED_CHARGED"
                                          : "COMPLETED"
                                        : hv.status === "IN_PROGRESS"
                                          ? "IN_PROGRESS"
                                          : hv.status === "CONFIRMED"
                                            ? "CONFIRMED"
                                            : "PENDING"
                                    }
                                  />
                                  {hv.status === "COMPLETED"
                                    ? t(hvCharged ? "femme.calendar.badge.charged" : "femme.calendar.badge.completed")
                                    : t(`femme.calendar.status.${hv.status}`)}
                                </div>
                                {hv.clientBirthdayOnDay && <div style={{ marginTop: 4 }}>🎂 {t("femme.calendar.clientBirthday")}</div>}
                                {hv.reminderSentAt && <div style={{ marginTop: 2 }}>🔔 {t("femme.calendar.detail.reminderSent")}</div>}
                              </div>
                            );
                          })()}

                          {/* Crowded hour (more than two at once): ONE stacked card; the whole card opens the list */}
                          {overflowGroups.map((g) => {
                            const cardTop = appointmentTopPx(g.members[0].startAt, gridStart);
                            const first = new Date(g.members[0].startAt);
                            const timeLabel = `${String(first.getHours()).padStart(2, "0")}:${String(first.getMinutes()).padStart(2, "0")}`;
                            const open = morePop?.dayKey === key && morePop.anchorId === g.anchorId;
                            const groupDimmed = searching && !g.members.some(matchesSearch);
                            // HU-145: how many of the group are in each status, and one stripe segment per professional.
                            const counts = new Map<GlyphKind, number>();
                            for (const m of g.members) {
                              const k = glyphKindOf(m.status, m.status === "COMPLETED" && m.invoiceId != null);
                              if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
                            }
                            const profIds = [...new Set(g.members.map((m) => m.professionalId))];
                            const stripeBg =
                              profIds.length === 1
                                ? profColor(profIds[0], professionals).border
                                : `linear-gradient(to bottom, ${profIds
                                    .map((id, i) => `${profColor(id, professionals).border} ${(i * 100) / profIds.length}% ${((i + 1) * 100) / profIds.length}%`)
                                    .join(", ")})`;
                            const countLabel = (k: GlyphKind) =>
                              k === "COMPLETED_CHARGED"
                                ? t("femme.calendar.badge.charged")
                                : k === "COMPLETED"
                                  ? t("femme.calendar.badge.completed")
                                  : t(`femme.calendar.status.${k}`);
                            const title = t("femme.calendar.groupTitle", { count: g.members.length, time: timeLabel });
                            return (
                              <div key={`more-${g.anchorId}`}>
                                <button
                                  type="button"
                                  data-testid="calendar-more-chip"
                                  data-appt-ids={`,${g.members.map((m) => m.id).join(",")},`}
                                  data-group={`${key}-${g.anchorId}`}
                                  data-dimmed={groupDimmed ? "true" : undefined}
                                  aria-expanded={open}
                                  aria-label={t("femme.calendar.moreAria", { count: g.members.length, time: timeLabel })}
                                  title={t("femme.calendar.moreAria", { count: g.members.length, time: timeLabel })}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const r = e.currentTarget.getBoundingClientRect();
                                    setMorePop(
                                      open
                                        ? null
                                        : { dayKey: key, anchorId: g.anchorId, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } },
                                    );
                                  }}
                                  style={{
                                    position: "absolute",
                                    left: 0,
                                    right: 0,
                                    marginInline: 2,
                                    top: cardTop,
                                    height: CARD_H + 4,
                                    zIndex: 12,
                                    padding: 0,
                                    border: 0,
                                    background: "none",
                                    cursor: "pointer",
                                    textAlign: "left",
                                    color: "rgb(var(--fb-ink))",
                                    opacity: groupDimmed ? 0.3 : 1,
                                    transition: "opacity 0.15s",
                                  }}
                                >
                                  {/* The two cards «behind» the face give the stacked look */}
                                  <span
                                    aria-hidden
                                    style={{ position: "absolute", left: 6, right: 6, top: 4, height: CARD_H, borderRadius: "var(--radius-md)", border: "1px solid rgb(var(--fb-border))", background: "rgb(var(--fb-surface))", opacity: 0.6 }}
                                  />
                                  <span
                                    aria-hidden
                                    style={{ position: "absolute", left: 3, right: 3, top: 2, height: CARD_H, borderRadius: "var(--radius-md)", border: "1px solid rgb(var(--fb-border))", background: "rgb(var(--fb-surface))", opacity: 0.85 }}
                                  />
                                  <span
                                    style={{
                                      position: "absolute",
                                      left: 0,
                                      right: 0,
                                      top: 0,
                                      height: CARD_H,
                                      zIndex: 2,
                                      display: "flex",
                                      flexDirection: "column",
                                      justifyContent: "center",
                                      gap: 2,
                                      padding: "3px 8px 3px 11px",
                                      borderRadius: "var(--radius-md)",
                                      border: `1.5px solid ${open ? "rgb(var(--fb-primary))" : "rgb(var(--fb-primary-md))"}`,
                                      background: open ? "rgb(var(--fb-surface))" : "rgb(var(--fb-primary-lt))",
                                      overflow: "hidden",
                                    }}
                                  >
                                    <i
                                      aria-hidden
                                      data-testid="calendar-group-stripe"
                                      style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, background: stripeBg }}
                                    />
                                    <b style={{ fontSize: 12.5, color: "rgb(var(--fb-primary-dk))", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                      {title}
                                    </b>
                                    <span
                                      data-testid="calendar-group-counts"
                                      style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2, fontSize: 12, fontWeight: 800, color: "rgb(var(--fb-ink))" }}
                                    >
                                      {GROUP_COUNT_KINDS.filter((k) => counts.has(k)).map((k) => (
                                        <span
                                          key={k}
                                          data-testid={`calendar-group-count-${k}`}
                                          title={countLabel(k)}
                                          style={{ display: "inline-flex", alignItems: "center", gap: 2 }}
                                        >
                                          <StatusGlyph kind={k} size={15} />
                                          <span aria-hidden>{counts.get(k)}</span>
                                          <span className="sr-only">{`${counts.get(k)} ${countLabel(k)}`}</span>
                                        </span>
                                      ))}
                                    </span>
                                  </span>
                                </button>
                                {open && (
                                  <div
                                    data-more-pop
                                    data-testid="calendar-more-popover"
                                    role="dialog"
                                    aria-label={t("femme.calendar.morePopTitle", { count: g.members.length, time: timeLabel })}
                                    // Measured once on screen: the list moves up so it never goes past the bottom.
                                    ref={(el) => {
                                      if (!el) return;
                                      const top = parseFloat(el.style.top);
                                      const fit = Math.max(8, Math.min(top, window.innerHeight - el.offsetHeight - 8));
                                      if (Number.isFinite(fit) && Math.abs(fit - top) > 0.5) el.style.top = `${fit}px`;
                                    }}
                                    style={{
                                      position: "fixed",
                                      ...popoverPlacement(morePop!.rect, g.members.length),
                                      width: MORE_POP_W,
                                      maxHeight: "calc(100vh - 16px)",
                                      overflowY: "auto",
                                      zIndex: 70,
                                      background: "rgb(var(--fb-surface))",
                                      border: "1px solid rgb(var(--fb-border))",
                                      borderRadius: "var(--radius-lg)",
                                      boxShadow: "0 12px 30px rgba(0, 0, 0, 0.25)",
                                      padding: 6,
                                    }}
                                  >
                                    <div style={{ fontSize: 11, fontWeight: 700, color: "rgb(var(--fb-ink-2))", padding: "2px 4px 6px" }}>
                                      {t("femme.calendar.morePopTitle", { count: g.members.length, time: timeLabel })}
                                    </div>
                                    {g.members.map((m) => {
                                      const mp = profColor(m.professionalId, professionals);
                                      const mStart = new Date(m.startAt);
                                      const mCharged = m.status === "COMPLETED" && m.invoiceId != null;
                                      return (
                                        <button
                                          key={m.id}
                                          type="button"
                                          data-testid={`calendar-more-row-${m.id}`}
                                          onClick={() => {
                                            setMorePop(null);
                                            openDetail(m);
                                          }}
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 7,
                                            width: "100%",
                                            minHeight: 44,
                                            marginTop: 3,
                                            padding: "6px 6px 6px 8px",
                                            borderRadius: "var(--radius-md)",
                                            border: "none",
                                            borderLeft: `4px solid ${mp.border}`,
                                            background: "rgb(var(--fb-bg))",
                                            color: "rgb(var(--fb-ink))",
                                            textAlign: "left",
                                            cursor: "pointer",
                                          }}
                                        >
                                          <StatusIcon
                                            status={m.status}
                                            charged={mCharged}
                                            apptId={m.id}
                                            label={t(`femme.calendar.status.${m.status}`)}
                                            doneLabel={t(mCharged ? "femme.calendar.badge.charged" : "femme.calendar.badge.completed")}
                                          />
                                          <span style={{ fontSize: 11, fontWeight: 700, color: "rgb(var(--fb-ink-2))" }}>
                                            {`${String(mStart.getHours()).padStart(2, "0")}:${String(mStart.getMinutes()).padStart(2, "0")}`}
                                          </span>
                                          <span style={{ minWidth: 0 }}>
                                            <b style={{ display: "block", fontSize: 12, wordBreak: "break-word" }}>{clientLabelOf(m)}</b>
                                            <span style={{ display: "block", fontSize: 11, color: "rgb(var(--fb-ink-3))", wordBreak: "break-word" }}>
                                              {m.serviceName} · {m.professionalName}
                                            </span>
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      <AppointmentDetailModal appointment={detailAppt} onClose={closeDetail} onChanged={onDetailChanged} />

      {canBlockTime && blockDialogOpen ? (
        <TimeOffFormDialog
          open
          kind="absence"
          entry={null}
          allowKindSwitch
          initialDate={formatLocalYmd(cursor)}
          initialProfessionalId={selectedProfessionalId}
          professionals={professionals.map((p) => ({ id: p.id, name: p.fullName }))}
          onClose={() => setBlockDialogOpen(false)}
          onSave={async (input: TimeOffInput, kind) => {
            await (kind === "absence" ? createTimeOff(input) : createClosure(input));
            setBlockDialogOpen(false);
            setBlockSaved(true);
            window.setTimeout(() => setBlockSaved(false), 6000);
            await fetchBlocks();
          }}
        />
      ) : null}

      <AppointmentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialDate={formInitialDate}
        initialHour={formInitialHour}
        initialProfessionalId={selectedProfessionalId}
        onSaved={(saved, mode) => {
          setAppointments((prev) =>
            mode === "updated" ? prev.map((a) => (a.id === saved.id ? saved : a)) : [...prev, saved],
          );
          // Show the day of the appointment that was just saved.
          const savedDay = new Date(saved.startAt);
          savedDay.setHours(0, 0, 0, 0);
          setCursor(savedDay);
        }}
      />

    </div>
  );
}
