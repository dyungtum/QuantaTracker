import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { storyOf } from '../src/home-live.js';

const { games, teams } = JSON.parse(readFileSync(new URL('../data/prototype.json', import.meta.url))).collections;
const game = games['demo-pool-second'], widest = trace => Math.max(...trace.slice(1).map((point, i) => point[0] - trace[i][0]));

test('every shot in the demo on Home has an unbroken path', () => {
  const story = storyOf(game, teams), shots = story.steps.slice(story.first).map(i => story.events[i]);
  assert.ok(shots.length >= 10);
  for (const shot of shots) assert.ok(shot.trace?.length > 1 && widest(shot.trace) <= 85, shot.id);
});
test('a shot the camera lost sight of is a mark without a path', () => {
  const copy = structuredClone(game), shot = copy.scoring.events.find(event => event.id === 'live-shot-20');
  shot.trace.splice(10, 12);
  assert.ok(widest(shot.trace) > 85);
  const story = storyOf(copy, teams), shown = story.events.find(event => event.id === shot.id);
  assert.equal(shown.trace, undefined);
  assert.ok(shown.spot && shown.made);
  assert.ok(shot.trace.length, 'the saved game is left alone');
});
