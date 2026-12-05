# Architecture et choix techniques

Cadre : **démo non commerciale, sans compte Apple Developer, sans budget**. Chaque choix ci-dessous a une offre gratuite et se monte sans carte bancaire quand c'est possible.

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

| Besoin | Choix | Pourquoi | Limite à connaître |
|---|---|---|---|
| Service en ligne en HTTPS | Render, offre gratuite (web service) | HTTPS automatique, déploiement depuis GitHub | S'endort après 15 minutes sans requête : premier appel lent (environ 50 s). **Réveiller le service avant chaque démo** |
| Base de données | Neon, offre gratuite (PostgreSQL) | Persistante, sans carte | 0,5 Go, largement suffisant |
| Console, page téléphone, site | Render, sites statiques gratuits | Même plateforme, HTTPS | — |
| Emails | Brevo, offre gratuite | 300 emails par jour, expéditeur vérifié sans nom de domaine | Les emails peuvent arriver en indésirables : prévenir avant la démo |
| Notifications sur le téléphone | Notifications web (VAPID), voir `docs/decisions/alertes-telephone.md` | Gratuit, sans application à publier | Sur iPhone : la page doit être ajoutée à l'écran d'accueil |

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
