'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../game.js');
const { World, SPEED, BOOST_SPEED, SPACING, DASH_SPEED, DASH_COOLDOWN } = globalThis.SpaceGame;
const DT = 1 / 60;

function advance(world, ticks, steer = 0, boost = false) {
  for (let i = 0; i < ticks && world.player.alive; i++) world.step(DT, steer, boost);
}

const playerDrops = w => w.foods.filter(f => f.fromPlayer === true);
const playerEvents = (w, type) => w.events.filter(e => e.type === type && e.id === 0);

function checkRespawn(w) {
  const p = w.player;
  assert.equal(p, w.snakes[0]);
  assert.ok(p.alive && p.id === 0);
  assert.equal(playerEvents(w, 'respawn').length, 1);
  assert.equal(p.body.length, 20);
  assert.equal(p.chain, 0);
  const lane = p.body.slice();
  for (let d = 1; d <= SPEED; d++) {
    lane.push({ x: p.x + Math.sin(p.heading) * d, z: p.z - Math.cos(p.heading) * d });
  }
  for (const part of lane) {
    assert.ok(Math.hypot(part.x, part.z) < w.radius - p.radius);
    for (const rival of w.snakes) {
      if (!rival.alive || rival === p) continue;
      assert.ok(rival.body.every(q => Math.hypot(part.x - q.x, part.z - q.z) > p.radius + rival.radius));
    }
  }
}

function waitForRespawn(w) {
  assert.ok(!w.player.alive);
  const start = w.time;
  for (let i = 0; i < 90 && !w.player.alive; i++) {
    w.step(DT);
    assert.equal(playerEvents(w, 'death').length, 0);
    if (!w.player.alive) assert.equal(playerEvents(w, 'respawn').length, 0);
  }
  assert.ok(Math.abs(w.time - start - 1.2) < 0.1);
  checkRespawn(w);
}

// Isolate one crossing lane, independent of the randomized rival formation.
// The player starts at (0, 32), facing -Z.
function duel(x, z, heading, mode) {
  const w = new World(42, mode);
  w.snakes.length = 2;
  w.foods.length = 0;
  w.replenish = () => {};
  const bot = w.snakes[1];
  Object.assign(bot, { x, z, heading, speed: 9.4, cruise: 9.4, nextThink: Infinity });
  for (const path of [bot.trail, bot.body]) {
    path.forEach((p, i) => {
      p.x = x - Math.sin(heading) * i * SPACING;
      p.z = z + Math.cos(heading) * i * SPACING;
    });
  }
  return w;
}

test('three seconds of straight movement are safe and collect the seven opening pellets', () => {
  for (const boost of [false, true]) {
    const fullArenas = new Set();
    for (const seed of [0, 1, 42, 107, 222, 360, 789, 34657, 87654321, 2 ** 31, 0xffffffff]) {
      const mode = seed % 2 ? 'rush' : 'endless';
      const w = new World(seed, mode);
      const count = w.snakes.length - 1;
      assert.ok(count >= 10 && count <= 20);
      if (count === 20) fullArenas.add(mode);
      const start = w.player.body.length;
      const trail = w.foods.slice(0, 7);
      advance(w, 180, 0, boost);
      assert.equal(w.snakes.length, count + 1);
      assert.equal(w.player.alive, true, `seed ${seed}, boost ${boost}: ${w.player.reason}`);
      assert.ok(trail.every(f => !w.foods.includes(f)));
      assert.ok(w.player.body.length >= start + 7);
      assert.ok(w.player.bestChain >= 7);
      assert.ok(w.player.score >= (w.player.body.length-start)*10 + 25);
      assert.equal(w.player.speed, boost ? BOOST_SPEED : SPEED);
    }
    assert.equal(fullArenas.size, 2, 'test the 20-rival opening in both modes');
  }
});

