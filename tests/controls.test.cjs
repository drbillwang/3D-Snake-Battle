'use strict';
// Exercise the real input handlers and game loop without a browser or a GPU.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function harness(...seeds) {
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
    addEventListener(type, handler) { this.listeners[type] = handler; }
    dispatch(type, code, repeat = false) { this.listeners[type]({code, repeat, preventDefault() {}}); }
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
  const window = Object.assign(new Element(), {matchMedia: () => ({matches:false})});
  let frame, now = 0, round, cameraHeading;
  const cues = [];
  const sandbox = vm.createContext({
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
    step, window, byId, translations, gold, cues, cameraHeading: () => cameraHeading,
    key: (code, repeat) => window.dispatch('keydown',code,repeat),
    release: code => window.dispatch('keyup',code),
    click: id => byId(id).dispatch('click'), mode: () => document.body.dataset.mode, round: () => round
  };
}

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
