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

Sécurité, en production (`NODE_ENV=production`) :
- `AETHER_DEMO=1` crée les données de démo au démarrage. Sans elle, pas de démo : son mot de passe (`demo-demo-demo`) est public.
- `TRUST_PROXY=1` derrière un proxy (Caddy et le tunnel du Mac mini) : les limites d'essais (connexion, enrôlement) comptent alors par adresse du client et non du proxy. Sans proxy, ne pas la mettre.
- TLS vers Postgres partout, sauf sur cette machine (`localhost`) ou si l'URL contient `sslmode=disable` (Postgres dans un conteneur voisin).

## Ce qui existe

| Route | Accès |
|---|---|
| `GET /health` | Public (sonde de Docker et du Mac mini) |
| `POST /v1/auth/inscription` | Public : crée l'organisation et son dirigeant (mot de passe de 12 caractères ou plus), envoie le code à 6 chiffres |
| `POST /v1/auth/verification` | Public : code à 6 chiffres (15 minutes, 5 essais), ouvre la session |
| `POST /v1/auth/connexion` | Public : session directe, ou demande « C'est moi » si la personne a un téléphone abonné |
| `GET /v1/auth/connexion/{id}`, `POST …/confirmer` | Attente (public) et réponse du téléphone (session de la même personne) ; la session n'est remise qu'une fois |
| `POST /v1/auth/deconnexion` | Session : la ferme |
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

Un prestataire ne voit une organisation cliente que si une ligne `acces` le relie à elle. Les sessions sont stockées sous forme de hash SHA-256 (30 jours). Les mots de passe sont hachés avec scrypt. Hors démo : connexion Google ou Microsoft, codes de secours, mot de passe oublié.

Migrations : `migrations/NNN_nom.sql`, appliquées une seule fois, dans l'ordre, au démarrage (`npm run migrate` pour les lancer seules).

## Base Neon

Le projet Neon est lié par `neon.ts` (`neon init`). `neon deploy` écrit les accès dans `backend/.env.local` (ignoré par git, ne jamais le commiter) ; `npm start` et `npm run migrate` le lisent s'il existe.

- `DATABASE_URL` : connexion mutualisée (hôte `-pooler`), pour les requêtes de l'application
- `DATABASE_URL_UNPOOLED` : connexion directe, pour les migrations (le pooler ne garde pas l'état de session)

Sans `.env.local`, tout part sur le PostgreSQL docker local. `npm test` utilise toujours le docker local.

## Emails (Brevo)

`src/emails.ts` : `envoyerEmail({ a, sujet, texte, lien?, html? })` renvoie `true` si l'email est accepté, ne lève jamais d'erreur. Utilisé par le service, `notify()` d'Henri et le rapport de Victor. Modèles : `codeVerification`, `invitationSalarie` (lien d'installation + note d'information), `rapport` (HTML fourni par `reports/`).

Ajouter un salarié (`POST /v1/personnes`, rôle `salarie`) lui envoie l'invitation. Le lien de la note pointe sur `CONSOLE_URL/note?personne=…&code=…` : la page de la console appelle `POST /v1/personnes/{id}/note-lue?code=…`.

Sans `BREVO_API_KEY`, rien ne part : les emails sont affichés dans le terminal. Pour les vrais envois :

1. Compte Brevo gratuit (300 emails par jour) → Senders : ajouter et vérifier l'adresse d'expédition.
2. SMTP & API → API Keys : créer une clé.
3. Dans `.env.local` (et dans le `.env` du Mac mini, voir `distribution/README.md`) : `BREVO_API_KEY` et `EMAIL_EXPEDITEUR` (l'adresse vérifiée).
4. `npm run essai:emails -- votre@adresse` envoie les trois modèles. Prévenir que les premiers peuvent arriver en indésirables.

## Déployer (Mac mini)

Le service tourne en Docker sur le Mac mini, avec son PostgreSQL, derrière `https://aether.hyunsuke.fr` : image `ghcr.io/hyunsuke/aether-backend` (`distribution/backend.Dockerfile`), publiée à chaque release et installée par watchtower. Les migrations passent au démarrage. Mode d'emploi : [distribution/README.md](../distribution/README.md).

Variables posées par `distribution/compose.yml` : `DATABASE_URL`, `TRUST_PROXY=1`, `CONSOLE_URL`, `PHONE_URL`, `BREVO_API_KEY`, `EMAIL_EXPEDITEUR`, `AETHER_DEMO` (0 par défaut). Les clés des notifications push (VAPID) sont créées au premier démarrage et gardées dans `/data/vapid.json` (volume), sauf si `VAPID_PUBLIQUE` et `VAPID_PRIVEE` sont données.

Neon et Render restent possibles (`DATABASE_URL` vers Neon, `npm start`), mais l'offre gratuite de Render s'endort après 15 minutes : le premier appel prend ≈ 50 s et le hook refuse tout pendant ce temps.