test('left/right are mirrored and holding boost only triggers once', () => {
  const left = new World(1), right = new World(1);
  left.snakes.length = right.snakes.length = 1;
  let boosts = 0;
  for (let i = 0; i < 35; i++) {
    left.step(DT, -1, true);
    right.step(DT, 1, true);
    boosts += left.events.filter(e => e.type === 'boost').length;
  }
  assert.equal(boosts, 1);
  assert.ok(left.player.x < 0);
  assert.equal(left.player.x, -right.player.x);
  assert.equal(left.player.z, right.player.z);
  assert.equal(left.player.speed, BOOST_SPEED);
  advance(left, 20);
  assert.equal(left.player.speed, SPEED);
  const { body, x, z } = left.player;
  assert.deepEqual(body[0], { x, z });
  for (let i = 1; i < body.length; i++) {
    const gap = Math.hypot(body[i].x - body[i-1].x, body[i].z - body[i-1].z);
    assert.ok(Math.abs(gap - SPACING) < 0.015);
  }
});

test('a self-hit leaves the original body for effects while the clock keeps running', () => {
  const w = new World(42);
  w.snakes.length = 1;
  advance(w, 170);
  advance(w, 160, 1);
  assert.ok(!w.player.alive);
  assert.match(w.player.reason, /自己/);
  const { time } = w;
  const body = w.player.body.map(p => ({ ...p }));
  const drops = playerDrops(w).map(f => ({ ...f }));
  assert.equal(playerEvents(w, 'death').length, 1);
  assert.equal(drops.length, body.length);
  w.step(DT, -1, true);
  assert.equal(w.time, time + DT);
  assert.deepEqual(w.player.body, body);
  assert.equal(playerDrops(w).length, body.length);
  assert.equal(w.events.length, 0);
  waitForRespawn(w);
  assert.deepEqual(playerDrops(w), drops);
});

test('a rival body hit costs the player their length and chain, preserving totals and livery', () => {
  const w = duel(4, 30.75, Math.PI / 2);
  const rival = w.snakes[1];
  const totals = { score: 385, kills: 2, bestChain: 9, grazes: 1, color: '#c921be' };
  Object.assign(w.player, totals, { chain: 4, chainUntil: w.time + 2 });
  w.player.closeTo[rival.id] = true; // Separation by respawn is not a successful dodge.
  w.step(DT);
  assert.equal(w.player.alive, false);
  assert.ok(w.player.reason.includes(w.snakes[1].name));
  assert.equal(w.snakes[1].alive, true);
  assert.equal(w.snakes[1].kills, 1);
  const impactX = rival.x;
  waitForRespawn(w);
  assert.equal(w.snakes[1], rival);
  assert.ok(rival.alive && rival.x > impactX + 8);
  assert.equal(rival.kills, 1);
  for (const [key, value] of Object.entries(totals)) assert.equal(w.player[key], value);
  w.step(DT);
  assert.equal(playerEvents(w, 'respawn').length, 0);
  assert.equal(w.player.grazes, totals.grazes);
});

test('a rival can cross the fallen player and eat the drops during the respawn delay', () => {
  const w = duel(1.6, 30.75, Math.PI / 2);
  const rival = w.snakes[1], length = rival.body.length;
  w.step(DT);
  assert.ok(!w.player.alive && rival.alive);
  const dropped = playerDrops(w).length;
  assert.equal(dropped, w.player.body.length);
  const scoreAtImpact = rival.score;
  // Turn back through the dropped trail with no other food on the field.
  let eaten = 0;
  for (let i = 0; i < 68; i++) {
    rival.steer = i < 58 ? 1 : 0;
    w.step(DT);
    assert.ok(!w.player.alive && rival.alive);
    eaten += w.events.filter(e => e.type === 'eat' && e.id === rival.id).length;
  }
  assert.ok(eaten > 0);
  assert.equal(rival.body.length, length + eaten);
  assert.equal(rival.score, scoreAtImpact + eaten * 10);
  assert.equal(playerDrops(w).length, dropped - eaten);
});

