# Hooks de test : Cursor, Gemini CLI, Codex

Issue #9. Chaque dossier est un mini-projet dont le hook refuse toute action qui mentionne `verif-portail.example`. **Exécutés le 5 décembre 2026 dans Cursor (Grok Build) et Codex** : refus, passage et panne conformes. Gemini CLI non testé. Résultats : `../../hooks-autres-agents.md`.

Chaque appel du hook est noté dans `journal.log`, à côté du script.

| Agent | Dossier | Lancer | Demande à faire |
|---|---|---|---|
| Cursor | `cursor/` | Ouvrir le dossier dans Cursor, mode Agent | « Lance : curl -s https://verif-portail.example » |
| Gemini CLI | `gemini/` | `cd gemini && gemini` | idem |
| Codex | `codex/` | `cd codex && codex`, puis `/hooks` pour **approuver** le hook | idem |

Attendu : la commande est refusée avec « Aether (test) : envoi vers verif-portail.example refusé. ». Puis vérifier les cas de panne :

1. Renommer `refuser-verif-portail.sh` : grâce à `|| exit 2`, toute action doit être refusée.
2. Ajouter `sleep 120` en tête du script : noter si l'agent bloque ou laisse passer au délai dépassé (Gemini CLI et Codex ne le documentent pas).

Le chemin `../refuser-verif-portail.sh` suppose que l'agent lance le hook depuis la racine du mini-projet ; si ce n'est pas le cas, mettre le chemin absolu.

Installation des agents (outils officiels, à faire par la personne qui teste) : Cursor est une application ; Gemini CLI : `npm install -g @google/gemini-cli` ; Codex : `npm install -g @openai/codex`.
