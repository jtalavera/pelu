#!/usr/bin/env bash
# Crea el secreto `app-femme-booking-token-secret` del Key Vault y reinicia el backend, en dev y/o prod.
#
# Sin este secreto el backend responde BOOKING_NOT_CONFIGURED y ningún salón puede activar «Aceptar reservas»
# (ver infrastructure_v2/infrastructure_v2.md, sección de la reserva online). Compatible con macOS (bash 3.2).
#
# Uso:
#   scripts/set-booking-token-secret.sh [--env dev|prod|all] [--force] [--dry-run] [--yes]
#
#   --env      entorno a configurar (por defecto: all = dev y luego prod)
#   --force    reemplaza el secreto aunque ya exista. ¡Rotarlo invalida TODOS los enlaces de gestión ya enviados!
#   --dry-run  muestra qué haría, sin crear ni reiniciar nada
#   --yes      no pide confirmación antes de tocar prod
#
# Requisitos: Azure CLI (`brew install azure-cli`), `az login` con acceso a ambas suscripciones y el rol
# «Key Vault Secrets Officer» sobre cada vault. El valor generado (openssl rand, 48 bytes en base64) nunca se
# imprime ni se guarda en disco: viaja de openssl a `az` por una variable del proceso.
set -euo pipefail

SECRET_NAME="app-femme-booking-token-secret"
APP_NAME="femme-backend"

# Valores de infrastructure_v2/environments/<env>/terraform.tfvars y main.tf (grupo `<prefijo>-<env>-rg`;
# en dev el entorno se llama «test»).
DEV_SUBSCRIPTION="677a6eab-1283-48ee-a110-f40cf4a6df42"
DEV_RESOURCE_GROUP="femme-test-rg"
PROD_SUBSCRIPTION="9e394b80-19d1-4187-8382-31d052ffd540"
PROD_RESOURCE_GROUP="femme-prod-rg"

TARGET="all"
FORCE=0
DRY_RUN=0
ASSUME_YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --env) TARGET="${2:-}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
done

case "$TARGET" in dev|prod|all) ;; *) echo "--env debe ser dev, prod o all" >&2; exit 2 ;; esac

command -v az >/dev/null 2>&1 || { echo "Falta Azure CLI: brew install azure-cli" >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "Falta openssl" >&2; exit 1; }
az account show >/dev/null 2>&1 || { echo 'Sin sesión de Azure: ejecutá az login primero.' >&2; exit 1; }

run() {
  if [ "$DRY_RUN" -eq 1 ]; then echo "  [dry-run] $*"; else "$@"; fi
}

configure() {
  local label="$1" subscription="$2" rg="$3"
  echo
  echo "=== $label (suscripción $subscription, grupo $rg) ==="

  az account set --subscription "$subscription"

  local vault
  vault="$(az keyvault list -g "$rg" --query "[?starts_with(name, 'femme-kv-')].name | [0]" -o tsv)"
  if [ -z "$vault" ]; then
    echo "  No encontré un Key Vault 'femme-kv-*' en $rg. Revisá el acceso o el nombre del grupo." >&2
    return 1
  fi
  echo "  Key Vault: $vault"

  local exists=0
  if az keyvault secret show --vault-name "$vault" --name "$SECRET_NAME" --query id -o tsv >/dev/null 2>&1; then
    exists=1
  fi

  if [ "$exists" -eq 1 ] && [ "$FORCE" -ne 1 ]; then
    echo "  El secreto $SECRET_NAME ya existe: no lo toco (usá --force para rotarlo; invalida los enlaces ya enviados)."
    echo "  Si el backend sigue diciendo BOOKING_NOT_CONFIGURED, falta solo el reinicio."
  else
    if [ "$exists" -eq 1 ]; then
      echo "  --force: reemplazo el secreto existente (los enlaces de gestión ya enviados dejarán de funcionar)."
    else
      echo "  Creo el secreto $SECRET_NAME (48 bytes aleatorios, base64)."
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "  [dry-run] az keyvault secret set --vault-name $vault --name $SECRET_NAME --value <aleatorio>"
    else
      local value
      value="$(openssl rand -base64 48 | tr -d '\n')"
      az keyvault secret set --vault-name "$vault" --name "$SECRET_NAME" --value "$value" --query id -o tsv >/dev/null
      unset value
      echo "  Secreto guardado."
    fi
  fi

  # El backend lee los secretos al arrancar: sin reinicio de la revisión no hace efecto.
  local revision
  revision="$(az containerapp show -n "$APP_NAME" -g "$rg" --query properties.latestRevisionName -o tsv)"
  echo "  Reinicio la revisión $revision de $APP_NAME."
  run az containerapp revision restart -n "$APP_NAME" -g "$rg" --revision "$revision" -o none
  echo "  Listo. Recargá Configuración → «Reservas online»: el aviso de configuración del servidor debe desaparecer."
}

confirm_prod() {
  [ "$ASSUME_YES" -eq 1 ] && return 0
  [ "$DRY_RUN" -eq 1 ] && return 0
  printf "Vas a modificar PRODUCCIÓN (%s). ¿Continuar? [s/N] " "$PROD_RESOURCE_GROUP"
  read -r answer
  case "$answer" in s|S|si|SI|y|Y) return 0 ;; *) echo "Cancelado."; return 1 ;; esac
}

original_subscription="$(az account show --query id -o tsv)"
trap 'az account set --subscription "$original_subscription" >/dev/null 2>&1 || true' EXIT

if [ "$TARGET" = "dev" ] || [ "$TARGET" = "all" ]; then
  configure "DEV (test)" "$DEV_SUBSCRIPTION" "$DEV_RESOURCE_GROUP"
fi

if [ "$TARGET" = "prod" ] || [ "$TARGET" = "all" ]; then
  if confirm_prod; then
    configure "PROD" "$PROD_SUBSCRIPTION" "$PROD_RESOURCE_GROUP"
  fi
fi

echo
echo "Terminado."
