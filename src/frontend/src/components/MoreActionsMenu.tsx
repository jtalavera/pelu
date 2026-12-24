import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button, cn, FloatingDropdown } from "@design-system";
import { ACTION_BUTTON } from "./actionButtons";

export type MoreActionsItem = {
  /** Stable id (keyboard navigation and default `data-testid`). */
  id: string;
  /** Already translated. */
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Destructive action (e.g. cancel): red, and set apart by a separator. */
  destructive?: boolean;
  /** Marks the option whose panel is currently showing. */
  active?: boolean;
  /** Secondary line under the label. */
  hint?: string;
  testId?: string;
  hintTestId?: string;
};

export type MoreActionsMenuProps = {
  /** Visible trigger text, e.g. "Más acciones". Already translated. */
  label: string;
  items: MoreActionsItem[];
  /** Controlled open state (lets the parent close the menu from its own handlers). */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerTestId?: string;
  menuTestId?: string;
  /** Trigger click override (the parent decides what "press again" means). */
  onTriggerClick?: () => void;
  disabled?: boolean;
  className?: string;
  /** Icon-only trigger («⋯», 44 px round) for crowded rows; `label` stays as its accessible name. */
  compact?: boolean;
  /** With `compact`: the icon the trigger shows instead of «⋯» (e.g. a download arrow). */
  triggerIcon?: ReactNode;
  /** With `compact`: just the icon, without the round outline (it still has a 44 px touch target). */
  bare?: boolean;
  /** Width of the floating panel in px (default 264); wider for menus whose options carry a hint line. */
  menuWidth?: number;
  /** Line the floating panel up with the trigger's `start` (left, default) or `end` (right) edge. */
  menuAlign?: "start" | "end";
};

const MENU_WIDTH = 264;

export function IconChevronDown({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-4 shrink-0", className)}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * Labeled "Más acciones ▾" button that opens a floating menu with bordered, shadowed options, an
 * icon each and a hover state; destructive options sit last, in red, after a separator. Replaces
 * the bare "⋯" button so it reads as a button. Esc / outside click close it; ↑ ↓ move between
 * options. The panel is portalled (it flips above the trigger when there is no room below), so
 * modals and scroll containers never clip it.
 */
export function MoreActionsMenu({
  label,
  items,
  open,
  onOpenChange,
  triggerTestId,
  menuTestId,
  onTriggerClick,
  disabled,
  className,
  compact = false,
  triggerIcon,
  bare = false,
  menuWidth = MENU_WIDTH,
  menuAlign = "start",
}: MoreActionsMenuProps) {
  const menuId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onOpenChange(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    // Let the portal mount, then put focus on the first enabled option.
    const id = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open]);

  // Escape closes only the menu, even before focus has moved into it: capture phase on window, so a
  // dialog's own Escape handler (on document) never sees it and the dialog stays open.
  useEffect(() => {
    if (!open) return;
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onOpenChange(false);
      triggerRef.current?.focus();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [open, onOpenChange]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  const regular = items.filter((i) => !i.destructive);
  const destructive = items.filter((i) => i.destructive);

  const renderItem = (item: MoreActionsItem) => (
    <button
      key={item.id}
      type="button"
      role="menuitem"
      disabled={item.disabled}
      aria-pressed={item.active === undefined ? undefined : item.active}
      data-testid={item.testId ?? `more-action-${item.id}`}
      onClick={() => {
        onOpenChange(false);
        item.onSelect();
      }}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        "disabled:cursor-not-allowed disabled:opacity-50",
        item.destructive
          ? "text-danger hover:bg-danger/10"
          : "text-ink hover:bg-primary-lt",
        item.active && "bg-primary-lt",
      )}
    >
      {item.icon ? (
        <span aria-hidden className={cn("shrink-0", item.destructive ? "text-danger" : "text-ink-3")}>
          {item.icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        {item.label}
        {item.hint ? (
          <span data-testid={item.hintTestId} className="block text-xs font-normal text-ink-3">
            {item.hint}
          </span>
        ) : null}
      </span>
      {item.active ? (
        <span aria-hidden className="text-primary">
          ✓
        </span>
      ) : null}
    </button>
  );

  return (
    <div ref={anchorRef} className={cn("relative", className)}>
      <Button
        ref={triggerRef}
        type="button"
        variant={compact && bare ? "ghost" : "outline"}
        size="md"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        data-testid={triggerTestId}
        aria-label={compact ? label : undefined}
        onClick={onTriggerClick ?? (() => onOpenChange(!open))}
        className={cn(ACTION_BUTTON, compact && "w-11 px-0", compact && bare && "text-primary-dk hover:bg-primary-lt", open && "bg-primary-lt")}
      >
        {compact ? (
          <span aria-hidden className="text-xl leading-none">
            {triggerIcon ?? "⋯"}
          </span>
        ) : (
          <>
            {label}
            <IconChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </>
        )}
      </Button>
      <FloatingDropdown ref={panelRef} anchorRef={anchorRef} open={open} width={menuWidth} align={menuAlign}>
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          data-testid={menuTestId}
          onKeyDown={onKeyDown}
          className="flex flex-col gap-0.5 rounded-card border border-line bg-surface p-1.5 shadow-lg"
        >
          {regular.map(renderItem)}
          {regular.length > 0 && destructive.length > 0 ? (
            <div role="separator" className="mx-1.5 my-1 h-px bg-line" />
          ) : null}
          {destructive.map(renderItem)}
        </div>
      </FloatingDropdown>
    </div>
  );
}
