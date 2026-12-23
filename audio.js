// Synthesized locally. Creating the game does not request audio playback.
globalThis.SpaceAudio = class SpaceAudio {
  constructor() {
    this.muted = false;
    this.boosting = false;
    this.lastBite = -Infinity;
    this.lastCue = {};
    this.cooldown = {
      dash: 0.16, graze: 0.2, chain: 0.14, kill: 0.15,
      finale: 1, tick: 0.5, finish: 1, win: 1
    };
    this.scale = [587.33, 659.26, 739.99, 880, 987.77, 1174.66, 1318.51, 1174.66];
    // Eight bars of Bm7, Gadd9, D and A, with a two-bar turnaround.
    this.chords = [
      [123.47, 293.66, 369.99, 440], [98, 246.94, 293.66, 440],
      [146.83, 220, 293.66, 369.99], [110, 220, 277.18, 329.63]
    ];
    this.bars = [0, 1, 2, 3, 0, 1, 3, 3];
  }

  // Request media playback for the match only. Older Safari versions may
  // expose Web Audio without exposing the page's audio session.
  setPlayback(active) {
    try {
      const session = globalThis.navigator?.audioSession;
      if (!session) return;
      if (active && !this.muted) {
        if (session.type === 'auto') {
          session.type = 'playback';
          this.ownsSession = true;
        }
      } else if (this.ownsSession) {
        if (session.type === 'playback') session.type = 'auto';
        this.ownsSession = false;
      }
    } catch {
      // An unsupported session type must not disable Web Audio.
    }
  }

  get needsGesture() {
    return !!this.attempted && !this.muted && this.ctx?.state !== 'running';
  }

  _stateChanged() {
    if (this.ctx?.state === 'running') {
      this._updateWind();
      if (this.pendingCue) {
        const cue = this.pendingCue;
        this.pendingCue = null;
        this.play(cue);
      }
    } else {
      this.setDrive(false);
    }
    this.onStateChange?.();
  }

  unlock() {
    if (this.muted || this.ctx?.state === 'running') return;
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    this.attempted = true;
    try {
      if (!Context) return;
      if (!this.ctx || this.ctx.state === 'closed') {
        const ctx = new Context();
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.75;
        this.master.connect(ctx.destination);
        this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.drive = this.wind = null;
        this.lastBite = -Infinity;
        this.lastCue = {};
        this.ctx = ctx;
        ctx.onstatechange = () => {
          if (ctx === this.ctx) this._stateChanged();
        };
      }
      const ctx = this.ctx;
      if (ctx.state !== 'running') {
        // Do both synchronously in the user gesture, including on touchend.
        // Safari can also report "interrupted" after a call or screen lock.
        ctx.resume().catch(() => this.onStateChange?.());
        const prime = ctx.createBufferSource();
        prime.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        prime.connect(this.master);
        prime.start(0);
      }
    } catch {
      // Audio may be unavailable in a restricted browser.
    } finally {
      this._stateChanged();
    }
  }

  setMuted(value) {
    this.muted = !!value;
    if (this.muted) {
      this.pendingCue = null;
      this.setPlayback(false);
    }
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.008);
    this._updateWind();
    if (this.muted) this.setDrive(false);
  }

  setBoost(value) {
    if (this.boosting === !!value) return;
    this.boosting = !!value;
    this._updateWind();
  }

  _updateWind() {
    if (!this.ctx || this.ctx.state === 'closed') return;
    const t = this.ctx.currentTime;
    if (this.boosting && !this.muted && this.ctx.state === 'running') {
      if (this.wind) return;
      const source = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const level = this.ctx.createGain();
      source.buffer = this.noise;
      source.loop = true;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(240, t);
      filter.frequency.setTargetAtTime(850, t, 0.18);
      level.gain.setValueAtTime(0, t);
      level.gain.setTargetAtTime(0.085, t, 0.06);
      source.connect(filter).connect(level).connect(this.master);
      source.start(t);
      this.wind = { source, level };
    } else if (this.wind) {
      this.wind.level.gain.setTargetAtTime(0, t, 0.035);
      this.wind.source.stop(t + 0.23);
      this.wind = null;
    }
  }

  _voice(source, output, t, duration, volume, bus) {
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0, t);
    envelope.gain.linearRampToValueAtTime(volume, t + 0.007);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    output.connect(envelope).connect(bus);
    source.start(t);
    source.stop(t + duration);
  }

  _tone(t, hz, duration, volume, endHz = hz, type = 'sine', bus = this.master) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + duration);
    this._voice(osc, osc, t, duration, volume, bus);
  }

  _sweep(t, hz, endHz, duration, volume, bus = this.master) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hz, t);
    filter.frequency.exponentialRampToValueAtTime(endHz, t + duration * 0.35);
    source.connect(filter);
    this._voice(source, filter, t, duration, volume, bus);
  }

  // Called once per frame. The audio clock keeps 125 BPM through frame jitter.
  // Schedule just ahead, skip missed notes on a stall and never start a timer.
  setDrive(active, intensity = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!active || this.muted || this.ctx.state !== 'running') {
      if (this.drive) {
        this.drive.gain.setTargetAtTime(0, t, 0.009);
        this.drive = null;
      }
      return;
    }
    if (!this.drive) {
      this.drive = this.ctx.createGain();
      this.drive.gain.value = 0.36;
      this.drive.connect(this.master);
      this.nextBeat = t + 0.01;
      this.tick = 0;
    }
    const step = 0.12; // Sixteenth note
    if (this.nextBeat < t) {
      const missed = Math.ceil((t - this.nextBeat) / step);
      this.tick += missed;
      this.nextBeat += missed * step;
    }
    while (this.nextBeat < t + step) {
      this._beat(this.nextBeat, this.tick++, Math.min(1, Math.max(0, intensity || 0)));
      this.nextBeat += step;
    }
  }

  _beat(t, tick, energy) {
    const bus = this.drive;
    const bar = Math.floor(tick / 16) % this.bars.length;
    const chord = this.chords[this.bars[bar]];
    const i = tick % 16;
    if (i % 4 === 0) {
      this._tone(t, 145, 0.095, 0.18, 47, 'sine', bus);
      this._tone(t + 0.014, 72, 0.36, 0.17, 44, 'sine', bus);
    }
    if (i % 8 === 4) {
      this._sweep(t, 2600, 1300, 0.24, 0.17, bus);
      this._tone(t, 183, 0.17, 0.06, 146, 'triangle', bus);
    }
    if (i % 4 === 2 || (energy > 0.55 && i % 2 === 1)) {
      this._sweep(t, 7100, 5800, i % 2 ? 0.055 : 0.11, 0.038 + 0.035 * energy, bus);
    }
    if ([0, 3, 6, 8, 10, 14].includes(i) || (energy > 0.35 && i === 13)) {
      const bass = chord[0] * (i === 10 ? 1.5 : 1);
      this._tone(t, bass, 0.45, 0.095 + 0.035 * energy, bass, 'triangle', bus);
      this._tone(t, bass / 2, 0.42, 0.08, bass / 2, 'sine', bus);
    }
    if (i === 2 || i === 11 || (energy > 0.3 && i % 4 === 3)) {
      const hz = chord[1 + (Math.floor(i / 4) + bar) % 3];
      this._tone(t, hz, 0.58, 0.038 + 0.04 * energy, hz, 'triangle', bus);
      this._tone(t + 0.18, hz * 2, 0.39, 0.017, hz * 2, 'sine', bus);
    }
  }

  play(kind) {
    if (!this.ctx || this.muted || this.ctx.state === 'closed') return;
    if (this.ctx.state !== 'running') {
      // Keep one introductory cue, never a backlog of pickups or dashes.
      if (kind === 'start' || kind === 'resume') this.pendingCue = kind;
      if (kind === 'pause' || kind === 'finish' || kind === 'win') this.pendingCue = null;
      return;
    }
    const t = this.ctx.currentTime;
    if (this.cooldown[kind]) {
      if (t - this.lastCue[kind] < this.cooldown[kind]) return;
      this.lastCue[kind] = t;
    }
    switch (kind) {
      case 'start':
        this.lastBite = -Infinity;
        this.lastCue = {};
        [293.66, 440, 659.26, 739.99].forEach((hz, i) =>
          this._tone(t + i * 0.074, hz, 0.49, 0.1, hz, 'triangle'));
        this._tone(t, 146.83, 0.75, 0.1);
        break;
      case 'finale':
        // A rising pair of pulses marks the double-score window.
        [440, 587.33].forEach((hz, i) => {
          this._tone(t + i * 0.17, hz, 0.34, 0.105, hz, 'triangle');
          this._tone(t + i * 0.17, hz * 2, 0.25, 0.05);
        });
        break;
      case 'tick':
        this._tone(t, 880, 0.115, 0.078, 830, 'triangle');
        break;
      case 'finish':
        [440, 369.99, 293.66].forEach((hz, i) =>
          this._tone(t + i * 0.12, hz, 0.54, 0.1, hz, 'triangle'));
        this._tone(t + 0.24, 146.83, 0.68, 0.095);
        break;
      case 'win':
        [293.66, 440, 587.33, 739.99, 880].forEach((hz, i) =>
          this._tone(t + i * 0.09, hz, 0.52, 0.1, hz, 'triangle'));
        this._tone(t + 0.54, 1174.66, 0.75, 0.085);
        this._tone(t + 0.54, 293.66, 0.83, 0.095);
        break;
      case 'eat': {
        // A dense trail of orbs sounds like one ascending phrase.
        const gap = t - this.lastBite;
        if (gap < 0.052) return;
        this.note = gap > 0.7 ? 0 : (this.note + 1) % this.scale.length;
        this.lastBite = t;
        const hz = this.scale[this.note];
        this._tone(t, hz, 0.24, 0.095, hz * 1.012);
        this._tone(t, hz * 2, 0.1, 0.026);
        break;
      }
      case 'dash':
        this._tone(t, 182, 0.22, 0.14, 48, 'triangle');
        this._tone(t, 138, 0.36, 0.074, 980);
        this._sweep(t, 370, 3200, 0.45, 0.26);
        break;
      case 'graze':
        this._tone(t, 880, 0.11, 0.07, 1318.51);
        this._tone(t + 0.05, 1174.66, 0.56, 0.085);
        this._tone(t + 0.065, 2349.32, 0.37, 0.025);
        break;
      case 'chain':
        [739.99, 987.77, 1479.98].forEach((hz, i) =>
          this._tone(t + i * 0.043, hz, 0.33, 0.078));
        this._tone(t + 0.14, 739.99, 0.39, 0.045, 739.99, 'triangle');
        break;
      case 'kill':
        this._sweep(t, 3200, 240, 0.4, 0.22);
        this._tone(t, 196, 0.45, 0.18, 47, 'triangle');
        [440, 587.33, 739.99, 1174.66].forEach((hz, i) =>
          this._tone(t + 0.04 + i * 0.053, hz, 0.52, 0.11, hz, 'triangle'));
        break;
      case 'death':
        this._tone(t, 293.66, 0.64, 0.145, 73.42, 'triangle');
        this._tone(t + 0.08, 220, 0.68, 0.11, 55);
        this._tone(t + 0.23, 110, 0.92, 0.14, 55, 'triangle');
        break;
      case 'pause':
      case 'resume': {
        const rising = kind === 'resume';
        this._tone(t, rising ? 440 : 659.26, 0.18, 0.08);
        this._tone(t + 0.064, rising ? 659.26 : 440, 0.22, 0.08);
        break;
      }
      case 'click':
        this._tone(t, 930, 0.074, 0.063, 740);
        break;
    }
  }
};
