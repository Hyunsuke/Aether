# Combien de temps un hook peut-il faire attendre l'agent ?

Issue #5 · décision prise le 5 décembre 2026 · à appliquer par Henri (#20, circuit de décision), Léo (#16, hook Claude Code) et Victor (#19, #29, adaptateurs).

## Ce qu'on a mesuré

Test réel avec Claude Code (`claude -p`, modèle Haiku), un hook `PreToolUse` qui attend puis refuse l'action `echo bonjour > preuve.txt`.

| Cas | `timeout` du hook | Le hook attend | Résultat | Durée |
|---|---|---|---|---|
| A | 150 s | 100 s | **Refusée** : Claude Code a attendu les 100 s puis appliqué le refus du hook | 106 s |
| B | 30 s | 45 s | **Exécutée** : au bout de 30 s, Claude Code a abandonné le hook et lancé la commande | 36 s |

Conclusions :

1. **Un délai supérieur à 60 s est respecté.** Claude Code peut attendre plusieurs minutes une réponse du hook.
2. **Quand le délai du hook est dépassé, l'action passe.** C'est le piège relevé depuis le début : un hook trop lent ne bloque rien. Le hook doit donc **toujours répondre avant son propre délai**. C'est déjà le cas de `aether-hook` (chien de garde interne à 55 s pour un `timeout` de 90 s).
3. Non mesuré : la valeur maximale de `timeout`. Ce n'est pas nécessaire avec le modèle retenu ci-dessous.

## Pourquoi ne pas attendre 5, 15 ou 30 minutes

- Pendant l'attente, la session de l'agent est figée : le salarié ne peut plus rien faire avec elle.
- Si le Mac se met en veille ou si le réseau tombe, le hook dépasse son délai… et l'action passe (conclusion 2).
- Cursor a un défaut connu qui laisse passer une commande quand la réponse du hook est illisible (voir `hooks-autres-agents.md`) : une attente longue multiplie les occasions de panne.

## Modèle retenu : attendre un peu, puis bloquer et laisser relancer

```
Action sensible
  │
  ▼
Hook → service : en_attente ─────────── notification au dirigeant (et au prestataire si réglé)
  │
  ├─ décision dans les 45 s ──▶ autorisée : l'action s'exécute   /   refusée : l'action est refusée
  │
  └─ pas de décision à 45 s ──▶ le hook REFUSE avec ce message :
                                « Accord demandé à Claire. Relancez la même demande quand elle aura répondu. »
                                La décision reste ouverte jusqu'au délai des réglages (5, 15 ou 30 min).
                                  │
                                  ├─ Claire autorise ──▶ le salarié relance : le service reconnaît la même
                                  │                     action et la laisse passer (une fois, dans l'heure)
                                  ├─ Claire refuse   ──▶ le salarié est informé dans son panneau
                                  └─ délai atteint   ──▶ refusée par prudence (réglage « Bloquer »)
```

Règles précises :

| Paramètre | Valeur | Où |
|---|---|---|
| `timeout` du hook dans la configuration de l'agent | 90 s | Installation (#37, #29) |
| Chien de garde interne du hook | 55 s, puis refus | `aether-hook`, adaptateurs |
| Attente courte d'une décision | 45 s | Hook : boucle sur `GET /v1/actions/{id}/attente` |
| Durée de vie de la décision | délai des réglages : 5, 15 ou 30 min | Service (#20) |
| Relance autorisée | même poste, même agent, même action normalisée, une seule fois, dans l'heure qui suit l'accord | Service (#20) |
| « Revenir sur une décision » | 24 h, ne rejoue jamais l'action | Service (#20) |

**Action normalisée** pour reconnaître une relance : `agent` + `type` + `commande` (espaces multiples réduits) ou `chemin` ou `url` ou `outil_mcp`. Le service garde une empreinte SHA-256 de cette chaîne avec la décision.

Pour la démo devant le jury, les 45 s suffisent : l'alerte arrive, Claire décide en direct, l'action est bloquée ou passe sans relance.

## Message affiché à l'agent

Le refus est transmis à l'agent, qui le répète au salarié. Il doit être clair et ne jamais pousser à contourner :

- Pendant l'attente dépassée : « Accord demandé à Claire. Relancez la même demande quand elle aura répondu. »
- Refus par la dirigeante : « Refusé par Claire Morel. Si l'envoi est nécessaire, faites-le vous-même depuis votre messagerie. »
- Délai atteint : « Personne n'a répondu à temps : action refusée par prudence. »
- Panne : « Aether ne répond pas : action refusée par prudence. »
