# Staging environment (`femme-staging-rg`) — plan

> Status: **implemented as code, not applied yet.** All files for T1…T8 are in the repo (see §8).
> Nothing has been applied to Azure or GitHub. The acceptance checks below run on first use (§9).

## 1. Purpose & principles

A **disposable, production-like** environment used to test important changes before they reach
production (risky migrations, infra changes, performance-sensitive features, release candidates).

| | |
|---|---|
| Subscription | `677a6eab-1283-48ee-a110-f40cf4a6df42` (same as dev/test) |
| Resource group | `femme-staging-rg` (`${name_prefix}-${environment}-rg` with `environment = "staging"`) |
| Lifecycle | Created on demand, **destroyed and recreated** for every important change. Never patched by hand. |
| Data | One of: **(A)** sanitized snapshot of the prod DB, **(B)** "golden" multi-tenant load-test DB, **(C)** empty (fresh Flyway) |

Principles:

1. **Prod parity is enforced, not remembered.** Every SKU, size, replica count, concurrency
   setting, scale rule, probe, quota and retention that affects performance, cost or scalability
   is identical to prod. The only allowed differences are listed in §2.2, and a check (T2) fails
   on any other drift.
2. **Same code, same Terraform.** Staging is a third environment of the existing
   `infrastructure_v2/` root module. There is no fork or copy of `main.tf`.
3. **One command up, one command down** (`scripts/staging/up.sh`, `scripts/staging/down.sh`).
4. **Staging can never reach real people or real systems.** No real emails, no SIFEN
   PRODUCTION, no Stock calls, no usable prod credentials.

## 2. Parity matrix

### 2.1 Must match prod

Values hard-coded in `infrastructure_v2/main.tf` match automatically because staging uses the
same module. Values that come from tfvars must be copied from `environments/prod/terraform.tfvars`
into `environments/staging/terraform.tfvars`, and T2 verifies them.

| Resource / parameter | Prod value | Source |
|---|---|---|
| Region (`location`, `sql_server_location`) | `centralus`, `""` | tfvars |
| Static Web App SKU | `Free` | main.tf |
| Container App CPU / memory | 0.5 vCPU / 1Gi | main.tf |
| Container App `min_replicas` / `max_replicas` | 0 / 1 | tfvars |
| HTTP scale rule `concurrent_requests` | 10 | main.tf |
| Wake schedule (KEDA cron) | enabled, 07:00–20:00 Mon–Sat, `America/Asuncion`, 1 replica | tfvars (+ variable defaults) |
| `backend_report_warmup_enabled` | `true` (default; dev overrides it to `false`, staging **must not**) | tfvars |
| Startup / liveness / readiness probes | TCP, same timings | main.tf |
| Revision mode | Single, `max_inactive_revisions = 0` | main.tf |
| Azure SQL SKU | `Basic` (5 DTU, 2 GB) | main.tf |
| SQL backup storage redundancy | `Zone` | tfvars |
| SQL auth | Entra-only, MI passwordless JDBC | main.tf |
| Service Bus namespace SKU | `Basic` | main.tf |
| Queues `sifen-submission` / `stock-integration` | max delivery 6, lock PT5M, TTL P7D, DLQ on expiry | main.tf |
| Log Analytics SKU / retention / daily cap | `PerGB2018` / 30 d / 0.5 GB | main.tf + tfvars |
| Application Insights retention | 30 d | main.tf |
| App Insights agent log level (`backend_ai_logging_level`) | `INFO` | tfvars (default) |
| Agent sampling, JVM flags | same image → same `applicationinsights.json` / Dockerfile | image |
| Key Vault SKU, RBAC | `standard`, RBAC | main.tf |
| ACS email domain | AzureManaged (prod sets no `email_custom_domain`) | tfvars |
| `stock_enabled` / `stock_api_base_url` | `true` / unset (→ `STOCK_NOT_CONFIGURED`) | tfvars |
| Backend image | the git ref under test, built the same way as prod (`deploy-azure.yml`) | CI |

### 2.2 Allowed deviations (none affect performance or scale)