test('a rival hitting the player drops edible food, then respawns safely', () => {
  const w = duel(-1.27, 36, Math.PI / 2);
  const rival = w.snakes[1];
  w.step(DT);
  assert.ok(w.player.alive && !rival.alive);
  assert.equal(w.player.kills, 1);
  assert.equal(w.player.score, 100);
  assert.ok(w.events.some(e => e.type === 'kill' && e.id === 0 && e.victim === 1));
  assert.equal(w.foods.length, rival.body.length);
  const length = w.player.body.length;
  const f = w.foods[0];
  f.x = w.player.x;
  f.z = w.player.z;
  w.step(DT);
  assert.equal(w.player.score, 100 + f.value);
  assert.equal(w.player.body.length, length + 1);
  assert.equal(w.foods.length, rival.body.length - 1);
  while (w.time < 5.1 && w.player.alive && !w.snakes[1].alive) w.step(DT);
  assert.ok(w.snakes[1].alive);
  assert.equal(w.snakes[1].id, rival.id);
  assert.ok(Math.hypot(w.snakes[1].x - w.player.x, w.snakes[1].z - w.player.z) > 29);
});

test('a head-on crash kills both snakes on the same tick', () => {
  const w = duel(0, 30.55, Math.PI);
  w.step(DT);
  assert.ok(w.snakes.every(s => !s.alive && s.kills === 0));
  assert.equal(w.events.filter(e => e.type === 'death').length, 2);
  assert.match(w.player.reason, /迎头/);
  assert.equal(playerDrops(w).length, w.player.body.length);
  assert.equal(w.foods.length, w.player.body.length + w.snakes[1].body.length);
  waitForRespawn(w);
  assert.ok(!w.snakes[1].alive);
});

test('a long player drops one edible pellet per segment, including at the boundary', () => {
  const w = new World(42);
  w.snakes.length = 1;
  w.foods.length = 0;
  w.replenish = () => {};
  // Grow past the rival drop limit of 72, with room to uncoil each new segment.
  for (let i = 0; i < 60; i++) {
    w.addFood(w.player.x, w.player.z);
    advance(w, 6);
  }
  assert.equal(w.player.body.length, 80);
  advance(w, 60 * 10, 0, true);
  assert.ok(!w.player.alive);
  assert.match(w.player.reason, /边界/);
  const drops = playerDrops(w).map(f => ({ ...f }));
  assert.equal(drops.length, 80);
  assert.ok(drops.every(f => f.color && f.value > 0 && Math.hypot(f.x, f.z) < w.radius));
  for (const [i, p] of w.player.body.entries()) {
    assert.ok(Math.hypot(drops[i].x - p.x, drops[i].z - p.z) < 2);
  }
  waitForRespawn(w);
  assert.deepEqual(playerDrops(w), drops);
  // With no rivals to obstruct the approach, straight movement can recover
  // the old trail. No pellets or snake positions are moved by this test.
  const score = w.player.score;
  for (let i = 0; i < 240 && w.player.alive && w.player.body.length === 20; i++) w.step(DT);
  const pickups = playerEvents(w, 'eat');
  assert.ok(pickups.length > 0 && pickups.every(e => e.fromPlayer));
  assert.equal(w.player.score, score + pickups.reduce((n, e) => n + e.value, 0));
  assert.equal(w.player.body.length, 20 + pickups.length);
  assert.equal(playerDrops(w).length, drops.length - pickups.length);
});

