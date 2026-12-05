#!/usr/bin/env python3
"""Faux « agent maison » pour la démo d'Aether.

Il ouvre une connexion chiffrée vers api.openai.com et la garde ouverte deux minutes,
comme le ferait un script d'IA que personne n'a déclaré. Il n'envoie aucune donnée,
n'a besoin d'aucune clé et ne lit aucun fichier.

Usage : python3 scripts/agent.py
"""
import socket
import ssl
import time

HOST = "api.openai.com"
DURATION = 120

ctx = ssl.create_default_context()
with socket.create_connection((HOST, 443), timeout=10) as raw:
    with ctx.wrap_socket(raw, server_hostname=HOST) as conn:
        print(f"agent.py : connecté à {HOST}, connexion gardée ouverte {DURATION} s.")
        print("Cliquez sur « Analyser » dans Aether. Ctrl+C pour arrêter.")
        try:
            time.sleep(DURATION)
        except KeyboardInterrupt:
            pass
print("agent.py : terminé.")
