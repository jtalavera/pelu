import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useKeepScrollOnChange } from "../hooks/useKeepScrollOnChange";
import { createPortal } from "react-dom";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useFeatureFlag, useFeatureFlagsReady } from "../hooks/useFeatureFlags";
import { getRulesView } from "../api/commissions";
import { formatPercent } from "./commissions/common";
import { ItemRulesEditor } from "./commissions/ItemRulesEditor";
import { useTour } from "../tour/useTour";
import { productsSteps } from "../tour/steps/products";
import { servicesSteps } from "../tour/steps/services";
import {
  Alert,
  Badge,
  Button,
  Input,
  Label,
  Modal,
  Pagination,
  PageSizeSelect,
  Select,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
} from "@design-system";
import { downloadPriceListPdf } from "../api/downloadPriceListPdf";
import { femmeJson, femmePostJson, femmePutJson } from "../api/femmeClient";
import { translateApiError } from "../api/parseApiErrorMessage";
import { listServicesPaged } from "../api/services";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FieldValidationError } from "../components/FieldValidationError";
import { SearchInput } from "../components/ui/SearchInput";
import { useFilteredList } from "../hooks/useFilteredList";
import {
  CATEGORY_ACCENT_KEYS,
  type CategoryAccentKey,
  categoryAccentStyle,
} from "../util/categoryAccent";
import { formatGuaraniesGs } from "../lib/formatMoney";
import { maskMoneyInput, moneyDigitsOnly, parseMaskedMoney } from "../lib/moneyInputMask";
import { MoreActionsMenu } from "../components/MoreActionsMenu";
import { ACTION_BUTTON } from "../components/actionButtons";
import { ActionIcon } from "../components/actionIcons";
import { StatusPill } from "../components/StatusPill";

// ── Types ────────────────────────────────────────────────────────────────

type ItemKind = "SERVICE" | "PRODUCT";

/** HU-COM-40: where the % shown on a catalog row comes from. */
type AppliedCommission = {
  percent: number;
  source: "OWN" | "GROUP" | "GENERAL";
  groupName: string | null;
  exceptions: number;
};
const COMMISSION_PILL_VARIANT = { GENERAL: "secondary", GROUP: "info", OWN: "success" } as const;

type ServiceCategory = {
  id: number;
  name: string;
  active: boolean;
  accentKey: string;
  /** Catalog split: a category holds only SERVICE items or only PRODUCT items. */
  kind?: ItemKind;
};
type Tax = {
  id: number;
  name: string;
  rate: number;
  active: boolean;
};

type SalonService = {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryAccentKey: string;
  name: string;
  priceMinor: string | number;
  durationMinutes: number;
  active: boolean;
  taxId?: number | null;
  taxName?: string | null;
  taxRate?: number | null;
  /** HU-59: only PRODUCT items are synchronised to Stock. */
  kind?: ItemKind;
  sku?: string | null;
};

type ServicesDeactivateTarget =
  | { kind: "category"; item: ServiceCategory }
  | { kind: "service"; item: SalonService }
  | null;

/**
 * Catalog screen shared by "Servicios" (`kind="SERVICE"`) and "Productos" (`kind="PRODUCT"`). Each
 * screen only lists the items — and manages the categories — of its own kind.
 *
 * Copy comes from `femme.services.*`; the product screen overrides any key it needs under
 * `femme.products.*` (same sub-paths) and falls back to the services copy for the rest.
 */
