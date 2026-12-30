import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, Modal } from "@design-system";
import { femmePostJson } from "../api/femmeClient";
import { translateApiError } from "../api/parseApiErrorMessage";
import { formatParaguayPhone, isCompleteParaguayPhone } from "../lib/paraguayPhone";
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

type Errors = { fullName?: string; phone?: string; document?: string; email?: string };

/** What `POST /api/clients` answers: the ficha, and `existing` when it was already there (HU-144). */
type CreatedClient = QuickClient & { existing?: boolean };

/** A RUC (digits, hyphen, check digit) or a CI: letters/digits with dots, hyphens or spaces; 3–20 once cleaned. */
function isValidDocument(raw: string): boolean {
  const text = raw.trim();
  if (!/^[\p{L}\p{N}.\- ]+$/u.test(text)) return false;
  const length = text.replace(/[^\p{L}\p{N}]/gu, "").length;
  return length >= 3 && length <= 20;
}

/**
 * HU-125 · «Nuevo cliente» from inside «Nuevo turno»: only what is needed to book (name, phone, CI or
 * RUC, email); the rest is completed later in Clientes. HU-144: when the phone AND the CI / RUC are
 * already on an active ficha the server returns that one (nothing is created) and the dialog hands
 * it to the turno, so the same person is not filed twice.
 */
export function QuickClientDialog({ open, initialName, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFullName(initialName);
    setPhone("");
    setDocumentNumber("");
    setEmail("");
    setErrors({});
    setSaveError(null);
    setSaving(false);
  }, [open, initialName]);

  async function save() {
    const next: Errors = {};
    if (!fullName.trim()) next.fullName = t("femme.clients.fullNameRequired");
    if (phone.trim() && !isCompleteParaguayPhone(phone.trim())) {
      next.phone = t("femme.clients.phoneInvalid");
    }
    if (documentNumber.trim() && !isValidDocument(documentNumber)) {
      next.document = t("femme.clients.documentInvalid");
    }
    if (email.trim() && !isValidEmail(email.trim())) next.email = t("femme.clients.emailInvalid");
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      const doc = documentNumber.trim();
      // A RUC is written «digits-digit»; anything else is a CI / identity document.
      const isRuc = /^\d+-\d+$/.test(doc);
      const created = await femmePostJson<CreatedClient>("/api/clients", {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        ruc: isRuc ? doc : null,
        identityDocumentNumber: doc && !isRuc ? doc : null,
        identityDocumentType: doc ? (isRuc ? "RUC" : "CEDULA_PARAGUAYA") : null,
      });
      onDone(created, created.existing === true);
    } catch (e) {
      setSaveError(translateApiError(e, t, "femme.clients.saveError"));
    } finally {
      setSaving(false);
    }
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
            }}
            placeholder={t("femme.clients.phonePlaceholder")}
            aria-invalid={errors.phone ? "true" : "false"}
            aria-describedby={errors.phone ? "quick-client-phone-err" : undefined}
          />
          <FieldValidationError id="quick-client-phone-err">{errors.phone}</FieldValidationError>
        </div>

        <div>
          <Label htmlFor="quick-client-document">
            {t("femme.clients.document")}{" "}
            <span className="font-normal text-ink-3">
              ({t("femme.calendar.form.quickClient.optional")})
            </span>
          </Label>
          <Input
            id="quick-client-document"
            data-testid="quick-client-document"
            autoComplete="off"
            value={documentNumber}
            onChange={(e) => {
              setDocumentNumber(e.target.value);
              setErrors((p) => ({ ...p, document: undefined }));
            }}
            placeholder={t("femme.clients.documentPlaceholder")}
            aria-invalid={errors.document ? "true" : "false"}
            aria-describedby={errors.document ? "quick-client-document-err" : "quick-client-document-hint"}
          />
          <p id="quick-client-document-hint" className="mt-1 text-xs text-ink-3">
            {t("femme.calendar.form.quickClient.documentHint")}
          </p>
          <FieldValidationError id="quick-client-document-err">{errors.document}</FieldValidationError>
        </div>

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
          <Button
            type="submit"
            data-testid="quick-client-save"
            className={ACTION_BUTTON}
            disabled={saving}
          >
            {saving ? t("femme.clients.saving") : t("femme.calendar.form.quickClient.saveAndUse")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
