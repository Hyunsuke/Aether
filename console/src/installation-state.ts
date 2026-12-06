// Installer Aether sur un Mac : adresses et commandes, partagées par la console et la page /installer.

const RELEASE = 'https://github.com/Hyunsuke/Aether/releases/latest/download';

/** Le script d'installation de la dernière release (distribution/install.sh). */
export const INSTALL_URL = `${RELEASE}/install.sh`;

/** L'app seule, à télécharger depuis un navigateur (le hook est dedans, elle s'installe elle-même). */
export const APP_URL = `${RELEASE}/Aether.zip`;

/** Pour son propre Mac : sans code, on se connecte ensuite avec son compte. */
export const COMMANDE_SIMPLE = `curl -fsSL ${INSTALL_URL} | bash`;

/** La commande qui installe et relie le Mac à l'entreprise d'un coup. */
export function commandeInstallation(code: string): string {
  return `curl -fsSL ${INSTALL_URL} | bash -s -- --code ${code}`;
}

/** Ouvre l'app installée et relie le Mac avec ce code. */
export function lienRejoindre(code: string): string {
  return `aether://rejoindre?code=${encodeURIComponent(code)}`;
}

/** Un code d'installation : lettres, chiffres et tirets (ex. MOREL-7K2QX9AB). */
export function codeValide(code: string | null): code is string {
  return !!code && /^[A-Z0-9-]{4,40}$/i.test(code);
}
