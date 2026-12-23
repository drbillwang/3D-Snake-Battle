'use strict';
// Exercise the real input handlers and game loop without a browser or a GPU.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function harness(...seeds) {
  const options = typeof seeds[0] === 'object' ? seeds.shift() : {};
  const captures = new Map(), fingers = new Set();
  const gold = [];
  const canvas = new Proxy({
    clearRect() { gold.length = 0; },
    arc(x,z) { if (this.fillStyle === '#ffcf5b') gold.push([x,z]); }
  }, { get: (target, key) => target[key] ?? (() => {}) });
  class Element {
    constructor() {
      this.listeners = {};
      this.style = {};
      this.children = [];
      this.dataset = {};
      this.classList = { toggle() {} };
    }
    addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); }
    dispatch(type, details, repeat = false) {
      const data = typeof details === 'string' ? { code: details, repeat } : details;
      const event = { type, currentTarget: this, preventDefault() { this.defaultPrevented = true; }, ...data };
      for (const handler of this.listeners[type] || []) handler.call(this, event);
      return event;
    }
    getBoundingClientRect() { return { left: 32, top: 208, width: 120, height: 120 }; }
    setPointerCapture(id) { captures.set(id, this); }
    hasPointerCapture(id) { return captures.get(id) === this; }
    releasePointerCapture(id) { if (this.hasPointerCapture(id)) captures.delete(id); }
    querySelector() { return new Element(); }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    getContext() { return canvas; }
    getAttribute(key) { return this[key]; }
    setAttribute(key, value) { this[key] = value; }
    blur() {}
    focus() {}
    showModal() { assert.ok(!this.open); this.open = true; }
    close() { this.open = false; }
  }
  const elements = new Map();
  const html = source('index.html');
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    assert.ok(!elements.has(id), 'duplicate id ' + id);
    elements.set(id, new Element());
  }
  const byId = id => { assert.ok(elements.has(id), 'missing id ' + id); return elements.get(id); };
  const translations = [...html.matchAll(/<span[^>]* data-zh="([^"]+)"[^>]*>([^<]+)<\/span>/g)]
    .map(([,zh,en]) => Object.assign(new Element(), {'data-zh':zh,textContent:en}));
  const document = Object.assign(new Element(), {
    body: new Element(), documentElement: new Element(), getElementById: byId,
    createElement: () => new Element(), querySelectorAll: selector => selector === '[data-zh]' ? translations : []
  });
  document.body.dataset.mode = html.match(/<body[^>]*data-mode="([^"]+)"/)[1];
  const coarse = '(pointer: coarse)', portrait = '(orientation: portrait)';
  const media = new Map();
  function matchMedia(query) {
    if (!media.has(query)) media.set(query, Object.assign(new Element(), { media: query, matches: false }));
    return media.get(query);
  }
  function changeMedia(query, matches) {
    const m = matchMedia(query);
    if (m.matches === matches) return;
    m.matches = matches;
    m.dispatch('change', { target: m, matches, media: query });
  }
  matchMedia(coarse).matches = !!options.touch;
  matchMedia(portrait).matches = !!options.portrait;
  const window = Object.assign(new Element(), { matchMedia, location: { hash: '' } });

  // Offsets are fractions of the control width and height from its centre.
  function pointer(control, type, pointerId, x = 0, y = 0, pointerType = 'touch') {
    const target = byId(control);
    const rect = target.getBoundingClientRect();
    if (type === 'pointerdown') fingers.add(pointerId);
    if (type === 'lostpointercapture') target.releasePointerCapture(pointerId);
    const end = ['pointerup', 'pointercancel', 'lostpointercapture'].includes(type);
    target.dispatch(type, {
      target, pointerId, pointerType, button: 0, buttons: end ? 0 : 1,
      isPrimary: fingers.values().next().value === pointerId,
      clientX: rect.left + (0.5 + x) * rect.width,
      clientY: rect.top + (0.5 + y) * rect.height
    });
    if (end) {
      target.releasePointerCapture(pointerId);
      fingers.delete(pointerId);
    }
  }
  let frame, now = 0, round, cameraHeading;
  const cues = [];
  const sandbox = vm.createContext({
    navigator: options.navigator, AudioContext: options.AudioContext,
    document, window, console, cues, seeds, HTMLButtonElement: Element, performance: {now: () => now},
    requestAnimationFrame: fn => { frame = fn; },
    SpaceRenderer: class {
      reset(heading) { cameraHeading = heading; }
      draw(world) { round = world; }
      burst() {}
      project() { return null; }
    }
  });
  for (const file of ['game.js','audio.js','app.js']) {
    if (file === 'app.js') vm.runInContext('Math.random = () => (seeds.shift() ?? 2**31) / 2**32; SpaceAudio.prototype.play = cue => cues.push(cue)',sandbox);
    vm.runInContext(source(file), sandbox, {filename:file});
  }
  const step = (n=1) => { for (let i=0; i<n; i++) frame(now+=17); };
  step();
  return {
    step, window, byId, translations, gold, cues, pointer, dataset: document.body.dataset,
    setTouch: value => changeMedia(coarse, value),
    setPortrait: value => changeMedia(portrait, value),
    cameraHeading: () => cameraHeading,
    key: (code, repeat) => window.dispatch('keydown',code,repeat),
    release: code => window.dispatch('keyup',code),
    click: id => byId(id).dispatch('click'), mode: () => document.body.dataset.mode, round: () => round
  };
}

