import type { ReactNode } from "react";
import { Switch } from "@design-system";
import { ProfessionalSectionCard } from "./ProfessionalSectionCard";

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

/**
 * HU-101 + HU-103: one way of signing in (PIN on the salon's device, or own email + password) as a section
 * card: icon · title and one-line explanation · switch, and the fields that the way needs below a divider.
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
  return (
    <ProfessionalSectionCard
      icon={icon}
      title={title}
      description={description}
      on={checked}
      testId={testId}
      right={
        <Switch
          id={switchId}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onCheckedChange(e.target.checked)}
          aria-label={title}
          aria-describedby={describedBy}
        />
      }
    >
      {!checked ? whenOff : null}
      {always}
      {checked ? children : null}
    </ProfessionalSectionCard>
  );
}
