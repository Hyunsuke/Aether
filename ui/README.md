# ui/ · composants partagés

Propriétaire : Romain (posés en phase 0, issue #7). Utilisés par `console/` (Romain), `phone/` (Henri) et `site/` (Victor).

CSS pur, sans framework : chaque application l'importe telle quelle, React ou non.

| Fichier | Contenu |
|---|---|
| `tokens.css` | Couleurs de la charte, polices (Space Grotesk, Inter), rayons, espacements |
| `components.css` | Statuts, boutons, cartes, alerte avec conseil, interrupteur, confirmation, barre de progression, ligne d'IA |
| `LEXIQUE.md` | Mots interdits et phrases de dirigeant |
| `logo.svg` | Logo en orbites |
| `index.html` | Page de démonstration de tous les composants |

## Utilisation

```html
<link rel="stylesheet" href="../ui/tokens.css">
<link rel="stylesheet" href="../ui/components.css">
```

Avec Vite : `import '../../ui/tokens.css'; import '../../ui/components.css';`

Voir la page de démonstration :

```bash
open ui/index.html
```

## Règles

- Classes préfixées `ae-` ; ne pas les redéfinir dans une application. Un besoin nouveau = une PR relue par Romain.
- Trois statuts seulement : `ae-statut--ok`, `ae-statut--a-regarder`, `ae-statut--bloque`.
- Corail = risque ou « Bloquer », jamais décoratif. Texte blanc sur Violet, jamais de texte violet sur Nuit.
- Cibles tactiles de 44 px minimum ; animations désactivées si l'utilisateur réduit les animations.
