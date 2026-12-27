// Tests de /api/ghl-lead : node --test test/   (GHL est simulé, rien n'est envoyé nulle part)
const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/ghl-lead');

let n = 0;
const ip = () => '10.9.' + Math.floor(++n / 250) + '.' + (n % 250);
function res0() { const r = { code: null, body: null, headers: {} }; r.status = (c) => { r.code = c; return r; }; r.json = (j) => { r.body = j; return r; }; r.setHeader = (k, v) => { r.headers[k] = v; }; return r; }
async function call(body, headers = {}, method = 'POST') {
  const r = res0();
  await handler({ method, headers: Object.assign({ 'content-type': 'application/json', 'x-forwarded-for': ip() }, headers), body }, r);
  return r;
}
let calls;
function mock(plan) {
  calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body), auth: opts.headers.Authorization });
    const p = plan(String(url));
    return { ok: p.status < 300, status: p.status, json: async () => p.json };
  };
}
const good = () => ({ prenom: 'Marie', nom: 'Tremblay', telephone: '450 802-9892', courriel: 'marie@example.com', message: 'Résidentiel, 6 fenêtres', projet: 'Résidentiel', campaign: 'c', adset: 'a', ad: 'x' });
const okPlan = (u) => u.endsWith('/contacts/upsert') ? { status: 201, json: { contact: { id: 'C1' } } } : u.endsWith('/opportunities/') ? { status: 201, json: { opportunity: { id: 'O1' } } } : { status: 201, json: {} };

test.beforeEach(() => { process.env.GHL_TOKEN = 'SECRET_TOKEN'; });

test('mauvaise méthode 405, origine étrangère 403, pas du JSON 415', async () => {
  assert.equal((await call(good(), {}, 'GET')).code, 405);
  assert.equal((await call(good(), { origin: 'https://evil.example' })).code, 403);
  assert.equal((await call(good(), { 'content-type': 'text/plain' })).code, 415);
});
test('non configurée : 503', async () => {
  delete process.env.GHL_TOKEN;
  assert.equal((await call(good())).code, 503);
});
test('sans courriel ni téléphone valide : 400, rien envoyé à GHL', async () => {
  mock(okPlan);
  const r = await call({ prenom: 'X', telephone: '123', courriel: 'pas-un-courriel' });
  assert.equal(r.code, 400); assert.equal(calls.length, 0);
});
test('cas normal : contact, opportunité dans Nouveau lead, note ; aucun message envoyé', async () => {
  mock(okPlan);
  const r = await call(good(), { origin: 'https://dvteinte.com' });
  assert.equal(r.code, 200); assert.deepEqual(r.body, { success: true });
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/contacts\/upsert$/);
  assert.equal(calls[0].body.phone, '+14508029892');
  assert.equal(calls[1].body.pipelineStageId, '9d920b72-21fb-4810-a04a-e4f0b5ad7f90');
  assert.equal(calls[1].body.contactId, 'C1');
  assert.match(calls[2].url, /\/contacts\/C1\/notes$/);
  assert.match(calls[2].body.body, /Résidentiel/);
  assert.ok(calls.every((c) => c.auth === 'Bearer SECRET_TOKEN'));
  assert.ok(!calls.some((c) => /conversations|messages/.test(c.url)));
});
test('client déjà dans le pipeline : succès, note ajoutée', async () => {
  mock((u) => u.endsWith('/opportunities/') ? { status: 400, json: { code: 'OPPORTUNITY_NO_DUPLICATE' } } : okPlan(u));
  const r = await call(good());
  assert.equal(r.code, 200); assert.equal(calls.length, 3);
  assert.match(calls[2].body.body, /déjà dans le pipeline/);
});
test('GHL refuse : 502 sans détail, le jeton ne fuit pas', async () => {
  mock((u) => ({ status: 401, json: { message: 'bad SECRET_TOKEN' } }));
  const r = await call(good());
  assert.equal(r.code, 502); assert.deepEqual(r.body, { success: false });
});
