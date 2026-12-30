import { hasWrongRucCheckDigit } from "../lib/validateRuc";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Input,
  Label,
  LocalityCombobox,
  Modal,
  Radio,
  RadioGroup,
  Spinner,
  Text,
  type Locality,
} from "@design-system";
import { parseApiErrorMessage, translateApiError } from "../api/parseApiErrorMessage";
import {
  getTenantFiscalData,
  saveTenantFiscalData,
  type TenantFiscalData,
} from "../api/platformTenants";
import { useLocalitySearch } from "../hooks/useLocalitySearch";
import { isValidParaguayRuc } from "../util/paraguayRuc";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

const MAX_REASON = 500;

function localityOf(d: TenantFiscalData): Locality | null {
  if (!d.sifenDepartmentCode || !d.sifenDepartmentName || !d.sifenCityCode || !d.sifenCityName) {
    return null;
  }
  return {
    departmentCode: d.sifenDepartmentCode,
    departmentName: d.sifenDepartmentName,
    cityCode: d.sifenCityCode,
    cityName: d.sifenCityName,
  };
}

/**
 * HU-83: «Datos fiscales» block of the Platform Admin's tenant dialog. The salon's fiscal data (RUC,
 * taxpayer type, economic activity, department and city) belongs to the platform (HU-82): the block
 * shows it read-only with who changed it last, and «Editar datos fiscales» opens a dialog of its own
 * to change it (with an optional reason that goes to the audit trail).
 */
