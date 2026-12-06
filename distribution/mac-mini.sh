#!/usr/bin/env bash
# Met le serveur Aether en route sur le Mac mini, en une commande :
#
#   curl -fsSL https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/mac-mini.sh | bash
#
# Ce que fait le script (le relancer ne casse rien : il remet tout d'aplomb) :
#   1. vérifie Docker et le démarre au besoin ;
#   2. fait démarrer Docker à l'ouverture de session et empêche la veille (mot de passe du Mac demandé) ;
#   3. télécharge compose.yml dans ~/aether ;
#   4. lance le service (site sur le port 6000, service, base de données) et watchtower, attend qu'il
#      réponde, et vérifie l'adresse publique ;
#   5. affiche l'adresse où créer le compte du dirigeant.
#
# Les réglages (clé Brevo pour les e-mails, mot de passe de la base) vont dans ~/aether/.env : voir distribution/README.md.
#
# Options :
#   --sans-reglages        ne touche ni à la veille ni au démarrage de Docker
#   --arreter              arrête le serveur et watchtower (les données sont gardées)
#
# L'adresse publique (https://aether.hyunsuke.fr) vient du tunnel qui tourne déjà sur ce Mac et l'envoie
# vers http://localhost:6000 : le script ne s'en occupe pas, il vérifie seulement qu'elle répond.
set -euo pipefail

DOSSIER="${AETHER_DOSSIER:-$HOME/aether}"
COMPOSE_URL="${AETHER_COMPOSE_URL:-https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/compose.yml}"
URL_PUBLIQUE="${AETHER_URL_PUBLIQUE:-https://aether.hyunsuke.fr}"
INSTALL_URL="https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh"
AGENT_DOCKER="$HOME/Library/LaunchAgents/fr.aether.docker.plist"

REGLAGES=1
ARRETER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --sans-reglages) REGLAGES=0; shift ;;
    --arreter) ARRETER=1; shift ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "Option inconnue : $1 (voir --help)" >&2; exit 2 ;;
  esac
done

ok() { printf '\033[32m✓\033[0m %s\n' "$1"; }
attention() { printf '\033[33m!\033[0m %s\n' "$1"; }
echec() { printf '\033[31m✗\033[0m %s\n' "$1" >&2; exit 1; }

# ---------------------------------------------------------------- 1. Docker

if ! command -v docker >/dev/null 2>&1; then
  echec "Docker n'est pas installé. Installez Docker Desktop (https://www.docker.com/products/docker-desktop/), ouvrez-le une fois, puis relancez cette commande."
fi
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname)" = Darwin ]; then
    echo "Démarrage de Docker Desktop…"
    open -a Docker
    for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 3; done
  fi
  docker info >/dev/null 2>&1 || echec "Docker ne répond pas. Ouvrez Docker Desktop, attendez « Engine running », puis relancez cette commande."
fi
ok "Docker répond ($(docker --version | sed 's/,.*//'))"

if [ "$ARRETER" = 1 ]; then
  [ -f "$DOSSIER/compose.yml" ] || echec "Rien à arrêter : $DOSSIER/compose.yml n'existe pas."
  (cd "$DOSSIER" && docker compose down)
  ok "Aether et watchtower arrêtés. Les comptes restent (volume aether-base). Pour relancer : cette même commande sans --arreter."
  exit 0
fi

# ---------------------------------------------------------------- 2. Rester allumé

if [ "$REGLAGES" = 1 ] && [ "$(uname)" = Darwin ]; then
  # Docker à chaque ouverture de session : sans lui, rien ne repart après un redémarrage.
  mkdir -p "$(dirname "$AGENT_DOCKER")"
  cat > "$AGENT_DOCKER" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>fr.aether.docker</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-g</string><string>-a</string><string>Docker</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
PLIST
  ok "Docker Desktop démarrera à chaque ouverture de session"

  # Pas de veille, réveil par le réseau, redémarrage après une coupure de courant.
  if pmset -g | grep -Eq '^ *sleep +0' && pmset -g | grep -Eq 'autorestart +1'; then
    ok "Veille déjà désactivée, redémarrage après coupure déjà actif"
  else
    echo "Pour empêcher la veille, macOS demande le mot de passe de ce Mac :"
    # shellcheck disable=SC2024 # on veut lire le mot de passe au clavier, pas dans le script
    if sudo pmset -a sleep 0 disksleep 0 womp 1 autorestart 1 < /dev/tty; then
      ok "Veille désactivée, redémarrage automatique après une coupure de courant"
    else
      attention "Veille non réglée : Réglages Système → Énergie → « Empêcher la mise en veille automatique »."
    fi
  fi

  # L'ouverture de session automatique ne se règle pas en ligne de commande sans le mot de passe en clair.
  if defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser >/dev/null 2>&1; then
    ok "La session s'ouvre toute seule au démarrage"
  else
    attention "À faire une fois, à la main : Réglages Système → Utilisateurs et groupes → « Ouvrir automatiquement la session en tant que » → $(id -un). Sans cela, après un redémarrage, Docker attend que quelqu'un ouvre la session. (Impossible si FileVault est activé.)"
  fi
