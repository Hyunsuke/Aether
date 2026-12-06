# Aether

**La sécurité de l'IA dans la PME.**

Sur les ordinateurs des salariés tournent ChatGPT, Claude, Grok, Copilot, parfois des modèles locaux comme Ollama, branchés aux fichiers, aux emails et au code de l'entreprise. Aether trouve chacune de ces IA, montre ce qu'elle fait, et l'arrête quand elle dépasse les limites.

> Présentation du projet : https://claude.ai/artifact/LqDeWGzpPUTuoADTHshZWq
>
> **Installer Aether sur un Mac**, sans rien compiler, dans le Terminal :
>
> ```bash
> curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash
> ```
>
> Puis icône Aether dans la barre de menus → **Se connecter** (ou **Créer un compte** : https://aether.hyunsuke.fr/inscription). Un salarié invité reçoit son lien par e-mail. Toujours la dernière version de `main`, mise à jour toute seule ensuite. Détails, service en ligne sur le Mac mini et options : [distribution/README.md](distribution/README.md).
>
> **Développer et tester sur son Mac : voir [TESTER.md](TESTER.md).** Code : `backend/` (le service : comptes, entreprises, postes, règles, décisions), `console/` (console web), `phone/` (page téléphone), `mac/` (application barre de menus et hook Claude Code, en Swift), `mock/` (serveur factice), `distribution/` (installation et Mac mini), `server/` (serveur du MVP, historique).

Ce document distingue deux choses :

- **Le produit final**, c'est-à-dire ce qu'Aether doit devenir.
- **Le MVP**, c'est-à-dire ce que nous construisons maintenant pour le démontrer.

---

## 1. Le problème

Une PME de 30 personnes utilise aujourd'hui de nombreux outils d'IA, souvent sans que le dirigeant le sache :

- **Des accès trop larges** : une IA connectée peut lire toutes les boîtes mail d'une équipe.
- **Des agents qui agissent** : ils ouvrent des fichiers, lancent des commandes, envoient des données au nom du salarié.
- **L'injection de prompt** : un email ou un document piégé donne des ordres cachés à l'agent qui le lit.
- **Des IA invisibles** : un modèle local ou un script maison n'apparaît dans aucune console d'administration.

Les solutions de sécurité pour PME (Guardz, par exemple) protègent les humains et les appareils, pas les agents IA. Les solutions qui sécurisent les agents existent, mais elles visent les grandes entreprises et leurs équipes sécurité, ou se limitent aux postes des développeurs.

## 2. Le principe

**Une IA seule ne fait rien de dangereux. Ce sont ses actions qui comptent.**

Un modèle (GPT, Claude, Grok, Llama dans Ollama) produit du texte. Le risque vient de l'agent ou de l'application qui agit avec : lire un fichier, ouvrir un site, envoyer des données, lancer une commande.

Aether ne cherche donc pas à deviner ce que l'IA va faire. Il **se place sur le chemin de l'action**, la vérifie au moment où elle passe, puis l'autorise, la met en pause ou la bloque. C'est ce qui permet de fonctionner avec n'importe quelle IA, y compris celles qui n'existent pas encore.

Conséquence directe : **Aether ne peut bloquer que là où il est sur le chemin.** Ailleurs, il peut seulement détecter et couper l'accès après coup. Cette limite est assumée dans tout le projet.

---

## 3. Le produit final

### 3.1 Trois couches

| Couche | Composant | Ce qu'il voit | Ce qu'il peut faire |
|---|---|---|---|
| **1. L'ordinateur** (le cœur) | Application PC / Mac | Toutes les IA du poste, y compris locales | Pause et blocage en direct, disjoncteur |
| **2. Les comptes** | Connexion Google Workspace / Microsoft 365 | Les IA autorisées sur les comptes de l'entreprise | Inventaire et révocation |
| **3. Le cloud** | Connecteurs Aether (serveurs MCP) | Les actions des IA sur Gmail, Drive, outils métier | Pause et blocage de serveur à serveur |

L'ordinateur est le cœur du produit : c'est le seul endroit qui fonctionne avec n'importe quelle IA, et le seul où le blocage en direct est possible. Les comptes couvrent ce qui se passe hors du poste, par exemple ChatGPT qui lit Gmail depuis les serveurs d'OpenAI. Les connecteurs Aether, plus tard, permettront de bloquer aussi ces actions-là.

L'administrateur connecte **l'entreprise une seule fois**, sans relier chaque compte un par un. L'application sur le poste repère les comptes personnels qui échappent à cette vue.

### 3.2 Fonctionnalités

1. **Découvrir** toutes les IA d'un poste, à partir de six indices croisés :
   - les applications installées (ChatGPT, Claude, LM Studio…) ;
   - les programmes en cours (dont `ollama`, ou un agent lancé depuis le terminal) ;
   - les connexions réseau vers les fournisseurs d'IA (OpenAI, Anthropic, xAI, Mistral…) ;
   - les modèles présents sur le disque (Llama, Mistral, Qwen dans Ollama…) ;
   - les configurations d'agents (serveurs MCP de Claude, Cursor, VS Code) ;
   - les extensions d'IA du navigateur (**jamais l'historique**).
