# Hooks de Cursor (Grok Build), Gemini CLI et Codex

Issue #9 · 5 décembre 2026 · base des adaptateurs de Victor (#19 Cursor, #29 Gemini CLI et Codex).

Sans compte Apple Developer, ces hooks sont le seul moyen de retenir une action précise d'un autre agent que Claude Code. Sources : documentation officielle de chaque agent, lue le 5 décembre 2026 (liens en bas), puis **tests réels** sur Cursor et Codex (résultats ci-dessous). Les scripts de test sont dans `prototypes/hooks/`.

Cursor s'appelle désormais **Grok Build** ; l'application, ses fichiers (`.cursor/hooks.json`) et ses hooks fonctionnent de la même façon. Ce document garde le nom Cursor.

## Résultats des tests (5 décembre 2026)

Hook de test : refuse toute action qui mentionne `verif-portail.example`, laisse passer le reste.

| Essai | Cursor (Grok Build, modèle `grok-4.7`) | Codex 0.174.0 | Gemini CLI 0.72.0 |
|---|---|---|---|
| `curl -s https://verif-portail.example` | **Refusé**, message du hook affiché | **Refusé** (« Blocked by hook ») | Non testé |
| `ls` | Passe, **à condition de répondre `{"permission":"allow"}`** (voir ci-dessous) | Passe (réponse vide acceptée) | Non testé |
| Script du hook absent (panne simulée) | **Refusé** (`failClosed` + `\|\| exit 2`) | **Refusé** (`\|\| exit 2`) | Non testé |

Ce que les tests ont appris, au-delà de la documentation :

1. **Cursor avec `failClosed: true` traite une réponse vide comme une panne et bloque.** Le premier `ls` a été refusé (« le hook a échoué sans produire de sortie »). L'adaptateur Cursor doit donc **répondre explicitement `{"permission":"allow"}`** quand le service autorise. C'est la seule exception à la règle 5 ci-dessous.
2. **Cursor envoie les commandes par `preToolUse`** avec `tool_name: "Shell"` et `tool_input.command`. Lors d'un essai, `preToolUse` et `beforeShellExecution` se sont déclenchés tous les deux pour la même commande : l'adaptateur doit supporter deux appels par action (le service les enregistre une seule fois, par exemple avec `tool_use_id`).
3. **Codex charge le hook du projet après approbation** (`/hooks` affiche `PreToolUse : Installed 1, Active 1`). Il transmet `transcript_path`, à retirer avant l'envoi, comme pour Claude Code.
4. **Gemini CLI non testé** : la connexion avec un compte Google (offre étudiante) tournait en boucle. Il reste documenté ; il n'est pas nécessaire à la démo, qui repose sur Claude Code, Cursor et Codex.

## Comparaison

| | Claude Code (référence) | Cursor | Gemini CLI | Codex CLI |
|---|---|---|---|---|
| Fichier | `.claude/settings.json` | `.cursor/hooks.json` (`"version": 1`) | `.gemini/settings.json`, clé `hooks` | `.codex/hooks.json` ou `[hooks]` dans `config.toml` |
| Niveau imposé par l'administrateur | `managed-settings.json` (root) | `/Library/Application Support/Cursor/hooks.json` | à confirmer | `/etc/codex/hooks.json` (géré, non désactivable) |
| Événement à utiliser | `PreToolUse` | `preToolUse` + `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile` | `BeforeTool` | `PreToolUse` |
| Outils couverts | Tous | Tous via `preToolUse` | Tous les outils intégrés et MCP (`mcp_<serveur>_<outil>`) | Shell (`Bash`, `exec_command`), `apply_patch`, MCP (`mcp__<serveur>__<outil>`). **Pas `WebSearch`** (outil hébergé) |
| Refuser | JSON `hookSpecificOutput.permissionDecision: "deny"` ou code 2 | JSON `{"permission":"deny","user_message":…,"agent_message":…}` ou code 2 | JSON `{"decision":"deny","reason":…}` ou code 2 (stderr = raison) | Même JSON que Claude Code, ou `{"decision":"block","reason":…}`, ou code 2 |
| Délai par défaut | 60 s (`timeout` en secondes) | non précisé (`timeout` en secondes) | 60 000 ms (`timeout` en **millisecondes**) | 600 s (`timeout` en secondes) |
| Si le hook plante ou dépasse son délai | **Action exécutée** (mesuré, voir `hook-delai.md`) | Action exécutée, **sauf avec `"failClosed": true`** | Plantage : avertissement, **action exécutée**. Délai dépassé : non documenté | Non documenté pour `PreToolUse` ; réponse avec un champ non pris en charge (`continue`, `ask`…) : **action exécutée** |
| Réponse illisible | — | **Bloque** l'action (documenté) | non documenté | non documenté |
| Particularité | | `beforeReadFile` reçoit le **contenu** du fichier | `continue: false` arrête toute la boucle de l'agent : ne pas l'utiliser | Un hook nouveau ou modifié est **ignoré tant qu'il n'est pas approuvé** avec `/hooks` (sauf hooks gérés) |