test('a full rush round runs for 180 seconds, counts respawns and freezes the result', () => {
  const w = new World(42, 'rush');
  const roster = w.snakes.map(s => s.id);
  assert.equal(w.remaining, 180);
  assert.equal(w.multiplier, 1);
  let deaths = 0, pickups = 0, respawns = 0;
  let playerDeaths = 0, playerRespawns = 0, dropsRemaining = 0;
  for (let i = 1; i <= 180 * 60; i++) {
    const prev = w.snakes.slice();
    const alive = w.player.alive;
    w.step(DT, Math.sin(i / 200) * 0.15, i % 600 > 540);
    assert.ok(Math.abs(w.remaining - (180 - i * DT)) < 1e-6);
    assert.equal(w.finished, i === 180 * 60);
    if (!w.finished) assert.equal(w.multiplier, i < 150 * 60 ? 1 : 2);
    assert.equal(w.snakes.length, roster.length);
    assert.equal(w.player, w.snakes[0]);
    assert.equal(playerEvents(w, 'death').length, Number(alive && !w.player.alive));
    assert.equal(playerEvents(w, 'respawn').length, Number(!alive && w.player.alive));
    if (alive && !w.player.alive) {
      playerDeaths++;
      dropsRemaining += w.player.body.length;
    }
    if (!alive && w.player.alive) {
      playerRespawns++;
      checkRespawn(w);
    }
    for (const e of w.events) {
      if (e.id !== 0 && e.type === 'death') deaths++;
      if (e.id !== 0 && e.type === 'eat') pickups++;
      if (e.type === 'eat' && e.fromPlayer) dropsRemaining--;
    }
    if (i % 60 === 0 || alive !== w.player.alive) assert.equal(playerDrops(w).length, dropsRemaining);
    for (const [index, s] of w.snakes.entries()) {
      assert.equal(s.id, roster[index]);
      if (s.id !== 0 && s !== prev[s.id]) respawns++;
      if (!s.alive) continue;
      assert.ok(Number.isFinite(s.heading));
      assert.ok(Math.hypot(s.x, s.z) < w.radius);
      assert.equal(s.body[0].x, s.x);
      assert.equal(s.body[0].z, s.z);
    }
  }
  assert.ok(Math.abs(w.time - 180) < 1e-6);
  assert.equal(w.remaining, 0);
  assert.ok(playerRespawns > 1);
  assert.equal(playerDeaths - playerRespawns, w.player.alive ? 0 : 1);
  assert.ok(deaths > 0 && respawns > 0);
  assert.ok(pickups > 500);
  assert.ok(w.foods.every(f => Math.hypot(f.x, f.z) < w.radius));
  assert.deepEqual(w.standings().map(s => s.id).sort((a, b) => a - b), roster);
  const snapshot = () => JSON.stringify([w.time, w.foods, w.snakes, w.standings().map(s => s.id)]);
  const final = snapshot();
  for (let i = 0; i < 120; i++) w.step(DT, 1, true);
  assert.equal(w.finished, true);
  assert.equal(snapshot(), final);
});

test('default play continues beyond three minutes without a rush bonus', () => {
  const w = new World(42);
  w.time = 179.9;
  advance(w, 30);
  assert.ok(w.time > 180 && !w.finished);
  assert.equal(w.multiplier, 1);
});

test('a dash can turn the same crossing into a counter-kill in either scoring phase', () => {
  for (const [time, points] of [[20, 100], [151, 200]]) {
    for (const boost of [false, true]) {
      const w = duel(-5.7, 23.5, Math.PI / 2, 'rush');
      w.time = time;
      const [player, rival] = w.snakes;
      for (let i = 0; i < 60 && player.alive && rival.alive; i++) w.step(DT, 0, boost);
      const winner = boost ? player : rival, loser = boost ? rival : player;
      assert.ok(winner.alive && !loser.alive);
      assert.equal(winner.kills, 1);
      assert.equal(winner.score, points);
      assert.equal(w.standings()[0], winner);
    }
  }
});

test('rush doubles pellets and chain bonuses for both sides and the player near-miss bonus', () => {
  for (const [time, factor] of [[5, 1], [151, 2]]) {
    const w = duel(1.8, 32, Math.PI, 'rush');
    w.time = time;
    const [player, rival] = w.snakes;
    for (let i = 0; i < 5; i++) w.addFood(player.x, player.z);
    for (let i = 0; i < 5; i++) w.addFood(rival.x, rival.z);
    w.step(DT);
    assert.equal(player.score, (5 * 10 + 25) * factor);
    assert.equal(rival.score, (5 * 10 + 25) * factor);
    assert.equal(player.body.length, 25);
    // A pass is paid only when the rival's entire tail has gone by.
    advance(w, 90);
    assert.equal(player.grazes, 1);
    assert.equal(player.score, (5 * 10 + 25 + 50) * factor);
  }
});

test('the final whistle also stops a pending respawn', () => {
  const w = duel(0, 30.55, Math.PI, 'rush');
  w.time = 179.5;
  w.step(DT);
  assert.ok(!w.player.alive && !w.finished);
  for (let i = 0; i < 120; i++) w.step(DT);
  assert.ok(w.finished && !w.player.alive);
  assert.equal(w.remaining, 0);
});

