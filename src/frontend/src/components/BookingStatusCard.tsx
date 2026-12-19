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
/** One item of the summary line: a ✓ (done) or a «!» (to do) with its text and, when something is left, the button that fixes it. */
function SummaryItem({ done, testId, children, action }: { done: boolean; testId: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="inline-flex min-w-0 flex-wrap items-center gap-x-2 text-sm font-semibold text-ink-2" data-testid={testId} data-status={done ? "done" : "todo"}>
      {done ? (
        <span className="inline-flex text-success" aria-hidden>
          <IconCheck size={14} stroke={3} />
        </span>
      ) : (
        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-warning bg-warning-lt text-xs font-extrabold text-warning" aria-hidden>
          !
        </span>
      )}
      <span className={cn(!done && "text-ink")}>{children}</span>
      {action}
    </li>
  );
}

/**
 * HU-88 · the top of Configuración → Reservas online. HU-97: one skeleton for every state, so turning bookings on or
 * off changes as little as possible — the switch is the title (always on the left), then the link with «Copy / Open /
 * Share» and a line with what is set up (✓) or what is left («!» with its button). While the page is closed the
 * switch is off, the sentence changes («Ready: turn it on» / «Turns on once the steps are done») and the link and
 * its buttons are dimmed and disabled; no tinted background, no big switch box, no tiles.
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
  const view: "open" | "incomplete" | "ready" = accepting ? "open" : missing.length > 0 || !settings.serverConfigured ? "incomplete" : "ready";
  const live = view === "open";

  const offered = catalog.services.filter((s) => s.bookable).length;
  const bookablePros = catalog.professionals.filter((p) => p.bookable).length;
  const servicesText = t("femme.booking.status.serviceDone", { offered, total: catalog.services.length });
  const prosText = t("femme.booking.status.professionalDone", { done: bookablePros, total: catalog.professionals.length });

  const hint = live ? t("femme.booking.status.openHint") : view === "ready" ? t("femme.booking.status.readyHint") : t("femme.booking.status.lockedHint");

  const stepButton = (target: BookingStatusTarget, label: string) => (
    <Button
      type="button"
      variant="ghost"
      className={cn(ACTION_BUTTON, "px-2 font-extrabold text-primary underline underline-offset-4")}
      onClick={() => onGo(target)}
      data-testid={target === "services" ? "booking-step-services" : "booking-step-professionals"}
    >
      {label}
    </Button>
  );

  const slugPill = (
    <p
      className={cn("min-w-0 flex-1 break-all rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm text-ink", !live && "opacity-60")}
      data-testid="booking-slug"
    >
      <span className="text-ink-3">{linkPrefix}</span>
      {settings.slug}
    </p>
  );
  const disabledLook = "inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-ink opacity-50";
  const linkButtons = settings.publicUrl ? (
    <>
      <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onCopy} disabled={!live} data-testid="booking-copy">
        {copied ? t("femme.booking.link.copied") : t("femme.booking.link.copy")}
      </Button>
      {live ? (
        <a
          href={settings.publicUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary-md px-4 text-sm font-semibold text-ink hover:bg-primary-lt"
          data-testid="booking-open"
        >
          {t("femme.booking.link.open")}
        </a>
      ) : (
        <span className={disabledLook} aria-disabled="true" data-testid="booking-open">
          {t("femme.booking.link.open")}
        </span>
      )}
      <Button type="button" variant="secondary" className={ACTION_BUTTON} onClick={() => onGo("share")} disabled={!live} data-testid="booking-share-open">
        {t("femme.booking.status.share")}
      </Button>
    </>
  ) : null;

  const summaryTestId = missing.length > 0 ? "booking-missing" : live ? "booking-open-summary" : "booking-ready";

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5"
      aria-label={t("femme.booking.summaryAria")}
      data-testid="booking-summary"
      data-view={view}
    >
      {/* The switch is the title in every state: no icon, no «Open / Closed» tag (the switch and the sentence say it). */}
      <div className="flex min-w-0 items-start gap-3 sm:items-center" data-tour="booking-accepting" data-testid="booking-accepting-section">
        <div className={cn("flex shrink-0 items-center", view === "incomplete" && "opacity-60")}>
          <Switch
            id="booking-accepting"
            checked={accepting}
            disabled={busy || !canToggle}
            onChange={(e) => onToggle(e.target.checked)}
            className={cn("min-h-11 min-w-14 justify-center rounded-full", view === "ready" && "ring-2 ring-primary ring-offset-2 ring-offset-surface")}
            data-testid="booking-accepting"
          />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-lg font-extrabold text-ink sm:text-xl">
            <Label htmlFor="booking-accepting" className="font-heading text-lg font-extrabold text-ink sm:text-xl">
              {t("femme.booking.accepting.label")}
            </Label>
          </h3>
          <p className={cn("text-sm", view === "ready" ? "font-bold text-primary-dk" : "text-ink-2")} data-testid="booking-hint">
            {hint}
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center" data-tour="booking-link" data-testid="booking-link-section" data-live={live ? "true" : "false"}>
        {settings.slug ? (
          slugPill
        ) : (
          <p className="min-w-0 flex-1 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm text-ink-3" data-testid="booking-slug-unset">
            {t("femme.booking.link.unset")}
          </p>
        )}
        {linkButtons}
      </div>

      <ul className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1" aria-label={t("femme.booking.status.stepsAria")} data-testid={summaryTestId}>
        <SummaryItem
          done={!pending.slug}
          testId={pending.slug ? "booking-missing-SLUG" : "booking-done-SLUG"}
        >
          {pending.slug ? (
            <>
              {t("femme.booking.status.slugTodo")} <Badge variant="secondary">{t("femme.booking.status.byFlowbit")}</Badge>
            </>
          ) : (
            t("femme.booking.status.slugChip")
          )}
        </SummaryItem>
        <SummaryItem
          done={!pending.service}
          testId={pending.service ? "booking-missing-SERVICE" : "booking-done-SERVICE"}
          action={pending.service ? stepButton("services", t("femme.booking.status.serviceAction")) : undefined}
        >
          {pending.service ? t("femme.booking.status.serviceTodo") : servicesText}
        </SummaryItem>
        <SummaryItem
          done={!pending.professional}
          testId={pending.professional ? "booking-missing-PROFESSIONAL" : "booking-done-PROFESSIONAL"}
          action={pending.professional ? stepButton("professionals", t("femme.booking.status.professionalAction")) : undefined}
        >
          {pending.professional
            ? missing.includes("PROFESSIONAL") || !missing.includes("SCHEDULE")
              ? t("femme.booking.status.professionalTodo")
              : t("femme.booking.status.professionalSchedule")
            : prosText}
        </SummaryItem>
        {view !== "incomplete" && !pending.slug ? (
          <li className="inline-flex items-center gap-1.5 text-xs text-ink-3">
            <svg {...SVG} width={15} height={15}>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5M12 8h.01" />
            </svg>
            {t("femme.booking.link.platformHint")}
          </li>
        ) : null}
      </ul>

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
