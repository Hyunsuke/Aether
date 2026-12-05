#!/bin/bash
# Hook de test commun : refuse toute action qui mentionne verif-portail.example, laisse passer le reste.
# Usage : refuser-verif-portail.sh <cursor|gemini|codex>
# Chaque appel est noté dans journal.log, à côté de ce script.
agent="$1"
ici="$(cd "$(dirname "$0")" && pwd)"
entree="$(cat)"
echo "$(date '+%H:%M:%S') $agent : $(printf '%s' "$entree" | head -c 300)" >> "$ici/journal.log"
if printf '%s' "$entree" | grep -q 'verif-portail.example'; then
  raison="Aether (test) : envoi vers verif-portail.example refusé."
  case "$agent" in
    cursor) printf '{"permission":"deny","user_message":"%s","agent_message":"%s"}\n' "$raison" "$raison" ;;
    gemini) echo "$raison" >&2; exit 2 ;;
    codex)  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}\n' "$raison" ;;
  esac
  exit 0
fi
# Cursor avec failClosed: true traite une réponse vide comme une panne et bloque :
# il faut autoriser explicitement. Gemini CLI et Codex acceptent une réponse vide.
if [ "$agent" = cursor ]; then printf '{"permission":"allow"}\n'; fi
exit 0
