import { useTranslation } from "react-i18next";
import { StatusPill, type StatusTone } from "./StatusPill";

type Status = "OPEN" | "CLOSED" | "VOIDED";

const TONE: Record<Status, StatusTone> = {
  OPEN: "warning",
  CLOSED: "success",
  VOIDED: "neutral",
};

const LABEL_KEY: Record<Status, string> = {
  OPEN: "femme.serviceRecords.statusOpen",
  CLOSED: "femme.serviceRecords.statusClosed",
  VOIDED: "femme.serviceRecords.statusVoided",
};

/** Status shown next to the service-record title (Abierta / Cobrada / Anulada). */
export function ServiceRecordStatusPill({ status }: { status: Status }) {
  const { t } = useTranslation();
  return (
    <StatusPill tone={TONE[status]} data-testid="service-record-status" data-status={status}>
      {t(LABEL_KEY[status])}
    </StatusPill>
  );
}
