import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@design-system";

type Props = {
  /** `tablet` = the salon's shared device, `phone` = the professional's own phone or computer. */
  icon: "tablet" | "phone";
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** `id` of the underlying checkbox (role="switch"). */
  switchId: string;
  /** Id of the element that explains the switch (`aria-describedby`). */
  describedBy?: string;
  testId: string;
  /** Shown whether the switch is on or off (e.g. the email, which is needed to turn it on). */
  always?: ReactNode;
  /** Shown under the card's body only while the switch is on. */
  children?: ReactNode;
  /** Shown under the description while the switch is off (e.g. «the PIN will be deleted»). */
  whenOff?: ReactNode;
};

function Glyph({ icon }: { icon: Props["icon"] }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {icon === "tablet" ? (
        <>
          <rect x="3.5" y="4.5" width="17" height="14" rx="2.5" />
          <path d="M10.5 15.5h3M8 21h8" />
        </>
      ) : (
        <>
          <rect x="7" y="3" width="10" height="18" rx="2.5" />
          <path d="M11 18h2" />
        </>
      )}
    </svg>
  );
}

/**
 * HU-101: one way of signing in (PIN on the salon's device, or own email + password) as a card:
 * icon · title · switch on one line, the description underneath, and the fields that the way
 * needs below a divider — only while it is on.
 */
export function AccessWayCard({
  icon,
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
  switchId,
  describedBy,
  testId,
  always,
  children,
  whenOff,
}: Props) {
  const { t } = useTranslation();
  return (
    <section
      data-testid={testId}
      data-on={checked ? "true" : "false"}
      className={`flex min-w-0 flex-col gap-3 rounded-2xl border-[1.5px] bg-surface p-4 ${
        checked ? "border-primary" : "border-line"
      }`}
    >
      <div className="flex min-h-11 items-center gap-3.5">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-lt text-primary">
          <Glyph icon={icon} />
        </span>
        <h3 className="min-w-0 flex-1 text-base font-extrabold leading-snug text-ink">{title}</h3>
        <div
          className={`flex shrink-0 items-center gap-2.5 text-sm font-bold ${
            checked ? "text-success" : "text-ink-3"
          }`}
        >
          <Switch
            id={switchId}
            checked={checked}
            disabled={disabled}
            onChange={(e) => onCheckedChange(e.target.checked)}
            aria-label={title}
            aria-describedby={describedBy}
            className="scale-125 origin-right"
          />
          <span className="hidden min-w-[5.25rem] sm:inline" data-testid={`${testId}-state`}>
            {checked ? t("femme.professionals.access.on") : t("femme.professionals.access.off")}
          </span>
        </div>
      </div>
      <p className="m-0 text-sm leading-normal text-ink-2 sm:pl-[3.625rem]">{description}</p>
      {!checked ? whenOff : null}
      {always}
      {checked && children ? (
        <div className="flex flex-col gap-3 border-t border-line pt-3.5">{children}</div>
      ) : null}
    </section>
  );
}
