# Modèle de données

Ce document fixe les objets que le service en ligne stocke. Il fait référence pour tous : le service (`backend/`), la console (`console/`), la page téléphone (`phone/`), l'agent Mac (`mac/`) et les adaptateurs (`adapters/`).

Cadre : **démo non commerciale**. Pas d'abonnement ni de paiement. Les noms de champs sont en `snake_case` ; les dates en ISO 8601 UTC (`2026-12-08T09:12:41Z`) ; les identifiants sont des UUID v4 sauf mention contraire.

Le format des messages qu'un poste envoie est dans [events.md](events.md). Les routes sont dans [api/openapi.yaml](api/openapi.yaml).

## Vue d'ensemble

```
Organisation ─┬─ Personne (dirigeant, associé, prestataire, salarié)
              ├─ Poste ─┬─ IA trouvée
              │         ├─ Action ── Décision
              │         └─ Commande (couper, rétablir, arrêter…)
              ├─ Réglages (1 par organisation)
              ├─ Règle (catalogue commun + surcharges)
              ├─ Alerte
              └─ Rapport
```

Un prestataire est une `Personne` de rôle `prestataire`, rattachée à une ou plusieurs organisations clientes par `Acces`.

## Trois statuts, partout

Règle produit : un dirigeant ne voit que trois statuts.

| Valeur stockée | Affiché | Pour une IA | Pour une action |
|---|---|---|---|
| `ok` | OK | Connue et validée, ou protégée par un hook | Vérifiée en silence, autorisée |
| `a_regarder` | À regarder | À valider, inconnue, risque de configuration | Retenue : attend une décision |
| `bloque` | Bloqué | Coupée ou retirée par le dirigeant | Refusée (règle, décision, délai, disjoncteur) |

Correspondance avec le MVP actuel : Validée et Protégé → `ok` ; À valider, Non branché, Inconnu, Risque → `a_regarder`.

## Objets

### Organisation

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `nom` | texte | « Cabinet Morel Expertise » |
| `metier` | enum | `cabinet_comptable`, `agence_immobiliere`, `cabinet_sante`, `artisan_btp`, `autre` |
| `postes_prevus` | entier | Nombre d'ordinateurs annoncé à l'inscription ou au scan |
| `estimation_ia` | entier ou null | Ce que le dirigeant estimait au scan gratuit |
| `disjoncteur_ouvert` | booléen | `true` = tous les agents coupés (« Tout couper ») |
| `demo` | booléen | `true` = données fictives, remise à zéro autorisée |
| `cree_le` | date | |

### Personne

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `organisation_id` | uuid | Pour un prestataire : son organisation d'origine |
| `nom` | texte | « Claire Morel » |
| `email` | texte | Unique |
| `role` | enum | `dirigeant`, `associe`, `prestataire`, `salarie` |
| `mot_de_passe_hash` | texte | Jamais renvoyé par l'API. Null pour un salarié |
| `email_verifie_le` | date ou null | Code à 6 chiffres |
| `note_lue_le` | date ou null | Confirmation de lecture de la note d'information |
| `appareils_notification` | liste | Abonnements de notification du téléphone (voir `docs/decisions/alertes-telephone.md`) |
| `partie_le` | date ou null | Départ : gardée pour l'historique, sans connexion ni poste, hors de l'équipe |
| `ntfy_sujet` | texte ou null | Sujet ntfy de secours quand le téléphone n'est pas abonné |

**Qui peut décider** d'une action sensible : `dirigeant`, `associe`, `prestataire`. **Jamais** `salarie`.

### Acces

Relie un prestataire aux organisations dont il s'occupe.

| Champ | Type | Note |
|---|---|---|
| `personne_id` | uuid | Rôle `prestataire` |
| `organisation_id` | uuid | Organisation cliente |
| `peut_decider` | booléen | Reçoit les demandes d'accord |
| `acceptee_le` | date ou null | Null tant que le prestataire ajouté par email n'a pas accepté : il ne voit rien et ne décide pas |

