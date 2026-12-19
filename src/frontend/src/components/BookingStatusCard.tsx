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
/** A requirement of «what is left to open the page»: a check (or «!») with its name, the value, a hint and an action. */
function RequirementTile({
  done,
  label,
  value,
  testId,
  children,
  action,
  extra,
}: {
  done: boolean;
  label: string;
  value: ReactNode;
  testId: string;
  children: ReactNode;
  action?: ReactNode;
  extra?: Record<string, string>;
}) {
  return (
    <li
      className={cn("flex min-w-0 flex-col gap-1 rounded-2xl border-[1.5px] bg-surface p-4", done ? "border-line" : "border-warning")}
      data-testid={testId}
      data-status={done ? "done" : "todo"}
      {...extra}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold",
            done ? "bg-success-lt text-success" : "border-2 border-warning bg-warning-lt text-warning",
          )}
          aria-hidden
        >
          {done ? <IconCheck size={14} /> : "!"}
        </span>
        <span className="text-xs font-extrabold uppercase tracking-wide text-ink-3">{label}</span>
      </div>
      <div className="mt-1 break-words text-base font-extrabold text-ink sm:text-lg">{value}</div>
      <div className="text-sm text-ink-2">{children}</div>
      {action ? <div className="mt-1.5 flex flex-wrap items-center gap-2">{action}</div> : null}
    </li>
  );
}