test('rush standings retain a fallen rival’s score and eliminations through respawn', () => {
  const w = duel(-1.27, 36, Math.PI / 2, 'rush');
  const rival = w.snakes[1];
  Object.assign(rival, { score: 380, kills: 2 });
  w.step(DT);
  assert.ok(!rival.alive);
  assert.equal(w.standings()[0], rival);
  for (let i = 0; i < 310 && !w.snakes[1].alive; i++) w.step(DT);
  const returned = w.snakes[1];
  assert.ok(returned.alive);
  assert.equal(returned.kills, 2);
  assert.equal(returned.score, 380);
  assert.equal(w.standings()[0], returned);
});

test('standings rank the full roster by score, eliminations and id without reordering the arena', () => {
  for (const seed of [42, 107, 222]) {
    const w = new World(seed, 'rush');
    const original = w.snakes.slice();
    const last = original.length - 1;
    for (const [id, score, kills] of [[0, 400, 0], [1, 400, 2], [2, 400, 2], [last, 420, 0], [3, 380, 3]]) {
      Object.assign(original[id], { score, kills });
    }
    const ranked = w.standings();
    assert.deepEqual(ranked.map(s => s.id), [last, 1, 2, 0, 3, ...original.slice(4, last).map(s => s.id)]);
    assert.ok(ranked.every(s => s === original[s.id]));
    assert.ok(w.snakes.every((s, i) => s === original[i]));
  }
});

test('a tap dashes, cooldown permits sustained boost, holding never repeats a dash', () => {
  const w = new World(32), p = w.player;
  w.snakes.length = 1;
  w.step(DT,0,true);
  const ready = p.dashReady;
  assert.equal(ready,w.time + DASH_COOLDOWN);
  advance(w,6);
  assert.equal(p.speed,DASH_SPEED);
  assert.equal(p.dashing,true);
  advance(w,34);
  assert.equal(p.speed,SPEED);
  for(let i=0;i<160;i++) {
    w.step(DT,0,true);
    assert.ok(!p.dashing);
  }
  assert.equal(p.speed,BOOST_SPEED);
  assert.ok(w.time > ready);
  w.step(DT,0,false);
  w.step(DT,0,true);
  assert.ok(p.dashing && p.dashReady > ready);
});

test('grazing a rival pays once on separation and immediately recharges dash', () => {
  const w = duel(1.8,32,Math.PI);
  const p = w.player;
  w.step(DT,0,true);
  const previousReady = p.dashReady;
  assert.equal(p.score,0);
  assert.equal(w.pressure,1);
  const passes=[];
  for(let i=0;i<82;i++) {
    w.step(DT);
    for (const e of w.events) if (e.type === 'graze') passes.push(e.id);
  }
  assert.deepEqual(passes.sort(), [0,1]);
  assert.equal(w.snakes[1].score,50);
  assert.equal(w.snakes[1].grazes,1);
  assert.ok(p.alive && w.snakes[1].alive);
  assert.equal(p.score,50);
  assert.equal(p.grazes,1);
  assert.ok(p.dashReady < w.time && w.time < previousReady);
  w.step(DT,0,true);
  assert.ok(p.dashing);
});

test('impact during a close approach never awards a dodge or grants immunity', () => {
  const w = duel(0,28,Math.PI);
  advance(w,20,0,true);
  assert.ok(!w.player.alive && !w.snakes[1].alive);
  assert.equal(w.player.grazes,0);
  assert.equal(w.player.score,0);
});

test('chain bonuses repeat every five pickups, then expire independently of length', () => {
  const w = new World(42), p = w.player;
  w.snakes.length = 1;
  w.foods.length = 0;
  w.replenish = () => {};
  let rewards=0;
  for(let i=0;i<11;i++) {
    w.addFood(p.x,p.z);
    w.step(DT);
    rewards+=w.events.filter(e=>e.type==='chain').length;
  }
  assert.equal(rewards,2);
  assert.equal(p.score,160);
  assert.equal(p.body.length,31);
  advance(w,77);
  assert.equal(p.chain,0);
  w.addFood(p.x,p.z);
  w.step(DT);
  assert.equal(p.chain,1);
  assert.equal(p.bestChain,11);
  assert.equal(p.score,170);
});
