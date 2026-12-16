import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, Spinner, Text } from "@design-system";
import { parseApiErrorMessage, translateApiError } from "../api/parseApiErrorMessage";
import {
  getTenantBookingAddress,
  setTenantBookingAddress,
  type TenantBookingAddress,
} from "../api/platformTenants";
import { slugProblem } from "../lib/bookingSlug";
import { FieldValidationError } from "./FieldValidationError";

/** Server refusals that belong under the field, each with its own copy (the rule that was broken). */
const FIELD_ERROR_CODES = [
  "BOOKING_SLUG_LENGTH_INVALID",
  "BOOKING_SLUG_FORMAT_INVALID",
  "BOOKING_SLUG_RESERVED",
  "BOOKING_SLUG_TAKEN",
] as const;

/**
 * RSV-02e: «Reservas online» block of the Platform Admin's tenant dialog. The salon's public
 * address (`/r/<address>`) is set here, by the root user only — the salon's own administrator sees
 * it read-only on «Reservas online».
 */
export function TenantBookingAddressSection({ tenantId }: { tenantId: number }) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<TenantBookingAddress | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await getTenantBookingAddress(tenantId);
      setCurrent(a);
      setValue(a.slug ?? "");
      setLoadError(null);
    } catch (e) {
      setLoadError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }, [tenantId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    setSaveError(null);
    const problem = slugProblem(value);
    if (problem) {
      // Say which rule failed: a right-length address with a space or accent is a FORMAT problem.
      setFieldError(
        t(problem === "LENGTH" ? "femme.apiErrors.BOOKING_SLUG_LENGTH_INVALID" : "femme.apiErrors.BOOKING_SLUG_FORMAT_INVALID"),
      );
      return;
    }
    setFieldError(null);
    setSaving(true);
    try {
      const next = await setTenantBookingAddress(tenantId, value.trim());
      setCurrent(next);
      setValue(next.slug ?? "");
      setSaved(true);
    } catch (err) {
      const code = parseApiErrorMessage(err);
      if ((FIELD_ERROR_CODES as readonly string[]).includes(code)) {
        setFieldError(t(`femme.apiErrors.${code}`));
      } else {
        setSaveError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
      }
    } finally {
      setSaving(false);
    }
  }

  const changed = current?.slug != null && value.trim().toLowerCase() !== current.slug;

  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      noValidate
      data-testid="tenant-booking-address-section"
      className="flex flex-col gap-2 rounded-[var(--radius-lg)]"
      style={{ background: "var(--color-stone)", padding: "10px 12px" }}
    >
      <Text variant="small" className="font-medium text-[var(--color-ink)]">
        {t("femme.platform.tenants.booking.title")}
      </Text>
      <Text variant="small" className="text-[var(--color-ink-3)]">
        {t("femme.platform.tenants.booking.lead")}
      </Text>
      {loadError ? (
        <Alert variant="destructive">{loadError}</Alert>
      ) : current == null ? (
        <Spinner size="sm" />
      ) : (
        <>
          <Label htmlFor={`tenant-booking-slug-${tenantId}`}>{t("femme.platform.tenants.booking.label")}</Label>
          <Input
            id={`tenant-booking-slug-${tenantId}`}
            data-testid="tenant-booking-slug"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setFieldError(null);
              setSaved(false);
            }}
            placeholder={t("femme.platform.tenants.booking.placeholder")}
            maxLength={40}
            autoCapitalize="none"
            autoCorrect="off"
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? `tenant-booking-slug-error-${tenantId}` : `tenant-booking-slug-hint-${tenantId}`}
          />
          <Text variant="small" className="text-[var(--color-ink-3)]" id={`tenant-booking-slug-hint-${tenantId}`}>
            {t("femme.platform.tenants.booking.hint")}
          </Text>
          {fieldError ? (
            <FieldValidationError id={`tenant-booking-slug-error-${tenantId}`}>{fieldError}</FieldValidationError>
          ) : null}
          {current.publicUrl ? (
            <Text variant="small" className="text-[var(--color-ink-2)]" data-testid="tenant-booking-url">
              {t("femme.platform.tenants.booking.currentLink", { url: current.publicUrl })}
            </Text>
          ) : null}
          {changed ? (
            <Alert variant="warning" data-testid="tenant-booking-change-warning">
              {t("femme.platform.tenants.booking.changeWarning")}
            </Alert>
          ) : null}
          <div>
            <Button type="submit" variant="secondary" className="min-h-11" disabled={saving} data-testid="tenant-booking-save">
              {saving ? t("femme.platform.tenants.booking.saving") : t("femme.platform.tenants.booking.save")}
            </Button>
          </div>
          {saved ? (
            <Alert variant="success" data-testid="tenant-booking-saved">
              {t("femme.platform.tenants.booking.saved")}
            </Alert>
          ) : null}
          {saveError ? <Alert variant="destructive">{saveError}</Alert> : null}
        </>
      )}
    </form>
  );
}
