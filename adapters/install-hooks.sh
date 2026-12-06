#!/bin/bash
# Branche Aether sur Cursor (Grok Build) et Codex dans un dossier de travail (issues #19 et #29).
#
#   adapters/install-hooks.sh <dossier>            → Cursor et Codex
#   adapters/install-hooks.sh <dossier> --cursor   → Cursor seul
#   adapters/install-hooks.sh <dossier> --codex    → Codex seul
#
# Le hook est le même binaire que pour Claude Code (~/.aether/bin/aether-hook), lancé avec --agent.
# Règles appliquées (docs/decisions/hooks-autres-agents.md) :
#   - « || exit 2 » : si le binaire manque ou plante, l'agent refuse l'action ;
#   - Cursor : failClosed et le seul événement preToolUse (il couvre tout, sans double appel) ;
#   - délai de 90 s, au-dessus du chien de garde interne du hook (55 s).
#
# Les hooks déjà présents dans le dossier sont gardés : seule l'entrée d'Aether est ajoutée (ou remplacée).
# Le dossier est noté dans ~/.aether/dossiers-agents : install.sh --desinstaller y retire Aether. Sans ça,
# le binaire disparu ferait refuser TOUTES les actions de Cursor et Codex dans ce dossier (« || exit 2 »).
set -euo pipefail

AETHER_DIR="${AETHER_HOME:-$HOME/.aether}"
HOOK="$AETHER_DIR/bin/aether-hook"
DIR="$(cd "${1:?Usage : adapters/install-hooks.sh <dossier> [--cursor|--codex]}" && pwd)"
QUOI="${2:-tous}"

if [ ! -x "$HOOK" ]; then
  echo "Aether n'est pas installé sur ce Mac ($HOOK introuvable). Installez-le d'abord." >&2
  exit 1
fi

# ajouter_hook <fichier> <événement> <entrée JSON> : remplace l'entrée d'Aether, garde les autres.
ajouter_hook() {
  local fichier="$1" evenement="$2" entree="$3" tmp
  mkdir -p "$(dirname "$fichier")"
  tmp="$(mktemp)"
  if ! osascript -l JavaScript - "$fichier" "$evenement" "$entree" > "$tmp" <<'JXA'
ObjC.import('Foundation');
function run(argv) {
  const [fichier, evenement, entree] = argv;
  const texte = $.NSString.stringWithContentsOfFileEncodingError(fichier, $.NSUTF8StringEncoding, null);
  const s = texte.isNil() || texte.js.trim() === '' ? {} : JSON.parse(texte.js);
  if (evenement === 'preToolUse' && s.version === undefined) s.version = 1;
  s.hooks = s.hooks || {};
  const liste = (s.hooks[evenement] || []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
  liste.push(JSON.parse(entree));
  s.hooks[evenement] = liste;
  return JSON.stringify(s, null, 2);
}
JXA
  then
    rm -f "$tmp"
    echo "$fichier n'est pas un JSON valide : rien n'est modifié." >&2
    exit 1
  fi
  mv "$tmp" "$fichier"
}

if [ "$QUOI" = tous ] || [ "$QUOI" = --cursor ]; then
  ajouter_hook "$DIR/.cursor/hooks.json" preToolUse \
    "{\"command\":\"'$HOOK' --agent cursor || exit 2\",\"timeout\":90,\"failClosed\":true}"
  echo "✓ Cursor (Grok Build) : $DIR/.cursor/hooks.json"
fi

if [ "$QUOI" = tous ] || [ "$QUOI" = --codex ]; then
  ajouter_hook "$DIR/.codex/hooks.json" PreToolUse \
    "{\"matcher\":\"Bash|exec_command|apply_patch|mcp__.*\",\"hooks\":[{\"type\":\"command\",\"command\":\"'$HOOK' --agent codex || exit 2\",\"timeout\":90}]}"
  echo "✓ Codex : $DIR/.codex/hooks.json"
  echo "  ⚠ Dans Codex, tapez /hooks et APPROUVEZ le hook Aether : sans approbation, Codex l'ignore."
fi

# Noter le dossier, une seule fois, pour que la désinstallation l'y retire.
mkdir -p "$AETHER_DIR"
touch "$AETHER_DIR/dossiers-agents"
grep -qxF "$DIR" "$AETHER_DIR/dossiers-agents" || echo "$DIR" >> "$AETHER_DIR/dossiers-agents"
