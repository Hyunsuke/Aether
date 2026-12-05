# backend/ · service en ligne

Propriétaire : Patrick. Sous-dossiers `src/rules/`, `src/decisions/`, `src/notifications/` : Henri.

Stack : Node.js 22.18+, TypeScript, Fastify, PostgreSQL (voir `docs/architecture.md`). Contrat : `docs/api/openapi.yaml`.
Node exécute directement les fichiers `.ts` (suppression des types) : pas d'étape de compilation, `tsc` sert seulement à vérifier les types.

## Développer

```bash
cd backend
npm install
docker compose up -d     # PostgreSQL local sur le port 5480
npm start                # applique les migrations puis écoute sur http://localhost:4900
npm test                 # une base de test neuve par fichier, supprimée à la fin
npm run typecheck
```

Variables : `DATABASE_URL` (défaut : la base docker locale), `PORT` (défaut 4900), `CONSOLE_URL` (adresse de la console, pour les liens d'installation), `NODE_ENV=production` pour les journaux.

## Ce qui existe

| Route | Accès |
|---|---|
| `GET /health` | Public (sonde de Render) |
| `GET /v1/moi` | Session : la personne et ses organisations (la sienne, plus ses clients pour un prestataire) |
| `GET /v1/organisation/accueil?organisation_id=` | Session, organisation accessible : IA à regarder, chiffres de la semaine, postes protégés, prestataire |
| `GET /v1/personnes?organisation_id=` | Session, organisation accessible |
| `POST /v1/personnes?organisation_id=` | Session, organisation accessible |
| `POST /v1/personnes/{id}/note-lue?code=` | Public, avec le code reçu par email |
| `POST /v1/postes/liens-installation?organisation_id=` | Session : code d'installation (ex. `MOREL-7K2QX9`) valable 7 jours |
| `GET /v1/postes?organisation_id=`, `PATCH /v1/postes/{id}` | Session : liste, congé, utilisateur, retrait (le retrait révoque le jeton) |
| `POST /v1/postes/{id}/commandes` | Session : couper, rétablir, arrêter un programme, corriger, retirer une IA |
| `POST /v1/postes/enrolement` | Public : échange le code contre le jeton du poste, donné une seule fois |
| `POST /v1/evenements` | Jeton du poste : lots de 100 au plus, `id` déjà reçu ignoré ; chaque lot sert de signal de vie |
| `GET /v1/postes/moi/commandes` | Jeton du poste : commandes en attente et état de « Tout couper » |

Un prestataire ne voit une organisation cliente que si une ligne `acces` le relie à elle. Les sessions sont stockées sous forme de hash SHA-256 ; elles sont créées par la connexion (#12).

Migrations : `migrations/NNN_nom.sql`, appliquées une seule fois, dans l'ordre, au démarrage (`npm run migrate` pour les lancer seules).

## Base Neon

Le projet Neon est lié par `neon.ts` (`neon init`). `neon deploy` écrit les accès dans `backend/.env.local` (ignoré par git, ne jamais le commiter) ; `npm start` et `npm run migrate` le lisent s'il existe.

- `DATABASE_URL` : connexion mutualisée (hôte `-pooler`), pour les requêtes de l'application
- `DATABASE_URL_UNPOOLED` : connexion directe, pour les migrations (le pooler ne garde pas l'état de session)

Sans `.env.local`, tout part sur le PostgreSQL docker local. `npm test` utilise toujours le docker local.

## Déployer (Render, offre gratuite)

1. **Render** : New → Web Service, depuis ce dépôt :
   - Branch : `maquetteTest` ; Root Directory : `backend`
   - Runtime : Node ; Build Command : `npm ci --omit=dev` ; Start Command : `npm start`
   - Health Check Path : `/health`
   - Variables : `DATABASE_URL` et `DATABASE_URL_UNPOOLED` (les valeurs de `.env.local`), `NODE_ENV` = `production`, `CONSOLE_URL` = adresse de la console
2. Le service s'endort après 15 minutes sans requête : ouvrir `/health` avant chaque démo (premier appel ≈ 50 s).
