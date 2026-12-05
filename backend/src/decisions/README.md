# backend/src/decisions · circuit de décision

Propriétaire : Henri (issue #20). Modèle retenu avec Léo : `docs/decisions/hook-delai.md`.

Une action sensible attend l'accord du dirigeant ou du prestataire, **jamais du salarié**. Sans réponse, elle est bloquée.

```ts
import { creerCircuit } from './decisions/circuit.ts';

const circuit = creerCircuit({ magasin, notify, urlTelephone });
setInterval(circuit.tick, 15_000); // rappels à mi-délai, décisions expirées
```

`magasin` suit l'interface `MagasinDecisions` (`magasin.ts`) sur les tables de Patrick ; `MemoireDecisions` en est la version en mémoire. `notify` est celui de `backend/src/notifications/`.

## Routes (docs/api/openapi.yaml)

| Route | Appel | Erreurs |
|---|---|---|
| `POST /v1/actions` (jeton du poste) | `verifierAction(poste_id, actionAgent)` → `ReponseAction` | 404 poste inconnu |
| `GET /v1/actions/{id}/attente?timeout=` | `attendre(action_id, poste_id, timeout)` | 404 |
| `GET /v1/postes/moi/demandes` | `demandesDuPoste(poste_id)` | |
| `POST /v1/decisions/{id}/mot` | `motDuSalarie(decision_id, poste_id, mot)` | 400, 404 |
| `GET /v1/decisions?etat=` (session) | `decisionsPour(organisation_id, personne_id, etat)` | |
| `POST /v1/decisions/{id}` | `decider(decision_id, personne_id, resultat, via)` | 403 pas décideur, 404, 409 déjà décidée ou expirée |
| `POST /v1/decisions/{id}/revenir` | `revenir(decision_id, personne_id, resultat)` | 403, 404, 409 plus de 24 h |
| `POST /v1/organisation/disjoncteur` (`ouvert: true`) | `couperTout(organisation_id, personne_id)` en plus de la mise à jour de l'organisation | |

Les erreurs sont des `ErreurDecision` avec un champ `statut` (code HTTP) et un message de dirigeant.

## Ce que fait le circuit

| Étape | Comportement |
|---|---|
| Qui décide | Réglage `qui_decide` : dirigeant (et associés), prestataire (avec `peut_decider`, sinon repli sur le dirigeant), ou le premier des deux. Un dirigeant peut toujours décider |
| Alerte | `notify` à chaque personne sollicitée : « L'assistant de Julie veut envoyer des documents à l'extérieur. » Jamais de fichier ni de site dans la notification ; la question complète est dans la page téléphone |
| Hook | Attend 45 s (`attendre`, par tranches de 25 s au plus). Sans décision, il refuse avec `raison`, qui finit par « Accord demandé à Claire. Relancez la même demande quand Claire aura répondu. » |
| Relance | Même poste, même agent, même action normalisée (empreinte SHA-256) : passe une seule fois, dans l'heure qui suit l'accord. Une relance pendant l'attente ne crée pas de nouvelle alerte |
| Rappel | À mi-délai, une fois, avec un email ; au prestataire aussi s'il peut décider |
| Fin du délai (5, 15 ou 30 min) | `sans_reponse: bloquer` → expirée, refusée par prudence ; `laisser_passer` → autorisée (la relance passe) |
| Revenir sur une décision | Pendant 24 h. Ne rejoue jamais l'action ; un nouvel accord ouvre une relance d'une heure |
| Retour au poste | `attendre` et `demandesDuPoste` : autorisée, refusée (« Refusé par Claire Morel… »), ou annulée faute de réponse |
| Tout couper | Toute action est refusée ; les demandes en cours sont refusées (`via: disjoncteur`) |

## Tests

```bash
node --test backend/src/decisions/*.test.ts
```

Le premier test rejoue l'écran de la maquette « Le salarié face à une action en attente » de bout en bout.

## Moins d'alertes (#33)

Règle produit : une ou deux alertes par mois au maximum.

- **Regroupement** : même IA, même poste, alerte envoyée il y a moins de 10 minutes → la nouvelle
  demande est retenue et visible sur le téléphone, sans nouvelle alerte. Même chose pour le rappel à mi-délai.
- **Heures calmes** (`calme.ts`, par défaut 19 h – 8 h et le week-end, fuseau `Reglages.fuseau`,
  Europe/Paris par défaut) : l'action reste bloquée, personne n'est dérangé. Le hook répond
  « Accord demandé à Claire, qui répondra à partir de 8 h » (ou « lundi 8 h »). Le délai part du matin
  (`notification_reportee_a`) ; à 8 h, `tick()` envoie une seule alerte par organisation.
- **Rafale** : plus de 5 demandes sensibles (tout verdict autre que « ok ») en 10 minutes dans
  l'organisation → les suivantes sont bloquées d'office (`regle_cle: 'rafale'`) ; à la première, une
  alerte urgente part, même la nuit, vers `/?tout-couper` qui ouvre la confirmation « Tout couper »
  sur la page téléphone.

Nouveaux besoins côté base : `Decision.notifiee_le`, `Decision.notification_reportee_a`, la valeur
`rafale` pour `Action.regle_cle`, et `actionsRecentes(organisation_id, depuis)` (index sur `cree_le`).

## Cas limites (#34)

`cas-limites.ts` : `creerCasLimites({ magasin, notify, urlTelephone, urlConsole })`.

| Route ou minuteur | Fonction |
|---|---|
| `POST /v1/evenements` (`poste.signal`, `agent.arret`, `ia.inconnue`) | `surEvenement(poste_id, evenement)` |
| `POST /v1/actions` | `circuit.verifierAction(poste, a, { mode_prudent: await cas.modePrudent(poste, a.agent) })` |
| `POST /v1/ias/{id}/valider` · `/retirer` | `garderIa` (« Elle peut rester ») · `retirerIa` (« La retirer », commande `retirer_ia`) |
| `PATCH /v1/postes/{id}` `{ en_conge_jusquau }` | `mettreEnConge` |
| minuteur (avec `circuit.tick`) | `tick()` : ordinateurs silencieux, alertes d'IA reportées au matin |
| `Poste.etat` | `etatDuPoste(poste, maintenant)` |

- **Ordinateur sans signal** : `eteint` sans alerte ; `silencieux` après 3 jours ouvrés entiers sans signal
  (week-end non compté, congé non compté) → une alerte vers la console (« En congé », « Renvoyer le lien »),
  hors heures calmes.
- **Aether arrêté** (`agent.arret` `arret_utilisateur` ou `erreur`) : alerte urgente immédiate, même la nuit ;
  rien pour `mise_a_jour` et `extinction`.
- **IA inconnue avec hooks** : mode prudent (tout envoi, toute suppression demandent l'accord) jusqu'à
  « Elle peut rester ». Le circuit l'applique d'office à tout agent hors des quatre connus.
- **IA inconnue sans hooks** : une alerte par IA dans l'entreprise, vers `/ias/<id>` sur le téléphone.
  Le choix vaut pour toute l'entreprise : une IA retirée qui réapparaît ailleurs est retirée d'office.
