import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@design-system";
import { RuleIcon, type RuleIconName } from "./bookingRulesIcons";

/** What «Rules» edits (the page's form keeps every number as typed, so a half-typed value stays in the box). */
export type RulesForm = {
  minNoticeHours: string;
  horizonDays: string;
  stepMinutes: string;
  maxFutureAppointments: string;
  allowAnyProfessional: boolean;
  requireApproval: boolean;
  approvalExpiryHours: string;
  cancelDeadlineHours: string;
  cancelPolicyText: string;
};

/** The limits the server accepts for each number (the page validates with the same ones). */
export const RULE_LIMITS = {
  minNoticeHours: { min: 0, max: 168 },
  horizonDays: { min: 1, max: 365 },
  maxFutureAppointments: { min: 1, max: 20 },
  approvalExpiryHours: { min: 1, max: 72 },
  cancelDeadlineHours: { min: 0, max: 168 },
} as const;

/** The whole number a box holds, or null while it is empty, not a whole number or out of range. */
export function parseRule(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

function Line({ icon, children }: { icon: RuleIconName; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-sm leading-snug text-ink">
      <RuleIcon name={icon} className="mt-0.5 size-[18px] text-primary" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** «Now → +2 h → +30 days»: the window in which a client can book. Decorative: the headline says the same. */
function Timeline({ hours, days }: { hours: number; days: number }) {
  const { t } = useTranslation();
  const dot = "absolute top-5 size-7 rounded-full border-[3px] bg-surface";
  return (
    <div className="relative mx-2 mt-1 h-[74px]" aria-hidden data-testid="booking-rules-timeline">
      <div className="absolute inset-x-0 top-[30px] h-2 rounded-full bg-line" />
      <div className={cn("absolute right-0 top-[30px] h-2 rounded-r-full bg-primary", hours > 0 ? "left-[14%]" : "left-0")} />
      <div className={cn(dot, "left-0 border-ink-2")} />
      {hours > 0 ? (
        <>
          <div className={cn(dot, "left-[14%] -ml-1 border-primary")} />
          <div className="absolute left-[14%] top-0 -ml-1 whitespace-nowrap text-xs font-extrabold text-primary">
            {t("femme.booking.summary.fromLabel", { count: hours })}
          </div>
        </>
      ) : null}
      <div className={cn(dot, "-right-1.5 border-surface bg-primary ring-2 ring-primary")} />
      <div className="absolute -left-1.5 top-[52px] text-xs font-bold text-ink-2">{t("femme.booking.summary.now")}</div>
      <div className="absolute -right-1.5 top-[52px] whitespace-nowrap text-xs font-extrabold text-primary">
        {t("femme.booking.summary.toLabel", { count: days })}
      </div>
    </div>
  );
}

/**
 * HU-92 · «As your clients see it»: the rules of the tab written out in plain words, live, with the window in
 * which a booking can be made. On a phone it comes first and only shows the headline until «See all the rules».
 * If a number is not valid yet (the box says why) it asks to fix it instead of showing something wrong.
 */
export function BookingRulesSummary({ form }: { form: RulesForm }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const minNotice = parseRule(form.minNoticeHours, RULE_LIMITS.minNoticeHours.min, RULE_LIMITS.minNoticeHours.max);
  const horizon = parseRule(form.horizonDays, RULE_LIMITS.horizonDays.min, RULE_LIMITS.horizonDays.max);
  const maxFuture = parseRule(form.maxFutureAppointments, RULE_LIMITS.maxFutureAppointments.min, RULE_LIMITS.maxFutureAppointments.max);
  const expiry = parseRule(form.approvalExpiryHours, RULE_LIMITS.approvalExpiryHours.min, RULE_LIMITS.approvalExpiryHours.max);
  const deadline = parseRule(form.cancelDeadlineHours, RULE_LIMITS.cancelDeadlineHours.min, RULE_LIMITS.cancelDeadlineHours.max);
  const valid = minNotice !== null && horizon !== null && maxFuture !== null && deadline !== null && (!form.requireApproval || expiry !== null);

  return (
    <aside
      className="flex min-w-0 flex-col gap-3 rounded-card border border-primary-md bg-primary-lt/40 p-4 sm:p-5"
      aria-label={t("femme.booking.summary.title")}
      data-testid="booking-rules-summary"
    >
      <div className="flex items-center gap-2">
        <span className="size-2 rounded-full bg-primary" aria-hidden />
        <h3 className="text-xs font-extrabold uppercase tracking-wide text-ink-3">{t("femme.booking.summary.title")}</h3>
      </div>

      {!valid ? (
        <p className="text-sm text-ink-2" data-testid="booking-rules-summary-invalid">
          {t("femme.booking.summary.invalid")}
        </p>
      ) : (
        <>
          <p className="font-heading text-base font-extrabold leading-snug text-ink" data-testid="booking-rules-summary-headline">
            {t("femme.booking.summary.headline", {
              from: minNotice === 0 ? t("femme.booking.summary.rightNow") : t("femme.booking.summary.inHours", { count: minNotice }),
              to: t("femme.booking.summary.inDays", { count: horizon }),
            })}
          </p>
          <Timeline hours={minNotice} days={horizon} />
          <button
            type="button"
            className="flex min-h-11 items-center gap-1 self-start text-sm font-extrabold text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:hidden"
            aria-expanded={open}
            aria-controls="booking-rules-summary-list"
            onClick={() => setOpen((v) => !v)}
            data-testid="booking-rules-summary-toggle"
          >
            {open ? t("femme.booking.summary.hideAll") : t("femme.booking.summary.showAll")}
            <RuleIcon name="chevron" className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
          <ul
            id="booking-rules-summary-list"
            className={cn("flex-col gap-2.5 border-t border-line pt-3", open ? "flex" : "hidden lg:flex")}
            data-testid="booking-rules-summary-list"
          >
            <Line icon="clock">{t("femme.booking.summary.step", { minutes: form.stepMinutes })}</Line>
            <Line icon="users">{t("femme.booking.summary.maxFuture", { count: maxFuture })}</Line>
            <Line icon="user">{form.allowAnyProfessional ? t("femme.booking.summary.anyOn") : t("femme.booking.summary.anyOff")}</Line>
            <Line icon="shield">
              {form.requireApproval ? t("femme.booking.summary.approvalManual", { count: expiry ?? 0 }) : t("femme.booking.summary.approvalAuto")}
            </Line>
            <Line icon="xcircle">
              {deadline === 0 ? t("femme.booking.summary.cancelAnytime") : t("femme.booking.summary.cancelBefore", { count: deadline })}
              {form.cancelPolicyText.trim() !== "" ? ` ${t("femme.booking.summary.policyShown")}` : ""}
            </Line>
          </ul>
        </>
      )}
    </aside>
  );
}
