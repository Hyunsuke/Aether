#!/usr/bin/env bash
# Met le serveur Aether en route sur le Mac mini, en une commande :
#
#   curl -fsSL https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/mac-mini.sh | bash
#
# Ce que fait le script (le relancer ne casse rien : il remet tout d'aplomb) :
#   1. vérifie Docker et le démarre au besoin ;
#   2. fait démarrer Docker à l'ouverture de session et empêche la veille (mot de passe du Mac demandé) ;
#   3. télécharge compose.yml dans ~/aether et demande le jeton du tunnel Cloudflare la première fois ;
#   4. lance le serveur (port 6000), le tunnel et watchtower, et attend que le serveur réponde ;
#   5. affiche le jeton Aether, les adresses et la commande d'installation pour les Mac des salariés.
#
# Options :
#   --jeton-tunnel JETON   jeton du tunnel Cloudflare (sinon : demandé, ou repris de ~/aether/.env)
#   --sans-reglages        ne touche ni à la veille ni au démarrage de Docker
#   --arreter              arrête le serveur, le tunnel et watchtower (les données sont gardées)
set -euo pipefail

DOSSIER="${AETHER_DOSSIER:-$HOME/aether}"
COMPOSE_URL="${AETHER_COMPOSE_URL:-https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/compose.yml}"
URL_PUBLIQUE="${AETHER_URL_PUBLIQUE:-https://aether.hyunsuke.fr}"
INSTALL_URL="https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh"
AGENT_DOCKER="$HOME/Library/LaunchAgents/fr.aether.docker.plist"

JETON_TUNNEL=""
REGLAGES=1
ARRETER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --jeton-tunnel) JETON_TUNNEL="${2:?--jeton-tunnel attend le jeton}"; shift 2 ;;
    --sans-reglages) REGLAGES=0; shift ;;
    --arreter) ARRETER=1; shift ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "Option inconnue : $1 (voir --help)" >&2; exit 2 ;;
  esac
done

ok() { printf '\033[32m✓\033[0m %s\n' "$1"; }
attention() { printf '\033[33m!\033[0m %s\n' "$1"; }
echec() { printf '\033[31m✗\033[0m %s\n' "$1" >&2; exit 1; }

# Lancé par « curl … | bash », l'entrée du script est le script lui-même : on lit le clavier dans /dev/tty.
demander() {
  local reponse=""
  if [ -r /dev/tty ]; then read -r -p "$1" reponse < /dev/tty || true; fi
  printf '%s' "$reponse"
}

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
  ok "Serveur, tunnel et watchtower arrêtés. Les données restent (volume aether-donnees). Pour relancer : cette même commande sans --arreter."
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

if [ -z "$JETON_TUNNEL" ] && [ -f .env ]; then
  JETON_TUNNEL="$(sed -n 's/^CLOUDFLARE_TUNNEL_TOKEN=//p' .env)"
fi
if [ -z "$JETON_TUNNEL" ]; then
  echo
  echo "Il faut le jeton du tunnel Cloudflare (Zero Trust → Networks → Tunnels → votre tunnel)."
  echo "C'est la longue chaîne après --token dans la commande que Cloudflare affiche."
  JETON_TUNNEL="$(demander 'Collez-le ici puis Entrée : ')"
fi
JETON_TUNNEL="$(printf '%s' "$JETON_TUNNEL" | tr -d '[:space:]' | sed 's/.*--token//')"
[ -n "$JETON_TUNNEL" ] || echec "Pas de jeton de tunnel. Relancez avec --jeton-tunnel LE_JETON."
umask 077
printf 'CLOUDFLARE_TUNNEL_TOKEN=%s\n' "$JETON_TUNNEL" > .env
umask 022
ok "Jeton du tunnel enregistré dans $DOSSIER/.env (lisible par vous seul)"

# ---------------------------------------------------------------- 4. Lancer

# Sans réseau, on repart avec les images déjà là.
docker compose pull --quiet --ignore-pull-failures
docker compose up -d --remove-orphans
echo "Attente du serveur Aether…"
etat=""
for _ in $(seq 1 45); do
  etat="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q aether)" 2>/dev/null || true)"
  [ "$etat" = healthy ] && break
  sleep 2
done
[ "$etat" = healthy ] || { docker compose logs --tail 30 aether >&2; echec "Le serveur ne répond pas (état : ${etat:-inconnu}). Journal ci-dessus."; }
ok "Serveur Aether en route sur http://localhost:6000"

tunnel=""
for _ in $(seq 1 15); do
  journal="$(docker compose logs cloudflared 2>&1 || true)"
  if printf '%s' "$journal" | grep -q "Registered tunnel connection"; then tunnel=connecte; break; fi
  if printf '%s' "$journal" | grep -qi "not valid\|unauthorized"; then tunnel=jeton_faux; break; fi
  sleep 2
done
case "$tunnel" in
  connecte) ok "Tunnel Cloudflare connecté" ;;
  jeton_faux) attention "Cloudflare refuse le jeton du tunnel. Relancez avec --jeton-tunnel LE_BON_JETON." ;;
  *) attention "Le tunnel Cloudflare n'est pas encore connecté. Journal : cd $DOSSIER && docker compose logs cloudflared" ;;
esac
if [ "$(docker inspect --format '{{.State.Running}}' "$(docker compose ps -q watchtower)" 2>/dev/null)" = true ]; then
  ok "watchtower installera chaque nouvelle version dans les 5 minutes"
else
  attention "watchtower ne tourne pas : cd $DOSSIER && docker compose logs watchtower"
fi

# ---------------------------------------------------------------- 5. Résumé

JETON="$(docker compose exec -T aether cat /data/config.json | sed -n 's/.*"token" *: *"\([^"]*\)".*/\1/p')"

code=""
for _ in $(seq 1 10); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$URL_PUBLIQUE/api/state" -H "x-aether-token: $JETON" || true)"
  [ "$code" = 200 ] && break
  sleep 3
done
if [ "$code" = 200 ]; then
  ok "$URL_PUBLIQUE répond depuis Internet"
else
  attention "$URL_PUBLIQUE ne répond pas encore (code ${code:-aucun}). Dans Cloudflare, onglet Public Hostname du tunnel : sous-domaine aether, domaine hyunsuke.fr, type HTTP, URL aether:6000."
fi

cat <<FIN

──────────────────────────────────────────────────────────────
 Aether est en ligne. Plus rien à faire sur ce Mac.

 Jeton Aether (à garder comme un mot de passe) : $JETON

 Console          : $URL_PUBLIQUE/console?k=$JETON
 Page téléphone   : $URL_PUBLIQUE/phone?k=$JETON

 Sur chaque Mac de salarié, dans le Terminal :
   curl -fsSL $INSTALL_URL | bash -s -- --jeton $JETON

 Relancer ce script plus tard ne casse rien. Pour tout arrêter :
   curl -fsSL https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/mac-mini.sh | bash -s -- --arreter
──────────────────────────────────────────────────────────────
FIN
