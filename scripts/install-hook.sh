#!/bin/bash
# Branche Aether sur Claude Code.
#
#   scripts/install-hook.sh <dossier>     → seulement pour les sessions Claude Code lancées dans ce dossier
#   scripts/install-hook.sh --managed     → pour tout le poste, dans les réglages gérés par l'administrateur
#                                           (fichier appartenant à root : l'agent ne peut pas le modifier)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOOK="$HOME/.aether/bin/aether-hook"

if [ ! -x "$HOOK" ]; then
  echo "Le hook n'est pas compilé : lancez d'abord scripts/build-mac.sh" >&2
  exit 1
fi

# « || exit 2 » : si le binaire manque ou plante, Claude Code reçoit le code 2 et refuse l'action.
COMMAND="'$HOOK' || exit 2"

merge() { # merge <fichier settings.json> [managed]
  node - "$1" "$COMMAND" "${2:-}" <<'JS'
const fs = require('fs');
const [file, command, managed] = process.argv.slice(2);
let s = {};
try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
s.hooks ??= {};
const list = (s.hooks.PreToolUse ??= []).filter((m) => !JSON.stringify(m).includes('aether-hook'));
list.push({ matcher: '*', hooks: [{ type: 'command', command, timeout: 90 }] });
s.hooks.PreToolUse = list;
if (managed) s.allowManagedHooksOnly = true;
process.stdout.write(JSON.stringify(s, null, 2) + '\n');
JS
}

if [ "${1:-}" = "--managed" ]; then
  TARGET="/Library/Application Support/ClaudeCode/managed-settings.json"
  echo "→ Écriture de $TARGET (mot de passe administrateur demandé)"
  TMP="$(mktemp)"
  merge "$TARGET" managed > "$TMP"
  sudo mkdir -p "/Library/Application Support/ClaudeCode"
  sudo cp "$TMP" "$TARGET"
  sudo chown root:wheel "$TARGET"
  sudo chmod 644 "$TARGET"
  rm -f "$TMP"
  echo "✓ Aether est branché sur toutes les sessions Claude Code de ce Mac."
  echo "  Pour le retirer : sudo rm \"$TARGET\""
  exit 0
fi

DIR="$(cd "${1:?Usage : scripts/install-hook.sh <dossier> | --managed}" && pwd)"
mkdir -p "$DIR/.claude"
SETTINGS="$DIR/.claude/settings.json"
merge "$SETTINGS" > "$SETTINGS.tmp" && mv "$SETTINGS.tmp" "$SETTINGS"

# Mémorise le dossier pour que l'application Mac affiche « Claude Code : Protégé ».
node - "$HOME/.aether/hooked-projects.json" "$DIR" <<'JS'
const fs = require('fs');
const [file, dir] = process.argv.slice(2);
let list = [];
try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
if (!list.includes(dir)) list.push(dir);
fs.writeFileSync(file, JSON.stringify(list, null, 2));
JS

echo "✓ Aether est branché sur Claude Code dans $DIR"
echo "  (réglage : $SETTINGS ; ouvrez une nouvelle session claude dans ce dossier)"
