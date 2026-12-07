#!/bin/bash
# Installe (ou met à jour) Aether sur un Mac, depuis la dernière release GitHub.
#
#   curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash
#
# Puis, dans le menu Aether (barre de menus) : « Se connecter » avec le compte de l'entreprise,
# ou « Rejoindre » avec le code d'une invitation. Avec un code, tout se fait d'un coup :
#
#   curl -fsSL …/install.sh | bash -s -- --code MOREL-7K2QX9AB
#
# Options :
#   --code <code>           relie le Mac à l'entreprise (code de l'email d'invitation ou de la console)
#   --serveur <adresse>     adresse du service (par défaut : celle de la release, ex. https://aether.hyunsuke.fr)
#   --version <tag>         une version précise au lieu de la dernière
#   --archive <zip>         installer depuis un Aether-mac.zip déjà téléchargé (tests, hors ligne)
#   --sans-claude           ne pas brancher le hook sur Claude Code
#   --dossier <chemin>      brancher aussi Cursor (Grok Build) et Codex dans ce dossier de travail
#                           (à répéter pour plusieurs dossiers ; il faut un Mac relié, donc --code)
#   --sans-mise-a-jour      pas de mise à jour automatique
#   --sans-demarrage        ne pas lancer Aether à l'ouverture de session
#   --mise-a-jour           mode utilisé par la mise à jour automatique : ne rien faire si déjà à jour
#   --desinstaller          tout retirer (l'application, le hook, les tâches ; garde ~/.aether/config.json)
#
# Ce que fait le script, sans mot de passe administrateur :
#   Aether.app            → /Applications (ou ~/Applications si /Applications n'est pas modifiable)
#   aether-hook           → ~/.aether/bin/aether-hook
#   configuration         → ~/.aether/config.json (adresse du service et jeton du poste)
#   Claude Code           → ~/.claude/settings.json (hook PreToolUse ; copie de sauvegarde à côté)
#   Cursor et Codex       → <dossier>/.cursor/hooks.json et <dossier>/.codex/hooks.json (avec --dossier)
#   démarrage, mises à jour → ~/Library/LaunchAgents/fr.aether.*.plist
#
# Pourquoi curl et pas un téléchargement dans le navigateur : sans compte Apple Developer,
# l'application n'est pas notarisée. Téléchargée par curl, macOS ne la met pas en quarantaine
# et l'ouvre sans l'avertissement « Apple n'a pas pu vérifier… ».
#
# Coexiste avec la compilation locale (scripts/build-mac.sh) : voir distribution/README.md.

set -euo pipefail

DEPOT="${AETHER_DEPOT:-Hyunsuke/Aether}"
# Remplacé par la release (variable AETHER_SERVEUR du dépôt) ; vide dans le code source.
SERVEUR_PAR_DEFAUT="__AETHER_SERVEUR_PAR_DEFAUT__"
case "$SERVEUR_PAR_DEFAUT" in __*) SERVEUR_PAR_DEFAUT="" ;; esac

AETHER_DIR="${AETHER_HOME:-$HOME/.aether}"
AGENTS="$HOME/Library/LaunchAgents"
LABEL_APP="fr.aether.app"
LABEL_MAJ="fr.aether.mise-a-jour"

code="" serveur="" version="" archive=""
dossiers=()
claude=1 maj=1 demarrage=1 mode_maj=0 desinstaller=0

dire() { printf '\033[1m→\033[0m %s\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
attention() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
echec() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --code) code="${2:?--code demande le code}"; shift 2 ;;
    --jeton) echec "--jeton n'existe plus : connectez-vous dans le menu Aether, ou utilisez --code (lien d'invitation)." ;;
    --serveur) serveur="${2:?--serveur demande une valeur}"; shift 2 ;;
    --version) version="${2:?--version demande une valeur}"; shift 2 ;;
    --archive) archive="${2:?--archive demande un fichier}"; shift 2 ;;
    --sans-claude) claude=0; shift ;;
    --dossier) dossiers+=("${2:?--dossier demande un chemin}"); shift 2 ;;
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

