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
| Pas de mise à jour automatique | `--sans-mise-a-jour` |
| Une version précise | `--version v2026.12.06-12` |
| Tout retirer | `--desinstaller` (le dirigeant est prévenu : « Aether arrêté ») |

Pourquoi `curl` et pas un lien de téléchargement : sans compte Apple Developer, l'application n'est pas notarisée par Apple. Téléchargée par un navigateur, macOS la bloque (« Apple n'a pas pu vérifier… ») ; téléchargée par `curl`, elle s'ouvre normalement. Avec un compte Apple Developer (99 $ par an), la release pourrait la signer et la notariser, et ce détour ne serait plus nécessaire.

### Qui peut arrêter Aether

- **Le salarié** ne peut pas suspendre Aether depuis l'app. Il peut quitter l'app ou la désinstaller (ses fichiers sont dans son dossier) : le dirigeant en est alors prévenu (poste « Aether arrêté » dans la console et sur son téléphone). L'en empêcher vraiment demande un outil de gestion des Mac (MDM).
- **La direction** suspend Aether sur un poste dans la console : **Ordinateurs** → le poste → **Suspendre Aether**. Plus rien n'est bloqué sur ce Mac jusqu'à **Réactiver Aether** ; l'app y affiche « Suspendu par le dirigeant ». Le disjoncteur (tout couper) l'emporte toujours.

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

### 3. Les e-mails (facultatif, recommandé)

Sans clé Brevo, aucun e-mail ne part (code de vérification, invitations). Pour les envoyer : créer un compte sur brevo.com, puis **SMTP & API** → **Clés API** → **Générer une clé**, et vérifier l'adresse d'expédition (**Expéditeurs**). Sur le Mac mini, dans le dossier où est `compose.yml`, créer un fichier `.env` :

```bash
BREVO_API_KEY=la-cle-brevo
EMAIL_EXPEDITEUR=aether@votre-domaine.fr
POSTGRES_PASSWORD=un-mot-de-passe-long
```

`POSTGRES_PASSWORD` se choisit **avant** le premier lancement (la base garde le premier). Ce fichier ne se met jamais dans Git, ni dans une issue ou une PR.

Sans Brevo, le code de vérification s'affiche dans le journal du service :

```bash
docker compose logs backend | grep "votre code"
```

### 4. Lancer

Dans le dossier où est `compose.yml` (le dossier `distribution/` du dépôt cloné, par exemple) :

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

### 5. Créer le compte du dirigeant

Ouvrir `https://aether.hyunsuke.fr/inscription`, remplir, entrer le code reçu par e-mail (ou lu dans le journal). Le compte créé est celui de la direction : il invite les autres depuis la console.

C'est tout. Ensuite, sans rien faire :

- le Mac mini redémarre → la session s'ouvre → Docker Desktop démarre → tout repart (`restart: unless-stopped`) ;
- une PR fusionnée sur `main` → nouvelles images → watchtower les prend dans les 5 minutes, sans perdre les comptes (la base est dans le volume `aether-base`).

Pour voir l'état : `docker compose ps` (`web` et `backend` `(healthy)`) et `docker compose logs backend`.

### Le port 6000 et les navigateurs

Chrome, Safari et Firefox refusent d'ouvrir une adresse en `:6000` (port réservé à X11, « ERR_UNSAFE_PORT ») : on passe par `https://aether.hyunsuke.fr`, sans numéro de port. `curl` utilise `http://localhost:6000` sans problème.

### Pourquoi Caddy dans `web`

La console et la page téléphone sont des fichiers (HTML, JS) ; le service est un programme Node. Caddy les sert à **une seule adresse et un seul port**, ce qu'exige un tunnel unique : il renvoie `/v1/…` au service, sert la page téléphone sous `/telephone/`, renvoie toute autre adresse vers la console (pages `/inscription`, `/installer`…), compresse, et transmet les attentes longues (le hook attend la décision du dirigeant) sans les couper. Sa configuration : `distribution/Caddyfile`. (Autre possibilité : faire servir ces fichiers par le service lui-même ; Caddy garde le service simple et ne coûte rien.)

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