### Poste

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `organisation_id` | uuid | |
| `personne_id` | uuid ou null | Utilisateur principal |
| `nom` | texte | « Mac de Julie » |
| `systeme` | texte | « macOS 15.7 » |
| `version_agent` | texte | « 0.2.0 » |
| `jeton_hash` | texte | Hash du jeton propre au poste. Le jeton en clair n'est donné qu'une fois, à l'enrôlement |
| `enrole_le` | date | |
| `dernier_signal_le` | date | Mis à jour par `poste.signal` |
| `etat` | enum | Calculé, jamais stocké : `actif`, `eteint` (plus d'une heure, moins de 3 jours ouvrés sans signal), `silencieux` (3 jours ouvrés ou plus), `aether_arrete`, `en_conge`, `retire` |
| `en_conge_jusquau` | date ou null | Alertes en pause |
| `retire` | booléen | Retiré : son jeton ne marche plus |
| `aether_arrete_le` | date ou null | Posé par `agent.arret` (arrêt utilisateur ou erreur), effacé au signal suivant |
| `alerte_silencieux_le` | date ou null | Alerte « silencieux » déjà envoyée pour ce silence |
| `agents_branches` | liste de textes | Agents dont le hook passe par Aether : `claude-code`, `cursor`, `gemini-cli`, `codex` |

### IA trouvée

Une ligne par IA et par poste. Clé naturelle : (`poste_id`, `cle`).

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `poste_id` | uuid | |
| `cle` | texte | Identifiant stable : `chatgpt`, `claude-code`, `cursor`, `ollama`, `ext-<id chrome>`, `inconnu-agent.py`… |
| `nom` | texte | « Ollama · 3 modèles » |
| `editeur` | texte | « OpenAI », « Modèles locaux », « Inconnu » |
| `categorie` | enum | `application`, `agent_ligne_de_commande`, `editeur_de_code`, `modele_local`, `extension`, `programme_inconnu` |
| `indices` | liste d'entiers | 1 application, 2 programme, 3 réseau, 4 modèles, 5 configuration d'agent, 6 extension |
| `statut` | enum | `ok`, `a_regarder`, `bloque` |
| `pourquoi` | texte | Une phrase de dirigeant |
| `correction` | texte ou null | « Limiter Ollama à cet ordinateur » |
| `controle` | enum | `action_par_action` (hook branché), `detection_et_coupure`, `detection_seule` |
| `details_techniques` | liste de textes | Pour « Voir le détail » (prestataire) |
| `fournisseurs` | liste de textes | Fournisseurs d'IA joints, par estimation d'adresse IP |
| `premiere_vue_le`, `derniere_vue_le` | date | |
| `validee_par`, `validee_le` | uuid, date | « C'est normal, je valide » |

### Action

Ce qu'un agent a tenté. Créée par l'API de vérification (`POST /v1/actions`) au moment du hook.

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `poste_id` | uuid | |
| `agent` | texte | `claude-code`, `cursor`, `gemini-cli`, `codex`, ou la clé d'une IA inconnue à hooks (`windsurf`…), jugée en mode prudent |
| `session_id` | texte ou null | Fourni par l'agent |
| `dossier` | texte | Dossier de travail de la session |
| `outil` | texte | Nom brut chez l'agent : `Bash`, `beforeShellExecution`, `run_shell_command`… |
| `type` | enum | `commande`, `lecture`, `ecriture`, `suppression`, `envoi`, `web`, `outil_mcp`, `sous_agent`, `autre` |
| `resume` | texte | 240 caractères au plus, **sans contenu de fichier ni de prompt** : « Commande : curl -F … https://verif-portail.example » |
| `cible` | texte ou null | Chemin ou ressource visée |
| `destination` | texte ou null | Domaine ou machine de destination pour un `envoi` |
| `regle_cle` | texte ou null | Règle qui a jugé l'action |
| `verdict` | enum | `ok`, `a_regarder`, `bloque` |
| `raison` | texte ou null | Phrase affichée à l'agent et au dirigeant |
| `etat` | enum | `autorisee`, `refusee`, `en_attente`, `expiree` |
| `cree_le` | date | |
| `archivee_le` | date ou null | Le poste a changé d'utilisateur : l'action reste, hors du journal par défaut |

### Décision

Créée quand le verdict est `a_regarder`. Une seule par action.

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `action_id` | uuid | |
| `poste_id`, `organisation_id` | uuid | |
| `agent` | texte | |
| `demandee_a` | liste d'uuid | Personnes qui peuvent décider, selon les réglages |
| `question`, `pourquoi` | texte | Phrases de dirigeant |
| `empreinte` | texte | SHA-256 de l'action, pour reconnaître une relance. Jamais renvoyée par l'API |
| `cree_le` | date | |
| `conseil` | enum | `bloquer`, `autoriser` (« Nous vous conseillons de bloquer ») |
| `expire_le` | date | Création + délai des réglages |
| `rappel_envoye_le` | date ou null | Rappel à mi-délai |
| `mot_du_salarie` | texte ou null | 280 caractères au plus |
| `resultat` | enum ou null | `autorisee`, `refusee`, `expiree`, `annulee` |
| `par` | uuid ou null | Personne qui a décidé |
| `via` | enum ou null | `telephone`, `console`, `delai`, `disjoncteur` |
| `decidee_le` | date ou null | |
| `revisable_jusquau` | date ou null | `decidee_le` + 24 heures. Revenir sur une décision ne rejoue jamais l'action |
| `relance_utilisee_le` | date ou null | La relance permise après accord (une seule, dans l'heure) |
| `notification_reportee_a` | date ou null | Heures calmes : notification reportée au matin |
| `notifiee_le` | date ou null | Première notification, base du rappel à mi-délai |
| `historique` | liste | Résultats précédents `{resultat, par, via, decidee_le}` quand on revient sur la décision |

### Commande

Ordre envoyé à un poste, lu par l'agent.

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `poste_id` | uuid | |
| `type` | enum | `couper_tout`, `retablir`, `arreter_programme`, `corriger`, `retirer_ia` |
| `parametres` | objet | Ex. `{"ia_cle": "ollama", "correction": "ollama_local_seulement"}` |
| `etat` | enum | `en_attente`, `appliquee`, `echec` |
| `creee_par` | uuid | |
| `creee_le`, `appliquee_le` | date | |
| `resultat` | texte ou null | |

### Règle

Catalogue commun du moteur de règles (rôle 4). Une organisation peut en activer ou désactiver certaines dans ses réglages.

| Champ | Type | Note |
|---|---|---|
| `cle` | texte | `secrets`, `config_hooks`, `envoi_externe`, `suppression_massive`, `commande_destructrice`, `outil_mcp_sensible`, `mode_prudent` |
| `libelle` | texte | « Envoi de données hors entreprise » |
| `verdict` | enum | `a_regarder` ou `bloque` |
| `reglable` | booléen | Apparaît dans « Toujours bloqué » |

### Réglages

Un par organisation.

| Champ | Type | Défaut |
|---|---|---|
| `qui_decide` | enum `dirigeant`, `prestataire`, `premier` | `dirigeant` |
| `delai_minutes` | 5, 15 ou 30 | 15 |
| `sans_reponse` | enum `bloquer`, `laisser_passer` | `bloquer` |
| `heures_calmes` | objet `{debut: "19:00", fin: "08:00", week_end: true}` ou null | 19 h – 8 h et week-end |
| `toujours_bloque` | liste de clés de règles | `[]` : envoi externe et suppression en masse demandent l'accord du dirigeant (alerte sur le téléphone) ; il peut les passer en « Toujours bloqué » |
| `destinataires_rapport` | liste d'uuid | Le dirigeant |
| `fuseau` | texte | `Europe/Paris` (heures calmes, jours ouvrés) |

### Alerte

Trace de chaque notification envoyée, pour limiter à une par minute et regrouper.

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `organisation_id` | uuid | |
| `type` | enum | `decision`, `connexion`, `poste_silencieux`, `aether_arrete`, `ia_inconnue`, `rafale` |
| `objet_id` | uuid | Décision, poste ou IA concernée |
| `titre`, `texte`, `conseil` | texte | Phrases de dirigeant, jamais de contenu (fichier, adresse, commande) |
| `url` | texte | Page ouverte au toucher |
| `aussi_par_email`, `urgente` | booléen | `urgente` passe la limite d'une par minute |
| `personne_id` | uuid | |
| `canal` | enum ou null | `push`, `ntfy`, `email`, `sms` ; null si aucun canal n'a marché |
| `cree_le` | date | |
| `envoyee_le` | date ou null | Null tant qu'elle est différée par la limite d'une par minute |
| `lue_le` | date ou null | |

### Rapport

| Champ | Type | Note |
|---|---|---|
| `id` | uuid | |
| `organisation_id` | uuid | |
| `semaine` | texte | `2026-S49` |
| `contenu` | objet | Chiffres et listes du rapport du lundi |
| `envoye_le` | date ou null | |

## Ce qui n'est **jamais** stocké

Engagement de la note aux salariés. Aucune table, aucun journal technique, aucune notification ne contient :

- le contenu des échanges avec une IA (prompts, réponses) ;
- le contenu des fichiers lus ou écrits par un agent (seulement leur chemin) ;
- l'historique de navigation ;
- ce que le salarié tape, son écran ;
- le chemin du transcript des sessions d'agent (`transcript_path`), retiré par les hooks avant l'envoi.

Le `resume` d'une commande shell peut contenir des noms de fichiers et de domaines : c'est la seule donnée de travail conservée, coupée à 240 caractères.

## Conservation

- Démo : remise à zéro complète à la demande (issue #30).
- Engagement affiché dans la note et les textes : 12 mois, puis effacement. Non implémenté dans la démo.