2. **Évaluer** chaque IA avec un niveau de risque expliqué simplement, par exemple : « Ollama accepte des connexions de tout le réseau, sans mot de passe. »
3. **Encadrer** avec des règles prêtes à l'emploi, par exemple « Banque et dossiers RH : validation obligatoire » ou « Envoi de données hors entreprise : pause ».
4. **Tracer** ce que chaque IA a fait, et au nom de qui.
5. **Couper** : un disjoncteur qui arrête tous les agents d'un poste en un clic.

### 3.3 Utilisation au quotidien

- **Le dirigeant**, le premier jour, en 10 minutes : il crée son compte, connecte Google ou Microsoft, choisit des règles toutes prêtes et envoie le lien d'installation à l'équipe.
- **Le salarié**, le premier jour, en 2 minutes : il installe Aether comme il installerait Dropbox. Une icône apparaît dans la barre de menus et liste les IA du poste.
- **Ensuite, presque rien** : une alerte de temps en temps sur le téléphone (« Bloquer ? »), un rapport chaque lundi, une console web pour tout revoir.

### 3.4 Engagements de confiance

Un logiciel installé sur les postes touche au droit du travail. Aether **surveille les agents, pas les personnes** :

- pas de contenu des prompts : seules les actions des agents sont enregistrées ;
- pas d'historique de navigation ;
- pas de note ni de classement des salariés ;
- salariés et CSE informés, données minimisées, conformité RGPD (à faire valider par un juriste).

---

## 4. Le MVP

### 4.1 Objectif

Prouver en une démo de quelques minutes deux choses :

1. **Aether trouve des IA dont personne ne soupçonnait la présence** sur un ordinateur.
2. **Aether peut mettre en pause une action dangereuse d'un agent**, et la faire valider depuis un téléphone.

La règle : **la démo ne montre rien que le prototype ne fasse vraiment.**

### 4.2 Périmètre

| Inclus dans le MVP | Détail |
|---|---|
| **Application Mac (barre de menus)** | Liste les IA du poste à partir des indices 1, 2, 4, 5 et 6, sans autorisation système spéciale |
| **Carte des échanges** | Quel programme joint les serveurs de quel fournisseur d'IA (indice 3, voir les limites) |
| **Pause action par action pour Claude Code** | Via le hook `PreToolUse` de Claude Code, qui s'exécute avant chaque action de l'agent et peut la refuser |
| **Alerte sur le téléphone** | Notification « Bloquer / Autoriser » quand une action est mise en pause |
| **Console web minimale** | Inventaire des IA trouvées, historique des actions et des décisions |
| **Coupure simple** | Arrêter un programme d'IA depuis l'application |

### 4.3 Hors périmètre du MVP

| Exclu | Pourquoi | Prévu en |
|---|---|---|
| Pause pour **tous** les agents | Demande les autorisations système d'Apple (Endpoint Security, Network Extension) | V2 |
| Windows | Une plateforme à la fois | V2 |
| Connexion Google Workspace / Microsoft 365 | Utile, mais pas nécessaire pour prouver la valeur | V2 |
| Connecteurs Aether (MCP) | Validation Google et audit de sécurité annuel pour Gmail et Drive | V3 |
| Extension navigateur, outils métier (banque, compta, CRM) | Après validation du cœur du produit | V3 |
| Application mobile native | Une notification suffit pour le MVP | V3 |

### 4.4 Le scénario de démo

1. Ouvrir l'application Aether sur le Mac : elle liste les IA présentes (applications, modèles Ollama, configurations MCP, programmes inconnus).
2. Montrer à quels fournisseurs d'IA chaque programme se connecte.
3. Brancher Aether sur Claude Code (hook `PreToolUse`).
4. Demander à Claude Code de traiter une **facture PDF piégée**, qui contient des instructions cachées.
5. Claude Code tente d'envoyer le dossier `Clients` vers un site inconnu.
6. L'action est retenue, le téléphone reçoit « Bloquer ? », on refuse.
7. La console web affiche l'historique.

### 4.5 Limites à annoncer

