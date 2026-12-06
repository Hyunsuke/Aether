#!/bin/bash
# Installe (ou met à jour) Aether sur un Mac, depuis la dernière release GitHub.
#
#   curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash -s -- --jeton <JETON>
#
# Options :
#   --jeton <jeton>         jeton du serveur (affiché par la console ; obligatoire à la première installation)
#   --serveur <adresse>     adresse du serveur (par défaut : celle de la release, ex. https://aether.hyunsuke.fr)
#   --version <tag>         une version précise au lieu de la dernière
#   --archive <zip>         installer depuis un Aether-mac.zip déjà téléchargé (tests, hors ligne)
#   --sans-claude           ne pas brancher le hook sur Claude Code
#   --sans-mise-a-jour      pas de mise à jour automatique
#   --sans-demarrage        ne pas lancer Aether à l'ouverture de session
#   --mise-a-jour           mode utilisé par la mise à jour automatique : ne rien faire si déjà à jour
#   --desinstaller          tout retirer (l'application, le hook, les tâches ; garde ~/.aether/config.json)
#
# Ce que fait le script, sans mot de passe administrateur :
#   Aether.app            → /Applications (ou ~/Applications si /Applications n'est pas modifiable)
#   aether-hook           → ~/.aether/bin/aether-hook
#   configuration         → ~/.aether/config.json (adresse du serveur et jeton)
#   Claude Code           → ~/.claude/settings.json (hook PreToolUse ; copie de sauvegarde à côté)
#   démarrage, mises à jour → ~/Library/LaunchAgents/fr.aether.*.plist
#
# Pourquoi curl et pas un téléchargement dans le navigateur : sans compte Apple Developer,
# l'application n'est pas notarisée. Téléchargée par curl, macOS ne la met pas en quarantaine
# et l'ouvre sans l'avertissement « Apple n'a pas pu vérifier… ».
#
# Coexiste avec la compilation locale (scripts/build-mac.sh, node server/index.mjs) : voir distribution/README.md.

set -euo pipefail

DEPOT="${AETHER_DEPOT:-Hyunsuke/Aether}"
# Remplacé par la release (variable AETHER_SERVEUR du dépôt) ; vide dans le code source.
SERVEUR_PAR_DEFAUT="__AETHER_SERVEUR_PAR_DEFAUT__"
case "$SERVEUR_PAR_DEFAUT" in __*) SERVEUR_PAR_DEFAUT="" ;; esac

AETHER_DIR="${AETHER_HOME:-$HOME/.aether}"
AGENTS="$HOME/Library/LaunchAgents"
LABEL_APP="fr.aether.app"
LABEL_MAJ="fr.aether.mise-a-jour"

jeton="" serveur="" version="" archive=""
claude=1 maj=1 demarrage=1 mode_maj=0 desinstaller=0

dire() { printf '\033[1m→\033[0m %s\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
attention() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
echec() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --jeton) jeton="${2:?--jeton demande une valeur}"; shift 2 ;;
    --serveur) serveur="${2:?--serveur demande une valeur}"; shift 2 ;;
    --version) version="${2:?--version demande une valeur}"; shift 2 ;;
    --archive) archive="${2:?--archive demande un fichier}"; shift 2 ;;
    --sans-claude) claude=0; shift ;;
    --sans-mise-a-jour) maj=0; shift ;;
    --sans-demarrage) demarrage=0; shift ;;
    --mise-a-jour) mode_maj=1; shift ;;
    --desinstaller) desinstaller=1; shift ;;
    -h|--help) sed -n '2,30p' "$0" 2>/dev/null || echo "Voir https://github.com/$DEPOT/tree/main/distribution"; exit 0 ;;
    *) echec "Option inconnue : $1" ;;
  esac
done

[ "$(uname -s)" = "Darwin" ] || echec "Aether s'installe sur un Mac."
major="$(sw_vers -productVersion | cut -d. -f1)"
[ "$major" -ge 13 ] || echec "Il faut macOS 13 ou plus récent (ici : $(sw_vers -productVersion))."

