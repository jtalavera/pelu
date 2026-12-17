import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  Alert,
  Button,
  DataTable,
  Input,
  Label,
  Modal,
  PageSizeSelect,
  Pagination,
  Select,
  Spinner,
  Text,
} from "@design-system";
import {
  createTenant,
  createTenantAdmin,
  listTenantAdmins,
  listTenantsPaged,
  listTiers,
  resendTenantUserInvitation,
  updateTenant,
  updateTenantStatus,
  updateTenantUserStatus,
  type PlatformTenant,
  type TenantStatus,
  type TenantUser,
  type TierOption,
} from "../api/platformTenants";
import { translateApiError, parseApiErrorMessage } from "../api/parseApiErrorMessage";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FieldValidationError } from "../components/FieldValidationError";
import { StatusBadge } from "../components/StatusBadge";
import { useDateLocale } from "../i18n/dateLocale";
import { TenantBookingAddressSection } from "../components/TenantBookingAddressSection";
import { TenantFiscalDataSection } from "../components/TenantFiscalDataSection";
import { TenantStockSection } from "../components/TenantStockSection";
import { TenantEditNav, TenantEditPanel, type TenantEditSectionId } from "../components/TenantEditNav";
import { openImpersonationInNewTab } from "../auth/impersonation";

type FormErrors = {
  name?: string;
  domain?: string;
  tier?: string;
} | null;

/**
 * HU-37/HU-39 (Épica B — Gestión de Tenants): Platform Admin creates tenants and sees them appear
 * immediately in this listing (AC-6), and can search the (paged, server-side) listing by name or
 * domain (HU-39 AC-2). The search box follows the app's "form onSubmit + type=submit button"
 * convention so Enter triggers search the same as clicking the button, with no duplicate
 * `onKeyDown` handler.
 */