| Parameter | Staging | Why |
|---|---|---|
| `environment` | `staging` | RG and resource naming |
| `sifen_environment` | `TEST` — **never** `PRODUCTION` | Staging must never send real fiscal documents |
| `key_vault_soft_delete_retention_days` / `purge_protection_enabled` | 7 / `false` | A disposable vault must be purgeable; purge protection is irreversible |
| `frontend_custom_domains`, `frontend_primary_domain`, `website_*` | unset (enforced) | `flowbit.tech` belongs to prod; e-mail links fall back to the staging SWA host |
| `manage_resource_providers` (new, T1) | `false` | The dev state already owns the subscription's provider registrations |
| `ci_deployer_principal_id` (new, T4) | CI app's object id | Contributor on the recreated RG lives in the staging state |
| `email_custom_domain`, `email_domain_verification_enabled` | unset | Never send from prod's domain. Prod sets none today, but if it ever does, staging must not follow |
| `stock_api_base_url` | unset (enforced) | Never call a real Stock system, even after prod gets its Stock URL |
| `whatsapp_enabled`, `whatsapp_phone_number_id`, `whatsapp_business_account_id` | `false` / unset / unset (enforced) | Never send from prod's real WhatsApp number or read its templates: staging messages go by e-mail |
| `deployer_ip`, `entra_sql_admin_*` | same as dev | Operator machine / admin group. `up.sh` overrides `deployer_ip` with the current public IP |
| State key | `staging.tfstate` in the dev state account | Separate state |
| Container Apps environment type (**known, not chosen**) | workload profiles (built-in `Consumption` profile) | Azure now creates new environments with workload profiles. Prod and dev were created on 2026-07-01 as consumption-only. Same pricing, scaling, and 0.5 vCPU / 1 GiB limits, but a newer platform generation: cold starts and networking may differ slightly. Prod will switch whenever its environment is recreated. Kept visible, not hidden: every staging apply shows a `workload_profile` drift (`0 added, 2 changed`), the live check prints both types, and the `up.sh` report records them. Mention it next to cold-start numbers in load-test reports. |
| Data | sanitized (§T5) | Privacy and safety |

## 3. Tasks

### T1 — Terraform: add the `staging` environment

- [x] `variables.tf`: allow `staging` in the `environment` validation (`test|prod|staging`).
- [x] New `manage_resource_providers` bool (default `true`). Add
      `count = var.manage_resource_providers ? 1 : 0` on
      `azurerm_resource_provider_registration.app` and `.communication`, and fix the
      `depends_on` references.
      **Critical:** without this, a staging apply fails because the registration already exists,
      and a staging `destroy` would **unregister `Microsoft.App`** across the whole subscription,
      which breaks dev. The existing dev/prod states need a `terraform state mv` to the `[0]`
      addresses (or a `moved {}` block) so they don't plan a destroy. **Done with `moved {}`
      blocks** in `main.tf`, so no manual `state mv` is needed.
- [x] `environments/staging/backend.hcl`: same account as dev (`rg-terraform-state-dev` /
      `sttfstatedev3tfruqf0` / `tfstate`) with `key = "staging.tfstate"`. It overrides the `key` in
      `versions.tf`.
- [x] `environments/staging/terraform.tfvars`: subscription `677a6eab…`,
      `environment = "staging"`, every value from §2.1, the deviations from §2.2, same
      `entra_sql_admin_*` and `deployer_ip` as dev.
- [x] Update the environments table and apply commands in `infrastructure_v2/infrastructure_v2.md`.

**Acceptance:** `terraform plan` for staging creates `femme-staging-rg` with no provider
registrations. `terraform plan` for dev and for prod shows **no changes**.

### T2 — Parity guard

- [x] `scripts/staging/check-parity.sh` (logic in `parity.py`, self-test in `test-parity.sh`):
  - parses `environments/prod/terraform.tfvars` and `environments/staging/terraform.tfvars`
  - compares every performance/cost/scale key from §2.1, taking variable defaults into account
    when a key is absent (e.g. `backend_report_warmup_enabled`)
  - fails on any difference not listed in the §2.2 allowlist. It compares **every** declared
    variable, not a hand-picked list, so a new sizing variable is covered automatically
  - also enforces staging safety rules: `sifen_environment = TEST`, no provider registrations,
    no purge protection, no prod domains, no Stock URL
- [x] Runs as a CI step on PRs that touch `infrastructure_v2/**`, so a prod sizing change without
      the matching staging change fails the PR (`.github/workflows/staging-parity.yml`, which also
      runs `terraform fmt -check` / `validate` and shellcheck).
