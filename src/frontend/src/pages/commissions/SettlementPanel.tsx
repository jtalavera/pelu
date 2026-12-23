import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, Modal, cn } from "@design-system";
import { ACTION_BUTTON } from "../../components/actionButtons";
import type { OverviewRow, SettlementDetail } from "../../api/commissions";
import { SettlementDetailView } from "./CommissionSettlementPage";

/**
 * HU-COM-35 / HU-COM-38 · Centered window of Liquidar: the detail of a settlement without leaving the list.
 * The header comes from the list row, so it shows at once; only the lines wait for the server.
 */
export function SettlementPanel({
  rows,
  openId,
  onSelect,
  onClose,
  onChanged,
  loader,
}: {
  /** The rows of the visible tab that have a settlement, in the order of the list (‹ › move along them). */
  rows: OverviewRow[];
  openId: number;
  onSelect: (id: number) => void;
  onClose: () => void;
  onChanged: (detail: SettlementDetail) => void;
  loader: (id: number) => Promise<SettlementDetail>;
}) {
  const { t } = useTranslation();
  const index = rows.findIndex((r) => r.settlementId === openId);
  const row = index >= 0 ? rows[index] : null;
  const prev = index > 0 ? rows[index - 1] : null;
  const next = index >= 0 && index < rows.length - 1 ? rows[index + 1] : null;
  const nav = "px-3";

  return (
    <Modal
      open
      onClose={onClose}
      title={row ? t("femme.commissions.liquidar.panel.title", { name: row.professionalName }) : t("femme.commissions.settlement.title", { id: openId, name: "" }).replace(/\s*·\s*$/, "")}
      className="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="secondary"
              className={cn(ACTION_BUTTON, nav)}
              disabled={!prev}
              aria-label={t("femme.commissions.liquidar.panel.prev")}
              data-testid="settlement-panel-prev"
              onClick={() => prev?.settlementId && onSelect(prev.settlementId)}
            >
              ‹ {t("femme.commissions.liquidar.panel.prevText")}
            </Button>
            {row && (
              <span className="min-w-14 text-center text-sm font-bold tabular-nums text-ink-2" data-testid="settlement-panel-position">
                {t("femme.commissions.liquidar.panel.position", { index: index + 1, total: rows.length })}
              </span>
            )}
            <Button
              type="button"
              variant="secondary"
              className={cn(ACTION_BUTTON, nav)}
              disabled={!next}
              aria-label={t("femme.commissions.liquidar.panel.next")}
              data-testid="settlement-panel-next"
              onClick={() => next?.settlementId && onSelect(next.settlementId)}
            >
              {t("femme.commissions.liquidar.panel.nextText")} ›
            </Button>
          </div>
          <Link
            to={`/app/commissions/settlements/${openId}`}
            className="inline-flex min-h-11 items-center text-sm font-bold text-primary underline underline-offset-4"
            data-testid="settlement-panel-fullpage"
          >
            {t("femme.commissions.liquidar.panel.fullPage")}
          </Link>
        </div>
      }
    >
      <div data-testid="settlement-panel" data-settlement={openId} className="flex flex-col gap-3">
        <SettlementDetailView
          id={openId}
          embedded
          preview={row ? { professionalName: row.professionalName, amount: row.amount, status: row.status } : undefined}
          onChanged={onChanged}
          loader={loader}
        />
      </div>
    </Modal>
  );
}
