# phone/ · page téléphone du dirigeant

Propriétaire : Henri (issue #21). React 18, Vite, TypeScript, PWA avec notifications web.
Choix du canal : `docs/decisions/alertes-telephone.md`. Composants : `ui/` (Romain).

C'est là que le dirigeant (ou le prestataire) décide en un geste. Réservée au dirigeant, aux associés et au prestataire connectés ; un salarié voit « Page réservée ». Les réglages et les ordinateurs restent sur la console.

| Écran | Contenu |
|---|---|
| Connexion | Email et mot de passe, puis « C'est moi » |
| Alerte | La question, pourquoi c'est suspect, le mot du salarié, notre conseil, la barre du délai et ce qui se passe sans réponse, **Bloquer** puis **Autoriser quand même** |
| Rien à décider | État calme, bouton « Recevoir les alertes sur ce téléphone » |
| Tout couper | Avec confirmation (« Couper tous les assistants d'IA de l'entreprise ? ») ; puis « Rétablir » |
| Dernières décisions | Résultat, et « Finalement, autoriser / bloquer » pendant 24 h (l'action n'est pas rejouée) |

Une notification touchée ouvre `/decisions/<id>` : cette décision passe en premier. La page se rafraîchit toutes les 5 secondes quand elle est visible.

## Lancer

```bash
node mock/server.mjs                 # serveur factice, port 4800 (à la racine du dépôt)
cd phone && npm install && npm run dev   # http://localhost:5174
```

Connexion de démo : `claire.morel@morel-expertise.example` / `demo-demo-demo`.
Autre service : `VITE_API_URL=https://… npm run build`.

Hébergement statique (Render) : rediriger toutes les adresses vers `index.html` (`/decisions/<id>` est une adresse de l'application).

## Tests

```bash
npm test        # parcours de bout en bout contre le serveur factice : la décision arrive sur le poste
npm run build   # types stricts, puis construction
```

## Notifications sur iPhone

iOS 16.4 ou plus récent ; la page doit être ajoutée à l'écran d'accueil et ouverte depuis l'icône ; HTTPS obligatoire. Le bouton « Recevoir les alertes » le rappelle quand il le faut. Secours : l'application ntfy.

## Alertes particulières

- `/?tout-couper` (alerte de rafale, #33) : la confirmation « Tout couper » s'ouvre d'elle-même.
- `/ias/<id>` (IA inconnue, #34) : la carte de l'IA passe en tête, avec « La retirer » et « Elle peut rester ».
  Les IA qui ont une correction (Ollama ouvert au réseau…) se règlent depuis la console.
- `/connexion/<demande_id>` (« C'est moi », #21) : quelqu'un a saisi le mot de passe de la personne sur un autre appareil.
  « C'est moi » ou « Ce n'est pas moi » appelle `POST /v1/auth/connexion/{id}/confirmer` avec la session du téléphone ;
  une demande expirée (404) affiche « Demande expirée ». Ouverte sur un téléphone sans session, la page explique
  qu'il faut l'ouvrir sur le téléphone habituel. Côté service, « C'est moi » reste coupé tant que
  `CONFIRMATION_TELEPHONE=1` n'est pas posé (voir `backend/src/comptes.ts`).
