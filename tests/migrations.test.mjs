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
    if (table === 'exposure_links') {
      // Keys: no rule lets a browser in, and nothing is granted to one.
      assert.equal(policies.length, 0);
      assert.match(sql, /revoke all on public\.exposure_links from public, anon, authenticated;/);
      assert.deepEqual([...sql.matchAll(/grant [^;]*exposure_links to ([^;]+);/g)].map(match => match[1]), ['service_role']);
      continue;
    }
    assert.ok(policies.length, table);
    for (const policy of policies) {
      assert.match(policy, /to authenticated/, table);
      assert.match(policy, /auth\.uid\(\)/, table);
    }
  }
  // Someone without an account can look up one thing: the team a coach's link is for.
  const open = 'grant execute on function public.team_invite(text) to anon, authenticated;';
  assert.ok(sql.includes(open));
  assert.doesNotMatch(sql.replace(open, ''), /to anon|using\s*\(true\)|disable row level security/i);
});
test('migrations have names AWS accepts', () => files.forEach(file => assert.match(file, /^\d{14}_\w+\.sql$/)));
test('a function that skips the row rules says who can call it', () => {
  const functions = [...sql.matchAll(/create function public\.(\w+)[\s\S]*?\$\$/g)];
  assert.ok(functions.length >= 3);
  for (const [text, name] of functions) {
    assert.match(text, /security definer set search_path=''/, name);
    assert.match(sql, new RegExp(`revoke all on function [^;]*public\\.${name}\\([^;]*from public, anon, authenticated`), name);
  }
});