## Ce que les adaptateurs doivent faire

Règles communes, alignées sur `aether-hook` :

1. **Refus par défaut dans le code de l'adaptateur** : service injoignable, réponse illisible, délai atteint, entrée illisible → refuser. Chien de garde interne à 55 s.
2. **Commande installée avec `|| exit 2`** : si le binaire de l'adaptateur manque ou plante, le shell renvoie le code 2, que les trois agents traitent comme un refus. Indispensable pour Gemini CLI, qui sinon laisse passer.
3. **Délai de l'agent réglé à 90 s** (90 000 ms pour Gemini CLI), supérieur au chien de garde de 55 s.
4. **N'envoyer au service que le format commun** de `docs/events.md`. Ne jamais transmettre : `transcript_path`, `content` de `beforeReadFile` (Cursor), `prompt`, `attachments`, `user_email`.
5. **Ne jamais répondre `allow`** quand le service autorise : sortir avec le code 0 sans rien écrire, pour laisser les demandes d'autorisation propres à l'agent. **Exception : Cursor**, qui avec `failClosed: true` exige `{"permission":"allow"}` (testé, voir plus haut).
6. **Ne jamais renvoyer de champ non pris en charge** par l'agent (Codex marque le hook en échec et laisse passer).

Spécifique à chaque agent :

| Agent | À faire |
|---|---|
| Cursor | Mettre `"failClosed": true` sur chaque hook **et répondre `{"permission":"allow"}` quand le service autorise** (une réponse vide bloque). Brancher `preToolUse` (couvre tout) ; garder `beforeShellExecution` pour le message `agent_message` le plus clair. Supporter deux appels pour une même commande. Ignorer `content` de `beforeReadFile`. |
| Gemini CLI | Non testé (voir résultats). `timeout` en millisecondes. Refus par code 2 + raison sur stderr (le plus robuste). Facultatif pour la démo. |
| Codex | Après installation, faire approuver le hook avec `/hooks`, sinon il est ignoré. Pour la démo, l'installeur l'indique clairement. `WebSearch` n'est pas couvert : le dire dans la fiche de l'IA. |

## Ce que le moteur de règles doit savoir

Correspondance des outils vers le `type` du format commun (complète la table de `docs/events.md`) :

| Agent | Brut | `type` |
|---|---|---|
| Cursor | `beforeShellExecution` (`command`, `cwd`) ; `preToolUse` avec un outil shell | `commande` |
| Cursor | `beforeReadFile` (`file_path`) | `lecture` |
| Cursor | `beforeMCPExecution` (`mcp_server_name`, `tool_name`) | `outil_mcp` |
| Gemini CLI | `run_shell_command` | `commande` |
| Gemini CLI | `read_file`, `read_many_files`, `glob`, `search_file_content` | `lecture` |
| Gemini CLI | `write_file`, `replace` | `ecriture` (noms à confirmer en #29) |
| Gemini CLI | `mcp_<serveur>_<outil>` | `outil_mcp` |
| Codex | `Bash`, `exec_command` (`tool_input.command`) | `commande` |
| Codex | `apply_patch` | `ecriture` |
| Codex | `mcp__<serveur>__<outil>` | `outil_mcp` |

## Protection contre la désactivation

L'agent ne doit pas pouvoir retirer son propre hook. Pour la démo, la règle `config_hooks` du moteur bloque déjà l'écriture dans `.claude/settings.json`. Il faut l'étendre à `.cursor/hooks.json`, `.gemini/settings.json`, `.codex/hooks.json` et `.codex/config.toml` (issue #14, Henri). Hors démo, les emplacements gérés par l'administrateur (root) sont la vraie protection.

## Hooks de test

`docs/decisions/prototypes/hooks/` contient, pour chaque agent, la configuration et un script qui refuse toute commande contenant `verif-portail.example` et laisse passer le reste. Mode d'emploi dans `prototypes/hooks/README.md`.

## Sources

- Cursor : [documentation des hooks](https://cursor.com/docs/agent/hooks) (la page redirige vers la documentation hébergée sur docs.grok.com, qui décrit toujours `.cursor/hooks.json`)
- Gemini CLI : [référence des hooks](https://geminicli.com/docs/hooks/reference/)
- Codex : [documentation des hooks](https://developers.openai.com/codex/hooks) (redirige vers learn.chatgpt.com/docs/hooks)
- Défaut signalé sur Cursor (réponse illisible qui laissait passer) : [forum Cursor](https://forum.cursor.com/t/beforeshellexecution-hook-malformed-json-response-silently-allows-command-instead-of-blocking/152669). La documentation actuelle indique désormais qu'une réponse illisible bloque : à vérifier en #19.
