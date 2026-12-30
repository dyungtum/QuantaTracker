// DESIGN.md is what people and AI assistants read before designing. Its colors must be the ones the site uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const guide = read('DESIGN.md');
const css = read('assets/quantatracker.css');
const long = hex => hex.toLowerCase().replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
const inUse = name => {
  const value = css.match(new RegExp('\\n  ' + name + ': ([^;]+);'))?.[1];
  assert.ok(value, `${name} is in DESIGN.md but not in assets/quantatracker.css`);
  return (value.match(/#[0-9a-f]{3,6}\b/gi) || []).map(long);
};

test('the colors in DESIGN.md match the site', () => {
  const colors = [...guide.matchAll(/^\| [^|]+ \| `(#\w+)` \| `(--[\w-]+)` \|/gm)];
  const surfaces = [...guide.matchAll(/^\| [^|]+ \| `(#\w+)` \| `(#\w+)` \| `(--[\w-]+)` \|/gm)];
  assert.ok(colors.length >= 10 && surfaces.length >= 3, 'the color tables in DESIGN.md have changed shape');
  for (const [, hex, name] of colors) assert.equal(inUse(name)[0], long(hex), name);
  for (const [, light, dark, name] of surfaces) assert.deepEqual(inUse(name), [long(light), long(dark)], name);
});

test('AI assistants are sent to DESIGN.md first', () => {
  assert.match(read('CLAUDE.md'), /@AGENTS\.md/);
  assert.match(read('AGENTS.md'), /Read all of \[DESIGN\.md\]\(DESIGN\.md\)/);
});