test('phone audio starts on touch, retries on the controls and respects the speaker toggle', () => {
  const session = { type: 'auto' };
  let ctx, attempts = 0;
  class AudioContext {
    constructor() { ctx = this; assert.equal(session.type, 'playback'); }
    state = 'suspended';
    sampleRate = 44100;
    createBuffer() { return { getChannelData: () => [] }; }
    createBufferSource() { return { connect() {}, start() {} }; }
    createGain() { return { gain: { setTargetAtTime() {} }, connect() {} }; }
    resume() {
      if (++attempts >= 3) this.state = 'running';
      return Promise.resolve();
    }
  }
  const ui = harness({ touch: true, navigator: { audioSession: session }, AudioContext });
  assert.equal(ctx, undefined);
  ui.byId('start').dispatch('touchend');
  assert.equal(attempts, 1);
  assert.equal(ui.mode(), 'menu');
  ui.click('start');
  assert.equal(ui.byId('sound')['aria-label'], 'Tap to enable sound');
  ui.pointer('joystick','pointerdown',1);
  ui.pointer('joystick','pointerup',1);
  assert.equal(attempts, 3);
  assert.equal(ui.byId('sound')['aria-label'], 'Mute');
  ctx.state = 'interrupted';
  ctx.onstatechange();
  ui.click('sound');
  assert.equal(attempts, 4);
  assert.equal(ui.byId('sound')['aria-label'], 'Mute');
  ui.click('sound');
  ctx.state = 'interrupted';
  ctx.onstatechange();
  ui.byId('touchBoost').dispatch('touchend');
  assert.equal(attempts, 4);
  assert.equal(session.type, 'auto');
  ui.click('sound');
  assert.equal(attempts, 5);
  ui.window.dispatch('blur');
  assert.equal(session.type, 'auto');
  ctx.state = 'interrupted';
  ui.click('resume');
  assert.equal(attempts, 6);
  assert.equal(session.type, 'playback');
});

test('instructions, keyboard steering, boost, pause, resume and restart', () => {
  const ui = harness();
  ui.click('help');
  ui.key('Enter');
  assert.ok(ui.byId('how').open);
  ui.click('understood');
  ui.click('endless');
  ui.key('Enter');
  ui.step(32);
  assert.ok(ui.byId('rushHud').hidden);
  const p = ui.round().player;
  assert.equal(ui.mode(),'playing');
  assert.equal(p.score,10);
  ui.key('KeyD');
  ui.key('Space');
  ui.step(16);
  assert.ok(p.x > 0 && p.boosting && p.dashing && p.speed === 22);
  ui.release('KeyD');
  ui.release('Space');
  ui.key('Escape');
  const z = p.z;
  ui.step(20);
  assert.equal(p.z,z);
  assert.equal(ui.mode(),'paused');
  ui.key('Escape');
  ui.key('ArrowLeft');
  ui.step(23);
  assert.ok(p.z !== z && p.heading < 0 && !p.boosting);
  ui.window.dispatch('blur');
  assert.equal(ui.mode(),'paused');
  ui.click('again');
  ui.step();
  assert.equal(ui.round().player.score,0);
  assert.equal(ui.round().player.heading,0);
  assert.equal(ui.round().player.dashReady,0);
  assert.equal(ui.round().player.bestChain,0);
  ui.click('pause');
  ui.click('back');
  assert.equal(ui.mode(),'menu');
  assert.ok(Number(ui.byId('best').textContent) >= 10);
});

