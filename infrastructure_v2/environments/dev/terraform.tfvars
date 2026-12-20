# Test/dev environment — subscription 677a6eab…
# Deploys on merge to develop via .github/workflows/deploy-v2.yml → GitHub Environment: v2-test

subscription_id = "677a6eab-1283-48ee-a110-f40cf4a6df42"

environment         = "test"
name_prefix         = "femme"
location            = "centralus"
sql_server_location = ""

# Operator IP allowed through the SQL firewall for manual admin tasks.
deployer_ip = "181.91.85.175"

# Entra ID group (recommended) or user to set as the SQL Entra administrator.
# After apply, connect as this principal to run the managed-identity DB user grant.
entra_sql_admin_login     = "femme-sql-admins"
entra_sql_admin_object_id = "53c652ae-0159-4a39-9a38-b7444c89156e"

backend_min_replicas = 0
backend_max_replicas = 1

# Scale-to-zero + 0.25 vCPU means cold starts are triggered by the first real request; the
# report-engine warmup thread would otherwise monopolize the single core and starve that
# request for ~27s (observed in test — see InvoiceHistoryReportWarmup).
backend_report_warmup_enabled = false

# Appointment reminders are looked up every 2 minutes in test (hourly elsewhere) so a client demo
# sees the email / WhatsApp reminder arrive. Only while the backend is awake (scale-to-zero).
backend_reminder_interval_ms = 120000

# No redundancy for test — cheapest option; restore from PITR if needed.
sql_backup_storage_redundancy = "Local"

log_analytics_daily_quota_gb = 0.5

# RT-12 (Hardening_SIFEN.md): cheap-to-tear-down settings for test — no purge protection.
key_vault_soft_delete_retention_days = 7
key_vault_purge_protection_enabled   = false

# Custom domain on the pelu Static Web App (DNS is manual at the external provider): create the
# CNAME demo -> the SWA default hostname (terraform output) before applying. Also added to the
# backend's allowed CORS origins.
frontend_custom_domains = ["demo.flowbit.tech"]
# Base URL for links in emails (activation, password reset).
frontend_primary_domain = "demo.flowbit.tech"

# Per-type ACS Email sender addresses (turnos@/factura@/no-reply@flowbit.tech). Step 1 of the
# rollout: this alone only creates the domain resource + computes verification_records (see
# `terraform output email_domain_verification_records`) — add those at flowbit.tech's DNS
# provider, then set email_domain_verification_enabled=true here once they've propagated.
email_custom_domain               = "flowbit.tech"
email_domain_verification_enabled = true

# SIFEN: this environment talks to the SIFEN testing endpoint (sifen-test.set.gov.py). It was
# switched to production by hand on 2026-10-10 and put back on TEST on 2026-10-14; only prod uses
# PRODUCTION.
sifen_environment = "TEST"

# Stock integration (HU-59..HU-67): the control-stock test API (control-stock-dev-rg / cstock-dev-api).
# Its four secrets live in this environment's Key Vault, created by an operator — see
# docs/stock-integration.md.
stock_enabled      = true
stock_api_base_url = "https://cstock-dev-api.salmonpebble-ee4220a9.eastus2.azurecontainerapps.io"

# WhatsApp channel (HU-WAP-01..08): see infrastructure_v2.md -> "WhatsApp channel". The three secrets
# (app-femme-whatsapp-access-token, -app-secret, -webhook-verify-token) live in this environment's
# Key Vault, created by an operator. Keep whatsapp_enabled = false until phone number id, secrets and
# the Meta webhook are all in place.
whatsapp_enabled = true
# Dev has its OWN WhatsApp account (the one that owns the Meta test number); production uses a
# different one, so dev's templates are separate (their buttons point to demo.flowbit.tech).
whatsapp_business_account_id = "1156772363613759"
# Meta TEST number (+1 555-645-6160). Never put the production number here.
whatsapp_phone_number_id = "1563261156862151"
