// Secours : l'application ntfy (gratuite, sans compte), déjà utilisée par le MVP.
// Le texte part chez ntfy.sh : mêmes règles que les notifications web, jamais de contenu.

/** En-têtes HTTP : ASCII seulement, d'où l'encodage RFC 2047 du titre. */
const rfc2047 = (s: string) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;

export async function envoyerNtfy(
  sujet: string,
  m: { titre: string; texte: string; url: string },
  opts: { base?: string; fetchFn?: typeof fetch } = {},
): Promise<boolean> {
  const base = (opts.base ?? 'https://ntfy.sh').replace(/\/$/, '');
  try {
    const res = await (opts.fetchFn ?? fetch)(`${base}/${encodeURIComponent(sujet)}`, {
      method: 'POST',
      headers: { title: rfc2047(m.titre), priority: 'high', tags: 'warning', click: m.url },
      body: m.texte,
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