export default function PlatformTenantsPage() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();

  const [pageError, setPageError] = useState<string | null>(null);

  const [tenantPageData, setTenantPageData] = useState<{
    content: PlatformTenant[];
    page: number;
    size: number;
    totalElements: number;
    totalPages: number;
  } | null>(null);
  const [tenantPageLoading, setTenantPageLoading] = useState(true);
  const [tenantPage, setTenantPage] = useState(0);
  const [tenantPageSize, setTenantPageSize] = useState(10);
  const [reloadTick, setReloadTick] = useState(0);

  // HU-39 AC-2: searchInput is the live text in the field; searchQuery is what's actually applied
  // server-side, committed only on form submit (Enter or the Search button) — no live/onChange
  // filtering, no duplicate onKeyDown handler.
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [tiers, setTiers] = useState<TierOption[]>([]);
  const [tiersLoadError, setTiersLoadError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [tierId, setTierId] = useState<string>("");
  const [formErrors, setFormErrors] = useState<FormErrors>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [createSuccess, setCreateSuccess] = useState(false);

  // HU-38: edit an existing tenant. Reuses the same PlatformTenant row data already held in
  // tenantPageData — no separate GET-by-id endpoint needed to prefill the form.
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<PlatformTenant | null>(null);
  const [editName, setEditName] = useState("");
  const [editDomain, setEditDomain] = useState("");
  const [editTierId, setEditTierId] = useState<string>("");
  const [editFormErrors, setEditFormErrors] = useState<FormErrors>(null);
  // HU-85: the section of «Editar tenant» that is showing.
  const [editSection, setEditSection] = useState<TenantEditSectionId>("general");
  const [editStockEnabled, setEditStockEnabled] = useState(false);
  const [editSaveError, setEditSaveError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editSuccess, setEditSuccess] = useState(false);

  // HU-40: suspend/reactivate a tenant from within the edit dialog ("detalle del tenant").
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [statusActionSaving, setStatusActionSaving] = useState(false);
  const [statusActionError, setStatusActionError] = useState<string | null>(null);
  // Issue #310: "Open as administrator" (impersonation in a new tab).
  const [impersonating, setImpersonating] = useState(false);
  const [impersonationError, setImpersonationError] = useState<string | null>(null);
  const [suspendSuccess, setSuspendSuccess] = useState(false);
  const [reactivateSuccess, setReactivateSuccess] = useState(false);

  // HU-41: invite a tenant ADMIN user from within the tenant's detail (the edit dialog).
  const [adminEmail, setAdminEmail] = useState("");
  const [adminFormError, setAdminFormError] = useState<string | null>(null);
  const [adminSaveError, setAdminSaveError] = useState<string | null>(null);
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminInviteSuccessEmail, setAdminInviteSuccessEmail] = useState<string | null>(null);

  // HU-42 AC-3: list of every user (admins and professionals with access) assigned to the tenant
  // currently open in the edit dialog — proves AC-1 (no cap on admins) has actual, visible effect.
  const [tenantUsers, setTenantUsers] = useState<TenantUser[] | null>(null);
  const [tenantUsersLoading, setTenantUsersLoading] = useState(false);
  const [tenantUsersError, setTenantUsersError] = useState<string | null>(null);

  // HU-43 AC-1/AC-3: deactivate/reactivate a single user of the tenant currently open in the edit
  // dialog, from a per-row action in the user list above.
  const [userStatusTarget, setUserStatusTarget] = useState<TenantUser | null>(null);
  const [userStatusSaving, setUserStatusSaving] = useState(false);
  const [userStatusError, setUserStatusError] = useState<string | null>(null);
  const [userStatusSuccessMessage, setUserStatusSuccessMessage] = useState<string | null>(null);

  // HU-44 AC-1/AC-2/AC-3/AC-4: resend the activation invite (never-activated user) or trigger a
  // password reset (already-activated user) for a single user of the tenant currently open in the
  // edit dialog, from a per-row action in the user list above.
  const [resendTargetUserId, setResendTargetUserId] = useState<number | null>(null);
  const [resendSuccessMessage, setResendSuccessMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  const loadTenants = useCallback(
    async (page: number, size: number, q: string) => {
      setTenantPageLoading(true);
      setPageError(null);
      try {
        const data = await listTenantsPaged({ page, size, q });
        setTenantPageData(data);
      } catch (err) {
        setPageError(translateApiError(err, t, "femme.platform.tenants.loadError"));
      } finally {
        setTenantPageLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadTenants(tenantPage, tenantPageSize, searchQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantPage, tenantPageSize, searchQuery, reloadTick, loadTenants]);

  // HU-39 AC-2: submitting the search form (Enter or the Search button) commits the query and
  // resets to page 0, same as changing a filter pill elsewhere in the app.
  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTenantPage(0);
    setSearchQuery(searchInput.trim());
  }

  function handleSearchClear() {
    setSearchInput("");
    setTenantPage(0);
    setSearchQuery("");
  }

  useEffect(() => {
    (async () => {
      try {
        const data = await listTiers();
        setTiers(data);
      } catch (err) {
        setTiersLoadError(translateApiError(err, t, "femme.platform.tenants.tiersLoadError"));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openNew() {
    setName("");
    setDomain("");
    setTierId("");
    setFormErrors(null);
    setSaveError(null);
    setCreateSuccess(false);
    setEditSuccess(false);
    setSuspendSuccess(false);
    setReactivateSuccess(false);
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
  }

  async function submitCreate() {
    setSaveError(null);
    const nameTrim = name.trim();
    const domainTrim = domain.trim();
    const errs: NonNullable<FormErrors> = {};
    if (!nameTrim) {
      errs.name = t("femme.platform.tenants.form.nameRequired");
    }
    if (!tierId) {
      errs.tier = t("femme.platform.tenants.form.tierRequired");
    }
    if (errs.name || errs.tier) {
      setFormErrors(errs);
      return;
    }
    setFormErrors(null);
    setSaving(true);
    try {
      await createTenant({
        name: nameTrim,
        domain: domainTrim || null,
        tierId: tierId ? Number(tierId) : null,
      });
      setModalOpen(false);
      setCreateSuccess(true);
      setTenantPage(0);
      setReloadTick((n) => n + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      const rawCode = parseApiErrorMessage(e);
      if (rawCode === "TENANT_DOMAIN_DUPLICATE") {
        setFormErrors({ domain: t("femme.apiErrors.TENANT_DOMAIN_DUPLICATE") });
      } else if (rawCode === "TENANT_NAME_REQUIRED") {
        setFormErrors({ name: t("femme.apiErrors.TENANT_NAME_REQUIRED") });
      } else if (rawCode === "TENANT_TIER_REQUIRED" || rawCode === "TIER_NOT_FOUND") {
        setFormErrors({ tier: t(`femme.apiErrors.${rawCode}`) });
      } else {
        setSaveError(translateApiError(e, t, "femme.platform.tenants.saveError"));
      }
    } finally {
      setSaving(false);
    }
  }

  // HU-42 AC-3: (re)loads the list of every user assigned to a tenant — called when the edit
  // dialog opens and again after a successful admin invite so the new admin appears immediately.
  const loadTenantUsers = useCallback(
    async (tenantId: number) => {
      setTenantUsersLoading(true);
      setTenantUsersError(null);
      try {
        const users = await listTenantAdmins(tenantId);
        setTenantUsers(users);
      } catch (err) {
        setTenantUsersError(
          translateApiError(err, t, "femme.platform.tenants.admins.listError"),
        );
      } finally {
        setTenantUsersLoading(false);
      }
    },
    [t],
  );

  // HU-38 AC-1: opens the edit form prefilled with this tenant's current name/domain/tier.
  function openEdit(tenant: PlatformTenant) {
    setEditingTenant(tenant);
    setEditSection("general");
    setEditStockEnabled(false);
    setEditName(tenant.name);
    setEditDomain(tenant.domain ?? "");
    setEditTierId(tenant.tierId != null ? String(tenant.tierId) : "");
    setEditFormErrors(null);
    setEditSaveError(null);
    setCreateSuccess(false);
    setEditSuccess(false);
    setSuspendSuccess(false);
    setReactivateSuccess(false);
    setStatusActionError(null);
    setImpersonationError(null);
    setAdminEmail("");
    setAdminFormError(null);
    setAdminSaveError(null);
    setAdminInviteSuccessEmail(null);
    setTenantUsers(null);
    setTenantUsersError(null);
    setUserStatusTarget(null);
    setUserStatusError(null);
    setUserStatusSuccessMessage(null);
    setResendTargetUserId(null);
    setResendError(null);
    setResendSuccessMessage(null);
    setEditModalOpen(true);
    void loadTenantUsers(tenant.id);
  }

  function closeEditModal() {
    setEditModalOpen(false);
    setEditingTenant(null);
  }

  // HU-38 AC-1/AC-2/AC-3/AC-5: same field-level validations as create; on success the listing is
  // reloaded so the edited row (and, if the tier changed, its refreshed audit line) is visible
  // immediately and survives a page reload (persisted server-side).
  async function submitEdit() {
    if (!editingTenant) {
      return;
    }
    setEditSaveError(null);
    const nameTrim = editName.trim();
    const domainTrim = editDomain.trim();
    const errs: NonNullable<FormErrors> = {};
    if (!nameTrim) {
      errs.name = t("femme.platform.tenants.form.nameRequired");
    }
    if (!editTierId) {
      errs.tier = t("femme.platform.tenants.form.tierRequired");
    }
    if (errs.name || errs.tier) {
      setEditFormErrors(errs);
      // The fields live in «General»: bring the person back to the error.
      setEditSection("general");
      return;
    }
    setEditFormErrors(null);
    setEditSaving(true);
    try {
      await updateTenant(editingTenant.id, {
        name: nameTrim,
        domain: domainTrim || null,
        tierId: editTierId ? Number(editTierId) : null,
      });
      setEditModalOpen(false);
      setEditingTenant(null);
      setEditSuccess(true);
      setReloadTick((n) => n + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      const rawCode = parseApiErrorMessage(e);
      if (rawCode === "TENANT_DOMAIN_DUPLICATE") {
        setEditFormErrors({ domain: t("femme.apiErrors.TENANT_DOMAIN_DUPLICATE") });
      } else if (rawCode === "TENANT_NAME_REQUIRED") {
        setEditFormErrors({ name: t("femme.apiErrors.TENANT_NAME_REQUIRED") });
      } else if (rawCode === "TENANT_TIER_REQUIRED" || rawCode === "TIER_NOT_FOUND") {
        setEditFormErrors({ tier: t(`femme.apiErrors.${rawCode}`) });
      } else {
        setEditSaveError(translateApiError(e, t, "femme.platform.tenants.editSaveError"));
      }
    } finally {
      setEditSaving(false);
    }
  }

  // Issue #310: the tenant opens in a new tab as its administrator; this tab (and the Platform
  // Admin's own session in it) stays exactly as it is.
  async function handleImpersonate() {
    if (!editingTenant) {
      return;
    }
    setImpersonationError(null);
    setImpersonating(true);
    try {
      await openImpersonationInNewTab({ tenantId: editingTenant.id });
    } catch (err) {
      setImpersonationError(translateApiError(err, t, "femme.platform.tenants.impersonation.error"));
    } finally {
      setImpersonating(false);
    }
  }

  // HU-40 AC-1/AC-4: opens the confirmation dialog for the opposite action of the tenant's current
  // status (Suspend when Active, Reactivate when Suspended).
  function openStatusConfirm() {
    setStatusActionError(null);
    setStatusConfirmOpen(true);
  }

  function closeStatusConfirm() {
    setStatusConfirmOpen(false);
  }

  // HU-40 AC-1/AC-4: flips the tenant's status; on success, refreshes the listing (so the new
  // status is visible there too, AC-6) and shows a distinct success message for each direction.
  async function confirmStatusChange() {
    if (!editingTenant) {
      return;
    }
    const nextStatus: TenantStatus =
      editingTenant.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setStatusActionError(null);
    setStatusActionSaving(true);
    try {
      await updateTenantStatus(editingTenant.id, nextStatus);
      setStatusConfirmOpen(false);
      setEditModalOpen(false);
      setEditingTenant(null);
      setCreateSuccess(false);
      setEditSuccess(false);
      setSuspendSuccess(nextStatus === "SUSPENDED");
      setReactivateSuccess(nextStatus === "ACTIVE");
      setReloadTick((n) => n + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setStatusActionError(
        translateApiError(e, t, "femme.platform.tenants.statusActionError"),
      );
    } finally {
      setStatusActionSaving(false);
    }
  }

  // HU-43 AC-1/AC-3: opens the confirmation dialog for the opposite action of this user's current
  // status (Deactivate when enabled, Reactivate when disabled).
  function openUserStatusConfirm(user: TenantUser) {
    setUserStatusError(null);
    setUserStatusSuccessMessage(null);
    setResendError(null);
    setResendSuccessMessage(null);
    setUserStatusTarget(user);
  }

  function closeUserStatusConfirm() {
    setUserStatusTarget(null);
  }

  // HU-43 AC-1/AC-2/AC-3/AC-4/AC-5: flips one user's enabled flag; on success, refreshes the user
  // list (so the new status is visible there immediately) and shows a distinct success message for
  // each direction. Blocking login (AC-2) and invalidating an open session (AC-4) are enforced by
  // the backend the moment the flag flips — nothing else here is required to make that true.
  async function confirmUserStatusChange() {
    if (!editingTenant || !userStatusTarget) {
      return;
    }
    const target = userStatusTarget;
    const nextEnabled = !target.enabled;
    setUserStatusError(null);
    setUserStatusSaving(true);
    try {
      await updateTenantUserStatus(editingTenant.id, target.userId, nextEnabled);
      setUserStatusTarget(null);
      setUserStatusSuccessMessage(
        t(
          nextEnabled
            ? "femme.platform.tenants.admins.reactivateSuccess"
            : "femme.platform.tenants.admins.deactivateSuccess",
          { email: target.email },
        ),
      );
      void loadTenantUsers(editingTenant.id);
    } catch (e) {
      setUserStatusError(
        translateApiError(e, t, "femme.platform.tenants.admins.statusActionError"),
      );
    } finally {
      setUserStatusSaving(false);
    }
  }

  // HU-44 AC-1/AC-2/AC-3/AC-4: resends the activation invite for a never-activated user, or
  // triggers a password reset for one who already activated but lost access — the backend decides
  // which based on the user's current activation state, invalidating any previous unused link
  // either way. The Platform Admin never sees or sets a password (AC-5).
  async function handleResendInvitation(user: TenantUser) {
    if (!editingTenant) {
      return;
    }
    setResendError(null);
    setResendSuccessMessage(null);
    setUserStatusError(null);
    setUserStatusSuccessMessage(null);
    setResendTargetUserId(user.userId);
    try {
      const result = await resendTenantUserInvitation(editingTenant.id, user.userId);
      setResendSuccessMessage(
        t(
          result.passwordReset
            ? "femme.platform.tenants.admins.resendPasswordResetSuccess"
            : "femme.platform.tenants.admins.resendInvitationSuccess",
          { email: result.email },
        ),
      );
    } catch (e) {
      setResendError(translateApiError(e, t, "femme.platform.tenants.admins.resendError"));
    } finally {
      setResendTargetUserId(null);
    }
  }

  // HU-41 AC-1/AC-2/AC-3/AC-4/AC-6: invite a tenant ADMIN user for the tenant currently open in
  // the edit dialog. The Platform Admin never sees or sets a password (AC-2) — only the email.
  async function submitCreateAdmin() {
    if (!editingTenant) {
      return;
    }
    setAdminSaveError(null);
    const emailTrim = adminEmail.trim();
    if (!emailTrim) {
      setAdminFormError(t("femme.platform.tenants.admins.emailRequired"));
      return;
    }
    setAdminFormError(null);
    setAdminInviteSuccessEmail(null);
    setAdminSaving(true);
    try {
      const result = await createTenantAdmin(editingTenant.id, emailTrim);
      setAdminEmail("");
      setAdminInviteSuccessEmail(result.email);
      // HU-42 AC-1/AC-3: refresh the listing so the newly invited admin appears immediately —
      // proving the invite flow can be repeated with no artificial cap.
      void loadTenantUsers(editingTenant.id);
    } catch (e) {
      const rawCode = parseApiErrorMessage(e);
      if (rawCode === "TENANT_ADMIN_EMAIL_DUPLICATE") {
        setAdminFormError(t("femme.apiErrors.TENANT_ADMIN_EMAIL_DUPLICATE"));
      } else if (rawCode === "TENANT_ADMIN_EMAIL_REQUIRED" || rawCode === "INVALID_REQUEST") {
        setAdminFormError(t("femme.platform.tenants.admins.emailRequired"));
      } else {
        setAdminSaveError(translateApiError(e, t, "femme.platform.tenants.admins.inviteError"));
      }
    } finally {
      setAdminSaving(false);
    }
  }

  const content = tenantPageData?.content ?? [];
  const totalElements = tenantPageData?.totalElements ?? 0;
  const totalPages = tenantPageData?.totalPages ?? 1;
  const showingFrom = totalElements === 0 ? 0 : tenantPage * tenantPageSize + 1;
  const showingTo = Math.min((tenantPage + 1) * tenantPageSize, totalElements);

  if (tenantPageLoading && !tenantPageData) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-3">
        <Spinner size="lg" />
        <Text>{t("femme.platform.tenants.loading")}</Text>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-[15px] font-medium leading-tight text-[var(--color-ink)]">
            {t("femme.platform.tenants.title")}
          </h1>
          <div className="mt-0.5 text-[11px] text-[var(--color-ink-3)]">
            {t("femme.platform.tenants.lead")}
          </div>
        </div>
        <Button type="button" onClick={openNew} className="min-h-11">
          {t("femme.platform.tenants.addNew")}
        </Button>
      </div>

      {/* HU-39 AC-2: form onSubmit + type="submit" button so Enter and the button trigger the
          same search; no separate onKeyDown handler (see CLAUDE.md "Search fields"). */}
      <form role="search" onSubmit={handleSearchSubmit} className="mb-4 flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1" style={{ maxWidth: 320 }}>
          <Label htmlFor="platform-tenants-search">{t("femme.platform.tenants.searchLabel")}</Label>
          <Input
            id="platform-tenants-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("femme.platform.tenants.searchPlaceholder")}
          />
        </div>
        <Button type="submit" variant="secondary" className="min-h-11">
          {t("femme.platform.tenants.searchButton")}
        </Button>
        {searchQuery ? (
          <Button type="button" variant="ghost" onClick={handleSearchClear} className="min-h-11">
            {t("femme.platform.tenants.searchClear")}
          </Button>
        ) : null}
      </form>

      {(createSuccess || editSuccess || suspendSuccess || reactivateSuccess || pageError) && (
        <div className="mb-4 flex flex-col gap-2">
          {createSuccess && (
            <Alert variant="success" style={{ fontSize: 12, padding: "8px 12px" }}>
              {t("femme.platform.tenants.createSuccess")}
            </Alert>
          )}
          {editSuccess && (
            <Alert variant="success" style={{ fontSize: 12, padding: "8px 12px" }}>
              {t("femme.platform.tenants.editSuccess")}
            </Alert>
          )}
          {suspendSuccess && (
            <Alert variant="success" style={{ fontSize: 12, padding: "8px 12px" }}>
              {t("femme.platform.tenants.suspendSuccess")}
            </Alert>
          )}
          {reactivateSuccess && (
            <Alert variant="success" style={{ fontSize: 12, padding: "8px 12px" }}>
              {t("femme.platform.tenants.reactivateSuccess")}
            </Alert>
          )}
          {pageError && (
            <Alert
              variant="destructive"
              title={t("femme.platform.tenants.errorTitle")}
              style={{ fontSize: 12, padding: "8px 12px" }}
            >
              {pageError}
            </Alert>
          )}
        </div>
      )}

      <div
        className="overflow-hidden rounded-[var(--radius-xl)]"
        style={{ background: "var(--color-white)", border: "var(--border-default)" }}
      >
        <DataTable<PlatformTenant>
          className="px-2"
          minWidthClassName="min-w-[40rem]"
          rows={content}
          getRowId={(tenant) => tenant.id}
          rowTestId={(tenant) => `platform-tenant-row-${tenant.id}`}
          onRowClick={openEdit}
          rowLabel={(tenant) => t("femme.platform.tenants.openEdit", { name: tenant.name })}
          emptyLabel={
            searchQuery
              ? t("femme.platform.tenants.emptySearchBody", { query: searchQuery })
              : t("femme.platform.tenants.emptyBody")
          }
          columns={[
            {
              id: "name",
              header: t("femme.platform.tenants.colName"),
              cell: (tenant) => <span className="font-semibold">{tenant.name}</span>,
            },
            {
              id: "domain",
              header: t("femme.platform.tenants.colDomain"),
              cell: (tenant) => <span className={tenant.domain ? "" : "text-ink-3"}>{tenant.domain ?? "—"}</span>,
            },
            {
              id: "tier",
              header: t("femme.platform.tenants.colTier"),
              cell: (tenant) => <span className={tenant.tierName ? "" : "text-ink-3"}>{tenant.tierName ?? "—"}</span>,
            },
            {
              id: "status",
              header: t("femme.platform.tenants.colStatus"),
              cell: (tenant) => <StatusBadge status={tenant.status} />,
            },
          ]}
        />

        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderTop: "var(--border-default)" }}
        >
          <PageSizeSelect
            value={tenantPageSize}
            onChange={(s) => {
              setTenantPageSize(s);
              setTenantPage(0);
            }}
            label={t("femme.pagination.rowsPerPage")}
          />
          <Text variant="small" className="text-[var(--color-ink-3)]">
            {t("femme.pagination.showingRange", { from: showingFrom, to: showingTo, total: totalElements })}
          </Text>
          <Pagination
            page={tenantPage + 1}
            pageCount={Math.max(1, totalPages)}
            onPageChange={(p) => setTenantPage(p - 1)}
            previousLabel={t("femme.pagination.previous")}
            nextLabel={t("femme.pagination.next")}
          />
        </div>
      </div>

      <Modal open={modalOpen} onClose={closeModal} title={t("femme.platform.tenants.addTitle")}>
        <div className="flex flex-col gap-4">
          {saveError ? (
            <Alert variant="destructive" title={t("femme.platform.tenants.errorTitle")}>
              {saveError}
            </Alert>
          ) : null}
          {tiersLoadError ? <Alert variant="destructive">{tiersLoadError}</Alert> : null}

          <div>
            <Label htmlFor="tenant-name">{t("femme.platform.tenants.form.name")}</Label>
            <Input
              id="tenant-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFormErrors((prev) => (prev ? { ...prev, name: undefined } : prev));
              }}
              placeholder={t("femme.platform.tenants.form.namePlaceholder")}
              aria-invalid={formErrors?.name ? "true" : "false"}
              aria-describedby={formErrors?.name ? "tenant-name-err" : undefined}
            />
            <FieldValidationError id="tenant-name-err">{formErrors?.name}</FieldValidationError>
          </div>

          <div>
            <Label htmlFor="tenant-domain">{t("femme.platform.tenants.form.domain")}</Label>
            <Input
              id="tenant-domain"
              value={domain}
              onChange={(e) => {
                setDomain(e.target.value);
                setFormErrors((prev) => (prev ? { ...prev, domain: undefined } : prev));
              }}
              placeholder={t("femme.platform.tenants.form.domainPlaceholder")}
              aria-invalid={formErrors?.domain ? "true" : "false"}
              aria-describedby={formErrors?.domain ? "tenant-domain-err" : undefined}
            />
            <FieldValidationError id="tenant-domain-err">{formErrors?.domain}</FieldValidationError>
          </div>

          <div>
            <Label htmlFor="tenant-tier">{t("femme.platform.tenants.form.tier")}</Label>
            <Select
              id="tenant-tier"
              value={tierId}
              onChange={(e) => {
                setTierId(e.target.value);
                setFormErrors((prev) => (prev ? { ...prev, tier: undefined } : prev));
              }}
              aria-required="true"
              invalid={!!formErrors?.tier}
              aria-invalid={formErrors?.tier ? "true" : "false"}
              aria-describedby={formErrors?.tier ? "tenant-tier-err" : undefined}
            >
              <option value="">{t("femme.platform.tenants.form.tierPlaceholder")}</option>
              {tiers.map((tier) => (
                <option key={tier.id} value={tier.id}>
                  {tier.name}
                </option>
              ))}
            </Select>
            <FieldValidationError id="tenant-tier-err">{formErrors?.tier}</FieldValidationError>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={closeModal} className="min-h-11">
              {t("femme.platform.tenants.cancel")}
            </Button>
            <Button type="button" onClick={submitCreate} disabled={saving} className="min-h-11">
              {saving ? t("femme.platform.tenants.saving") : t("femme.platform.tenants.save")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={editModalOpen}
        onClose={closeEditModal}
        title={t("femme.platform.tenants.editTitle")}
        className="md:max-w-4xl"
        footer={
          <>
            <p
              className="text-xs text-[var(--color-ink-3)] sm:mr-auto sm:self-center"
              data-testid="tenant-edit-footer-note"
            >
              {t("femme.platform.tenants.editFooterNote")}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={closeEditModal}
                className="min-h-11 flex-1 sm:flex-none"
              >
                {t("femme.platform.tenants.cancel")}
              </Button>
              <Button
                type="button"
                onClick={submitEdit}
                disabled={editSaving}
                className="min-h-11 flex-1 sm:flex-none"
              >
                {editSaving
                  ? t("femme.platform.tenants.saving")
                  : t("femme.platform.tenants.saveChanges")}
              </Button>
            </div>
          </>
        }
      >
        <div className="flex flex-col gap-3 md:h-[34rem]" data-testid="tenant-edit-dialog-body">
          {editingTenant ? (
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-2"
              data-testid="tenant-edit-header"
            >
              <span className="min-w-0 truncate font-heading text-base font-bold text-[var(--color-ink)]">
                {editingTenant.name}
              </span>
              <StatusBadge status={editingTenant.status} />
              {editingTenant.tierName ? (
                <span
                  className="rounded-full bg-[var(--color-primary-lt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-primary-dk)]"
                  data-testid="tenant-edit-header-tier"
                >
                  {editingTenant.tierName}
                </span>
              ) : null}
              {tenantUsers ? (
                <span
                  className="text-xs text-[var(--color-ink-3)]"
                  data-testid="tenant-edit-header-users"
                >
                  {t("femme.platform.tenants.editHeaderUsers", { count: tenantUsers.length })}
                </span>
              ) : null}
            </div>
          ) : null}
          {/* Issue #310: the Platform Admin works inside the tenant with every tenant-admin feature,
              in a new tab, without picking one of its admins. */}
          {editingTenant ? (
            <div
              className="flex flex-col gap-2 rounded-md border border-[var(--color-stone-md)] p-3"
              data-testid="platform-tenant-impersonation"
            >
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="min-w-0">
                  <Text variant="small" className="font-medium text-[var(--color-ink)]">
                    {t("femme.platform.tenants.impersonation.title")}
                  </Text>
                  <Text variant="small" className="text-[var(--color-ink-2)]">
                    {t("femme.platform.tenants.impersonation.lead")}
                  </Text>
                </div>
                <div className="flex shrink-0 flex-col gap-2 md:items-end">
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => void handleImpersonate()}
                    disabled={impersonating || editingTenant.status === "SUSPENDED"}
                    aria-describedby={
                      editingTenant.status === "SUSPENDED" ? "tenant-impersonation-suspended-hint" : undefined
                    }
                  >
                    {impersonating
                      ? t("femme.platform.tenants.impersonation.opening")
                      : t("femme.platform.tenants.impersonation.action")}
                  </Button>
                  {editingTenant.status === "SUSPENDED" ? (
                    <Text
                      id="tenant-impersonation-suspended-hint"
                      variant="small"
                      className="text-[var(--color-ink-3)] md:text-right"
                    >
                      {t("femme.platform.tenants.impersonation.suspendedHint")}
                    </Text>
                  ) : null}
                </div>
              </div>
              {impersonationError ? (
                <Alert variant="destructive" title={t("femme.platform.tenants.errorTitle")}>
                  {impersonationError}
                </Alert>
              ) : null}
            </div>
          ) : null}

          {editSaveError ? (
            <Alert variant="destructive" title={t("femme.platform.tenants.errorTitle")}>
              {editSaveError}
            </Alert>
          ) : null}
          {tiersLoadError ? <Alert variant="destructive">{tiersLoadError}</Alert> : null}
          <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:gap-0">
            <TenantEditNav
              active={editSection}
              onChange={setEditSection}
              counts={{ users: tenantUsers?.length }}
              hidden={editStockEnabled ? [] : ["stock"]}
            />
            <div className="min-h-0 min-w-0 flex-1 md:overflow-y-auto md:border-l md:border-line md:pl-5 md:pr-1">
              <TenantEditPanel id="general" active={editSection}>

              <div>
                <Label htmlFor="tenant-edit-name">{t("femme.platform.tenants.form.name")}</Label>
                <Input
                  id="tenant-edit-name"
                  value={editName}
                  onChange={(e) => {
                    setEditName(e.target.value);
                    setEditFormErrors((prev) => (prev ? { ...prev, name: undefined } : prev));
                  }}
                  placeholder={t("femme.platform.tenants.form.namePlaceholder")}
                  aria-invalid={editFormErrors?.name ? "true" : "false"}
                  aria-describedby={editFormErrors?.name ? "tenant-edit-name-err" : undefined}
                />
                <FieldValidationError id="tenant-edit-name-err">
                  {editFormErrors?.name}
                </FieldValidationError>
              </div>

              <div>
                <Label htmlFor="tenant-edit-domain">{t("femme.platform.tenants.form.domain")}</Label>
                <Input
                  id="tenant-edit-domain"
                  value={editDomain}
                  onChange={(e) => {
                    setEditDomain(e.target.value);
                    setEditFormErrors((prev) => (prev ? { ...prev, domain: undefined } : prev));
                  }}
                  placeholder={t("femme.platform.tenants.form.domainPlaceholder")}
                  aria-invalid={editFormErrors?.domain ? "true" : "false"}
                  aria-describedby={editFormErrors?.domain ? "tenant-edit-domain-err" : undefined}
                />
                <FieldValidationError id="tenant-edit-domain-err">
                  {editFormErrors?.domain}
                </FieldValidationError>
              </div>

              <div>
                <Label htmlFor="tenant-edit-tier">{t("femme.platform.tenants.form.tierEdit")}</Label>
                <Select
                  id="tenant-edit-tier"
                  value={editTierId}
                  onChange={(e) => {
                    setEditTierId(e.target.value);
                    setEditFormErrors((prev) => (prev ? { ...prev, tier: undefined } : prev));
                  }}
                  aria-required="true"
                  invalid={!!editFormErrors?.tier}
                  aria-invalid={editFormErrors?.tier ? "true" : "false"}
                  aria-describedby={editFormErrors?.tier ? "tenant-edit-tier-err" : undefined}
                >
                  <option value="">{t("femme.platform.tenants.form.tierPlaceholder")}</option>
                  {tiers.map((tier) => (
                    <option key={tier.id} value={tier.id}>
                      {tier.name}
                    </option>
                  ))}
                </Select>
                <FieldValidationError id="tenant-edit-tier-err">
                  {editFormErrors?.tier}
                </FieldValidationError>
              </div>

              {editingTenant?.lastTierChange ? (
                <p
                  data-testid="tenant-edit-last-tier-change"
                  className="text-xs text-[var(--color-ink-3)]"
                >
                  {t("femme.platform.tenants.lastTierChange", {
                    date: new Intl.DateTimeFormat(dateLocale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(editingTenant.lastTierChange.changedAt)),
                    email: editingTenant.lastTierChange.changedByEmail,
                    previous: editingTenant.lastTierChange.previousTierName ?? "—",
                    next: editingTenant.lastTierChange.newTierName ?? "—",
                  })}
                </p>
              ) : null}

              {/* HU-40 AC-1/AC-4/AC-6: current status + suspend/reactivate action, visible from the
                  tenant's "detail" (this edit dialog — there's no separate detail page yet). */}
              {editingTenant ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)]"
                  style={{ background: "var(--color-stone)", padding: "10px 12px" }}
                >
                  <div className="flex items-center gap-2">
                    <Text variant="small" className="text-[var(--color-ink-3)]">
                      {t("femme.platform.tenants.detailStatusLabel")}
                    </Text>
                    <StatusBadge status={editingTenant.status} />
                  </div>
                  <Button
                    type="button"
                    variant={editingTenant.status === "ACTIVE" ? "danger" : "primary"}
                    className="min-h-11"
                    onClick={openStatusConfirm}
                  >
                    {editingTenant.status === "ACTIVE"
                      ? t("femme.platform.tenants.suspendAction")
                      : t("femme.platform.tenants.reactivateAction")}
                  </Button>
                </div>
              ) : null}
              {statusActionError ? (
                <Alert variant="destructive" title={t("femme.platform.tenants.errorTitle")}>
                  {statusActionError}
                </Alert>
              ) : null}
              {editingTenant?.lastStatusChange ? (
                <p
                  data-testid="tenant-edit-last-status-change"
                  className="text-xs text-[var(--color-ink-3)]"
                >
                  {t("femme.platform.tenants.lastStatusChange", {
                    date: new Intl.DateTimeFormat(dateLocale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(editingTenant.lastStatusChange.changedAt)),
                    email: editingTenant.lastStatusChange.changedByEmail,
                    previous: t(`femme.status.${editingTenant.lastStatusChange.previousStatus}`),
                    next: t(`femme.status.${editingTenant.lastStatusChange.newStatus}`),
                  })}
                </p>
              ) : null}

              </TenantEditPanel>
              <TenantEditPanel id="users" active={editSection}>
              {/* HU-41 AC-1/AC-2/AC-3/AC-4/AC-6: invite a tenant ADMIN user for this tenant, from its
                  detail (this edit dialog). No password is ever requested or shown here (AC-2) — the
                  invited user sets one at activation. */}
              {editingTenant ? (
                <div
                  className="flex flex-col gap-3 rounded-[var(--radius-lg)]"
                  style={{ background: "var(--color-stone)", padding: "10px 12px" }}
                >
                  <div>
                    <Text variant="small" className="font-medium text-[var(--color-ink)]">
                      {t("femme.platform.tenants.admins.sectionTitle")}
                    </Text>
                    <Text variant="small" className="text-[var(--color-ink-3)]">
                      {t("femme.platform.tenants.admins.sectionLead")}
                    </Text>
                  </div>

                  {/* HU-42 AC-3: every user (admins and professionals with access) currently assigned
                      to this tenant — proves AC-1 (no cap on admins) with a visible, growing list. */}
                  <div data-testid="tenant-users-list" className="flex flex-col gap-1.5">
                    {tenantUsersLoading ? (
                      <Text variant="small" className="text-[var(--color-ink-3)]">
                        {t("femme.platform.tenants.admins.listLoading")}
                      </Text>
                    ) : tenantUsersError ? (
                      <Alert
                        variant="destructive"
                        style={{ fontSize: 12, padding: "8px 12px" }}
                      >
                        {tenantUsersError}
                      </Alert>
                    ) : tenantUsers && tenantUsers.length > 0 ? (
                      tenantUsers.map((u) => (
                        <div
                          key={u.userId}
                          data-testid={`tenant-user-row-${u.userId}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)]"
                          style={{ background: "var(--color-white)", padding: "6px 10px" }}
                        >
                          <Text variant="small" className="min-w-0 truncate text-[var(--color-ink)]">
                            {u.email}
                          </Text>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 500,
                                padding: "2px 8px",
                                borderRadius: "var(--radius-pill)",
                                background:
                                  u.role === "ADMIN" ? "var(--color-mauve-lt)" : "var(--color-stone)",
                                color:
                                  u.role === "ADMIN"
                                    ? "var(--color-mauve-dk)"
                                    : "var(--color-ink-2)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {u.role === "ADMIN"
                                ? t("femme.platform.tenants.admins.roleAdmin")
                                : t("femme.platform.tenants.admins.roleProfessional")}
                            </span>
                            <span
                              data-testid={`tenant-user-status-${u.userId}`}
                              style={{
                                fontSize: 10,
                                fontWeight: 500,
                                padding: "2px 8px",
                                borderRadius: "var(--radius-pill)",
                                background: u.enabled
                                  ? "var(--color-success-lt)"
                                  : u.activated
                                    ? "var(--color-danger-lt)"
                                    : "var(--color-warning-lt)",
                                color: u.enabled
                                  ? "var(--color-success)"
                                  : u.activated
                                    ? "var(--color-danger)"
                                    : "var(--color-warning)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {u.enabled
                                ? t("femme.platform.tenants.admins.statusActive")
                                : u.activated
                                  ? t("femme.platform.tenants.admins.statusDisabled")
                                  : t("femme.platform.tenants.admins.statusPendingActivation")}
                            </span>
                            {/* HU-44 AC-1/AC-2: resend the activation invite (pending users) or
                                trigger a password reset (already-activated, still-enabled users).
                                Hidden for users the Platform Admin deliberately disabled (HU-43) —
                                reactivate them first. */}
                            {!u.activated || u.enabled ? (
                              <Button
                                type="button"
                                variant="secondary"
                                className="min-h-11"
                                style={{ padding: "4px 12px", fontSize: 12 }}
                                onClick={() => void handleResendInvitation(u)}
                                disabled={resendTargetUserId === u.userId}
                              >
                                {resendTargetUserId === u.userId
                                  ? t("femme.platform.tenants.admins.resending")
                                  : t("femme.platform.tenants.admins.resendAction")}
                              </Button>
                            ) : null}
                            {/* HU-43 AC-1/AC-3: deactivate or reactivate this one user, without
                                affecting the rest of the tenant's users. */}
                            <Button
                              type="button"
                              variant={u.enabled ? "danger" : "secondary"}
                              className="min-h-11"
                              style={{ padding: "4px 12px", fontSize: 12 }}
                              onClick={() => openUserStatusConfirm(u)}
                            >
                              {u.enabled
                                ? t("femme.platform.tenants.admins.deactivateAction")
                                : t("femme.platform.tenants.admins.reactivateAction")}
                            </Button>
                          </div>
                        </div>
                      ))
                    ) : (
                      <Text variant="small" className="text-[var(--color-ink-3)]">
                        {t("femme.platform.tenants.admins.listEmpty")}
                      </Text>
                    )}
                  </div>

                  {userStatusSuccessMessage ? (
                    <Alert
                      data-testid="tenant-user-status-success"
                      variant="success"
                      style={{ fontSize: 12, padding: "8px 12px" }}
                    >
                      {userStatusSuccessMessage}
                    </Alert>
                  ) : null}
                  {userStatusError ? (
                    <Alert
                      variant="destructive"
                      title={t("femme.platform.tenants.errorTitle")}
                      style={{ fontSize: 12, padding: "8px 12px" }}
                    >
                      {userStatusError}
                    </Alert>
                  ) : null}
                  {resendSuccessMessage ? (
                    <Alert
                      data-testid="tenant-user-resend-success"
                      variant="success"
                      style={{ fontSize: 12, padding: "8px 12px" }}
                    >
                      {resendSuccessMessage}
                    </Alert>
                  ) : null}
                  {resendError ? (
                    <Alert
                      variant="destructive"
                      title={t("femme.platform.tenants.errorTitle")}
                      style={{ fontSize: 12, padding: "8px 12px" }}
                    >
                      {resendError}
                    </Alert>
                  ) : null}
                  {adminInviteSuccessEmail ? (
                    <Alert variant="success" style={{ fontSize: 12, padding: "8px 12px" }}>
                      {t("femme.platform.tenants.admins.inviteSuccess", {
                        email: adminInviteSuccessEmail,
                      })}
                    </Alert>
                  ) : null}
                  {adminSaveError ? (
                    <Alert
                      variant="destructive"
                      title={t("femme.platform.tenants.errorTitle")}
                      style={{ fontSize: 12, padding: "8px 12px" }}
                    >
                      {adminSaveError}
                    </Alert>
                  ) : null}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <Label htmlFor="tenant-admin-email">
                        {t("femme.platform.tenants.admins.emailLabel")}
                      </Label>
                      <Input
                        id="tenant-admin-email"
                        type="email"
                        value={adminEmail}
                        onChange={(e) => {
                          setAdminEmail(e.target.value);
                          setAdminFormError(null);
                        }}
                        placeholder={t("femme.platform.tenants.admins.emailPlaceholder")}
                        aria-invalid={adminFormError ? "true" : "false"}
                        aria-describedby={adminFormError ? "tenant-admin-email-err" : undefined}
                      />
                      <FieldValidationError id="tenant-admin-email-err">
                        {adminFormError}
                      </FieldValidationError>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      onClick={() => void submitCreateAdmin()}
                      disabled={adminSaving}
                    >
                      {adminSaving
                        ? t("femme.platform.tenants.admins.inviting")
                        : t("femme.platform.tenants.admins.inviteButton")}
                    </Button>
                  </div>
                </div>
              ) : null}

              </TenantEditPanel>
              <TenantEditPanel id="billing" active={editSection}>
              {/* SIFEN credentials (certificate + CSC) are loaded here, by the root user only — never by
                  the salon's own administrator. */}
              {editingTenant ? (
                <div className="rounded-md border border-[var(--color-stone-md)] p-3">
                  <Text variant="small" className="mb-2 text-[var(--color-ink-2)]">
                    {t("femme.platform.sifen.dialogLead")}
                  </Text>
                  <Link
                    to={`/platform/tenants/${editingTenant.id}/sifen`}
                    data-testid="platform-tenant-sifen-link"
                    className="text-sm font-medium text-[var(--color-rose-dk)] underline"
                  >
                    {t("femme.platform.sifen.dialogLink")}
                  </Link>
                </div>
              ) : null}


              {/* HU-83: the salon's fiscal data (RUC, activity, location) is changed here, by the root user only. */}
              {editingTenant ? (
                <TenantFiscalDataSection
                  key={`fiscal-${editingTenant.id}`}
                  tenantId={editingTenant.id}
                  tenantName={editingTenant.name}
                  dateLocale={dateLocale}
                />
              ) : null}

              </TenantEditPanel>
              <TenantEditPanel id="booking" active={editSection}>
              {/* RSV-02e: the salon's public booking address is set here, by the root user only. */}
              {editingTenant ? (
                <TenantBookingAddressSection key={`booking-${editingTenant.id}`} tenantId={editingTenant.id} />
              ) : null}

              </TenantEditPanel>
              <TenantEditPanel id="stock" active={editSection}>
              {/* HU-62: Stock — last catalog sync + manual "Sincronizar catálogo con Stock". */}
              {editingTenant ? (
                <TenantStockSection
                  key={editingTenant.id}
                  tenantId={editingTenant.id}
                  dateLocale={dateLocale}
                  onStockEnabled={setEditStockEnabled}
                />
              ) : null}

              </TenantEditPanel>
            </div>
          </div>
        </div>
      </Modal>

      {editingTenant ? (
        <ConfirmDialog
          open={statusConfirmOpen}
          title={
            editingTenant.status === "ACTIVE"
              ? t("femme.platform.tenants.suspendDialogTitle")
              : t("femme.platform.tenants.reactivateDialogTitle")
          }
          description={
            editingTenant.status === "ACTIVE"
              ? t("femme.platform.tenants.suspendDialogDescription", {
                  name: editingTenant.name,
                })
              : t("femme.platform.tenants.reactivateDialogDescription", {
                  name: editingTenant.name,
                })
          }
          cancelLabel={t("femme.platform.tenants.cancel")}
          confirmLabel={
            statusActionSaving
              ? t("femme.platform.tenants.saving")
              : editingTenant.status === "ACTIVE"
                ? t("femme.platform.tenants.suspendAction")
                : t("femme.platform.tenants.reactivateAction")
          }
          confirmVariant={editingTenant.status === "ACTIVE" ? "danger" : "primary"}
          onCancel={closeStatusConfirm}
          onConfirm={() => void confirmStatusChange()}
        />
      ) : null}

      {/* HU-43 AC-1/AC-3: confirm deactivating or reactivating a single tenant user. */}
      {userStatusTarget ? (
        <ConfirmDialog
          open={!!userStatusTarget}
          title={
            userStatusTarget.enabled
              ? t("femme.platform.tenants.admins.deactivateDialogTitle")
              : t("femme.platform.tenants.admins.reactivateDialogTitle")
          }
          description={
            userStatusTarget.enabled
              ? t("femme.platform.tenants.admins.deactivateDialogDescription", {
                  email: userStatusTarget.email,
                })
              : t("femme.platform.tenants.admins.reactivateDialogDescription", {
                  email: userStatusTarget.email,
                })
          }
          cancelLabel={t("femme.platform.tenants.cancel")}
          confirmLabel={
            userStatusSaving
              ? t("femme.platform.tenants.admins.statusActionSaving")
              : userStatusTarget.enabled
                ? t("femme.platform.tenants.admins.deactivateAction")
                : t("femme.platform.tenants.admins.reactivateAction")
          }
          confirmVariant={userStatusTarget.enabled ? "danger" : "primary"}
          onCancel={closeUserStatusConfirm}
          onConfirm={() => void confirmUserStatusChange()}
        />
      ) : null}
    </div>
  );
}
