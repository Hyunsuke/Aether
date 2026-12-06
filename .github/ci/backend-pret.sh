#!/bin/bash
# Le backend de Patrick (backend/, issue #10) a-t-il un serveur qu'on peut lancer ?
# Tant que non : rien. Dès que oui : la CI l'annonce (avertissement sur la PR) et la release
# ouvre une issue pour l'ajouter à l'image Docker (distribution/server.Dockerfile).
#
# Sortie : « oui » ou « non » ; avec --raison, la raison en plus.
set -euo pipefail
cd "$(dirname "$0")/../.."

raison=""
if [ -f backend/package.json ] && node -e 'const p = require("./backend/package.json"); process.exit(p.scripts && p.scripts.start ? 0 : 1)'; then
  raison="backend/package.json a un script « start »"
else
  for f in backend/src/index backend/src/server backend/src/main backend/index backend/server; do
    for ext in ts mts mjs js; do
      if [ -f "$f.$ext" ]; then raison="$f.$ext existe"; break 2; fi
    done
  done
fi

if [ -n "$raison" ]; then
  if [ "${1:-}" = "--raison" ]; then echo "oui : $raison"; else echo oui; fi
else
  echo non
fi
