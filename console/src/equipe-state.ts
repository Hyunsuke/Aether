import type { Personne, Role } from './types.ts';

export function hasEmail(personnes: Personne[], email: string): boolean {
  return personnes.some((person) => person.email.toLowerCase() === email.toLowerCase());
}

export function withCreatedPerson(personnes: Personne[], created: Personne): Personne[] {
  return personnes.some((person) => person.id === created.id) || hasEmail(personnes, created.email)
    ? personnes : [...personnes, created];
}

/** Ce qu'on dit après l'ajout d'une personne : l'e-mail d'invitation est-il parti, et sinon que faire. */
export function messageAjout(nom: string, role: Role, invitationEnvoyee: boolean): string {
  if (role === 'salarie') {
    return invitationEnvoyee
      ? `${nom} a reçu un e-mail d'invitation : il ouvre le lien sur son Mac et suit les étapes.`
      : `${nom} est ajouté, mais l'e-mail d'invitation n'est pas parti. Préparez un lien dans Ordinateurs → « Installer Aether sur un Mac » et envoyez-le-lui.`;
  }
  if (role === 'prestataire') return `${nom} est ajouté comme prestataire. Préparez le code d'installation pour qu'il installe Aether sur vos Mac.`;
  return `${nom} est ajouté. Pour installer Aether sur son Mac, préparez un lien dans Ordinateurs → « Installer Aether sur un Mac ».`;
}
