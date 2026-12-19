import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Badge, Button, Label, Switch, cn } from "@design-system";
import type { BookingCatalog, BookingSettings } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";

/** Where a step's button takes the person: a section of «What can be booked», or the «Share» tab. */
export type BookingStatusTarget = "services" | "professionals" | "share";

type Props = {
  settings: BookingSettings;
  /** The saved catalog (counts such as «15 of 21 services»). */
  catalog: BookingCatalog;
  busy: boolean;
  canToggle: boolean;
  copied: boolean;
  acceptError: string | null;
  /** «salon.example.com/r/» — what comes before the address in the link. */
  linkPrefix: string | null;
  onToggle: (on: boolean) => void;
  onCopy: () => void;
  onGo: (target: BookingStatusTarget) => void;
};

const SVG = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "shrink-0" } as const;

function IconCheck({ size = 22, stroke = 3 }: { size?: number; stroke?: number }) {
  return (
    <svg {...SVG} width={size} height={size} strokeWidth={stroke}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
/** A step of «what is left to open the page»: a numbered circle (or a check once it is done), text and an action. */
function StepRow({
  done,
  n,
  title,
  testId,
  children,
  action,
  extra,
}: {
  done: boolean;
  n: number;
  title: string;
  testId: string;
  children: ReactNode;
  action?: ReactNode;
  extra?: Record<string, string>;
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line py-3 last:border-b-0" data-testid={testId} data-status={done ? "done" : "todo"} {...extra}>
      <span
        className={cn(
          "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold",
          done ? "bg-success text-white" : "border-2 border-warning bg-warning-lt text-warning",
        )}
        aria-hidden
      >
        {done ? <IconCheck size={16} /> : n}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-extrabold text-ink sm:text-base">{title}</div>
        <div className="text-sm text-ink-2">{children}</div>
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </li>
  );
}

/**
 * HU-88 · the top of Configuración → Reservas online: a headline that says whether the page is closed, ready
 * or open; the three steps left to open it (address, services, professionals), each with the button that
 * takes the person to do it; the «Accept bookings» switch, which turns on only when every step is done; and,
 * once open, the link with «Copy / Open / Share».
 */
export function BookingStatusCard({ settings, catalog, busy, canToggle, copied, acceptError, linkPrefix, onToggle, onCopy, onGo }: Props) {
  const { t } = useTranslation();
  const missing = settings.readiness.missing;
  const accepting = settings.acceptingBookings;

  const pending = {
    slug: missing.includes("SLUG"),
    service: missing.includes("SERVICE"),
    professional: missing.includes("PROFESSIONAL") || missing.includes("SCHEDULE"),
  };
  const TOTAL = 3;
  const pendingCount = Object.values(pending).filter(Boolean).length;
  const doneCount = TOTAL - pendingCount;
  const view: "open" | "incomplete" | "ready" = accepting ? "open" : missing.length > 0 || !settings.serverConfigured ? "incomplete" : "ready";

  const offered = catalog.services.filter((s) => s.bookable).length;
  const bookablePros = catalog.professionals.filter((p) => p.bookable).length;
  const servicesText = t("femme.booking.status.serviceDone", { offered, total: catalog.services.length });
  const prosText = t("femme.booking.status.professionalDone", { done: bookablePros, total: catalog.professionals.length });

  // Open: the switch's own label is the title («Accept bookings»). Closed or ready: what is left to do.
  const title = view === "ready" ? t("femme.booking.status.readyTitle") : t("femme.booking.status.closedTitle");
  const hint =
    view === "open"
      ? t("femme.booking.status.openHint")
      : view === "ready"
        ? t("femme.booking.status.readyHint")
        : pendingCount > 0
          ? t("femme.booking.status.closedHint", { count: pendingCount })
          : t("femme.booking.accepting.off");

  const slugPill = (
    <p className="min-w-0 flex-1 break-all rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm text-ink" data-testid="booking-slug">
      <span className="text-ink-3">{linkPrefix}</span>
      {settings.slug}
    </p>
  );
  const linkButtons = settings.publicUrl ? (
    <>
      <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onCopy} data-testid="booking-copy">
        {copied ? t("femme.booking.link.copied") : t("femme.booking.link.copy")}
      </Button>
      <a
        href={settings.publicUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary-md px-4 text-sm font-semibold text-ink hover:bg-primary-lt"
        data-testid="booking-open"
      >
        {t("femme.booking.link.open")}
      </a>
    </>
  ) : null;

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-card border bg-surface p-4 sm:p-5",
        view === "ready" ? "border-success" : "border-line",
      )}
      aria-label={t("femme.booking.summaryAria")}
      data-testid="booking-summary"
      data-view={view}
    >
      {/* HU-94 · the switch is the title: no icon, no «Open / Closed» tag (the switch and the sentence say it). */}
      <div className="flex min-w-0 items-start gap-3 sm:items-center" data-tour="booking-accepting" data-testid="booking-accepting-section">
        <div className="flex shrink-0 items-center">
          <Switch
            id="booking-accepting"
            checked={accepting}
            disabled={busy || !canToggle}
            onChange={(e) => onToggle(e.target.checked)}
            className={cn("min-h-11 min-w-14 justify-center rounded-full", view === "ready" && "bg-primary-lt ring-2 ring-primary")}
            data-testid="booking-accepting"
          />
        </div>
        <div className="min-w-0 flex-1">
          {view === "open" ? (
            <h3 className="font-heading text-lg font-extrabold text-ink sm:text-xl">
              <Label htmlFor="booking-accepting" className="font-heading text-lg font-extrabold text-ink sm:text-xl">
                {t("femme.booking.accepting.label")}
              </Label>
            </h3>
          ) : (
            <>
              <Label htmlFor="booking-accepting" className="sr-only">
                {t("femme.booking.accepting.label")}
              </Label>
              <h3 className="font-heading text-lg font-extrabold text-ink sm:text-xl">{title}</h3>
            </>
          )}
          <p className="text-sm text-ink-2">{hint}</p>
          {view === "incomplete" && missing.length > 0 ? <span className="text-xs text-ink-3">{t("femme.booking.status.switchLocked")}</span> : null}
        </div>
      </div>

      {view !== "open" ? (
        <>
          {missing.length > 0 ? (
            <div className="flex items-center gap-3">
              <div
                className="h-2 flex-1 overflow-hidden rounded-full bg-line"
                role="progressbar"
                aria-label={t("femme.booking.status.progressAria")}
                aria-valuemin={0}
                aria-valuemax={TOTAL}
                aria-valuenow={doneCount}
              >
                <div className="h-full bg-success transition-all" style={{ width: `${Math.round((doneCount / TOTAL) * 100)}%` }} />
              </div>
              <span className="whitespace-nowrap text-xs font-extrabold text-ink-2">{t("femme.booking.status.progress", { done: doneCount, total: TOTAL })}</span>
            </div>
          ) : null}

          <ul className="flex min-w-0 flex-col" aria-label={t("femme.booking.status.stepsAria")} data-testid={missing.length > 0 ? "booking-missing" : "booking-ready"}>
            <StepRow
              done={!pending.slug}
              n={1}
              title={t("femme.booking.status.slugTitle")}
              testId={pending.slug ? "booking-missing-SLUG" : "booking-done-SLUG"}
              extra={{ "data-tour": "booking-link" }}
              action={
                pending.slug ? (
                  <Badge variant="secondary">{t("femme.booking.status.byFlowbit")}</Badge>
                ) : (
                  linkButtons
                )
              }
            >
              <div className="flex min-w-0 flex-col gap-1" data-testid="booking-link-section">
                {settings.slug ? (
                  <>
                    <div className="flex min-w-0">{slugPill}</div>
                    <span id="booking-slug-hint" className="text-xs text-ink-3">
                      {t("femme.booking.link.platformHint")}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-ink-3" data-testid="booking-slug-unset">
                    {t("femme.booking.link.unset")}
                  </span>
                )}
              </div>
            </StepRow>
            <StepRow
              done={!pending.service}
              n={2}
              title={t("femme.booking.status.serviceTitle")}
              testId={pending.service ? "booking-missing-SERVICE" : "booking-done-SERVICE"}
              action={
                pending.service ? (
                  <Button type="button" className={ACTION_BUTTON} onClick={() => onGo("services")} data-testid="booking-step-services">
                    {t("femme.booking.status.serviceAction")}
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={() => onGo("services")} data-testid="booking-step-services">
                    {t("femme.booking.status.change")}
                  </Button>
                )
              }
            >
              {pending.service ? t("femme.booking.status.servicePending") : servicesText}
            </StepRow>
            <StepRow
              done={!pending.professional}
              n={3}
              title={t("femme.booking.status.professionalTitle")}
              testId={pending.professional ? "booking-missing-PROFESSIONAL" : "booking-done-PROFESSIONAL"}
              action={
                pending.professional ? (
                  <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => onGo("professionals")} data-testid="booking-step-professionals">
                    {t("femme.booking.status.professionalAction")}
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={() => onGo("professionals")} data-testid="booking-step-professionals">
                    {t("femme.booking.status.change")}
                  </Button>
                )
              }
            >
              {pending.professional
                ? missing.includes("PROFESSIONAL") || !missing.includes("SCHEDULE")
                  ? t("femme.booking.status.professionalPending")
                  : t("femme.booking.accepting.missing.SCHEDULE")
                : prosText}
            </StepRow>
          </ul>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center" data-tour="booking-link" data-testid="booking-link-section">
            {settings.slug ? slugPill : (
              <p className="min-w-0 flex-1 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm text-ink-3" data-testid="booking-slug-unset">
                {t("femme.booking.link.unset")}
              </p>
            )}
            {linkButtons}
            {settings.publicUrl ? (
              <Button type="button" variant="secondary" className={ACTION_BUTTON} onClick={() => onGo("share")} data-testid="booking-share-open">
                {t("femme.booking.status.share")}
              </Button>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2" data-testid="booking-open-summary">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="inline-flex text-success">
                <IconCheck size={14} stroke={3} />
              </span>
              {t("femme.booking.status.slugChip")}
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="inline-flex text-success">
                <IconCheck size={14} stroke={3} />
              </span>
              {servicesText}
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="inline-flex text-success">
                <IconCheck size={14} stroke={3} />
              </span>
              {prosText}
            </span>
            <span className="text-xs text-ink-3">{t("femme.booking.link.platformHint")}</span>
          </div>
        </>
      )}

      {!settings.serverConfigured ? (
        <Alert variant="warning" data-testid="booking-not-configured">
          {t("femme.apiErrors.BOOKING_NOT_CONFIGURED")}
        </Alert>
      ) : null}
      {acceptError ? (
        <Alert variant="destructive" role="alert" data-testid="booking-accept-error">
          {acceptError}
        </Alert>
      ) : null}
    </section>
  );
}
