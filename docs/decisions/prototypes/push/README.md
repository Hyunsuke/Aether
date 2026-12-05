# Prototype · notification web sur le téléphone

Issue #6. Décision et limites : `../../alertes-telephone.md`. **Écrit, pas encore testé sur un téléphone.**

## Sur l'ordinateur (Chrome, sans HTTPS grâce à localhost)

```bash
cd docs/decisions/prototypes/push
npm install
npm run cles
node serveur.mjs
```

Ouvrir `http://localhost:8443` dans Chrome, toucher « Recevoir les alertes », accepter. Dans un autre terminal :

```bash
node serveur.mjs --envoyer
```

Une notification « Aether : une action attend votre accord » doit apparaître.

## Sur l'iPhone (condition de fin de #6)

Il faut une adresse HTTPS : héberger ce prototype (ou la page téléphone de #21) sur le service de démo (#10), ou passer par un tunnel HTTPS temporaire. Puis, sur l'iPhone (iOS 16.4 ou plus) :

1. Ouvrir l'adresse dans Safari → Partager → « Sur l'écran d'accueil ».
2. Ouvrir Aether depuis l'icône, toucher « Recevoir les alertes », accepter.
3. Lancer `node serveur.mjs --envoyer` : l'iPhone doit afficher l'alerte, même verrouillé.

Si rien n'arrive sur un iPhone français, passer au secours : l'application ntfy (voir la décision).

Fichiers générés et à ne pas commiter : `cles-vapid.json`, `abonnes.json`, `node_modules/`.
