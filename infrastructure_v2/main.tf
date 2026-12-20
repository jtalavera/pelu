resource "random_string" "suffix" {
  length  = 6
  lower   = true
  special = false
  upper   = false
}

# RT-12/RT-18 (Hardening_SIFEN.md): the tenant this deployment's credentials belong to, needed to
# create the Key Vault (Entra tenant ID, not this app's own multi-tenant "tenant" concept).
data "azurerm_client_config" "current" {}

# ---------------------------------------------------------------------------
# Locals
# ---------------------------------------------------------------------------

locals {
  # SQL can be deployed in a different region if the subscription blocks Azure SQL
  # in `location` (ProvisioningDisabled).
  sql_location = trimspace(var.sql_server_location) != "" ? var.sql_server_location : var.location

  sql_fqdn = azurerm_mssql_server.main.fully_qualified_domain_name
  sql_db   = azurerm_mssql_database.app.name

  # Passwordless JDBC URL — no username/password; the Container App's system-assigned
  # managed identity authenticates via ActiveDirectoryMSI.
  jdbc_url = format(
    "jdbc:sqlserver://%s:1433;databaseName=%s;encrypt=true;trustServerCertificate=false;hostNameInCertificate=*.database.windows.net;loginTimeout=30;Authentication=ActiveDirectoryMSI",
    local.sql_fqdn,
    local.sql_db
  )

  # Comma-separated origins for CORS: the SWA default host plus the custom domains
  # registered on the Static Web App below (var.frontend_custom_domains).
  frontend_allowed_origins = join(",", concat(
    ["https://${azurerm_static_web_app.frontend.default_host_name}"],
    [for d in var.frontend_custom_domains : "https://${d}"]
  ))

  # Single base URL the backend uses to build links in emails (activation, password reset):
  # var.frontend_primary_domain when set, otherwise the SWA default host.
  frontend_primary_url = var.frontend_primary_domain != "" ? "https://${var.frontend_primary_domain}" : "https://${azurerm_static_web_app.frontend.default_host_name}"
  # Per-type sender addresses: once var.email_custom_domain is set (and verified — see the
  # "Azure Communication Services — email" section below), each sends from its own mailbox on
  # that domain; until then every one falls back to the single AzureManaged address, unchanged
  # from before this was split.
  email_domain_ready               = var.email_custom_domain != ""
  acs_azure_managed_sender_address = "DoNotReply@${azurerm_email_communication_service_domain.main.from_sender_domain}"
  acs_sender_address_reminders     = local.email_domain_ready ? "${var.email_sender_username_reminders}@${var.email_custom_domain}" : local.acs_azure_managed_sender_address
  acs_sender_address_invoices      = local.email_domain_ready ? "${var.email_sender_username_invoices}@${var.email_custom_domain}" : local.acs_azure_managed_sender_address
  acs_sender_address_generic       = local.email_domain_ready ? "${var.email_sender_username_generic}@${var.email_custom_domain}" : local.acs_azure_managed_sender_address

  # Tags applied to every resource. Additional tags can be passed via var.tags.
  tags = merge({
    Environment = var.environment
    ManagedBy   = "terraform"
  }, var.tags)
}

# ---------------------------------------------------------------------------
# Resource provider registrations (one-time per subscription)
# ---------------------------------------------------------------------------

# Registrations are subscription-wide, so only one state per subscription may own them:
# dev and prod do (manage_resource_providers = true); staging shares the dev subscription and
# does not, or its destroy would unregister Microsoft.App under the dev environment.

# Required for Container Apps (Microsoft.App).
resource "azurerm_resource_provider_registration" "app" {
  count = var.manage_resource_providers ? 1 : 0
  name  = "Microsoft.App"
}

# Required for Azure Communication Services.
resource "azurerm_resource_provider_registration" "communication" {
  count = var.manage_resource_providers ? 1 : 0
  name  = "Microsoft.Communication"
}

# The registrations used to be unconditional; these keep the existing dev/prod states from
# planning a destroy + create when they gained `count`. No-op in a fresh (staging) state.
moved {
  from = azurerm_resource_provider_registration.app
  to   = azurerm_resource_provider_registration.app[0]
}

moved {
  from = azurerm_resource_provider_registration.communication
  to   = azurerm_resource_provider_registration.communication[0]
}

# ---------------------------------------------------------------------------
# Resource group
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "main" {
  name     = "${var.name_prefix}-${var.environment}-rg"
  location = var.location
  tags     = local.tags
}

# CI/CD deploy rights on this RG (deploy-azure.yml: az containerapp update, SWA deploy). Only set
# for staging: its RG is deleted and recreated per run, so the grant has to live with it.
resource "azurerm_role_assignment" "ci_deployer_contributor" {
  count                = var.ci_deployer_principal_id != "" ? 1 : 0
  scope                = azurerm_resource_group.main.id
  role_definition_name = "Contributor"
  principal_id         = var.ci_deployer_principal_id
  principal_type       = "ServicePrincipal"
}

