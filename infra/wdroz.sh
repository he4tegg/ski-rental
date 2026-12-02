#!/usr/bin/env bash
# Wdrożenie w Azure z tego komputera: infrastruktura (Bicep), obrazy do ACR, nowa wersja aplikacji.
# Użycie: infra/wdroz.sh  (wymaga: az login, Docker). Klucze opcjonalne (Claude, Stripe, Gmail) czyta z .env.
set -euo pipefail
cd "$(dirname "$0")/.."
RG=${RG:-npi-rg}
LOC=${LOC:-swedencentral}  # Azure for Students: dozwolone tylko wybrane regiony (bez Polski); tu są Container Apps, B2ats_v2 i embeddingi w strefie UE
SEKRETY=infra/.sekrety.env  # hasło bazy i JWT wygenerowane raz; plik nie trafia do repozytorium

[ -f "$SEKRETY" ] || { umask 077; printf 'HASLO_BAZY=%s\nJWT_SECRET=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" > "$SEKRETY"; }
[ -f infra/.ssh-npi ] || ssh-keygen -q -t ed25519 -N '' -C npi-baza -f infra/.ssh-npi  # klucz do maszyny z bazą, poza repozytorium
export KLUCZ_SSH=$(cat infra/.ssh-npi.pub)
set -a; [ -f .env ] && . ./.env; . "$SEKRETY"; set +a

PARAMETRY=$(mktemp); trap 'rm -f "$PARAMETRY"' EXIT; chmod 600 "$PARAMETRY"
parametry() { # $1 = tag obrazów
  node -e '
    const e = process.env, p = (v) => ({ value: v ?? "" });
    console.log(JSON.stringify({ parameters: {
      tag: p(process.argv[1]), hasloBazy: p(e.HASLO_BAZY), jwtSecret: p(e.JWT_SECRET), anthropicApiKey: p(e.ANTHROPIC_API_KEY),
      llmModel: p(e.LLM_MODEL || "claude-opus-5-5"), progPodobienstwa: p(e.PROG_PODOBIENSTWA_AZURE || "0.48"),
      stripeSecretKey: p(e.STRIPE_SECRET_KEY), stripeWebhookSecret: p(e.STRIPE_WEBHOOK_SECRET_AZURE),
      smtpUser: p(e.SMTP_USER), smtpPass: p(e.SMTP_PASS), kluczSsh: p(e.KLUCZ_SSH), noweOpenAI: { value: e.NOWE_OPENAI !== "false" } } }));' "$1" > "$PARAMETRY"
}
wdroz() { parametry "$1"; az deployment group create -g "$RG" -n npi -f infra/main.bicep -p @"$PARAMETRY" --query properties.outputs -o json; }

az group create -n "$RG" -l "$LOC" -o none
# Konto Azure OpenAI zakładamy tylko za pierwszym razem (patrz main.bicep).
export NOWE_OPENAI=$([ -n "$(az cognitiveservices account list -g "$RG" --query '[0].name' -o tsv 2>/dev/null)" ] && echo false || echo true)
# 1. Infrastruktura z obecnie działającą wersją (przy pierwszym wdrożeniu: obraz zastępczy).
OBECNY=$(az containerapp show -g "$RG" -n api --query 'properties.template.containers[0].image' -o tsv 2>/dev/null | grep -o 'npi-api:.*' | cut -d: -f2 || true)
ACR=$(wdroz "$OBECNY" | node -e 'process.stdin.on("data", (d) => console.log(JSON.parse(d).acr.value))')

# 2. Obrazy dla linux/amd64 (Container Apps), także z Maca na ARM.
TAG=$(date +%Y%m%d-%H%M%S)
az acr login -n "${ACR%%.*}"
docker build --platform linux/amd64 -t "$ACR/npi-api:$TAG" api
docker build --platform linux/amd64 -t "$ACR/npi-web:$TAG" web
docker push -q "$ACR/npi-api:$TAG"
docker push -q "$ACR/npi-web:$TAG"

# 3. Nowa wersja aplikacji (migracje i seed uruchamiają się przy starcie API).
wdroz "$TAG" | node -e 'process.stdin.on("data", (d) => console.log("Gotowe:", JSON.parse(d).webUrl.value))'
