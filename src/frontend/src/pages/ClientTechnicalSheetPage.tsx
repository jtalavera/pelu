import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Card, Heading } from "@design-system";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { useTour } from "../tour/useTour";
import { clientTechnicalSheetSteps } from "../tour/steps/clientTechnicalSheet";
import { ClientTechnicalSheetForm } from "../components/ClientTechnicalSheetForm";

/** HU-68 AC9: `/app/clients/:id/technical-sheet` — the professional's view of a client. */
export default function ClientTechnicalSheetPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const clientId = Number(id);

  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  useTour("client-technical-sheet", clientTechnicalSheetSteps, undefined, guidedTourEnabled);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Button
        type="button"
        variant="ghost"
        onClick={() => navigate("/app/clients")}
        className="self-start"
      >
        ← {t("femme.clients.backToList")}
      </Button>
      <div data-tour="technical-sheet-header">
        <Heading as="h1">{t("femme.clients.technicalSheet.title")}</Heading>
      </div>
      <Card className="p-4 sm:p-6">
        {Number.isFinite(clientId) ? (
          <ClientTechnicalSheetForm clientId={clientId} showClientName />
        ) : null}
      </Card>
    </div>
  );
}
