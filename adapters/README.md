# adapters/ · Aether sur Cursor (Grok Build) et Codex

Propriétaire : Léo (issues #19 et #29, reprises de Victor). Gemini CLI est abandonné.

Il n'y a pas de programme séparé : **le hook de Claude Code (`aether-hook`) sert aussi Cursor et Codex**, avec l'option `--agent cursor` ou `--agent codex`. Il garde donc le même refus par défaut, le même chien de garde et le même appel au service. La traduction propre à chaque agent est dans `mac/Sources/AetherCore/AgentHook.swift`.

## Brancher un dossier

Aether doit déjà être installé et relié (le hook est dans `~/.aether/bin/aether-hook`).

```bash
adapters/install-hooks.sh ~/AetherDemo
```

Puis, dans Codex, tapez `/hooks` et **approuvez** le hook Aether.

En une seule étape, à l'installation : `install.sh --code LE-CODE --dossier ~/AetherDemo` installe Aether, relie le Mac, branche Claude Code, puis Cursor et Codex dans ce dossier, avec les mêmes réglages que ce script. Gemini CLI n'est pas branché : ses hooks n'ont pas pu être testés (`docs/decisions/hooks-autres-agents.md`).

Les hooks déjà présents dans `.cursor/hooks.json` et `.codex/hooks.json` sont gardés : le script n'ajoute que celui d'Aether. Le dossier est noté dans `~/.aether/dossiers-agents`, et `install.sh --desinstaller` y retire Aether. Sinon, le hook disparu ferait refuser toutes les actions de Cursor et Codex dans ce dossier.

## Ce que fait chaque agent

| | Cursor (Grok Build) | Codex |
|---|---|---|
| Fichier | `.cursor/hooks.json` | `.codex/hooks.json` |
| Événement | `preToolUse` seul (évite le double appel avec `beforeShellExecution`) | `PreToolUse` sur `Bash`, `exec_command`, `apply_patch`, MCP |
| Laisser passer | `{"permission":"allow"}` (obligatoire avec `failClosed`) | Aucune réponse |
| Refuser | `{"permission":"deny", …}` | `hookSpecificOutput.permissionDecision: "deny"` |
| Panne | Refus (`failClosed` + `\|\| exit 2`) | Refus (`\|\| exit 2`) |
| Non transmis au service | `content` de la lecture de fichier, email, prompt | `transcript_path` |

Tests réels de ces comportements : `docs/decisions/hooks-autres-agents.md`.
