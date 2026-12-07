// Présélection du « Problème principal » via ?probleme= : node --test test/probleme.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const code = src.split('/* probleme:debut')[1].split('/* probleme:fin */')[0].replace(/^[^\n]*\n/, '');
const goalFromQuery = new Function(code + '\nreturn goalFromQuery;')();
const CHIPS = ['Chaleur', 'Intimité', 'UV', 'Éblouissement', 'Plusieurs', 'Je ne sais pas'];

test('les 4 valeurs prévues présélectionnent le bon choix', () => {
  assert.equal(goalFromQuery('?probleme=chaleur', CHIPS), 0);
  assert.equal(goalFromQuery('?probleme=intimite', CHIPS), 1);
  assert.equal(goalFromQuery('?probleme=uv', CHIPS), 2);
  assert.equal(goalFromQuery('?probleme=eblouissement', CHIPS), 3);
});
test('majuscules, accents et autres paramètres acceptés', () => {
  assert.equal(goalFromQuery('?c=pub&probleme=Intimit%C3%A9&a=1', CHIPS), 1);
  assert.equal(goalFromQuery('?probleme=UV', CHIPS), 2);
});
test('sans paramètre ou valeur inconnue : rien de présélectionné', () => {
  assert.equal(goalFromQuery('', CHIPS), -1);
  assert.equal(goalFromQuery('?c=intimite', CHIPS), -1);
  assert.equal(goalFromQuery('?probleme=plusieurs', CHIPS), -1);
  assert.equal(goalFromQuery('?probleme=<script>', CHIPS), -1);
});
