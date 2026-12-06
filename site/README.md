# site/ · site public : démo de la facture piégée et scan gratuit

Pages statiques, sans compilation ni compte. Servies par la même adresse que la console (`distribution/Caddyfile`) :

| Adresse | Page |
|---|---|
| `/demo` | **La facture piégée** (#27) : une boîte mail, un texte caché, le choix du métier, la bascule « Avec Aether / Sans Aether ». L'alerte du téléphone s'affiche à côté et se décide pour de vrai |
| `/scan` | **Le scan gratuit** (#28) : métier et estimation, puis l'application `aether-scan` |
| `/site/scan/resultat.html` | Le résultat, comparé à l'estimation |
| `/pres` | La présentation d'Aether : les diapos en images (lisibles sur tous les téléphones) et le PDF à télécharger |

Le scan ne passe par aucun serveur : l'application `mac/Sources/AetherScan` ouvre la page de résultat avec la liste des IA dans l'adresse (après le `#`). Elle ne contient que des noms et des phrases, jamais un chemin, une commande ni un dossier. L'estimation reste dans le navigateur (`localStorage`).

## Essayer sur son Mac

Depuis la racine du dépôt :

```bash
python3 -m http.server 8766
```

- Démo : http://localhost:8766/site/demo/
- Scan : http://localhost:8766/site/scan/ puis, dans un autre terminal :

```bash
cd mac && AETHER_SITE=http://localhost:8766/site/scan/ swift run aether-scan
```

Les pages utilisent `ui/` (couleurs et composants partagés).
