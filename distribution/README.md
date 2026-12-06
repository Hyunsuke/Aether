# Distribuer Aether

Deux façons d'avoir Aether, qui cohabitent :

| Pour qui | Comment | Mises à jour |
|---|---|---|
| **Utiliser Aether** (salariés, testeurs, jury) | Une commande `curl` : rien à compiler | Toutes seules, à chaque fusion sur `main` |
| **Développer Aether** | Les commandes habituelles : `scripts/build-mac.sh`, `node server/index.mjs`, `open build/Aether.app` | En recompilant |

## Installer Aether sur un Mac

Dans le Terminal :

```bash
curl -fsSL https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh | bash -s -- --jeton VOTRE_JETON
```

Le jeton est affiché par la console Aether (voir plus bas « Récupérer le jeton »). Si le serveur n'est pas celui par défaut, ajoutez `--serveur https://adresse-du-serveur`.

Résultat attendu, en 30 secondes, sans mot de passe :

```
✓ Aether.app → /Applications/Aether.app
✓ Hook       → ~/.aether/bin/aether-hook
✓ Serveur    → https://aether.hyunsuke.fr (jeton accepté)
✓ Claude Code → vérifié par Aether (~/.claude/settings.json)
✓ Aether se lance à l'ouverture de session
✓ Mises à jour automatiques (toutes les 6 heures)
✓ Aether v2026.12.06-12 est installé.
```

Ensuite, plus rien à faire : toutes les 6 heures, le Mac regarde s'il y a une nouvelle version et l'installe.

| Besoin | Commande (à ajouter après `bash -s --`) |
|---|---|
| Mettre à jour tout de suite | relancer la même commande, sans `--jeton` |
| Changer de serveur | `--serveur https://… --jeton …` |
| Ne pas toucher à Claude Code | `--sans-claude` |
| Pas de mise à jour automatique | `--sans-mise-a-jour` |
| Une version précise | `--version v2026.12.06-12` |
| Tout retirer | `--desinstaller` |

Pourquoi `curl` et pas un lien de téléchargement : sans compte Apple Developer, l'application n'est pas notarisée par Apple. Téléchargée par un navigateur, macOS la bloque (« Apple n'a pas pu vérifier… ») ; téléchargée par `curl`, elle s'ouvre normalement. Avec un compte Apple Developer (99 $ par an), la release pourrait la signer et la notariser, et ce détour ne serait plus nécessaire.

## Développer : les commandes habituelles

Rien ne change :

```bash
scripts/build-mac.sh
```

```bash
node server/index.mjs
```

```bash
open build/Aether.app
```

Les deux façons partagent `~/.aether/` (configuration et hook). Ce qu'il faut savoir :

- `node server/index.mjs` réécrit `~/.aether/config.json` vers le serveur local (`http://127.0.0.1:4747`) : le Mac parle alors au serveur local. Pour revenir au serveur en ligne : relancer la commande `curl` avec `--serveur` et `--jeton`.
- `scripts/build-mac.sh` remplace le hook installé par celui qu'on vient de compiler. Il reste en place jusqu'à la prochaine release.
- Si Aether est aussi installé dans `/Applications`, deux icônes peuvent apparaître dans la barre de menus : quittez-en une.
- Sur un Mac de développement, le plus simple est de ne pas activer les mises à jour automatiques (`--sans-mise-a-jour`), ou de ne pas installer par `curl` du tout.

## Mettre le serveur en ligne sur un Mac mini (ex. aether.hyunsuke.fr)

Le serveur tourne dans Docker sur le Mac mini, sur le **port 6000**. Le tunnel Cloudflare le rend joignable en HTTPS depuis Internet sans ouvrir de port sur la box, et watchtower installe chaque nouvelle version tout seul.

### 1. Préparer le Mac mini pour qu'il reste allumé (une fois)

Dans **Réglages Système** :

1. **Énergie** : activer « Empêcher la mise en veille automatique lorsque l'écran est éteint », « Réactiver pour l'accès au réseau » et « Démarrer automatiquement après une panne de courant ».
2. **Utilisateurs et groupes** → **Ouvrir automatiquement la session en tant que** : choisir votre compte. Docker tourne dans la session : sans session ouverte après un redémarrage, le serveur ne repart pas.

### 2. Installer Docker (une fois)

1. Télécharger **Docker Desktop** pour Mac sur docker.com et l'installer (gratuit pour un usage personnel, l'enseignement et les petites entreprises).
2. Dans Docker Desktop → **Settings** → **General** : cocher **Start Docker Desktop when you sign in to your computer**.
3. Vérifier dans le Terminal :
   ```bash
   docker --version
   ```
   Résultat attendu : `Docker version …`.

### 3. Créer le tunnel Cloudflare (une fois)

Le domaine `hyunsuke.fr` doit être géré par Cloudflare.

1. Cloudflare → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → type **Cloudflared** → nom `aether`.
2. Copier le jeton du tunnel (la longue chaîne après `--token` dans la commande affichée). Ne pas lancer cette commande : Docker s'en charge.
3. Onglet **Public Hostname** → **Add a public hostname** : sous-domaine `aether`, domaine `hyunsuke.fr`, type `HTTP`, URL `aether:6000`.

### 4. Lancer le serveur (une fois)

Dans le Terminal du Mac mini :