# Cursor et Codex, branchés dossier par dossier (adapters/install-hooks.sh, noté dans ~/.aether/dossiers-agents) :
# sans le binaire du hook, leur « || exit 2 » refuserait toutes leurs actions. On retire l'entrée d'Aether
# et on garde les autres ; un fichier qui ne contient plus rien d'autre est supprimé.
retirer_hooks_agents() {
  local liste="$AETHER_DIR/dossiers-agents" dossier fichier evenement tmp
  [ -f "$liste" ] || return 0
  while IFS= read -r dossier; do
    [ -n "$dossier" ] || continue
    for paire in ".cursor/hooks.json:preToolUse" ".codex/hooks.json:PreToolUse"; do
      fichier="$dossier/${paire%%:*}"
      evenement="${paire##*:}"
      if [ ! -f "$fichier" ] || ! grep -q aether-hook "$fichier"; then continue; fi
      tmp="$(mktemp)"
      if osascript -l JavaScript - "$fichier" "$evenement" > "$tmp" <<'JXA'
ObjC.import('Foundation');
function run(argv) {
  const [fichier, evenement] = argv;
  const s = JSON.parse($.NSString.stringWithContentsOfFileEncodingError(fichier, $.NSUTF8StringEncoding, null).js);
  const hooks = s.hooks || {};
  const liste = (hooks[evenement] || []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
  if (liste.length) hooks[evenement] = liste; else delete hooks[evenement];
  if (Object.keys(hooks).length === 0) delete s.hooks;
  const reste = Object.keys(s).filter((k) => k !== 'version');
  return reste.length ? JSON.stringify(s, null, 2) : '';
}
JXA
      then
        if grep -q "[^[:space:]]" "$tmp"; then mv "$tmp" "$fichier"; else rm -f "$tmp" "$fichier"; fi
        ok "Aether retiré de $fichier"
      else
        rm -f "$tmp"
        attention "$fichier n'est pas un JSON valide : retirez-y le hook Aether à la main."
      fi
    done
  done < "$liste"
  rm -f "$liste"
}

# Branche Cursor (Grok Build) et Codex dans un dossier de travail, en gardant les hooks qui y sont déjà
# (même règles que adapters/install-hooks.sh : « || exit 2 », failClosed pour Cursor, délai de 90 s).
# Le dossier est noté dans ~/.aether/dossiers-agents pour que --desinstaller l'en retire.
brancher_hooks_agents() { # brancher_hooks_agents <dossier>
  local dossier fichier tmp commande paire
  dossier="$(cd "$1" 2>/dev/null && pwd)" || { attention "Dossier introuvable : $1"; return 1; }
  commande="'$AETHER_DIR/bin/aether-hook'"
  for paire in "cursor:.cursor/hooks.json" "codex:.codex/hooks.json"; do
    fichier="$dossier/${paire#*:}"
    mkdir -p "$(dirname "$fichier")"
    tmp="$(mktemp)"
    if ! osascript -l JavaScript - "$fichier" "${paire%%:*}" "$commande" > "$tmp" <<'JXA'
ObjC.import('Foundation');
function run(argv) {
  const [fichier, agent, binaire] = argv;
  const texte = $.NSString.stringWithContentsOfFileEncodingError(fichier, $.NSUTF8StringEncoding, null);
  const s = texte.isNil() || texte.js.trim() === '' ? {} : JSON.parse(texte.js);
  s.hooks = s.hooks || {};
  const commande = `${binaire} --agent ${agent} || exit 2`;
  if (agent === 'cursor') {
    s.version = s.version || 1;
    const liste = (s.hooks.preToolUse || []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
    liste.push({ command: commande, timeout: 90, failClosed: true });
    s.hooks.preToolUse = liste;
  } else {
    const liste = (s.hooks.PreToolUse || []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
    liste.push({ matcher: 'Bash|exec_command|apply_patch|mcp__.*', hooks: [{ type: 'command', command: commande, timeout: 90 }] });
    s.hooks.PreToolUse = liste;
  }
  return JSON.stringify(s, null, 2);
}
JXA
    then
      rm -f "$tmp"
      attention "$fichier n'est pas un JSON valide : il n'est pas modifié."
      continue
    fi
    [ -f "$fichier" ] && [ ! -f "$fichier.aether-backup" ] && cp "$fichier" "$fichier.aether-backup"
    mv "$tmp" "$fichier"
  done
  touch "$AETHER_DIR/dossiers-agents"
  grep -qxF "$dossier" "$AETHER_DIR/dossiers-agents" || echo "$dossier" >> "$AETHER_DIR/dossiers-agents"
  ok "Cursor et Codex → vérifiés par Aether dans $dossier"
}

# « Corriger pour moi » sur Ollama (app Mac) : une tâche qui remet OLLAMA_HOST=127.0.0.1 à chaque session.
# Elle part avec Aether ; le réglage aussi, puisque c'est Aether qui l'avait posé.
retirer_correction_ollama() {
  local label="fr.aether.ollama-local"
  [ -f "$AGENTS/$label.plist" ] || return 0
  decharger "$label"
  launchctl unsetenv OLLAMA_HOST 2>/dev/null || true
  ok "Réglage d'Ollama posé par Aether retiré (relancez Ollama pour qu'il en tienne compte)"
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

# ---------------------------------------------------------------- configuration (lecture)

CONFIG="$AETHER_DIR/config.json"
# Vide si le fichier n'existe pas encore (première installation) : jamais d'erreur, set -e arrêterait tout.
lire_config() { [ -f "$CONFIG" ] || return 0; sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$CONFIG" | head -1; }

signaler_arret() {
  local s j
  s="$(lire_config serverURL)" j="$(lire_config token)"
  [ -n "$s" ] && [ -n "$j" ] || return 0
  curl -fsS -m 5 -o /dev/null -X POST "$s/v1/evenements" -H "authorization: Bearer $j" -H 'content-type: application/json' \
    -d "{\"evenements\":[{\"id\":\"$(uuidgen | tr '[:upper:]' '[:lower:]')\",\"type\":\"agent.arret\",\"version\":1,\"emis_le\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"donnees\":{\"raison\":\"arret_utilisateur\"}}]}"
}

# ---------------------------------------------------------------- désinstallation

if [ "$desinstaller" = 1 ]; then
  dire "Désinstallation d'Aether"
  # Le dirigeant est prévenu tout de suite (« Aether arrêté »), comme si l'app était quittée.
  signaler_arret || true
  decharger "$LABEL_APP"
  decharger "$LABEL_MAJ"
  quitter_aether
  reglages_claude retirer || true
  retirer_hooks_agents
  retirer_correction_ollama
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
ancien_serveur="$(lire_config serverURL)"
ancien_jeton="$(lire_config token)"
# Jeton du serveur du MVP (avant les comptes) : il ne vaut rien pour le service, on l'oublie.
case "$ancien_jeton" in poste_*) ;; *) ancien_jeton="" ;; esac
# Ancienne adresse du serveur local du MVP : on repart sur le service.
case "$ancien_serveur" in *127.0.0.1:4747*|*localhost:4747*) ancien_serveur="" ;; esac
serveur="${serveur:-${ancien_serveur:-$SERVEUR_PAR_DEFAUT}}"
serveur="${serveur%/}"
[ -n "$serveur" ] || echec "Il manque l'adresse du service : relancez avec --serveur https://…"
case "$serveur" in http://*|https://*) ;; *) echec "Adresse du service invalide : $serveur" ;; esac
case "$serveur" in *\"*|*\\*|*" "*) echec "Adresse du service invalide." ;; esac

ecrire_config() { # ecrire_config <jeton ou vide>
  umask 077
  if [ -n "$1" ]; then
    printf '{\n  "serverURL": "%s",\n  "token": "%s"\n}\n' "$serveur" "$1" > "$CONFIG"
  else
    printf '{\n  "serverURL": "%s"\n}\n' "$serveur" > "$CONFIG"
  fi
  umask 022
}

jeton="$ancien_jeton"
# Changement de service : l'ancien jeton n'y vaut rien.
[ -n "$ancien_serveur" ] && [ "${ancien_serveur%/}" != "$serveur" ] && jeton=""

if [ -n "$code" ]; then
  case "$code" in *[!A-Za-z0-9-]*) echec "Code d'installation invalide : $code" ;; esac
  nom_poste="$(scutil --get ComputerName 2>/dev/null || hostname)"
  # Ni guillemet ni barre oblique inverse dans le JSON envoyé.
  # shellcheck disable=SC1003
  nom_poste="$(printf '%s' "$nom_poste" | tr -d '"\\' | cut -c1-200)"
  # Empreinte de ce Mac (sha256 de « aether: » + IOPlatformUUID, même calcul que l'app) : le service
  # garde une seule ligne par Mac, même après une réinstallation ou une reconnexion.
  uuid_mac="$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | awk -F'"' '/IOPlatformUUID/{print $4}' || true)"
  champ_empreinte=""
  if [ -n "$uuid_mac" ]; then
    empreinte="$(printf 'aether:%s' "$uuid_mac" | shasum -a 256 | cut -d' ' -f1)"
    case "$empreinte" in *[!0-9a-f]*|"") ;; *) champ_empreinte=",\"identifiant_materiel\":\"$empreinte\"" ;; esac
  fi
  reponse="$(curl -sS -m 20 -w '\n%{http_code}' -X POST "$serveur/v1/postes/enrolement" -H 'content-type: application/json' \
    -d "{\"code_installation\":\"$code\",\"nom\":\"$nom_poste\",\"systeme\":\"macOS $(sw_vers -productVersion)\",\"version_agent\":\"${version:-locale}\"$champ_empreinte}")" \
    || echec "Le service $serveur ne répond pas. Réessayez dans un instant."
  statut="$(printf '%s' "$reponse" | tail -1)"
  corps="$(printf '%s' "$reponse" | sed '$d')"
  jeton="$(printf '%s' "$corps" | sed -n 's/.*"jeton"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  if [ "$statut" != 201 ] || [ -z "$jeton" ]; then
    message="$(printf '%s' "$corps" | sed -n 's/.*"erreur"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    echec "Code refusé par le service : ${message:-réponse $statut}. Demandez un nouveau lien d'invitation."
  fi
