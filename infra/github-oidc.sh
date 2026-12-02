#!/usr/bin/env bash
# Jednorazowo, przed pierwszym wdrożeniem z GitHub Actions: tożsamość zarządzana w grupie zasobów, do której GitHub
# loguje się przez OIDC (bez hasła), z uprawnieniami tylko do tej grupy. Na końcu ustawia trzy sekrety repozytorium (gh).
# Tożsamość zarządzana zamiast rejestracji aplikacji: konto studenckie nie może tworzyć rejestracji w Microsoft Entra.
# Skrypt można uruchomić ponownie; istniejące elementy zostają.
set -euo pipefail
REPO=${REPO:-he4tegg/ski-rental}
RG=${RG:-npi-rg}
NAZWA=npi-github

az identity show -g "$RG" -n "$NAZWA" -o none 2>/dev/null || az identity create -g "$RG" -n "$NAZWA" -o none
KLIENT=$(az identity show -g "$RG" -n "$NAZWA" --query clientId -o tsv)
PODMIOT=$(az identity show -g "$RG" -n "$NAZWA" --query principalId -o tsv)

# Logowanie tylko z gałęzi main tego repozytorium. Nawiasy ${…}: w zsh „$REPO:r” to modyfikator, nie dwukropek.
az identity federated-credential show -g "$RG" --identity-name "$NAZWA" -n main -o none 2>/dev/null ||
  az identity federated-credential create -g "$RG" --identity-name "$NAZWA" -n main \
    --issuer https://token.actions.githubusercontent.com --subject "repo:${REPO}:ref:refs/heads/main" --audiences api://AzureADTokenExchange -o none

rola() { # $1 = rola, $2 = zakres; nadaje tylko, jeśli jeszcze jej nie ma
  [ -n "$(az role assignment list --assignee "$PODMIOT" --role "$1" --scope "$2" --query '[0].id' -o tsv)" ] ||
    az role assignment create --assignee-object-id "$PODMIOT" --assignee-principal-type ServicePrincipal --role "$1" --scope "$2" -o none
}
rola Contributor "$(az group show -n "$RG" --query id -o tsv)"
rola AcrPush "$(az acr list -g "$RG" --query '[0].id' -o tsv)"

echo "$KLIENT" | gh secret set AZURE_CLIENT_ID -R "$REPO"
az account show --query tenantId -o tsv | gh secret set AZURE_TENANT_ID -R "$REPO"
az account show --query id -o tsv | gh secret set AZURE_SUBSCRIPTION_ID -R "$REPO"
echo "Gotowe: GitHub Actions w $REPO może wdrażać do grupy $RG."
