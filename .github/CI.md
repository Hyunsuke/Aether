# CI et pre-commit

## Ce qui tourne sur GitHub

| Workflow | Quand | Ce qu'il fait |
|---|---|---|
| `ci.yml` | chaque PR, chaque push sur `main` et `maquetteTest` | Les tests et le build de chaque partie modifiée, puis le résumé « CI OK » |
| `release.yml` | chaque fusion sur `main` qui touche `mac/`, `backend/`, `console/`, `phone/`, `ui/` ou `distribution/` | Release GitHub (app Mac universelle, `install.sh`) et images Docker du service (`aether-backend`, `aether-web`) sur GHCR : voir [distribution/README.md](../distribution/README.md) |
| `codeql.yml` | PR et push sur `main` et `maquetteTest`, chaque lundi | Analyse de sécurité du JavaScript/TypeScript, du Python et des workflows (onglet Security) |
| `dependabot.yml` | chaque lundi | Une PR groupée de mises à jour des dépendances par dossier |

Détail de `ci.yml`. Chaque partie ne tourne que si ses fichiers ont changé ; un changement de la CI relance tout.

| Job | Fichiers surveillés | Vérifie |
|---|---|---|
| pre-commit | tous | Les mêmes vérifications que le hook local, sur les fichiers modifiés de la PR |
| Secrets (gitleaks) | tous | Aucun secret (clé, jeton, mot de passe) dans les commits de la PR |
| Backend | `backend/` | Les tests des règles, notifications et décisions ; dès que le service a son `package.json` : ses dépendances, ses types et ses tests contre un PostgreSQL de la CI |
| Serveur factice | `mock/` | Le serveur démarre et répond |
| Serveur du MVP | `server/` | `npm test` |
| Console | `console/`, `ui/` | `npm test` et `npm run build` ; le build est téléchargeable 7 jours |
| Page téléphone | `phone/`, `ui/`, `mock/` | Les parcours de bout en bout contre le serveur factice et `npm run build` |
| App Mac et hook | `mac/`, `scripts/build-mac.sh`, `mock/`, `distribution/install.sh` | Compilation sur un Mac de GitHub, hook qui refuse tout sans configuration, inventaire sans écran, installation complète par `install.sh` avec un code d'invitation (serveur factice), lecture de `.env` refusée, `ls` autorisé ; `Aether.app` téléchargeable 7 jours |
| Distribution | `backend/`, `console/`, `phone/`, `ui/`, `distribution/` | Les images du service se construisent ; `mac-mini.sh` lance tout ; parcours complet (`.github/ci/parcours-service.sh`) : pages, inscription, code, lien d'invitation, Mac relié, action refusée, comptes gardés après une nouvelle version |
| **CI OK** | — | Vert si tout ce qui a tourné est vert |

Pour récupérer `Aether.app` compilée par la CI : onglet **Actions** → la CI de la PR → en bas, **Artifacts** → `Aether-mac-…`.

### Rendre la CI obligatoire avant de fusionner (une fois, par l'administrateur du dépôt)

1. **Settings** → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. Nom : `Branches partagées`. **Enforcement status** : Active.
3. **Target branches** → **Add target** → **Include by pattern** : `main`, puis `maquetteTest`.
4. Cocher **Require status checks to pass** → **Add checks** → taper `CI OK` et le choisir.
5. Cocher **Require a pull request before merging**.
6. **Create**.

Seul `CI OK` est à cocher : il attend tous les autres et accepte ceux qui n'ont pas eu besoin de tourner.

## pre-commit sur son Mac

Les mêmes vérifications, avant chaque commit, sur les fichiers que l'on touche.

### Installer (une fois par clone)

```bash
brew install pre-commit
```

```bash
pre-commit install
```

Résultat attendu : `pre-commit installed at .git/hooks/pre-commit` et `pre-commit installed at .git/hooks/pre-push`.

Le premier commit prend quelques minutes : pre-commit télécharge ses outils (dont Go pour gitleaks et actionlint). Ensuite, c'est l'affaire de quelques secondes.

### Ce qui est vérifié

| Avant chaque commit | |
|---|---|
| Fichiers | Espaces en fin de ligne, fin de fichier, fins de ligne LF, conflits de fusion oubliés, YAML et JSON valides, fichiers de plus de 1 Mo, scripts exécutables |
| Sécurité | Clés privées et secrets (gitleaks) |
| Branches | Pas de commit direct sur `main` ni `maquetteTest` : on passe par une PR |
| Scripts et CI | shellcheck sur les scripts, actionlint sur les workflows |
| Code | Tests et types du backend, types de la page téléphone et de la console, tests du serveur, selon les dossiers modifiés |

| Avant chaque push | |
|---|---|
| App Mac | `swift build` si `mac/` a changé |

Quand un hook corrige un fichier tout seul (espaces, fin de fichier), le commit s'arrête : relancez `git add` puis `git commit`.

### Commandes utiles

```bash
pre-commit run                       # vérifie les fichiers en attente de commit
```

```bash
pre-commit run --files chemin/vers/fichier
```

```bash
pre-commit autoupdate                # met à jour les versions des outils
```

En cas d'urgence seulement : `git commit --no-verify` saute les hooks. La CI vérifiera quand même.

### Faux positif de gitleaks

Pour un faux secret volontaire (jeton du serveur factice…), ajouter en fin de ligne le commentaire `gitleaks:allow`.
