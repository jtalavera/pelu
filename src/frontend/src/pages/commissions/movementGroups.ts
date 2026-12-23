import type { TFunction } from "i18next";
import type { EntryView } from "../../api/commissions";
import { formatPercent } from "./common";

/**
 * HU-COM-29: a sale whose commission was recalculated (or reassigned, or whose invoice was voided) leaves several
 * entries: the original, its reversal and the new one. They are shown as ONE movement with the commission that is
 * in force, and the others as its history.
 */
/**
 * What happens, money-wise, with a sale that ended up with no commission after it was already settled
 * (approved or paid): the reversal does not touch the settlement that holds the original, it is taken off
 * the professional's NEXT one. Without this, the row reads «Pagada · Gs. 0» and hides that Gs. X were paid.
 */
export type ReversalFollowUp =
  /** The reversal is still unsettled: it will be deducted from the next settlement. `amount` is positive. */
  | { kind: "PENDING"; amount: number }
  /** The reversal already sits in a later settlement (`settlementId`, in `status`). */
  | { kind: "DEDUCTED"; amount: number; settlementId: number; status: string };

export type MovementGroup = {
  key: string;
  /** What the row shows: the commission in force or, with none, the last one that existed. */
  rep: EntryView;
  /** The commission in force (a live invoice line), or null when everything was reversed. */
  current: EntryView | null;
  /** All the entries of the sale, oldest first (the reversal sits right after the line it undoes). */
  entries: EntryView[];
  /** What the sale really adds up to: reversals subtract what they undo. */
  net: number;
  retained: number;
  /** More than one entry: it has a history to show. */
  changed: boolean;
  /** Why the latest reversal happened (RECALCULATION, REASSIGNMENT, VOID, CORRECTION…), if any. */
  reason: string | null;
  /** Only for a sale left with no commission whose original was already settled; null otherwise. */
  followUp: ReversalFollowUp | null;
};

const CLOSED = ["APPROVED", "PAID"];

/** See {@link ReversalFollowUp}: null when everything stays inside one open settlement or nothing was settled. */
function followUpOf(sorted: EntryView[], current: EntryView | null): ReversalFollowUp | null {
  if (current) return null;
  const closedIds = new Set(
    sorted.filter((e) => e.sourceType === "INVOICE_LINE" && e.settlementStatus !== null && CLOSED.includes(e.settlementStatus)).map((e) => e.id),
  );
  if (closedIds.size === 0) return null;
  const undoing = sorted.filter((e) => e.sourceType === "REVERSAL" && e.reversesEntryId !== null && closedIds.has(e.reversesEntryId));
  if (undoing.length === 0) return null;
  const amount = Math.abs(undoing.reduce((sum, e) => sum + e.commissionAmount, 0));
  const pending = undoing.filter((e) => e.settlementId === null);
  if (pending.length > 0) return { kind: "PENDING", amount: Math.abs(pending.reduce((sum, e) => sum + e.commissionAmount, 0)) };
  const last = undoing[undoing.length - 1];
  return last.settlementId !== null ? { kind: "DEDUCTED", amount, settlementId: last.settlementId, status: last.settlementStatus ?? "DRAFT" } : null;
}

const byTime = (a: EntryView, b: EntryView) => {
  const d = Date.parse(a.accrualAt) - Date.parse(b.accrualAt);
  return d !== 0 ? d : a.id - b.id;
};

/** Groups the entries of one invoice line; adjustments and entries without a line stay on their own. */
export function groupMovements(entries: EntryView[]): MovementGroup[] {
  const buckets = new Map<string, EntryView[]>();
  for (const e of entries) {
    const grouped = e.invoiceLineId != null && (e.sourceType === "INVOICE_LINE" || e.sourceType === "REVERSAL");
    const key = grouped ? `line:${e.invoiceLineId}` : `entry:${e.id}`;
    const list = buckets.get(key);
    if (list) list.push(e);
    else buckets.set(key, [e]);
  }
  const groups: MovementGroup[] = [];
  for (const [key, list] of buckets) {
    const sorted = [...list].sort(byTime);
    const current = sorted.find((e) => e.sourceType === "INVOICE_LINE" && e.reassignable) ?? null;
    const lines = sorted.filter((e) => e.sourceType === "INVOICE_LINE");
    const rep = current ?? lines[lines.length - 1] ?? sorted[sorted.length - 1];
    const reversals = sorted.filter((e) => e.sourceType === "REVERSAL");
    groups.push({
      key,
      rep,
      current,
      entries: sorted,
      net: sorted.reduce((s, e) => s + e.commissionAmount, 0),
      retained: sorted.reduce((s, e) => s + e.retentionAmount, 0),
      changed: sorted.length > 1,
      reason: reversals.length > 0 ? (reversals[reversals.length - 1].reasonCode ?? null) : null,
      followUp: followUpOf(sorted, current),
    });
  }
  return groups;
}

/** The tag next to the item of a sale that has a history: why it changed. */
export function changeTag(t: TFunction, g: MovementGroup): string {
  const known = ["RECALCULATION", "REASSIGNMENT", "VOID", "CORRECTION"];
  return t(`femme.commissions.movements.group.tag.${g.reason && known.includes(g.reason) ? g.reason : "OTHER"}`);
}

/** «antes 40 %» / «antes Ana» / «comprobante anulado»: what the commission was before, in a few words. */
export function changeNote(t: TFunction, g: MovementGroup): string {
  if (!g.changed) return "";
  if (!g.current) return g.reason === "VOID" ? t("femme.commissions.movements.group.voided") : "";
  const before = [...g.entries].reverse().find((e) => e.sourceType === "INVOICE_LINE" && e.id !== g.current!.id);
  if (!before) return "";
  if (g.reason === "REASSIGNMENT") {
    return before.professionalName && before.professionalId !== g.current.professionalId
      ? t("femme.commissions.movements.group.before", { value: before.professionalName })
      : "";
  }
  if (g.reason === "RECALCULATION" && before.percentApplied !== null && before.percentApplied !== g.current.percentApplied) {
    return t("femme.commissions.movements.group.before", { value: formatPercent(before.percentApplied) });
  }
  return "";
}
