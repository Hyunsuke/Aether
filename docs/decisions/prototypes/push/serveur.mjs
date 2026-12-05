// Prototype : sert la page, enregistre les abonnements, envoie une alerte de test.
//   npm install && npm run cles      (une fois)
//   node serveur.mjs                 (sert la page sur http://localhost:8443)
//   node serveur.mjs --envoyer       (envoie une alerte de test à tous les abonnés)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '../../../..');
const cles = JSON.parse(fs.readFileSync(path.join(ICI, 'cles-vapid.json'), 'utf8'));
webpush.setVapidDetails('mailto:demo@aether.example', cles.publicKey, cles.privateKey);
const FICHIER_ABONNES = path.join(ICI, 'abonnes.json');
const abonnes = fs.existsSync(FICHIER_ABONNES) ? JSON.parse(fs.readFileSync(FICHIER_ABONNES, 'utf8')) : [];

if (process.argv.includes('--envoyer')) {
  const message = JSON.stringify({
    titre: 'Aether : une action attend votre accord',
    texte: 'L’assistant de Julie veut envoyer un fichier à l’extérieur.',
    url: '/', tag: 'test',
  });
  for (const a of abonnes) {
    try { await webpush.sendNotification(a, message); console.log('envoyé'); }
    catch (e) { console.log('échec', e.statusCode, e.body); }
  }
  process.exit(0);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/cle') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ cle: cles.publicKey })); }
  if (url.pathname === '/abonner' && req.method === 'POST') {
    let corps = ''; req.on('data', (c) => (corps += c));
    req.on('end', () => { abonnes.push(JSON.parse(corps)); fs.writeFileSync(FICHIER_ABONNES, JSON.stringify(abonnes)); res.writeHead(201); res.end(); });
    return;
  }
  const fichier = url.pathname === '/' ? path.join(ICI, 'index.html')
    : url.pathname.startsWith('/ui/') ? path.join(RACINE, url.pathname)
    : url.pathname === '/logo.svg' ? path.join(RACINE, 'ui/logo.svg')
    : path.join(ICI, path.basename(url.pathname));
  if (!fs.existsSync(fichier)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(fichier)] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(fichier));
}).listen(8443, () => console.log('Prototype des alertes : http://localhost:8443'));
