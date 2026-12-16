# Infrastructure v2

Cost-optimised Azure stack for Femme/Pelu: two long-lived environments (test, prod) plus a
disposable prod-parity **staging** environment (see [Staging](#staging-disposable-prod-parity)).

## Architecture

```
Browser
  ├── Azure Static Web App (Free) ─────────────── React SPA
  └── Azure Container App (Consumption)  ──────── Spring Boot :8080
        │  system-assigned managed identity
        ├── Azure SQL Database (Basic tier)
        ├── Azure Communication Services (email)
        └── Application Insights / Log Analytics
```

## Environments

| Environment | Branch | Subscription | GitHub Environment |
|---|---|---|---|
| test | `develop` | `677a6eab-…` | `v2-test` |
| prod | `main` | `9e394b80-…` | `v2-production` |
| staging | manual dispatch only | `677a6eab-…` (same as test) | `v2-staging` |

All environments run from this single root module with per-environment
`environments/<env>/backend.hcl` + `environments/<env>/terraform.tfvars`. Staging has no fork of
`main.tf`: it is a third tfvars file whose sizing must equal prod's (`scripts/staging/check-parity.sh`).

This is now the sole deploy pipeline — the legacy v1 pipeline and its Terraform
code (`infrastructure/`, `ci.yml`) have been retired.

## Estimated monthly cost

| Service | Test | Prod |
|---|---|---|
| Static Web App (Free) | $0 | $0 |
| Container App (min 0, 0.25 vCPU / 0.5 GiB) | $0–2 | $0–2 |
| Azure SQL (Basic tier, 5 DTU / 2 GB, no auto-pause) | ≈ $5 | ≈ $5 |
| SQL backup storage (Local / Zone) | $0–1 | $1–3 |
| Log Analytics (0.5 GB/day cap) | $0–3 | $0–3 |
| Application Insights (workspace-based) | $0–2 | $0–2 |
| Communication Services (email) | $0–1 | $0–1 |
| **Total** | **≈ $5–11** | **≈ $9–14** |

## Applying per environment

```bash
cd infrastructure_v2/

# Test
terraform init -backend-config=environments/dev/backend.hcl
terraform plan  -var-file=environments/dev/terraform.tfvars
terraform apply -var-file=environments/dev/terraform.tfvars

# Prod
terraform init  -reconfigure -backend-config=environments/prod/backend.hcl
terraform plan  -var-file=environments/prod/terraform.tfvars
terraform apply -var-file=environments/prod/terraform.tfvars

# Staging — never by hand: scripts/staging/up.sh / down.sh wrap these
terraform init  -reconfigure -backend-config=environments/staging/backend.hcl
terraform plan  -var-file=environments/staging/terraform.tfvars
```

`manage_resource_providers` (default `true`) controls the subscription-wide `Microsoft.App` /
`Microsoft.Communication` registrations. Staging sets it to `false` because it shares the test
subscription: a staging destroy must never unregister `Microsoft.App` under dev. The
registrations gained `count` for this; `moved {}` blocks in `main.tf` map the existing dev/prod
state addresses to `[0]`, so their plans show no change.

`-reconfigure` is needed when switching between environments on the same machine
(Terraform resets the local backend pointer).

## One-time bootstrap (before first `terraform init`)

### 1. Remote state storage

Each environment needs its own Azure Storage Account for Terraform state.

**Test** (already exists):
```
rg-terraform-state-dev / sttfstatedev3tfruqf0 / tfstate
```

**Prod** (create first):
```bash
# Run as a user with Owner or Contributor on the prod subscription
RESOURCE_GROUP="rg-terraform-state-prod"
STORAGE_ACCOUNT="sttfstateprod$(openssl rand -hex 5)"   # unique name
CONTAINER="tfstate"
LOCATION="eastus2"

az group create -n "$RESOURCE_GROUP" -l "$LOCATION"
az storage account create -n "$STORAGE_ACCOUNT" -g "$RESOURCE_GROUP" \
  -l "$LOCATION" --sku Standard_LRS --min-tls-version TLS1_2
az storage container create -n "$CONTAINER" \
  --account-name "$STORAGE_ACCOUNT"

echo "storage_account_name = \"$STORAGE_ACCOUNT\""
# Paste this value into environments/prod/backend.hcl
```

### 2. OIDC app registrations for CI/CD (one per subscription)

Create an Azure AD app + service principal with **Contributor** on the environment's
resource group, then add federated credentials for the workflows that deploy to it:

| Subject | Used by |
|---|---|
| `repo:OWNER/REPO:ref:refs/heads/develop` | push to develop → deploy-v2.yml |
| `repo:OWNER/REPO:ref:refs/heads/main` | push to main → deploy-v2.yml |
| `repo:OWNER/REPO:environment:v2-test` | job environment in deploy-v2.yml |
| `repo:OWNER/REPO:environment:v2-production` | job environment in deploy-v2.yml |
| `repo:OWNER/REPO:environment:v2-staging` | deploy-v2.yml (manual) and loadtest.yml → staging (test-subscription app; `scripts/staging/bootstrap.sh`) |

Store `clientId`, `tenantId`, and `subscriptionId` as secrets in the
corresponding GitHub Environment (`v2-test` / `v2-production`).

### 3. Entra SQL administrator

Create (or identify) an Entra ID group in `flowbittech.onmicrosoft.com` whose
members can manage the SQL database. Fill in `entra_sql_admin_login` and
`entra_sql_admin_object_id` in both `terraform.tfvars` files.

## Post-apply: grant the managed identity as a SQL DB user

After the first `terraform apply`, the Container App has a system-assigned
managed identity but cannot yet connect to SQL. Run this once per environment:

```bash
# Connect to the SQL server as the Entra admin (or a member of the admin group)
CONTAINER_APP_NAME="femme-backend"   # matches name_prefix + "-backend" in main.tf
SERVER_FQDN="<terraform output -raw sql_server_fqdn>"
DB_NAME="<terraform output -raw sql_database_name>"
MI_OBJECT_ID="<terraform output -raw container_app_principal_id>"

sqlcmd -S "$SERVER_FQDN" -d "$DB_NAME" \
  --authentication-method=ActiveDirectoryInteractive \
  -Q "
    CREATE USER [$CONTAINER_APP_NAME] FROM EXTERNAL PROVIDER WITH OBJECT_ID = '$MI_OBJECT_ID';
    ALTER ROLE db_datareader  ADD MEMBER [$CONTAINER_APP_NAME];
    ALTER ROLE db_datawriter  ADD MEMBER [$CONTAINER_APP_NAME];
    ALTER ROLE db_ddladmin    ADD MEMBER [$CONTAINER_APP_NAME];
  "
```

`db_ddladmin` is required so Flyway can run migrations on startup.

`WITH OBJECT_ID` is required. Dev, prod and staging all name their Container App
`femme-backend`, so Entra has several managed identities with that display name. Without it,
`FROM EXTERNAL PROVIDER` fails with *Msg 33131 … duplicate display name*. Existing users in
dev/prod are unaffected; this only matters when the user is (re)created.

## Post-apply: seed the Key Vault JWT secret (RT-12/RT-18)

After the first `terraform apply` that includes the Key Vault, the backend expects
`app-femme-jwt-secret` to already exist — it fetches this at boot
(`KeyVaultSecretsEnvironmentPostProcessor`) and **fails to start if it's missing**. Seed it
**before** deploying a backend image built from this story, using the *current* effective JWT
secret value (whatever `FEMME_JWT_SECRET` was set to previously, or the hardcoded dev default if
it was never overridden) — this migrates the value verbatim and rotates nothing, so no active
session is invalidated. Any *later* rotation (a genuinely new value) does invalidate every active
session — expected, not a bug.

```bash
KEY_VAULT_NAME="<terraform output -raw key_vault_name>"
az keyvault secret set --vault-name "$KEY_VAULT_NAME" --name app-femme-jwt-secret \
  --value "<the current JWT secret value>"
```

Requires the "Key Vault Secrets Officer" role on the vault — already granted by Terraform to
`entra_sql_admin_object_id` (see `azurerm_role_assignment.deployer_kv_secrets_officer`).

**Expect the first revision after a fresh apply to crash-loop for a few minutes** while the
Container App's "Key Vault Secrets Officer" role assignment propagates through Entra RBAC — this
is normal, not a sign anything is misconfigured.

**RT-17 — every tenant with a SIFEN certificate must re-upload it.** The migration that moves
certificate storage to Key Vault (`V34__sifen_certificates_keyvault_refs.sql`) deletes existing
`sifen_certificates` rows — there is deliberately no automated migration script (see the
migration's own header comment and RT-17 in `Hardening_SIFEN.md` for why). **Coordinate with every
tenant that has a certificate uploaded before applying this migration in an environment with real
tenant data** — after it runs, `SIFEN_ELECTRONIC_INVOICING` tenants cannot issue an invoice until
they re-upload via the existing certificate screen (`InvoiceController.issue` blocks on
`SIFEN_NO_VALID_CERTIFICATE` otherwise). Check the blast radius first:

```sql
SELECT tenant_id, COUNT(*) FROM sifen_certificates GROUP BY tenant_id;
```

## Operational notes: Service Bus (RT-20)

- **Scale-to-zero and the queue consumer.** `SifenSubmissionQueueListener` (the Service Bus
  consumer) runs *inside* the backend Container App. Both environments keep
  `backend_min_replicas = 0` — a deliberate decision, not an oversight — so while the container is
  scaled to zero, queued invoices are not transmitted until an unrelated HTTP request wakes it, or
  until prod's wake schedule (07:00–20:00 Mon–Sat, `backend_wake_schedule_enabled`) brings it up.
  `SifenSubmissionReconciler` (the retry/safety-net job) only runs while the app is alive, same as
  everything else in the JVM — it does not itself keep the container awake. Outside those hours,
  transmission latency for a queued invoice is bounded only by the next request that happens to
  arrive. If this latency becomes a real problem, the fix is `backend_min_replicas = 1` for
  SIFEN-enabled environments (an always-on cost) or a KEDA `azure-servicebus` scale rule — neither
  is wired up here.
- **Dead-letter queue.** A message lands in the DLQ (`sifen-submission/$deadletterqueue`) either
  because the consumer classified the failure as terminal (see `SifenSubmissionQueueListener`'s
  `Outcome.DEAD_LETTERED`) or because `max_delivery_count` (6) was exceeded. Per RT-20: an invoice
  in the DLQ is a fiscal document the app has given up on resolving by itself — it needs a human to
  look at it. No automated alert is wired up in this Terraform (there's no existing action
  group/alerting pipeline in this stack to hook into yet); until one exists, check manually:
  ```bash
  az servicebus queue show --resource-group <rg> --namespace-name <namespace-from-service_bus_namespace-output> \
    --name sifen-submission --query countDetails.deadLetterMessageCount
  ```

## SIFEN environment (`sifen_environment`)

Terraform sets the backend's `FEMME_SIFEN_ENVIRONMENT` from `sifen_environment` in each
`environments/<env>/terraform.tfvars` (`TEST` default, or `PRODUCTION`). `prod` is `PRODUCTION` and `dev` (the `test` environment) is
`TEST`. With `PRODUCTION`, documents go to `sifen.set.gov.py` and the KuDE drops the test legend. Each tenant needs its production
certificate (uploaded in the UI, stored in Key Vault), real timbrado and CSC. Never flip this by hand
in the Portal: the next `terraform apply` would revert it.

## Stock integration (HU-59..HU-67)

Terraform owns the `stock-integration` Service Bus queue, its four role assignments and the
Container App env vars (`APP_FEMME_STOCK_ENABLED`, `APP_FEMME_STOCK_BASE_URL`,
`APP_FEMME_STOCK_CLIENT_ID`, `FEMME_SERVICEBUS_STOCK_QUEUE`), driven by the `stock_enabled`,
`stock_api_base_url` and `stock_client_id` variables in each `environments/<env>/terraform.tfvars`.
`dev` points at the control-stock test API; `prod` is prepared ahead of time (`stock_enabled = true`,
no `stock_api_base_url` yet → the backend answers `STOCK_NOT_CONFIGURED` and sends nothing; the
`STOCK_MODULE` flag is OFF for every tenant). What Terraform does **not** manage, by design, must be
done per environment, in this order:

1. **control-stock exists** for the environment (its own repo/Terraform). Note its API URL and SPA URL.
   Its `pelu_issuer` must be `femme` (pelu signs the SSO token with `app.femme.stock.sso.issuer`,
   default `femme`) and `pelu_home_url` / `pelu_logout_url` must point at this environment's pelu
   SPA (`<spa>/app`, `<spa>/login?reason=stock_logout`).
2. **tfvars**: set `stock_enabled = true` (already true in prod) and `stock_api_base_url`;
   `terraform plan` should show only the `APP_FEMME_STOCK_BASE_URL` env var change; apply.
3. **Key Vault secrets** (values never in Terraform): `app-femme-stock-sso-secret` = Stock's
   `pelu-handoff-hs256-secret`, and `app-femme-stock-client-secret` = Stock's
   `pelu-platform-client-secret`. Copy them vault-to-vault so the values are never printed. The
   Stock→pelu direction (flags reconciler) additionally needs `app-femme-integration-token-secret`
   and `app-femme-integration-client-secret` — see `docs/stock-integration.md`. Restart the backend
   revision afterwards: secrets are read at boot. In prod, `app-femme-stock-sso-secret`,
   `app-femme-integration-token-secret` and `app-femme-integration-client-secret` were pre-generated
   with random values (pelu-originated: give the SSO one to Stock as `APP_STOCK_PELU_HS256_SECRET`
   and the client one as `APP_STOCK_PELU_CLIENT_SECRET`); only `app-femme-stock-client-secret`
   is still pending, because Stock defines it.
4. **GitHub Environment variable** `VITE_STOCK_SPA_URL` (the Stock SPA origin) and a frontend
   redeploy — without it the "Stock" menu item stays hidden.
5. Activate `STOCK_MODULE` for a tenant and check `stock_outbox` reaches `DONE` (operational
   notes in `docs/stock-integration.md`).

## WhatsApp channel (HU-WAP-01..08)

One shared WhatsApp Business number serves every salon (decision D9 of
`requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md`). Terraform owns only the
non-secret Container App env vars (`WHATSAPP_ENABLED`, `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_API_VERSION`), driven by the `whatsapp_*` variables in each
`environments/<env>/terraform.tfvars`. The default is **off** (`whatsapp_enabled = false`): every message
falls back to email, and `WHATSAPP_ENABLED=false` is also the emergency switch (HU-WAP-08).

What Terraform does **not** manage, by design, per environment:

1. **Key Vault secrets** (values never in Terraform), read at boot, so restart the revision afterwards:
   `app-femme-whatsapp-access-token` (a **permanent** system-user token, not a temporary test one),
   `app-femme-whatsapp-app-secret` (the Meta app secret; signs every webhook `POST`) and
   `app-femme-whatsapp-webhook-verify-token` (any random string, also typed in Meta's webhook setup).
2. **tfvars**: `whatsapp_phone_number_id`, `whatsapp_business_account_id`, then `whatsapp_enabled = true`.
   If `WHATSAPP_ENABLED=true` but a value is missing the channel stays OFF and the Platform → WhatsApp
   page lists the missing names (never their values).
3. **Meta webhook**: callback `https://<api>/api/whatsapp/webhook`, the verify token above, and the
   `messages` (delivery statuses, button replies and «BAJA»), `message_template_status_update`,
   `message_template_quality_update` and `phone_number_quality_update` fields subscribed. With
   scale-to-zero, call `/health` first so Meta's verification request does not time out on a cold start.
4. **Flags**: `ONLINE_BOOKING` and `WHATSAPP_REMINDERS` start OFF globally; the channel only works for a
   salon with both on. Check the template statuses in Platform → WhatsApp before enabling any salon.

### Production number (+595 972 754419)

Production uses the real number, not the Meta test number. Meta ids (public, not secrets): messaging account
`1475598017397051`, phone number id `1550088868177531` (both in `environments/prod/terraform.tfvars`). The 7 templates
are approved in that account in Spanish (`es`); the cancellation one is **`pelu_turno_cancelado_v2`** (the first version
was created as Marketing by mistake and Meta blocks the old name for about four weeks), so the release that ships
this tfvars must also ship the code that looks for `_v2`.

First production test, in this order (each step is by hand; nothing here is applied by Terraform):

1. **Key Vault secrets** (prod vault): `app-femme-whatsapp-access-token` (permanent token of a system user that has
   the account `1475598017397051` assigned with full control), `app-femme-whatsapp-app-secret`,
   `app-femme-whatsapp-webhook-verify-token` and **`app-femme-booking-token-secret`** (>= 32 chars). Without the last
   one there is no management link, the template buttons cannot be built and every notice goes by email.
2. Apply Terraform for prod and **restart the revision** (secrets are read at boot).
3. **Meta webhook** of the app `Flowbit notifications`: callback `https://<api prod>/api/whatsapp/webhook` (see the
   `container_app_fqdn` output), the verify token, the four fields. One app has one callback: pointing it at prod
   stops dev from receiving delivery statuses.
4. **Platform -> WhatsApp**: channel operational, no missing names, "Actualizar estado en Meta" shows the 7 templates
   `APPROVED`, then a test send of each one to your own phone.
5. **Flags**: `ONLINE_BOOKING` and `WHATSAPP_REMINDERS` globally, then on a single pilot salon, which needs a booking
   address (slug) and its "Recordatorios de turnos" and "Respuestas por botón" switches on.

Rollback without a deploy: Platform -> WhatsApp "Interruptor de plataforma" (everything goes by email).

## Online booking (public page)

`requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md`, track A (RSV). Terraform
adds nothing: the public page is served by the same SPA and API. The links it builds use the existing
`app.frontend.url` / `APP_FRONTEND_PRIMARY_URL` (the environment's public address).

Per environment, by hand (values never in Terraform), read at boot, so restart the revision afterwards:

1. **Key Vault secret** `app-femme-booking-token-secret`: a random string of **at least 32 characters**
   (e.g. `openssl rand -base64 48`). It signs the management links sent to clients (RSV-06). Without it a
   salon cannot turn bookings on (`BOOKING_NOT_CONFIGURED`). Use a different value per environment, and do
   not rotate it lightly: every link already sent stops working.
2. **Flag** `ONLINE_BOOKING`: starts OFF globally; a Platform Admin enables it per tier or salon.

## Conversational assistant (Azure AI Foundry)

`requirements/asistente/plan_asistente.md`, phase 0. Terraform creates, in `var.location`:

- `azurerm_cognitive_account.foundry` (kind `AIServices`, `custom_subdomain_name`, `local_auth_enabled = false`): **Entra ID only, no API keys**. It also hosts Speech (phase 4).
- `azurerm_cognitive_account_rai_policy.assistant`: content filter with Prompt Shields (jailbreak + indirect attack) on top of the default harm categories.
- `azurerm_cognitive_deployment.assistant`: the model (`assistant_model_name`, default `gpt-5-mini`; `assistant_model_version`, `assistant_model_sku`, `assistant_model_capacity` in thousands of TPM). `gpt-5-mini` has **no regional `Standard` SKU in `centralus`** (check with `az cognitiveservices model list --location centralus` and `az cognitiveservices usage list --location centralus`), so the default is `GlobalStandard`: Azure may process prompts in any region, about 10% cheaper per token than `DataZoneStandard` and with a larger quota pool. There is no data-residency requirement; switch to `DataZoneStandard` (US data zone only) if one appears. Re-check model, version and quota before applying in another region/environment. Sizing variables must stay identical in prod and staging (`scripts/staging/parity.py`).
- Role assignments *Cognitive Services OpenAI User* and *Cognitive Services User* for the Container App identity and for the `femme-sql-admins` group (local development against the dev Foundry).
- Diagnostic setting to Log Analytics, and the Container App env vars `FEMME_AI_ENDPOINT`, `FEMME_AI_DEPLOYMENT`, `FEMME_SPEECH_REGION` (no secrets).

`providers.tf` sets `cognitive_account.purge_soft_delete_on_destroy = true`: a soft-deleted account keeps its custom subdomain reserved, which would break the next `scripts/staging/up.sh`.

Post-apply check (dev): with `az login` and membership in `femme-sql-admins`, get the endpoint with `az cognitiveservices account list -g femme-test-rg --query "[?kind=='AIServices'].properties.endpoint" -o tsv` (there is no Terraform output for it), then run the opt-in smoke test against the real deployment: `FEMME_AI_ENDPOINT=<endpoint> FEMME_AI_DEPLOYMENT=femme-assistant ./gradlew cleanTest test --tests '*FoundryLiveTest' --no-daemon -i`. For the full chat, run the backend with those two variables (see CLAUDE.md), turn `ASSISTANT_CHATBOT` on for a tenant and ask a question; token usage and latency appear in the `femme.assistant.*` custom metrics (Application Insights). The flag is born OFF in every environment.

## SQL free-limit grant (not enabled — known limitation)

Azure grants one serverless General Purpose database per subscription up to
100,000 free vCore-seconds (~27.7 vCore-hours) and 32GB storage per month via
`useFreeLimit`. This was investigated but **cannot be applied to these
databases**: Azure rejects converting an already-provisioned "paid" database
to the free tier (`ProvisioningDisabled: Cannot update paid database to free
database`), via both the ARM API directly and `az sql db update`. The free
offer can only be selected at database creation. Recreating the databases to
pick it up isn't worth the risk to live data for the ~$15/month it would
save. If this ever needs revisiting, it would require a new database created
with `useFreeLimit` set from the start (and a data migration), not a
Terraform/CLI update to the existing one.

## GitHub Environments (configure in GitHub repo settings)

Create **v2-test** and **v2-production** by hand. **v2-staging** is created by
`scripts/staging/bootstrap.sh` (owner as required reviewer), and `up.sh` / `down.sh` refresh or
clear its resource-specific secrets on every recreate, plus `LOADTEST_BASE_URL` and
`LOADTEST_USERS_JSON` for `loadtest.yml`. Each environment has:

| Secret | Description |
|---|---|
| `AZURE_CLIENT_ID` | App registration client ID for OIDC login |
| `AZURE_TENANT_ID` | `flowbittech.onmicrosoft.com` tenant ID |
| `AZURE_SUBSCRIPTION_ID` | Target subscription (`677a6eab…` / `9e394b80…`) |
| `AZURE_CONTAINER_APP_NAME` | Name of the Container App (e.g. `femme-backend`) |
| `AZURE_RESOURCE_GROUP_NAME` | Resource group name (e.g. `femme-test-rg`) |
| `VITE_API_BASE_URL` | Backend FQDN (`terraform output -raw container_app_fqdn`) |
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | `terraform output -raw static_web_app_api_key` |
| `GHCR_USERNAME` *(optional)* | GitHub username for private GHCR pulls |
| `GHCR_READ_PACKAGES_PAT` *(optional)* | PAT with `read:packages` scope |

And one environment **variable** (Settings → Environments → Variables, not a secret):

| Variable | Description |
|---|---|
| `VITE_APPINSIGHTS_CONNECTION_STRING` | Browser RUM (issue #268): `terraform output -raw app_insights_connection_string`. Unset → frontend telemetry stays off. |
| `VITE_STOCK_SPA_URL` | Stock integration (HU-65): origin of the control-stock SPA for this env (no trailing slash), e.g. `https://gray-bay-06ebbd90f.3.azurestaticapps.net` for `v2-test`. Baked in at build time; unset → the "Stock" menu item stays hidden. |

## Observability (issue #268)

Backend and frontend both report to the env's single Application Insights resource
(`azurerm_application_insights.main`), told apart by `cloud_RoleName`:
`femme-backend` / `femme-frontend`.

- **Backend.** The Application Insights Java agent is baked into the image and attached via
  `-javaagent`. See `src/backend/Dockerfile` and `src/backend/applicationinsights.json`.
  - It auto-captures requests, JDBC/HTTP/Service Bus dependencies, exceptions and logs.
  - Custom metrics come from `SifenCallMetrics` (`sifen.operation`) and `BusinessMetrics`
    (`femme.*`) through the OpenTelemetry API.
  - Sampling is rate-limited to 5 req/s.
  - The captured log level is `var.backend_ai_logging_level` (default `INFO`).
- **Frontend.** `src/frontend/src/telemetry/appInsights.ts` uses W3C `traceparent` correlation,
  so one `operation_Id` spans browser → API → SQL.
- **Workbooks.** Terraform-managed, from `workbooks/*.json.tftpl`. In the Portal: Application
  Insights → Workbooks.
  - "Femme - Infra (<env>)": ops health, aggregate.
  - "Femme - Business (<env>)": filterable by tenant ID.
  - The templates are plain workbook JSON (`Notebook/1.0`) with `${...}` placeholders for resource
    IDs. Keep KQL free of `${`/`%{` so `templatefile()` doesn't interpret it.

Rollout checklist (per env, dev first):

1. `terraform apply`. This adds the 2 workbooks, the Container App metrics diagnostic setting, and
   the agent log-level env var.
2. Set the frontend variable:
   `gh variable set VITE_APPINSIGHTS_CONNECTION_STRING --env v2-test --body "$(terraform output -raw app_insights_connection_string)"`.
3. Merge/deploy. The next backend image carries the agent, and the next frontend build carries
   RUM.
4. **Memory/CPU headroom.** The agent adds heap, metaspace and startup CPU on a 0.5 vCPU / 1Gi
   container. Watch `WorkingSetBytes`, restarts and cold-start time on the Infra workbook.
   Levers:
   - lower `sampling.requestsPerSecond` in `applicationinsights.json`
   - lower `backend_ai_logging_level` (e.g. `WARN`)
   - reduce `-XX:MaxRAMPercentage`
5. **Ingestion cap.** Leave `log_analytics_daily_quota_gb` as is at first. After ~1 week in dev,
   read the real volume, then set explicit dev/prod values:
   `Usage | where TimeGenerated > ago(7d) | summarize GB = sum(Quantity) / 1024 by DataType, bin(TimeGenerated, 1d)`.
   When the cap is hit, ingestion stops for the rest of the day, so the workbooks go blank.

## Staging (disposable prod parity)

Full plan, safeguards and acceptance checks: [docs/staging-env.md](../docs/staging-env.md).

- **What:** `femme-staging-rg` in the test subscription, state `staging.tfstate` in the test state
  account. It is built from the same module with prod's sizing, and is **destroyed and recreated**
  for every important change, never patched by hand.
- **Parity is enforced:** `scripts/staging/check-parity.sh` (CI: `staging-parity.yml`) fails on
  any prod/staging tfvars difference outside the allowlist: subscription, naming, `sifen_environment
  = TEST`, Key Vault purge settings, prod domains, Stock URL, provider registrations, CI grant, and
  operator/admin IDs. `up.sh` also compares the **live** prod SQL tier, Container App
  size/scale and Log Analytics settings, because the SQL tier was once changed in the Portal.
- **Lifecycle:** one-time `scripts/staging/bootstrap.sh`, then for each test:

  ```bash
  scripts/staging/up.sh --data=prod|loadtest|empty --ref=<branch or tag> [--bacpac=…] [--recreate]
  scripts/staging/down.sh            # destroy, purge the vault, clear v2-staging secrets
  scripts/staging/down.sh --fallback # destroy stuck: az group delete + drop staging.tfstate
  ```

- **Data modes:**
  - `prod`: a sanitized point-in-time snapshot (`export-prod-snapshot.sh`, expires after 7 days).
    The sanitization is mandatory and verified before deploy: undeliverable e-mails, dummy phones,
    one shared password, no certificates/CSC/tokens, pending SIFEN/outbox work voided.
  - `loadtest`: a golden multi-tenant DB (`seed-golden-db.sh`, `loadtest/seed`).
  - `empty`: a fresh Flyway schema.
- **Persistent data** lives outside the disposable RG in `femme-staging-data-rg` (private, no
  shared-key auth, RBAC limited to `femme-sql-admins`): snapshots, golden BACPACs, k6 reports and
  the SIFEN numbering high-water mark.
- **CI rights:** Terraform grants the deploy app Contributor on `femme-staging-rg`
  (`ci_deployer_principal_id`), so the grant comes back with every recreate.
- **Cost:** about the same per day as prod while it exists (≈ $0.55/day). Tear it down when idle.

## DR runbook (RTO 1h / RPO 10 min)

- **RPO 10 min** — Azure SQL automatic PITR (transaction-log backups every ~5–10 min),
  7-day retention. Prod backups use Zone-redundant storage so a single AZ failure
  does not affect restore capability.
- **RTO 1h** — in the event of a full environment loss:
  1. `terraform apply` to recreate resources in the same or a new region.
  2. `az containerapp update --image` to re-point to the last GHCR image.
  3. Azure SQL point-in-time restore to recover data.
  4. Re-run the managed-identity DB user grant (see above).
  5. Update `VITE_API_BASE_URL` and re-deploy frontend if FQDNs changed.

## v1 retirement (done)

v1 has been fully retired: `.github/workflows/ci.yml` and the `infrastructure/`
Terraform code were removed once v2 traffic was confirmed and the v1 Azure
resources were decommissioned.
