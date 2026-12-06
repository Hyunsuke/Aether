#!/bin/bash
# Fabrique les archives de release, universelles (Mac Intel et Apple) :
#   Aether-mac.zip  Aether.app et aether-hook, pour install.sh
#   Aether.zip      Aether.app seule (le hook est dedans), à télécharger depuis un navigateur
#   aether-scan     le scan gratuit (page /scan du site), à lancer depuis le Terminal ; n'installe rien
#
#   distribution/construire-mac.sh [version]   → build/release/ : Aether-mac.zip, Aether.zip, aether-scan, install.sh, SHA256SUMS
#
# AETHER_SERVEUR (facultatif) : adresse du serveur par défaut inscrite dans install.sh,
# pour que « curl … | bash -s -- --jeton … » suffise.
#
# Part de la même compilation que les développeurs (scripts/build-mac.sh, inchangé), puis ajoute
# l'autre architecture. Utilisé par .github/workflows/release.yml ; marche aussi sur un Mac.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-0.0.0-local}"
SORTIE="$ROOT/build/release"

# build-mac.sh copie aussi le hook dans ~/.aether/bin : on le fait travailler dans un dossier à part
# pour ne pas toucher l'installation de la personne qui lance ce script.
TRAVAIL="$(mktemp -d)"
trap 'rm -rf "$TRAVAIL"' EXIT
HOME="$TRAVAIL" "$ROOT/scripts/build-mac.sh"
APP="$ROOT/build/Aether.app"
HOOK="$TRAVAIL/.aether/bin/aether-hook"

natif="$(uname -m)"
autre="$([ "$natif" = "arm64" ] && echo x86_64 || echo arm64)"
echo "→ Compilation pour $autre (en plus de $natif)…"
(cd "$ROOT/mac" && swift build -c release --arch "$autre")
BIN_AUTRE="$(cd "$ROOT/mac" && swift build -c release --arch "$autre" --show-bin-path)"

lipo -create "$APP/Contents/MacOS/AetherBar" "$BIN_AUTRE/AetherBar" -output "$TRAVAIL/AetherBar"
lipo -create "$HOOK" "$BIN_AUTRE/aether-hook" -output "$TRAVAIL/aether-hook"
BIN_NATIF="$(cd "$ROOT/mac" && swift build -c release --show-bin-path)"
lipo -create "$BIN_NATIF/aether-scan" "$BIN_AUTRE/aether-scan" -output "$TRAVAIL/aether-scan"
mv "$TRAVAIL/AetherBar" "$APP/Contents/MacOS/AetherBar"
cp "$TRAVAIL/aether-hook" "$APP/Contents/MacOS/aether-hook"

# Numéro de version visible dans « À propos » et lu par la mise à jour.
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${VERSION#v}" "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${VERSION#v}" "$APP/Contents/Info.plist"
# Le service par défaut de l'app (« Se connecter », « Créer un compte ») : celui de la release.
if [ -n "${AETHER_SERVEUR:-}" ]; then
  /usr/libexec/PlistBuddy -c "Add :AetherServeur string ${AETHER_SERVEUR}" "$APP/Contents/Info.plist"
fi

# Signature ad hoc (sans compte Apple Developer) : obligatoire pour les Mac Apple.
# Le hook d'abord : la signature de l'app couvre ce qu'elle contient.
codesign --force --sign - "$TRAVAIL/aether-hook"
codesign --force --sign - "$TRAVAIL/aether-scan"
codesign --force --sign - "$APP/Contents/MacOS/aether-hook"
codesign --force --sign - "$APP"

rm -rf "$SORTIE"
mkdir -p "$SORTIE/archive"
ditto "$APP" "$SORTIE/archive/Aether.app"
cp "$TRAVAIL/aether-hook" "$SORTIE/archive/aether-hook"
(cd "$SORTIE/archive" && ditto -c -k . "$SORTIE/Aether-mac.zip")
rm -rf "$SORTIE/archive"
(cd "$(dirname "$APP")" && ditto -c -k --keepParent Aether.app "$SORTIE/Aether.zip")
cp "$TRAVAIL/aether-scan" "$SORTIE/aether-scan"
chmod 755 "$SORTIE/aether-scan"
sed "s#__AETHER_SERVEUR_PAR_DEFAUT__#${AETHER_SERVEUR:-}#" "$ROOT/distribution/install.sh" > "$SORTIE/install.sh"
chmod 755 "$SORTIE/install.sh"
(cd "$SORTIE" && shasum -a 256 Aether-mac.zip Aether.zip aether-scan install.sh > SHA256SUMS)

echo "✓ $SORTIE/Aether-mac.zip ($(lipo -archs "$APP/Contents/MacOS/AetherBar"), version ${VERSION#v})"