# ---------------------------------------------------------------------------
# Observability — Log Analytics + Application Insights
# ---------------------------------------------------------------------------

resource "azurerm_log_analytics_workspace" "main" {
  name                = "${var.name_prefix}-logs-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  # Daily cap prevents runaway cost; adjust via var.log_analytics_daily_quota_gb.
  # Issue #268: full OTel tracing (App Insights Java agent + browser RUM) will likely exceed the
  # historical 0.5GB/day. Measure real ingestion in dev for ~1 week after rollout (Usage table /
  # "Usage and estimated costs"), then set explicit dev/prod values — don't guess up front.
  daily_quota_gb = var.log_analytics_daily_quota_gb
  tags           = local.tags
}

resource "azurerm_application_insights" "main" {
  name                = "${var.name_prefix}-ai-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  workspace_id        = azurerm_log_analytics_workspace.main.id
  application_type    = "web"
  retention_in_days   = 30
  tags                = local.tags
}

# ---------------------------------------------------------------------------
# Frontend — Azure Static Web Apps (Free)
# ---------------------------------------------------------------------------

resource "azurerm_static_web_app" "frontend" {
  name                = "${var.name_prefix}-swa-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  sku_tier            = "Free"
  sku_size            = "Free"
  tags                = local.tags
}

# Custom domains on the pelu SWA. The DNS provider is external to Azure, so the records
# (apex TXT/ALIAS, subdomain CNAME -> default host) are edited by hand; this only registers
# and validates the hostname. Adopting a domain registered in the Portal: terraform import
# 'azurerm_static_web_app_custom_domain.frontend["<host>"]' '<swa_id>/customDomains/<host>'.
resource "azurerm_static_web_app_custom_domain" "frontend" {
  for_each          = toset(var.frontend_custom_domains)
  static_web_app_id = azurerm_static_web_app.frontend.id
  domain_name       = each.value
  validation_type   = length(split(".", each.value)) == 2 ? "dns-txt-token" : "cname-delegation"

  lifecycle {
    # validation_type is not returned by the API, so an imported domain would otherwise
    # plan a destroy/create (ForceNew) and drop the live hostname.
    ignore_changes = [validation_type]
  }
}

# Marketing website SWA (separate resource group, not managed here): only its custom domains
# live in this stack so the flowbit.tech DNS cut-over is declared next to the pelu domains.
# The apex flowbit.tech was moved from the pelu SWA to this one in the Portal; it is adopted by the
# import block below.
data "azurerm_static_web_app" "website" {
  count               = length(var.website_custom_domains) > 0 ? 1 : 0
  name                = var.website_swa_name
  resource_group_name = var.website_swa_resource_group
}

resource "azurerm_static_web_app_custom_domain" "website" {
  for_each          = toset(var.website_custom_domains)
  static_web_app_id = data.azurerm_static_web_app.website[0].id
  domain_name       = each.value
  validation_type   = length(split(".", each.value)) == 2 ? "dns-txt-token" : "cname-delegation"

  lifecycle {
    ignore_changes = [validation_type]
  }
}

# website_custom_domain (single string) became website_custom_domains (list).
moved {
  from = azurerm_static_web_app_custom_domain.website[0]
  to   = azurerm_static_web_app_custom_domain.website["www.flowbit.tech"]
}

# The apex flowbit.tech was added to the website SWA by hand in prod (Portal), so it exists in
# Azure but not in state: adopt it instead of creating it. Only prod has it; dev and staging have
# no website domains, so the import is a no-op there. Safe to delete once prod has been applied.
import {
  for_each = var.environment == "prod" ? toset(["flowbit.tech"]) : toset([])
  to       = azurerm_static_web_app_custom_domain.website[each.value]
  id       = "${data.azurerm_static_web_app.website[0].id}/customDomains/${each.value}"
}

# ---------------------------------------------------------------------------
# Database — Azure SQL Server + Serverless Database
# ---------------------------------------------------------------------------

resource "azurerm_mssql_server" "main" {
  name                          = "${var.name_prefix}sql${random_string.suffix.result}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = local.sql_location
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = true

  # Entra-only authentication: no SQL login/password exists.
  # The Container App connects via its system-assigned managed identity.
  azuread_administrator {
    login_username              = var.entra_sql_admin_login
    object_id                   = var.entra_sql_admin_object_id
    azuread_authentication_only = true
  }

  tags = local.tags
}

# Allow connections from other Azure services (required — Container Apps have no VNet).
resource "azurerm_mssql_firewall_rule" "allow_azure_services" {
  name             = "AllowAzureServices"
  server_id        = azurerm_mssql_server.main.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}

