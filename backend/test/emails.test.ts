import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db, org, personne } from './helpers.ts';
import { codeVerification, envoyerEmail, envoyes, invitationSalarie } from '../src/emails.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

test('adding an employee emails the install link and the note; the note link confirms reading', async () => {
  const o = await org('Cabinet Morel Expertise');
  const claire = await personne(o, 'dirigeant');
  await db.query("UPDATE personnes SET nom = 'Claire Morel' WHERE id = $1", [claire.id]);
  envoyes.length = 0;
  const add = (nom: string, email: string, role: string) =>
    app.inject({ method: 'POST', url: `/v1/personnes?organisation_id=${o}`, headers: claire.headers, payload: { nom, email, role } });

  const julie = (await add('Julie Fabre', 'julie@morel.example', 'salarie')).json();
  assert.equal(envoyes.length, 1);
  const m = envoyes[0];
  assert.equal(m.a, 'julie@morel.example');
  assert.equal(m.sujet, 'Cabinet Morel Expertise installe Aether sur votre ordinateur');
  assert.match(m.texte, /^Bonjour Julie,/);
  assert.match(m.texte, /Claire Morel protège/);

  // The install link enrolls a workstation in this organisation.
  const code = new URL(m.lien!).searchParams.get('code');
  const enrol = await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: code, nom: 'Mac de Julie', systeme: 'macOS' } });
  assert.equal(enrol.statusCode, 201);

  // The note link carries the code that confirms reading.
  const note = new URL(m.texte.match(/https?:\/\/\S+\/note\?\S+/)![0]);
  assert.equal(note.searchParams.get('personne'), julie.id);
  const lu = await app.inject({ method: 'POST', url: `/v1/personnes/${julie.id}/note-lue?code=${note.searchParams.get('code')}` });
  assert.equal(lu.statusCode, 204);

  await add('Paul Associé', 'paul@morel.example', 'associe');
  assert.equal(envoyes.length, 1, 'only employees get the invitation');
});

test('html escapes names and keeps the link', () => {
  const m = invitationSalarie({ a: 'x@x.example', prenom: '<b>Jo</b>', dirigeant: 'A', organisation: 'O & fils', lienInstallation: 'https://c.example/installer?code=A&b=1', lienNote: 'https://c.example/note' });
  assert.match(m.sujet, /O & fils/);
  assert.match(codeVerification('x@x.example', '482913').sujet, /^482913 /);
});

test('Brevo: payload, success, refusal and network failure', async () => {
  const fetchAvant = globalThis.fetch;
  process.env.BREVO_API_KEY = 'cle-de-test';
  process.env.EMAIL_EXPEDITEUR = 'aether@demo.example';
  const appels: { url: string; init: RequestInit }[] = [];
  let reponse: () => Promise<Response> = async () => new Response('{}', { status: 201 });
  globalThis.fetch = (async (url: string, init: RequestInit) => { appels.push({ url, init }); return reponse(); }) as typeof fetch;
  try {
    const m = { a: 'claire@morel.example', sujet: 'Sujet', texte: 'Bonjour <Claire>\n\nSuite', lien: 'https://c.example/x' };
    assert.equal(await envoyerEmail(m), true);
    const corps = JSON.parse(appels[0].init.body as string);
    assert.equal(appels[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal((appels[0].init.headers as Record<string, string>)['api-key'], 'cle-de-test');
    assert.deepEqual(corps.to, [{ email: 'claire@morel.example' }]);
    assert.equal(corps.sender.email, 'aether@demo.example');
    assert.match(corps.htmlContent, /Bonjour &#60;Claire&#62;/);
    assert.match(corps.htmlContent, /href="https:\/\/c.example\/x"/);
    assert.match(corps.textContent, /https:\/\/c.example\/x$/);

    reponse = async () => new Response('{"message":"sender not verified"}', { status: 400 });
    assert.equal(await envoyerEmail(m), false);
    reponse = async () => { throw new Error('réseau coupé'); };
    assert.equal(await envoyerEmail(m), false);
  } finally {
    globalThis.fetch = fetchAvant;
    delete process.env.BREVO_API_KEY;
    delete process.env.EMAIL_EXPEDITEUR;
  }
});
