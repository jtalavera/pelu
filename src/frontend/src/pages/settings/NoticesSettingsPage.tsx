import { useTranslation } from "react-i18next";
import { Text } from "@design-system";
import { ClientNoticesPanel } from "../../components/ClientNoticesPanel";

/** HU-106: Configuración → Avisos enviados — what went out to the clients (administrator only). */
export default function NoticesSettingsPage() {
  const { t } = useTranslation();
  return (
    <div data-testid="notices-settings-page">
      <Text variant="muted" className="mb-4">
        {t("femme.notices.lead")}
      </Text>
      <ClientNoticesPanel />
    </div>
  );
}