test('a short key tap survives between frames and music can be muted separately', () => {
  const ui = harness();
  ui.key('KeyN');
  assert.equal(ui.byId('music')['aria-pressed'],'false');
  ui.click('music');
  assert.equal(ui.byId('music')['aria-pressed'],'true');
  ui.click('start');
  ui.key('ShiftLeft');
  ui.release('ShiftLeft');
  ui.step(8);
  assert.ok(ui.round().player.dashing);
  ui.step(46);
  assert.ok(!ui.round().player.boosting);
  assert.ok(!ui.byId('combo').hidden);
  assert.match(ui.byId('dashState').textContent,/Dash in/);
});

function mobileRound() {
  const ui = harness({ touch: true });
  ui.click('start');
  ui.step();
  assert.equal(ui.mode(), 'playing');
  return ui;
}

test('a phone in portrait blocks start and resume until the player rotates back', () => {
  const ui = harness({ touch: true, portrait: true });
  const prompt = ui.byId('rotatePrompt');
  assert.equal(ui.dataset.touch, 'true');
  assert.equal(ui.dataset.portrait, 'true');
  assert.ok(prompt.open);
  assert.ok(prompt.dispatch('cancel').defaultPrevented);
  assert.ok(ui.byId('touchControls').hidden);
  ui.click('start');
  ui.key('Enter');
  assert.equal(ui.mode(), 'menu');
  ui.setPortrait(false);
  assert.ok(!prompt.open);
  assert.ok(!ui.byId('touchControls').hidden);
  ui.click('start');
  ui.step();
  ui.pointer('joystick', 'pointerdown', 1, 0.3);
  ui.pointer('touchBoost', 'pointerdown', 2);
  ui.step(30);
  const w = ui.round(), time = w.time;
  assert.ok(w.player.boosting && w.player.steer > 0);
  ui.setPortrait(true);
  assert.ok(prompt.open && ui.mode() === 'paused');
  ui.click('resume');
  ui.key('Escape');
  ui.key('Enter');
  ui.step(10);
  assert.equal(w.time, time);
  ui.setPortrait(false);
  assert.ok(!prompt.open && ui.mode() === 'paused');
  ui.click('resume');
  ui.step();
  assert.equal(ui.round(), w);
  assert.ok(w.time > time && !w.player.steer && !w.player.boosting);
});

test('a tall desktop window keeps keyboard controls until the device switches to touch', () => {
  const ui = harness({ portrait: true });
  assert.equal(ui.dataset.touch, 'false');
  assert.ok(!ui.byId('rotatePrompt').open);
  ui.key('Enter');
  ui.key('ArrowLeft');
  ui.step(3);
  assert.ok(ui.round().player.heading < 0);
  ui.setTouch(true);
  assert.ok(ui.byId('rotatePrompt').open && ui.mode() === 'paused');
  ui.setTouch(false);
  assert.ok(!ui.byId('rotatePrompt').open);
  ui.key('Enter');
  ui.key('KeyD');
  ui.step();
  assert.ok(ui.round().player.steer > 0);
});

test('the touch link enables mouse steering on a hybrid device and preserves keyboard control', () => {
  const ui = harness();
  ui.click('start');
  ui.step();
  const p = ui.round().player, stick = ui.byId('joystick');
  assert.ok(ui.byId('touchControls').hidden);
  ui.window.location.hash = '#touch';
  ui.window.dispatch('hashchange');
  assert.ok(!ui.byId('touchControls').hidden);
  stick.getBoundingClientRect = () => ({ left: 17, top: 114, width: 84, height: 84 });
  ui.pointer('joystick', 'pointerdown', 1, 0.35, 0, 'mouse');
  ui.step();
  assert.equal(p.steer, 1);
  ui.key('KeyA');
  ui.step();
  assert.equal(p.steer, -1);
  ui.release('KeyA');
  ui.step();
  assert.equal(p.steer, 1);
  ui.window.location.hash = '';
  ui.window.dispatch('hashchange');
  ui.step();
  assert.ok(ui.byId('touchControls').hidden && !stick.hasPointerCapture(1) && !p.steer);
});

