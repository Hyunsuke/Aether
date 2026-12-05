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

Variables : `DATABASE_URL` (défaut : la base docker locale), `PORT` (défaut 4900), `NODE_ENV=production` pour les journaux.

## Ce qui existe

| Route | Accès |
|---|---|
| `GET /health` | Public (sonde de Render) |
| `GET /v1/moi` | Session : la personne et ses organisations (la sienne, plus ses clients pour un prestataire) |
| `GET /v1/organisation/accueil?organisation_id=` | Session, organisation accessible : IA à regarder, chiffres de la semaine, postes protégés, prestataire |
| `GET /v1/personnes?organisation_id=` | Session, organisation accessible |
| `POST /v1/personnes?organisation_id=` | Session, organisation accessible |
| `POST /v1/personnes/{id}/note-lue?code=` | Public, avec le code reçu par email |

Un prestataire ne voit une organisation cliente que si une ligne `acces` le relie à elle. Les sessions sont stockées sous forme de hash SHA-256 ; elles sont créées par la connexion (#12).

Migrations : `migrations/NNN_nom.sql`, appliquées une seule fois, dans l'ordre, au démarrage (`npm run migrate` pour les lancer seules).

## Déployer (Render + Neon, offres gratuites)

1. **Neon** : créer un projet PostgreSQL et copier la chaîne de connexion (`postgres://…?sslmode=require`).
2. **Render** : New → Web Service, depuis ce dépôt :
   - Branch : `maquetteTest` ; Root Directory : `backend`
   - Runtime : Node ; Build Command : `npm ci --omit=dev` ; Start Command : `npm start`
   - Health Check Path : `/health`
   - Variables : `DATABASE_URL` = chaîne Neon, `NODE_ENV` = `production`
3. Le service s'endort après 15 minutes sans requête : ouvrir `/health` avant chaque démo (premier appel ≈ 50 s).