fi
ecrire_config "$jeton"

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

# ---------------------------------------------------------------- service joignable ?

if curl -fsS -m 10 -o /dev/null "$serveur/health"; then
  ok "Service    → $serveur"
else
  attention "Le service $serveur ne répond pas pour l'instant."
fi
if [ -n "$jeton" ]; then
  ok "Ce Mac est relié à l'entreprise"
fi

# ---------------------------------------------------------------- Claude Code

# Le hook n'est branché que sur un Mac relié : avant, il refuserait tout. Sinon, l'app le branche
# elle-même dès la connexion (repère ~/.aether/brancher-claude).
if [ "$claude" = 1 ] && [ "$mode_maj" = 0 ]; then
  if [ -n "$jeton" ]; then
    reglages_claude ajouter && ok "Claude Code → vérifié par Aether ($REGLAGES_CLAUDE)"
    rm -f "$AETHER_DIR/brancher-claude"
  else
    touch "$AETHER_DIR/brancher-claude"
  fi
elif [ "$claude" = 0 ]; then
  rm -f "$AETHER_DIR/brancher-claude"
fi

# ---------------------------------------------------------------- Cursor et Codex (--dossier)

# Comme pour Claude Code : seulement sur un Mac relié, sinon leur hook refuserait tout.
if [ "${#dossiers[@]}" -gt 0 ] && [ "$mode_maj" = 0 ]; then
  if [ -n "$jeton" ]; then
    for d in "${dossiers[@]}"; do brancher_hooks_agents "$d" || true; done
    attention "Dans Codex, tapez /hooks et approuvez le hook Aether : sans approbation, Codex l'ignore."
  else
    attention "Cursor et Codex ne sont pas branchés : reliez d'abord ce Mac (--code), puis relancez avec --dossier."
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
  if [ -z "$jeton" ]; then
    echo
    echo "  Dernière étape : cliquez sur l'icône Aether en haut de l'écran, puis « Se connecter »"
    echo "  avec le compte de votre entreprise (ou « Rejoindre » avec le code d'une invitation)."
    echo "  Pas encore de compte ? $serveur/inscription"
  fi
fi
