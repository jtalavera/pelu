import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal } from "@design-system";
import { getTechnicalEntries } from "../api/technicalRecord";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { registerTechnicalChargeGate } from "../lib/technicalChargeGate";
import { ACTION_BUTTON } from "./actionButtons";

/**
 * HU-FTE-01 criterio 8: mounted once in the shell. Before a ficha is charged it asks for the ficha's
 * technical record and, when the salon turned «Avisar si falta el registro técnico antes de cobrar»
 * on and some service has none, shows a dismissible warning that lists them. «Cobrar igual» goes on,
 * «Completar el registro» stays on the ficha. It never blocks: any failure lets the charge go on.
 */
export function TechnicalChargeGateHost() {
  const { t } = useTranslation();
  const enabled = useFeatureFlag("TECHNICAL_RECORD");
  const [missing, setMissing] = useState<string[] | null>(null);
  const resolver = useRef<((go: boolean) => void) | null>(null);

  useEffect(() => {
    if (!enabled) {
      registerTechnicalChargeGate(null);
      return;
    }
    registerTechnicalChargeGate(async (serviceRecordId) => {
      const view = await getTechnicalEntries(serviceRecordId);
      const lacking = view.slots.filter((s) => s.entryId === null);
      if (!view.warnBeforeCharge || view.serviceRecordStatus !== "OPEN" || lacking.length === 0) {
        return true;
      }
      return new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setMissing(lacking.map((s) => `${s.serviceName} · ${s.professionalName}`));
      });
    });
    return () => registerTechnicalChargeGate(null);
  }, [enabled]);

  function answer(go: boolean) {
    resolver.current?.(go);
    resolver.current = null;
    setMissing(null);
  }

  return (
    <Modal
      open={missing !== null}
      onClose={() => answer(false)}
      title={t("femme.technical.chargeWarning.title")}
      description={t("femme.technical.chargeWarning.text")}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            className={`${ACTION_BUTTON} w-full sm:w-auto`}
            data-testid="technical-charge-complete"
            onClick={() => answer(false)}
          >
            {t("femme.technical.chargeWarning.complete")}
          </Button>
          <Button
            type="button"
            className={`${ACTION_BUTTON} w-full sm:w-auto`}
            data-testid="technical-charge-anyway"
            onClick={() => answer(true)}
          >
            {t("femme.technical.chargeWarning.chargeAnyway")}
          </Button>
        </>
      }
    >
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-ink" data-testid="technical-charge-missing">
        {(missing ?? []).map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </Modal>
  );
}
