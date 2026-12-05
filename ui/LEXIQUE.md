# Lexique · des phrases de dirigeant

Règle produit n° 1 : **des phrases de dirigeant, jamais de jargon**. Le détail technique reste derrière « Voir le détail » (réservé au prestataire). Ce lexique s'applique à la console, à la page téléphone, au site, au panneau salarié et aux messages renvoyés aux agents.

## Mots interdits et leur équivalent

| Ne pas écrire | Écrire |
|---|---|
| hook, PreToolUse | « Aether vérifie chaque action avant qu'elle parte » |
| agent, LLM, modèle | « assistant d'IA », « IA » |
| MCP, serveur MCP | « un branchement qui donne à l'IA l'accès à… » |
| pid, processus | « programme » |
| IP, DNS, endpoint | « parle à OpenAI » |
| exfiltration | « envoi de documents hors de l'entreprise » |
| verdict, règle déclenchée | « Aether a retenu cette action » |
| `a_regarder`, `bloque` | OK, À regarder, Bloqué |
| token, jeton, OAuth | « accès », « autorisation » |
| timeout | « sans réponse dans 15 minutes » |
| déployer, enrôler | « installer » |
| disjoncteur | « Tout couper » |
| erreur 500, échec | « Aether n'a pas pu le faire. Votre prestataire a été prévenu. » |

## Trois statuts, pas un de plus

| Statut | Couleur | Quand |
|---|---|---|
| OK | Lilas (`ae-statut--ok`) | Connue et validée, ou protégée |
| À regarder | Contour Iris (`ae-statut--a-regarder`) | Le dirigeant doit jeter un œil |
| Bloqué | Corail pâle (`ae-statut--bloque`) | Refusé ou coupé |

## Une alerte = une question + notre conseil

Structure obligatoire (`ae-alerte`) :

1. **La question**, au présent, avec le prénom : « L'assistant de Julie veut envoyer « Bilans clients 2025.zip » à une adresse inconnue »
2. **Pourquoi c'est suspect**, en une phrase : « L'ordre vient d'un texte caché dans une facture reçue ce matin. Julie n'a rien demandé. »
3. **Notre conseil** : « Nous vous conseillons de bloquer. »
4. **Deux boutons** : « Bloquer » (corail, en premier) et « Autoriser quand même » (violet).
5. **Ce qui se passe sans réponse** : « Sans réponse dans 15 minutes, l'envoi est annulé. »

## Formules prêtes à l'emploi

- En-tête de l'accueil : « 2 choses à regarder » · « Tout est en ordre »
- Boutons d'un point à regarder : « Corriger pour moi » · « C'est normal, je valide » · « Voir le détail »
- Coupure d'urgence : « Tout couper » → confirmation « Couper tous les assistants d'IA de l'entreprise ? Les ordinateurs et les emails continuent de marcher. » → « Rétablir »
- Panneau salarié : « Cet ordinateur est protégé. Rien à faire de votre côté. »
- Engagement : « Aether surveille les assistants d'IA, pas les personnes. »

## Couleurs : règles d'usage

- **Violet** : couleur d'action. Texte blanc dessus. Jamais de texte violet sur Nuit.
- **Corail** : signale un risque ou « Bloquer ». Texte Nuit dessus. Jamais pour décorer.
- **Ardoise** : texte secondaire sur fond clair, bordures.
