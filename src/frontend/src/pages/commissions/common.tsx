import { withDisplayNames } from "../../lib/professionalDisplay";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StatusPill, type StatusTone } from "../../components/StatusPill";
import { femmeJson } from "../../api/femmeClient";

export type ProfessionalOption = { id: number; fullName: string; displayName?: string | null; active: boolean };

/** Tenant professionals (active and inactive) for filters and selectors. */
export function useProfessionals(): ProfessionalOption[] {
  const [list, setList] = useState<ProfessionalOption[]>([]);
  useEffect(() => {
    femmeJson<ProfessionalOption[]>("/api/professionals/options")
      .then((l) => setList(Array.isArray(l) ? withDisplayNames(l) : []))
      .catch(() => setList([]));
  }, []);
  return list;
}

/** "40,5 %" style percent label (es-PY decimals). */
export function formatPercent(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "—";
  return `${new Intl.NumberFormat("es-PY", { maximumFractionDigits: 2 }).format(n)} %`;
}

/** Accepts "40", "40,5" or "40.5"; returns the normalized "40.5" string or null when invalid. */
export function parsePercentInput(raw: string): string | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  if (n < 0 || n > 100) return null;
  return s;
}

export { todayYmd, oneMonthAgoYmd } from "../../lib/dateRange";

export function SettlementStatusBadge({ status }: { status: string | null }) {
  const { t } = useTranslation();
  const tone: StatusTone =
    status === "PAID" ? "success" : status === "APPROVED" ? "info" : status === "VOIDED" ? "neutral" : "warning";
  return (
    <StatusPill tone={tone} data-testid="settlement-status">
      {t(`femme.commissions.settlementStatus.${status ?? "UNSETTLED"}`)}
    </StatusPill>
  );
}

/** Same look as the design-system `DataTable`: small uppercase header over a hairline, 44 px rows. */
export const thClass =
  "px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wider text-ink-3 whitespace-nowrap border-b border-line";
export const tdClass = "px-2 py-2 align-middle";

export function TableWrap({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="w-full overflow-x-auto rounded-[var(--radius-xl)] border border-[var(--border-default)]"
      data-testid={testId}
    >
      <table className="min-w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-base font-medium text-[var(--color-ink)]">{children}</h3>;
}
