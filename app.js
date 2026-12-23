(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const scene = $('space'), scoreboard = $('results'), guide = $('how');
  const held = new Set(), audio = new SpaceAudio();
  const swatches = [...document.querySelectorAll('.livery button')];
  const radar = $('map').getContext('2d');
  const labels = [];
  const fixedStep = 1 / 60;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarsePointer = window.matchMedia('(pointer: coarse)');
  const portrait = window.matchMedia('(orientation: portrait)');
  const stick = $('joystick'), thumb = $('thumb'), boostButton = $('touchBoost');
  let touch = false, rotateRequired = false, touchSteer = 0;
  let stickPointer = null, boostPointer = null;
  let mode = 'menu', color = '#29f4ff', world = null, renderer;
  const records = { rush: 0, endless: 0 };
  let variant = 'rush', elapsed = 0, lastTime = 0, pending = 0;
  let lastMenu = -Infinity, stale = true, noticeUntil = 0;
  let animation, messageTimer;
  let music = true, boostTap = false, bonusUntil = 0, impact = 0;

  let chinese = false;
  const t = (en, zh) => chinese ? zh : en;
  // Capture the English HTML once, keeping icons and keyboard shortcuts intact.
  const copy = [];
  for (const [key, attr] of [['zh', null], ['zh-label', 'aria-label'], ['zh-title', 'title']]) {
    for (const node of document.querySelectorAll('[data-' + key + ']')) {
      const en = attr ? node.getAttribute(attr) : node.textContent;
      const zh = node.getAttribute('data-' + key);
      copy.push(() => {
        if (attr) node.setAttribute(attr, t(en, zh));
        else node.textContent = t(en, zh);
      });
    }
  }
  function language(zh) {
    chinese = zh;
    document.documentElement.lang = t('en', 'zh-CN');
    document.title = t('3D Snake Battle', '3D Snake Battle · 贪吃蛇大作战');
    $('english').setAttribute('aria-pressed',String(!zh));
    $('chinese').setAttribute('aria-pressed',String(zh));
    for (const translate of copy) translate();
    icon('pause','pause-icon',t('Pause','暂停游戏'),'Esc');
    soundIcons();
    updateScreen();
    if (!renderer) $('message').textContent = graphicsError();
  }
  function graphicsError() {
    return t('Could not start 3D graphics. Open this page in a browser with WebGL 2.',
      '无法初始化 3D 场景。请用支持 WebGL 2 的浏览器打开游戏。');
  }

  function resetStick() {
    stickPointer = null;
    touchSteer = 0;
    thumb.style.transform = '';
    stick.setAttribute('aria-valuenow','0');
    stick.classList.toggle('pressed',false);
  }

  function resetBoost() {
    boostPointer = null;
    boostButton.classList.toggle('pressed',false);
  }

  function clearInput() {
    held.clear();
    boostTap = false;
    const left = stickPointer, right = boostPointer;
    resetStick();
    resetBoost();
    if (left !== null && stick.hasPointerCapture(left)) stick.releasePointerCapture(left);
    if (right !== null && boostButton.hasPointerCapture(right)) boostButton.releasePointerCapture(right);
  }

  function changeMode(next) {
    mode = next;
    document.body.dataset.mode = mode;
    $('home').hidden = mode !== 'menu';
    $('hud').hidden = $('pause').hidden = mode !== 'playing';
    clearInput();
    audio.setBoost(false);
    audio.setDrive(false);
    if (mode === 'menu' || mode === 'paused') audio.setPlayback(false);
    pending = 0;
    lastTime = performance.now();
    stale = true;
  }

  function selectVariant(next) {
    variant = next;
    for (const key of ['rush','endless']) {
      $(key).setAttribute('aria-pressed',String(key === next));
      $(key+'Info').hidden = key !== next;
    }
    $('best').textContent = records[next];
    clickSound();
  }

  function saveScore() {
    if (world && (world.finished || world.mode === 'endless')) {
      records[world.mode] = Math.max(records[world.mode],world.player.score);
    }
    $('best').textContent = records[variant];
  }

  function start() {
    if (!renderer || guide.open || rotateRequired) return;
    enableGameAudio();
    if (scoreboard.open) scoreboard.close();
    saveScore();
    world = new SpaceGame.World(undefined,variant);
    world.player.color = color;
    // The next match can have fewer rivals than the last one.
    $('labels').replaceChildren();
    labels.length = 0;
    renderer.reset();
    $('notice').textContent = '';
    $('bonus').textContent = '';
    bonusUntil = noticeUntil = impact = 0;
    changeMode('playing');
    audio.play('start');
  }

  const secondsLeft = () => Math.ceil(world.remaining - 1e-9);
  function clockText() {
    const seconds = secondsLeft();
    return Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
  }

  function roleName(snake) {
    if (snake.role === 'hunter') return t('Hunter','猎手');
    if (snake.role === 'runner') return t('Runner','连吃');
    return t('Scavenger','拾荒');
  }

  function leaderboard(order) {
    const list = $('leaders');
    list.replaceChildren();
    for (const [index,snake] of order.entries()) {
      if (index >= 3 && snake !== world.player) continue;
      const row = document.createElement('li');
      const name = document.createElement('span'), points = document.createElement('b');
      name.textContent = '#' + (index+1) + '  ' + (snake === world.player ?
        t('YOU','你') : snake.name + ' · ' + roleName(snake));
      name.style.color = snake.color;
      points.textContent = snake.score;
      row.append(name,points);
      list.append(row);
    }
  }

  function showStats(finished) {
    if (mode !== 'playing') return;
    const p = world.player;
    changeMode(finished ? 'finished' : 'paused');
    $('leaders').hidden = !finished;
    $('resume').hidden = finished;
    $('again').className = finished ? 'primary' : 'secondary';
    $('againLabel').textContent = finished ? t('Play again','再来一局') : t('New game','重开一局');
    $('againKey').textContent = finished ? 'Enter' : 'R';
    if (finished) {
      const order = world.standings(), place = order.indexOf(p) + 1;
      const record = p.score > records.rush;
      saveScore();
      leaderboard(order);
      audio.play(place === 1 ? 'win' : 'finish');
      $('statusline').textContent = t('SCORE RUSH  ·  FINAL','限时积分赛  ·  最终排名');
      $('resultTitle').textContent = place === 1 ? t('You won!','你是冠军！') :
        t('Rank #' + place + ' / ' + order.length,'第 ' + place + ' 名 / 共 ' + order.length + ' 名');
      const gap = order[0].score - p.score;
      $('reason').textContent = (record ? t('New best! ','新纪录！') : t('Best ','最高分 ')) + records.rush +
        (gap ? t('  ·  ' + gap + ' points behind first','  ·  距第一名差 ' + gap + ' 分') : '');
    } else {
      audio.play('pause');
      $('statusline').textContent = variant === 'rush' ? t('SCORE RUSH','限时积分赛') + '  ·  ' + clockText() : t('ENDLESS','无限模式');
      $('resultTitle').textContent = t('Paused','游戏暂停');
      $('reason').textContent = touch ? t('Tap Resume to continue','轻点「继续游戏」返回赛场') :
        t('Press Esc to resume','按 Esc 继续游戏');
    }
    $('total').textContent = p.score;
    $('size').textContent = p.alive ? p.body.length : '—';
    $('out').textContent = p.kills;
    $('bestChain').textContent = p.bestChain;
    $('passes').textContent = p.grazes;
    scoreboard.showModal();
    $(finished ? 'again' : 'resume').focus({preventScroll:true});
  }
  const pause = () => showStats(false);

  function resume() {
    if (mode !== 'paused' || !renderer || rotateRequired) return;
    enableGameAudio();
    scoreboard.close();
    changeMode('playing');
    audio.play('resume');
  }

  function back() {
    scoreboard.close();
    saveScore();
    world = null;
    renderer?.reset();
    changeMode('menu');
    clickSound();
  }

  function icon(id, symbol, title, shortcut) {
    const btn = $(id);
    btn.title = title + ' (' + shortcut + ')';
    btn.setAttribute('aria-label', title);
    btn.querySelector('use').setAttribute('href','#' + symbol);
  }
  function soundIcons() {
    const retry = audio.needsGesture;
    const action = retry ? t('Tap to enable sound','点按恢复声音') :
      audio.muted ? t('Unmute','取消静音') : t('Mute','静音');
    icon('sound', audio.muted || retry ? 'sound-off' : 'sound-on', action, 'M');
    $('sound').classList.toggle('retry', retry);

    icon('music', music ? 'music-on' : 'music-off', music ? t('Music off','关闭音乐') : t('Music on','开启音乐'), 'N');
    $('music').setAttribute('aria-pressed', String(music));
  }
  audio.onStateChange = soundIcons;
  function enableGameAudio() {
    if (touch) audio.setPlayback(true);
    audio.unlock();
  }
  function clickSound() {
    audio.unlock();
    audio.play('click');
  }
  function mute() {
    if (!audio.needsGesture) audio.setMuted(!audio.muted);
    if (!audio.muted) {
      if (mode === 'playing') enableGameAudio();
      else audio.unlock();
      audio.play('resume');
    }
    soundIcons();
  }
  function toggleMusic() {
    music = !music;
    if (!music) audio.setDrive(false);
    soundIcons();
    clickSound();
  }
  const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const root = document.documentElement;
  async function fullscreen() {
    try {
      if (fullElement()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else await (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    } catch {
      $('message').textContent = t('Full screen is unavailable. You can keep playing in this window.','此窗口无法进入全屏，可以继续在窗口中游玩。');
      $('message').hidden = false;
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => $('message').hidden = true, 2200);
    }
  }
  function updateScreen() {
    icon('full',fullElement() ? 'contract' : 'expand',fullElement() ? t('Exit full screen','退出全屏') : t('Full screen','全屏'),'F');
    stale = true;
  }
  if (!root.requestFullscreen && !root.webkitRequestFullscreen) $('full').hidden = true;
  document.addEventListener('fullscreenchange',updateScreen);
  document.addEventListener('webkitfullscreenchange',updateScreen);

  function onClick(btn, fn) {
    btn.addEventListener('click', () => {
      btn.blur();
      fn();
    });
  }
  onClick($('english'),() => language(false));
  onClick($('chinese'),() => language(true));
  onClick($('rush'),() => selectVariant('rush'));
  onClick($('endless'),() => selectVariant('endless'));
  onClick($('start'),start);
  onClick($('sound'),mute);
  onClick($('music'),toggleMusic);
  onClick($('full'),fullscreen);
  onClick($('pause'),pause);
  onClick($('again'),start);
  onClick($('resume'),resume);
  // Keep audio activation inside a real touch event, even if Safari delays
  // the synthetic click. The click still owns starting/resuming the match.
  for (const btn of [$('start'), $('again'), $('resume')]) {
    btn.addEventListener('touchend', () => {
      if (touch && !rotateRequired && renderer) enableGameAudio();
    }, { passive: true });
  }
  onClick($('back'),back);
  onClick($('help'),() => { clickSound(); guide.showModal(); });
  const closeHelp = () => { clickSound(); guide.close(); };
  onClick($('understood'),closeHelp);
  onClick(guide.querySelector('.dismiss'),closeHelp);
  scoreboard.addEventListener('cancel',e => {
    e.preventDefault();
    if (mode === 'paused') resume();
    else back();
  });
  for (const btn of swatches) {
    onClick(btn,() => {
      color = btn.style.getPropertyValue('--swatch').trim();
      for (const option of swatches) option.setAttribute('aria-pressed',String(option === btn));
      stale = true;
      clickSound();
    });
  }

  const controlKeys = new Set(['KeyA','KeyD','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space']);
  const accelerating = () => boostPointer !== null || held.has('ShiftLeft') || held.has('ShiftRight') || held.has('Space');

  // The joystick and dash button own separate contacts. Each stays active
  // when that thumb slides outside its target or the other thumb lifts.
  function moveStick(e) {
    if (e.pointerId !== stickPointer) return;
    const box = stick.getBoundingClientRect();
    const travel = box.width * .30;
    if (!travel) return;
    const dx = e.clientX - box.left - box.width / 2;
    const dy = e.clientY - box.top - box.height / 2;
    const scale = Math.min(1, travel / Math.hypot(dx,dy));
    const x = dx * scale, y = dy * scale;
    thumb.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    // Ignore the slight drift that comes from resting a thumb on the stick.
    const dead = .14;
    touchSteer = Math.sign(x) * Math.max(0, Math.abs(x) / travel - dead) / (1-dead);
    stick.setAttribute('aria-valuenow',String(Math.round(touchSteer * 100)));
  }
  for (const control of [stick,boostButton]) {
    const isStick = control === stick;
    control.addEventListener('contextmenu',e => e.preventDefault());
    control.addEventListener('pointerdown',e => {
      if (!touch || rotateRequired || mode !== 'playing' || !world.player.alive) return;
      if ((isStick ? stickPointer : boostPointer) !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      if (audio.needsGesture) enableGameAudio();
      control.setPointerCapture(e.pointerId);
      control.classList.toggle('pressed',true);
      if (isStick) {
        stickPointer = e.pointerId;
        moveStick(e);
      } else {
        if (!accelerating()) boostTap = true;
        boostPointer = e.pointerId;
      }
    });
    control.addEventListener('touchend', () => {
      if (mode === 'playing' && audio.needsGesture) enableGameAudio();
    }, { passive: true });
    for (const event of ['pointerup','pointercancel','lostpointercapture']) {
      control.addEventListener(event,e => {
        if (isStick && e.pointerId === stickPointer) resetStick();
        if (!isStick && e.pointerId === boostPointer) {
          resetBoost();
          // A tap can begin and end between two simulation ticks.
          if (event !== 'pointerup' && !accelerating()) boostTap = false;
        }
      });
    }
  }
  stick.addEventListener('pointermove',moveStick);

  function updateDevice() {
    // An explicit #touch link also lets hybrid devices use the touch layout.
    const next = coarsePointer.matches || window.location?.hash === '#touch';
    const vertical = next && portrait.matches;
    if (touch !== next || vertical !== rotateRequired) clearInput();
    touch = next;
    rotateRequired = vertical;
    document.body.dataset.touch = String(touch);
    document.body.dataset.portrait = String(vertical);
    $('touchControls').hidden = !touch || vertical;
    const prompt = $('rotatePrompt');
    if (vertical) {
      if (mode === 'playing') pause();
      if (!prompt.open) prompt.showModal();
    } else if (prompt.open) prompt.close();
    stale = true;
  }
  $('rotatePrompt').addEventListener('cancel',e => e.preventDefault());
  for (const media of [coarsePointer,portrait]) {
    if (media.addEventListener) media.addEventListener('change',updateDevice);
    else media.addListener(updateDevice);
  }
  window.addEventListener('hashchange',updateDevice);
  updateDevice();

  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || guide.open || !renderer || rotateRequired) return;
    const code = e.code;
    if (mode === 'playing' && controlKeys.has(code)) {
      e.preventDefault();
      if (!world.player.alive || (e.repeat && !held.has(code))) return;
      const before = accelerating();
      held.add(code);
      if (!before && accelerating() && !e.repeat) boostTap = true;
      return;
    }
    if (e.repeat) {
      if (code === 'Space' || code === 'Enter') e.preventDefault();
      return;
    }
    if (code === 'Enter' && e.target instanceof HTMLButtonElement) return;
    if (code === 'KeyM') mute();
    else if (code === 'KeyN') toggleMusic();
    else if (code === 'KeyF' && !$('full').hidden) fullscreen();
    else if (code === 'Enter' || code === 'NumpadEnter') {
      if (mode === 'menu' || mode === 'finished') start();
      else if (mode === 'paused') resume();
    } else if (code === 'Escape' || code === 'KeyP') {
      if (mode === 'playing') pause();
      else if (mode === 'paused') resume();
      else if (mode === 'finished' && code === 'Escape') back();
      else return;
    } else if (code === 'KeyR' && world) start();
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup',e => held.delete(e.code));
  function autoPause() {
    held.clear();
    if (mode === 'playing') pause();
  }
  window.addEventListener('blur',autoPause);
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) autoPause();
    stale = true;
    lastTime = performance.now();
  });
  window.addEventListener('resize',() => { stale = true; });

  function feedback(ev) {
    if (ev.type === 'death') {
      const snake = world.snakes.find(s => s.id === ev.id);
      renderer.burst(ev, snake.body);
      if (ev.id === 0) {
        clearInput();
        bonusUntil = noticeUntil = impact = 0;
        $('notice').textContent = $('bonus').textContent = '';
        $('crashReason').textContent = t(snake.reasonEn, snake.reason);
        audio.setBoost(false);
        audio.play('death');
      }
      return;
    }
    if (ev.id !== 0 || ev.type === 'boost') return;
    if (ev.type === 'respawn') {
      renderer.reset(world.player.heading);
      renderer.burst(ev);
      audio.play('resume');
      if (world.foods.some(f => f.fromPlayer)) {
        $('notice').dataset.kind = 'trail';
        $('notice').textContent = t('Follow the gold dots to reclaim your orbs','沿小地图金点找回掉落的彩球');
        noticeUntil = world.time + 2;
      }
      return;
    }
    if (!world.player.alive) return;
    audio.play(ev.type);
    renderer.burst(ev);
    if (ev.type === 'chain') {
      $('bonus').textContent = '+' + ev.points;
      bonusUntil = world.time + .72;
    }
    if (ev.type === 'kill' || ev.type === 'graze') {
      const kill = ev.type === 'kill';
      if (kill && !reduceMotion.matches) impact = .22;
      if (!kill && world.time < noticeUntil && $('notice').dataset.kind === 'kill') return;
      $('notice').dataset.kind = ev.type;
      $('notice').textContent = (kill ? t('KO · ','淘汰 ') + ev.name : t('Near miss','擦身脱险')) + '  +' + ev.points + t('  ·  Dash recharged','  ·  冲刺已刷新');
      noticeUntil = world.time + (kill ? 1.65 : 1.15);
    }
  }

  function simulate(dt) {
    const keyboard = Number(held.has('ArrowRight') || held.has('KeyD')) -
                     Number(held.has('ArrowLeft') || held.has('KeyA'));
    const steer = keyboard || touchSteer;
    pending += dt;
    while (pending >= fixedStep && mode === 'playing') {
      pending -= fixedStep;
      const before = secondsLeft();
      world.step(fixedStep, steer, boostTap || accelerating());
      boostTap = false;
      if (world.finished) { showStats(true); break; }
      for (const ev of world.events) feedback(ev);
      const left = secondsLeft();
      if (before !== left) {
        if (left === SpaceGame.DOUBLE_TIME) audio.play('finale');
        if (left <= 3) audio.play('tick');
      }
    }
  }

  function radarMap() {
    const ctx = radar, p = world.player;
    ctx.clearRect(0,0,336,336);
    ctx.save();
    ctx.translate(168,168);
    const circle = (x,y,r) => {
      ctx.beginPath();
      ctx.arc(x,y,r,0,2*Math.PI);
    };
    circle(0,0,160);
    ctx.fillStyle = 'rgba(3,9,33,.82)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = $('warning').hidden ? '#77dfffaa' : '#ff3877';
    ctx.stroke();
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#7fb8ff40';
    for (const r of [53,107]) { circle(0,0,r); ctx.stroke(); }
    ctx.beginPath();
    ctx.moveTo(-160,0); ctx.lineTo(160,0);
    ctx.moveTo(0,-160); ctx.lineTo(0,160);
    ctx.stroke();
    ctx.rotate(-p.heading);
    ctx.scale(160/world.radius,160/world.radius);
    ctx.fillStyle = '#ffcf5b';
    for (const f of world.foods) {
      if (!f.fromPlayer) continue;
      circle(f.x,f.z,1.6);
      ctx.fill();
    }
    for (const s of world.snakes) {
      if (!s.alive) continue;
      ctx.strokeStyle = ctx.fillStyle = s.color;
      ctx.lineWidth = s === p ? 3.5 : 2.6;
      ctx.beginPath();
      ctx.moveTo(s.x,s.z);
      for (let i=1; i<s.body.length; i+=2) ctx.lineTo(s.body[i].x,s.body[i].z);
      ctx.stroke();
      if (s !== p) {
        circle(s.x,s.z,3.4);
        ctx.fill();
        if (s.attacking) {
          circle(s.x,s.z,6.4);
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = '#ffca55';
          ctx.stroke();
        }
      }
    }
    if (!p.alive) { ctx.restore(); return; }
    ctx.translate(p.x,p.z);
    ctx.rotate(p.heading);
    ctx.fillStyle = 'white';
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#071633';
    ctx.beginPath(); ctx.moveTo(0,-9); ctx.lineTo(6.8,6);
    ctx.lineTo(0,3.2); ctx.lineTo(-6.8,6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function updateRace() {
    $('rushHud').hidden = variant !== 'rush';
    if (variant !== 'rush') return;
    const p = world.player, order = world.standings(), place = order.indexOf(p)+1;
    const target = order[place === 1 ? 1 : 0];
    const gap = Math.abs(target.score-p.score);
    $('clock').textContent = clockText();
    $('place').textContent = '#' + place + ' / ' + order.length;
    $('gap').textContent = !gap ? t('Tied on points','与对手同分') : place === 1 ?
      t('Leading by ' + gap,'领先 ' + gap + ' 分') : t(target.name + ' leads by ' + gap,'落后 ' + target.name + ' ' + gap + ' 分');
    $('double').hidden = world.multiplier === 1;
    $('rushHud').classList.toggle('finale',world.multiplier === 2);
  }

  function updateHud() {
    const p = world.player;
    updateRace();
    audio.setBoost(p.boosting);
    audio.setDrive(music, Math.max(world.pressure, world.multiplier === 2 ? .78 : 0,
      p.dashing ? 1 : p.boosting ? .68 : 0));
    $('score').textContent = p.score;
    $('length').textContent = p.alive ? p.body.length : '—';
    $('respawn').hidden = p.alive;
    $('hud').classList.toggle('respawning',!p.alive);
    if (!p.alive) {
      const seconds = Math.max(0, Math.ceil((p.respawnAt - world.time) * 10 - 1e-8) / 10).toFixed(1);
      $('respawnTime').textContent = t('Respawning in ' + seconds + ' s', seconds + ' 秒后重生');
    }
    $('kills').textContent = p.kills;
    $('speed').textContent = p.speed.toFixed(1);
    const cooldown = Math.max(0,p.dashReady-world.time);
    $('bar').style.transform = 'scaleX(' + (1-cooldown/SpaceGame.DASH_COOLDOWN) + ')';
    if (touch) {
      $('chargeRing').style.strokeDashoffset = String(100*cooldown/SpaceGame.DASH_COOLDOWN);
      $('boostLabel').textContent = p.dashing ? t('Dash!','冲刺中') :
        p.boostHeld ? t('Boost','加速中') : cooldown > 0 ? (Math.ceil(cooldown*10)/10).toFixed(1) + ' s' :
        t('Dash','冲刺');
    }
    $('dashState').textContent = p.dashing ? t('Dashing','冲刺中') :
      cooldown > 0 ? t('Dash in ','冲刺冷却 ') + (Math.ceil(cooldown*10)/10).toFixed(1) + ' s' :
      p.boostHeld ? t('Release, then tap to dash','松开再按冲刺') : t('Dash ready','冲刺就绪');
    $('hud').classList.toggle('ready',!cooldown);
    $('hud').classList.toggle('boost',p.boosting);
    $('combo').hidden = p.chain < 2;
    if (p.chain >= 2) {
      $('comboCount').textContent = p.chain;
      $('countdown').style.transform = 'scaleX(' + ((p.chainUntil-world.time)/SpaceGame.CHAIN_TIME) + ')';
    }
    if (bonusUntil && world.time > bonusUntil) {
      $('bonus').textContent = '';
      bonusUntil = 0;
    }
    if (noticeUntil && world.time > noticeUntil) {
      $('notice').textContent = '';
      noticeUntil = 0;
    }
    const dist = world.radius - Math.hypot(p.x,p.z);
    $('warning').hidden = !p.alive || (dist > 6 &&
        (dist > 1.7 * p.speed || p.x*Math.sin(p.heading) - p.z*Math.cos(p.heading) < 0));
    let activeRivals = 0;
    for (const s of world.snakes) {
      if (s === p) continue;
      if (s.alive) activeRivals++;
      if (!labels[s.id]) {
        const label = document.createElement('span');
        $('labels').append(label);
        label.textContent = s.name;
        label.style.color = s.color;
        labels[s.id] = label;
      }
      const tag = labels[s.id], pt = renderer.project(s.x, 1.95, s.z);
      tag.hidden = !s.alive || !pt || pt.d > 47 || pt.x < .035 || pt.x > .965 || pt.y < .18 || pt.y > .86;
      if (!tag.hidden) {
        const detail = pt.d < 30 && !s.attacking ? ' · ' + roleName(s) : '';
        const name = s.name + detail;
        if (tag.textContent !== name) tag.textContent = name;
        tag.classList.toggle('intercept',!!s.attacking);
        tag.style.left = pt.x*100 + '%';
        tag.style.top = pt.y*100 + '%';
        tag.style.opacity = Math.min(1, (47-pt.d)/12);
      }
    }
    $('rivalCount').textContent = activeRivals + ' / ' + (world.snakes.length - 1);
    radarMap();
  }

  function draw(now) {
    const dt = Math.min(.1,Math.max(0,(now-lastTime)/1000));
    lastTime = now;
    if (mode === 'playing') {
      // Ease out of a 220 ms slow-motion beat without dropping input ticks.
      const gameDt = dt * (1-2.5*impact);
      impact = Math.max(0, impact-dt);
      simulate(gameDt);
      renderer.reducedMotion = reduceMotion.matches;
      renderer.draw(world,gameDt,world.time);
      if (mode === 'playing') updateHud();
      stale = false;
    } else if (mode === 'menu') {
      if (stale || (!rotateRequired && !guide.open && !reduceMotion.matches && now-lastMenu >= 1000/32)) {
        elapsed += Math.min(.07,(now-lastMenu)/1000);
        renderer.draw(null,0,elapsed,color);
        lastMenu = now;
        stale = false;
      }
    } else if (stale) {
      renderer.draw(world,0,world.time);
      stale = false;
    }
    animation = requestAnimationFrame(draw);
  }

  function init() {
    try {
      renderer = new SpaceRenderer(scene);
      $('message').hidden = true;
      stale = true;
      lastTime = performance.now();
      animation = requestAnimationFrame(draw);
    } catch (err) {
      console.error('3D Snake Battle',err);
      $('message').textContent = graphicsError();
      $('message').hidden = false;
    }
  }
  scene.addEventListener('webglcontextlost',e => {
    e.preventDefault();
    cancelAnimationFrame(animation);
    autoPause();
    renderer = null;
    $('message').textContent = t('Graphics interrupted. Waiting for recovery.','图形上下文暂时中断，正在等待恢复。');
    $('message').hidden = false;
  });
  scene.addEventListener('webglcontextrestored',init);
  init();
})();