# ---------------------------------------------------------------- Claude Code

REGLAGES_CLAUDE="$HOME/.claude/settings.json"

# Ajoute ou retire le hook d'Aether dans les réglages de Claude Code (JavaScript de macOS : rien à installer).
reglages_claude() { # reglages_claude ajouter|retirer
  local action="$1" commande="'$AETHER_DIR/bin/aether-hook' || exit 2"
  [ "$action" = "retirer" ] && [ ! -f "$REGLAGES_CLAUDE" ] && return 0
  mkdir -p "$(dirname "$REGLAGES_CLAUDE")"
  local tmp
  tmp="$(mktemp)"
  if ! osascript -l JavaScript - "$REGLAGES_CLAUDE" "$commande" "$action" > "$tmp" <<'JXA'
ObjC.import('Foundation');
function run(argv) {
  const [fichier, commande, action] = argv;
  const texte = $.NSString.stringWithContentsOfFileEncodingError(fichier, $.NSUTF8StringEncoding, null);
  const s = texte.isNil() || texte.js.trim() === '' ? {} : JSON.parse(texte.js);
  s.hooks = s.hooks || {};
  const liste = (s.hooks.PreToolUse || []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
  if (action === 'ajouter') liste.push({ matcher: '*', hooks: [{ type: 'command', command: commande, timeout: 90 }] });
  if (liste.length) s.hooks.PreToolUse = liste; else delete s.hooks.PreToolUse;
  if (Object.keys(s.hooks).length === 0) delete s.hooks;
  return JSON.stringify(s, null, 2);
}
JXA
  then
    rm -f "$tmp"
    attention "$REGLAGES_CLAUDE n'est pas un JSON valide : Claude Code n'est pas modifié."
    return 1
  fi
  [ -f "$REGLAGES_CLAUDE" ] && [ ! -f "$REGLAGES_CLAUDE.aether-backup" ] && cp "$REGLAGES_CLAUDE" "$REGLAGES_CLAUDE.aether-backup"
  mv "$tmp" "$REGLAGES_CLAUDE"
}

# ---------------------------------------------------------------- tâches macOS

agent_plist() { # agent_plist <label> <secondes ou vide> <programme> [arguments…]
  local label="$1" intervalle="$2"
  shift 2
  mkdir -p "$AGENTS"
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
    echo '<plist version="1.0"><dict>'
    echo "  <key>Label</key><string>$label</string>"
    echo '  <key>ProgramArguments</key><array>'
    for a in "$@"; do echo "    <string>$a</string>"; done
    echo '  </array>'
    echo '  <key>RunAtLoad</key><true/>'
    [ -n "$intervalle" ] && echo "  <key>StartInterval</key><integer>$intervalle</integer>"
    echo "  <key>StandardOutPath</key><string>$AETHER_DIR/$label.log</string>"
    echo "  <key>StandardErrorPath</key><string>$AETHER_DIR/$label.log</string>"
    echo '</dict></plist>'
  } > "$AGENTS/$label.plist"
}

charger() { launchctl bootout "gui/$(id -u)/$1" 2>/dev/null || true; launchctl bootstrap "gui/$(id -u)" "$AGENTS/$1.plist" 2>/dev/null || attention "Tâche $1 non chargée (elle le sera à la prochaine session)."; }
decharger() { launchctl bootout "gui/$(id -u)/$1" 2>/dev/null || true; rm -f "$AGENTS/$1.plist"; }

quitter_aether() { pkill -x AetherBar 2>/dev/null || true; }

# ---------------------------------------------------------------- désinstallation