- [x] Live drift check in `up.sh` (`check-parity.sh --live`, verified read-only against prod): read the **live** prod settings (`az sql db show` SKU,
      `az containerapp show` cpu/memory/scale) and compare them to the staging tfvars. The SQL
      tier was once changed by hand in the Portal, so tfvars alone can't be trusted.

**Acceptance:** changing `backend_max_replicas` in prod tfvars only makes the check fail, and
adding it to staging too makes it pass.

### T3 — Lifecycle scripts

- [x] `scripts/staging/up.sh --data=prod|loadtest|empty --ref=<git ref> [--bacpac=<name>]`:
  1. Preflight:
     - `az account show` is on subscription `677a6eab…`
     - `femme-staging-rg` does not exist (or `--recreate` runs `down.sh` first)
     - `sifen_environment == TEST` in the staging tfvars (abort otherwise)
     - T2 parity check passes
  2. `terraform init -reconfigure -backend-config=environments/staging/backend.hcl` and
     `terraform apply -var-file=environments/staging/terraform.tfvars`. The container starts on
     the hello-world image, so **Flyway has not touched the DB yet**.
  3. Data restore (T5 or T6) into the empty DB, unless `--data=empty`.
  4. Managed-identity DB user grant (runbook in `infrastructure_v2.md`).
  5. Seed `app-femme-jwt-secret` with a fresh random value. Platform admin (decided): `up.sh`
     stores `STAGING_PLATFORM_ADMIN_PASSWORD` as a Container App secret and sets
     `APP_FEMME_PLATFORM_ADMIN_EMAIL` / `…_PASSWORD=secretref:…` with `az containerapp`, so
     nothing lands in tfvars or state. With imported data the admin already exists and gets the
     shared staging password.
  6. Update GitHub Environment `v2-staging`:
     - secrets: `AZURE_STATIC_WEB_APPS_API_TOKEN`, `VITE_API_BASE_URL`,
       `AZURE_RESOURCE_GROUP_NAME`, `AZURE_CONTAINER_APP_NAME`
     - variable: `VITE_APPINSIGHTS_CONNECTION_STRING`

     Use `gh secret set --env v2-staging` / `gh variable set`; the values come from
     `terraform output`.
  7. `gh workflow run deploy-v2.yml --ref <git ref> -f environment=v2-staging` and wait for it.
  8. Smoke test: `/health` returns 200, a login works, Flyway history shows the expected version.
     Print the SPA and API URLs.
- [x] `scripts/staging/down.sh`:
  1. `terraform destroy` with the staging tfvars, so state stays consistent.
  2. `az keyvault purge` the soft-deleted vault.
  3. Clear the `v2-staging` secrets that point at dead resources.
  4. Confirm the RG is gone.

  Fallback when destroy gets stuck: `down.sh --fallback` (`az group delete -n femme-staging-rg`,
  then delete the `staging.tfstate` blob, purge, clear secrets).

**Acceptance:** `up.sh --data=empty` followed by `down.sh` leaves no `femme-staging-rg`, no
soft-deleted vault and an unchanged dev environment.

### T4 — CI / OIDC

- [x] `deploy-v2.yml`: add `v2-staging` to the `workflow_dispatch` `environment` options. No
      push trigger: staging deploys only on demand.
- [x] Create GitHub Environment `v2-staging` with the same secret names as `v2-test`
      (`scripts/staging/bootstrap.sh`, **not run yet**; owner as required reviewer).
- [x] Federated credential `environment:v2-staging` on the test-subscription app registration
      `femme-cicd-v2-test` (`bootstrap.sh`, not run yet).
- [x] Role (decided): **Terraform, RG scope.** `azurerm_role_assignment.ci_deployer_contributor`
      (`ci_deployer_principal_id`) is created with the RG on every apply and goes away on destroy.
      Note: `femme-cicd-v2-test` *also* holds Contributor at subscription scope today, so staging
      would work without it. Narrowing that grant to `femme-test-rg` is a separate decision.
- [x] A ref can only be deployed to staging once its `deploy-v2.yml` has the `v2-staging` option
      (the dispatch uses the workflow file at that ref). `up.sh` checks this and stops if it's
      missing.

**Acceptance:** a manual dispatch with `v2-staging` deploys backend and frontend into
`femme-staging-rg`, and nothing else.

### T5 — Data mode A: sanitized prod snapshot