export default function CatalogItemsPage({
  kind,
  actionsSlot,
  afterFilters,
  extrasReady = true,
}: {
  kind: ItemKind;
  /** Header slot of the Catalog screen: the "+ New" button and the "⋯" menu render into it. */
  actionsSlot?: HTMLElement | null;
  /** Shown between the search/category filters and the list (HU-134: the technical-record strip). */
  afterFilters?: ReactNode;
  /** HU-136: false while what `afterFilters` shows is still loading; the screen waits so everything draws together. */
  extrasReady?: boolean;
}) {
  const { t: translate } = useTranslation();
  const isProduct = kind === "PRODUCT";
  const t = useMemo(() => {
    const raw = translate as unknown as (keys: string | string[], opts?: unknown) => string;
    const fn = (key: string, opts?: unknown): string => {
      if (isProduct && key.startsWith("femme.services.")) {
        return raw([`femme.products.${key.slice("femme.services.".length)}`, key], opts);
      }
      return raw(key, opts);
    };
    return fn as unknown as TFunction;
  }, [translate, isProduct]);
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  useTour(
    isProduct ? "products" : "services",
    isProduct ? productsSteps : servicesSteps,
    undefined,
    guidedTourEnabled,
  );
  /** Categories live in a dialog opened from the "⋯" menu (catalog redesign). */
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  /** "Más opciones" of the item form: tax (and SKU for products). */
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [services, setServices] = useState<SalonService[]>([]);
  const [taxes, setTaxes] = useState<Tax[]>([]);

  const [categoryFilterId, setCategoryFilterId] = useState<string>("all");
  /** Client-side quick filter: list order is always active first when "all". */
  // Catalog redesign: no status filter — inactive items stay in the list (greyed, after the active ones).
  const serviceStatusFilter = "all" as const;

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryEditing, setCategoryEditing] = useState<ServiceCategory | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categoryAccentKey, setCategoryAccentKey] = useState<CategoryAccentKey>("stone");
  const [categoryNameError, setCategoryNameError] = useState<string | null>(null);
  const [categorySaveError, setCategorySaveError] = useState<string | null>(null);
  const [categorySaving, setCategorySaving] = useState(false);

  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [serviceTab, setServiceTab] = useState<"details" | "commission">("details");
  // HU-COM-02: «Comisión» section + warning on items without a general percent (ADMIN only).
  const commissionsEnabled = useFeatureFlag("COMMISSIONS");
  const flagsReady = useFeatureFlagsReady();
  // HU-133: the screen is drawn once, when the list AND the % of each item are in (not list first, % afterwards).
  const [commissionsLoaded, setCommissionsLoaded] = useState(false);
  // HU-COM-40: the % each item really pays (its own, its group's or the general one of its kind).
  const [appliedCommission, setAppliedCommission] = useState<Map<number, AppliedCommission>>(new Map());
  useEffect(() => {
    if (!flagsReady) return;
    if (!commissionsEnabled) {
      setAppliedCommission(new Map());
      setCommissionsLoaded(true);
      return;
    }
    getRulesView(kind)
      .then((view) => {
        const applied = new Map<number, AppliedCommission>();
        for (const category of view.categories) {
          for (const item of category.items) {
            applied.set(item.serviceId, {
              percent: item.standardPercent,
              source: item.ownStandard ? "OWN" : item.inheritedFrom === "GROUP" ? "GROUP" : "GENERAL",
              groupName: item.inheritedGroupName,
              exceptions: item.exceptions.length,
            });
          }
        }
        setAppliedCommission(applied);
      })
      .catch(() => setAppliedCommission(new Map()))
      .finally(() => setCommissionsLoaded(true));
  }, [flagsReady, commissionsEnabled, serviceModalOpen, kind]);
  const [serviceEditing, setServiceEditing] = useState<SalonService | null>(null);
  const [serviceName, setServiceName] = useState("");
  const [serviceCategoryId, setServiceCategoryId] = useState<string>("");
  const [serviceTaxId, setServiceTaxId] = useState<string>("");
  const [servicePrice, setServicePrice] = useState("");
  const [serviceDuration, setServiceDuration] = useState("");
  const [serviceSku, setServiceSku] = useState("");
  const [serviceFieldError, setServiceFieldError] = useState<{
    name?: string;
    categoryId?: string;
    price?: string;
    duration?: string;
  } | null>(null);
  const [serviceSaveError, setServiceSaveError] = useState<string | null>(null);
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceReactivating, setServiceReactivating] = useState(false);
  const [activatingCategoryId, setActivatingCategoryId] = useState<number | null>(null);

  const [priceListDownloading, setPriceListDownloading] = useState(false);
  const [priceListError, setPriceListError] = useState<string | null>(null);

  const [deactivateTarget, setDeactivateTarget] = useState<ServicesDeactivateTarget>(null);
  const [editSuccess, setEditSuccess] = useState(false);
  const [createSuccess, setCreateSuccess] = useState(false);
  /** Saving an edit closes the form and says so here, on the list screen. */
  const [updateSuccess, setUpdateSuccess] = useState(false);
  const [serviceStatusSuccess, setServiceStatusSuccess] = useState<"activated" | "deactivated" | null>(
    null,
  );

  // ── Server-side pagination for services tab ──────────────────────────────
  type SvcPage = { content: SalonService[]; page: number; size: number; totalElements: number; totalPages: number };
  const [svcPageData, setSvcPageData] = useState<SvcPage | null>(null);
  const [svcPageLoading, setSvcPageLoading] = useState(false);
  const [svcPage, setSvcPage] = useState(0); // 0-based
  const [svcPageSize, setSvcPageSize] = useState(10);
  const [svcReloadTick, setSvcReloadTick] = useState(0);
  const svcDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [serviceSearchQuery, setServiceSearchQuery] = useState("");
  const keepScroll = useKeepScrollOnChange([categoryFilterId, serviceSearchQuery, svcPage, svcPageSize, svcPageData]);
  // ─────────────────────────────────────────────────────────────────────────

  const activeCategories = useMemo(() => categories.filter((c) => c.active), [categories]);

  /** Active categories plus the current service's category when editing (so inactive category still appears). */
  const serviceCategorySelectOptions = useMemo(() => {
    return categories.filter(
      (c) => c.active || (serviceEditing !== null && c.id === serviceEditing.categoryId),
    );
  }, [categories, serviceEditing]);

  /** Active taxes plus the currently assigned tax when editing. */
  const serviceTaxSelectOptions = useMemo(() => {
    return taxes.filter(
      (tx) => tx.active || (serviceEditing?.taxId != null && tx.id === serviceEditing.taxId),
    );
  }, [taxes, serviceEditing]);

  const load = useCallback(async () => {
    // Only the initial mount shows the full-page spinner (loading starts true); subsequent
    // calls (e.g. after a category action) refresh categories/taxes quietly in the background.
    setError(null);
    try {
      const [cats, svcs, txs] = await Promise.all([
        femmeJson<ServiceCategory[]>(`/api/service-categories?kind=${kind}`),
        femmeJson<SalonService[]>(`/api/services?kind=${kind}`),
        femmeJson<Tax[]>("/api/taxes"),
      ]);
      setCategories(Array.isArray(cats) ? cats : []);
      setServices(Array.isArray(svcs) ? svcs : []);
      setTaxes(Array.isArray(txs) ? txs : []);
    } catch {
      setError(t("femme.services.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t, kind]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // When taxes finish loading while a new-service dialog is already open, auto-select IVA 10%
  useEffect(() => {
    if (serviceModalOpen && !serviceEditing && serviceTaxId === "" && taxes.length > 0) {
      const defaultTax =
        taxes.find((tx) => tx.active && tx.rate === 10) ?? taxes.find((tx) => tx.active);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (defaultTax) setServiceTaxId(String(defaultTax.id));
    }
  }, [taxes, serviceModalOpen, serviceEditing, serviceTaxId]);

  // ── Paged services loader ─────────────────────────────────────────────────
  const loadPagedServices = useCallback(
    async (
      categoryId: string,
      status: "all" | "active" | "inactive",
      q: string,
      page: number,
      size: number,
    ) => {
      setSvcPageLoading(true);
      try {
        const data = await listServicesPaged<SalonService>({
          categoryId: categoryId !== "all" ? Number(categoryId) : undefined,
          active: status === "all" ? undefined : status === "active",
          kind,
          q: q.trim() || undefined,
          page,
          size,
        });
        setSvcPageData(data);
      } catch (err) {
        setError(translateApiError(err, t, "femme.services.loadError"));
      } finally {
        setSvcPageLoading(false);
      }
    },
    [t, kind],
  );

  // Only typing in the search box waits (so it does not ask on every key); the first load and every other change go now.
  const lastSearchRef = useRef(serviceSearchQuery);
  useEffect(() => {
    if (svcDebounceRef.current) clearTimeout(svcDebounceRef.current);
    const delay = lastSearchRef.current !== serviceSearchQuery ? 350 : 0;
    lastSearchRef.current = serviceSearchQuery;
    svcDebounceRef.current = setTimeout(() => {
      void loadPagedServices(
        categoryFilterId,
        serviceStatusFilter,
        serviceSearchQuery,
        svcPage,
        svcPageSize,
      );
    }, delay);
    return () => {
      if (svcDebounceRef.current) clearTimeout(svcDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilterId, serviceStatusFilter, serviceSearchQuery, svcPage, svcPageSize, svcReloadTick, loadPagedServices]);
  // ─────────────────────────────────────────────────────────────────────────

  function handleCategoryPill(val: string) {
    setCategoryFilterId(val);
    setSvcPage(0);
  }

  function openNewCategory() {
    setCategoryEditing(null);
    setCategoryName("");
    setCategoryAccentKey("stone");
    setCategoryNameError(null);
    setCategorySaveError(null);
    setEditSuccess(false);
    setCategoryModalOpen(true);
  }

  async function saveCategory() {
    setCategoryNameError(null);
    setCategorySaveError(null);
    if (!categoryName.trim()) {
      setCategoryNameError(t("femme.services.categories.nameRequired"));
      return;
    }
    setCategorySaving(true);
    try {
      const payload = { name: categoryName.trim(), accentKey: categoryAccentKey, kind };
      const wasEdit = categoryEditing !== null;
      if (categoryEditing) {
        await femmePutJson<ServiceCategory>(
          `/api/service-categories/${categoryEditing.id}`,
          payload,
        );
      } else {
        await femmePostJson<ServiceCategory>("/api/service-categories", payload);
      }
      if (wasEdit) {
        // Keep the modal open so the success message shows in the edit form itself,
        // not on the main table page behind it.
        setEditSuccess(true);
      } else {
        setCategoryModalOpen(false);
      }
      await load();
      setSvcReloadTick((n) => n + 1);
    } catch (e) {
      setCategorySaveError(translateApiError(e, t, "femme.services.saveError"));
    } finally {
      setCategorySaving(false);
    }
  }

  function requestDeactivateCategory(c: ServiceCategory) {
    setDeactivateTarget({ kind: "category", item: c });
  }

  async function activateCategoryFromList(c: ServiceCategory) {
    setActivatingCategoryId(c.id);
    setError(null);
    try {
      await femmePostJson(`/api/service-categories/${c.id}/activate`, {});
      await load();
      setSvcReloadTick((n) => n + 1);
    } catch (e) {
      setError(translateApiError(e, t, "femme.services.saveError"));
    } finally {
      setActivatingCategoryId(null);
    }
  }

  function openNewService() {
    const defaultTax =
      taxes.find((tx) => tx.active && tx.rate === 10) ?? taxes.find((tx) => tx.active);
    setServiceEditing(null);
    setServiceName("");
    setServiceCategoryId(activeCategories[0]?.id ? String(activeCategories[0].id) : "");
    setServiceTaxId(defaultTax ? String(defaultTax.id) : "");
    setServicePrice("");
    setServiceDuration("");
    setServiceSku("");
    setServiceFieldError(null);
    setServiceSaveError(null);
    setEditSuccess(false);
    dismissServicePageSuccess();
    setServiceTab("details");
    setMoreOptionsOpen(false);
    setServiceModalOpen(true);
  }

  function dismissServicePageSuccess() {
    setCreateSuccess(false);
    setUpdateSuccess(false);
    setServiceStatusSuccess(null);
  }

  /** Issue #217: "Descargar lista de precios" — active items of this screen's kind (services or products), as a PDF. */
  async function handleDownloadPriceList() {
    setPriceListError(null);
    setPriceListDownloading(true);
    try {
      await downloadPriceListPdf(kind);
    } catch (e) {
      setPriceListError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setPriceListDownloading(false);
    }
  }

  async function saveService() {
    setServiceFieldError(null);
    setServiceSaveError(null);
    dismissServicePageSuccess();
    const nameTrim = serviceName.trim();
    const categoryId = serviceCategoryId.trim();
    const price = moneyDigitsOnly(servicePrice) ? parseMaskedMoney(servicePrice) : null;
    const duration = Number(serviceDuration.trim());
    const nextErr: NonNullable<typeof serviceFieldError> = {};
    if (!nameTrim) nextErr.name = t("femme.services.services.nameRequired");
    if (!categoryId) nextErr.categoryId = t("femme.services.services.categoryRequired");
    if (price == null) nextErr.price = t("femme.services.services.priceInvalid");
    // Products have no duration (the field is hidden); the API still stores a minimum of 1.
    if (!isProduct && (!Number.isFinite(duration) || duration < 1)) {
      nextErr.duration = t("femme.services.services.durationInvalid");
    }
    if (Object.keys(nextErr).length > 0) {
      setServiceFieldError(nextErr);
      return;
    }

    setServiceSaving(true);
    try {
      const payload = {
        name: nameTrim,
        categoryId: Number(categoryId),
        priceMinor: price,
        durationMinutes: isProduct ? (serviceEditing?.durationMinutes ?? 1) : duration,
        taxId: serviceTaxId ? Number(serviceTaxId) : null,
        kind,
        sku: serviceSku.trim() || null,
      };
      const wasEdit = serviceEditing !== null;
      if (serviceEditing) {
        await femmePutJson<SalonService>(`/api/services/${serviceEditing.id}`, payload);
      } else {
        await femmePostJson<SalonService>("/api/services", payload);
      }
      // Saved (new or edited): the form closes and the success message shows on the list screen.
      setServiceModalOpen(false);
      if (wasEdit) setUpdateSuccess(true);
      else setCreateSuccess(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      // A service doesn't affect categories/taxes — refresh only the services table.
      setSvcReloadTick((n) => n + 1);
    } catch (e) {
      setServiceSaveError(translateApiError(e, t, "femme.services.saveError"));
    } finally {
      setServiceSaving(false);
    }
  }

  function requestDeactivateService(s: SalonService) {
    setDeactivateTarget({ kind: "service", item: s });
  }

  async function activateSalonServiceFromList(s: SalonService) {
    setError(null);
    setCreateSuccess(false);
    try {
      await femmePostJson(`/api/services/${s.id}/activate`, {});
      // A service doesn't affect categories/taxes — refresh only the services table.
      setSvcReloadTick((n) => n + 1);
      setServiceStatusSuccess("activated");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(translateApiError(e, t, "femme.services.saveError"));
    }
  }

  async function activateSalonServiceFromModal() {
    if (!serviceEditing) return;
    setServiceReactivating(true);
    setServiceSaveError(null);
    try {
      const updated = await femmePostJson<SalonService>(
        `/api/services/${serviceEditing.id}/activate`,
        {},
      );
      setServiceEditing(updated);
      // A service doesn't affect categories/taxes — refresh only the services table.
      setSvcReloadTick((n) => n + 1);
    } catch (e) {
      setServiceSaveError(translateApiError(e, t, "femme.services.saveError"));
    } finally {
      setServiceReactivating(false);
    }
  }

  async function confirmDeactivateTarget() {
    const target = deactivateTarget;
    if (!target) return;
    setDeactivateTarget(null);
    setCreateSuccess(false);
    try {
      if (target.kind === "category") {
        await femmePostJson<ServiceCategory>(
          `/api/service-categories/${target.item.id}/deactivate`,
          {},
        );
        // Categories affect the service form's category list — refresh it.
        await load();
      } else {
        await femmePostJson<SalonService>(`/api/services/${target.item.id}/deactivate`, {});
      }
      setSvcReloadTick((n) => n + 1);
      if (target.kind === "service") {
        setServiceStatusSuccess("deactivated");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      setError(translateApiError(e, t, "femme.services.saveError"));
    }
  }

  const filterOptions = useMemo(() => {
    return [
      { value: "all", label: t("femme.services.filter.allCategories") },
      ...activeCategories.map((c) => ({ value: String(c.id), label: c.name })),
    ];
  }, [activeCategories, t]);

  // Services tab is now server-side paginated; svcPageData holds the current page.
  // The `services` state (full list) is kept for the categories-tab service count badge.
  const svcContent = svcPageData?.content ?? [];
  const svcTotalElements = svcPageData?.totalElements ?? 0;
  const svcTotalPages = svcPageData?.totalPages ?? 1;
  const svcShowingFrom = svcTotalElements === 0 ? 0 : svcPage * svcPageSize + 1;
  const svcShowingTo = Math.min((svcPage + 1) * svcPageSize, svcTotalElements);

  const categoryFilterFields = useMemo(() => ["name"] as (keyof ServiceCategory)[], []);
  const {
    query: categorySearchQuery,
    setQuery: setCategorySearchQuery,
    filtered: categoriesTextFiltered,
    highlight: highlightCategory,
  } = useFilteredList<ServiceCategory>({
    items: categories,
    fields: categoryFilterFields,
  });

  function openEditCategory(c: ServiceCategory) {
    setCategoryEditing(c);
    setCategoryName(c.name);
    setCategoryAccentKey(
      CATEGORY_ACCENT_KEYS.includes(c.accentKey as CategoryAccentKey)
        ? (c.accentKey as CategoryAccentKey)
        : "stone",
    );
    setCategoryNameError(null);
    setCategorySaveError(null);
    setEditSuccess(false);
    setCategoryModalOpen(true);
  }

  function openEditService(s: SalonService) {
    setServiceEditing(s);
    setServiceName(s.name);
    setServiceCategoryId(String(s.categoryId));
    setServiceTaxId(s.taxId != null ? String(s.taxId) : "");
    const priceVal =
      typeof s.priceMinor === "number"
        ? s.priceMinor
        : Number(String(s.priceMinor ?? "").trim());
    setServicePrice(Number.isFinite(priceVal) ? maskMoneyInput(String(priceVal)) : "");
    setServiceDuration(String(s.durationMinutes));
    setServiceSku(s.sku ?? "");
    setServiceFieldError(null);
    setServiceSaveError(null);
    setEditSuccess(false);
    dismissServicePageSuccess();
    setServiceTab("details");
    setMoreOptionsOpen(false);
    setServiceModalOpen(true);
  }

  const onRowKeyOpenService = (s: SalonService) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openEditService(s);
    }
  };

  const onRowKeyOpenCategory = (c: ServiceCategory) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openEditCategory(c);
    }
  };

  const categoriasOrdenadas = useMemo(
    () =>
      [...categoriesTextFiltered].sort((a, b) => {
        if (a.active === b.active) return 0;
        return a.active ? -1 : 1;
      }),
    [categoriesTextFiltered],
  );

  // One spinner for the first draw: the lists of the page, the first page of the services and the commission %.
  if (loading || !flagsReady || !commissionsLoaded || !extrasReady || (!svcPageData && !error)) {
    return (
      <div style={{ display: "flex", minHeight: "40vh", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <Spinner size="lg" />
        <Text>{t("femme.services.loading")}</Text>
      </div>
    );
  }

  // ── Shared style constants ────────────────────────────────────────────────
  // Matches the search input's text size (SearchInput.tsx) so the page-header message
  // boxes read as a smaller, secondary element instead of competing with the table.
  const pageAlertStyle: React.CSSProperties = { fontSize: 12, padding: "8px 12px" };

  const pillBase: React.CSSProperties = {
    padding: "5px 12px",
    borderRadius: "var(--radius-pill)",
    fontSize: 11,
    cursor: "pointer",
    border: "var(--border-default)",
    background: "var(--color-white)",
    color: "var(--color-ink-2)",
    whiteSpace: "nowrap",
  };

  const pillActive: React.CSSProperties = {
    ...pillBase,
    background: "var(--color-rose-lt)",
    borderColor: "var(--color-rose-md)",
    color: "var(--color-rose-dk)",
    fontWeight: 500,
  };

  const actionsNode = (
    <div data-tour="services-header" className="flex items-center gap-2">
      <Button
        type="button"
        variant="primary"
        className={ACTION_BUTTON}
        data-tour="services-add"
        data-testid="catalog-new-button"
        onClick={openNewService}
      >
        {t("femme.services.services.addNew")}
      </Button>
      <MoreActionsMenu
        label={t("femme.catalog.moreActions")}
        open={moreOpen}
        onOpenChange={setMoreOpen}
        triggerTestId="catalog-more-trigger"
        menuTestId="catalog-more-menu"
        items={[
          {
            id: "price-list",
            testId: "catalog-more-item-price-list",
            icon: <ActionIcon name="download" />,
            label: priceListDownloading
              ? t("femme.services.priceList.downloading")
              : t("femme.services.priceList.downloadButton"),
            disabled: priceListDownloading,
            onSelect: () => void handleDownloadPriceList(),
          },
          {
            id: "categories",
            testId: "catalog-more-item-categories",
            icon: <ActionIcon name="tag" />,
            label: t("femme.catalog.manageCategories"),
            onSelect: () => setCategoriesOpen(true),
          },
        ]}
      />
    </div>
  );

  return (
    <div ref={keepScroll} className="flex min-w-0 flex-col">
      {/* ── Actions: "+ New" and "⋯" (rendered into the Catalog header) ── */}
      {actionsSlot === undefined ? (
        <div className="mb-3 flex justify-end">{actionsNode}</div>
      ) : actionsSlot ? (
        createPortal(actionsNode, actionsSlot)
      ) : null}

      {/* ── Success / Error ── */}
      {(createSuccess || updateSuccess || serviceStatusSuccess || error || priceListError) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {createSuccess && (
            <Alert variant="success" style={pageAlertStyle}>
              {t("femme.services.createSuccess")}
            </Alert>
          )}
          {updateSuccess && (
            <Alert variant="success" style={pageAlertStyle} data-testid="catalog-update-success">
              {t("femme.services.editSuccess")}
            </Alert>
          )}
          {serviceStatusSuccess && (
            <Alert variant="success" style={pageAlertStyle}>
              {serviceStatusSuccess === "activated"
                ? t("femme.services.activateSuccess")
                : t("femme.services.deactivateSuccess")}
            </Alert>
          )}
          {error && (
            <Alert variant="destructive" title={t("femme.services.errorTitle")} style={pageAlertStyle}>
              {error}
            </Alert>
          )}
          {priceListError && (
            <Alert
              variant="destructive"
              title={t("femme.services.errorTitle")}
              style={pageAlertStyle}
              data-testid="price-list-error"
            >
              {priceListError}
            </Alert>
          )}
        </div>
      )}

      {/* ── Services tab ── */}
      <div>
        <div data-tour="services-list">
          {/* Toolbar */}
          <div
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 12,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <SearchInput
              data-tour="services-search"
              id="services-list-filter"
              value={serviceSearchQuery}
              onChange={(q) => { setServiceSearchQuery(q); setSvcPage(0); }}
              placeholder={t("femme.services.services.searchInlinePlaceholder")}
              resultCount={svcTotalElements}
              totalCount={services.length}
              maxWidth={480}
              style={{ flex: 1, minWidth: "min(100%, 320px)" }}
            />
            <div data-tour="services-filters" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {filterOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                style={categoryFilterId === o.value ? pillActive : pillBase}
                onClick={() => handleCategoryPill(o.value)}
              >
                {o.label}
              </button>
            ))}
            </div>
          </div>

          {afterFilters ? <div style={{ marginBottom: 12 }}>{afterFilters}</div> : null}

          {/* Items list */}
          {svcPageLoading && !svcPageData ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "20px 0" }}>
              <Spinner size="sm" />
              <Text>{t("femme.services.loading")}</Text>
            </div>
          ) : (
            <div
              data-tour="services-list"
              data-testid="catalog-items-list"
              className="overflow-hidden rounded-card border border-line bg-surface"
            >
              {svcTotalElements === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-ink-3">
                  {services.length === 0
                    ? t("femme.services.services.emptyBody")
                    : t("femme.listFilter.noMatches")}
                </div>
              ) : (
                <ul className="flex flex-col px-1 sm:px-2">
                  {svcContent.map((s, index) => {
                    const anterior = svcContent[index - 1];
                    const hayCambioDeEstado = index > 0 && anterior.active === true && s.active === false;
                    const detail = [
                      s.categoryName,
                      isProduct ? s.sku : `${s.durationMinutes} min`,
                      formatGuaraniesGs(s.priceMinor),
                      s.active ? null : t("femme.status.INACTIVE"),
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <Fragment key={s.id}>
                        {hayCambioDeEstado ? (
                          <li className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-ink-3">
                            {t("femme.services.services.separatorInactive")}
                          </li>
                        ) : null}
                        <li
                          role="button"
                          tabIndex={0}
                          aria-label={t("femme.services.services.openEdit", { name: s.name })}
                          data-testid={`svc-row-${s.id}`}
                          data-active={s.active ? "true" : "false"}
                          onClick={() => openEditService(s)}
                          onKeyDown={onRowKeyOpenService(s)}
                          className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0 hover:bg-bg"
                        >
                          <span
                            aria-hidden="true"
                            className="cat-ic size-2.5 shrink-0 rounded-full"
                            style={{ background: categoryAccentStyle(s.categoryAccentKey).color }}
                          />
                          <div className={`min-w-0 flex-1 ${s.active ? "" : "opacity-60"}`}>
                            <div className="break-words font-semibold text-ink">
                              {s.name}
                              {commissionsEnabled && s.active && appliedCommission.has(s.id)
                                ? (() => {
                                    const applied = appliedCommission.get(s.id)!;
                                    const percent = formatPercent(applied.percent);
                                    const source = t(`femme.commissions.catalog.source.${applied.source}`, {
                                      group: applied.groupName ?? "",
                                    });
                                    return (
                                      <>
                                        <Badge
                                          variant={COMMISSION_PILL_VARIANT[applied.source]}
                                          className="ml-2 align-middle text-xs font-bold"
                                          data-testid={`svc-commission-${s.id}`}
                                          data-source={applied.source}
                                          title={t("femme.commissions.catalog.pillTitle", { percent, source })}
                                          aria-label={t("femme.commissions.catalog.pillAria", { percent, source })}
                                        >
                                          {percent}
                                        </Badge>
                                        {applied.exceptions > 0 ? (
                                          <span
                                            className="ml-2 align-middle text-xs font-normal text-ink-3"
                                            data-testid={`svc-commission-exceptions-${s.id}`}
                                            title={t("femme.commissions.catalog.exceptionsTitle")}
                                          >
                                            {t("femme.commissions.catalog.exceptions", { count: applied.exceptions })}
                                          </span>
                                        ) : null}
                                      </>
                                    );
                                  })()
                                : null}
                            </div>
                            <div className="break-words text-sm text-ink-3">{detail}</div>
                          </div>
                          <div
                            className="shrink-0"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <Switch
                              className="min-h-11 min-w-11 justify-center"
                              checked={s.active}
                              aria-label={t("femme.catalog.toggleAria", { name: s.name })}
                              data-testid={`svc-switch-${s.id}`}
                              onChange={() =>
                                s.active ? requestDeactivateService(s) : void activateSalonServiceFromList(s)
                              }
                            />
                          </div>
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              )}
              {commissionsEnabled && appliedCommission.size > 0 ? (
                <div
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 text-xs text-ink-2"
                  data-testid="catalog-commission-legend"
                >
                  <span className="font-bold text-ink">{t("femme.commissions.catalog.legendTitle")}:</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-xs font-bold">%</Badge>
                    {t(`femme.commissions.catalog.legendGeneral_${kind}`)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Badge variant="info" className="text-xs font-bold">%</Badge>
                    {t("femme.commissions.catalog.legendGroup")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Badge variant="success" className="text-xs font-bold">%</Badge>
                    {t("femme.commissions.catalog.legendOwn")}
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </div>
        {/* ── Pagination footer ── */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderTop: "var(--border-default)", marginTop: 8 }}
        >
          <PageSizeSelect
            value={svcPageSize}
            onChange={(s) => { setSvcPageSize(s); setSvcPage(0); }}
            label={t("femme.pagination.rowsPerPage")}
          />
          <Text variant="small" className="text-[var(--color-ink-3)]">
            {t("femme.pagination.showingRange", { from: svcShowingFrom, to: svcShowingTo, total: svcTotalElements })}
          </Text>
          <Pagination
            page={svcPage + 1}
            pageCount={Math.max(1, svcTotalPages)}
            onPageChange={(p) => setSvcPage(p - 1)}
            previousLabel={t("femme.pagination.previous")}
            nextLabel={t("femme.pagination.next")}
          />
        </div>
      </div>

      {/* ── Categories dialog ── */}
      <Modal
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
        title={t("femme.catalog.manageCategories")}
      >
        <div data-testid="catalog-categories-dialog">
          <div
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 12,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <Button
              type="button"
              variant="primary"
              className="min-h-11"
              data-tour="services-add-category"
              data-testid="catalog-add-category"
              onClick={openNewCategory}
            >
              {t("femme.services.categories.addNew")}
            </Button>
            <SearchInput
              id="categories-list-filter"
              value={categorySearchQuery}
              onChange={setCategorySearchQuery}
              placeholder={t("femme.services.categories.searchInlinePlaceholder")}
              resultCount={categoriesTextFiltered.length}
              totalCount={categories.length}
            />
          </div>
          {categories.length === 0 && (
            <div
              style={{
                padding: "20px 0",
                textAlign: "center",
                fontSize: 12,
                color: "var(--color-ink-3)",
              }}
            >
              {t("femme.services.categories.emptyBody")}
            </div>
          )}
          {categories.length > 0 && categoriesTextFiltered.length === 0 && (
            <div
              style={{
                padding: "20px 0",
                textAlign: "center",
                fontSize: 12,
                color: "var(--color-ink-3)",
              }}
            >
              {t("femme.listFilter.noMatches")}
            </div>
          )}
          {categoriesTextFiltered.length > 0 ? (
          <div className="min-w-0 overflow-x-auto">
            <table
              style={{
                width: "100%",
                borderCollapse: "separate",
                borderSpacing: "0 8px",
              }}
            >
              <tbody>
                {categoriasOrdenadas.map((c, index) => {
                  const ic = categoryAccentStyle(c.accentKey);
                  const anterior = categoriasOrdenadas[index - 1];
                  const hayCambioDeEstado =
                    index > 0 &&
                    anterior.active === true &&
                    c.active === false;
                  const svcCount = services.filter((s) => s.categoryId === c.id).length;
                  return (
                    <Fragment key={c.id}>
                      {hayCambioDeEstado ? (
                        <tr>
                          <td
                            colSpan={4}
                            style={{
                              padding: "6px 14px",
                              fontSize: 10,
                              fontWeight: 500,
                              letterSpacing: "0.06em",
                              textTransform: "uppercase",
                              color: "var(--color-ink-3)",
                              background: "var(--color-stone)",
                              borderBottom: "0.5px solid var(--color-stone-md)",
                            }}
                          >
                            {t("femme.services.categories.separatorInactive")}
                          </td>
                        </tr>
                      ) : null}
                      {(
                        <tr
                          className={!c.active ? "row-inactive row-inactive-bg" : ""}
                          role="button"
                          tabIndex={0}
                          aria-label={t("femme.services.categories.openEdit", { name: c.name })}
                          data-testid={`cat-row-${c.id}`}
                          onClick={() => openEditCategory(c)}
                          onKeyDown={onRowKeyOpenCategory(c)}
                          style={
                            c.active
                              ? {
                                  background: "var(--color-white)",
                                  border: "var(--border-default)",
                                  borderRadius: "var(--radius-lg)",
                                  cursor: "pointer",
                                }
                              : { cursor: "pointer" }
                          }
                        >
                          <td style={{ padding: "14px 16px", verticalAlign: "middle", width: 52 }}>
                            <div
                              className="cat-ic cell-icon"
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: "var(--radius-md)",
                                background: c.active ? ic.bg : "var(--color-stone-md)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              <div
                                style={{
                                  width: 16,
                                  height: 16,
                                  borderRadius: 3,
                                  background: c.active ? ic.color : "var(--color-stone-md)",
                                }}
                              />
                            </div>
                          </td>
                          <td style={{ padding: "14px 16px", verticalAlign: "middle", minWidth: 0 }}>
                            <div
                              className="cell-name"
                              style={{
                                fontSize: 13,
                                fontWeight: 500,
                                color: "var(--color-ink)",
                              }}
                            >
                              {highlightCategory(c.name)}
                            </div>
                            <div
                              className="cell-meta"
                              style={{ fontSize: 11, marginTop: 4, color: "var(--color-ink-3)" }}
                            >
                              {t("femme.services.categories.serviceCount", { count: svcCount })}
                            </div>
                          </td>
                          <td
                            style={{
                              padding: "14px 16px",
                              verticalAlign: "middle",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <StatusPill tone={c.active ? "success" : "neutral"}>
                              {c.active
                                ? t("femme.services.categories.statusBadgeActive")
                                : t("femme.services.categories.statusBadgeInactive")}
                            </StatusPill>
                          </td>
                          <td
                            style={{
                              padding: "14px 16px",
                              verticalAlign: "middle",
                              textAlign: "right",
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {c.active ? (
                              <button
                                type="button"
                                onClick={() => requestDeactivateCategory(c)}
                                data-testid={`cat-deactivate-${c.id}`}
                                style={{
                                  padding: "5px 12px",
                                  borderRadius: "var(--radius-md)",
                                  fontSize: 12,
                                  cursor: "pointer",
                                  border: "0.5px solid var(--color-stone-md)",
                                  background: "transparent",
                                  color: "var(--color-ink-3)",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {t("femme.services.categories.deactivateShort")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void activateCategoryFromList(c)}
                                disabled={activatingCategoryId === c.id}
                                data-testid={`cat-activate-${c.id}`}
                                style={{
                                  padding: "5px 12px",
                                  borderRadius: "var(--radius-md)",
                                  fontSize: 12,
                                  cursor: "pointer",
                                  border: "0.5px solid var(--color-rose-md)",
                                  background: "transparent",
                                  color: "var(--color-rose)",
                                  whiteSpace: "nowrap",
                                  opacity: activatingCategoryId === c.id ? 0.6 : 1,
                                }}
                              >
                                {activatingCategoryId === c.id
                                  ? t("femme.services.saving")
                                  : t("femme.services.categories.activateShort")}
                              </button>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title={
          categoryEditing
            ? t("femme.services.categories.editTitle")
            : t("femme.services.categories.addTitle")
        }
      >
        <div className="flex flex-col gap-4">
          {editSuccess ? (
            <Alert variant="success">{t("femme.services.editSuccess")}</Alert>
          ) : null}
          {categorySaveError ? (
            <Alert variant="destructive" title={t("femme.services.errorTitle")}>
              {categorySaveError}
            </Alert>
          ) : null}
          <div>
            <Label htmlFor="cat-name">{t("femme.services.categories.name")}</Label>
            <Input
              id="cat-name"
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              aria-invalid={categoryNameError ? "true" : "false"}
              aria-describedby={categoryNameError ? "cat-name-err" : undefined}
            />
            <FieldValidationError id="cat-name-err">{categoryNameError}</FieldValidationError>
          </div>
          <fieldset className="min-w-0 border-0 p-0">
            <legend
              className="mb-2 text-sm font-medium"
              style={{ color: "var(--color-ink)" }}
            >
              {t("femme.services.categories.accent.label")}
            </legend>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={t("femme.services.categories.accent.groupLabel")}
            >
              {CATEGORY_ACCENT_KEYS.map((key) => {
                const sw = categoryAccentStyle(key);
                const selected = categoryAccentKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-md border-2 p-1 transition-colors"
                    style={{
                      borderColor: selected ? sw.color : "var(--color-stone-md)",
                      background: "var(--color-white)",
                    }}
                    aria-pressed={selected}
                    aria-label={t(`femme.services.categories.accent.${key}`)}
                    onClick={() => setCategoryAccentKey(key)}
                  >
                    <span
                      className="flex size-8 items-center justify-center rounded-sm"
                      style={{ background: sw.bg }}
                    >
                      <span
                        className="block rounded-sm"
                        style={{ width: 14, height: 14, background: sw.color }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setCategoryModalOpen(false)} className="min-h-11">
              {t("femme.services.cancel")}
            </Button>
            <Button type="button" onClick={saveCategory} disabled={categorySaving} className="min-h-11">
              {categorySaving ? t("femme.services.saving") : t("femme.services.save")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title={
          serviceEditing
            ? t("femme.services.services.editTitle")
            : t("femme.services.services.addTitle")
        }
      >
        <div className="flex flex-col gap-4">
          {editSuccess ? (
            <Alert variant="success">{t("femme.services.editSuccess")}</Alert>
          ) : null}
          {serviceSaveError ? (
            <Alert variant="destructive" title={t("femme.services.errorTitle")}>
              {serviceSaveError}
            </Alert>
          ) : null}

          {serviceEditing ? (
            serviceEditing.active ? (
              <div
                data-testid="catalog-item-status-row"
                data-status="ACTIVE"
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <span className="inline-flex min-h-8 items-center gap-2 rounded-full bg-success-lt px-3 py-1 text-sm font-semibold text-success">
                  <span aria-hidden className="size-2 rounded-full bg-success" />
                  <span className="sr-only">{t("femme.services.services.statusLabel")}:</span>
                  {t("femme.status.ACTIVE")}
                </span>
                <Text variant="muted" className="text-sm">
                  {t("femme.services.services.activeHint")}
                </Text>
              </div>
            ) : (
              <div
                data-testid="catalog-item-status-row"
                data-status="INACTIVE"
                className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-lt px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-semibold text-ink">
                    <span className="sr-only">{t("femme.services.services.statusLabel")}:</span>
                    {t("femme.services.services.inactiveTitle")}
                  </span>
                  <Text variant="muted" className="text-sm">
                    {t("femme.services.services.inactiveHint")}
                  </Text>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-fit shrink-0 min-h-11 border-success text-success hover:bg-success/10"
                  disabled={serviceReactivating}
                  onClick={() => void activateSalonServiceFromModal()}
                >
                  {serviceReactivating
                    ? t("femme.services.saving")
                    : t("femme.services.services.activate")}
                </Button>
              </div>
            )
          ) : null}

          {(() => {
            const detailsPanel = (
              <div className="flex flex-col gap-4">
                <div>
                  <Label htmlFor="svc-name">{t("femme.services.services.name")}</Label>
                  <Input
                    id="svc-name"
                    value={serviceName}
                    onChange={(e) => setServiceName(e.target.value)}
                    aria-invalid={serviceFieldError?.name ? "true" : "false"}
                    aria-describedby={serviceFieldError?.name ? "svc-name-err" : undefined}
                  />
                  <FieldValidationError id="svc-name-err">{serviceFieldError?.name}</FieldValidationError>
                </div>

                <div>
                  <Label htmlFor="svc-cat">{t("femme.services.services.category")}</Label>
                  <Select
                    id="svc-cat"
                    value={serviceCategoryId}
                    onChange={(e) => setServiceCategoryId(e.target.value)}
                    aria-invalid={serviceFieldError?.categoryId ? "true" : "false"}
                    aria-describedby={serviceFieldError?.categoryId ? "svc-cat-err" : undefined}
                  >
                    <option value="">{t("femme.services.services.categoryPlaceholder")}</option>
                    {serviceCategorySelectOptions.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                        {!c.active ? ` ${t("femme.services.categories.inactive")}` : ""}
                      </option>
                    ))}
                  </Select>
                  <FieldValidationError id="svc-cat-err">{serviceFieldError?.categoryId}</FieldValidationError>
                </div>

                <div className={isProduct ? undefined : "grid gap-4 sm:grid-cols-2"}>
                  <div>
                    <Label htmlFor="svc-price">{t("femme.services.services.price")}</Label>
                    <Input
                      id="svc-price"
                      inputMode="numeric"
                      value={servicePrice}
                      onChange={(e) => setServicePrice(maskMoneyInput(e.target.value))}
                      aria-invalid={serviceFieldError?.price ? "true" : "false"}
                      aria-describedby={serviceFieldError?.price ? "svc-price-err" : undefined}
                    />
                    <FieldValidationError id="svc-price-err">{serviceFieldError?.price}</FieldValidationError>
                  </div>
                  {isProduct ? null : (
                    <div>
                      <Label htmlFor="svc-duration">{t("femme.services.services.duration")}</Label>
                      <Input
                        id="svc-duration"
                        inputMode="numeric"
                        value={serviceDuration}
                        onChange={(e) => setServiceDuration(e.target.value)}
                        aria-invalid={serviceFieldError?.duration ? "true" : "false"}
                        aria-describedby={serviceFieldError?.duration ? "svc-duration-err" : undefined}
                      />
                      <FieldValidationError id="svc-duration-err">{serviceFieldError?.duration}</FieldValidationError>
                    </div>
                  )}
                </div>

                {/* Catalog redesign: tax (and the optional SKU of products) are rarely changed. */}
                <div className="border-t border-line">
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center justify-between text-left font-bold text-ink"
                    aria-expanded={moreOptionsOpen}
                    aria-controls="svc-more-options"
                    data-testid="svc-more-options-toggle"
                    onClick={() => setMoreOptionsOpen((o) => !o)}
                  >
                    {t("femme.catalog.moreOptions")}
                    <span aria-hidden className={`text-ink-3 transition-transform ${moreOptionsOpen ? "rotate-180" : ""}`}>
                      ⌄
                    </span>
                  </button>
                  {moreOptionsOpen ? (
                    <div id="svc-more-options" className="flex flex-col gap-4 pb-2">
                  {/* HU-59: optional SKU (products only — only products go to Stock). */}
                  {isProduct ? (
                    <div>
                      <Label htmlFor="svc-sku">{t("femme.services.services.sku")}</Label>
                      <Input
                        id="svc-sku"
                        value={serviceSku}
                        maxLength={64}
                        placeholder={t("femme.services.services.skuPlaceholder")}
                        onChange={(e) => setServiceSku(e.target.value)}
                      />
                    </div>
                  ) : null}

                  <div>
                    <Label htmlFor="svc-tax">{t("femme.services.services.tax")}</Label>
                    <Select
                      id="svc-tax"
                      value={serviceTaxId}
                      onChange={(e) => setServiceTaxId(e.target.value)}
                    >
                      <option value="">{t("femme.services.services.taxPlaceholder")}</option>
                      {serviceTaxSelectOptions.map((tx) => (
                        <option key={tx.id} value={String(tx.id)}>
                          {tx.name} ({tx.rate}%)
                        </option>
                      ))}
                    </Select>
                  </div>

                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
                  <Button type="button" variant="secondary" onClick={() => setServiceModalOpen(false)} className="min-h-11">
                    {t("femme.services.cancel")}
                  </Button>
                  <Button type="button" onClick={saveService} disabled={serviceSaving} className="min-h-11">
                    {serviceSaving ? t("femme.services.saving") : t("femme.services.save")}
                  </Button>
                </div>
              </div>
            );
            if (!(serviceEditing && commissionsEnabled)) return detailsPanel;
            return (
              <Tabs
                value={serviceTab}
                onValueChange={(v) => setServiceTab(v as "details" | "commission")}
              >
                <TabsList aria-label={t("femme.services.services.tabs.ariaLabel")}>
                  <TabsTrigger value="details" data-testid="svc-tab-details">
                    {t("femme.services.services.tabs.details")}
                  </TabsTrigger>
                  <TabsTrigger value="commission" data-testid="svc-tab-commission">
                    {t("femme.services.services.tabs.commission")}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="details" data-testid="svc-panel-details">
                  {detailsPanel}
                </TabsContent>
                <TabsContent value="commission" data-testid="svc-panel-commission">
                  <section aria-labelledby="svc-commission-title" className="flex flex-col gap-2">
                    <h3 id="svc-commission-title" className="sr-only">
                      {t("femme.commissions.rules.sectionTitle")}
                    </h3>
                    <ItemRulesEditor serviceId={serviceEditing.id} />
                  </section>
                </TabsContent>
              </Tabs>
            );
          })()}
        </div>
      </Modal>

      {deactivateTarget ? (
        <ConfirmDialog
          open
          title={t(
            deactivateTarget.kind === "category"
              ? "femme.services.categories.deactivateDialogTitle"
              : "femme.services.services.deactivateDialogTitle",
          )}
          description={t(
            deactivateTarget.kind === "category"
              ? "femme.services.categories.deactivateDialogDescription"
              : "femme.services.services.deactivateDialogDescription",
            { name: deactivateTarget.item.name },
          )}
          cancelLabel={t("femme.services.cancel")}
          confirmLabel={t(
            deactivateTarget.kind === "category"
              ? "femme.services.categories.deactivate"
              : "femme.services.services.deactivate",
          )}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={() => void confirmDeactivateTarget()}
        />
      ) : null}
    </div>
  );
}

