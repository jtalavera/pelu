import { useTranslation } from "react-i18next";
import { StatusPill, type StatusTone } from "./StatusPill";

export type BadgeStatus =
  | "PENDING"
  | "CONFIRMED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW"
  | "ACTIVE"
  | "INACTIVE"
  | "OPEN"
  | "CLOSED"
  | "VOIDED"
  | "SUSPENDED";

/** HU-86: each status has one of the five tones of `StatusPill`. */
const STATUS_TONE: Record<BadgeStatus, StatusTone> = {
  IN_PROGRESS: "info",
  CONFIRMED: "success",
  PENDING: "warning",
  CANCELLED: "danger",
  NO_SHOW: "neutral",
  COMPLETED: "success",
  ACTIVE: "success",
  INACTIVE: "neutral",
  OPEN: "success",
  CLOSED: "neutral",
  VOIDED: "neutral",
  SUSPENDED: "danger",
};

export function StatusBadge({ status }: { status: BadgeStatus | string }) {
  const { t } = useTranslation();
  const tone = STATUS_TONE[status as BadgeStatus] ?? "neutral";
  return <StatusPill tone={tone}>{t(`femme.status.${status}`, { defaultValue: status })}</StatusPill>;
}
