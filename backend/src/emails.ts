// Demo emails (#31): one sender used by the service, Henri's notify() and Victor's report.
// With BREVO_API_KEY and EMAIL_EXPEDITEUR set, mail goes through Brevo; otherwise it is
// kept in `envoyes` and printed, so development and tests need no account.

export type Email = { a: string; sujet: string; texte: string; lien?: string; html?: string };

export const envoyes: Email[] = [];

// The demo password is public: a demo organisation may only write to fictitious .example addresses,
// or anyone could make Aether email any address.
export const envoiPermis = (demo: boolean, a: string) => !demo || /\.example$/i.test(a);

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Plain HTML version of a text email: paragraphs, then the link as a violet button.
function enHtml({ texte, lien }: Email) {
  const paragraphes = texte.split('\n\n').map((p) => `<p style="margin:0 0 16px">${echapper(p).replace(/\n/g, '<br>')}</p>`).join('');
  const bouton = lien
    ? `<p><a href="${echapper(lien)}" style="display:inline-block;background:#5A3B8C;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Ouvrir</a></p>`
    : '';
  return `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0E0B1D;max-width:560px">${paragraphes}${bouton}</div>`;
}

// Returns true when the email was accepted for delivery; never throws.
// Addresses and subjects come from users: no line break may reach the logs (log injection).
const pourJournal = (v: unknown) => String(v).replace(/\n|\r/g, ' ').replace(/\u2028|\u2029/g, ' ');

export async function envoyerEmail(m: Email): Promise<boolean> {
  const cle = process.env.BREVO_API_KEY;
  const expediteur = process.env.EMAIL_EXPEDITEUR;
  // .example addresses (demo data) never exist: keep them out of Brevo to avoid bounces.
  if (!cle || !expediteur || /\.example$/i.test(m.a)) {
    envoyes.push(m);
    if (process.env.NODE_ENV !== 'test') console.log(`email (not sent, no BREVO_API_KEY) to ${pourJournal(m.a)}: ${pourJournal(m.sujet)}${m.lien ? ` → ${pourJournal(m.lien)}` : ''}`);
    return true;
  }
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Aether', email: expediteur },
        to: [{ email: m.a }],
        subject: m.sujet,
        textContent: m.lien ? `${m.texte}\n\n${m.lien}` : m.texte,
        htmlContent: m.html ?? enHtml(m),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error(`email to ${pourJournal(m.a)} refused by Brevo: ${r.status} ${pourJournal(await r.text())}`);
    return r.ok;
  } catch (e) {
    console.error(`email to ${pourJournal(m.a)} failed: ${pourJournal((e as Error).message)}`);
    return false;
  }
}

// ---------------------------------------------------------------- templates

export const codeVerification = (a: string, code: string): Email => ({
  a,
  sujet: `${code} : votre code Aether`,
  texte: `Votre code de vérification : ${code}\n\nIl est valable 15 minutes. Si vous n'avez rien demandé, ignorez ce message.`,
});

// Invitation to install Aether, carrying the information note the employee confirms.
export function invitationSalarie(p: { a: string; prenom: string; dirigeant: string; organisation: string; lienInstallation: string; lienNote: string }): Email {
  return {
    a: p.a,
    sujet: `${p.organisation} installe Aether sur votre ordinateur`,
    lien: p.lienInstallation,
    texte: [
      `Bonjour ${p.prenom},`,
      `${p.dirigeant} protège les ordinateurs de ${p.organisation} avec Aether. Aether vérifie ce que font les assistants d'IA (ChatGPT, Claude, Cursor…) avant qu'une action parte, par exemple l'envoi de documents clients hors de l'entreprise.`,
      `Aether surveille les assistants d'IA, pas les personnes. Aether ne garde jamais :\n- le contenu de vos échanges avec une IA ;\n- le contenu de vos fichiers (seulement le nom d'un fichier qu'une IA veut envoyer ou supprimer) ;\n- votre historique de navigation ;\n- ce que vous tapez ou votre écran.`,
      `Ces informations sont conservées 12 mois, puis effacées.`,
      `Merci de confirmer que vous avez lu cette note :\n${p.lienNote}`,
      `Pour installer Aether sur votre ordinateur, ouvrez le lien ci-dessous (valable 7 jours).`,
    ].join('\n\n'),
  };
}

// A provider already registered is given access to one more client organisation.
export const accesPrestataire = (a: string, dirigeant: string, organisation: string, lien: string): Email => ({
  a,
  sujet: `${organisation} vous donne accès à Aether`,
  lien,
  texte: `Bonjour,\n\n${dirigeant} vous a ajouté comme prestataire de ${organisation} dans Aether. Vous recevrez ses demandes d'accord et verrez ses ordinateurs dans votre console.`,
});

// Monday report: Victor's template (reports/) builds the HTML, this only sends it.
export const rapport = (a: string, semaine: string, html: string, lien?: string): Email => ({
  a,
  sujet: `Votre semaine avec Aether (${semaine})`,
  texte: `Le rapport de la semaine ${semaine} est prêt.`,
  lien,
  html,
});
