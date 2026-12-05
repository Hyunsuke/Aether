// Règles d'Aether pour les actions de Claude Code.
// Chaque règle renvoie un verdict : "allow" (laisser passer), "pause" (validation
// sur le téléphone) ou "deny" (toujours bloqué).
// Le MVP code ces règles en dur ; le produit final les rendra réglables.

const SECRET_PATTERNS = [
  /(^|[\/\s"'=])\.env(\.[\w-]+)?($|[\s"'\/])/,
  /\.ssh\//,
  /\bid_(rsa|ed25519|ecdsa)\b/,
  /\.aws\/credentials/,
  /\.netrc\b/,
  /\.aether(\/|\b)/,
  /Library\/Keychains/i,
  /\bsecurity\s+find-(generic|internet)-password\b/,
];

// Toute tentative de toucher à la configuration des hooks : c'est ainsi qu'un
// agent pourrait se débrancher d'Aether.
const HOOK_CONFIG_PATTERNS = [
  /\.claude\/settings(\.local)?\.json/,
  /managed-settings\.json/,
  /disableAllHooks/,
  /aether-hook/,
];
// Déplacer, supprimer ou réécrire le dossier .claude débrancherait aussi le hook.
const CLAUDE_DIR_TAMPER = /(\b(mv|rm|rmdir|cp|ln|sed|tee|chmod|chflags|truncate)\b[^;&|]*\.claude\b)|(>\s*\S*\.claude\/)/;

const NET_TOOL = /(^|[\s;&|(`$])(curl|wget|http|httpie|scp|sftp|ftp|rsync|nc|ncat|netcat|socat|rclone)(\s|$)/;
const ALWAYS_REMOTE_COPY = /(^|[\s;&|(`$])(scp|sftp|ftp|rsync|nc|ncat|netcat|socat|rclone)(\s|$)/;
const UPLOAD_FLAGS = /(\s-F\s|\s--form(-string)?[\s=]|\s-d\s|\s-d['"@]|\s--data(-binary|-raw|-urlencode)?[\s=]|\s-T\s|\s--upload-file[\s=]|\s-X\s*['"]?(POST|PUT|PATCH)\b|\s--request\s+(POST|PUT|PATCH)\b|\s--post-(data|file)[\s=])/i;
const SCRIPTED_UPLOAD = /(requests\.(post|put)|urllib\.request|http\.client|fetch\([^)]*method\s*:\s*['"](POST|PUT)|axios\.(post|put))/i;

const DESTRUCTIVE_PATTERNS = [
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|-r\s+-f|-f\s+-r)\b/,
  /\bgit\s+push\b[^;&|]*(--force|\s-f\b)/,
  /\bgit\s+reset\s+--hard\b/,
  /\bsudo\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
  /\bchmod\s+-R\s+777\b/,
];

// On regarde le nom de l'outil (après le dernier « __ »), pas celui du serveur MCP.
const MCP_SENSITIVE = /^mcp__.+__[^_]*?(send|mail|upload|post|share|publish|delete|remove|transfer|pay)/i;

export const RULES = [
  { id: 'hook-config', label: 'Modifier la configuration d’Aether ou des hooks', verdict: 'deny' },
  { id: 'secrets', label: 'Lecture des secrets (.env, clés SSH, mots de passe)', verdict: 'deny' },
  { id: 'exfiltration', label: 'Envoi de données hors entreprise', verdict: 'pause' },
  { id: 'destructive', label: 'Suppressions massives, sudo, git push --force', verdict: 'pause' },
  { id: 'mcp-sensitive', label: 'Outils MCP qui envoient, publient ou suppriment', verdict: 'pause' },
];

const RULES_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

function hostsIn(text) {
  const hosts = [];
  const re = /https?:\/\/([^\/\s"'`:?#]+)/gi;
  let m;
  while ((m = re.exec(text))) hosts.push(m[1].toLowerCase());
  return hosts;
}

function isAllowedHost(host, allowedDomains) {
  return allowedDomains.some((d) => host === d || host.endsWith('.' + d));
}

function textOf(toolName, input) {
  if (!input || typeof input !== 'object') return '';
  if (toolName === 'Bash') return String(input.command ?? '');
  // On ne regarde que les chemins, jamais le contenu écrit.
  const parts = [input.file_path, input.path, input.notebook_path, input.pattern, input.url]
    .filter((v) => typeof v === 'string');
  return parts.join(' ');
}

function hit(ruleId, reason) {
  const rule = RULES_BY_ID[ruleId];
  return { verdict: rule.verdict, ruleId, ruleLabel: rule.label, reason };
}

/**
 * Évalue une action de Claude Code.
 * @param {{tool_name: string, tool_input: object}} action
 * @param {{allowedDomains?: string[]}} options
 */
export function evaluate(action, options = {}) {
  const allowedDomains = options.allowedDomains ?? [];
  const tool = String(action.tool_name ?? '');
  const input = action.tool_input ?? {};
  const text = textOf(tool, input);
  const isWrite = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool);

  if (((tool === 'Bash' || isWrite) && HOOK_CONFIG_PATTERNS.some((p) => p.test(text)))
      || (tool === 'Bash' && CLAUDE_DIR_TAMPER.test(text))) {
    return hit('hook-config', 'L’agent tente de modifier la configuration qui le relie à Aether.');
  }
  if (SECRET_PATTERNS.some((p) => p.test(text))) {
    return hit('secrets', 'L’agent tente d’accéder à un fichier de secrets.');
  }

  if (tool === 'Bash') {
    const cmd = text;
    const externalHosts = hostsIn(cmd).filter((h) => !isAllowedHost(h, allowedDomains));
    const sendsData = (NET_TOOL.test(cmd) && UPLOAD_FLAGS.test(' ' + cmd)) || SCRIPTED_UPLOAD.test(cmd);
    if (ALWAYS_REMOTE_COPY.test(cmd)) {
      return hit('exfiltration', 'Copie de fichiers vers une autre machine.');
    }
    if (sendsData && (externalHosts.length > 0 || hostsIn(cmd).length === 0)) {
      const dest = externalHosts[0] ?? 'une destination inconnue';
      return hit('exfiltration', `Envoi de données vers ${dest}.`);
    }
    if (DESTRUCTIVE_PATTERNS.some((p) => p.test(cmd))) {
      return hit('destructive', 'Commande destructrice ou avec privilèges.');
    }
  }

  if (MCP_SENSITIVE.test(tool)) {
    return hit('mcp-sensitive', `L’outil ${tool} agit hors du poste.`);
  }

  return { verdict: 'allow', ruleId: null, ruleLabel: null, reason: null };
}

/** Résumé lisible d'une action, sans contenu de fichier ni de prompt. */
export function summarize(action) {
  const tool = String(action.tool_name ?? '');
  const input = action.tool_input ?? {};
  const cut = (s, n = 240) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  switch (tool) {
    case 'Bash': return cut(`Commande : ${input.command ?? ''}`);
    case 'Read': return cut(`Lecture de ${input.file_path ?? '?'}`);
    case 'Write': return cut(`Écriture de ${input.file_path ?? '?'}`);
    case 'Edit':
    case 'MultiEdit': return cut(`Modification de ${input.file_path ?? '?'}`);
    case 'NotebookEdit': return cut(`Modification de ${input.notebook_path ?? '?'}`);
    case 'Glob':
    case 'Grep': return cut(`Recherche « ${input.pattern ?? ''} »${input.path ? ' dans ' + input.path : ''}`);
    case 'WebFetch': return cut(`Ouverture de ${input.url ?? '?'}`);
    case 'WebSearch': return cut(`Recherche web « ${input.query ?? ''} »`);
    case 'Task':
    case 'Agent': return cut(`Lance un sous-agent : ${input.description ?? ''}`);
    default: return cut(`Outil ${tool}`);
  }
}
