import { useTranslation } from "react-i18next";
import type { CalendarBlock } from "../api/timeOff";

type Props = {
  /** The blocks of the visible period, already in the order to show. */
  blocks: CalendarBlock[];
  /** Names by professional id (the agenda's own list). */
  professionalNames: Map<number, string>;
};

/**
 * RSV-01 criterio 4: the absences and closures of the period on screen. The administrator reads the
 * reason; a professional only gets «No disponible» (the server sends no reason to her).
 */
export function CalendarBlocksBanner({ blocks, professionalNames }: Props) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? "es";
  if (blocks.length === 0) return null;

  const day = (d: Date) => d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
  const time = (d: Date) => d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  function when(b: CalendarBlock): string {
    const start = new Date(b.startAt);
    const end = new Date(b.endAt);
    if (b.allDay) {
      const last = new Date(end.getTime() - 1);
      const sameDay = start.toDateString() === last.toDateString();
      return sameDay
        ? `${day(start)} · ${t("femme.calendar.blocks.allDay")}`
        : `${day(start)} – ${day(last)} · ${t("femme.calendar.blocks.allDay")}`;
    }
    const sameDay = start.toDateString() === end.toDateString();
    return sameDay
      ? `${day(start)} · ${time(start)}–${time(end)}`
      : `${day(start)} ${time(start)} – ${day(end)} ${time(end)}`;
  }

  return (
    <section
      aria-label={t("femme.calendar.blocks.title")}
      className="rounded-card border border-line bg-surface-2 p-3"
      data-testid="calendar-blocks"
    >
      <h2 className="mb-1 text-xs font-extrabold uppercase tracking-wider text-ink-3">
        {t("femme.calendar.blocks.title")}
      </h2>
      <ul className="flex flex-col gap-1">
        {blocks.map((b) => {
          const who =
            b.kind === "CLOSURE"
              ? t("femme.calendar.blocks.wholeSalon")
              : (b.professionalId != null ? professionalNames.get(b.professionalId) : null) ??
                t("femme.calendar.blocks.professional");
          // HU-130: a salon closure never names its reason (an absence still does).
          const what = b.kind !== "CLOSURE" && b.reason
            ? t(`femme.timeOff.reason.${b.reason}`)
            : t("femme.calendar.blocks.unavailable");
          return (
            <li
              key={`${b.kind}-${b.id}`}
              data-testid={`calendar-block-${b.kind === "CLOSURE" ? "closure" : "absence"}-${b.id}`}
              className="min-w-0 break-words text-sm text-ink"
            >
              <span className="font-bold">{who}</span> · {what}
              <span className="text-ink-3"> — {when(b)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
