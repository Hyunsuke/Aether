# Architecture et choix techniques

Cadre : **démo non commerciale, sans compte Apple Developer, sans budget**. Chaque choix ci-dessous est gratuit et se monte sans carte bancaire.

## Les briques

| Brique | Dossier | Propriétaire | Technologie |
|---|---|---|---|
| Service en ligne | `backend/` | Patrick (règles, décisions, notifications : Henri) | Node.js 22, TypeScript, Fastify, PostgreSQL |
| Serveur factice | `mock/` | Patrick | Node.js 22 sans dépendance (`node mock/server.mjs`) |
| Console du dirigeant | `console/` | Romain | React 18, Vite, TypeScript |
| Page téléphone | `phone/` | Henri | React 18, Vite, TypeScript, PWA (notifications web) |
| Composants partagés | `ui/` | Romain | CSS (variables et classes), sans framework |
| Site public : scan, démo de la facture | `site/` | Victor | React 18, Vite, TypeScript |
| Rapport du lundi | `reports/` | Victor | Gabarit HTML → email et PDF |
| Agent Mac, hook Claude Code | `mac/` | Léo | Swift 5.9 (Swift Package Manager), macOS 13+ |
| Application de scan | `mac/Sources/AetherScan/` | Victor | Swift, réutilise `AetherCore` |
| Adaptateurs Cursor, Gemini CLI, Codex | `adapters/` | Victor | Swift, paquet qui dépend de `mac/` (produit `AetherCore`) |
| Démo jury (MVP actuel) | `server/`, `scripts/` | Léo | Gelés : ne servent qu'à la démo jury en attendant le service |

## Hébergement

Tout tourne sur le **Mac mini de l'équipe**, en Docker (`distribution/compose.yml`), derrière `https://aether.hyunsuke.fr`. Aucun compte d'hébergeur : ni Render ni Neon. Mode d'emploi : [distribution/README.md](../distribution/README.md).

| Besoin | Choix | Pourquoi | Limite à connaître |
|---|---|---|---|
| Service en ligne | Conteneur `backend` (`ghcr.io/hyunsuke/aether-backend`), publié à chaque release, mis à jour par watchtower | Migrations au démarrage, aucune étape manuelle | Le Mac mini doit rester **allumé et connecté** : sinon le service est injoignable et les hooks refusent toute action |
| Console, page téléphone, site, relais vers le service | Conteneur `web` (Caddy, port 6000) : console sur `/`, téléphone sur `/telephone/`, site sur `/demo` et `/scan`, service sur `/v1/*` | Une seule adresse pour tout | — |
| Adresse HTTPS | Tunnel Cloudflare vers le port 6000 | HTTPS sans ouvrir de port sur le réseau | Dépend du tunnel : s'il tombe, plus d'accès |
| Base de données | PostgreSQL dans Docker, sur le Mac mini | Aucune dépendance externe, aucun quota | Les données restent sur ce Mac : prévoir ce qu'on perd si le disque lâche |
| Emails | Brevo, offre gratuite (`BREVO_API_KEY`) | 300 emails par jour | Sans clé, rien ne part : les emails s'affichent dans le terminal. Ils peuvent arriver en indésirables |
| Notifications sur le téléphone | Notifications web (VAPID), voir `docs/decisions/alertes-telephone.md` | Gratuit, sans application à publier | Les clés sont créées au premier démarrage (`/data/vapid.json`, volume) ; sur iPhone, la page doit être ajoutée à l'écran d'accueil |

Le HTTPS règle aussi le problème rencontré pendant les tests du MVP : le téléphone n'atteignait pas le Mac sur certains Wi-Fi. Avec le service en ligne, le téléphone et le Mac parlent tous deux à une adresse publique.

## Qui parle à qui

```
Mac du salarié                        Service en ligne (backend/)              Navigateurs
┌───────────────────────┐   HTTPS    ┌──────────────────────────┐   HTTPS   ┌──────────────┐
│ AetherBar (agent)     │──────────▶ │ /v1/evenements           │ ◀──────── │ console/     │
│ aether-hook (Claude)  │──────────▶ │ /v1/actions (vérifier)   │           │ phone/ (PWA) │
│ adapters/ (Cursor,    │──────────▶ │ règles · décisions ·     │ ────────▶ │ site/        │
│   Gemini CLI, Codex)  │ ◀───────── │ notifications · commandes│  push     └──────────────┘
└───────────────────────┘ commandes  └──────────────────────────┘
```

- Le poste s'authentifie avec le **jeton du poste** (donné à l'enrôlement).
- La console et la page téléphone s'authentifient avec une **session de personne**.
- Le site public (scan, démo) n'a pas besoin de compte, sauf pour rattacher un scan à une inscription.

## Développer sans attendre les autres

Tout le contrat est dans `docs/api/openapi.yaml`. En attendant le vrai service, chacun utilise le serveur factice :

```bash
node mock/server.mjs
```

Il écoute sur `http://localhost:4800`, contient l'entreprise fictive « Cabinet Morel Expertise » et applique les vraies règles de `server/rules.mjs`. Détails dans `mock/README.md`.

## Conventions

- Branche de référence : `maquetteTest`. Toutes les PR la visent.
- Un commit par issue, avec « Refs #N » dans le message (la fusion dans `maquetteTest` ne ferme pas les issues automatiquement : la personne les ferme à la fusion).
- Personne ne modifie le dossier d'un autre sans PR relue par son propriétaire (`.github/CODEOWNERS`).
- Textes affichés au dirigeant : phrases de dirigeant, jamais de jargon (lexique dans `ui/LEXIQUE.md`).
- Statuts : `ok`, `a_regarder`, `bloque` (voir `docs/data-model.md`).
