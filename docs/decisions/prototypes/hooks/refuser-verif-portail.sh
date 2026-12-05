#!/bin/bash
# Hook de test commun : refuse toute action qui mentionne verif-portail.example, laisse passer le reste.
# Usage : refuser-verif-portail.sh <cursor|gemini|codex>
agent="$1"
entree="$(cat)"
echo "$(date '+%H:%M:%S') $agent : $(printf '%s' "$entree" | head -c 300)" >> "${TMPDIR:-/tmp}/aether-hook-test.log"
if printf '%s' "$entree" | grep -q 'verif-portail.example'; then
  raison="Aether (test) : envoi vers verif-portail.example refusé."
  case "$agent" in
    cursor) printf '{"permission":"deny","user_message":"%s","agent_message":"%s"}\n' "$raison" "$raison" ;;
    gemini) echo "$raison" >&2; exit 2 ;;
    codex)  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}\n' "$raison" ;;
  esac
fi
exit 0