test('the joystick responds proportionally to horizontal travel and recenters on release', () => {
  const ui = mobileRound(), p = ui.round().player;
  const stick = ui.byId('joystick'), thumb = ui.byId('thumb');
  ui.pointer('joystick', 'pointerdown', 8, 0.01, -0.25);
  ui.step();
  assert.equal(p.steer, 0);
  assert.ok(stick.hasPointerCapture(8));
  ui.pointer('joystick', 'pointermove', 8, 0.16);
  ui.step();
  assert.ok(p.steer > 0 && p.steer < 1 && p.heading > 0);
  assert.ok(thumb.style.transform);
  ui.pointer('joystick', 'pointermove', 8, 0.4);
  ui.step();
  assert.equal(p.steer, 1);
  ui.pointer('joystick', 'pointermove', 8, -0.8);
  ui.step(4);
  assert.equal(p.steer, -1);
  assert.equal(stick.getAttribute('aria-valuenow'), '-100');
  assert.ok(p.heading < 0);
  ui.pointer('joystick', 'pointerup', 8);
  const heading = p.heading;
  ui.step(3);
  assert.equal(p.heading, heading);
  assert.equal(thumb.style.transform, '');
  assert.equal(stick.getAttribute('aria-valuenow'), '0');
});

test('two thumbs steer and sustain boost independently, ignoring extra pointers', () => {
  const ui = mobileRound(), p = ui.round().player;
  ui.pointer('joystick', 'pointerdown', 11, -0.35);
  ui.pointer('touchBoost', 'pointerdown', 12);
  ui.step(3);
  assert.ok(p.dashing && p.steer < 0);
  assert.equal(ui.byId('boostLabel').textContent, 'Dash!');
  assert.ok(ui.byId('touchBoost').hasPointerCapture(12));
  ui.pointer('joystick', 'pointerdown', 13, 0.4);
  ui.pointer('joystick', 'pointermove', 13, 0.25);
  ui.pointer('joystick', 'pointerup', 13);
  ui.pointer('touchBoost', 'pointerdown', 14);
  ui.pointer('touchBoost', 'pointerup', 14);
  ui.step(30);
  assert.ok(p.steer < 0 && !p.dashing && p.boosting && p.speed === 15);
  assert.equal(ui.byId('boostLabel').textContent, 'Boost');
  ui.pointer('joystick', 'pointercancel', 11);
  ui.step();
  assert.ok(!p.steer && p.boosting);
  ui.pointer('joystick', 'pointerdown', 15, 0.4);
  ui.pointer('touchBoost', 'pointerup', 12);
  ui.step(6);
  assert.ok(p.steer > 0 && !p.boosting && p.speed === 10);
  assert.match(ui.byId('boostLabel').textContent, /s$/);
  const charge = Number(ui.byId('chargeRing').style.strokeDashoffset);
  assert.ok(charge > 0 && charge < 100);
  ui.pointer('joystick', 'lostpointercapture', 15);
  ui.pointer('joystick', 'pointermove', 15, -0.4);
  ui.step();
  assert.equal(p.steer, 0);
});

test('a quick tap queues one dash, while a cancelled touch queues none', () => {
  const ui = mobileRound(), p = ui.round().player;
  for (const end of ['pointercancel', 'lostpointercapture']) {
    ui.pointer('touchBoost', 'pointerdown', 6);
    ui.pointer('touchBoost', end, 6);
    ui.step();
    assert.ok(!p.boosting && p.dashReady === 0);
  }
  ui.pointer('touchBoost', 'pointerdown', 7);
  ui.pointer('touchBoost', 'pointerup', 7);
  ui.pointer('touchBoost', 'lostpointercapture', 7);
  ui.step(8);
  assert.ok(p.dashing && p.speed === 22);
  ui.step(35);
  assert.ok(!p.boosting && p.speed === 10);
  assert.equal(ui.cues.filter(c => c === 'dash').length, 1);
});

