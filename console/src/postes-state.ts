import type { Personne, Poste } from './types.ts';

export type SignalsAwaited = Record<string, string>;
const key = (organisationId: string) => `aether_console_signaux_attendus_${organisationId}`;

export function readSignalsAwaited(storage: Storage, organisationId: string): SignalsAwaited {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key(organisationId)) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, value]) => id && typeof value === 'string' && !Number.isNaN(Date.parse(value))));
  } catch { return {}; }
}

export function saveSignalsAwaited(storage: Storage, organisationId: string, signals: SignalsAwaited): void {
  storage.setItem(key(organisationId), JSON.stringify(signals));
}

export function withoutAwaitedSignal(signals: SignalsAwaited, posteId: string): SignalsAwaited {
  if (!(posteId in signals)) return signals;
  const updated = { ...signals };
  delete updated[posteId];
  return updated;
}

export function reconcileSignalsAwaited(signals: SignalsAwaited, postes: readonly Poste[]): SignalsAwaited {
  const byId = new Map(postes.map((poste) => [poste.id, poste]));
  return Object.fromEntries(Object.entries(signals).filter(([id, since]) => {
    const poste = byId.get(id);
    return poste && poste.etat !== 'retire' && poste.etat !== 'en_conge' && (!poste.dernier_signal_le || Date.parse(poste.dernier_signal_le) <= Date.parse(since));
  }));
}

export function posteStatus(poste: Poste, awaitingSince?: string): { label: 'OK' | 'À regarder' | 'Aether arrêté'; detail: string; className: string } {
  if (poste.etat === 'retire') return { label: 'À regarder', detail: 'Ordinateur retiré du suivi', className: 'ae-statut--a-regarder' };
  if (poste.etat === 'aether_arrete') return { label: 'Aether arrêté', detail: 'Aether est arrêté sur cet ordinateur', className: 'ae-statut--bloque' };
  if (poste.etat === 'en_conge') return { label: 'À regarder', detail: 'Alertes en pause pendant le congé', className: 'ae-statut--a-regarder' };
  if (poste.protection_suspendue) return { label: 'À regarder', detail: 'Aether suspendu par le dirigeant : les actions des IA ne sont pas vérifiées', className: 'ae-statut--a-regarder' };
  if (awaitingSince && (!poste.dernier_signal_le || Date.parse(poste.dernier_signal_le) <= Date.parse(awaitingSince))) return { label: 'À regarder', detail: 'Fin de congé enregistrée ; en attente d’un nouveau signal', className: 'ae-statut--a-regarder' };
  if (poste.etat === 'actif' && poste.dernier_signal_le) return { label: 'OK', detail: 'Aether est indiqué actif par le service', className: 'ae-statut--ok' };
  return { label: 'À regarder', detail: 'État de cet ordinateur à vérifier', className: 'ae-statut--a-regarder' };
}

export function validVacationDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < today) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// ---------------------------------------------------------------- vue d'ensemble du parc

export type EtatParc = 'aether_arrete' | 'silencieux' | 'eteint' | 'pas_relie' | 'suspendu' | 'en_conge' | 'actif';

export interface LigneParc {
  cle: string;
  personne: string;
  /** null : la personne n'a pas encore relié d'ordinateur. */
  ordinateur: string | null;
  etat: EtatParc;
  libelle: string;
  detail: string;
  className: string;
  /** null quand il n'y a pas d'ordinateur. */
  claudeCode: boolean | null;
  version: string | null;
  dernierSignal: string | null;
}

export interface VueParc {
  lignes: LigneParc[];
  relies: number;
  actifs: number;
  inactifs: number;
  pasRelies: number;
}

const ORDRE: EtatParc[] = ['aether_arrete', 'silencieux', 'eteint', 'pas_relie', 'suspendu', 'en_conge', 'actif'];

const LIBELLES: Record<EtatParc, { libelle: string; detail: string; className: string }> = {
  actif: { libelle: 'Actif', detail: 'Relié, a donné des nouvelles dans la dernière heure', className: 'ae-statut--ok' },
  suspendu: { libelle: 'Suspendu', detail: 'Relié, mais Aether est suspendu par la direction', className: 'ae-statut--a-regarder' },
  en_conge: { libelle: 'En congé', detail: 'Relié, alertes en pause pendant le congé', className: 'ae-statut--a-regarder' },
  eteint: { libelle: 'Éteint', detail: 'Relié, pas de nouvelles depuis plus d’une heure (ordinateur éteint ou hors ligne)', className: 'ae-statut--a-regarder' },
  silencieux: { libelle: 'Silencieux', detail: 'Relié, pas de nouvelles depuis 3 jours ouvrés', className: 'ae-statut--bloque' },
  aether_arrete: { libelle: 'Aether arrêté', detail: 'Aether a été quitté ou désinstallé sur cet ordinateur', className: 'ae-statut--bloque' },
  pas_relie: { libelle: 'Pas encore relié', detail: 'Aucun ordinateur relié : envoyez-lui un lien d’installation', className: 'ae-statut--a-regarder' },
};

function etatParc(poste: Poste): EtatParc {
  if (poste.etat === 'aether_arrete' || poste.etat === 'en_conge' || poste.etat === 'silencieux' || poste.etat === 'eteint') return poste.etat;
  return poste.protection_suspendue ? 'suspendu' : 'actif';
}

/** Tous les ordinateurs reliés (hors retirés), puis les personnes qui n'en ont pas encore : les problèmes d'abord. */
export function vueParc(people: readonly Personne[], postes: readonly Poste[]): VueParc {
  const suivis = postes.filter((poste) => poste.etat !== 'retire');
  const avecPoste = new Set(suivis.map((poste) => poste.personne?.id).filter(Boolean));
  const lignes: LigneParc[] = [
    ...suivis.map((poste) => {
      const etat = etatParc(poste);
      return {
        cle: poste.id, personne: poste.personne?.nom ?? 'Utilisateur non attribué', ordinateur: poste.nom, etat, ...LIBELLES[etat],
        claudeCode: poste.agents_branches.includes('claude-code'), version: poste.version_agent || null, dernierSignal: poste.dernier_signal_le,
      };
    }),
    ...people.filter((person) => person.role !== 'prestataire' && !avecPoste.has(person.id)).map((person) => ({
      cle: `personne-${person.id}`, personne: person.nom, ordinateur: null, etat: 'pas_relie' as const, ...LIBELLES.pas_relie,
      claudeCode: null, version: null, dernierSignal: null,
    })),
  ];
  lignes.sort((a, b) => ORDRE.indexOf(a.etat) - ORDRE.indexOf(b.etat) || a.personne.localeCompare(b.personne, 'fr'));
  return {
    lignes,
    relies: suivis.length,
    actifs: lignes.filter((ligne) => ligne.etat === 'actif' || ligne.etat === 'suspendu').length,
    inactifs: lignes.filter((ligne) => ligne.etat === 'eteint' || ligne.etat === 'silencieux' || ligne.etat === 'aether_arrete').length,
    pasRelies: lignes.filter((ligne) => ligne.etat === 'pas_relie').length,
  };
}

/** « à l'instant », « il y a 12 min », « il y a 3 h », « il y a 2 j ». */
export function depuis(iso: string | null, maintenant = Date.now()): string {
  if (!iso) return 'jamais';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const min = Math.max(0, Math.floor((maintenant - t) / 60_000));
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.floor(min / 60)} h`;
  return `il y a ${Math.floor(min / 1440)} j`;
}