/**
 * HU-88 · the top of Configuración → Reservas online. HU-95: while the page is closed it is a launch panel — a
 * headline (ready to open, or how many steps are left), a big «Accept bookings» box with the switch, and the three
 * requirements (address, services, professionals) as equal tiles, each with its value and the button that fixes
 * it; the link stays muted until the page opens. Once open (HU-94) the switch is the title and the link has
 * «Copy / Open / Share».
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

  const title =
    view === "ready"
      ? t("femme.booking.status.readyTitle")
      : pendingCount > 0
        ? t("femme.booking.status.closedTitle", { count: pendingCount })
        : t("femme.booking.accepting.off");
  const hint =
    view === "open"
      ? t("femme.booking.status.openHint")
      : view === "ready"
        ? t("femme.booking.status.readyHint")
        : pendingCount > 0
          ? t("femme.booking.status.closedLead", { count: pendingCount })
          : "";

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

  const changeButton = (target: BookingStatusTarget) => (
    <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={() => onGo(target)} data-testid={target === "services" ? "booking-step-services" : "booking-step-professionals"}>
      {t("femme.booking.status.change")}
    </Button>
  );

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-card border bg-surface p-4 sm:p-5",
        view === "ready" && "border-2 border-primary bg-primary-lt",
        view !== "ready" && "border-line",
      )}
      aria-label={t("femme.booking.summaryAria")}
      data-testid="booking-summary"
      data-view={view}
    >
      {view === "open" ? (
        /* HU-94 · the switch is the title: no icon, no «Open / Closed» tag (the switch and the sentence say it). */
        <div className="flex min-w-0 items-start gap-3 sm:items-center" data-tour="booking-accepting" data-testid="booking-accepting-section">
          <div className="flex shrink-0 items-center">
            <Switch
              id="booking-accepting"
              checked={accepting}
              disabled={busy || !canToggle}
              onChange={(e) => onToggle(e.target.checked)}
              className="min-h-11 min-w-14 justify-center rounded-full"
              data-testid="booking-accepting"
            />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-heading text-lg font-extrabold text-ink sm:text-xl">
              <Label htmlFor="booking-accepting" className="font-heading text-lg font-extrabold text-ink sm:text-xl">
                {t("femme.booking.accepting.label")}
              </Label>
            </h3>
            <p className="text-sm text-ink-2">{hint}</p>
          </div>
        </div>
      ) : (
        /* HU-95 · closed: the headline on the left and the big «Accept bookings» box on the right. */
        <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-center" data-tour="booking-accepting" data-testid="booking-accepting-section">
          <div className="min-w-0 flex-1">
            <h3 className="font-heading text-xl font-extrabold text-ink sm:text-2xl" data-testid="booking-headline">
              {title}
            </h3>
            {hint ? <p className="mt-1 text-sm text-ink-2 sm:text-base">{hint}</p> : null}
            {missing.length > 0 ? (
              <div className="mt-3 flex items-center gap-3">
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
          </div>
          <div
            className={cn(
              "flex shrink-0 items-center justify-between gap-4 rounded-2xl border-2 bg-surface px-4 py-3",
              view === "ready" ? "border-primary" : "border-line",
            )}
            data-testid="booking-switch-box"
          >
            <div className="flex min-w-0 flex-col">
              <Label htmlFor="booking-accepting" className="text-base font-extrabold text-ink">
                {t("femme.booking.accepting.label")}
              </Label>
              <span className="text-xs font-bold text-ink-3">{view === "ready" ? t("femme.booking.status.switchReady") : t("femme.booking.status.switchLocked")}</span>
            </div>
            <Switch
              id="booking-accepting"
              checked={accepting}
              disabled={busy || !canToggle}
              onChange={(e) => onToggle(e.target.checked)}
              className={cn("mx-2 min-h-11 min-w-14 origin-center scale-125 justify-center rounded-full", view === "ready" && "ring-2 ring-primary ring-offset-2 ring-offset-surface")}
              data-testid="booking-accepting"
            />
          </div>
        </div>
      )}

      {view !== "open" ? (
        <div className="flex min-w-0 flex-col gap-3" data-testid={missing.length > 0 ? "booking-missing" : "booking-ready"}>
          <ul className="grid min-w-0 gap-3 sm:grid-cols-3" aria-label={t("femme.booking.status.stepsAria")}>
            <RequirementTile
              done={!pending.slug}
              label={t("femme.booking.status.slugChip")}
              value={pending.slug ? t("femme.booking.status.slugMissing") : settings.slug}
              testId={pending.slug ? "booking-missing-SLUG" : "booking-done-SLUG"}
              extra={{ "data-tour": "booking-link" }}
              action={pending.slug ? <Badge variant="secondary">{t("femme.booking.status.byFlowbit")}</Badge> : undefined}
            >
              {pending.slug ? (
                <span data-testid="booking-slug-unset">{t("femme.booking.link.unset")}</span>
              ) : (
                t("femme.booking.status.slugTile")
              )}
            </RequirementTile>
            <RequirementTile
              done={!pending.service}
              label={t("femme.booking.status.serviceLabel")}
              value={pending.service ? t("femme.booking.status.serviceMissing") : servicesText}
              testId={pending.service ? "booking-missing-SERVICE" : "booking-done-SERVICE"}
              action={
                pending.service ? (
                  <Button type="button" className={ACTION_BUTTON} onClick={() => onGo("services")} data-testid="booking-step-services">
                    {t("femme.booking.status.serviceAction")}
                  </Button>
                ) : (
                  changeButton("services")
                )
              }
            >
              {pending.service ? t("femme.booking.status.serviceTileTodo") : t("femme.booking.status.serviceTile")}
            </RequirementTile>
            <RequirementTile
              done={!pending.professional}
              label={t("femme.booking.status.professionalLabel")}
              value={pending.professional ? t("femme.booking.status.professionalMissing") : prosText}
              testId={pending.professional ? "booking-missing-PROFESSIONAL" : "booking-done-PROFESSIONAL"}
              action={
                pending.professional ? (
                  <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => onGo("professionals")} data-testid="booking-step-professionals">
                    {t("femme.booking.status.professionalAction")}
                  </Button>
                ) : (
                  changeButton("professionals")
                )
              }
            >
              {pending.professional
                ? missing.includes("PROFESSIONAL") || !missing.includes("SCHEDULE")
                  ? t("femme.booking.status.professionalTileTodo")
                  : t("femme.booking.accepting.missing.SCHEDULE")
                : t("femme.booking.status.professionalTile")}
            </RequirementTile>
          </ul>
          {/* The link is not live while the page is closed: shown muted, without Copy / Open. */}
          <div
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-dashed border-line px-3.5 py-2.5 text-sm text-ink-3"
            data-testid="booking-link-section"
          >
            <svg {...SVG} width={16} height={16}>
              <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
            </svg>
            {settings.slug ? (
              <p className="min-w-0 break-all" data-testid="booking-slug">
                <span>{linkPrefix}</span>
                <span className="font-semibold text-ink-2">{settings.slug}</span>
              </p>
            ) : (
              <span>{t("femme.booking.status.linkPending")}</span>
            )}
            {settings.slug ? <span className="ml-auto text-xs font-bold">{t("femme.booking.status.linkSoon")}</span> : null}
          </div>
        </div>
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
