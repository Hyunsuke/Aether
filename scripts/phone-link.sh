#!/bin/bash
# Affiche le lien de la page téléphone pour le réseau actuel et le copie dans le presse-papiers.
# À relancer après chaque changement de réseau (Wi-Fi, partage de connexion…).
set -euo pipefail
PORT="${AETHER_PORT:-4747}"
CONFIG="${AETHER_HOME:-$HOME/.aether}/config.json"

IFACE="$(route -n get default 2>/dev/null | awk '/interface:/ {print $2}')"
IFACE="${IFACE:-en0}"
IP="$(ipconfig getifaddr "$IFACE" 2>/dev/null || true)"
case "$IP" in
  ""|192.0.0.*|169.254.*)
    # Partage de connexion en IPv6 : on prend l'adresse IPv6 stable du Mac.
    V6="$(ifconfig "$IFACE" | awk '/inet6/ && /autoconf/ && /secured/ && !/temporary/ && !/clat/ {print $2; exit}')"
    [ -z "$V6" ] && V6="$(ifconfig "$IFACE" | awk '/inet6/ && !/fe80/ && !/clat/ {print $2; exit}')"
    IP="${V6:+[$V6]}"
    ;;
esac
if [ -z "$IP" ]; then
  echo "Pas d'adresse réseau : le Mac est-il connecté au Wi-Fi ou au partage de connexion ?" >&2
  exit 1
fi
if [ ! -f "$CONFIG" ]; then
  echo "Aether n'est pas configuré : lancez d'abord « node server/index.mjs »." >&2
  exit 1
fi
TOKEN="$(node -e "console.log(require(process.argv[1]).token)" "$CONFIG")"
URL="http://$IP:$PORT/phone?k=$TOKEN"

if curl -s -o /dev/null --max-time 2 "http://$IP:$PORT/phone"; then
  echo "✓ Serveur joignable sur $IP"
else
  echo "⚠ Le serveur ne répond pas sur $IP:$PORT : lancez « node server/index.mjs »." >&2
fi
echo "$URL"
printf '%s' "$URL" | pbcopy
echo "(lien copié dans le presse-papiers)"