fi

# ---------------------------------------------------------------- 3. Fichiers

mkdir -p "$DOSSIER"
cd "$DOSSIER"
curl -fsSL "$COMPOSE_URL" -o compose.yml.nouveau
mv compose.yml.nouveau compose.yml
ok "compose.yml à jour dans $DOSSIER"

# ---------------------------------------------------------------- 4. Lancer

# Sans réseau, on repart avec les images déjà là.
docker compose pull --quiet --ignore-pull-failures
# --remove-orphans : retire les conteneurs d'avant (serveur du MVP, cloudflared).
docker compose up -d --remove-orphans
echo "Attente d'Aether (la première fois, la base de données se crée)…"
etat=""
for _ in $(seq 1 60); do
  etat="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q web)" 2>/dev/null || true)"
  [ "$etat" = healthy ] && [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:6000/health)" = 200 ] && break
  etat="${etat:-démarrage}"
  sleep 2
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:6000/health)" != 200 ]; then
  docker compose logs --tail 30 backend web >&2
  echec "Aether ne répond pas sur http://localhost:6000 (état : ${etat:-inconnu}). Journal ci-dessus."
fi
ok "Aether en route sur http://localhost:6000 (site, service et base de données)"

# Le tunnel de ce Mac doit lui aussi repartir après un redémarrage.
if [ "$(uname)" = Darwin ] && pgrep -x cloudflared >/dev/null 2>&1; then
  if ls /Library/LaunchDaemons/*cloudflared* "$HOME"/Library/LaunchAgents/*cloudflared* >/dev/null 2>&1 \
    || { command -v brew >/dev/null 2>&1 && brew services list 2>/dev/null | grep -q '^cloudflared .*started'; }; then
    ok "Le tunnel de ce Mac est un service : il repart tout seul au démarrage"
  else
    attention "cloudflared tourne, mais pas comme service : il ne repartira pas après un redémarrage. Pour l'installer en service : sudo cloudflared service install (ou brew services start cloudflared)."
  fi
fi
if [ "$(docker inspect --format '{{.State.Running}}' "$(docker compose ps -q watchtower)" 2>/dev/null)" = true ]; then
  ok "watchtower installera chaque nouvelle version dans les 5 minutes"
else
  attention "watchtower ne tourne pas : cd $DOSSIER && docker compose logs watchtower"
fi

# ---------------------------------------------------------------- 5. Résumé

code=""
for _ in $(seq 1 10); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$URL_PUBLIQUE/health" || true)"
  [ "$code" = 200 ] && break
  sleep 3
done
if [ "$code" = 200 ]; then
  ok "$URL_PUBLIQUE répond depuis Internet"
else
  attention "$URL_PUBLIQUE ne répond pas (code ${code:-aucun}). Votre tunnel doit tourner sur ce Mac et envoyer cette adresse vers http://localhost:6000."
fi

if grep -qs '^BREVO_API_KEY=.' .env; then
  ok "E-mails envoyés par Brevo"
else
  attention "Pas de clé Brevo dans $DOSSIER/.env : les e-mails ne partent pas. Le code de vérification s'affiche avec : cd $DOSSIER && docker compose logs backend | grep 'votre code'"
fi

cat <<FIN

──────────────────────────────────────────────────────────────
 Aether est en ligne. Plus rien à faire sur ce Mac.

 1. Créez le compte du dirigeant : $URL_PUBLIQUE/inscription
 2. Sur votre Mac (et ceux des salariés), dans le Terminal :
      curl -fsSL $INSTALL_URL | bash
    puis menu Aether (barre de menus) → « Se connecter ».
    Ou : console → Équipe → inviter quelqu'un, il reçoit son lien.

 Relancer ce script plus tard ne casse rien. Pour tout arrêter :
   curl -fsSL https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/mac-mini.sh | bash -s -- --arreter
──────────────────────────────────────────────────────────────
FIN
