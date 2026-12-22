import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, FloatingDropdown, Input, Label, cn } from "@design-system";

export type SearchableSelectOption<T extends string | number> = {
  value: T;
  label: string;
};

type Props<T extends string | number> = {
  id: string;
  className?: string;
  labelSrOnly?: boolean;
  label: string;
  value: T | "";
  onChange: (value: T | "") => void;
  options: SearchableSelectOption<T>[];
  /** Prepends an extra option (e.g. “All” with value ""). */
  emptyOption?: { value: ""; label: string };
  filterPlaceholder: string;
  noResultsText: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  /**
   * A fixed last row of the list that creates a new record instead of picking one (HU-125:
   * «+ Nuevo cliente»). It stays at the bottom whatever the filter says; when something is typed it
   * reads `labelForQuery(typed)` («Crear cliente «Juana»») and `onSelect` receives that text.
   */
  createOption?: {
    label: string;
    labelForQuery: (query: string) => string;
    onSelect: (query: string) => void;
    testId?: string;
  };
};

function normalize(s: string): string {
  return s.trim().toLowerCase();
}

export function SearchableSelect<T extends string | number>({
  id,
  className,
  labelSrOnly,
  label,
  value,
  onChange,
  options,
  emptyOption,
  filterPlaceholder,
  noResultsText,
  invalid,
  disabled,
  describedBy,
  createOption,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  // Ref to the portaled floating panel so outside-click logic can exclude it.
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = `${id}-listbox`;

  const allRows: SearchableSelectOption<T | "">[] = useMemo(() => {
    const head = emptyOption ? [{ value: emptyOption.value as T | "", label: emptyOption.label }] : [];
    return [...head, ...options];
  }, [options, emptyOption]);

  const selectedLabel = useMemo(() => {
    if (value === "") {
      return emptyOption?.label ?? "";
    }
    const found = options.find((o) => o.value === value);
    return found?.label ?? "";
  }, [value, options, emptyOption]);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, []);

  useEffect(() => {
    // Sync displayed text from the selection prop when the dropdown is closed.
    if (!open && !disabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery(selectedLabel);
    }
  }, [selectedLabel, open, disabled]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    if (!q) return allRows;
    return allRows.filter((row) => normalize(row.label).includes(q));
  }, [allRows, query]);

  const showDropdown = open && !disabled;
  const singleFiltered = showDropdown && filtered.length === 1;

  const pickRow = useCallback(
    (row: SearchableSelectOption<T | "">) => {
      if (row.value === "") {
        onChange("" as T | "");
      } else {
        onChange(row.value as T);
      }
      setOpen(false);
      setQuery(
        row.value === ""
          ? emptyOption?.label ?? ""
          : options.find((o) => o.value === row.value)?.label ?? "",
      );
    },
    [onChange, emptyOption, options],
  );

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <Label htmlFor={id} className={labelSrOnly ? "sr-only" : undefined}>
        {label}
      </Label>
      <Input
        id={id}
        role="combobox"
        value={open ? query : selectedLabel}
        onChange={(e) => {
          const v = e.target.value;
          setQuery(v);
          setOpen(true);
        }}
        onFocus={() => {
          if (disabled) return;
          setQuery("");
          setOpen(true);
        }}
        onClick={() => {
          // A closed field that already has focus (e.g. after a dialog opened from the list closed)
          // gets no focus event: open the list on click as well.
          if (disabled || open) return;
          setQuery("");
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
            setQuery(selectedLabel);
            return;
          }
          if (e.key === "Enter") {
            if (showDropdown && filtered.length === 1) {
              e.preventDefault();
              pickRow(filtered[0]);
            }
          }
        }}
        placeholder={filterPlaceholder}
        autoComplete="off"
        disabled={disabled}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listId : undefined}
        aria-activedescendant={singleFiltered ? `${id}-option-0` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn(
          invalid &&
            "border-danger focus-visible:border-danger focus-visible:ring-danger/20",
        )}
      />
      <FloatingDropdown anchorRef={containerRef} open={showDropdown} ref={panelRef}>
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="w-full min-w-[12rem] rounded-md border border-line bg-surface shadow-lg max-h-72 overflow-y-auto"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ink-3" role="alert">
              {noResultsText}
            </li>
          ) : (
            filtered.map((row, index) => {
              const selected =
                row.value === "" ? value === "" : value === (row.value as unknown as T | "");
              const isOnlyMatch = singleFiltered && index === 0;
              return (
                <li
                  key={String(row.value)}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={selected}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className={cn(
                      "h-auto w-full justify-start whitespace-normal rounded-none px-3 py-2 text-left text-sm",
                      isOnlyMatch &&
                        "bg-page ring-1 ring-inset ring-line",
                    )}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickRow(row);
                    }}
                  >
                    {row.label}
                  </Button>
                </li>
              );
            })
          )}
          {createOption ? (
            <li
              id={`${id}-create`}
              role="option"
              aria-selected={false}
              className="sticky bottom-0 border-t border-line bg-surface"
            >
              <Button
                type="button"
                variant="ghost"
                data-testid={createOption.testId}
                className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-none px-3 py-2 text-left text-sm font-bold text-primary sm:h-auto sm:min-h-11"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const typed = query.trim();
                  setOpen(false);
                  setQuery(selectedLabel);
                  createOption.onSelect(typed);
                }}
              >
                {query.trim() ? createOption.labelForQuery(query.trim()) : createOption.label}
              </Button>
            </li>
          ) : null}
        </ul>
      </FloatingDropdown>
    </div>
  );
}
