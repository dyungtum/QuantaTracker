import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const startup = readFileSync(new URL('../src/startup.js', import.meta.url), 'utf8');
class Storage {
  getItem(key) { return this[key] ?? null; }
  setItem(key, value) { this[key] = value; }
  removeItem(key) { delete this[key]; }
}
function boot(localStorage, sessionStorage = new Storage()) {
  runInNewContext(startup, { window: { localStorage, sessionStorage }, addEventListener() {} });
}
test('existing games and drafts follow the new name on the same origin', () => {
  const local = new Storage(), session = new Storage();
  local['fieldhouse-quick'] = 'saved score';
  local['fieldhouse-registration-draft:player:event'] = 'draft';
  local['fieldhouse-unrelated'] = 'other';
  session['fieldhouse-selected-game'] = 'g2';
  boot(local, session);
  boot(local, session);
  assert.equal(local['quantatracker-quick'], 'saved score');
  assert.equal(local['fieldhouse-quick'], undefined);
  assert.equal(local['quantatracker-registration-draft:player:event'], 'draft');
  assert.equal(local['fieldhouse-unrelated'], 'other');
  assert.equal(session['quantatracker-selected-game'], 'g2');
});
test('an existing score wins and a storage error preserves the original', () => {
  const local = new Storage();
  local['fieldhouse-quick'] = 'previous';
  local['quantatracker-quick'] = 'current';
  local['fieldhouse-prototype-draft'] = 'unsaved';
  local.setItem = () => { throw new Error('Storage full'); };
  boot(local);
  assert.equal(local['quantatracker-quick'], 'current');
  assert.equal(local['fieldhouse-prototype-draft'], 'unsaved');
});
