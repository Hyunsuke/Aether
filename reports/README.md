# reports/ · rapport du lundi

Issue #38. Génère le HTML de l'email et du PDF du rapport hebdomadaire (styles intégrés, imprimable en A4).

```bash
node reports/rapport.mjs --demo > reports/exemple.html     # rapport d'exemple
node reports/rapport.mjs donnees.json > rapport.html        # avec vos chiffres
cd reports && node --test                                   # tests
```

- **Email** : le service appelle `genererRapport(donnees)` puis `rapport(a, semaine, html)` de `backend/src/emails.ts`.
- **PDF** : ouvrir le HTML dans un navigateur → Imprimer → Enregistrer en PDF (mise en page A4 prévue).
- Forme des données : voir `DEMO` dans `rapport.mjs` (organisation, semaine, postes, chiffres, « corrigé cette semaine »).
- Aucun contenu d'échange avec une IA : seulement des chiffres, des noms et des phrases de mesures. Mention « ni certification ni avis juridique » incluse.
