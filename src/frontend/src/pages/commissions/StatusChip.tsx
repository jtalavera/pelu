import { useTranslation } from "react-i18next";
import type { OverviewStatus } from "../../api/commissions";
import { StatusPill, type StatusTone } from "../../components/StatusPill";

const TONE: Record<OverviewStatus, StatusTone> = {
  UNSETTLED: "warning",
  DRAFT: "info",
  APPROVED: "success",
  PAID: "neutral",
  NONE: "neutral",
};

/** «Sin liquidar», «Falta aprobar», «Lista para pagar», «Pagada»: the state of a professional in a period. */
export function StatusChip({ status }: { status: OverviewStatus }) {
  const { t } = useTranslation();
  return (
    <StatusPill tone={TONE[status]} data-testid="status-chip" data-status={status}>
      {t(`femme.commissions.status.${status}`)}
    </StatusPill>
  );
}
