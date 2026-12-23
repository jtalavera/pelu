import { useTranslation } from "react-i18next";
import { Alert } from "@design-system";
import { useDateLocale } from "../../i18n/dateLocale";
import { formatParaguayDate } from "../../lib/paraguayDateTime";
import { todayYmd } from "./common";

/**
 * HU-COM-44: generating a settlement whose period has not ended yet. It is allowed, but what is sold from now until
 * the «To» date stays unsettled and cannot be settled in this period (the periods of a professional cannot overlap),
 * so it ends up in the next settlement. Says so before confirming; shows nothing for a period that already ended.
 */
export function FuturePeriodNote({ periodTo }: { periodTo: string | null | undefined }) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  if (!periodTo || periodTo <= todayYmd()) return null;
  return (
    <Alert variant="warning" data-testid="future-period-note">
      {t("femme.commissions.futurePeriod", { date: formatParaguayDate(`${periodTo}T12:00:00`, dateLocale) })}
    </Alert>
  );
}
