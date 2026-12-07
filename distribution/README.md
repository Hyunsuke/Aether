# Distribuer Aether

Deux façons d'avoir Aether, qui cohabitent :

| Pour qui | Comment | Mises à jour |
|---|---|---|
| **Utiliser Aether** (dirigeants, salariés, testeurs, jury) | Une commande `curl`, puis on se connecte : rien à compiler, aucune adresse à taper | Toutes seules, à chaque fusion sur `main` |
| **Développer Aether** | `scripts/build-mac.sh`, `node mock/server.mjs` (ou `backend/`), `open build/Aether.app` | En recompilant |

## Installer Aether sur un Mac

Dans le Terminal :

```bash
curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash
```

Résultat attendu, en 30 secondes, sans mot de passe :

```
✓ Aether.app → /Applications/Aether.app
✓ Hook       → ~/.aether/bin/aether-hook
✓ Service    → https://aether.hyunsuke.fr
✓ Aether se lance à l'ouverture de session
✓ Mises à jour automatiques (toutes les 6 heures)
✓ Aether v2026.12.06-12 est installé.
```

Puis on relie le Mac à son entreprise, au choix :

- **Le dirigeant** (ou l'associé, le prestataire) : icône Aether dans la barre de menus → e-mail et mot de passe → **Se connecter**. Pas encore de compte : **Créer un compte** ouvre `https://aether.hyunsuke.fr/inscription`.
- **Un salarié** : il reçoit un e-mail d'invitation (console → Équipe → ajouter quelqu'un). Le lien ouvre une page avec un bouton **Ouvrir Aether** (Mac déjà installé) et la commande d'installation avec son code, à copier-coller :

  ```bash
  curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash -s -- --code LE-CODE
  ```

  Le code s'entre aussi dans le menu Aether (**Rejoindre**).

Dès que le Mac est relié, Claude Code passe par Aether. Toutes les 6 heures, le Mac regarde s'il y a une nouvelle version et l'installe.

| Besoin | Commande (à ajouter après `bash -s --`) |
|---|---|
| Mettre à jour tout de suite | relancer la même commande |
| Relier avec un code d'invitation | `--code LE-CODE` |
| Un autre service que celui par défaut | `--serveur https://…` |
| Ne pas toucher à Claude Code | `--sans-claude` |
| Brancher aussi Cursor (Grok Build) et Codex dans un dossier de travail | `--dossier ~/Projets/client` (à répéter par dossier ; avec `--code`, puis `/hooks` dans Codex pour approuver) |
| Pas de mise à jour automatique | `--sans-mise-a-jour` |
| Une version précise | `--version v2026.12.06-12` |
| Tout retirer | `--desinstaller` (le dirigeant est prévenu : « Aether arrêté ») |

**Sans Terminal** : la page d'invitation et la console proposent aussi de télécharger l'app (`Aether.zip` de la release, le hook est dedans). On la glisse dans Applications, on l'autorise une fois (**Réglages Système → Confidentialité et sécurité → Ouvrir quand même**), puis **Relier ce Mac** (lien `aether://rejoindre?code=…`) ou le code dans le menu. Au premier lancement, l'app fait ce que fait `install.sh` : hook, Claude Code dès que le Mac est relié, démarrage à l'ouverture de session, mises à jour. Lancée depuis Téléchargements, elle demande d'être glissée dans Applications.

