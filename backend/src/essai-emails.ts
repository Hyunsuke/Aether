// Sends every demo template to one mailbox (#31 is done when each one arrives):
//   npm run essai:emails -- vous@exemple.fr
import { codeVerification, envoyerEmail, invitationSalarie, rapport } from './emails.ts';

const a = process.argv[2];
if (!a?.includes('@')) throw new Error('usage: npm run essai:emails -- adresse@email');
const modeles = [
  codeVerification(a, '482913'),
  invitationSalarie({
    a, prenom: 'Julie', dirigeant: 'Claire Morel', organisation: 'Cabinet Morel Expertise',
    lienInstallation: 'https://aether.example/installer?code=MOREL-7K2QX9', lienNote: 'https://aether.example/note?personne=essai&code=essai',
  }),
  rapport(a, '2026-S49', '<h1 style="font-family:system-ui">Rapport de la semaine (essai)</h1><p>Le vrai gabarit vient de reports/.</p>'),
];
for (const m of modeles) console.log(`${(await envoyerEmail(m)) ? 'sent' : 'FAILED'}: ${m.sujet}`);
