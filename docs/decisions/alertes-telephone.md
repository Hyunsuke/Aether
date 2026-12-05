# Comment l'alerte arrive sur le téléphone du dirigeant

Issue #6 · 5 décembre 2026 · base de la page téléphone et des notifications (Henri : #11, #21 ; Patrick : « C'est moi », #12).

## Décision

1. **Canal principal : notifications web de la page téléphone installée sur l'écran d'accueil (PWA).** Gratuit, sans application à publier, sans compte Apple Developer.
2. **Secours pour la démo : l'application ntfy**, gratuite sur l'App Store et Google Play, sans compte. Déjà branchée dans le MVP (`AETHER_NTFY_TOPIC`). Elle sert si les notifications web ne marchent pas sur l'iPhone de la démo.
3. **Rappel et trace : email** (Brevo, voir `docs/architecture.md`).
4. **Écartés** : application mobile native (demande un compte Apple Developer), SMS (payant).

## Ce qu'il faut savoir sur l'iPhone

| Condition | Conséquence pour la démo |
|---|---|
| iOS 16.4 ou plus récent | Vérifier la version de l'iPhone de démo |
| La page doit être **ajoutée à l'écran d'accueil** (Partager → « Sur l'écran d'accueil ») et ouverte depuis l'icône ; un onglet Safari ne peut pas s'abonner | Expliquer cette étape une fois au dirigeant, avec une image |
| La demande d'autorisation doit suivre un **toucher** sur un bouton (« Recevoir les alertes ») | Prévoir ce bouton dans la page téléphone |
| **HTTPS** obligatoire | Possible dès que le service est hébergé (#10). En local, seul un ordinateur (Chrome sur `localhost`) permet de tester |
| Manifeste d'application web et service worker obligatoires | Fournis dans le prototype |
| Pas de boutons d'action dans la notification sur iPhone | Toucher la notification ouvre la page de décision : « Bloquer » et « Autoriser quand même » sont dans la page |
| Union européenne : Apple avait annoncé retirer les web apps de l'écran d'accueil (iOS 17.4), puis est revenu sur sa décision en mars 2024. Des sources tierces affirment encore le contraire | **À vérifier sur l'iPhone de démo**, d'où le secours ntfy |

Sur Android, Chrome accepte les notifications web même sans installation.

## Contenu d'une notification

Le texte part chez Apple, Google ou Mozilla (services de notification) : il ne contient **jamais** de commande, de nom de fichier ou de contenu.

- Titre : « Aether : une action attend votre accord »
- Texte : « L'assistant de Julie veut envoyer un fichier à l'extérieur. »
- Au toucher : ouvre la page de décision de cette action.
- Une notification par minute au plus et par personne (règle produit, #11).

## Prototype

`docs/decisions/prototypes/push/` : une page qui s'abonne, un service worker qui affiche la notification, un petit serveur qui en envoie une. Mode d'emploi dans son `README.md`.

**État : écrit, pas encore testé sur un téléphone.** La condition de fin de #6 (« faire vibrer un vrai iPhone ») demande une adresse HTTPS : à faire dès que le service est hébergé (#10), ou avec un tunnel HTTPS temporaire.

## Sources

- Apple : [Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- WebKit : [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- Synthèse tierce des limites iOS : [MagicBell](https://www.magicbell.com/blog/pwa-ios-limitations-safari-support-complete-guide)
