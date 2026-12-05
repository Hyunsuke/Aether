# backend/src/notifications · service de notifications

Propriétaire : Henri (issue #11). Canal choisi en #6 : `docs/decisions/alertes-telephone.md`.

**Une seule fonction pour prévenir quelqu'un : `notify(personne_id, alerte)`.** Personne ne branche son propre canal.

```ts
import { creerNotifications } from './notifications/notify.ts';

const { notify, vider } = creerNotifications({
  destinataire: (personne_id) => …,          // { id, nom, email, appareils: PushSubscription[], ntfy_sujet? }
  alertes: magasinAlertes,                     // table Alerte (interface MagasinAlertes ; MemoireAlertes pour les tests)
  oublierAppareil: (personne_id, endpoint) => …, // le téléphone s'est désabonné
  envoyerEmail: ({ a, sujet, texte, lien }) => …, // service d'emails (#31)
  vapid: { publique, privee, sujet },          // node backend/src/notifications/essai.ts cles
  urlTelephone: 'https://telephone…',
});
setInterval(vider, 15_000);                     // alertes différées par la limite d'une par minute

await notify('p-claire', {
  organisation_id, type: 'decision', objet_id: decision.id,
  titre: 'Aether : une action attend votre accord',
  texte: 'L’assistant de Julie veut envoyer un fichier à l’extérieur.',
  url: `${urlTelephone}/decisions/${decision.id}`,
});
// → { etat: 'envoyee' | 'differee' | 'impossible', canal, alerte_id }
```

| Règle | Comment |
|---|---|
| Une notification par minute et par personne au plus | Les suivantes sont stockées (`envoyee_le` vide) ; `vider()` les envoie une fois la minute passée, regroupées (« Aether : 3 alertes vous attendent »). `urgente: true` passe outre (Aether arrêté, rafale) |
| Jamais de contenu | `notify` refuse (exception `ErreurContenu`) un titre ou un texte qui contient un chemin, un nom de fichier, une adresse, un domaine, une commande ou du code. Titre 80 caractères, texte 200 |
| Canaux | Notification web sur chaque téléphone abonné → sinon ntfy (secours de la démo) → sinon email. Email en plus avec `aussi_par_email` |
| Pas de dépendance | Web Push (chiffrement RFC 8291, signature VAPID) écrit avec `node:crypto` |

La charge utile d'une notification web est `{ titre, texte, url, tag }`, lue par le service worker de la page téléphone (`phone/public/sw.js`).

Routes à brancher (Patrick) : `GET /v1/notifications/cle-publique` renvoie `vapid.publique` ; `POST /v1/notifications/abonnements` ajoute l'abonnement à `Personne.appareils_notification`.

## Essayer sur un vrai téléphone

```bash
node backend/src/notifications/essai.ts cles                       # une fois
VAPID_PUBLIQUE=… VAPID_PRIVEE=… node backend/src/notifications/essai.ts push abonnement.json
node backend/src/notifications/essai.ts ntfy <sujet>               # secours : application ntfy
```

## Tests

```bash
node --test backend/src/notifications/*.test.ts
```

Un faux téléphone abonné reçoit la notification, la déchiffre avec ses propres clés et vérifie la signature VAPID.
