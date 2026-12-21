variable "subscription_id" {
  description = "Azure subscription ID where resources are deployed (maps to ARM_SUBSCRIPTION_ID)."
  type        = string
}

variable "environment" {
  description = "Environment name ('test', 'prod' or 'staging'). Used in resource naming and tags. 'staging' is the disposable prod-parity environment (docs/staging-env.md)."
  type        = string

  validation {
    condition     = contains(["test", "prod", "staging"], var.environment)
    error_message = "environment must be 'test', 'prod' or 'staging'."
  }
}

variable "manage_resource_providers" {
  description = "Whether this state owns the subscription-wide Microsoft.App / Microsoft.Communication provider registrations. Keep true for dev and prod. Staging shares the dev subscription, so it sets false: otherwise its apply fails (registration already exists) and its destroy would unregister Microsoft.App for the whole subscription and break dev."
  type        = bool
  default     = true
}

variable "ci_deployer_principal_id" {
  description = "Object ID of the CI/CD service principal (the deploy workflow's OIDC app) to grant Contributor on this environment's resource group. Empty (default) creates no role assignment. Staging sets it because its RG is recreated on every run, so a hand-made RG-scoped grant would disappear with it."
  type        = string
  default     = ""
}

variable "location" {
  description = "Azure region for Static Web Apps, Container Apps, Log Analytics, and resource group. Static Web Apps Free SKU is not available in all regions (e.g. eastus is unsupported); eastus2, centralus, westus2, and westeurope are typical options."
  type        = string
  default     = "eastus2"
}

variable "sql_server_location" {
  description = "Region for Azure SQL server and database only. Leave empty to match location. Some subscriptions return ProvisioningDisabled for SQL in certain regions — set this to a region where SQL creates successfully (try westeurope or centralus)."
  type        = string
  default     = ""
}

variable "name_prefix" {
  description = "Short prefix used in resource names (letters and numbers; keep lowercase)."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}$", var.name_prefix))
    error_message = "name_prefix must start with a letter and contain only lowercase letters, digits, and hyphens (2-21 chars)."
  }
}

variable "deployer_ip" {
  description = "Public IP of the operator machine to allow through the SQL Server firewall, in addition to the AllowAzureServices rule."
  type        = string
}

variable "entra_sql_admin_login" {
  description = "Display name of the Entra ID user or group to set as the SQL Server Entra administrator."
  type        = string
}

variable "entra_sql_admin_object_id" {
  description = "Object ID of the Entra ID user or group to set as the SQL Server Entra administrator."
  type        = string
}

variable "backend_container_image" {
  description = "Container image for the backend. Use GHCR, Docker Hub, or MCR (no Azure Container Registry in this stack)."
  type        = string
  default     = "mcr.microsoft.com/azuredocs/containerapps-helloworld:latest"
}

variable "backend_container_port" {
  description = "Port the container listens on (Spring Boot default 8080)."
  type        = number
  default     = 8080
}

variable "backend_min_replicas" {
  description = "Minimum Container Apps replicas. 0 enables scale-to-zero, which eliminates idle compute cost (recommended; cold-start RTO is acceptable)."
  type        = number
  default     = 0

  validation {
    condition     = var.backend_min_replicas >= 0 && var.backend_min_replicas <= 3
    error_message = "backend_min_replicas must be between 0 and 3."
  }
}

variable "backend_max_replicas" {
  description = "Maximum Container Apps replicas."
  type        = number
  default     = 1

  validation {
    condition     = var.backend_max_replicas >= 1 && var.backend_max_replicas <= 3
    error_message = "backend_max_replicas must be between 1 and 3."
  }
}

variable "backend_wake_schedule_enabled" {
  description = "Enable a KEDA cron scale rule that keeps the backend warm (1+ replicas) on a schedule, on top of the scale-to-zero min_replicas. Used to avoid cold-start latency during business hours."
  type        = bool
  default     = false
}

variable "backend_report_warmup_enabled" {
  description = "Whether the invoice-history report engine warms up (renders a throwaway xlsx/pdf) on startup. Disable on CPU-constrained, scale-to-zero environments to avoid the warmup thread starving the triggering cold-start request for CPU."
  type        = bool
  default     = true
}

variable "backend_reminder_interval_ms" {
  description = "How often (ms) the backend looks for appointment reminders due and sends them (APP_FEMME_REMINDERS_INTERVAL_MS). Hourly by default; test uses 2 minutes so a client demo sees the reminder arrive. A shorter interval never re-sends a reminder."
  type        = number
  default     = 3600000

  validation {
    condition     = var.backend_reminder_interval_ms >= 60000
    error_message = "backend_reminder_interval_ms must be at least 60000 (1 minute)."
  }
}

variable "backend_wake_schedule_timezone" {
  description = "IANA timezone for the wake schedule cron expressions (e.g. 'America/Asuncion')."
  type        = string
  default     = "America/Asuncion"
}

variable "backend_wake_schedule_start" {
  description = "Cron expression (KEDA cron scaler format) for when the backend should scale up to backend_wake_schedule_replicas. Default: 07:00, Monday-Saturday."
  type        = string
  default     = "0 7 * * 1-6"
}

