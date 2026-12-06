#!/usr/bin/env bash
# Parcours complet contre un service Aether lancé par distribution/compose.yml (CI, ou à la main) :
#   pages servies, inscription du dirigeant, code de vérification, lien d'invitation, Mac relié,
#   action refusée, session gardée quand le service redémarre (nouvelle version).
#
#   .github/ci/parcours-service.sh http://127.0.0.1:6000 ~/aether
#
# Sans clé Brevo, le service écrit les e-mails dans son journal : le code de vérification y est lu.
set -euo pipefail

B="${1:?adresse du service, ex. http://127.0.0.1:6000}"
DOSSIER="${2:?dossier de compose.yml}"
compose() { docker compose --project-directory "$DOSSIER" "$@"; }
champ() { node -e 'const o = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(process.argv[1].split(".").reduce((x, k) => x[k], o))' "$1"; }
code_http() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
echec() { echo "✗ $1" >&2; exit 1; }

for chemin in / /inscription /installer /note /telephone/; do
  [ "$(code_http "$B$chemin")" = 200 ] || echec "$chemin ne répond pas"
done
[ "$(code_http "$B/health")" = 200 ] || echec "/health ne répond pas"
echo "✓ pages et service servis à la même adresse"

# Site public : les pages et ce qu'elles chargent, pas les fichiers internes (README, lexique).
for chemin in /site/demo/ /site/scan/ /site/scan/resultat.html /ui/tokens.css /ui/components.css /ui/logo.svg; do
  [ "$(code_http "$B$chemin")" = 200 ] || echec "$chemin ne répond pas"
done
[ "$(code_http "$B/scan")" = 308 ] || echec "/scan ne redirige pas vers /site/scan/"
for chemin in /site/README.md /ui/README.md /ui/LEXIQUE.md; do
  [ "$(code_http "$B$chemin")" = 404 ] || echec "$chemin est publié"
done
echo "✓ site public servi, fichiers internes non publiés"

EMAIL="ci-$RANDOM@aether.example"
curl -fsS -o /dev/null -X POST "$B/v1/auth/inscription" -H 'content-type: application/json' \
  -d "{\"nom\":\"Test CI\",\"email\":\"$EMAIL\",\"mot_de_passe\":\"un-mot-de-passe-solide\",\"organisation\":{\"nom\":\"Entreprise CI\",\"metier\":\"autre\",\"postes_prevus\":2}}"
CODE=""
for _ in $(seq 1 20); do
  CODE="$(compose logs backend 2>&1 | grep "$EMAIL" | grep -o '[0-9]\{6\} : votre code' | tail -1 | cut -c1-6 || true)"
  [ -n "$CODE" ] && break
  sleep 0.5
done
[ -n "$CODE" ] || echec "code de vérification introuvable dans le journal du service"
SESSION="$(curl -fsS -X POST "$B/v1/auth/verification" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"code\":\"$CODE\"}" | champ jeton)"
echo "✓ compte créé et vérifié"

ORG="$(curl -fsS "$B/v1/moi" -H "authorization: Bearer $SESSION" | champ organisations.0.id)"
LIEN="$(curl -fsS -X POST "$B/v1/postes/liens-installation?organisation_id=$ORG" -H "authorization: Bearer $SESSION" | champ code_installation)"
POSTE="$(curl -fsS -X POST "$B/v1/postes/enrolement" -H 'content-type: application/json' \
  -d "{\"code_installation\":\"$LIEN\",\"nom\":\"Mac CI\",\"systeme\":\"macOS 15\",\"version_agent\":\"ci\"}" | champ jeton)"
case "$POSTE" in poste_*) ;; *) echec "jeton de poste inattendu" ;; esac
echo "✓ Mac relié par le lien d'invitation"

action() {
  curl -fsS -X POST "$B/v1/actions" -H "authorization: Bearer $POSTE" -H 'content-type: application/json' \
    -d "{\"agent\":\"claude-code\",\"session_id\":\"ci\",\"dossier\":\"/tmp\",\"outil\":\"$1\",\"type\":\"$2\",$3,\"envoye_le\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" | champ etat
}
[ "$(action Read lecture '"chemin":"/tmp/projet/.env"')" = refusee ] || echec "la lecture d'un .env devrait être refusée"
[ "$(action Bash commande '"commande":"ls"')" = autorisee ] || echec "ls devrait passer"
[ "$(code_http "$B/v1/moi")" = 401 ] || echec "sans jeton, /v1/moi devrait répondre 401"
echo "✓ actions décidées par le service"

compose up -d --force-recreate backend >/dev/null 2>&1
for _ in $(seq 1 60); do [ "$(code_http "$B/health")" = 200 ] && break; sleep 1; done
[ "$(code_http "$B/v1/moi" -H "authorization: Bearer $SESSION")" = 200 ] || echec "la session devrait survivre à un redémarrage"
compose exec -T backend id -un | grep -qx node || echec "le service ne devrait pas tourner en root"
echo "✓ comptes gardés après une nouvelle version"
