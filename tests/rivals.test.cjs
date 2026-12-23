'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../game.js');
const { World } = globalThis.SpaceGame;
const dt = 1 / 60;
const threats = w => w.snakes.filter(s => s.alive && s.attacking);

test('both modes sample every rival count from 10 through 20, excluding the player', () => {
  for (const mode of ['endless', 'rush']) {
    const frequencies = Array(11).fill(0);
    for (let i = 0; i < 110; i++) {
      // Spread the deterministic sample across the 32-bit seed space.
      const w = new World(Math.imul(i, 0x9e3779b9), mode);
      const count = w.snakes.length - 1;
      assert.ok(count >= 10 && count <= 20);
      frequencies[count - 10]++;
      assert.equal(w.player, w.snakes[0]);
      assert.ok(w.snakes.every((s, index) => s.id === index && s.alive));
      assert.deepEqual(w.standings(), w.snakes);
    }
    // Allow variation around ten occurrences per count while catching
    // omitted sizes or endpoints drawn only about half as frequently.
    assert.ok(frequencies.every(n => n >= 6 && n <= 14), mode + ' ' + frequencies.join(', '));
  }
});

test('even full arenas get variable, non-overlapping starts and headings', () => {
  const starts = new Map();
  for (let i = 0; i < 110; i++) {
    const w = new World(Math.imul(i, 0x9e3779b9));
    if (w.snakes.length !== 21) continue;
    for (const [index, s] of w.snakes.entries()) {
      if (s === w.player) continue;
      assert.ok(s.alive && Number.isFinite(s.heading));
      if (!starts.has(s.id)) starts.set(s.id, []);
      starts.get(s.id).push(s);
      for (const p of s.body) {
        assert.ok(Math.hypot(p.x, p.z) < w.radius - s.radius);
        for (let j = 0; j < index; j++) {
          const other = w.snakes[j];
          assert.ok(other.body.every(q => Math.hypot(p.x - q.x, p.z - q.z) > s.radius + other.radius));
        }
      }
    }
  }
  assert.equal(starts.size, 20);
  for (const samples of starts.values()) {
    for (const field of ['x', 'z', 'heading']) {
      assert.ok(new Set(samples.map(s => s[field])).size >= 5, `fixed ${field} for ${samples[0].name}`);
    }
  }
});

test('a marked rival closes in and accelerates after the protected opening', () => {
  const openers = new Set();
  let closePasses = 0;
  for (const seed of [42, 302, 1234, 31337, 2 ** 31]) {
    const w = new World(seed);
    assert.equal(threats(w).length, 1);
    const [cutter] = threats(w);
    openers.add(cutter.id);
    let accelerated = false, nearest = Infinity;
    for (let i = 0; i < 480 && w.player.alive && cutter.alive; i++) {
      w.step(dt);
      if (w.time < 3 - 1e-9) assert.ok(!cutter.boosting);
      if (!cutter.attacking || !cutter.boosting) continue;
      accelerated = true;
      nearest = Math.min(nearest, Math.hypot(w.player.x - cutter.x, w.player.z - cutter.z));
    }
    assert.ok(accelerated);
    if (nearest < 12) closePasses++;
  }
  assert.ok(openers.size > 1);
  assert.ok(closePasses > 0);
});

test('boosting after the opening pickups can defeat an actively steering interceptor', () => {
  let counters = 0;
  for (const seed of [42, 302, 1234, 31337, 55374]) {
    const w = new World(seed);
    const [cutter] = threats(w);
    const start = w.player.body.length;
    for (let i = 0; i < 420 && w.player.alive && cutter.alive; i++) {
      w.step(dt, 0, w.player.body.length >= start + 7);
      if (w.player.alive && w.events.some(e => e.type === 'kill' && e.id === 0 && e.victim === cutter.id)) {
        counters++;
      }
    }
  }
  assert.ok(counters > 0);
});

test('challenges are staggered and leave breathing room between attempts', () => {
  const w = new World(42);
  let rest = 0, attempts = 1, attacking = true;
  for (let i = 0; i < 900; i++) {
    w.step(dt);
    const active = threats(w);
    assert.ok(active.length <= 1);
    if (!active.length) rest += dt;
    else if (!attacking) {
      assert.ok(rest > 1);
      rest = 0;
      attempts++;
    }
    attacking = active.length > 0;
  }
  assert.ok(attempts > 1);
});

test('a player respawn leaves other living rivals moving, growing and scoring in place', () => {
  const w = new World(360);
  const roster = w.snakes.map(s => s.id);
  for (let i = 0; i < 900 && w.player.alive; i++) w.step(dt);
  assert.ok(!w.player.alive);
  const rivals = w.snakes.slice(1).filter(s => s.alive);
  const initial = rivals.map(s => ({ x: s.x, z: s.z, length: s.body.length, score: s.score }));
  for (let i = 0; i < 90 && !w.player.alive; i++) w.step(dt);
  assert.ok(w.player.alive);
  assert.deepEqual(w.snakes.map(s => s.id), roster);
  let moved = 0, grew = 0;
  for (const [i, rival] of rivals.entries()) {
    if (!rival.alive) continue;
    assert.equal(w.snakes[rival.id], rival);
    const before = initial[i];
    assert.ok(rival.score >= before.score && rival.body.length >= before.length);
    if (rival.x !== before.x || rival.z !== before.z) moved++;
    if (rival.body.length > before.length && rival.score > before.score) grew++;
  }
  assert.ok(moved > 0 && grew > 0);
});

test('the final rival keeps its place and score in a full arena through death and respawn', () => {
  for (const mode of ['endless', 'rush']) {
    const w = new World(107, mode);
    const roster = w.snakes.map(s => s.id);
    const rival = w.snakes.at(-1);
    assert.equal(rival.id, 20);
    Object.assign(rival, { score: 1000, kills: 3 });
    w.die(rival, { reason: 'boundary' });
    assert.equal(w.standings()[0], rival);
    for (let i = 0; i < 360 && !w.snakes[rival.id].alive; i++) {
      w.step(dt);
      assert.equal(w.snakes.length, roster.length);
    }
    const returned = w.snakes[rival.id];
    assert.ok(returned.alive && returned.score >= 1000 && returned.kills === 3);
    assert.deepEqual(w.snakes.map(s => s.id), roster);
    assert.equal(w.standings()[0], returned);
  }
});
