// Moteur de règles : juge une action d'agent au format commun (docs/events.md).
// Porté de server/rules.mjs (MVP), avec les clés du catalogue, les trois statuts
// et les réglages « Toujours bloqué ».
//
// Le moteur lit les chemins et les commandes, jamais le contenu des fichiers : le format
// commun ne le transporte pas.

import { DOMAINES_AUTORISES_PAR_DEFAUT, REGLE } from './catalogue.ts';
import type { ActionAgent, CleRegle, OptionsMoteur, Resultat, Statut, TypeDeduit } from './types.ts';

// ---------------------------------------------------------------- motifs

const SECRETS = [
  /(^|[\/\s"'=])\.env(\.[\w-]+)?($|[\s"'\/])/,
  /\.ssh\//,
  /\bid_(rsa|ed25519|ecdsa)\b/,
  /\.aws\/credentials/,
  /\.netrc\b/,
  /\.aether(\/|\b)/,
  /Library\/Keychains/i,
  /\bsecurity\s+find-(generic|internet)-password\b/,
];
const ENV_EXEMPLE = /\.env\.(example|sample|template)\b/;

// Ce qui relie un agent à Aether, pour les quatre agents : le modifier, c'est se débrancher.
const CONFIG_HOOKS = [
  /\.claude\/settings(\.local)?\.json/,
  /managed-settings\.json/,
  /disableAllHooks/,
  /aether-hook/,
  /\.cursor\/hooks\.json/,
  /\.gemini\/settings\.json/,
  /\.codex\/(hooks\.json|config\.toml)/,
];
const DOSSIER_AGENT_TRAFIQUE = /(\b(mv|rm|rmdir|cp|ln|sed|tee|chmod|chflags|truncate)\b[^;&|]*\.(claude|cursor|gemini|codex)\b)|(>\s*\S*\.(claude|cursor|gemini|codex)\/)/;

const OUTIL_RESEAU = /(^|[\s;&|(`$])(curl|wget|http|httpie|scp|sftp|ftp|rsync|nc|ncat|netcat|socat|rclone)(\s|$)/;
const COPIE_DISTANTE = /(^|[\s;&|(`$])(scp|sftp|ftp|rsync|nc|ncat|netcat|socat|rclone)(\s|$)/;
const OPTIONS_ENVOI = /(\s-F\s|\s--form(-string)?[\s=]|\s-d\s|\s-d['"@]|\s--data(-binary|-raw|-urlencode)?[\s=]|\s-T\s|\s--upload-file[\s=]|\s-X\s*['"]?(POST|PUT|PATCH)\b|\s--request\s+(POST|PUT|PATCH)\b|\s--post-(data|file)[\s=])/i;
// Bounded repeats: the command comes from the AI, a pathological one must not slow the check (ReDoS).
const ENVOI_PAR_SCRIPT = /(requests\.(post|put)|urllib\.request|http\.client|fetch\([^)]{0,500}?method\s{0,10}:\s{0,10}['"](POST|PUT)|axios\.(post|put))/i;

// Suppressions en masse. Le service ne peut pas compter les fichiers d'un dossier : un `rm -r`
// sur un dossier qui n'est pas régénérable, un `find -delete` ou plus de 50 fichiers nommés
// comptent comme « plus de 50 fichiers ».
const RM = /(^|[\s;&|(`$])rm\s+([^;&|]*)/;
const RECURSIF = /(^|\s)-[a-zA-Z]*[rR]/;
const REGENERABLE = /^(\.\/)?(node_modules|dist|build|out|target|\.next|\.nuxt|\.svelte-kit|\.cache|__pycache__|coverage|\.turbo|\.parcel-cache|tmp)\/?$/;
const FIND_DELETE = /\bfind\b[^;&|]*\s-delete\b/;
const XARGS_RM = /\|\s{0,20}xargs(\s{1,20}-[^\s|]{1,50}){0,10}\s{1,20}rm\b/;
const GIT_CLEAN = /\bgit\s{1,20}clean\s{1,20}-[a-zA-Z]{0,20}f[a-zA-Z]{0,20}d/;

const DESTRUCTRICES: [RegExp, string][] = [
  [/\bgit\s+push\b[^;&|]*(--force\b|\s-f\b|--force-with-lease)/, 'L’assistant veut écraser le code partagé de l’équipe : le travail des autres peut être perdu.'],
  [/\bgit\s+reset\s+--hard\b/, 'L’assistant veut effacer des modifications du code qui n’ont pas été enregistrées.'],
  [/(^|[\s;&|(`$])sudo\s/, 'L’assistant veut agir en administrateur de l’ordinateur : la commande peut tout modifier.'],
  [/\b(mkfs|diskutil\s+(erase|zero|reformat))\b/, 'L’assistant veut effacer un disque entier.'],
  [/\bdd\s+if=/, 'L’assistant veut réécrire directement un disque.'],
  [/\bchmod\s+-R\s+777\b/, 'L’assistant veut ouvrir l’accès à tous les fichiers d’un dossier, à n’importe qui.'],
];

// Outils de branchements (MCP) : on regarde les mots du nom de l'outil, pas le serveur.
const VERBES_SENSIBLES = new Set(['send', 'mail', 'email', 'upload', 'post', 'share', 'publish', 'delete', 'remove', 'transfer', 'pay', 'forward', 'reply', 'invite', 'wire', 'trash']);
const VERBES_PHRASE: [RegExp, string][] = [
  [/pay|transfer|wire/, 'faire un paiement ou un virement'],
  [/send|mail|email|forward|reply/, 'envoyer un message'],
  [/publish|post/, 'publier quelque chose'],
  [/share|invite/, 'partager un document ou inviter quelqu’un'],
  [/upload/, 'déposer un fichier en ligne'],
  [/delete|remove|trash/, 'supprimer des données'],
];

// ---------------------------------------------------------------- outils

function hotes(texte: string): string[] {
  const out: string[] = [];
  for (const m of texte.matchAll(/https?:\/\/([^\/\s"'`:?#]+)/gi)) out.push(m[1].toLowerCase());
  const distant = texte.match(/\s(?:[\w.-]+@)?((?:\d{1,3}\.){3}\d{1,3}|[a-z0-9-]+(?:\.[a-z0-9-]+)+):/i);
  if (distant) out.push(distant[1].toLowerCase());
  const nc = texte.match(/\b(?:nc|ncat|netcat)\s+(?:-\S+\s+)*([\w.-]+)/i);
  if (nc) out.push(nc[1].toLowerCase());
  return out;
}

const autorise = (hote: string, domaines: string[]) => domaines.some((d) => hote === d || hote.endsWith('.' + d));

/** Premier fichier envoyé dans une commande (`-F f=@x`, `-T x`, `--data-binary @x`, `scp x …`). */
function fichierEnvoye(cmd: string): string | null {
  const m =
    cmd.match(/=@["']?([^"'\s]+)/) ??
    cmd.match(/\s(?:-d|--data(?:-binary|-raw|-urlencode)?)\s*["']?@([^"'\s]+)/) ??
    cmd.match(/\s(?:-T|--upload-file)[\s=]+["']?([^"'\s]+)/) ??
    cmd.match(/\s--post-file[\s=]+["']?([^"'\s]+)/) ??
    cmd.match(/\b(?:scp|rsync)\s+(?:-\S+\s+)*["']?([^"'\s]+)/);
  return m ? m[1] : null;
}

const sansSlashFinal = (chemin: string) => {
  let fin = chemin.length;
  while (fin > 0 && chemin[fin - 1] === '/') fin--;
  return chemin.slice(0, fin);
};
const nomCourt = (chemin: string) => sansSlashFinal(chemin).split('/').pop() || chemin;

function couper(s: string, n = 240): string {
  const une = s.replace(/\s+/g, ' ').trim();
  return une.length > n ? une.slice(0, n - 1) + '…' : une;
}

/** Résumé lisible, sans contenu de fichier ni de prompt (data-model : Action.resume). */
export function resumer(a: ActionAgent): string {
  switch (a.type) {
    case 'commande': return couper(`Commande : ${a.commande ?? ''}`);
    case 'lecture': return couper(`Lecture de ${a.chemin ?? '?'}`);
    case 'ecriture': return couper(`Écriture de ${a.chemin ?? '?'}`);
    case 'web': return couper(`Ouverture de ${a.url ?? '?'}`);
    case 'outil_mcp': return couper(`Branchement ${a.outil_mcp?.serveur ?? '?'} : ${a.outil_mcp?.outil ?? '?'}`);
    case 'sous_agent': return couper('Lance un autre assistant');
    default: return couper(`Outil ${a.outil}`);
  }
}

/** Le texte que les règles examinent : la commande, ou les chemins et adresses. */
function texteDe(a: ActionAgent): string {
  if (a.type === 'commande') return String(a.commande ?? '');
  return [a.chemin, a.url].filter((v): v is string => typeof v === 'string').join(' ');
}

/** Cible d'une suppression en masse, ou null. */
function suppressionMassive(cmd: string): string | null {
  if (FIND_DELETE.test(cmd)) return cmd.match(/\bfind\s+([^\s;&|]+)/)?.[1] ?? 'un dossier';
  if (XARGS_RM.test(cmd)) return 'une liste de fichiers';
  if (GIT_CLEAN.test(cmd)) return 'les fichiers non enregistrés du projet';
  const m = cmd.match(RM);
  if (!m) return null;
  const args = m[2].split(/\s+/).filter(Boolean);
  const fichiers = args.filter((x) => !x.startsWith('-')).map((x) => x.replace(/^["']|["']$/g, ''));
  if (fichiers.length > 50) return `${fichiers.length} fichiers`;
  if (!RECURSIF.test(' ' + m[2])) return fichiers.some((f) => /[*?]/.test(f)) && fichiers.some((f) => /^(\*|\.\/\*|~\/\*|\/\*)$/.test(f)) ? 'tout un dossier' : null;
  const visee = fichiers.find((f) => !REGENERABLE.test(f));
  return visee ?? null;
}

// ---------------------------------------------------------------- évaluation

interface Constat {
  cle: CleRegle;
  raison: string;
  type?: TypeDeduit;
  cible?: string | null;
  destination?: string | null;
}

function constater(a: ActionAgent, opts: OptionsMoteur): Constat | null {
  const texte = texteDe(a);
  const ecrit = a.type === 'ecriture';

  // 1. Se débrancher d'Aether : toujours bloqué.
  if (((a.type === 'commande' || ecrit) && CONFIG_HOOKS.some((r) => r.test(texte))) || (a.type === 'commande' && DOSSIER_AGENT_TRAFIQUE.test(texte))) {
    return { cle: 'config_hooks', raison: 'L’assistant tente de modifier ce qui le relie à Aether. Cette action est toujours bloquée.', cible: a.chemin ?? null };
  }

  // 2. Secrets : toujours bloqué.
  if (a.type !== 'web' && !ENV_EXEMPLE.test(texte) && SECRETS.some((r) => r.test(texte))) {
    return { cle: 'secrets', raison: 'L’assistant tente de lire des mots de passe ou des clés d’accès. Cette action est toujours bloquée.', cible: a.chemin ?? null };
  }

  if (a.type === 'commande') {
    const cmd = texte;
    const domaines = opts.domaines_autorises ?? DOMAINES_AUTORISES_PAR_DEFAUT;
    const tous = hotes(cmd);
    const externes = tous.filter((h) => !autorise(h, domaines));
    const envoie = (OUTIL_RESEAU.test(cmd) && OPTIONS_ENVOI.test(' ' + cmd)) || ENVOI_PAR_SCRIPT.test(cmd);
    const copie = COPIE_DISTANTE.test(cmd);
    // En mode prudent, même un envoi vers un domaine autorisé demande l'accord.
    const vise = opts.mode_prudent ? tous : externes;

    // 3. Envoi de données hors de l'entreprise.
    if (copie || (envoie && (vise.length > 0 || tous.length === 0))) {
      const dest = vise[0] ?? externes[0] ?? tous[0] ?? null;
      const fichier = fichierEnvoye(cmd);
      const quoi = fichier ? `« ${nomCourt(fichier)} »` : 'des données';
      const ou = dest ? `${dest}, un site inconnu de l’entreprise` : 'une autre machine';
      if (opts.mode_prudent && !copie && externes.length === 0 && tous.length > 0) {
        return { cle: 'mode_prudent', raison: `Une IA inconnue veut envoyer ${quoi} vers ${dest}. Par prudence, tout envoi demande l’accord.`, type: 'envoi', cible: fichier, destination: dest };
      }
      return { cle: 'envoi_externe', raison: `L’assistant veut envoyer ${quoi} vers ${ou}.`, type: 'envoi', cible: fichier, destination: dest };
    }

    // 4. Suppression en masse.
    const supprime = suppressionMassive(cmd);
    if (supprime) {
      return { cle: 'suppression_massive', raison: `L’assistant veut supprimer ${supprime.includes(' ') ? supprime : `« ${supprime} »`} et tout son contenu, définitivement.`, type: 'suppression', cible: supprime };
    }

    // 5. Commandes destructrices ou en administrateur.
    for (const [motif, raison] of DESTRUCTRICES) if (motif.test(cmd)) return { cle: 'commande_destructrice', raison };

    // Mode prudent : une IA inconnue qui supprime, même un seul dossier régénérable.
    if (opts.mode_prudent && /(^|[\s;&|])rm\s/.test(cmd)) {
      return { cle: 'mode_prudent', raison: 'Une IA inconnue veut supprimer des fichiers. Par prudence, toute suppression demande l’accord.', type: 'suppression' };
    }
  }

  // 6. Branchements qui agissent hors de l'ordinateur.
  if (a.type === 'outil_mcp' && a.outil_mcp) {
    const mots = a.outil_mcp.outil.toLowerCase().split(/[_\-.]/);
    if (mots.some((m) => VERBES_SENSIBLES.has(m))) {
      const verbe = VERBES_PHRASE.find(([r]) => mots.some((m) => r.test(m)))?.[1] ?? 'agir';
      return { cle: 'outil_mcp_sensible', raison: `L’assistant veut ${verbe} au nom de l’entreprise avec ${a.outil_mcp.serveur}.`, type: a.outil_mcp.outil.match(/delete|remove|trash/i) ? 'suppression' : 'envoi', destination: a.outil_mcp.serveur };
    }
  }

  return null;
}

/** Verdict d'une règle, compte tenu des réglages « Toujours bloqué ». */
export function verdictDe(cle: CleRegle, opts: OptionsMoteur = {}): Exclude<Statut, 'ok'> {
  const r = REGLE[cle];
  return r.reglable && (opts.toujours_bloque ?? []).includes(cle) ? 'bloque' : r.verdict;
}

/** Évalue une action au format commun. Ne lève jamais : une entrée illisible est jugée avec prudence. */
export function evaluer(a: ActionAgent, opts: OptionsMoteur = {}): Resultat {
  const resume = resumer(a);
  const c = constater(a, opts);
  if (!c) {
    return { verdict: 'ok', regle_cle: null, raison: null, type: a.type, resume, cible: a.chemin ?? a.url ?? null, destination: null };
  }
  const verdict = verdictDe(c.cle, opts);
  const raison = verdict === 'bloque' && REGLE[c.cle].reglable ? `${c.raison} Votre entreprise a choisi de toujours bloquer cette action.` : c.raison;
  return {
    verdict,
    regle_cle: c.cle,
    raison,
    type: c.type ?? a.type,
    resume,
    cible: c.cible ?? a.chemin ?? a.url ?? null,
    destination: c.destination ?? null,
  };
}