test('losing focus clears pointer captures, queued boosts and prior steering', () => {
  const ui = mobileRound();
  ui.pointer('joystick', 'pointerdown', 1, 0.4);
  ui.pointer('touchBoost', 'pointerdown', 2);
  ui.window.dispatch('blur');
  assert.equal(ui.mode(), 'paused');
  assert.ok(!ui.byId('joystick').hasPointerCapture(1));
  assert.ok(!ui.byId('touchBoost').hasPointerCapture(2));
  ui.click('resume');
  ui.pointer('joystick', 'pointermove', 1, -0.4);
  ui.step(3);
  const p = ui.round().player;
  assert.ok(!p.steer && !p.boosting && p.dashReady === 0);
});

test('a crash releases steering and ignores touches during the respawn countdown', () => {
  const ui = mobileRound(), p = ui.round().player;
  ui.step(169);
  ui.pointer('joystick', 'pointerdown', 4, -0.4);
  for (let i = 0; i < 170 && p.alive; i++) ui.step();
  assert.ok(!p.alive && !ui.byId('joystick').hasPointerCapture(4));
  assert.equal(ui.byId('thumb').style.transform, '');
  ui.pointer('joystick', 'pointerdown', 5, 0.4);
  ui.pointer('touchBoost', 'pointerdown', 6);
  ui.step(80);
  assert.ok(p.alive && !p.steer && !p.boosting);
  ui.pointer('joystick', 'pointerdown', 7, -0.4);
  ui.pointer('touchBoost', 'pointerdown', 8);
  ui.step();
  assert.ok(p.steer < 0 && p.dashing);
});

test('cutting ahead of a challenger updates the HUD and lets the player dash again', () => {
  const ui = harness(0);
  ui.click('start');
  ui.step(148); // 150 simulation ticks, just before the opening cut.
  ui.key('ShiftLeft');
  ui.step(92);
  const p = ui.round().player;
  assert.equal(ui.mode(),'playing');
  assert.equal(p.kills,1);
  assert.equal(ui.byId('kills').textContent,1);
  assert.match(ui.byId('notice').textContent,/KO.*100/);
  assert.ok(p.dashReady <= ui.round().time);
  ui.release('ShiftLeft');
  ui.step(2);
  ui.key('Space');
  ui.step(3);
  assert.ok(p.dashing);
});

function selfHit(ui) {
  ui.key('KeyA');
  for (let i=0; i<170 && ui.round().player.alive; i++) ui.step();
  assert.equal(ui.round().player.alive,false);
}

test('collision keeps play running, maps remaining orbs and restores steering after respawn', () => {
  const ui = harness();
  ui.click('start');
  ui.step(170);
  selfHit(ui);
  const world = ui.round(), p = world.player, score = p.score;
  assert.equal(ui.mode(),'playing');
  assert.ok(!ui.byId('results').open && !ui.byId('respawn').hidden);
  assert.match(ui.byId('crashReason').textContent,/your own body/);
  assert.match(ui.byId('respawnTime').textContent,/Respawning in 1.2 s/);
  assert.equal(ui.gold.length,p.body.length);
  assert.ok(ui.byId('warning').hidden && ui.byId('combo').hidden);
  ui.step(20);
  const pausedAt = world.time;
  ui.key('Escape');
  assert.equal(ui.mode(),'paused');
  assert.equal(ui.byId('total').textContent,score);
  ui.step(80);
  assert.equal(world.time,pausedAt);
  ui.key('Escape');
  ui.key('Space');
  for (let i=0; i<60 && !p.alive; i++) ui.step();
  assert.ok(p.alive && ui.byId('respawn').hidden);
  assert.equal(ui.mode(),'playing');
  assert.equal(ui.round(),world);
  assert.equal(p.score,score);
  assert.equal(ui.byId('length').textContent,20);
  assert.equal(ui.cameraHeading(),p.heading);
  assert.match(ui.byId('notice').textContent,/gold dots/);
  assert.deepEqual(ui.gold, Array.from(world.foods.filter(f=>f.fromPlayer), f=>[f.x,f.z]));
  ui.key('Space',true);
  ui.key('KeyA',true);
  ui.step();
  assert.ok(!p.dashing && !p.boosting && !p.steer);
  ui.release('KeyA');
  ui.release('Space');
  ui.key('KeyD');
  ui.key('Space');
  ui.step();
  assert.ok(p.dashing && p.steer > 0);
});

