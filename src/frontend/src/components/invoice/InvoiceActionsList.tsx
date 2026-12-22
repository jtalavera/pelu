import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@design-system";

export type InvoiceActionItem = {
  key: string;
  /** Already translated. */
  label: string;
  /** One line that says what the option does. Already translated. */
  hint: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  testId: string;
  hintTestId?: string;
  onSelect: () => void;
};

/**
 * HU-126: the «⋯» options as the first screen of the invoice's bottom sheet: icon, name and one line
 * that says what each does; the destructive ones come last, in red, after a separator. Same roles as
 * the floating menu it replaces (`menu` / `menuitem`), ↑ ↓ move between options.
 */
export function InvoiceActionsList({
  items,
  testId,
}: {
  items: InvoiceActionItem[];
  testId: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const regular = items.filter((i) => !i.destructive);
  const destructive = items.filter((i) => i.destructive);

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const renderItem = (item: InvoiceActionItem) => (
    <li key={item.key} role="none">
      <button
        type="button"
        role="menuitem"
        disabled={item.disabled}
        data-testid={item.testId}
        onClick={item.onSelect}
        className={cn(
          "flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          "disabled:cursor-not-allowed disabled:opacity-50",
          item.destructive ? "hover:bg-danger/10" : "hover:bg-primary-lt",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full",
            item.destructive ? "bg-danger/10 text-danger" : "bg-primary-lt text-primary",
          )}
        >
          {item.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm font-bold", item.destructive ? "text-danger" : "text-ink")}>
            {item.label}
          </span>
          <span data-testid={item.hintTestId} className="block text-xs font-normal text-ink-3">
            {item.hint}
          </span>
        </span>
        <span aria-hidden className="shrink-0 text-lg text-ink-3">
          ›
        </span>
      </button>
    </li>
  );

  return (
    <ul
      ref={listRef}
      role="menu"
      data-testid={testId}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-col gap-1"
    >
      {regular.map(renderItem)}
      {destructive.length > 0 ? (
        <>
          <li role="separator" className="my-1 border-t border-line" />
          {destructive.map(renderItem)}
        </>
      ) : null}
    </ul>
  );
}
