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
set -euo pipefail

HOOK="${AETHER_HOME:-$HOME/.aether}/bin/aether-hook"
DIR="$(cd "${1:?Usage : adapters/install-hooks.sh <dossier> [--cursor|--codex]}" && pwd)"
QUOI="${2:-tous}"

if [ ! -x "$HOOK" ]; then
  echo "Aether n'est pas installé sur ce Mac ($HOOK introuvable). Installez-le d'abord." >&2
  exit 1
fi

if [ "$QUOI" = tous ] || [ "$QUOI" = --cursor ]; then
  mkdir -p "$DIR/.cursor"
  cat > "$DIR/.cursor/hooks.json" <<EOF
{
  "version": 1,
  "hooks": {
    "preToolUse": [
      { "command": "'$HOOK' --agent cursor || exit 2", "timeout": 90, "failClosed": true }
    ]
  }
}
EOF
  echo "✓ Cursor (Grok Build) : $DIR/.cursor/hooks.json"
fi

if [ "$QUOI" = tous ] || [ "$QUOI" = --codex ]; then
  mkdir -p "$DIR/.codex"
  cat > "$DIR/.codex/hooks.json" <<EOF
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|exec_command|apply_patch|mcp__.*",
        "hooks": [
          { "type": "command", "command": "'$HOOK' --agent codex || exit 2", "timeout": 90 }
        ]
      }
    ]
  }
}
EOF
  echo "✓ Codex : $DIR/.codex/hooks.json"
  echo "  ⚠ Dans Codex, tapez /hooks et APPROUVEZ le hook Aether : sans approbation, Codex l'ignore."
fi