Export (run from the prod subscription, needs `femme-sql-admins`):

- [x] Create a temporary point-in-time copy of the prod DB with `az sql db restore`, so the
      export doesn't load the 5-DTU live database.
- [x] Export it with `sqlpackage /Action:Export /AccessToken:<entra token>`. SQL is Entra-only,
      so `az sql db export` (SQL auth) won't work.
- [x] Write it to a **persistent, private** storage account **outside** the disposable RG, e.g.
      `femme-staging-data-rg` / `stfemmestagingdata`:
  - container `snapshots/`, private, no public access
  - RBAC limited to `femme-sql-admins`
  - lifecycle rule that deletes prod snapshots after **7 days** (decided)
  - shared-key auth disabled, so all access goes through Entra RBAC
- [x] Delete the temporary copy (`trap` in `export-prod-snapshot.sh`, so it runs even on failure).

Import (run from `up.sh`):

- [x] `sqlpackage /Action:Import /AccessToken:…` into the empty `femme_app_db`, before the
      backend image first starts.
- [x] Run `scripts/staging/sql/sanitize-prod-snapshot.sql`, then `verify-sanitized.sql`
      (`VIOLATIONS=0`, or no deploy). It is **mandatory**; `up.sh` refuses to
      deploy if it didn't run:
  - `DROP USER [femme-backend]`: the imported user carries the **prod** managed identity SID.
    Re-create it `FROM EXTERNAL PROVIDER` (step 4 of `up.sh`).
  - Rewrite every **email** to a safe value and every **phone** to a dummy (decided:
    `staging+<sha256(lower(email))[0:16]>@example.invalid` and `0000000000`). RFC 2606 `.invalid`
    is undeliverable by construction. The rule covers every character column named `*email*` or
    `*_by` (audit and changed-by columns too), not just clients and users. The mapping is
    deterministic, so `professionals.email` ↔ `app_users.email` stays linked and uniqueness
    holds. This keeps
    `AppointmentReminderScheduler` and the KuDE/cancellation emails from reaching real people.
  - Replace **all password hashes** (decided: every user, platform admins included, gets one
    shared staging password, `STAGING_USER_PASSWORD`, never committed). Professional PIN hashes
    are cleared, and shared-device sessions are deleted. `up.sh` writes the admin logins (with
    rewritten e-mails) to `.staging/runs/<id>/accounts.tsv`.
  - Delete all `sifen_certificates` **and `sifen_csc`** rows: their Key Vault refs point at the
    prod vault, and staging must not sign as a real taxpayer.
  - Mark pending `commission_outbox` / `stock_outbox` rows and pending SIFEN submissions as
    processed/void, so the reconcilers don't replay them.
  - Invalidate activation and password-reset tokens.
- [x] On boot, Flyway applies the new release's migrations to real prod data. **This is a
      migration rehearsal:** record its duration and any errors in the test report.

**Acceptance:**
- No row in staging contains a real client email or phone (a query check in `up.sh`).
- The test accounts can log in.
- Flyway reaches the release's version.

> PII note: prod data is copied into the dev subscription. Access to `femme-staging-data-rg`
> and `femme-staging-rg` must stay limited to `femme-sql-admins`. Snapshots expire automatically.

### T6 — Data mode B: multi-tenant load-test golden DB

- [x] Generator under `loadtest/seed/` (Node 20, no dependencies), driven by
      `scripts/staging/seed-golden-db.sh`:
  - creates tenants, admin users, professionals, services and schedules through the **real
    Platform Admin and tenant APIs**, reusing the provisioning pattern in
    `e2e/global-setup.mt.ts`, so the data is valid by construction
  - then bulk-generates history as SQL for speed: clients, appointments, fichas
    (service records), invoices (TEST SIFEN state), cash sessions/movements, tips
- [x] **Tenant count is a parameter, not a fixed profile.** The generator takes
      `--tenants=N`, where N is a multiple of 10 (10, 20, 30, …). It rejects any other value.
      - Volumes are generated **in blocks of 10 tenants** with a fixed seed, so a `--tenants=30`
        DB is the `--tenants=20` DB plus one more block. Results from different runs stay
        comparable, and a bigger DB can be grown from an existing smaller BACPAC by adding blocks
        instead of regenerating everything.
      - Per-tenant volumes come from prod averages, measured with a query on a T5 snapshot (no
        prod data is copied): `loadtest/seed/measure-volumes.sql`. **Until then,
        `volumes.json` holds placeholders** (decided): per tenant, 4 professionals, 12 services,
        400 clients, about 6 months of appointments.
