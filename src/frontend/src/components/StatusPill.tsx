import type { HTMLAttributes } from "react";
import { Badge, type BadgeProps } from "@design-system";

/**
 * HU-86: the five tones every status in the product uses. Same words, same colour on every screen:
 * success = finished well / in use · warning = something is missing but there is still time ·
 * danger = failed or needs action now · info = in progress, nothing to do · neutral = closed, no action left.
 */
export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const VARIANT: Record<StatusTone, NonNullable<BadgeProps["variant"]>> = {
  success: "success",
  warning: "warning",
  danger: "destructive",
  info: "info",
  neutral: "secondary",
};

type Props = HTMLAttributes<HTMLSpanElement> & { tone: StatusTone };

/** The one way a status is drawn: a 12 px bold pill with a coloured dot (the colour never goes alone). */
export function StatusPill({ tone, className, children, ...rest }: Props) {
  return (
    <Badge
      variant={VARIANT[tone]}
      className={`gap-1.5 whitespace-nowrap font-bold ${className ?? ""}`}
      data-status-tone={tone}
      {...rest}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </Badge>
  );
}