# Allow the operator/deployer machine for manual SQL admin tasks.
resource "azurerm_mssql_firewall_rule" "deployer" {
  name             = "AllowDeployer"
  server_id        = azurerm_mssql_server.main.id
  start_ip_address = var.deployer_ip
  end_ip_address   = var.deployer_ip
}

resource "azurerm_mssql_database" "app" {
  name      = "${var.name_prefix}_app_db"
  server_id = azurerm_mssql_server.main.id
  collation = "SQL_Latin1_General_CP1_CI_AS"

  # Basic tier: fixed 5 DTU, 2 GB max size, no auto-pause. Matches what's
  # actually deployed — set manually in the Portal in both environments as a
  # cost-mitigation stopgap during the useSessionRefresh 401 retry-loop
  # incident, and kept afterward. Terraform now reflects reality rather than
  # reverting the live databases back to serverless.
  sku_name = "Basic"

  # test: Local (cheapest). prod: Zone (zone-resilient PITR backups).
  storage_account_type = var.sql_backup_storage_redundancy

  tags = local.tags
}

resource "azurerm_mssql_server_extended_auditing_policy" "main" {
  server_id                               = azurerm_mssql_server.main.id
  log_monitoring_enabled                  = true
  storage_endpoint                        = null
  storage_account_access_key              = null
  storage_account_access_key_is_secondary = false
  retention_in_days                       = 0
}

# ---------------------------------------------------------------------------
# Azure Communication Services — email
# ---------------------------------------------------------------------------

resource "azurerm_email_communication_service" "main" {
  name                = "${var.name_prefix}-email-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  data_location       = "United States"
  tags                = local.tags

  depends_on = [azurerm_resource_provider_registration.communication]
}

resource "azurerm_email_communication_service_domain" "main" {
  name              = "AzureManagedDomain"
  email_service_id  = azurerm_email_communication_service.main.id
  domain_management = "AzureManaged"
}

resource "azurerm_communication_service" "main" {
  name                = "${var.name_prefix}-acs-${random_string.suffix.result}"
  resource_group_name = azurerm_resource_group.main.name
  data_location       = "United States"
  tags                = local.tags

  depends_on = [azurerm_resource_provider_registration.communication]
}

# Email delivery diagnostics: ACS accepts a send (HTTP 202) before the message is delivered, so the
# backend log alone can't tell delivered / bounced / suppressed / spam-filtered apart. These land in
# Log Analytics as ACSEmailSendMailOperational (accepted), ACSEmailStatusUpdateOperational
# (Delivered / Bounced / Suppressed / FilteredSpam...) and ACSEmailUserEngagementOperational.
resource "azurerm_monitor_diagnostic_setting" "acs_email" {
  name                       = "acs-email-diag"
  target_resource_id         = azurerm_communication_service.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "EmailSendMailOperational"
  }

  enabled_log {
    category = "EmailStatusUpdateOperational"
  }

  enabled_log {
    category = "EmailUserEngagementOperational"
  }
}

resource "azurerm_communication_service_email_domain_association" "main" {
  communication_service_id = azurerm_communication_service.main.id
  email_service_domain_id  = azurerm_email_communication_service_domain.main.id
}

# Custom domain for per-type sender addresses (turnos@/factura@/no-reply@<var.email_custom_domain>).
# Gated by var.email_custom_domain so this whole module keeps working (on the AzureManaged
# domain) before the domain is provisioned. Rollout is necessarily two-step because Azure can't
# verify DNS records that don't exist yet:
#   1. apply with only email_custom_domain set — creates this resource and computes
#      verification_records (see output email_domain_verification_records); add those at the
#      domain's DNS provider (not managed by this Terraform config) and wait for propagation.
#   2. apply again with email_domain_verification_enabled=true — fires initiateVerification for
#      each record type. Azure verifies asynchronously; check status in the Portal or via
#      `az communication email domain show`, and re-run with `-replace` on the relevant
#      azapi_resource_action if a record wasn't visible yet on the first attempt.
resource "azurerm_email_communication_service_domain" "custom" {
  count             = local.email_domain_ready ? 1 : 0
  name              = var.email_custom_domain
  email_service_id  = azurerm_email_communication_service.main.id
  domain_management = "CustomerManaged"
  tags              = local.tags
}

resource "azurerm_communication_service_email_domain_association" "custom" {
  count                    = local.email_domain_ready ? 1 : 0
  communication_service_id = azurerm_communication_service.main.id
  email_service_domain_id  = azurerm_email_communication_service_domain.custom[0].id
}

resource "azurerm_email_communication_service_domain_sender_username" "senders" {
  for_each = local.email_domain_ready ? {
    reminders = var.email_sender_username_reminders
    invoices  = var.email_sender_username_invoices
    generic   = var.email_sender_username_generic
  } : {}

  name                    = each.value
  email_service_domain_id = azurerm_email_communication_service_domain.custom[0].id
}