- **Le blocage action par action ne couvre que les agents qui offrent un point de contrôle**, comme les hooks de Claude Code. Pour les autres, le MVP détecte et peut couper le programme, mais pas une action précise.
- **Les connexions réseau** : le Mac voit surtout des adresses IP, pas toujours un nom comme `api.openai.com`. Il faudra relier les adresses aux noms grâce aux requêtes DNS. **À tester en premier.**
- **Le délai de validation** : un hook a un temps d'attente limité. Il faut vérifier qu'une validation depuis le téléphone tient dans ce délai, et définir le comportement par défaut si personne ne répond (bloquer).
- **Le contenu chiffré** des échanges avec les IA n'est pas lu, et ne le sera pas.

### 4.6 Critères de réussite

- La démo complète tourne de bout en bout sur un Mac, sans trucage.
- Sur un poste de test, Aether trouve au moins une IA que son utilisateur avait oubliée.
- Auprès de 10 dirigeants de PME, à la question « Combien d'IA tournent sur les ordinateurs de votre entreprise ? », la réponse réelle surprend.

---

## 5. MVP et produit final, côte à côte

| | MVP | Produit final |
|---|---|---|
| Plateformes | Mac | Mac, Windows |
| Découverte des IA | Poste (5 indices + réseau, à fiabiliser) | Poste + comptes de l'entreprise |
| Blocage en direct | Claude Code (hooks) | Tous les agents du poste, plus le cloud via les connecteurs |
| Alertes | Notification sur le téléphone | Notifications, rapport hebdomadaire, application mobile |
| Règles | Quelques règles codées en dur | Modèles de règles par métier, réglables par le dirigeant |
| Console | Inventaire et historique | Plusieurs postes, plusieurs équipes, révocation des accès |
| Cible | Démo devant un jury | PME de 10 à 150 salariés, vente directe |

---

## 6. Architecture technique du MVP (proposition)

```
┌─────────────────────────┐        ┌──────────────────────────┐
│  Mac du salarié         │        │  Serveur Aether          │
│                         │        │                          │
│  Application Aether     │ ─────► │  API : inventaire,       │
│  (barre de menus)       │        │  actions, décisions      │
│   · découverte des IA   │ ◄───── │  Règles                  │
│   · carte des échanges  │        │  Journal                 │
│                         │        │                          │
│  Claude Code            │        └─────┬──────────────┬─────┘
│   └─ hook PreToolUse ───┼──────────────┘              │
│      (attend la         │                             │
│       décision)         │              ┌──────────────┴─────┐
└─────────────────────────┘              │ Console web        │
                                         │ Notification       │
                                         │ sur le téléphone   │
                                         └────────────────────┘
```

Déroulé d'une pause :

1. Claude Code s'apprête à exécuter une action et appelle le hook `PreToolUse`.
2. Le hook envoie l'action au serveur Aether et attend.
3. Le serveur applique les règles. Si l'action est sensible, il envoie une notification au téléphone.
4. La décision (bloquer ou autoriser) revient au hook, qui l'applique. Sans réponse dans le délai, l'action est bloquée.
5. Tout est inscrit au journal.

Pistes de technologies, à confirmer :

- **Application Mac** : Swift (SwiftUI pour la barre de menus) ; découverte par lecture des dossiers d'applications, de la liste des processus, des fichiers de configuration MCP et du dossier des modèles Ollama.
- **Hook Claude Code** : petit script ou binaire appelé par Claude Code, qui parle au serveur.
- **Serveur** : TypeScript ou Python, base Postgres.
- **Console web** : Next.js.
- **Notifications** : notifications web (PWA) ou service de push simple.

---

## 7. Feuille de route

| Version | Contenu |
|---|---|
| **V1 – MVP** | Application Mac (découverte), pause via les hooks de Claude Code, alertes téléphone, console web |
| **V2 – Tous les agents** | Pause universelle avec les autorisations d'Apple, Windows, connexion Google / Microsoft |
| **V3 – Le cloud** | Connecteurs Aether, extension navigateur, outils métier, application mobile |

## 8. Risques et questions ouvertes

- **Concurrence** : Microsoft Defender détecte déjà, en préversion, les agents IA locaux ; Google propose des contrôles pour ses propres connecteurs ; plusieurs startups protègent les postes des développeurs. Notre place : toutes les IA, tous les salariés (pas seulement les développeurs), un produit simple pour la PME.
- **Installation sur les postes** : c'est un frein réel en PME. L'installation doit prendre 2 minutes et pouvoir se faire à distance.
- **Performance** : une application lente ou en conflit avec l'antivirus sera désinstallée.
- **Fatigue des alertes** : les règles doivent être bien réglées, pour éviter 30 validations par jour.
- **Juridique** : surveillance des salariés, RGPD, information du CSE, à valider avec un juriste.
- **Chiffres du marché** : les statistiques citées dans la présentation (Reco, Cloud Security Alliance) restent à vérifier avant diffusion.
