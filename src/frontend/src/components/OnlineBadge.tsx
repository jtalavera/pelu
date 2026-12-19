import { useTranslation } from "react-i18next";

/** RSV-07 criterio 1: marks a turno the client booked herself on the public page. */
export function OnlineBadge({ appointmentId, flush = false, compact = false }: { appointmentId: number; flush?: boolean; compact?: boolean }) {
  const { t } = useTranslation();
  // `compact`: just a dot (calendar cards too narrow for the word); the name stays for readers and the tooltip.
  if (compact) {
    return (
      <span
        role="img"
        data-testid={`online-badge-${appointmentId}`}
        title={t("femme.onlineRequests.badge")}
        aria-label={t("femme.onlineRequests.badge")}
        className="inline-block size-2 flex-none rounded-full bg-primary"
      />
    );
  }
  return (
    <span
      data-testid={`online-badge-${appointmentId}`}
      title={t("femme.onlineRequests.badge")}
      className={`${flush ? "" : "ml-1.5 "}inline-flex items-center whitespace-nowrap rounded-full bg-primary-lt px-1.5 text-[10px] font-extrabold uppercase tracking-wider text-primary`}
    >
      {t("femme.onlineRequests.badge")}
    </span>
  );
}
