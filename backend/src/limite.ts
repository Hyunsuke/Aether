// Tries per key (IP, email…) in a sliding window, kept in memory: enough for one service instance.
// shortcut: several instances behind a load balancer would each count apart; move to Postgres then.
const essais = new Map<string, number[]>();

/** Counts one try for `cle` and says whether it goes past `max` tries in `fenetreMs`. */
export function depasse(cle: string, max: number, fenetreMs: number, maintenant = Date.now()): boolean {
  const recents = (essais.get(cle) ?? []).filter((t) => t > maintenant - fenetreMs);
  recents.push(maintenant);
  essais.set(cle, recents);
  if (essais.size > 50_000) {
    // Forget the keys whose last try is old, so the map cannot grow without bound.
    for (const [k, ts] of essais) if (ts.at(-1)! <= maintenant - fenetreMs) essais.delete(k);
  }
  return recents.length > max;
}

/** For the tests: start again from zero. */
export function oublierEssais() {
  essais.clear();
}

export const QUINZE_MIN = 15 * 60_000;
export const TROP_D_ESSAIS = { erreur: 'Trop d’essais : réessayez dans quelques minutes.' };