export function TenantFiscalDataSection({
  tenantId,
  tenantName,
  dateLocale,
}: {
  tenantId: number;
  tenantName: string;
  dateLocale: string;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<TenantFiscalData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [open, setOpen] = useState(false);
  const [ruc, setRuc] = useState("");
  const [taxpayerType, setTaxpayerType] = useState<"INDIVIDUAL" | "LEGAL_ENTITY" | "">("");
  const [activityCode, setActivityCode] = useState("");
  const [activityDescription, setActivityDescription] = useState("");
  const [locality, setLocality] = useState<Locality | null>(null);
  const [reason, setReason] = useState("");
  const [rucError, setRucError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const localitySearch = useLocalitySearch(`/api/platform/tenants/${tenantId}/fiscal-data/localities`);

  const load = useCallback(async () => {
    try {
      setData(await getTenantFiscalData(tenantId));
      setLoadError(null);
    } catch (e) {
      setLoadError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }, [tenantId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function openEditor() {
    if (!data) return;
    setRuc(data.ruc ?? "");
    setTaxpayerType(data.taxpayerType ?? "");
    setActivityCode(data.economicActivityCode ?? "");
    setActivityDescription(data.economicActivityDescription ?? "");
    setLocality(localityOf(data));
    setReason("");
    setRucError(null);
    setReasonError(null);
    setSaveError(null);
    setSaved(false);
    setOpen(true);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaveError(null);
    let invalid = false;
    if (ruc.trim() !== "" && !isValidParaguayRuc(ruc)) {
      setRucError(t("femme.businessSettings.rucInvalid"));
      invalid = true;
    } else if (ruc.trim() !== (data?.ruc ?? "") && hasWrongRucCheckDigit(ruc)) {
      setRucError(t("femme.clients.rucCheckDigitInvalid"));
      invalid = true;
    } else {
      setRucError(null);
    }
    if (reason.trim().length > MAX_REASON) {
      setReasonError(t("femme.apiErrors.FISCAL_REASON_TOO_LONG"));
      invalid = true;
    } else {
      setReasonError(null);
    }
    if (invalid) return;
    setSaving(true);
    try {
      const next = await saveTenantFiscalData(tenantId, {
        ruc: ruc.trim() || null,
        taxpayerType: taxpayerType || null,
        economicActivityCode: activityCode.trim() || null,
        economicActivityDescription: activityDescription.trim() || null,
        sifenDepartmentCode: locality?.departmentCode ?? null,
        sifenDepartmentName: locality?.departmentName ?? null,
        sifenCityCode: locality?.cityCode ?? null,
        sifenCityName: locality?.cityName ?? null,
        reason: reason.trim() || null,
      });
      setData(next);
      setSaved(true);
      setOpen(false);
    } catch (err) {
      const code = parseApiErrorMessage(err);
      if (code === "INVALID_RUC_CHECK_DIGIT") {
        setRucError(t("femme.clients.rucCheckDigitInvalid"));
      } else if (code === "INVALID_RUC_FORMAT") {
        setRucError(t("femme.businessSettings.rucInvalid"));
      } else if (code === "FISCAL_REASON_TOO_LONG") {
        setReasonError(t("femme.apiErrors.FISCAL_REASON_TOO_LONG"));
      } else {
        setSaveError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
      }
    } finally {
      setSaving(false);
    }
  }

  const notSet = t("femme.platform.tenants.fiscal.notSet");
  const taxpayerLabel =
    data?.taxpayerType === "INDIVIDUAL"
      ? t("femme.businessSettings.taxpayerTypeIndividual")
      : data?.taxpayerType === "LEGAL_ENTITY"
        ? t("femme.businessSettings.taxpayerTypeLegalEntity")
        : notSet;
  const lastChange =
    data?.lastChangedAt && data.lastChangedBy
      ? t("femme.platform.tenants.fiscal.lastChange", {
          date: new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium" }).format(
            new Date(data.lastChangedAt),
          ),
          email: data.lastChangedBy,
        })
      : null;

  const rows: Array<{ id: string; label: string; value: string }> = data
    ? [
        { id: "ruc", label: t("femme.businessSettings.ruc"), value: data.ruc ?? notSet },
        { id: "taxpayer", label: t("femme.businessSettings.taxpayerTypeLabel"), value: taxpayerLabel },
        {
          id: "activity-code",
          label: t("femme.businessSettings.economicActivityCode"),
          value: data.economicActivityCode ?? notSet,
        },
        {
          id: "activity-description",
          label: t("femme.businessSettings.economicActivityDescription"),
          value: data.economicActivityDescription ?? notSet,
        },
        {
          id: "locality",
          label: t("femme.clients.locality"),
          value: localityOf(data)
            ? `${data.sifenDepartmentName} · ${data.sifenCityName}`
            : notSet,
        },
      ]
    : [];

  return (
    <div
      data-testid="tenant-fiscal-section"
      className="flex flex-col gap-2 rounded-[var(--radius-lg)]"
      style={{ background: "var(--color-stone)", padding: "10px 12px" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Text variant="small" className="font-medium text-[var(--color-ink)]">
          {t("femme.platform.tenants.fiscal.title")}
        </Text>
        <Button
          type="button"
          variant="secondary"
          className={ACTION_BUTTON}
          onClick={openEditor}
          disabled={!data}
          data-testid="tenant-fiscal-edit"
        >
          {t("femme.platform.tenants.fiscal.edit")}
        </Button>
      </div>
      <Text variant="small" className="text-[var(--color-ink-3)]">
        {t("femme.platform.tenants.fiscal.lead")}
      </Text>
      {loadError ? (
        <Alert variant="destructive">{loadError}</Alert>
      ) : data == null ? (
        <Spinner size="sm" />
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2" data-testid="tenant-fiscal-values">
            {rows.map((r) => (
              <div key={r.id} className="flex min-w-0 flex-col">
                <dt className="text-xs font-semibold text-[var(--color-ink-3)]">{r.label}</dt>
                <dd className="break-words text-sm text-[var(--color-ink)]" data-testid={`tenant-fiscal-${r.id}`}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
          {lastChange ? (
            <Text variant="small" className="text-[var(--color-ink-3)]" data-testid="tenant-fiscal-last-change">
              {lastChange}
            </Text>
          ) : null}
          {saved ? (
            <Alert variant="success" data-testid="tenant-fiscal-saved">
              {t("femme.platform.tenants.fiscal.saved")}
            </Alert>
          ) : null}
        </>
      )}

      <Modal
        open={open}
        onClose={() => (saving ? undefined : setOpen(false))}
        title={t("femme.platform.tenants.fiscal.dialogTitle", { name: tenantName })}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              className={ACTION_BUTTON}
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              {t("femme.platform.tenants.fiscal.cancel")}
            </Button>
            <Button
              type="submit"
              form={`tenant-fiscal-form-${tenantId}`}
              className={ACTION_BUTTON}
              disabled={saving}
              data-testid="tenant-fiscal-save"
            >
              {saving ? t("femme.platform.tenants.fiscal.saving") : t("femme.platform.tenants.fiscal.save")}
            </Button>
          </>
        }
      >
        <form
          id={`tenant-fiscal-form-${tenantId}`}
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="flex flex-col gap-4"
          data-testid="tenant-fiscal-form"
        >
          {saveError ? <Alert variant="destructive">{saveError}</Alert> : null}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`tenant-fiscal-ruc-${tenantId}`}>{t("femme.businessSettings.ruc")}</Label>
            <Input
              id={`tenant-fiscal-ruc-${tenantId}`}
              value={ruc}
              onChange={(e) => {
                setRuc(e.target.value);
                setRucError(null);
              }}
              placeholder="80000005-6"
              invalid={!!rucError}
              aria-describedby={rucError ? `tenant-fiscal-ruc-error-${tenantId}` : undefined}
            />
            {rucError ? (
              <FieldValidationError id={`tenant-fiscal-ruc-error-${tenantId}`}>{rucError}</FieldValidationError>
            ) : null}
          </div>
          <div className="flex flex-col gap-1">
            <Label id={`tenant-fiscal-taxpayer-label-${tenantId}`}>
              {t("femme.businessSettings.taxpayerTypeLabel")}
            </Label>
            <RadioGroup
              aria-labelledby={`tenant-fiscal-taxpayer-label-${tenantId}`}
              value={taxpayerType}
              onChange={(value) => setTaxpayerType(value as "INDIVIDUAL" | "LEGAL_ENTITY")}
              className="mt-1 flex-row flex-wrap gap-4"
              name={`tenant-fiscal-taxpayer-${tenantId}`}
            >
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <Radio value="INDIVIDUAL" />
                {t("femme.businessSettings.taxpayerTypeIndividual")}
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <Radio value="LEGAL_ENTITY" />
                {t("femme.businessSettings.taxpayerTypeLegalEntity")}
              </label>
            </RadioGroup>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`tenant-fiscal-activity-code-${tenantId}`}>
                {t("femme.businessSettings.economicActivityCode")}
              </Label>
              <Input
                id={`tenant-fiscal-activity-code-${tenantId}`}
                value={activityCode}
                onChange={(e) => setActivityCode(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`tenant-fiscal-activity-description-${tenantId}`}>
                {t("femme.businessSettings.economicActivityDescription")}
              </Label>
              <Input
                id={`tenant-fiscal-activity-description-${tenantId}`}
                value={activityDescription}
                onChange={(e) => setActivityDescription(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`tenant-fiscal-locality-${tenantId}`}>{t("femme.clients.locality")}</Label>
            <LocalityCombobox
              id={`tenant-fiscal-locality-${tenantId}`}
              value={locality}
              onChange={setLocality}
              onSearch={localitySearch.search}
              options={localitySearch.options}
              loading={localitySearch.loading}
              placeholder={t("femme.clients.localityPlaceholder")}
              noResultsLabel={t("femme.clients.localityNoResults")}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`tenant-fiscal-reason-${tenantId}`}>
              {t("femme.platform.tenants.fiscal.reasonLabel")}
            </Label>
            <Input
              id={`tenant-fiscal-reason-${tenantId}`}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
              invalid={!!reasonError}
              aria-describedby={`tenant-fiscal-reason-hint-${tenantId}`}
            />
            {reasonError ? <FieldValidationError>{reasonError}</FieldValidationError> : null}
            <Text variant="small" className="text-[var(--color-ink-3)]" id={`tenant-fiscal-reason-hint-${tenantId}`}>
              {t("femme.platform.tenants.fiscal.reasonHint")}
            </Text>
          </div>
          <Alert variant="warning">{t("femme.platform.tenants.fiscal.warning")}</Alert>
        </form>
      </Modal>
    </div>
  );
}