variable "backend_wake_schedule_end" {
  description = "Cron expression (KEDA cron scaler format) for when the backend may resume scaling to zero. Default: 20:00, Monday-Saturday."
  type        = string
  default     = "0 20 * * 1-6"
}

variable "backend_wake_schedule_replicas" {
  description = "Desired replica count during the wake window."
  type        = number
  default     = 1

  validation {
    condition     = var.backend_wake_schedule_replicas >= 1
    error_message = "backend_wake_schedule_replicas must be at least 1."
  }
}

variable "sql_backup_storage_redundancy" {
  description = "Backup storage redundancy for the SQL database. 'Local' for test (cheapest); 'Zone' for prod (zone-resilient PITR backups, free-limit compatible)."
  type        = string
  default     = "Local"

  validation {
    condition     = contains(["Local", "Zone", "Geo"], var.sql_backup_storage_redundancy)
    error_message = "sql_backup_storage_redundancy must be 'Local', 'Zone', or 'Geo'."
  }
}

variable "log_analytics_daily_quota_gb" {
  description = "Daily ingestion cap for the Log Analytics workspace in GB. Prevents runaway cost. Set to -1 to disable the cap."
  type        = number
  default     = 0.5
}

variable "tags" {
  description = "Additional tags merged onto all supported resources. Environment and ManagedBy are always set automatically."
  type        = map(string)
  default     = {}
}

variable "frontend_custom_domains" {
  description = "Custom domains served by the pelu Static Web App (e.g. [\"sistema.flowbit.tech\"]). Each one is registered on the SWA by azurerm_static_web_app_custom_domain (DNS records are created by hand at the external DNS provider) and added as an allowed CORS origin. Two-label hostnames are treated as apex domains (TXT-token validation); anything deeper uses CNAME validation."
  type        = list(string)
  default     = []
}

variable "frontend_primary_domain" {
  description = "Domain (must be listed in frontend_custom_domains) used as the base URL of links in emails (activation, password reset), e.g. \"sistema.flowbit.tech\". Empty (default) uses the SWA default host. Exposed to the backend as APP_FRONTEND_PRIMARY_URL."
  type        = string
  default     = ""
}

variable "website_swa_name" {
  description = "Name of the separate marketing-website Static Web App (managed outside this Terraform). Empty (default) skips the website custom domain."
  type        = string
  default     = ""
}

variable "website_swa_resource_group" {
  description = "Resource group of the marketing-website Static Web App (var.website_swa_name)."
  type        = string
  default     = ""
}

variable "website_custom_domains" {
  description = "Custom domains registered on the marketing-website Static Web App (e.g. [\"www.flowbit.tech\", \"flowbit.tech\"]). A hostname can live on only one SWA, so none of these may also be in frontend_custom_domains. DNS is manual at the external provider: subdomains need a CNAME to the website SWA's default hostname before apply; two-label hostnames are treated as apex domains (TXT-token validation, then an ALIAS/A record)."
  type        = list(string)
  default     = []
}

variable "email_custom_domain" {
  description = "Verified custom domain for ACS Email (e.g. \"flowbit.tech\"). Empty (default) keeps every sender address on the AzureManaged domain (*.azurecomm.net) — set this only once the domain's DNS records (see output email_domain_verification_records) have been added at its DNS provider."
  type        = string
  default     = ""
}

variable "email_sender_username_reminders" {
  description = "Mailbox username (under var.email_custom_domain) used to send appointment-reminder emails."
  type        = string
  default     = "turnos"
}

variable "email_sender_username_invoices" {
  description = "Mailbox username (under var.email_custom_domain) used to send SIFEN invoice/KuDE emails."
  type        = string
  default     = "factura"
}

variable "email_sender_username_generic" {
  description = "Mailbox username (under var.email_custom_domain) used for every other email (account activation, password reset)."
  type        = string
  default     = "no-reply"
}

variable "email_domain_verification_enabled" {
  description = "Set to true only after the DNS records from output email_domain_verification_records have been added at var.email_custom_domain's DNS provider and had time to propagate. Triggers ACS's initiateVerification call for the Domain/SPF/DKIM/DKIM2 records. If verification still fails (DNS not yet visible), retry with `terraform apply -replace=azapi_resource_action.verify_custom_email_domain[\"Domain\"]` (etc.) once propagation completes."
  type        = bool
  default     = false
}

variable "key_vault_soft_delete_retention_days" {
  description = "RT-12 (Hardening_SIFEN.md): soft-delete retention for the Key Vault holding SIFEN certificate secrets and the JWT secret. Azure allows 7-90 days."
  type        = number
  default     = 7

  validation {
    condition     = var.key_vault_soft_delete_retention_days >= 7 && var.key_vault_soft_delete_retention_days <= 90
    error_message = "key_vault_soft_delete_retention_days must be between 7 and 90."
  }
}