resource "azapi_resource_action" "verify_custom_email_domain" {
  for_each = local.email_domain_ready && var.email_domain_verification_enabled ? toset(
    ["Domain", "SPF", "DKIM", "DKIM2"]
  ) : toset([])

  type        = "Microsoft.Communication/emailServices/domains@2023-03-31"
  resource_id = azurerm_email_communication_service_domain.custom[0].id
  action      = "initiateVerification"
  method      = "POST"
  body        = { verificationType = each.value }
}

# ---------------------------------------------------------------------------
# Key Vault — RT-12/RT-13/RT-18 (Hardening_SIFEN.md): per-tenant SIFEN certificate secrets
# (.p12 + password, one pair per tenant, see KeyVaultSifenCertificateSecretStore) and the
# app-wide JWT signing secret (see KeyVaultSecretsEnvironmentPostProcessor). RBAC authorization
# only — no access policies, no SAS/connection-string auth. Write-only in this PR: apply per
# environment when ready (see infrastructure_v2.md post-apply steps for what has to happen
# immediately after, including a manual re-upload of every tenant's SIFEN certificate — RT-17).
# ---------------------------------------------------------------------------

# purge_protection_enabled below is deliberately environment-conditional
# (environments/dev|prod/terraform.tfvars): dev runs with it off so the vault is cheap to tear
# down, prod always sets it true. Semgrep can't evaluate the variable statically, so it flags this
# every time regardless of which environment applies — suppressed with justification below.
#
# network_acls default_action is "Allow" rather than "Deny": Container Apps is not on Key
# Vault's trusted-services bypass list, and this app runs outside a VNet, so a "Deny" default
# would block the backend's own data-plane calls regardless of its RBAC grant. Access control
# here is RBAC + Managed Identity by design, not network isolation — also suppressed below.
resource "azurerm_key_vault" "main" { # nosemgrep: terraform.azure.security.keyvault.keyvault-purge-enabled.keyvault-purge-enabled, terraform.azure.security.keyvault.keyvault-specify-network-acl.keyvault-specify-network-acl
  name                = "${var.name_prefix}-kv-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  tenant_id           = data.azurerm_client_config.current.tenant_id
  sku_name            = "standard"

  rbac_authorization_enabled = true

  # test: 7 days + no purge protection, cheap to tear down. prod: 90 days + purge protection is
  # IRREVERSIBLE once applied (a vault holding fiscal signing keys should not be purgeable).
  soft_delete_retention_days = var.key_vault_soft_delete_retention_days
  purge_protection_enabled   = var.key_vault_purge_protection_enabled

  # Container Apps here run outside a VNet (same reason azurerm_mssql_firewall_rule.allow_azure_services
  # allows 0.0.0.0/0) — access control is RBAC + Managed Identity, not network isolation.
  # default_action must be "Allow": Container Apps is NOT on Key Vault's trusted-services
  # bypass list, so a "Deny" default blocks the backend's own data-plane calls (and any
  # operator running `az keyvault secret set` from outside Azure) regardless of RBAC grants.
  public_network_access_enabled = true

  network_acls {
    default_action = "Allow"
    bypass         = "AzureServices"
  }

  tags = local.tags
}

# The app CREATES secrets on certificate upload (SifenCertificateService.upload), so read-only
# "Key Vault Secrets User" is not enough — it needs "Secrets Officer".
resource "azurerm_role_assignment" "backend_kv_secrets_officer" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

# So an operator can seed app-femme-jwt-secret post-apply (see infrastructure_v2.md) — its value
# must never enter Terraform state, so it's set out-of-band via `az keyvault secret set`.
resource "azurerm_role_assignment" "deployer_kv_secrets_officer" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_monitor_diagnostic_setting" "key_vault" {
  name                       = "kv-diag"
  target_resource_id         = azurerm_key_vault.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "AuditEvent"
  }
}

# ---------------------------------------------------------------------------
# Conversational assistant (requirements/asistente/plan_asistente.md, phase 0): Azure AI Foundry
# (kind AIServices — also hosts Speech and Content Safety). The backend orchestrates the agent
# loop itself, so only the model endpoint is needed, not a Foundry Agent Service project.
# Access is Entra ID only (Managed Identity / `az login`): no API keys exist.
# ---------------------------------------------------------------------------

