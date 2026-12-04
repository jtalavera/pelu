import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "@design-system";
import { alertKinds, getClientAlerts, type AlertKind, type ClientAlerts } from "../api/patchTests";
import { useFeatureFlag } from "../hooks/useFeatureFlags";

type Props = {
  clientId: number | null | undefined;
  /** The service of this screen asks for a valid patch test: the «sin test» and «positivo» states count. */
  requiresTest: boolean;
  /** The client's own sheet: a positive test is always worth a banner, even without a service. */
  positiveAlways?: boolean;
  /** Bump to ask again (a test was just added, for instance). */
  refreshKey?: number;
  onLoaded?: (alerts: ClientAlerts) => void;
};

/**
 * HU-FTE-06 criterio 5: non-blocking banner with «Alergia registrada», «Sin test de parche vigente»
 * and «Test de parche positivo». It says only the TYPE — never who, when or what — and draws nothing
 * for the generic client, without the technical record, or on any failure (an alert is never a
 * reason to break the screen).
 */
export function PatchAlertBanner({ clientId, requiresTest, positiveAlways = false, refreshKey = 0, onLoaded }: Props) {
  const { t } = useTranslation();
  const enabled = useFeatureFlag("TECHNICAL_RECORD");
  const [alerts, setAlerts] = useState<ClientAlerts | null>(null);

  useEffect(() => {
    if (!enabled || clientId == null) {
      setAlerts(null);
      return;
    }
    let cancelled = false;
    getClientAlerts(clientId)
      .then((a) => {
        if (cancelled) return;
        setAlerts(a);
        onLoaded?.(a);
      })
      .catch(() => {
        if (!cancelled) setAlerts(null);
      });
    return () => {
      cancelled = true;
    };
    // onLoaded is a notification callback: its identity must not trigger a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, clientId, refreshKey]);

  if (!enabled || !alerts) return null;
  const kinds: AlertKind[] = alertKinds(alerts, requiresTest, positiveAlways);
  if (kinds.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="patch-alerts">
      {kinds.map((k) => (
        <Alert key={k} variant="warning" data-testid={`patch-alert-${k}`}>
          {t(`femme.patch.alerts.${k}`)}
        </Alert>
      ))}
    </div>
  );
}