Pourquoi `curl` reste le plus simple : sans compte Apple Developer, l'application n'est pas notarisée par Apple. Téléchargée par un navigateur, macOS la bloque (« Apple n'a pas pu vérifier… ») ; téléchargée par `curl`, elle s'ouvre normalement. Avec un compte Apple Developer (99 $ par an), la release pourrait la signer et la notariser, et ce détour ne serait plus nécessaire.

### Qui peut arrêter Aether

- **Le salarié** ne peut pas suspendre Aether depuis l'app. Il peut quitter l'app ou la désinstaller (ses fichiers sont dans son dossier) : le dirigeant en est alors prévenu (poste « Aether arrêté » dans la console et sur son téléphone). L'en empêcher vraiment demande un outil de gestion des Mac (MDM).
- **La direction** suspend Aether sur un poste dans la console : **Ordinateurs** → le poste → **Suspendre Aether**. Plus rien n'est bloqué sur ce Mac jusqu'à **Réactiver Aether** ; l'app y affiche « Suspendu par le dirigeant ». Le disjoncteur (tout couper) l'emporte toujours.
- **Pour de bon**, la direction retire la personne de l'équipe (**Équipe** → **Les personnes de l'équipe** → **Retirer de l'équipe**) ou seulement son Mac (**Ordinateurs** → **Retirer ce Mac**). Aether lâche alors ce Mac en quelques secondes : l'app retire son hook de Claude Code, qui refonctionne comme avant Aether, et affiche « Ce Mac ne fait plus partie de l'entreprise ». Même si l'app est fermée, le hook laisse tout passer (le service lui répond 410). Pour le suivre à nouveau : se reconnecter dans le menu Aether ; le Mac reprend sa ligne dans **Ordinateurs**.

### Un Mac = un ordinateur dans la console

Le Mac envoie à la connexion une empreinte de son identifiant matériel (jamais l'identifiant lui-même). Se déconnecter puis se reconnecter, ou relancer l'installation, réutilise la même ligne dans **Ordinateurs** au lieu d'en créer une nouvelle.

## Développer : les commandes habituelles

```bash
scripts/build-mac.sh
```

```bash
node mock/server.mjs
```

Le serveur factice parle le même contrat que le service (`docs/api/openapi.yaml`) : compte de démonstration `claire.morel@morel-expertise.example` / `demo-demo-demo`, code d'invitation `MOREL-DEMO`. Pour y relier l'app :

```bash
AETHER_SERVEUR=http://localhost:4800 build/Aether.app/Contents/MacOS/AetherBar
```

Ce qu'il faut savoir :

- L'adresse du service est gardée dans `~/.aether/config.json` dès que le Mac est relié. **Délier** (menu Aether) la retire, avec le jeton du poste.
- Réseau coupé ou service en panne : les événements du Mac (arrêt d'Aether, résultat d'une commande de la console…) attendent dans `~/.aether/file-attente.json` et partent avec le prochain envoi réussi. Le service ignore un événement déjà reçu, donc un renvoi ne fait pas de doublon. Seuls le dernier signal de vie et le dernier inventaire sont gardés ; au-delà de 500 événements, les plus anciens sont oubliés.
- `scripts/build-mac.sh` remplace le hook installé par celui qu'on vient de compiler. Il reste en place jusqu'à la prochaine release.
- Si Aether est aussi installé dans `/Applications`, deux icônes peuvent apparaître dans la barre de menus : quittez-en une.
- Sur un Mac de développement, le plus simple est de ne pas activer les mises à jour automatiques (`--sans-mise-a-jour`), ou de ne pas installer par `curl` du tout.
- Le serveur du MVP (`server/`) ne parle pas ce contrat : l'app ne s'y relie plus.

## Mettre le service en ligne sur un Mac mini (ex. aether.hyunsuke.fr)

Tout tourne dans Docker sur le Mac mini, derrière le **port 6000** :

| Conteneur | Rôle |
|---|---|
| `web` | La console (`/`), la page téléphone (`/telephone/`), et le relais vers le service (`/v1/…`), sur le port 6000 |
| `backend` | Le service : comptes, entreprises, postes, décisions |
| `postgres` | La base de données (comptes, mots de passe chiffrés, sessions…), dans un volume Docker |
| `watchtower` | Installe chaque nouvelle version d'Aether dans les 5 minutes |

Le tunnel du Mac mini envoie `https://aether.hyunsuke.fr` vers `http://localhost:6000` : il est déjà en place et rien n'y touche. Une seule adresse pour tout : le site, le téléphone et le service.

### 1. Installer Docker Desktop (une fois)

Le télécharger sur docker.com, l'installer, l'ouvrir une fois et accepter les conditions. Gratuit pour un usage personnel, l'enseignement et les petites entreprises.

### 2. Ouverture de session automatique (une fois)

**Réglages Système** → **Utilisateurs et groupes** → **Ouvrir automatiquement la session en tant que** → votre compte. Sans cela, après un redémarrage ou une coupure de courant, Docker attend que quelqu'un ouvre la session. (Indisponible si FileVault est activé : le désactiver dans **Confidentialité et sécurité**, ou accepter d'ouvrir la session à la main après une coupure.)

### 3. Le fichier `.env` (réglages et secrets)

Sur le Mac mini, dans le dossier `distribution/` du dépôt :

```bash
cp .env.example .env
```

```bash
sed -i '' "s/^POSTGRES_PASSWORD=$/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
```

La deuxième commande remplit le mot de passe de la base avec un mot de passe aléatoire (personne n'a à le connaître). À faire **avant** le premier lancement : la base garde le premier mot de passe. Vérifier :

```bash
grep POSTGRES_PASSWORD .env
```

Résultat attendu : `POSTGRES_PASSWORD=` suivi de 48 caractères.

Sans les lignes Brevo, tout marche, mais aucun e-mail ne part : le code de vérification se lit dans le journal (`docker compose logs backend | grep "votre code"`) et les invitations ne sont pas envoyées. Pour les e-mails, la suite.

### 4. Les e-mails (Brevo, gratuit jusqu'à 300 e-mails par jour)

Brevo est le service qui envoie les e-mails d'Aether (code de vérification, invitations des salariés). Il faut deux choses : une **clé API** et une **adresse d'expédition vérifiée**.

1. Créer un compte sur https://www.brevo.com (bouton **S'inscrire gratuitement**). Brevo pose des questions sur l'entreprise : répondre simplement, l'offre gratuite suffit.
2. **L'adresse d'expédition.** Le mieux est une adresse de votre domaine, par exemple `aether@hyunsuke.fr` : les e-mails venant de Gmail ou Yahoo via Brevo finissent souvent en indésirables.
   - Menu en haut à droite (nom du compte) → **Expéditeurs, domaines et IP dédiées** (*Senders, Domains & Dedicated IPs*) → onglet **Domaines** → **Ajouter un domaine** → `hyunsuke.fr`.
   - Brevo affiche 3 ou 4 enregistrements DNS (TXT et CNAME). Les ajouter dans Cloudflare (**DNS** → **Records** → **Add record**, en mode « DNS only », nuage gris), puis revenir sur Brevo → **Vérifier**. Cela peut prendre quelques minutes.
   - Onglet **Expéditeurs** → **Ajouter un expéditeur** : nom `Aether`, adresse `aether@hyunsuke.fr`.
   - Sans domaine : ajouter seulement un expéditeur avec une adresse à vous ; Brevo envoie un e-mail de confirmation à cette adresse, cliquer le lien.
3. **La clé API** : menu du compte → **SMTP et API** → onglet **Clés API** → **Générer une nouvelle clé API** → nom `aether-mac-mini` → **Générer**. Copier la clé tout de suite (elle commence par `xkeysib-`, Brevo ne la remontre plus). Ce n'est pas la « clé SMTP » (`xsmtpsib-`) de l'autre onglet.
4. Dans `.env` sur le Mac mini (`open -e .env` l'ouvre dans TextEdit) :

   ```
   BREVO_API_KEY=xkeysib-…la clé…
   EMAIL_EXPEDITEUR=aether@hyunsuke.fr
   ```

5. Relancer pour que le service lise le fichier :

   ```bash
   docker compose up -d
   ```

Vérifier : créer un compte sur `https://aether.hyunsuke.fr/inscription` avec votre adresse ; le code doit arriver dans la minute (regarder aussi les indésirables). S'il n'arrive pas :

```bash
docker compose logs backend | grep -i brevo
```

- `401 … unrecognised IP address` : Brevo bloque les adresses IP inconnues. Menu du compte → **Sécurité** → **IP autorisées** : ajouter celle qui est indiquée, ou désactiver le blocage.
- `400 … sender is not valid` : l'adresse `EMAIL_EXPEDITEUR` n'est pas (encore) vérifiée dans Brevo.
- `401 … Key not found` : la clé est mal copiée.

La clé ne va que dans `.env` : jamais dans Git, une issue, une PR ou un message.

### 5. Lancer

Dans le dossier `distribution/` du dépôt cloné :

```bash
git pull
```

```bash
docker compose up -d --remove-orphans
```

Résultat attendu : quatre lignes `Started` (ou `Running`). `--remove-orphans` retire les conteneurs d'avant (serveur du MVP). Vérifier :

```bash
curl http://localhost:6000/health
```

Résultat attendu : `{"ok":true}`.

Ou, en une commande qui règle aussi la veille et le démarrage de Docker (elle travaille dans `~/aether`) :

```bash
curl -fsSL https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/mac-mini.sh | bash
```

### 6. Créer le compte du dirigeant

Ouvrir `https://aether.hyunsuke.fr/inscription`, remplir, entrer le code reçu par e-mail (ou lu dans le journal). Le compte créé est celui de la direction : il invite les autres depuis la console.

C'est tout. Ensuite, sans rien faire :

- le Mac mini redémarre → la session s'ouvre → Docker Desktop démarre → tout repart (`restart: unless-stopped`) ;
- une PR fusionnée sur `main` → nouvelles images → watchtower les prend dans les 5 minutes, sans perdre les comptes (la base est dans le volume `aether-base`).

Pour voir l'état : `docker compose ps` (`web` et `backend` `(healthy)`) et `docker compose logs backend`.

### Le port 6000 et les navigateurs

Chrome, Safari et Firefox refusent d'ouvrir une adresse en `:6000` (port réservé à X11, « ERR_UNSAFE_PORT ») : on passe par `https://aether.hyunsuke.fr`, sans numéro de port. `curl` utilise `http://localhost:6000` sans problème.

### Pourquoi Caddy dans `web` (et pas seulement le tunnel)

Le tunnel **transporte** : il amène ce qui arrive sur `https://aether.hyunsuke.fr` jusqu'à `http://localhost:6000`. Il ne fabrique aucune page. Derrière le port 6000, il faut donc un programme qui **réponde**, et il y a trois choses différentes à servir :

- la console (des fichiers HTML et JavaScript) ;
- la page téléphone (d'autres fichiers, sous `/telephone/`) ;
- le service (un programme Node, sur son port 4900 à l'intérieur de Docker).

Caddy est ce programme : il sert les fichiers, envoie `/v1/…` au service, renvoie les adresses comme `/inscription` ou `/installer` vers la console, et laisse passer sans les couper les longues attentes du hook (quand il attend la décision du dirigeant). Sa configuration : `distribution/Caddyfile`.

Sans Caddy, il faudrait soit que le service serve lui-même les fichiers, soit plusieurs règles dans la configuration du tunnel plus un autre serveur de fichiers. Les deux marchent ; Caddy garde tout dans Docker, mis à jour par watchtower, et le tunnel reste une seule ligne : `aether.hyunsuke.fr → localhost:6000`.

### Les notifications push n'arrivent pas (l'e-mail arrive à la place)

L'e-mail « une action attend votre accord » part quand aucune notification push n'a abouti. Pour savoir pourquoi, sur le Mac mini, dans le dossier `distribution` :

1. Faire un nouvel essai (une action retenue), puis lire la réponse d'Apple ou de Google :

   ```bash
   docker compose logs backend | grep "\[push\]"
   ```

   Résultat attendu : une ligne `[push] refusé par web.push.apple.com : HTTP 403 {"reason":"BadJwtToken"} (sujet VAPID : …)` par exemple. Aucune ligne : l'envoi n'a même pas été tenté (pas d'appareil enregistré, voir 3).
2. Voir le sujet VAPID utilisé : c'est la fin de cette ligne. Par défaut, c'est l'adresse publique du service (`https://aether.hyunsuke.fr`). Pour un autre, ajouter dans `.env` une ligne `VAPID_SUJET=mailto:aether@hyunsuke.fr`, puis `docker compose up -d`.
3. Voir les appareils enregistrés pour un compte :

   ```bash
   docker compose exec postgres psql -U aether -d aether -c "SELECT email, jsonb_array_length(coalesce(appareils_notification, '[]'::jsonb)) AS appareils FROM personnes WHERE email = 'vous@exemple.fr'"
   ```

   Résultat attendu : `appareils` vaut 1 ou plus. 0 : sur l'iPhone, rouvrir la page téléphone depuis l'écran d'accueil et réactiver les alertes.

### Où les releases cherchent le service

La variable du dépôt `AETHER_SERVEUR` (**Settings** → **Secrets and variables** → **Actions** → **Variables**) vaut `https://aether.hyunsuke.fr` : c'est le service par défaut d'`install.sh` et de l'app Mac. Personne n'a d'adresse à taper. Pour un autre domaine, changer cette variable.

### À savoir

- **HTTPS obligatoire** sur Internet : le tunnel le fournit. Il sert aussi aux alertes push de la page téléphone.
- **Pas de Cloudflare Access (page de connexion) devant le service** : le hook et l'app appellent `/v1/…` sans navigateur et seraient bloqués. La protection, ce sont les comptes et le jeton de chaque Mac.
- **Si le service est en panne, le hook refuse toutes les actions des IA** sur tous les Mac (par prudence). Gardez le Mac mini allumé ; une mise à jour ne coupe que quelques secondes.
- **Plusieurs entreprises** sur le même service : chacune a ses comptes, ses postes, ses règles.
- Sauvegarde de la base : `docker compose exec postgres pg_dump -U aether aether > sauvegarde.sql`.

## Comment une release est faite

À chaque fusion sur `main` qui touche `mac/`, `backend/`, `console/`, `phone/`, `ui/`, `distribution/` ou `scripts/build-mac.sh`, `.github/workflows/release.yml` :

1. compile l'app et le hook sur un Mac de GitHub, pour les Mac Intel et Apple (`distribution/construire-mac.sh`, qui part de `scripts/build-mac.sh`) ;
2. publie les images `ghcr.io/hyunsuke/aether-backend` et `ghcr.io/hyunsuke/aether-web` (amd64 et arm64) ;
3. crée la release `vAAAA.MM.JJ-N` avec `Aether-mac.zip`, `install.sh` et `SHA256SUMS`, et la marque comme la dernière.

Les Mac installés par `curl` la prennent dans les 6 heures ; le Mac mini, dans les 5 minutes.

Pour fabriquer l'archive sur son Mac, sans rien publier :

```bash
distribution/construire-mac.sh
```

Résultat dans `build/release/`.

Pour essayer tout le service sur son Mac (les images construites localement) puis le parcours complet, comme la CI :

```bash
docker build -f distribution/backend.Dockerfile -t aether-backend:ci backend
docker build -f distribution/web.Dockerfile -t aether-web:ci .
cd distribution && AETHER_IMAGE_BACKEND=aether-backend:ci AETHER_IMAGE_WEB=aether-web:ci docker compose up -d
../.github/ci/parcours-service.sh http://127.0.0.1:6000 .
```
