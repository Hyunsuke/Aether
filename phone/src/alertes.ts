// Abonnement aux notifications web (docs/decisions/alertes-telephone.md).
// Sur iPhone : la page doit être ouverte depuis l'écran d'accueil, et la demande doit suivre
// un toucher sur un bouton.

import type { Api } from './api.ts';

export type EtatAlertes = 'actives' | 'a_activer' | 'refusees' | 'ecran_accueil' | 'impossible';

const surIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const installee = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export async function etatAlertes(): Promise<EtatAlertes> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return surIphone() && !installee() ? 'ecran_accueil' : 'impossible';
  }
  if (Notification.permission === 'denied') return 'refusees';
  const reg = await navigator.serviceWorker.getRegistration();
  const abo = await reg?.pushManager.getSubscription();
  return abo && Notification.permission === 'granted' ? 'actives' : 'a_activer';
}

function cleEnOctets(base64url: string): Uint8Array {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const brut = atob(b64);
  const out = new Uint8Array(brut.length);
  for (let i = 0; i < brut.length; i++) out[i] = brut.charCodeAt(i);
  return out;
}

/** À appeler depuis le toucher sur « Recevoir les alertes ». */
export async function activerAlertes(api: Api): Promise<EtatAlertes> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'refusees';
  const reg = await navigator.serviceWorker.ready;
  const { cle } = await api.clePublique();
  const abo = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle) }));
  await api.abonner(abo.toJSON());
  return 'actives';
}