test('an explicit restart during the countdown clears the arena and cancels the old respawn', () => {
  const ui = harness();
  ui.click('start');
  ui.step(170);
  selfHit(ui);
  const prior = ui.round();
  ui.key('KeyR');
  ui.step();
  assert.equal(ui.mode(),'playing');
  assert.notEqual(ui.round(),prior);
  assert.equal(ui.gold.length,0);
  assert.ok(ui.byId('respawn').hidden);
  assert.equal(ui.round().player.score,0);
  assert.equal(ui.round().player.body.length,20);
  ui.step(80);
  assert.ok(ui.round().player.body.length > 20);
  assert.equal(ui.byId('notice').textContent,'');
  ui.key('Escape');
  ui.click('back');
  assert.equal(ui.mode(),'menu');
  assert.ok(!ui.byId('results').open);
});

test('menu language covers instructions, controls, pause, respawn and return to English', () => {
  const ui = harness();
  const copy = () => ui.translations.map(node => node.textContent);
  const original = copy();
  assert.match(source('index.html'), /<html lang="en">/);
  assert.ok(original.includes('Play') && original.includes('How to play'));
  assert.ok(original.some(s=>s.includes('unlimited respawns')));
  ui.click('chinese');
  assert.equal(ui.byId('chinese')['aria-pressed'],'true');
  assert.ok(copy().includes('开始游戏') && copy().includes('玩法说明'));
  assert.ok(copy().some(s=>s.includes('重生次数不限')));
  assert.ok(copy().includes('限时积分赛') && copy().includes('无限模式'));
  assert.ok(copy().some(s=>s.includes('最后 30 秒得分翻倍')));
  ui.click('start');
  ui.step(170);
  assert.equal(ui.byId('dashState').textContent,'冲刺就绪');
  ui.key('KeyP');
  assert.equal(ui.byId('resultTitle').textContent,'游戏暂停');
  ui.click('resume');
  selfHit(ui);
  assert.match(ui.byId('crashReason').textContent,/自己/);
  assert.match(ui.byId('respawnTime').textContent,/秒后重生/);
  ui.step(74);
  assert.match(ui.byId('notice').textContent,/金点/);
  ui.click('pause');
  ui.click('again');
  ui.step();
  assert.equal(ui.byId('dashState').textContent,'冲刺就绪');
  ui.click('pause');
  ui.click('back');
  ui.click('english');
  assert.deepEqual(copy(), original);
  ui.click('start');
  ui.step();
  assert.equal(ui.byId('dashState').textContent,'Dash ready');
});

test('Score Rush starts by default, doubles points, ranks the finish and restarts on Enter', () => {
  const ui = harness(), $ = ui.byId;
  ui.key('Enter');
  ui.step();
  const w = ui.round();
  assert.equal(w.mode,'rush');
  assert.equal($('clock').textContent,'3:00');
  assert.equal($('rushHud').hidden,false);
  assert.equal($('double').hidden,true);
  w.player.score=200;
  w.snakes[2].score=350;
  w.time=149.99;
  ui.step();
  assert.equal($('clock').textContent,'0:30');
  assert.equal($('place').textContent,'#2 / ' + w.snakes.length);
  assert.match($('gap').textContent,/ORBIT.*150/);
  assert.equal($('double').hidden,false);
  assert.ok(ui.cues.includes('finale'));
  ui.key('KeyP');
  assert.match($('statusline').textContent,/0:30/);
  ui.step(10);
  ui.click('resume');
  for (const time of [176.99,177.99,178.99,179.99]) {
    w.time=time;
    ui.step();
  }
  assert.equal(ui.cues.filter(c=>c==='tick').length,3);
  assert.equal(ui.cues.at(-1),'finish');
  assert.equal(ui.mode(),'finished');
  assert.equal(w.finished,true);
  assert.equal($('resultTitle').textContent,'Rank #2 / ' + w.snakes.length);
  assert.equal($('total').textContent,200);
  assert.ok($('results').open && $('resume').hidden);
  assert.equal($('againLabel').textContent,'Play again');
  assert.equal($('leaders').children.length,3);
  assert.match($('leaders').children[0].children[0].textContent,/ORBIT/);
  ui.key('Enter');
  ui.step();
  assert.notEqual(ui.round(),w);
  assert.equal(ui.mode(),'playing');
  assert.equal(ui.round().player.score,0);
  assert.equal($('clock').textContent,'3:00');
  ui.key('Escape');
  ui.click('back');
  assert.equal($('best').textContent,200);
  ui.click('endless');
  assert.equal($('best').textContent,0);
  assert.equal($('endless')['aria-pressed'],'true');
  ui.click('rush');
  assert.equal($('best').textContent,200);
});