resource "azurerm_cognitive_account" "foundry" { # nosemgrep: terraform.azure.security.cognitiveservices.cognitiveservices-public-network-access.cognitiveservices-public-network-access
  name                = "${var.name_prefix}-foundry-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  kind                = "AIServices"
  sku_name            = "S0"

  # Required for Entra ID (token) authentication against the data plane; also makes the endpoint
  # https://<subdomain>.cognitiveservices.azure.com/.
  custom_subdomain_name = "${var.name_prefix}-foundry-${random_string.suffix.result}"

  # Same trade-off as the Key Vault above: Container Apps runs outside a VNet, so access control
  # is RBAC + Managed Identity, not network isolation. API keys are disabled entirely.
  local_auth_enabled            = false
  public_network_access_enabled = true

  tags = local.tags
}

# Content filter with Prompt Shields (user-prompt jailbreak + indirect/document attacks) on top of
# the default harm categories. Indirect-attack detection matters here: salon data (client names,
# notes) flows into the model through tool results.
resource "azurerm_cognitive_account_rai_policy" "assistant" {
  name                 = "femme-assistant-policy"
  cognitive_account_id = azurerm_cognitive_account.foundry.id
  base_policy_name     = "Microsoft.DefaultV2"

  dynamic "content_filter" {
    for_each = setproduct(["Hate", "Sexual", "SelfHarm", "Violence"], ["Prompt", "Completion"])
    content {
      name               = content_filter.value[0]
      filter_enabled     = true
      block_enabled      = true
      severity_threshold = "Medium"
      source             = content_filter.value[1]
    }
  }

  content_filter {
    name               = "Jailbreak"
    filter_enabled     = true
    block_enabled      = true
    severity_threshold = "High"
    source             = "Prompt"
  }

  content_filter {
    name               = "Indirect Attack"
    filter_enabled     = true
    block_enabled      = true
    severity_threshold = "High"
    source             = "Prompt"
  }

  tags = local.tags
}

resource "azurerm_cognitive_deployment" "assistant" {
  name                   = var.assistant_model_deployment_name
  cognitive_account_id   = azurerm_cognitive_account.foundry.id
  rai_policy_name        = azurerm_cognitive_account_rai_policy.assistant.name
  version_upgrade_option = "NoAutoUpgrade"

  model {
    format  = "OpenAI"
    name    = var.assistant_model_name
    version = var.assistant_model_version
  }

  sku {
    name     = var.assistant_model_sku
    capacity = var.assistant_model_capacity
  }
}

# The backend calls the model (OpenAI User) and, from phase 4, issues Speech tokens (Cognitive
# Services User). The same grants go to the developer group so the backend can run locally
# against the real dev Foundry (see CLAUDE.md), mirroring the Key Vault / Service Bus pattern.
resource "azurerm_role_assignment" "backend_ai_openai_user" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

resource "azurerm_role_assignment" "backend_ai_cognitive_user" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services User"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

resource "azurerm_role_assignment" "deployer_ai_openai_user" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_role_assignment" "deployer_ai_cognitive_user" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services User"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_monitor_diagnostic_setting" "foundry" {
  name                       = "foundry-diag"
  target_resource_id         = azurerm_cognitive_account.foundry.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "Audit"
  }

  enabled_log {
    category = "RequestResponse"
  }

  enabled_metric {
    category = "AllMetrics"
  }
}

# ---------------------------------------------------------------------------
# Service Bus — RT-20 (Hardening_SIFEN.md): asynchronous SIFEN transmission. The issue request
# never calls SIFEN synchronously; it signs the document and enqueues a transmit attempt here
# instead. Basic tier: queues + scheduled messages only — no topics, no sessions, no duplicate
# detection, no transactions. Deployed in BOTH environments (dev/testing also needs to process
# against SIFEN's TEST environment asynchronously, not just prod). Write-only in this PR: apply
# per environment when ready.
# ---------------------------------------------------------------------------

resource "azurerm_servicebus_namespace" "main" {
  name                = "${var.name_prefix}-sb-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "Basic"
  # Managed Identity only — no SAS keys to leak (same posture as SQL's Entra-only auth).
  local_auth_enabled = false
  tags               = local.tags

  # Basic-tier constraints — Premium-only attributes that MUST NOT be set here:
  #   capacity, premium_messaging_partitions, zone_redundant, customer_managed_key, network_rule_set
}

resource "azurerm_servicebus_queue" "sifen_submission" {
  name         = "sifen-submission"
  namespace_id = azurerm_servicebus_namespace.main.id

  # Matches SifenSubmissionQueueListener.MAX_ATTEMPTS (initial attempt + 5 backoff retries).
  max_delivery_count = 6
  # Longer than the ~30s SIFEN timeout; Basic tier's maximum.
  lock_duration = "PT5M"
  # Basic tier's maximum (14 days) is not needed — the 72h signature transmission window is the
  # real bound on how long a message can usefully stay queued.
  default_message_ttl                  = "P7D"
  dead_lettering_on_message_expiration = true

  # Basic-tier constraints — setting any of these fails the apply:
  #   requires_session, requires_duplicate_detection, forward_to,
  #   forward_dead_lettered_messages_to, max_message_size_in_kilobytes (Premium only)
}

