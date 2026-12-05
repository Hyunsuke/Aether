// Outil d'essai des notifications (issue #11, « une notification arrive sur un vrai téléphone »).
//
//   node backend/src/notifications/essai.ts cles
//       Génère des clés VAPID à mettre dans la configuration du service (VAPID_PUBLIQUE, VAPID_PRIVEE).
//   VAPID_PUBLIQUE=… VAPID_PRIVEE=… node backend/src/notifications/essai.ts push abonnement.json
//       Envoie une notification de test à l'abonnement (objet PushSubscription au format JSON).
//   node backend/src/notifications/essai.ts ntfy <sujet>
//       Envoie une notification de test par ntfy.sh (application ntfy abonnée au même sujet).

import fs from 'node:fs';
import { creerNotifications, MemoireAlertes } from './notify.ts';
import { genererClesVapid } from './webpush.ts';
import type { AbonnementPush } from './types.ts';

const [commande, arg] = process.argv.slice(2);
const test = {
  organisation_id: 'essai',
  type: 'decision' as const,
  objet_id: 'essai',
  titre: 'Aether : une action attend votre accord',
  texte: 'L’assistant de Julie veut envoyer un fichier à l’extérieur.',
  url: process.env.URL_TELEPHONE ?? 'https://ntfy.sh',
  urgente: true,
};

if (commande === 'cles') {
  const c = genererClesVapid(process.env.VAPID_SUJET);
  console.log(`VAPID_PUBLIQUE=${c.publique}\nVAPID_PRIVEE=${c.privee}\nVAPID_SUJET=${c.sujet}`);
} else if (commande === 'push' || commande === 'ntfy') {
  if (!arg) throw new Error('Argument manquant : fichier d’abonnement ou sujet ntfy.');
  const appareils: AbonnementPush[] = commande === 'push' ? [JSON.parse(fs.readFileSync(arg, 'utf8'))] : [];
  const vapid = process.env.VAPID_PUBLIQUE && process.env.VAPID_PRIVEE
    ? { publique: process.env.VAPID_PUBLIQUE, privee: process.env.VAPID_PRIVEE, sujet: process.env.VAPID_SUJET ?? 'mailto:contact@aether.example' }
    : null;
  if (commande === 'push' && !vapid) throw new Error('VAPID_PUBLIQUE et VAPID_PRIVEE sont nécessaires (voir « cles »).');
  const { notify } = creerNotifications({
    destinataire: async (id) => ({ id, nom: 'Essai', email: null, appareils, ntfy_sujet: commande === 'ntfy' ? arg : null }),
    alertes: new MemoireAlertes(),
    vapid,
  });
  const r = await notify('essai', test);
  console.log(r.etat === 'envoyee' ? `Envoyée (${r.canal}).` : 'Échec : aucun canal n’a accepté la notification.');
  process.exitCode = r.etat === 'envoyee' ? 0 : 1;
} else {
  console.log('Usage : essai.ts cles | push <abonnement.json> | ntfy <sujet>');
}
