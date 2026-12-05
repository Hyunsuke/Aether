// Heures calmes (issue #33) : par défaut de 19 h à 8 h et le week-end, à l'heure de
// l'organisation (Europe/Paris par défaut, changements d'heure compris).

import type { HeuresCalmes } from './types.ts';

const JOURS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };

function local(date: Date, fuseau: string): { jour: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const p = (t: string) => parts.find((x) => x.type === t)!.value;
  return { jour: JOURS[p('weekday')], minutes: Number(p('hour')) * 60 + Number(p('minute')) };
}

const enMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export function dansHeuresCalmes(date: Date, hc: HeuresCalmes | null, fuseau = 'Europe/Paris'): boolean {
  if (!hc) return false;
  const { jour, minutes } = local(date, fuseau);
  if (hc.week_end && (jour === 6 || jour === 0)) return true;
  const debut = enMinutes(hc.debut);
  const fin = enMinutes(hc.fin);
  if (debut === fin) return false;
  return debut > fin ? minutes >= debut || minutes < fin : minutes >= debut && minutes < fin;
}

/** Premier instant après `date` hors des heures calmes (le « matin »). `date` si on n'y est pas. */
export function finDesHeuresCalmes(date: Date, hc: HeuresCalmes | null, fuseau = 'Europe/Paris'): Date {
  if (!dansHeuresCalmes(date, hc, fuseau)) return date;
  // Pas d'une minute, arrondi à la minute : simple et juste aux changements d'heure. 4 jours au plus.
  let t = Math.ceil(date.getTime() / 60_000) * 60_000;
  for (let i = 0; i < 4 * 24 * 60; i++, t += 60_000) {
    if (!dansHeuresCalmes(new Date(t), hc, fuseau)) return new Date(t);
  }
  return date; // réglage incohérent (calme en permanence) : on ne retient pas indéfiniment
}

/** « 8 h », « 8 h 30 », « lundi 8 h » : quand le responsable pourra répondre. */
export function quandLeMatin(matin: Date, maintenant: Date, fuseau = 'Europe/Paris'): string {
  const heure = new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, hour: 'numeric', minute: '2-digit' }).format(matin).replace(/:00$/, '').replace(':', ' h ').replace(/^(\d+)$/, '$1 h');
  const jour = (d: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, weekday: 'long' }).format(d);
  const demain = new Date(maintenant.getTime() + 24 * 3600_000);
  if (jour(matin) === jour(maintenant) || jour(matin) === jour(demain)) return heure;
  return `${jour(matin)} ${heure}`;
}