# Two narrow roles rather than one "Azure Service Bus Data Owner".
resource "azurerm_role_assignment" "backend_sb_sender" {
  scope                = azurerm_servicebus_queue.sifen_submission.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

resource "azurerm_role_assignment" "backend_sb_receiver" {
  scope                = azurerm_servicebus_queue.sifen_submission.id
  role_definition_name = "Azure Service Bus Data Receiver"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

# Same group granted Key Vault access via deployer_kv_secrets_officer above — lets developers run
# the backend locally against the real dev Service Bus queue instead of the in-process fallback.
resource "azurerm_role_assignment" "deployer_sb_sender" {
  scope                = azurerm_servicebus_queue.sifen_submission.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_role_assignment" "deployer_sb_receiver" {
  scope                = azurerm_servicebus_queue.sifen_submission.id
  role_definition_name = "Azure Service Bus Data Receiver"
  principal_id         = var.entra_sql_admin_object_id
}

# Stock integration (HU-60): wake-up queue for the stock outbox — same parameters and narrow roles
# as sifen-submission. The message only says "tenant X has pending events"; the outbox table is the
# source of truth and StockOutboxReconciler re-wakes anything a lost message missed.
resource "azurerm_servicebus_queue" "stock_integration" {
  name         = "stock-integration"
  namespace_id = azurerm_servicebus_namespace.main.id

  max_delivery_count                   = 6
  lock_duration                        = "PT5M"
  default_message_ttl                  = "P7D"
  dead_lettering_on_message_expiration = true
}

resource "azurerm_role_assignment" "backend_sb_stock_sender" {
  scope                = azurerm_servicebus_queue.stock_integration.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

resource "azurerm_role_assignment" "backend_sb_stock_receiver" {
  scope                = azurerm_servicebus_queue.stock_integration.id
  role_definition_name = "Azure Service Bus Data Receiver"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

resource "azurerm_role_assignment" "deployer_sb_stock_sender" {
  scope                = azurerm_servicebus_queue.stock_integration.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_role_assignment" "deployer_sb_stock_receiver" {
  scope                = azurerm_servicebus_queue.stock_integration.id
  role_definition_name = "Azure Service Bus Data Receiver"
  principal_id         = var.entra_sql_admin_object_id
}

resource "azurerm_monitor_diagnostic_setting" "service_bus" {
  name                       = "sb-diag"
  target_resource_id         = azurerm_servicebus_namespace.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "OperationalLogs"
  }
}

# ---------------------------------------------------------------------------
# Container App Environment + Backend Container App
# ---------------------------------------------------------------------------

resource "azurerm_container_app_environment" "main" {
  name                       = "${var.name_prefix}-cae-${random_string.suffix.result}"
  location                   = azurerm_resource_group.main.location
  resource_group_name        = azurerm_resource_group.main.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  tags                       = local.tags

  depends_on = [azurerm_resource_provider_registration.app]
}

resource "azurerm_container_app" "backend" {
  name                         = "${var.name_prefix}-backend"
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  max_inactive_revisions       = 0
  tags                         = local.tags

  # System-assigned managed identity — used for passwordless SQL authentication.
  # After apply, grant this identity as a DB user (see infrastructure_v2.md post-apply steps).
  identity {
    type = "SystemAssigned"
  }

  # No SQL password secret — authentication is handled by the managed identity.
  secret {
    name  = "acs-connection-string"
    value = azurerm_communication_service.main.primary_connection_string
  }

  secret {
    name  = "appinsights-connection-string"
    value = azurerm_application_insights.main.connection_string
  }

  template {
    min_replicas = var.backend_min_replicas
    max_replicas = var.backend_max_replicas

    # Keeps the backend warm on a schedule (e.g. business hours) on top of
    # scale-to-zero, to avoid cold-start latency for the first users each day.
    # min_replicas stays 0 so the app still scales down outside the window.
    dynamic "custom_scale_rule" {
      for_each = var.backend_wake_schedule_enabled ? [1] : []
      content {
        name             = "wake-schedule"
        custom_rule_type = "cron"
        metadata = {
          timezone        = var.backend_wake_schedule_timezone
          start           = var.backend_wake_schedule_start
          end             = var.backend_wake_schedule_end
          desiredReplicas = tostring(var.backend_wake_schedule_replicas)
        }
      }
    }

    # Keeps a replica alive while real HTTP traffic is arriving, independent of the
    # wake-schedule window above — without this, the app scales to zero ~5 min after
    # the cron window closes even under active use, since cron was the only scale
    # signal. Still scales to zero once traffic stops (same cooldown period).
    http_scale_rule {
      name                = "http-traffic"
      concurrent_requests = "10"
    }

    container {
      name   = "backend"
      image  = var.backend_container_image
      cpu    = 0.5
      memory = "1Gi"

      # Passwordless SQL via managed identity.
      # The MSSQL JDBC driver rejects any non-empty password when
      # Authentication=ActiveDirectoryMSI is set, so explicitly blank both vars
      # to override the local-dev defaults in application.properties.
      env {
        name  = "SPRING_DATASOURCE_URL"
        value = local.jdbc_url
      }

      env {
        name  = "SPRING_DATASOURCE_USERNAME"
        value = ""
      }

      env {
        name  = "SPRING_DATASOURCE_PASSWORD"
        value = ""
      }

      env {
        name  = "APP_FRONTEND_URL"
        value = local.frontend_allowed_origins
      }

      env {
        name  = "APP_FRONTEND_PRIMARY_URL"
        value = local.frontend_primary_url
      }

      env {
        name        = "ACS_CONNECTION_STRING"
        secret_name = "acs-connection-string"
      }

      env {
        name  = "ACS_SENDER_ADDRESS_REMINDERS"
        value = local.acs_sender_address_reminders
      }

      env {
        name  = "ACS_SENDER_ADDRESS_INVOICES"
        value = local.acs_sender_address_invoices
      }

      env {
        name  = "ACS_SENDER_ADDRESS_GENERIC"
        value = local.acs_sender_address_generic
      }

      env {
        name        = "APPLICATIONINSIGHTS_CONNECTION_STRING"
        secret_name = "appinsights-connection-string"
      }

      env {
        name  = "FEMME_KEYVAULT_ENABLED"
        value = "true"
      }

      env {
        name  = "FEMME_KEYVAULT_URI"
        value = azurerm_key_vault.main.vault_uri
      }

      env {
        name  = "FEMME_SERVICEBUS_ENABLED"
        value = "true"
      }

      env {
        # ServiceBusClientBuilder.fullyQualifiedNamespace() wants the FQDN, not
        # azurerm_servicebus_namespace.main.endpoint (an https://…:443/ URL).
        name  = "FEMME_SERVICEBUS_NAMESPACE"
        value = "${azurerm_servicebus_namespace.main.name}.servicebus.windows.net"
      }

      env {
        name  = "FEMME_SERVICEBUS_QUEUE"
        value = azurerm_servicebus_queue.sifen_submission.name
      }

      env {
        name  = "FEMME_SIFEN_ENVIRONMENT"
        value = var.sifen_environment
      }

      # Stock integration (HU-60..HU-65). Secrets come from Key Vault at boot
      # (KeyVaultSecretsEnvironmentPostProcessor), not from env vars.
      env {
        name  = "FEMME_SERVICEBUS_STOCK_QUEUE"
        value = azurerm_servicebus_queue.stock_integration.name
      }

      env {
        name  = "APP_FEMME_STOCK_ENABLED"
        value = tostring(var.stock_enabled)
      }

      env {
        name  = "APP_FEMME_STOCK_BASE_URL"
        value = var.stock_api_base_url
      }

      env {
        name  = "APP_FEMME_STOCK_CLIENT_ID"
        value = var.stock_client_id
      }

      # WhatsApp channel (HU-WAP-01). The three secrets (access token, Meta app secret, webhook
      # verify token) come from Key Vault at boot (KeyVaultSecretsEnvironmentPostProcessor), never
      # from env vars. Off by default: with WHATSAPP_ENABLED=false everything falls back to email.
      env {
        name  = "WHATSAPP_ENABLED"
        value = tostring(var.whatsapp_enabled)
      }

      env {
        name  = "WHATSAPP_PHONE_NUMBER_ID"
        value = var.whatsapp_phone_number_id
      }

      env {
        name  = "WHATSAPP_BUSINESS_ACCOUNT_ID"
        value = var.whatsapp_business_account_id
      }

      env {
        name  = "WHATSAPP_API_VERSION"
        value = var.whatsapp_api_version
      }

      # How often due appointment reminders are looked up and sent (hourly by default).
      env {
        name  = "APP_FEMME_REMINDERS_INTERVAL_MS"
        value = tostring(var.backend_reminder_interval_ms)
      }

      env {
        name  = "FEMME_REPORT_WARMUP_ENABLED"
        value = tostring(var.backend_report_warmup_enabled)
      }

      # Conversational assistant (plan_asistente.md): Foundry endpoint + model deployment. No
      # secrets — the backend authenticates with its Managed Identity (Entra ID).
      env {
        name  = "FEMME_AI_ENDPOINT"
        value = azurerm_cognitive_account.foundry.endpoint
      }

      env {
        name  = "FEMME_AI_DEPLOYMENT"
        value = azurerm_cognitive_deployment.assistant.name
      }

      env {
        name  = "FEMME_SPEECH_REGION"
        value = azurerm_cognitive_account.foundry.location
      }

      # Issue #268: minimum log level the App Insights Java agent captures into `traces`
      # (overrides applicationinsights.json) — the per-env ingestion lever for logs.
      env {
        name  = "APPLICATIONINSIGHTS_INSTRUMENTATION_LOGGING_LEVEL"
        value = var.backend_ai_logging_level
      }

      # TCP probes (Azure's own default for ingress-enabled apps). HTTP probes on
      # /health were previously used here, but Container Apps counts HTTP probe
      # traffic as container activity, which prevented scale-to-zero — the backend
      # (and the SQL database behind it) stayed on indefinitely instead of pausing
      # when idle. /health itself doesn't check anything beyond "the app is up"
      # (see HealthController), so TCP loses no real signal. Kept in Terraform so
      # deploy only needs `az containerapp update --image` and does not re-specify
      # probes in CI.
      startup_probe {
        transport               = "TCP"
        port                    = var.backend_container_port
        initial_delay           = 10
        interval_seconds        = 5
        timeout                 = 5
        failure_count_threshold = 60
      }

      liveness_probe {
        transport               = "TCP"
        port                    = var.backend_container_port
        initial_delay           = 0
        interval_seconds        = 30
        timeout                 = 5
        failure_count_threshold = 3
      }

      readiness_probe {
        transport               = "TCP"
        port                    = var.backend_container_port
        initial_delay           = 0
        interval_seconds        = 10
        timeout                 = 5
        failure_count_threshold = 3
        success_count_threshold = 1
      }
    }
  }

  ingress {
    external_enabled = true
    target_port      = var.backend_container_port
    transport        = "auto"

    traffic_weight {
      percentage      = 100
      latest_revision = true
    }
  }

  # CI deploys new images via `az containerapp update --image` between applies;
  # ignore drift here so `terraform apply` doesn't revert to backend_container_image.
  lifecycle {
    ignore_changes = [template[0].container[0].image]
  }
}

# ---------------------------------------------------------------------------
# Diagnostic settings
# ---------------------------------------------------------------------------

resource "azurerm_monitor_diagnostic_setting" "sql_server" {
  name                       = "sql-diag"
  target_resource_id         = "${azurerm_mssql_server.main.id}/databases/master"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "SQLSecurityAuditEvents"
  }

  depends_on = [azurerm_mssql_server_extended_auditing_policy.main]
}

resource "azurerm_monitor_diagnostic_setting" "sql_database" {
  name                       = "db-diag"
  target_resource_id         = azurerm_mssql_database.app.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "SQLInsights"
  }

  enabled_log {
    category = "Errors"
  }

  enabled_metric {
    category = "Basic"
  }
}

resource "azurerm_monitor_diagnostic_setting" "acs" {
  name                       = "acs-diag"
  target_resource_id         = azurerm_communication_service.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "ChatOperational"
  }

  enabled_log {
    category = "SMSOperational"
  }

  enabled_log {
    category = "AuthOperational"
  }
}

