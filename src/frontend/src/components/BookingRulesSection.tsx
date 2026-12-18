import { useTranslation } from "react-i18next";
import { Label, Radio, RadioGroup, Switch, Textarea, Text, cn } from "@design-system";
import { FieldValidationError } from "./FieldValidationError";
import { RuleIcon, type RuleIconName } from "./bookingRulesIcons";
import { BookingRulesSummary, RULE_LIMITS, parseRule, type RulesForm } from "./BookingRulesSummary";

export type RulesErrors = Partial<Record<"minNotice" | "horizon" | "maxFuture" | "expiry" | "deadline", string>>;

export type RulesSetter = <K extends keyof RulesForm>(key: K, value: RulesForm[K]) => void;

type Props = {
  form: RulesForm;
  errors: RulesErrors;
  set: RulesSetter;
};

const CARD = "flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5";

function CardHeader({ icon, title, lead }: { icon: RuleIconName; title: string; lead?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-lt text-primary">
        <RuleIcon name={icon} />
      </span>
      <div className="min-w-0">
        <h3 className="font-heading text-lg font-extrabold leading-tight text-ink">{title}</h3>
        {lead ? <Text variant="muted" className="text-sm">{lead}</Text> : null}
      </div>
    </div>
  );
}

/** One rule: its name and what it does on the left, its control on the right (under the text on a phone). */
function Row({ id, label, hint, error, children, last }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={cn("py-3", !last && "border-b border-line")}>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
        <div className="min-w-0 flex-1">
          <Label htmlFor={id}>{label}</Label>
          {hint ? (
            <p id={`${id}-hint`} className="text-sm text-ink-3">
              {hint}
            </p>
          ) : null}
        </div>
        {children}
      </div>
      {error ? <FieldValidationError id={`${id}-error`}>{error}</FieldValidationError> : null}
    </div>
  );
}

/**
 * A whole number with − / + buttons and its unit inside («2 hours»). The box stays a real text field (it can be
 * typed over and the page validates what is typed); the buttons only move it by one inside its limits.
 */
