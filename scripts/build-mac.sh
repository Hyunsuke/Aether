#!/bin/bash
# Compile l'application barre de menus et le hook, puis assemble build/Aether.app.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/mac"

echo "→ Compilation (release)…"
swift build -c release
BIN="$(swift build -c release --show-bin-path)"

APP="$ROOT/build/Aether.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
# Icône de l'app (dessinée par scripts/icone-mac.swift).
cp "$ROOT/mac/Resources/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
cp "$BIN/AetherBar" "$APP/Contents/MacOS/AetherBar"
# Le hook voyage aussi dans l'app : téléchargée seule (sans install.sh), elle l'installe elle-même.
cp "$BIN/aether-hook" "$APP/Contents/MacOS/aether-hook"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Aether</string>
  <key>CFBundleDisplayName</key><string>Aether</string>
  <key>CFBundleIdentifier</key><string>fr.aether.mvp</string>
  <key>CFBundleExecutable</key><string>AetherBar</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>CFBundleURLTypes</key>
  <array><dict>
    <key>CFBundleURLName</key><string>fr.aether.rejoindre</string>
    <key>CFBundleURLSchemes</key><array><string>aether</string></array>
  </dict></array>
</dict>
</plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1 || true

mkdir -p "$HOME/.aether/bin"
cp "$BIN/aether-hook" "$HOME/.aether/bin/aether-hook"
chmod 755 "$HOME/.aether/bin/aether-hook"

echo "✓ Application : $APP"
echo "✓ Hook       : $HOME/.aether/bin/aether-hook"
