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

## Mettre le serveur en ligne (ex. aether.hyunsuke.fr)

Le serveur tourne dans Docker sur une machine à vous (un mini-PC, un Raspberry Pi, un VPS…). Le tunnel Cloudflare le rend joignable en HTTPS sans ouvrir de port, et watchtower installe chaque nouvelle version.

1. Sur Cloudflare (le domaine `hyunsuke.fr` doit y être) : **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → type **Cloudflared** → nom `aether`. Copiez le jeton du tunnel (la longue chaîne après `--token`).
2. Toujours dans le tunnel, onglet **Public Hostname** → **Add a public hostname** : sous-domaine `aether`, domaine `hyunsuke.fr`, service `HTTP`, URL `aether:4747`.
3. Sur la machine, dans le dossier du dépôt :
   ```bash
   CLOUDFLARE_TUNNEL_TOKEN=le-jeton-copié docker compose -f distribution/compose.yml up -d
   ```
4. Vérifiez : `https://aether.hyunsuke.fr` doit afficher la console (elle demande le jeton).
5. Sur GitHub, une fois : **Settings** → **Secrets and variables** → **Actions** → onglet **Variables** → **New repository variable** : nom `AETHER_SERVEUR`, valeur `https://aether.hyunsuke.fr`. Les prochaines releases l'utiliseront par défaut : `--jeton` suffira.
6. Si `docker compose` ne peut pas télécharger l'image (`denied`) : sur GitHub, votre profil → **Packages** → `aether-server` → **Package settings** → **Change visibility** → **Public**.

### Récupérer le jeton

```bash
docker compose -f distribution/compose.yml exec aether cat /data/config.json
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