- [x] **SIFEN tenants are a parameter too.** `--sifen-tenants=M` (0 ≤ M ≤ N) turns
      `SIFEN_ELECTRONIC_INVOICING` on for the first M tenants and leaves it off for the rest.
      **All M tenants use the same credentials and issuer data as the dev tenant
      "Femme Coiffure"**:
      - **Issuer data** is read from the dev DB and copied into each SIFEN tenant's
        `BusinessProfile`, fiscal stamp (timbrado), and SIFEN settings:
        - RUC
        - razón social and nombre de fantasía
        - address, actividad económica, establecimiento
        - timbrado number and validity
        - CSC id and value

        The values are only read; nothing in dev changes. Femme Coiffure's contact e-mail and
        phone are **not** copied.
      - **CSC:** the CSC is also a Key Vault secret (`sifen_csc.secret_name`). It is copied from
        the dev vault through the real platform CSC API, and re-linked on every recreate just
        like the certificate.
      - **Certificate:** the `.p12` file and its password are read from the dev Key Vault
        (`femme-kv-b10via`, Femme Coiffure's `sifen-cert-t<id>-…` secrets). The generator uploads
        them to each SIFEN tenant through the **real certificate upload API**, so each tenant gets
        its own `sifen-cert-t<tenantId>-<uuid>-p12/-pwd` secrets and valid `sifen_certificates`
        rows.
      - **Numbering collisions: disjoint number ranges.** M tenants share one RUC, timbrado,
        establecimiento and punto on `sifen-test`. Each SIFEN tenant k (k = 0…M-1) therefore gets
        its own block of 100 invoice numbers:

        ```
        start(k) = <base number> + k * 100
        end(k)   = start(k) + 99
        ```

        This works because tests never issue more than 100 invoices per tenant. The rules:
        - **Enforce the cap in the app, not just by convention.** Set each tenant's fiscal stamp to
          begin at `start(k)` and end at `end(k)`; the optional end number exists since V79. A
          tenant that hits 100 then gets the app's normal "range exhausted" error instead of
          silently overlapping the next tenant's block. k6 treats that error as "stop issuing for
          this tenant", not as a test failure.
        - **`<base number>` must be above every number ever sent to `sifen-test` for that RUC,
          timbrado and punto.** That includes Femme Coiffure's own invoices in dev, which share the
          same issuer data, and **every previous staging run**, because `sifen-test` remembers
          numbers and CDCs across recreates.
        - Keep a **high-water mark** in the persistent storage account
          (`femme-staging-data-rg`, e.g. `sifen-numbering.json`).
        - `up.sh` computes the base for each run as:

          ```
          base = max(Femme Coiffure's current dev number + margin, stored high-water mark, floor)
          ```

          rounded up to a multiple of 100, with margin = 1,000 and **floor = 1,000,000**
          (decided). The floor keeps staging far from Femme Coiffure's own dev numbering, which
          keeps growing from the bottom after a staging run and would otherwise eventually hit the
          numbers staging already sent. `up.sh` stores `base + M * 100` as the new high-water
          mark **before** anything is sent, so an aborted run never reuses numbers.
        - **Rebase on every recreate.** The golden BACPAC is reused across runs, so its ranges
          can't be baked in. Right after import, `up.sh` rewrites every SIFEN tenant's fiscal stamp
          to that run's `start(k)` / `end(k)`. Invoices generated as history in the BACPAC are not
          real SIFEN submissions, so they don't use up numbers on `sifen-test`. They live on a
          separate **inactive** historic stamp (`LTHIST<k>`), so the rebased active stamp can't
          collide with them on `(fiscal_stamp_id, invoice_number)`.
        - **Headroom.** The SIFEN invoice number has 7 digits (max 9,999,999). One run uses
          M × 100 numbers, so 100 SIFEN tenants use 10,000 numbers per run. `up.sh` refuses to run
          if `base + M * 100` would go past the max; at that point a new timbrado or punto is
          needed in dev.

- [x] Must fit under the **Basic 2 GB** cap with headroom. The generator estimates the size
      before it runs, refuses an N that won't fit, and records the final size.
- [x] Export as `loadtest/loadtest-V<flyway version>-t<N>-s<M>.bacpac` into the same storage
      account (no expiry). Regenerate after major schema changes; otherwise Flyway migrates it
      forward on boot. The generation date is stored in `loadtest_meta`. On import, `up.sh`
      shifts every date by whole weeks, so an old BACPAC still shows today's agenda.
- [x] **Re-link certificates on every recreate.** The BACPAC keeps the `sifen_certificates` rows,
      but their secrets lived in the *previous* staging Key Vault, which `down.sh` deletes.
      `up.sh --data=loadtest` therefore re-writes Femme Coiffure's `.p12` and password from the
      dev vault into the new staging vault, under the secret names those rows already reference.
      `KeyVaultSifenCertificateSecretStore` checks that each name starts with
      `sifen-cert-t<tenantId>-`, and the names are kept unchanged. Key Vault versions are pinned in
      the rows, so `up.sh` also updates `p12_secret_version` / `password_secret_version` (and
      `sifen_csc.secret_version`) to the new versions.
- [x] Publish the test users and passwords, plus which tenants have SIFEN, so k6 can target both
      groups (`<bacpac>.users.json` next to the BACPAC → `LOADTEST_USERS_JSON`).

**Acceptance:** `up.sh --data=loadtest --bacpac=loadtest-…-t<N>-s<M>` brings up N tenants:
- every tenant can log in and shows a populated agenda, fichas and billing
- exactly M tenants have SIFEN on
- each SIFEN tenant can issue an invoice that `sifen-test` approves, numbered inside its own
  `start(k)…end(k)` block, with no duplicate-number or duplicate-CDC rejections across tenants or
  against earlier runs
- the 101st invoice for a tenant is blocked by the app (range exhausted)

### T7 — Load testing

- [x] k6 scenarios in `loadtest/scenarios/`:
  - login and session refresh
  - agenda/calendar reads
  - create and edit appointment
  - save ficha
  - client search
  - invoice list and Historial report (xlsx/pdf)
  - dashboard

  Users and tenants are spread across the golden DB.
- [x] SIFEN issuance runs only against the M SIFEN tenants. It is excluded or tightly throttled
      (a configurable rate), since it calls the external `sifen-test` endpoint and every tenant
      shares Femme Coiffure's RUC and timbrado. Non-SIFEN tenants run the non-fiscal comprobante
      flow.
- [x] **Runner (decided): k6 on GitHub Actions**, in a new workflow `.github/workflows/loadtest.yml`.
      - **Capacity is not the limit.** `jtalavera/pelu` is a public repo, so standard hosted
        runners are free with unlimited minutes. Each is 4 vCPU / 16 GB, with a 6 h job limit and
        20 concurrent jobs. One runner generates roughly 1,000–3,000 VUs against a REST API, far
        more than staging can absorb: one 0.5 vCPU replica and a Basic 5-DTU DB will saturate
        first. If more load is ever needed, split the test across a job matrix
        (k6 `--execution-segment`). Azure Load Testing stays a fallback only.
      - **Trigger and secrets.** `workflow_dispatch` only, never on push or PR, bound to the
        `v2-staging` GitHub Environment with the owner as required reviewer. Forks and outside
        PRs can't read environment secrets, so they can't fire a load test.
      - Inputs:
        - `ref`
        - `bacpac` (to record N/M in the report)
        - `vus` / `duration` or a ramp profile
        - `sifen_rate`
      - The staging API URL and test-user credentials come from `v2-staging` secrets
        (`LOADTEST_BASE_URL`, `LOADTEST_USERS_JSON`). `up.sh` refreshes them on every recreate,
        next to the other `v2-staging` secrets.
      - **Public logs and artifacts.** Anyone can read the workflow logs of a public repo, and any
        signed-in user can download its artifacts. So:
        - everything sensitive goes through secrets, which GitHub masks in logs
        - the scripts never log request or response bodies, tokens or user emails
        - the job prints only the k6 summary
        - the detailed report (k6 JSON/HTML) is uploaded to the **private** staging storage
          account (`femme-staging-data-rg`, container `loadtest-reports/`), not to public workflow
          artifacts
      - **Latency caveat.** Hosted runners are in Azure US regions, close to `centralus`, so
        client-side latency is lower than what real users in Paraguay get. Use k6 numbers for
        capacity (throughput, error rate, where it saturates). Judge user-facing response times
        from server-side App Insights request durations.
      - **No inbound rate limiting today.** `SifenRateLimiter` only throttles outbound SIFEN
        calls, so many logins from one runner IP won't be blocked. If login throttling is added
        later, it must exempt the staging load-test users (or staging altogether), or the test
        will measure the limiter instead of the system.
- [x] Thresholds: p95 latency per endpoint and error rate.
- [x] Results template under `loadtest/reports/` (`TEMPLATE.md`).
      `scripts/staging/collect-loadtest-metrics.sh` pulls the server-side half for the run window. It covers:
  - k6 summary
  - from the "Femme - Infra (staging)" workbook: CPU, working-set memory, replica count, restarts
  - SQL DTU % and storage
  - cold-start time
- [x] Rules (`up.sh --tf-var=K=V` for labeled what-if overrides):
  - `max_replicas = 1` and SQL Basic 5 DTU **are the prod limits being measured**. Expect the DB
    or the single replica to saturate first; that is the finding.
  - "What-if" runs with different sizing are allowed only as an explicitly labeled, temporary
    override (`-var` on the apply), recorded in the report, and never committed to the staging
    tfvars.
  - Run inside the wake window (07–20 Mon–Sat, Asunción), or account for scale-to-zero cold
    starts, as in prod.

**Acceptance:** a run against a `t10-s2` golden DB produces a report with all of the metrics
above. The report states N and M.

### T8 — Docs & runbook

- [x] Add a "Staging" section to `infrastructure_v2/infrastructure_v2.md`: lifecycle, data modes
      and safeguards. Link it to this file.
- [ ] Add a short "how to test a release in staging" checklist to this doc after the first real
      use.

## 4. Recreate workflow

**Release candidate on prod data** (expected ≈ 30–45 min):

1. Export a fresh prod snapshot (T5 export).
2. `scripts/staging/up.sh --recreate --data=prod --ref=<release branch>`
3. Run the regression smoke checks and measure the migration time.
4. Make the go/no-go call for prod.
5. `scripts/staging/down.sh`

**Load test** (expected ≈ 30 min to set up):

1. If no golden DB exists yet for the N/M you want, generate one (T6):
   `loadtest/seed --tenants=N --sifen-tenants=M`. Alternatively, grow an existing smaller BACPAC
   by adding blocks of 10.
2. `scripts/staging/up.sh --recreate --data=loadtest --bacpac=loadtest-V<v>-t<N>-s<M> --ref=<ref>`
3. Run `loadtest.yml`.
4. Collect the report.
5. `scripts/staging/down.sh`

**Torn-down checklist:**

- [ ] `az group show -n femme-staging-rg` → not found (first verified 2026-11-14, Stage 3)
- [ ] `az keyvault list-deleted` → no `femme-kv-*` from staging
- [ ] `v2-staging` secrets cleared
- [ ] Temporary prod PITR copy deleted

## 5. Cost

Staging costs roughly the same as prod for the time it exists: about $17/month baseline, so
≈ $0.55/day. The wake schedule keeps one replica up about 13 h/day, Mon–Sat, so **tear it down
when idle**. During load tests, Log Analytics may hit the 0.5 GB/day cap; when it does, the
workbooks go blank for the rest of the day. That is the same behavior as prod, so plan the test
windows around it. The persistent BACPAC storage account costs pennies.

## 6. Risks & safeguards

| Risk | Safeguard |
|---|---|
| Staging destroy unregisters `Microsoft.App` / `Microsoft.Communication` and breaks dev | `manage_resource_providers = false` (T1) |
| Reminders or invoice emails reach real customers from prod data | Mandatory sanitization (T5); `up.sh` verifies it before deploying |
| Fiscal documents sent to real SIFEN | `sifen_environment = TEST` enforced by T2 and `up.sh`; certificates deleted |
| Prod PII or password hashes left exposed | Hashes replaced, contacts rewritten, snapshots private and expiring, RBAC limited |
| Calls to the real Stock system | No `stock_api_base_url`, so `STOCK_NOT_CONFIGURED`; outbox voided |
| Staging silently drifts from prod sizing | T2 tfvars check + live prod check in `up.sh` |
| Key Vault name collision on recreate | `random_string` suffix is regenerated per state; `down.sh` purges |
| CI loses rights when the RG is recreated | Subscription-scope role, or re-grant in `up.sh` (T4) |
| First revision crash-loops after apply | Expected while RBAC propagates; `up.sh` waits and retries the smoke test |
| `deployer_ip` changes | Same variable as dev; update before running `up.sh` |
| Basic 2 GB cap exceeded by the golden DB | Generator estimates the size for N and refuses an N that won't fit (T6) |
| SIFEN tenants sharing Femme Coiffure's RUC/timbrado collide on numbers or CDCs | Disjoint 100-number block per SIFEN tenant (`base + k*100`), capped by the fiscal stamp's end number; base above a persisted high-water mark and Femme Coiffure's dev number (T6) |
| Load-test DB certificates point at a deleted vault | `up.sh` re-writes the secrets into the new staging vault from the dev vault (T6) |
| Femme Coiffure's dev certificate or timbrado expires or is replaced | Generator and `up.sh` always read the *current* dev values; re-run them after a renewal |

## 7. Open decisions

All decided:

1. ~~Sanitization details~~ **Decided:** `staging+<hash>@example.invalid`, phones `0000000000`,
   every user gets one shared staging password (T5).
2. ~~Load-test volumes and SIFEN margin~~ **Decided:** placeholder volumes in
   `loadtest/seed/volumes.json` until calibrated with `measure-volumes.sql`. Margin +1,000,
   floor 1,000,000 (T6).
3. ~~k6 on GH Actions vs Azure Load Testing~~ **Decided:** k6 on GitHub Actions (T7).
4. ~~Required reviewer on `v2-staging`~~ **Decided:** yes (repo owner). `up.sh` prints the deploy
   run URL and waits up to 90 min for the approval.
5. ~~Snapshot retention~~ **Decided:** 7 days (lifecycle rule on `snapshots/prod-*`).

## 8. Implementation map

| Task | Files |
|---|---|
| T1 | `infrastructure_v2/{variables,main}.tf`, `infrastructure_v2/environments/staging/{backend.hcl,terraform.tfvars}` |
| T2 | `scripts/staging/{parity.py,check-parity.sh,test-parity.sh}`, `.github/workflows/staging-parity.yml` |
| T3 | `scripts/staging/{up,down}.sh`, `lib.sh`, `staging.env`, `sql/grant-mi-user.sql` |
| T4 | `.github/workflows/deploy-v2.yml` (`v2-staging` option), `scripts/staging/bootstrap.sh` |
| T5 | `scripts/staging/export-prod-snapshot.sh`, `sql/{sanitize-prod-snapshot,verify-sanitized}.sql` |
| T6 | `loadtest/seed/*`, `scripts/staging/{seed-golden-db.sh,sifen-loadtest.sh}`, `sql/shift-loadtest-dates.sql` |
| T7 | `loadtest/scenarios/*`, `.github/workflows/loadtest.yml`, `loadtest/reports/TEMPLATE.md`, `scripts/staging/collect-loadtest-metrics.sh` |
| T8 | `infrastructure_v2/infrastructure_v2.md` (Staging section), this file |

Operator environment for the scripts (never committed): `STAGING_PLATFORM_ADMIN_EMAIL`,
`STAGING_PLATFORM_ADMIN_PASSWORD`, `STAGING_USER_PASSWORD`, plus `SEED_USER_PASSWORD` for the
generator. Tools: `az`, `terraform`, `gh`, `jq`, `python3`, go-sqlcmd, `sqlpackage`, Node 20 (seed
only), and `pip install bcrypt` or `htpasswd`.

## 9. First use (not done yet)

Nothing has been applied. In order:

1. **Before merging this branch:** run `terraform plan` for dev and for prod. Both must show
   **no changes** (the `moved {}` blocks absorb the new `count`). This is T1's acceptance.
2. `scripts/staging/bootstrap.sh`: creates the GitHub Environment, the federated credential and
   the persistent storage. If `stfemmestagingdata` is taken, change it in `staging.env`.
3. `scripts/staging/up.sh --data=empty --ref=develop`, then `down.sh`. This is T3's acceptance.
   Check that dev is unchanged.
4. Export a prod snapshot and run `up.sh --data=prod` (T5), then calibrate `volumes.json`.
5. Generate `t10-s2` (T6) and run `loadtest.yml` against it (T7).
6. After the first real use, add the "how to test a release in staging" checklist (T8).
