import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, FloatingDropdown, Input, Label, Spinner, Text } from "@design-system";
import { femmeJson } from "../api/femmeClient";

type Client = {
  id: number;
  fullName: string;
  phone: string | null;
  email: string | null;
  ruc: string | null;
  identityDocumentNumber?: string | null;
  identityDocumentType?: string | null;
  taxpayerType?: string | null;
  /** Razón social for invoices when it differs from the name. */
  businessName?: string | null;
  active?: boolean;
};

export type ClientSelection =
  | { type: "client"; client: Client }
  | { type: "occasional" }
  | null;

type Props = {
  value: ClientSelection;
  onChange: (selection: ClientSelection) => void;
  onCreateNew?: (query: string) => void;
  id?: string;
  /** Defaults to femme.clients.inlineSearch.label */
  label?: string;
  /** Defaults to femme.clients.inlineSearch.placeholder */
  placeholder?: string;
  /** Hides the "occasional client" option — for flows that require a real client record. */
  hideOccasional?: boolean;
  /** Restricts search results to active clients only (e.g. invoice issuance). */
  activeOnly?: boolean;
  /** Hides the "Selected client: …" line (for forms that already show the client's data below). */
  hideSelectedSummary?: boolean;
};

const DEBOUNCE_MS = 300;

export function ClientSearchField({
  value,
  onChange,
  onCreateNew,
  id,
  label,
  placeholder,
  hideOccasional,
  activeOnly,
  hideSelectedSummary,
}: Props) {
  const { t } = useTranslation();
  const inputId = id ?? "client-search-field";
  const labelText = label ?? t("femme.clients.inlineSearch.label");
  const placeholderText = placeholder ?? t("femme.clients.inlineSearch.placeholder");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Client[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // Ref to the portaled floating panel so outside-click logic can exclude it.
  const panelRef = useRef<HTMLDivElement>(null);

  // Sync from selection only when a concrete selection is set (not when cleared — user may be typing).
  useEffect(() => {
    if (value?.type === "client") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery(value.client.fullName);
    } else if (value?.type === "occasional") {
      setQuery(t("femme.clients.inlineSearch.occasional"));
    }
  }, [value, t]);

  // Without this, a debounce timer started right before unmount still fires afterwards and calls
  // setSearching/setResults on an unmounted component (surfaces as an unhandled rejection in tests
  // if a later test's environment has already been torn down by then).
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Close dropdown when clicking outside (both the container and the floating panel).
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
    // Clear selection when user types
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
      const params = new URLSearchParams();
      if (q.length > 0) params.set("q", q);
      if (activeOnly) params.set("active", "true");
      const qs = params.toString();
      const url = qs.length > 0 ? `/api/clients?${qs}` : "/api/clients";
      const data = await femmeJson<Client[]>(url);
      setResults(Array.isArray(data) ? data : []);
      setOpen(true);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  function selectClient(client: Client) {
    onChange({ type: "client", client });
    setQuery(client.fullName);
    setOpen(false);
    setResults([]);
  }

  function selectOccasional() {
    onChange({ type: "occasional" });
    setQuery(t("femme.clients.inlineSearch.occasional"));
    setOpen(false);
    setResults([]);
  }

  const showDropdown = open;

  return (
    <div ref={containerRef} className="relative w-full">
      <Label htmlFor={inputId}>{labelText}</Label>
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
              selectClient(results[0]);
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
          aria-label={labelText}
        />
        {searching ? (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            <Spinner size="sm" />
          </span>
        ) : null}
      </div>

      {value?.type === "client" && !hideSelectedSummary ? (
        <Text variant="muted" className="mt-1 text-sm" aria-live="polite">
          {t("femme.clients.inlineSearch.selected")}: <strong>{value.client.fullName}</strong>
          {value.client.phone ? ` · ${value.client.phone}` : ""}
          {value.client.ruc
            ? ` · ${t("femme.clients.ruc")} ${value.client.ruc}`
            : ""}
        </Text>
      ) : null}

      <FloatingDropdown anchorRef={containerRef} open={showDropdown} ref={panelRef}>
        <ul
          id={`${inputId}-listbox`}
          role="listbox"
          aria-label={labelText}
          className="w-full rounded-md border border-line bg-surface shadow-lg max-h-72 overflow-y-auto"
        >
          {onCreateNew ? (
            <li className="border-b border-[rgb(var(--color-border))]">
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start rounded-none px-3 py-2 text-sm"
                onClick={() => {
                  setOpen(false);
                  onCreateNew(query.trim());
                }}
              >
                + {t("femme.clients.inlineSearch.createNew")}
              </Button>
            </li>
          ) : null}
          {!hideOccasional ? (
            <li className="border-b border-[rgb(var(--color-border))]">
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start rounded-none px-3 py-2 text-sm"
                onClick={selectOccasional}
              >
                {t("femme.clients.inlineSearch.occasional")}
              </Button>
            </li>
          ) : null}
          {results.length === 0 && !searching ? (
            <li className="px-3 py-2">
              <Text variant="muted" className="text-sm">
                {t("femme.clients.inlineSearch.noResults")}
              </Text>
            </li>
          ) : null}
          {results.map((client) => {
            const metaParts = [
              client.active === false ? t("femme.status.INACTIVE") : null,
              client.phone,
              client.ruc ? `${t("femme.clients.ruc")} ${client.ruc}` : null,
            ].filter(Boolean) as string[];
            const lineTitle = [client.fullName, ...metaParts].join(" · ");
            return (
              <li key={client.id} role="option" aria-selected={false}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-11 w-full justify-start rounded-none px-3 py-2 text-sm"
                  onClick={() => selectClient(client)}
                  title={lineTitle}
                >
                  <span className="block w-full min-w-0 truncate text-left text-sm leading-snug">
                    <span className="font-medium">{client.fullName}</span>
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
