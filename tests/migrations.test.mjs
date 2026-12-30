import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const folder = new URL('../migrations/', import.meta.url);
const files = readdirSync(folder).sort(), sql = files.map(file => readFileSync(new URL(file, folder), 'utf8')).join('\n').replace(/--.*$/gm, '');

test('every table is locked to signed-in people and their own rows', () => {
  const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map(match => match[1]);
  assert.ok(tables.includes('coach_teams') && tables.includes('accounts'));
  for (const table of tables) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`), table);
    const policies = [...sql.matchAll(new RegExp(`create policy \\w+ on public\\.${table}[^;]+;`, 'g'))].map(match => match[0]);
    assert.ok(policies.length, table);
    for (const policy of policies) {
      assert.match(policy, /to authenticated/, table);
      assert.match(policy, /auth\.uid\(\)/, table);
    }
  }
  assert.doesNotMatch(sql, /to anon|using\s*\(true\)|disable row level security/i);
});
test('migrations have names AWS accepts', () => files.forEach(file => assert.match(file, /^\d{14}_\w+\.sql$/)));