# Issue #268: Container App platform metrics (CPU, memory, replicas, requests) → workspace.
# Console/system logs already flow there via the Container App Environment's workspace binding.
resource "azurerm_monitor_diagnostic_setting" "backend" {
  name                       = "backend-diag"
  target_resource_id         = azurerm_container_app.backend.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_metric {
    category = "AllMetrics"
  }
}

# ---------------------------------------------------------------------------
# Observability workbooks (issue #268) — hand-authored templates under workbooks/, fully
# Terraform-managed. Infra: ops health, aggregate. Business: tenant-filterable KPIs.
# ---------------------------------------------------------------------------

locals {
  workbook_template_vars = {
    app_insights_id         = azurerm_application_insights.main.id
    container_app_id        = azurerm_container_app.backend.id
    sql_database_id         = azurerm_mssql_database.app.id
    servicebus_namespace_id = azurerm_servicebus_namespace.main.id
  }
}

resource "azurerm_application_insights_workbook" "infra" {
  # Workbook names must be GUIDs; uuidv5 keeps it stable across applies.
  name                = uuidv5("url", "${var.name_prefix}-${var.environment}-workbook-infra")
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  display_name        = "Femme - Infra (${var.environment})"
  source_id           = lower(azurerm_application_insights.main.id)
  category            = "workbook"
  data_json           = templatefile("${path.module}/workbooks/infra.json.tftpl", local.workbook_template_vars)
  tags                = local.tags
}

resource "azurerm_application_insights_workbook" "business" {
  name                = uuidv5("url", "${var.name_prefix}-${var.environment}-workbook-business")
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  display_name        = "Femme - Business (${var.environment})"
  source_id           = lower(azurerm_application_insights.main.id)
  category            = "workbook"
  data_json           = templatefile("${path.module}/workbooks/business.json.tftpl", local.workbook_template_vars)
  tags                = local.tags
}
