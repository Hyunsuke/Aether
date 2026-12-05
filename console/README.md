# Console Aether

Console du dirigeant et du prestataire, en React 18, Vite et TypeScript. Elle utilise directement les couleurs et composants de `ui/`.

## Démarrer avec le serveur factice

À la racine du dépôt :

```bash
node mock/server.mjs
```

Dans un second terminal :

```bash
cd console
npm ci
npm run dev
```

La console s'ouvre sur `http://localhost:5173` et appelle le mock sur `http://localhost:4800`. Pour une autre adresse de service, définir `VITE_API_URL` dans `console/.env.local`.

Accès de démonstration : `claire.morel@morel-expertise.example` ou `support@infogerance-bertin.example`, mot de passe `demo-demo-demo`. La demande « C'est moi » est acceptée automatiquement par le mock après trois secondes. Pour une inscription, le code de vérification du mock est `123456`.

## Vérifier

```bash
cd console
npm test
npm run build
```

Les tests démarrent un mock sur un port local temporaire et couvrent l'inscription, la vérification, la session, la déconnexion, l'attente de connexion du prestataire, l'accueil et les données de l'équipe.

## Limites du mock

Le mock rattache chaque nouveau compte à l'organisation fictive Morel, même si le formulaire transmet une autre entreprise. Il renvoie aussi temporairement des champs internes de compte ; la console ne conserve que les champs publics du contrat. La récupération de mot de passe n'a pas encore de route dans `docs/api/openapi.yaml` : son écran indique qu'elle est indisponible. Les sections Historique et Réglages sont des points d'entrée pour les issues #24 et #35.

L'écran Équipe lit les confirmations de la note et les installations enregistrées. Il prépare un email dans la messagerie de l'utilisateur et un code d'installation à remettre au prestataire ; il ne marque jamais un message comme envoyé ni une installation comme terminée sans réponse du service. Le mock ne transmet pas d'email, et l'URL qu'il fournit pour `/installer` ne sert pas encore de page d'installation. Les modes « Chaque personne » et « On le fait ensemble » sont des présentations sans envoi direct ni réservation, conformément à l'issue #23.