test('both modes update the rival count and clear stale labels when a smaller round starts', () => {
  for (const mode of ['rush','endless']) {
    const ui = harness(7,8), $ = ui.byId;
    ui.click(mode);
    ui.click('start');
    ui.step();
    assert.equal($('rivalCount').textContent,'20 / 20');
    assert.equal($('labels').children.length,20);
    if (mode === 'rush') assert.match($('place').textContent,/\/ 21$/);
    const w = ui.round(), rival = w.snakes[20];
    w.die(rival,{reason:'Test'});
    ui.step();
    assert.equal($('rivalCount').textContent,'19 / 20');
    assert.ok($('labels').children[19].hidden);
    ui.key('KeyR');
    ui.step();
    assert.equal($('rivalCount').textContent,'10 / 10');
    assert.equal($('labels').children.length,10);
    if (mode === 'rush') assert.match($('place').textContent,/\/ 11$/);
  }
});

test('a timed win during respawn opens the standings once and Esc returns to the menu', () => {
  const ui = harness(), $ = ui.byId;
  ui.click('chinese');
  ui.click('start');
  ui.step(170);
  selfHit(ui);
  const w = ui.round();
  w.player.score=1234;
  w.time=179.99;
  w.player.respawnAt=180.5;
  ui.step(10);
  assert.equal(ui.mode(),'finished');
  assert.equal($('resultTitle').textContent,'你是冠军！');
  assert.match($('reason').textContent,/新纪录.*1234/);
  assert.equal($('againLabel').textContent,'再来一局');
  assert.equal($('size').textContent,'—');
  assert.equal(ui.cues.filter(c=>c==='win').length,1);
  ui.key('Escape');
  assert.equal(ui.mode(),'menu');
  assert.ok(!$('results').open);
});

test('the chase camera reveals dropped orbs, hides the old body and faces the new head', () => {
  const sandbox = vm.createContext({});
  for (const file of ['game.js','render.js']) vm.runInContext(source(file),sandbox);
  const world = new sandbox.SpaceGame.World(42);
  world.snakes.length = 1;
  const renderer = Object.create(sandbox.SpaceRenderer.prototype);
  const orbs = [], parts = [];
  Object.assign(renderer,{
    scene: {w:1440,h:900}, particles: [],
    shell(...args) { parts.push(args); }, orb(...args) { orbs.push(args); },
    lights: {add() {}}
  });
  const p = world.player;
  renderer.reset();
  for (let i=0;i<400 && p.alive;i++) world.step(1/60,i<170 ? 0 : 1);
  assert.ok(!p.alive);
  renderer.reset(p.heading);
  renderer.burst(world.events.find(e=>e.type==='death'),p.body);
  for (let i=0;i<50;i++) world.step(1/60);
  renderer.chase(world,1/60);
  assert.equal(parts.length,0);
  assert.equal(orbs.length,world.foods.length);
  assert.ok(renderer.cy>10);
  assert.ok(world.foods.filter(f=>f.fromPlayer).every(f=>orbs.some(o=>o[0]===f.x && o[2]===f.z)));
  for (let i=0;i<30 && !p.alive;i++) world.step(1/60);
  assert.ok(p.alive);
  renderer.reset(p.heading);
  renderer.chase(world,1/60);
  assert.equal(parts.length,20);
  assert.ok(Math.abs(renderer.project(p.x,.7,p.z).x-.5)<1e-6);
});