function NumberStepper({
  id,
  label,
  hint,
  value,
  limits,
  unit,
  error,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  limits: { min: number; max: number };
  unit: "hours" | "days" | "appointments";
  error?: string;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const current = parseRule(value, limits.min, limits.max);
  const bump = (delta: number) => {
    const base = current ?? (/^\d+$/.test(value.trim()) ? Math.min(Math.max(Number(value), limits.min), limits.max) : limits.min);
    onChange(String(Math.min(limits.max, Math.max(limits.min, base + delta))));
  };
  const button = "flex size-11 shrink-0 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary-lt focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <Row id={id} label={label} hint={hint} error={error}>
      <div
        className={cn(
          "flex h-11 w-full shrink-0 items-center rounded-full border bg-surface sm:w-44",
          error ? "border-danger" : "border-line focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20",
        )}
      >
        <button
          type="button"
          className={button}
          aria-label={t("femme.booking.rules.decrease", { label })}
          disabled={current !== null && current <= limits.min}
          onClick={() => bump(-1)}
          data-testid={`${id}-minus`}
        >
          <RuleIcon name="minus" className="size-4" />
        </button>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
          <input
            id={id}
            inputMode="numeric"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={[hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined}
            className="w-10 bg-transparent text-center text-base font-extrabold text-ink focus:outline-none"
          />
          <span className="text-sm text-ink-3" aria-hidden>
            {t(`femme.booking.rules.unit_${unit}`, { count: current ?? 2 })}
          </span>
        </div>
        <button
          type="button"
          className={button}
          aria-label={t("femme.booking.rules.increase", { label })}
          disabled={current !== null && current >= limits.max}
          onClick={() => bump(1)}
          data-testid={`${id}-plus`}
        >
          <RuleIcon name="plus" className="size-4" />
        </button>
      </div>
    </Row>
  );
}

/** HU-92 · the «Rules» tab: when a client can book, how a new booking is approved and how she may cancel — plus the live summary. */
export function BookingRulesSection({ form, errors, set }: Props) {
  const { t } = useTranslation();
  const steps = ["15", "30", "60"];
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start" data-testid="booking-rules">
      <div className="lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1">
        <BookingRulesSummary form={form} />
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
        <section className={CARD} data-testid="booking-rules-section">
          <CardHeader icon="calendar" title={t("femme.booking.rules.whenTitle")} />
          <div>
            <NumberStepper
              id="booking-min-notice"
              label={t("femme.booking.rules.minNotice")}
              hint={t("femme.booking.rules.minNoticeHint")}
              value={form.minNoticeHours}
              limits={RULE_LIMITS.minNoticeHours}
              unit="hours"
              error={errors.minNotice}
              onChange={(v) => set("minNoticeHours", v)}
            />
            <NumberStepper
              id="booking-horizon"
              label={t("femme.booking.rules.horizon")}
              hint={t("femme.booking.rules.horizonHint")}
              value={form.horizonDays}
              limits={RULE_LIMITS.horizonDays}
              unit="days"
              error={errors.horizon}
              onChange={(v) => set("horizonDays", v)}
            />
            <Row id="booking-step" label={t("femme.booking.rules.step")}>
              <div role="radiogroup" aria-label={t("femme.booking.rules.step")} className="inline-flex shrink-0 gap-0.5 self-start rounded-full bg-primary-lt p-0.5 sm:self-auto" data-testid="booking-step">
                {steps.map((m) => (
                  <label key={m} className="relative cursor-pointer">
                    <input
                      type="radio"
                      name="booking-step"
                      value={m}
                      checked={form.stepMinutes === m}
                      onChange={() => set("stepMinutes", m)}
                      className="peer sr-only"
                      data-testid={`booking-step-minutes-${m}`}
                    />
                    <span className="flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-ink-2 peer-checked:bg-surface peer-checked:font-extrabold peer-checked:text-primary peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
                      {t("femme.booking.rules.stepShort", { minutes: m })}
                    </span>
                  </label>
                ))}
              </div>
            </Row>
            <NumberStepper
              id="booking-max-future"
              label={t("femme.booking.rules.maxFuture")}
              hint={t("femme.booking.rules.maxFutureHint")}
              value={form.maxFutureAppointments}
              limits={RULE_LIMITS.maxFutureAppointments}
              unit="appointments"
              error={errors.maxFuture}
              onChange={(v) => set("maxFutureAppointments", v)}
            />
            <Row id="booking-any-professional" label={t("femme.booking.rules.anyProfessional")} hint={t("femme.booking.rules.anyProfessionalHint")} last>
              <Switch
                id="booking-any-professional"
                checked={form.allowAnyProfessional}
                onChange={(e) => set("allowAnyProfessional", e.target.checked)}
                data-testid="booking-any-professional"
              />
            </Row>
          </div>
        </section>

        <section className={CARD} data-testid="booking-approval-section">
          <CardHeader icon="shield" title={t("femme.booking.approval.title")} />
          <RadioGroup
            name="booking-approval"
            value={form.requireApproval ? "manual" : "auto"}
            onChange={(v) => set("requireApproval", v === "manual")}
            aria-label={t("femme.booking.approval.title")}
            className="grid gap-2 sm:grid-cols-2"
          >
            {(["manual", "auto"] as const).map((mode) => {
              const selected = (mode === "manual") === form.requireApproval;
              return (
                <label
                  key={mode}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 transition-colors",
                    selected ? "border-primary bg-primary-lt" : "border-line hover:bg-primary-lt/50",
                  )}
                >
                  <Radio value={mode} data-testid={`booking-approval-${mode}`} />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{t(`femme.booking.approval.${mode}`)}</span>
                    <span className="block text-sm text-ink-3">{t(`femme.booking.approval.${mode}Hint`)}</span>
                  </span>
                </label>
              );
            })}
          </RadioGroup>
          {form.requireApproval ? (
            <NumberStepper
              id="booking-expiry"
              label={t("femme.booking.approval.expiry")}
              hint={t("femme.booking.approval.expiryHint")}
              value={form.approvalExpiryHours}
              limits={RULE_LIMITS.approvalExpiryHours}
              unit="hours"
              error={errors.expiry}
              onChange={(v) => set("approvalExpiryHours", v)}
            />
          ) : null}
        </section>

        <section className={CARD} data-testid="booking-cancel-section">
          <CardHeader icon="xcircle" title={t("femme.booking.cancel.title")} lead={t("femme.booking.cancel.lead")} />
          <NumberStepper
            id="booking-deadline"
            label={t("femme.booking.cancel.deadline")}
            hint={t("femme.booking.cancel.deadlineHint")}
            value={form.cancelDeadlineHours}
            limits={RULE_LIMITS.cancelDeadlineHours}
            unit="hours"
            error={errors.deadline}
            onChange={(v) => set("cancelDeadlineHours", v)}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="booking-policy">{t("femme.booking.cancel.policy")}</Label>
            <Textarea id="booking-policy" rows={3} maxLength={500} value={form.cancelPolicyText} onChange={(e) => set("cancelPolicyText", e.target.value)} />
          </div>
        </section>
      </div>
    </div>
  );
}
