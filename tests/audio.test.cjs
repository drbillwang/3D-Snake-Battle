'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'audio.js'), 'utf8');

// Record Web Audio scheduling without a sound card, browser or timers.
function harness(Context) {
  const voices = [];
  class Param {
    setValueAtTime(value, t) { assert.ok(Number.isFinite(value) && t >= 0); }
    linearRampToValueAtTime(value, t) { this.setValueAtTime(value, t); }
    exponentialRampToValueAtTime(value, t) {
      assert.ok(value > 0);
      this.setValueAtTime(value, t);
    }
    setTargetAtTime(value, t, tau) { this.target = value; assert.ok(tau > 0); }
  }
  class Node {
    gain = new Param();
    frequency = new Param();
    connect(next) { this.output = next; return next; }
    start(t) { this.startAt = t; voices.push(this); }
    stop(t) { this.stopAt = t; assert.ok(t > this.startAt); }
  }
  class FakeContext {
    sampleRate = 44100;
    currentTime = 0;
    state = 'running';
    destination = new Node();
    createGain() { return new Node(); }
    createBufferSource() { return new Node(); }
    createOscillator() { return new Node(); }
    createBiquadFilter() { return new Node(); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  }
  const sandbox = { AudioContext: Context === undefined ? FakeContext : Context };
  vm.runInNewContext(source, sandbox);
  const audio = new sandbox.SpaceAudio();
  audio.unlock();
  return { audio, voices };
}

test('no audio API or blocked audio does not break gameplay', () => {
  for (const Context of [null, class { constructor() { throw Error('blocked'); } }]) {
    const { audio, voices } = harness(Context);
    audio.setDrive(true, 1);
    audio.play('dash');
    audio.setBoost(true);
    audio.setMuted(true);
    assert.equal(voices.length, 0);
  }
});

test('action cues are rate limited, wind is unique, mute stops playback', () => {
  const { audio, voices } = harness();
  for (const kind of ['eat', 'dash', 'kill', 'chain', 'graze']) {
    const before = voices.length;
    audio.play(kind);
    const after = voices.length;
    assert.ok(after > before);
    audio.play(kind);
    assert.equal(voices.length, after);
  }
  const total = voices.length;
  for (let i = 0; i < 100; i++) audio.setBoost(true);
  assert.equal(voices.length, total + 1);
  audio.setMuted(true);
  audio.play('start');
  audio.setDrive(true, 1);
  assert.equal(voices.length, total + 1);
  assert.ok(voices.every(voice => voice.stopAt > voice.startAt));
});

test('match cues respect mute, play one tick per second, and end promptly', () => {
  const { audio, voices } = harness();
  audio.setMuted(true);
  for (const kind of ['finale', 'tick', 'finish', 'win']) audio.play(kind);
  assert.equal(voices.length, 0);
  audio.setMuted(false);
  for (const [t, kind] of [[0, 'finale'], [27, 'tick'], [28, 'tick'], [29, 'tick'],
                           [30, 'finish'], [32, 'win']]) {
    audio.ctx.currentTime = t;
    const before = voices.length;
    audio.play(kind);
    const cue = voices.slice(before);
    assert.ok(cue.length > 0);
    const limit = kind === 'tick' ? 0.2 : 1.5;
    assert.ok(cue.every(v => v.startAt >= t && v.stopAt <= t + limit));
    audio.play(kind);
    assert.equal(voices.length, before + cue.length);
  }
});

test('music follows the audio clock, adds rhythm at speed, and skips missed beats', () => {
  function count(fps, intensity) {
    const { audio, voices } = harness();
    for (let i = 0; i <= fps * 16; i++) {
      audio.ctx.currentTime = i / fps;
      audio.setDrive(true, intensity);
    }
    const total = voices.length;
    assert.ok(total > 0 && total < 500);
    audio.ctx.currentTime = 61;
    audio.setDrive(true, intensity);
    assert.ok(voices.length - total < 10);
    assert.ok(voices.slice(total).every(voice => voice.startAt >= 61));
    const bus = audio.drive;
    audio.setDrive(false);
    assert.equal(bus.gain.target, 0);
    assert.ok(voices.every(voice => voice.stopAt > voice.startAt));
    const stopped = voices.length;
    audio.play('click');
    assert.ok(voices.length > stopped);
    return total;
  }
  assert.equal(count(30, 1), count(144, 1));
  assert.ok(count(60, 1) > count(60, 0));
});
