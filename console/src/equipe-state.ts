import type { Personne } from './types.ts';

export function hasEmail(personnes: Personne[], email: string): boolean {
  return personnes.some((person) => person.email.toLowerCase() === email.toLowerCase());
}

export function withCreatedPerson(personnes: Personne[], created: Personne): Personne[] {
  return personnes.some((person) => person.id === created.id) || hasEmail(personnes, created.email)
    ? personnes : [...personnes, created];
}
