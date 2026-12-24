import { useTranslation } from "react-i18next";
import { PageSizeSelect, Pagination, Text } from "@design-system";

/**
 * HU-140 · Footer of the lists inside the client window (appointments, invoices): rows per page, the range and
 * the pager, the same pieces as every other paginated table. It sticks to the bottom of the window's scrolling
 * body, so it stays in sight however long the page is.
 *
 * `page` is zero-based, like the API.
 */
export function ClientListPager({
  page,
  pageSize,
  totalElements,
  totalPages,
  busy,
  onPage,
  onPageSize,
  testId,
}: {
  page: number;
  pageSize: number;
  totalElements: number;
  totalPages: number;
  busy: boolean;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  testId: string;
}) {
  const { t } = useTranslation();
  if (totalElements === 0) return null;
  const from = page * pageSize + 1;
  const to = Math.min(totalElements, (page + 1) * pageSize);
  return (
    <div
      data-testid={testId}
      aria-busy={busy}
      className="sticky -bottom-4 z-10 -mx-4 mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3"
    >
      <PageSizeSelect value={pageSize} onChange={onPageSize} label={t("femme.pagination.rowsPerPage")} />
      <Text variant="small" className="text-ink-3" data-testid={`${testId}-range`}>
        {t("femme.pagination.showingRange", { from, to, total: totalElements })}
      </Text>
      <Pagination
        className={busy ? "pointer-events-none opacity-60" : undefined}
        page={page + 1}
        pageCount={Math.max(totalPages, 1)}
        onPageChange={(p) => onPage(p - 1)}
        previousLabel={t("femme.pagination.previous")}
        nextLabel={t("femme.pagination.next")}
      />
    </div>
  );
}