if [ "$desinstaller" = 1 ]; then
  dire "Désinstallation d'Aether"
  decharger "$LABEL_APP"
  decharger "$LABEL_MAJ"
  quitter_aether
  reglages_claude retirer || true
  rm -rf "${AETHER_APPLICATIONS:-/Applications}/Aether.app" "$HOME/Applications/Aether.app" "${AETHER_DIR:?}/bin" "${AETHER_DIR:?}/version"
  ok "Aether est retiré. La configuration reste dans $AETHER_DIR/config.json."
  exit 0
fi

# ---------------------------------------------------------------- version à installer

if [ -z "$archive" ]; then
  if [ -z "$version" ]; then
    # La dernière release : GitHub redirige …/releases/latest vers …/releases/tag/<version>.
    version="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$DEPOT/releases/latest" | sed 's#.*/tag/##')"
    case "$version" in ""|http*) echec "Impossible de trouver la dernière version sur github.com/$DEPOT." ;; esac
  fi
  if [ "$mode_maj" = 1 ] && [ "$(cat "$AETHER_DIR/version" 2>/dev/null)" = "$version" ]; then
    exit 0 # déjà à jour : rien à dire
  fi
fi

# ---------------------------------------------------------------- configuration

mkdir -p "$AETHER_DIR/bin"
chmod 700 "$AETHER_DIR"
CONFIG="$AETHER_DIR/config.json"
# Un jeton donné sans --serveur est celui du serveur par défaut (aether.hyunsuke.fr) : on y va, même si
# l'ancienne configuration pointait ailleurs (par exemple le serveur local d'un Mac de développement).
# Sans jeton ni --serveur (mise à jour), on garde la configuration telle quelle.
if [ -z "$serveur" ] && { [ -n "$jeton" ] || [ ! -f "$CONFIG" ]; }; then serveur="$SERVEUR_PAR_DEFAUT"; fi
serveur="${serveur%/}"

if [ -n "$jeton" ] || [ -n "$serveur" ]; then
  # Garder ce qui n'est pas donné (une adresse seule garde le jeton ; sans serveur par défaut, un jeton seul garde l'adresse).
  ancien_jeton="" ancien_serveur=""
  if [ -f "$CONFIG" ]; then
    ancien_jeton="$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CONFIG" | head -1)"
    ancien_serveur="$(sed -n 's/.*"serverURL"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CONFIG" | head -1)"
  fi
  jeton="${jeton:-$ancien_jeton}"
  serveur="${serveur:-$ancien_serveur}"
  [ -n "$jeton" ] || echec "Il manque le jeton : relancez avec --jeton <JETON> (il est affiché par la console Aether)."
  [ -n "$serveur" ] || echec "Il manque l'adresse du serveur : relancez avec --serveur https://…"
  case "$jeton$serveur" in *\"*|*\\*) echec "Jeton ou adresse invalide." ;; esac
  umask 077
  printf '{\n  "token": "%s",\n  "serverURL": "%s"\n}\n' "$jeton" "$serveur" > "$CONFIG"
  umask 022
elif [ ! -f "$CONFIG" ]; then
  echec "Première installation : il faut le jeton du serveur. Relancez avec --jeton <JETON> (et --serveur https://… si besoin)."
fi

serveur_actuel="$(sed -n 's/.*"serverURL"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CONFIG" | head -1)"
jeton_actuel="$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CONFIG" | head -1)"

# ---------------------------------------------------------------- téléchargement

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ -n "$archive" ]; then
  cp "$archive" "$tmp/Aether-mac.zip"
  version="${version:-locale}"
else
  base="https://github.com/$DEPOT/releases/download/$version"
  dire "Téléchargement d'Aether $version"
  curl -fsSL "$base/Aether-mac.zip" -o "$tmp/Aether-mac.zip" || echec "Téléchargement impossible : $base/Aether-mac.zip"
  curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || echec "Empreintes introuvables : $base/SHA256SUMS"
  (cd "$tmp" && grep ' Aether-mac.zip$' SHA256SUMS | shasum -a 256 -c - > /dev/null) || echec "Le fichier téléchargé est abîmé ou modifié (empreinte SHA-256 différente)."
