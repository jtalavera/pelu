import { useTranslation } from "react-i18next";

/** RSV-07 criterio 1: marks a turno the client booked herself on the public page. */
export function OnlineBadge({ appointmentId }: { appointmentId: number }) {
  const { t } = useTranslation();
  return (
    <span
      data-testid={`online-badge-${appointmentId}`}
      title={t("femme.onlineRequests.badge")}
      className="ml-1.5 inline-flex items-center whitespace-nowrap rounded-full bg-primary-lt px-1.5 text-[10px] font-extrabold uppercase tracking-wider text-primary"
    >
      {t("femme.onlineRequests.badge")}
    </span>
  );
}
