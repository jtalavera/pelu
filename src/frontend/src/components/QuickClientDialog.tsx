import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, Modal } from "@design-system";
import { femmeJson, femmePostJson } from "../api/femmeClient";
import { translateApiError } from "../api/parseApiErrorMessage";
import { digitsOnly, formatParaguayPhone, isCompleteParaguayPhone } from "../lib/paraguayPhone";
import { isValidEmail } from "../lib/validateEmail";
import { FieldValidationError } from "./FieldValidationError";
import { ACTION_BUTTON } from "./actionButtons";

export type QuickClient = {
  id: number;
  fullName: string;
  phone: string | null;
};

type Props = {
  open: boolean;
  /** What the person had typed in the client search, to save retyping it. */
  initialName: string;
  onClose: () => void;
  /** `existing` = the person chose a client that was already there (no new record was created). */
  onDone: (client: QuickClient, existing: boolean) => void;
};

type Errors = { fullName?: string; phone?: string; email?: string };

/**
 * HU-125 · «Nuevo cliente» from inside «Nuevo turno»: only what is needed to book (name, phone,
 * email). RUC and the rest are completed later in Clientes. If the phone already belongs to an
 * active client it says so and offers to use that one, so the same person is not filed twice.
 */
export function QuickClientDialog({ open, initialName, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<QuickClient | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFullName(initialName);
    setPhone("");
    setEmail("");
    setErrors({});
    setSaveError(null);
    setDuplicate(null);
    setSaving(false);
  }, [open, initialName]);

  async function create() {
    setSaving(true);
    setSaveError(null);
    try {
      const created = await femmePostJson<QuickClient>("/api/clients", {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
      });
      onDone(created, false);
    } catch (e) {
      setSaveError(translateApiError(e, t, "femme.clients.saveError"));
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    const next: Errors = {};
    if (!fullName.trim()) next.fullName = t("femme.clients.fullNameRequired");
    if (phone.trim() && !isCompleteParaguayPhone(phone.trim())) {
      next.phone = t("femme.clients.phoneInvalid");
    }
    if (email.trim() && !isValidEmail(email.trim())) next.email = t("femme.clients.emailInvalid");
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    if (phone.trim() && !duplicate) {
      setSaving(true);
      try {
        const rows = await femmeJson<QuickClient[]>(
          `/api/clients?q=${encodeURIComponent(phone.trim())}&active=true`,
        );
        const wanted = digitsOnly(phone);
        const found = rows.find((r) => r.phone && digitsOnly(r.phone) === wanted);
        if (found) {
          setDuplicate(found);
          setSaving(false);
          return;
        }
      } catch {
        // The check is a courtesy: if it fails, saving goes on.
      }
      setSaving(false);
    }
    await create();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("femme.calendar.form.quickClient.title")}
      className="max-w-md"
    >
      <form
        noValidate
        data-testid="quick-client-dialog"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {saveError ? (
          <Alert variant="destructive" title={t("femme.clients.errorTitle")}>
            {saveError}
          </Alert>
        ) : null}

        <div>
          <Label htmlFor="quick-client-name">{t("femme.clients.fullName")}</Label>
          <Input
            id="quick-client-name"
            data-testid="quick-client-name"
            autoComplete="off"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              setErrors((p) => ({ ...p, fullName: undefined }));
            }}
            placeholder={t("femme.calendar.form.quickClient.namePlaceholder")}
            aria-invalid={errors.fullName ? "true" : "false"}
            aria-describedby={errors.fullName ? "quick-client-name-err" : undefined}
          />
          <FieldValidationError id="quick-client-name-err">{errors.fullName}</FieldValidationError>
        </div>

        <div>
          <Label htmlFor="quick-client-phone">{t("femme.clients.phone")}</Label>
          <Input
            id="quick-client-phone"
            data-testid="quick-client-phone"
            inputMode="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => {
              setPhone(formatParaguayPhone(e.target.value));
              setErrors((p) => ({ ...p, phone: undefined }));
              setDuplicate(null);
            }}
            placeholder={t("femme.clients.phonePlaceholder")}
            aria-invalid={errors.phone ? "true" : "false"}
            aria-describedby={errors.phone ? "quick-client-phone-err" : undefined}
          />
          <FieldValidationError id="quick-client-phone-err">{errors.phone}</FieldValidationError>
        </div>

        {duplicate ? (
          <Alert variant="warning" data-testid="quick-client-duplicate">
            <div className="flex flex-col gap-3">
              <p role="alert" className="text-sm">
                <strong>
                  {t("femme.calendar.form.quickClient.duplicateTitle")}
                </strong>{" "}
                {t("femme.calendar.form.quickClient.duplicateWho", {
                  name: duplicate.fullName,
                  phone: duplicate.phone ?? "",
                })}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Button
                  type="button"
                  data-testid="quick-client-use-existing"
                  className={ACTION_BUTTON}
                  onClick={() => onDone(duplicate, true)}
                >
                  {t("femme.calendar.form.quickClient.useExisting")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="quick-client-create-anyway"
                  className={ACTION_BUTTON}
                  disabled={saving}
                  onClick={() => void create()}
                >
                  {t("femme.calendar.form.quickClient.createAnyway")}
                </Button>
              </div>
            </div>
          </Alert>
        ) : null}

        <div>
          <Label htmlFor="quick-client-email">
            {t("femme.clients.email")}{" "}
            <span className="font-normal text-ink-3">
              ({t("femme.calendar.form.quickClient.optional")})
            </span>
          </Label>
          <Input
            id="quick-client-email"
            data-testid="quick-client-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((p) => ({ ...p, email: undefined }));
            }}
            placeholder="ana@example.com"
            aria-invalid={errors.email ? "true" : "false"}
            aria-describedby={errors.email ? "quick-client-email-err" : undefined}
          />
          <FieldValidationError id="quick-client-email-err">{errors.email}</FieldValidationError>
        </div>

        <p className="text-sm text-ink-3">{t("femme.calendar.form.quickClient.note")}</p>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            data-testid="quick-client-cancel"
            className={ACTION_BUTTON}
            onClick={onClose}
          >
            {t("femme.calendar.form.cancel")}
          </Button>
          {duplicate ? null : (
            <Button
              type="submit"
              data-testid="quick-client-save"
              className={ACTION_BUTTON}
              disabled={saving}
            >
              {saving ? t("femme.clients.saving") : t("femme.calendar.form.quickClient.saveAndUse")}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