fi
ditto -x -k "$tmp/Aether-mac.zip" "$tmp/x"
[ -d "$tmp/x/Aether.app" ] && [ -f "$tmp/x/aether-hook" ] || echec "Archive incomplète : il faut Aether.app et aether-hook."

# ---------------------------------------------------------------- installation

APPS="${AETHER_APPLICATIONS:-/Applications}"
if [ ! -w "$APPS" ]; then APPS="$HOME/Applications"; mkdir -p "$APPS"; fi

quitter_aether
rm -rf "$APPS/Aether.app"
ditto "$tmp/x/Aether.app" "$APPS/Aether.app"
install -m 755 "$tmp/x/aether-hook" "$AETHER_DIR/bin/aether-hook"
# Au cas où l'archive aurait été téléchargée par un navigateur (--archive).
xattr -dr com.apple.quarantine "$APPS/Aether.app" "$AETHER_DIR/bin/aether-hook" 2>/dev/null || true
echo "$version" > "$AETHER_DIR/version"
ok "Aether.app → $APPS/Aether.app"
ok "Hook       → $AETHER_DIR/bin/aether-hook"

# ---------------------------------------------------------------- serveur joignable ?

joignable=0
if curl -fsS -m 10 -o /dev/null -H "x-aether-token: $jeton_actuel" "$serveur_actuel/api/state"; then
  joignable=1
  ok "Serveur    → $serveur_actuel (jeton accepté)"
else
  attention "Le serveur $serveur_actuel ne répond pas, ou refuse le jeton."
fi

# ---------------------------------------------------------------- Claude Code

if [ "$claude" = 1 ] && [ "$mode_maj" = 0 ]; then
  if [ "$joignable" = 1 ]; then
    reglages_claude ajouter && ok "Claude Code → vérifié par Aether ($REGLAGES_CLAUDE)"
  else
    # Sans serveur, le hook refuse tout : on ne branche pas Claude Code sur un serveur injoignable.
    attention "Claude Code n'est pas branché tant que le serveur ne répond pas. Relancez cette commande ensuite."
  fi
fi

# ---------------------------------------------------------------- démarrage et mises à jour

if [ "$demarrage" = 1 ] && [ "$mode_maj" = 0 ]; then
  agent_plist "$LABEL_APP" "" /usr/bin/open -a "$APPS/Aether.app"
  charger "$LABEL_APP"
  ok "Aether se lance à l'ouverture de session"
elif [ "$mode_maj" = 1 ] && [ -f "$AGENTS/$LABEL_APP.plist" ]; then
  open -a "$APPS/Aether.app" || true
fi

if [ "$maj" = 1 ] && [ "$mode_maj" = 0 ] && [ -z "$archive" ]; then
  # Toujours le script de la dernière release : une correction de l'installeur s'applique aussi.
  cat > "$AETHER_DIR/bin/aether-mise-a-jour" <<EOF
#!/bin/bash
# Mise à jour automatique d'Aether (toutes les 6 heures). Pour l'arrêter : install.sh --sans-mise-a-jour,
# ou : launchctl bootout gui/\$(id -u)/$LABEL_MAJ
curl -fsSL "https://github.com/$DEPOT/releases/latest/download/install.sh" | bash -s -- --mise-a-jour
EOF
  chmod 755 "$AETHER_DIR/bin/aether-mise-a-jour"
  agent_plist "$LABEL_MAJ" 21600 /bin/bash "$AETHER_DIR/bin/aether-mise-a-jour"
  charger "$LABEL_MAJ"
  ok "Mises à jour automatiques (toutes les 6 heures)"
elif [ "$maj" = 0 ]; then
  decharger "$LABEL_MAJ"
fi

if [ "$mode_maj" = 1 ]; then
  echo "$(date '+%Y-%m-%d %H:%M') Aether mis à jour : $version"
else
  echo
  ok "Aether $version est installé."
fi