```bash
mkdir -p ~/aether && cd ~/aether
```

```bash
curl -fsSLO https://raw.githubusercontent.com/Hyunsuke/Aether/main/distribution/compose.yml
```

```bash
echo "CLOUDFLARE_TUNNEL_TOKEN=COLLEZ-ICI-LE-JETON-DU-TUNNEL" > .env
```

```bash
docker compose up -d
```

Résultat attendu : trois conteneurs `Started` (aether, cloudflared, watchtower). Vérifier :

```bash
docker compose ps
```

Les trois doivent être `Up`, et `aether` `(healthy)` au bout de 30 secondes. Puis ouvrir `https://aether.hyunsuke.fr` depuis n'importe où : la console s'affiche.

C'est tout. Ensuite, sans rien faire :

- le Mac mini redémarre → la session s'ouvre → Docker Desktop démarre → les trois conteneurs repartent (`restart: unless-stopped`) ;
- une PR fusionnée sur `main` → nouvelle image → watchtower la prend dans les 5 minutes.

Si `docker compose up` répond `denied` en téléchargeant l'image : sur GitHub, votre profil → **Packages** → `aether-server` → **Package settings** → **Change visibility** → **Public**.

### Le port 6000 et les navigateurs

Chrome, Safari et Firefox refusent d'ouvrir une adresse en `:6000` (port réservé à X11, « ERR_UNSAFE_PORT »). Ce n'est pas gênant : on passe par `https://aether.hyunsuke.fr`, sans numéro de port. L'app Mac, le hook et `curl` utilisent `http://localhost:6000` sans problème, par exemple pour vérifier depuis le Mac mini :

```bash
curl -I http://localhost:6000
```

Résultat attendu : `HTTP/1.1 302 Found`.

### 5. Dire aux releases où est le serveur (une fois, sur GitHub)

**Settings** → **Secrets and variables** → **Actions** → onglet **Variables** → **New repository variable** : nom `AETHER_SERVEUR`, valeur `https://aether.hyunsuke.fr`. Les releases suivantes l'utiliseront par défaut : `--jeton` suffira dans la commande d'installation.

### Récupérer le jeton

Sur le Mac mini, dans `~/aether` :

```bash
docker compose exec aether cat /data/config.json
```

La console est à `https://aether.hyunsuke.fr/console?k=LE_JETON` et la page téléphone à `https://aether.hyunsuke.fr/phone?k=LE_JETON`.

### Un serveur sur un domaine : ce qui marche, ce qu'il faut savoir

L'app Mac et le hook lisent l'adresse du serveur dans `~/.aether/config.json` : `https://aether.hyunsuke.fr` y est écrit par `install.sh`, et tout passe par là. Vérifié dans la CI avec un vrai serveur.

- **HTTPS obligatoire** sur Internet : le tunnel Cloudflare le fournit. Il sert aussi à la page téléphone (alertes push).
- **Pas de Cloudflare Access (page de connexion) devant le serveur** : le hook et l'app appellent `/api/…` sans navigateur et seraient bloqués. La protection, c'est le jeton.
- **Si le serveur est en panne, le hook refuse toutes les actions des IA** sur tous les Mac (par prudence). Gardez la machine allumée ; watchtower redémarre le serveur après une mise à jour en quelques secondes.
- **Un serveur = une entreprise** : tous les Mac partagent le même jeton. Le jeton se garde comme un mot de passe.
- Les liens affichés au démarrage du serveur (`http://localhost…`, adresse Wi-Fi) et le lien des notifications ntfy restent locaux : utilisez les adresses `https://aether.hyunsuke.fr/…` ci-dessus. (À corriger dans `server/` avec une variable `AETHER_URL_PUBLIQUE`, côté Léo.)
- Le hook ignore les proxys du système : sur un réseau d'entreprise qui impose un proxy, il ne joindrait pas le serveur.

## Comment une release est faite

À chaque fusion sur `main` qui touche `mac/`, `server/`, `distribution/` ou `scripts/build-mac.sh`, `.github/workflows/release.yml` :

1. compile l'app et le hook sur un Mac de GitHub, pour les Mac Intel et Apple (`distribution/construire-mac.sh`, qui part de `scripts/build-mac.sh`) ;
2. publie l'image `ghcr.io/hyunsuke/aether-server` (amd64 et arm64) ;
3. crée la release `vAAAA.MM.JJ-N` avec `Aether-mac.zip`, `install.sh` et `SHA256SUMS`, et la marque comme la dernière.

Les Mac installés par `curl` la prennent dans les 6 heures ; le serveur, dans les 5 minutes.

Pour fabriquer l'archive sur son Mac, sans rien publier :

```bash
distribution/construire-mac.sh
```

Résultat dans `build/release/`.

## Le backend de Patrick

L'image publiée aujourd'hui est celle du serveur du MVP (`server/`). Dès que le backend (`backend/`, #10) aura un serveur qu'on peut lancer (`backend/package.json` avec un script `start`, ou `backend/src/index.ts`…), sans que personne n'ait à y penser :

- la CI affiche un avertissement « Backend prêt à publier » sur chaque PR qui touche `backend/` ;
- une issue « Publier l'image Docker du backend » est ouverte, assignée à Patrick et Henri, avec la liste des choses à faire.

La détection est dans `.github/ci/backend-pret.sh`.