variable "key_vault_purge_protection_enabled" {
  description = "RT-12: blocks permanently purging the Key Vault before soft-delete retention elapses, even by an owner. IRREVERSIBLE once true — recommended for prod (holds fiscal signing keys), not required for test."
  type        = bool
  default     = false
}

variable "backend_ai_logging_level" {
  description = "Issue #268: minimum log level the Application Insights Java agent ships to the `traces` table (OFF, ERROR, WARN, INFO, DEBUG, TRACE). Lower it (e.g. WARN) if log ingestion dominates the Log Analytics quota."
  type        = string
  default     = "INFO"
  validation {
    condition     = contains(["OFF", "ERROR", "WARN", "INFO", "DEBUG", "TRACE"], var.backend_ai_logging_level)
    error_message = "backend_ai_logging_level must be one of OFF, ERROR, WARN, INFO, DEBUG, TRACE."
  }
}

variable "sifen_environment" {
  description = "Which SIFEN environment the backend talks to (FEMME_SIFEN_ENVIRONMENT, HU-05 AC-04): TEST (sifen-test.set.gov.py) or PRODUCTION (sifen.set.gov.py). Production needs real per-tenant certificates, timbrado and CSC."
  type        = string
  default     = "TEST"
  validation {
    condition     = contains(["TEST", "PRODUCTION"], var.sifen_environment)
    error_message = "sifen_environment must be TEST or PRODUCTION."
  }
}

# Stock integration (HU-59..HU-67). Outbound calls to control-stock stay off until enabled here;
# the four secrets (app-femme-stock-client-secret, app-femme-stock-sso-secret,
# app-femme-integration-token-secret, app-femme-integration-client-secret) are created in this
# environment's Key Vault by an operator — never in Terraform state.
variable "stock_enabled" {
  description = "Whether the backend delivers outbox events to control-stock (APP_FEMME_STOCK_ENABLED)."
  type        = bool
  default     = false
}

variable "stock_api_base_url" {
  description = "control-stock API base URL, e.g. https://stock-api.<femme-domain> (APP_FEMME_STOCK_BASE_URL)."
  type        = string
  default     = ""
}

variable "stock_client_id" {
  description = "pelu's M2M client id in control-stock (APP_FEMME_STOCK_CLIENT_ID)."
  type        = string
  default     = "pelu"
}

# WhatsApp channel (HU-WAP-01..08). One shared WhatsApp Business number for every salon. The channel
# stays off until enabled here; the three secrets (app-femme-whatsapp-access-token — a PERMANENT
# system-user token, not a temporary test one —, app-femme-whatsapp-app-secret and
# app-femme-whatsapp-webhook-verify-token) are created in this environment's Key Vault by an
# operator — never in Terraform state.
variable "whatsapp_enabled" {
  description = "Platform switch of the WhatsApp channel (WHATSAPP_ENABLED). False = every message falls back to email."
  type        = bool
  default     = false
}

variable "whatsapp_phone_number_id" {
  description = "Phone number id of the shared WhatsApp Business number (WHATSAPP_PHONE_NUMBER_ID)."
  type        = string
  default     = ""
}

variable "whatsapp_business_account_id" {
  description = "WhatsApp Business Account id, used to read the template approval status (WHATSAPP_BUSINESS_ACCOUNT_ID)."
  type        = string
  default     = ""
}

variable "whatsapp_api_version" {
  description = "Meta Graph API version used for WhatsApp (WHATSAPP_API_VERSION)."
  type        = string
  default     = "v21.0"
}

# Conversational assistant (requirements/asistente/plan_asistente.md). Sizing variables are shared
# by prod and staging on purpose (scripts/staging/parity.py): override them in tfvars only for dev
# and update prod/staging together.
variable "assistant_model_deployment_name" {
  description = "Name of the Foundry model deployment (FEMME_AI_DEPLOYMENT)."
  type        = string
  default     = "femme-assistant"
}

variable "assistant_model_name" {
  description = "Foundry catalogue model for the assistant: a small, cheap model with tool calling."
  type        = string
  default     = "gpt-5-mini"
}

variable "assistant_model_version" {
  description = "Version of assistant_model_name. Confirm the current version in the Foundry catalogue for the region before applying."
  type        = string
  default     = "2025-08-07"
}

variable "assistant_model_sku" {
  description = "Deployment SKU. gpt-5-mini has no regional (\"Standard\") SKU in centralus (checked with `az cognitiveservices model list`). GlobalStandard (default): Azure may process prompts in any region, ~10% cheaper than DataZoneStandard and a larger quota pool; there is no data-residency requirement. DataZoneStandard keeps processing inside the US data zone."
  type        = string
  default     = "GlobalStandard"

  validation {
    condition     = contains(["Standard", "DataZoneStandard", "GlobalStandard"], var.assistant_model_sku)
    error_message = "assistant_model_sku must be Standard, DataZoneStandard or GlobalStandard."
  }
}

variable "assistant_model_capacity" {
  description = "Tokens-per-minute quota of the deployment, in thousands (10 = 10K TPM). Kept low: it caps cost until per-tenant quotas exist."
  type        = number
  default     = 30
}
