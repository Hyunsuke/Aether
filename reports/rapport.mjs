// Rapport du lundi (issue #38) : construit le HTML de l'email et du PDF.
// Styles intégrés (les messageries ignorent les feuilles de style) ; imprimable en A4 depuis un navigateur.
//
//   node reports/rapport.mjs --demo > rapport.html      rapport d'exemple (Cabinet Morel Expertise)
//   node reports/rapport.mjs donnees.json > rapport.html
//
// Le service (backend/src/emails.ts, `rapport(a, semaine, html)`) appelle genererRapport avec ses chiffres.
// Aucun contenu d'échange avec une IA : seulement des chiffres, des noms d'IA et des phrases de mesures.

const NUIT = '#0E0B1D', VIOLET = '#5A3B8C', ARDOISE = '#3A3A52', LILAS = '#ECE9F5', CORAIL_PALE = '#FFE3E3', TRAIT = '#E4E1EE';

export const DEMO = {
  organisation: 'Cabinet Morel Expertise',
  semaine: { numero: 'S49', du: '30 novembre', au: '6 décembre 2026', emis_le: 'lundi 7 décembre 2026' },
  postes: { proteges: 12, prevus: 12 },
  ias_recensees: 9,
  actions_verifiees: 54,
  actions_bloquees: 1,
  a_regarder: 0,
  corrige: [
    { date: '2 déc.', texte: 'Accès d’une IA à une boîte mail réduit au nécessaire' },
    { date: '4 déc.', texte: 'IA locale fermée au réseau du bureau' },
    { date: '5 déc.', texte: 'Envoi de documents clients vers un site inconnu, bloqué' },
  ],
  coupure_testee_le: '3 décembre',
};

export const MESURES = [
  'Inventaire des IA présentes sur chaque ordinateur',
  'Validation par le dirigeant avant tout envoi de fichiers hors de l’entreprise',
  'Vérification de chaque action des assistants d’IA, avec refus si Aether ne répond pas',
  'Historique de chaque action d’IA, conservé 12 mois',
  'Coupure d’urgence de tous les assistants d’IA',
];

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function chiffre(valeur, libelle) {
  return `<td style="padding:16px;background:#fff;border:1px solid ${TRAIT};border-radius:12px;text-align:center;width:25%">
    <div style="font:700 34px 'Space Grotesk',Arial,sans-serif;color:${NUIT}">${e(valeur)}</div>
    <div style="font-size:13px;color:${ARDOISE};margin-top:4px">${e(libelle)}</div></td>`;
}

/** Niveau de la semaine : une phrase de dirigeant, jamais de jargon. */
export function situation(d) {
  const tous = d.postes.proteges >= d.postes.prevus;
  if (d.a_regarder > 0) return { texte: `${d.a_regarder} chose${d.a_regarder > 1 ? 's' : ''} à regarder`, detail: 'Aether vous a prévenu. Ouvrez la console pour décider.', fond: CORAIL_PALE };
  if (!tous) return { texte: 'Des ordinateurs ne sont pas encore protégés', detail: `${d.postes.proteges} sur ${d.postes.prevus} : installez Aether sur les autres.`, fond: CORAIL_PALE };
  return { texte: 'Situation sous contrôle', detail: 'Toutes les IA connues sont recensées, et les actions sensibles passent par une validation.', fond: LILAS };
}

/** @param {typeof DEMO} d */
export function genererRapport(d) {
  const s = situation(d);
  const corrige = (d.corrige ?? []).map((c) => `<tr><td style="padding:6px 12px 6px 0;color:${ARDOISE};white-space:nowrap;vertical-align:top">${e(c.date)}</td><td style="padding:6px 0">${e(c.texte)}</td></tr>`).join('');
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Aether · rapport ${e(d.semaine.numero)} · ${e(d.organisation)}</title>
<style>@page{size:A4;margin:14mm}@media print{body{background:#fff!important}}</style></head>
<body style="margin:0;background:#F2F1F6;font-family:Inter,Arial,sans-serif;color:${NUIT}">
<div style="max-width:720px;margin:0 auto;padding:28px 20px">
  <div style="font:700 20px 'Space Grotesk',Arial,sans-serif;margin-bottom:18px">Aether</div>
  <div style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${VIOLET}">Rapport hebdomadaire · semaine du ${e(d.semaine.du)} au ${e(d.semaine.au)}</div>
  <h1 style="font:700 30px/1.15 'Space Grotesk',Arial,sans-serif;margin:8px 0 4px">Utilisation de l'IA et mesures de sécurité</h1>
  <p style="margin:0 0 20px;color:${ARDOISE}">${e(d.organisation)} · ${e(d.postes.prevus)} ordinateur${d.postes.prevus > 1 ? 's' : ''} · rapport n° ${e(d.semaine.numero)}, émis le ${e(d.semaine.emis_le)}</p>

  <div style="background:${s.fond};border-radius:14px;padding:18px 20px;margin-bottom:16px">
    <div style="font:700 22px 'Space Grotesk',Arial,sans-serif">${e(s.texte)}</div>
    <div style="color:${ARDOISE};margin-top:4px">${e(s.detail)}</div>
  </div>

  <table role="presentation" style="width:100%;border-collapse:separate;border-spacing:10px 0;margin:0 -10px 20px"><tr>
    ${chiffre(`${d.postes.proteges}/${d.postes.prevus}`, 'ordinateurs protégés')}
    ${chiffre(d.ias_recensees, 'IA recensées')}
    ${chiffre(d.actions_verifiees, 'actions d’IA vérifiées')}
    ${chiffre(d.actions_bloquees, d.actions_bloquees > 1 ? 'actions risquées bloquées' : 'action risquée bloquée')}
  </tr></table>

  <h2 style="font:700 20px 'Space Grotesk',Arial,sans-serif;margin:0 0 8px">Mesures en place</h2>
  <ul style="margin:0 0 20px;padding-left:20px;line-height:1.6">${MESURES.map((m) => `<li>${e(m)}</li>`).join('')}${d.coupure_testee_le ? `<li>Coupure d’urgence testée le ${e(d.coupure_testee_le)}</li>` : ''}</ul>

  ${corrige ? `<h2 style="font:700 20px 'Space Grotesk',Arial,sans-serif;margin:0 0 8px">Corrigé cette semaine</h2>
  <table role="presentation" style="border-collapse:collapse;margin-bottom:20px;font-size:15px">${corrige}</table>` : ''}

  <div style="border-top:1px solid ${TRAIT};padding-top:14px;font-size:13px;color:${ARDOISE};line-height:1.5">
    <p style="margin:0 0 6px"><strong>À joindre, si on vous le demande :</strong> questionnaire sécurité d'un client, dossier d'assurance cyber, registre RGPD de l'entreprise.</p>
    <p style="margin:0">Ce rapport décrit les mesures techniques suivies par Aether. Ce n'est ni une certification ni un avis juridique. Aether enregistre les actions des assistants d'IA, jamais le contenu des échanges des salariés avec ces assistants.</p>
  </div>
</div></body></html>`;
}

// Utilisation en ligne de commande.
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv[2];
  let donnees = DEMO;
  if (arg && arg !== '--demo') donnees = JSON.parse((await import('node:fs')).readFileSync(arg, 'utf8'));
  process.stdout.write(genererRapport(donnees) + "\n");
}
