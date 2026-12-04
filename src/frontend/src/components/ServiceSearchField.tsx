import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, FloatingDropdown, Input, Label, Spinner, Text } from "@design-system";
import { femmeJson } from "../api/femmeClient";
import { formatIntegerGs } from "../lib/formatMoney";

export type SalonServiceOption = {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryAccentKey: string;
  name: string;
  priceMinor: string | number;
  durationMinutes: number;
  active: boolean;
  /** HU-59: only PRODUCT items move stock. */
  kind?: "SERVICE" | "PRODUCT";
  /** HU-FTE-06: the service asks for a valid patch test (adding it needs the alert acknowledged). */
  requiresPatchTest?: boolean;
};

type Props = {
  value: SalonServiceOption | null;
  onChange: (service: SalonServiceOption | null) => void;
  id?: string;
  label?: string;
  /** Visually hide the label (it stays available to screen readers) — for dense row layouts. */
  labelSrOnly?: boolean;
  placeholder?: string;
  /** When set with `invalid`, links the input to a `FieldValidationError` id for accessibility. */
  errorDescribedById?: string;
  invalid?: boolean;
  /** Hide catalog prices in the suggestions (professionals never see money). */
  hidePrices?: boolean;
};

const DEBOUNCE_MS = 300;

function formatPriceGs(priceMinor: string | number): string {
  const n = Number(priceMinor);
  if (!Number.isFinite(n)) return "—";
  return formatIntegerGs(n);
}

/**
 * Dropdown order: every service first, then every product. Items of the same kind keep the order
 * the API returned them in (Array.prototype.sort is stable). A missing `kind` counts as a service.
 */
export function sortServicesBeforeProducts(items: SalonServiceOption[]): SalonServiceOption[] {
  const rank = (s: SalonServiceOption) => (s.kind === "PRODUCT" ? 1 : 0);
  return [...items].sort((a, b) => rank(a) - rank(b));
}

export function ServiceSearchField({
  value,
  onChange,
  id,
  label,
  labelSrOnly,
  placeholder,
  errorDescribedById,
  invalid,
  hidePrices = false,
}: Props) {
  const { t } = useTranslation();
  const inputId = id ?? "service-search-field";
  const labelText = label ?? t("femme.billing.invoice.lineServiceLabel");
  const placeholderText = placeholder ?? t("femme.billing.invoice.lineServicePlaceholder");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SalonServiceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Sync displayed text from the selection prop.
    if (value) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery(value.name);
    }
  }, [value]);

  // Without this, a debounce timer started right before unmount still fires afterwards and calls
  // setSearching/setResults on an unmounted component (surfaces as an unhandled rejection in tests
  // if a later test's environment has already been torn down by then).
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleQueryChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value;
    setQuery(v);
    if (value !== null) {
      onChange(null);
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void doSearch(v.trim());
    }, DEBOUNCE_MS);
  }

  async function doSearch(q: string) {
    setSearching(true);
    try {
      const url =
        q.length > 0
          ? `/api/services?q=${encodeURIComponent(q)}`
          : "/api/services";
      const data = await femmeJson<SalonServiceOption[]>(url);
      const list = Array.isArray(data) ? data : [];
      setResults(sortServicesBeforeProducts(list.filter((s) => s.active)));
      setOpen(true);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  function selectService(service: SalonServiceOption) {
    onChange(service);
    setQuery(service.name);
    setOpen(false);
    setResults([]);
  }

  const showDropdown = open;
  const describedByIds = [
    invalid && errorDescribedById ? errorDescribedById : null,
    showDropdown ? `${inputId}-listbox` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div ref={containerRef} className="relative w-full">
      <Label htmlFor={inputId} className={labelSrOnly ? "sr-only" : undefined}>
        {labelText}
      </Label>
      <div className="relative">
        <Input
          id={inputId}
          role="combobox"
          value={query}
          onChange={handleQueryChange}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            if (!showDropdown || searching) return;
            if (results.length === 1) {
              e.preventDefault();
              selectService(results[0]);
            }
          }}
          onFocus={() => {
            void doSearch(query.trim());
          }}
          placeholder={placeholderText}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? `${inputId}-listbox` : undefined}
          aria-describedby={describedByIds || undefined}
          aria-invalid={invalid || undefined}
          aria-label={labelText}
        />
        {searching ? (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            <Spinner size="sm" />
          </span>
        ) : null}
      </div>

      <FloatingDropdown anchorRef={containerRef} open={showDropdown} ref={panelRef}>
        <ul
          id={`${inputId}-listbox`}
          role="listbox"
          aria-label={labelText}
          className="w-full rounded-md border border-line bg-surface shadow-lg max-h-72 overflow-y-auto"
        >
          {results.length === 0 && !searching ? (
            <li className="px-3 py-2">
              <Text variant="muted" className="text-sm">
                {t("femme.billing.invoice.lineServiceNoResults")}
              </Text>
            </li>
          ) : null}
          {results.map((service) => {
            const metaParts = [
              service.categoryName,
              hidePrices
                ? null
                : t("femme.billing.invoice.lineServicePriceGs", {
                    amount: formatPriceGs(service.priceMinor),
                  }),
              t("femme.billing.invoice.lineServiceDuration", {
                minutes: service.durationMinutes,
              }),
            ].filter(Boolean) as string[];
            const lineTitle = [service.name, ...metaParts].join(" · ");
            return (
              <li key={service.id} role="option" aria-selected={false}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-11 w-full justify-start rounded-none px-3 py-2 text-sm"
                  onClick={() => selectService(service)}
                  title={lineTitle}
                >
                  <span className="block w-full min-w-0 truncate text-left text-sm leading-snug">
                    <span className="font-medium">{service.name}</span>
                    {metaParts.length > 0 ? (
                      <span className="text-[rgb(var(--color-muted-foreground))]">
                        {" · "}
                        {metaParts.join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      </FloatingDropdown>
    </div>
  );
}
