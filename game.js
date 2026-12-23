// Shared by the browser and the headless simulation tests.
(() => {
  'use strict';

  const TAU = 2 * Math.PI;
  const SPACING = 0.8, RADIUS = 0.6, SPEED = 10, BOOST_SPEED = 15, TURN_RATE = 3.25;
  const DASH_SPEED = 22, DASH_TIME = 0.34, DASH_COOLDOWN = 2.5, CHAIN_TIME = 1.25;
  const FOOD_COUNT = 540, PICKUP_RADIUS = 1.22;
  const START_LENGTH = 20, RESPAWN_TIME = 1.2;
  const ROUND_TIME = 180, DOUBLE_TIME = 30, OPENING_TIME = 3;
  const MIN_RIVALS = 10;
  const COLORS = ['#ff478e', '#ffe450', '#66ff86', '#51dfff', '#bf70ff', '#ff9141'];
  const RIVALS = [
    ['NOVA', '#ff3587'], ['ORBIT', '#ffc12e'], ['ECHO', '#a961ff'],
    ['PULSE', '#73ff6b'], ['AXIOM', '#ff672e'], ['KIRA', '#ff61ea'],
    ['ZEN', '#67a2ff'], ['LUX', '#eeff40'], ['VOLT', '#21ffa6'], ['RIFT', '#ff4260'],
    ['COMET', '#ff9662'], ['VEGA', '#7edcff'], ['QUARK', '#df6cff'],
    ['ION', '#00ebcf'], ['BLAZE', '#ff5138'], ['GLINT', '#fff4a1'],
    ['VEX', '#8784ff'], ['HALO', '#ff99b8'], ['PIXEL', '#bcff62'], ['FROST', '#c1efff']
  ];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
  const angleDiff = a => Math.atan2(Math.sin(a), Math.cos(a));

  function makeSnake(id, x, z, heading, length, speed) {
    const [name, color] = id ? RIVALS[id - 1] : ['YOU', '#29f4ff'];
    const body = [], trail = [];
    for (let i = 0; i <= length; i++) {
      const p = { x: x - Math.sin(heading) * i * SPACING, z: z + Math.cos(heading) * i * SPACING };
      if (i < length) body.push({ ...p });
      trail.push(p);
    }
    return {
      id, name, color, x, z, heading, radius: RADIUS, body, trail, progress: 0,
      alive: true, score: 0, kills: 0, speed, cruise: speed, boosting: false,
      steer: 0, nextThink: 0, boostUntil: 0, reason: '',
      attacking: false, attackReady: 0, cut: null, prey: 0,
      gaps: [], closeTo: [], nextGraze: [],
      dashUntil: 0, dashReady: 0, dashing: false, boostHeld: false,
      chain: 0, chainUntil: 0, bestChain: 0, grazes: 0
    };
  }

  // Keep a history of equally spaced head positions. During a turn the tail
  // traces the same arc even when the head changes speed.
  function followTrail(s, from = 1) {
    const t = s.progress / SPACING;
    for (let i = from; i < s.body.length; i++) {
      const p = s.trail[i], q = s.trail[i - 1];
      s.body[i].x = p.x + (q.x - p.x) * t;
      s.body[i].z = p.z + (q.z - p.z) * t;
    }
  }

  function move(s, dt) {
    s.heading += TURN_RATE * s.steer * dt;
    const target = s.dashing ? DASH_SPEED : s.boosting ? BOOST_SPEED : s.cruise;
    const rate = s.dashing ? 145 : s.id === 0 ? 62 : 34;
    s.speed += clamp(target - s.speed, -rate * dt, rate * dt);
    const dx = Math.sin(s.heading), dz = -Math.cos(s.heading);
    const distance = s.speed * dt;
    s.body[0].x = s.x += dx * distance;
    s.body[0].z = s.z += dz * distance;
    s.progress += distance;
    if (s.progress >= SPACING) {
      s.progress -= SPACING;
      const point = s.trail.pop();
      point.x = s.x - dx * s.progress;
      point.z = s.z - dz * s.progress;
      s.trail.unshift(point);
    }
    followTrail(s);
  }

  // Shuffle a guaranteed mix, then roll the remaining slots independently.
  // The opening interceptor always has a hunter's play style.
  function assignRoles(world, opener) {
    opener.role = 'hunter';
    const roles = ['runner', 'runner', 'scavenger', 'scavenger', 'hunter', 'hunter'];
    while (roles.length < world.snakes.length - 2) {
      const roll = world.random();
      roles.push(roll < .45 ? 'runner' : roll < .75 ? 'scavenger' : 'hunter');
    }
    for (const s of world.snakes) {
      if (s === world.player || s === opener) continue;
      s.role = roles.splice(Math.floor(world.random() * roles.length), 1)[0];
    }
  }

  // At most one hunter targets the player. Others compete with each other.
  function pickChallenger(world, dx, dz) {
    const p = world.player;
    world.nextChallenge = world.time + 0.45;
    let best = 48, challenger, close = 0;
    for (const s of world.snakes) {
      if (s === p || !s.alive) continue;
      if (s.attacking) return;
      const x = s.x - p.x, z = s.z - p.z;
      if (x * x + z * z < 18 ** 2) close++;
      const ahead = x * dx + z * dz, side = Math.abs(z * dx - x * dz);
      if (s.role !== 'hunter' || s.prey || s.attackReady > world.time || ahead < -12) continue;
      const cost = Math.hypot(ahead - 16, side - 11);
      if (cost < best) { best = cost; challenger = s; }
    }
    if (!challenger || close >= 3) return;
    challenger.attacking = true;
    challenger.attackUntil = world.time + 4.5;
  }

  function huntRival(world, s) {
    // Prefer a nearby high scorer whose path can be crossed from the side.
    let best = 26;
    for (const other of world.snakes) {
      if (!other.id || other === s || !other.alive || dist2(s, other) > 32 ** 2) continue;
      const x = other.x + Math.sin(other.heading) * 12 - s.x;
      const z = other.z - Math.cos(other.heading) * 12 - s.z;
      const forward = x * Math.sin(s.heading) - z * Math.cos(s.heading);
      if (forward < -3) continue;
      const cost = Math.hypot(x, z) - Math.min(8, other.score / 600) - Math.min(4, other.chain);
      if (cost >= best || world.snakes.some(h => h.alive && h.prey === other.id)) continue;
      best = cost;
      s.prey = other.id;
    }
    if (s.prey) s.attackUntil = world.time + 3.2;
  }

  function intercept(world, s) {
    if (s.role !== 'hunter') return null;
    const player = world.player;
    if (player.alive && world.time >= world.nextChallenge) {
      pickChallenger(world, Math.sin(player.heading), -Math.cos(player.heading));
    }
    if (world.time < OPENING_TIME) return s.attacking ? world.approach : null;
    if (s.attacking) world.nextChallenge = world.time + 1.7;
    else if (!s.prey && world.time >= s.attackReady) huntRival(world, s);
    if (!s.attacking && !s.prey) return null;
    const p = s.attacking ? player : world.snakes[s.prey];
    if (!p?.alive || world.time >= s.attackUntil || (s.cut && dist2(s, s.cut) < 3 ** 2)) {
      s.attackReady = world.time + (s.attacking ? 9 : 2 + 2 * world.random());
      s.attacking = false;
      s.prey = 0;
      s.cut = null;
      return null;
    }
    if (s.cut) return s.cut;

    // Accelerate alongside, then commit to a fixed crossing. A quick turn
    // or dash can beat the rival to that point and force it to evade.
    const dx = Math.sin(p.heading), dz = -Math.cos(p.heading);
    const x = s.x - p.x, z = s.z - p.z;
    const ahead = x * dx + z * dz, side = z * dx - x * dz;
    const lead = Math.min(25, Math.min(p.speed, BOOST_SPEED) * (0.8 + Math.abs(side) / BOOST_SPEED));
    const gate = { x: p.x + dx * lead, z: p.z + dz * lead };
    const sign = side < 0 ? -1 : 1;
    if (Math.abs(side) < 16 && ahead >= lead - 5 && ahead <= lead + 6) {
      s.cut = { x: gate.x + dz * sign * 13, z: gate.z - dx * sign * 13 };
      s.attackUntil = world.time + 1.8;
      return s.cut;
    }
    return { x: gate.x - dz * sign * 8, z: gate.z + dx * sign * 8 };
  }

  function forage(world, s) {
    // Favor reachable food in front. A pellet just outside the turn circle
    // behind the head is usually a worse choice than one farther ahead.
    const dx = Math.sin(s.heading), dz = -Math.cos(s.heading);
    const runner = s.role === 'runner', scavenger = s.role === 'scavenger';
    let target = { x: 0, z: 0 }, best = Infinity;
    for (const f of world.foods) {
      const x = f.x - s.x, z = f.z - s.z;
      const d = Math.sqrt(x * x + z * z);
      const forward = x * dx + z * dz, across = x * dz - z * dx;
      if (d * d < 2 * (s.speed / TURN_RATE) * Math.abs(across) - 4) continue;
      // Runners keep a straight chain. Scavengers will detour to a fallen
      // snake's trail, then follow the remaining drops as they are eaten.
      const detour = f.drop && d < 32 ? (scavenger ? 15 : runner ? 3 : 5) : 0;
      const cost = d + (d - forward) * (runner ? 1.35 : 1.8) - detour;
      if (cost < best) { best = cost; target = f; }
    }
    if (runner || scavenger) {
      const straight = (target.x - s.x) * dx + (target.z - s.z) * dz;
      if (straight > (runner ? 3 : target.drop ? 4 : 8)) s.boostUntil = world.time + .24;
    } else if (world.time >= s.boostUntil && best > 6 && world.random() < 0.075) {
      s.boostUntil = world.time + 0.5 + world.random() * 0.7;
    }
    return target;
  }

  function chooseSteering(world, s) {
    const route = intercept(world, s);
    const target = route || forage(world, s);
    s.boosting = world.time >= OPENING_TIME && (!!route || world.time < s.boostUntil);
    const goal = Math.atan2(target.x - s.x, s.z - target.z);
    const aim = clamp(angleDiff(goal - s.heading) / (.24 * TURN_RATE), -1, 1);
    const nearby = [];
    for (const other of world.snakes) {
      if (!other.alive) continue;
      for (let i = other === s ? 3 : 0; i < other.body.length; i++) {
        const p = other.body[i];
        if (dist2(s, p) < 23 * 23) nearby.push(p);
      }
      // A committed cutter dodges its visible target instead of anticipating
      // a dash. Other encounters get half a second of extra clearance.
      if (s.cut && (s.attacking ? other === world.player : other.id === s.prey)) continue;
      if (other !== s && dist2(s, other) < 28 * 28) {
        for (let k = 1; k <= 3; k++) {
          const offset = k * 0.16 * other.speed;
          nearby.push({ x: other.x + Math.sin(other.heading) * offset,
            z: other.z - Math.cos(other.heading) * offset });
        }
      }
    }

    // Test a few short arcs, then continue straight. An imminent crash is
    // always costlier than missing a pellet or turning away from the goal.
    const canDash = !route && s.boosting && world.time >= s.dashReady &&
      (s.role === 'runner' || target.drop) && Math.abs(aim) < .32;
    const buffer = route ? 3 : 2.15;
    const stride = Math.max(s.speed, s.boosting ? BOOST_SPEED : 0) * 0.16;
    let bestCost = Infinity, bestTurn = 0;
    for (const turn of [aim, 0, -0.5, 0.5, -1, 1]) {
      let x = s.x, z = s.z, h = s.heading;
      let cost = (turn - aim) ** 2 + 0.04 * (turn - s.steer) ** 2;
      for (let k = 1; k <= 8; k++) {
        if (k <= 4) h += turn * TURN_RATE * 0.16;
        x += Math.sin(h) * stride;
        z -= Math.cos(h) * stride;
        let clearance = world.radius - Math.sqrt(x * x + z * z);
        for (const p of nearby) {
          const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
          if (d2 < 16) clearance = Math.min(clearance, Math.sqrt(d2) - RADIUS);
        }
        if (clearance < buffer) cost += (buffer - clearance) ** 2 * (9 - k) * 0.12;
        if (clearance < 1) cost += 10 * (9 - k);
        if (cost >= bestCost) break;
      }
      if (cost < bestCost) { bestCost = cost; bestTurn = turn; }
    }
    s.steer = bestTurn;
    if (canDash && bestCost < .08 && Math.abs(bestTurn) < .32) world.dash(s);
    s.nextThink = world.time + (route ? .12 : .09) + .09 * world.random();
  }

  class World {
    constructor(seed = Math.floor(Math.random() * 4294967296), mode = 'endless') {
      this.seed = seed >>> 0;
      this.mode = mode;
      this.radius = 100;
      this.time = 0;
      this.pressure = 0;
      this.events = [];
      this.foods = [];
      this.player = makeSnake(0, 0, 32, 0, START_LENGTH, SPEED);
      // A different rival approaches from a random flank each game. It has
      // to travel the distance to the player just like every other snake.
      const side = this.random() < 0.5 ? -1 : 1;
      const rivalCount = MIN_RIVALS + Math.floor(this.random() * (RIVALS.length - MIN_RIVALS + 1));
      const first = 1 + Math.floor(this.random() * rivalCount);
      const x = side * (32 + this.random() * 7), z = 5 - this.random() * 28;
      this.approach = { x: side * (6 + this.random() * 4), z: -7 - this.random() * 11 };
      const heading = Math.atan2(this.approach.x - x, z - this.approach.z);
      const opener = makeSnake(first, x, z, heading, 15 + Math.floor(this.random() * 8), 8.7);
      opener.attacking = true;
      // Commit to a crossing so a well-timed dash can beat the intercept.
      opener.cut = { x: -side * 16, z: -12 - this.random() * 15 };
      opener.attackUntil = OPENING_TIME + 4.5;
      this.nextChallenge = opener.attackUntil + 1.7;
      this.snakes = [this.player, opener];
      for (let id = 1; id <= rivalCount; id++) {
        if (id === first) continue;
        const rival = this.spawn(id);
        if (rival) this.snakes.push(rival);
      }
      this.snakes.sort((a,b) => a.id - b.id);

      // A color trail teaches the first collection and splits into two routes.
      for (let i = 0; i < 7; i++) this.addFood(0, 28 - i * 3.4, COLORS[i % 6]);
      for (let i = 1; i < 7; i++) {
        for (const sign of [-1, 1]) this.addFood(sign * i * 1.45, 7.6 - i * 2.7);
      }
      this.replenish();
      assignRoles(this, opener);
    }

    get remaining() {
      return this.mode === 'rush' ? Math.max(0, ROUND_TIME - this.time) : Infinity;
    }

    get finished() { return this.remaining === 0; }
    get multiplier() { return this.remaining <= DOUBLE_TIME + 1e-9 ? 2 : 1; }

    standings() {
      return this.snakes.slice().sort((a,b) => b.score - a.score || b.kills - a.kills || a.id - b.id);
    }

    random() {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }

    clearLane(x, z, heading, length, ahead, clearance) {
      const dx = Math.sin(heading), dz = -Math.cos(heading);
      return !this.snakes.some(other => other.alive && other.body.some(p => {
        const t = clamp((p.x - x) * dx + (p.z - z) * dz, -length * SPACING, ahead);
        return (p.x - x - dx * t) ** 2 + (p.z - z - dz * t) ** 2 < clearance ** 2;
      }));
    }

    spawn(id) {
      for (let attempt = 0; attempt < 120; attempt++) {
        const a = this.random() * TAU, r = 32 + this.random() * 46;
        const x = r * Math.sin(a), z = -r * Math.cos(a);
        const h = a + Math.PI + (this.random() - 0.5) * 2.8;
        const length = 15 + Math.floor(this.random() * 8);
        // Reserve the first three seconds of straight travel, including a
        // full dash. Before rivals can boost they can cover at most 26.1 m.
        if (this.time < OPENING_TIME && Math.hypot(x, z - clamp(z, -17, 32)) < 31) continue;
        if (dist2(this.player, { x, z }) < 30 ** 2) continue;
        if (this.clearLane(x, z, h, length, 10, 6)) {
          return makeSnake(id, x, z, h, length, 7.6 + this.random() * 1.1);
        }
      }
      return null;
    }

    respawnPlayer() {
      const p = this.player;
      // Prefer a clear approach to the dropped trail. In a crowded area
      // widen the search to the arena and face back towards the center.
      const target = p.body[Math.min(8, p.body.length - 1)];
      for (let i = 0; i < 120; i++) {
        const h = this.random() * TAU, dx = Math.sin(h), dz = -Math.cos(h);
        const near = i < 48, distance = near ? 26 + 12 * this.random() : 10 + 66 * this.random();
        const x = (near ? target.x : 0) - dx * distance;
        const z = (near ? target.z : 0) - dz * distance;
        const rear = START_LENGTH * SPACING;
        if (Math.hypot(x - dx * rear, z - dz * rear) > this.radius - 4 ||
            Math.hypot(x + dx * 20, z + dz * 20) > this.radius - 4) continue;
        if (this.snakes.some(s => s.alive && dist2(s, { x, z }) < 18 ** 2)) continue;
        if (!this.clearLane(x, z, h, START_LENGTH, 15, i < 96 ? 6 : 3)) continue;
        if (this.foods.some(f => dist2(f, { x, z }) < 2 ** 2)) continue;

        const fresh = makeSnake(0, x, z, h, START_LENGTH, SPEED);
        Object.assign(p, fresh, {
          color: p.color, score: p.score, kills: p.kills, bestChain: p.bestChain,
          grazes: p.grazes, respawnAt: 0, reasonEn: ''
        });
        this.nextChallenge = this.time + 1.7;
        this.events.push({ type: 'respawn', id: p.id, x, z, color: p.color });
        return;
      }
      // No free lane this tick. Keep the arena moving and try again next tick.
    }

    addFood(x, z, color = COLORS[Math.floor(this.random() * COLORS.length)], fromPlayer = false, drop = false) {
      this.foods.push({ x, z, color, value: 10, fromPlayer, drop });
    }

    replenish() {
      while (this.foods.length < FOOD_COUNT) {
        const a = this.random() * TAU, r = Math.sqrt(this.random()) * (this.radius - 3);
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        if (this.time === 0 && Math.abs(x) < 2.8 && z > 0 && z < 48) continue;
        if (this.foods.some(f => (f.x - x) ** 2 + (f.z - z) ** 2 < 1.4 ** 2)) continue;
        this.addFood(x, z);
      }
    }

    collision(s) {
      if (s.x ** 2 + s.z ** 2 >= (this.radius - s.radius) ** 2) {
        return { reason: '触碰竞技场边界', reasonEn: 'You hit the arena edge.' };
      }
      for (const other of this.snakes) {
        if (!other.alive) continue;
        // The head always overlaps its neck. Other parts, including its
        // own tail, are lethal. Only a head can initiate a collision.
        let gap = Infinity;
        for (let i = s === other ? 3 : 0; i < other.body.length; i++) {
          const d = dist2(s, other.body[i]);
          if (d < gap) gap = d;
          if (d > (s.radius + other.radius) ** 2) continue;
          if (s === other) return { reason: '撞到自己的身体', reasonEn: 'You hit your own body.' };
          if (i === 0) return { reason: '与 ' + other.name + ' 迎头相撞', reasonEn: 'Head-on collision with ' + other.name + '.' };
          return { reason: '撞到 ' + other.name, reasonEn: 'You ran into ' + other.name + '.', killer: other };
        }
        s.gaps[other.id] = gap;
      }
      return null;
    }

    eat(s) {
      const reach = s.dashing ? 1.8 : PICKUP_RADIUS;
      for (let i = this.foods.length - 1; i >= 0; i--) {
        const f = this.foods[i];
        if (dist2(s, f) > reach ** 2) continue;
        this.foods[i] = this.foods[this.foods.length - 1];
        this.foods.pop();
        const value = f.value * this.multiplier;
        s.score += value;
        s.body.push({});
        followTrail(s, s.body.length - 1);
        s.trail.push({ ...s.trail[s.trail.length - 1] });
        this.events.push({ type: 'eat', id: s.id, ...f, value });
        s.chain++;
        s.chainUntil = this.time + CHAIN_TIME;
        s.bestChain = Math.max(s.chain, s.bestChain);
        if (s.chain % 5 === 0) this.reward(s, 'chain', 25);
      }
    }

    reward(p, type, points, rival) {
      points *= this.multiplier;
      p.score += points;
      if (type !== 'chain') p.dashReady = p.dashUntil;
      this.events.push({ type, id: p.id, points, chain: p.chain,
        x: p.x, z: p.z, color: p.color, victim: rival?.id, name: rival?.name });
    }

    // A close approach becomes a dodge only after BOTH snakes get clear.
    // Separate entry and exit radii prevent repeated awards along one flank.
    closePasses(p) {
      let nearest = 12 ** 2;
      for (const other of this.snakes) {
        if (other === p || !other.alive) continue;
        // Reuse the collision scan instead of walking every body again.
        const gap = p.gaps[other.id];
        nearest = Math.min(nearest, gap);
        if (gap <= 2.5 ** 2 && this.time >= (p.nextGraze[other.id] || 0)) p.closeTo[other.id] = true;
        if (p.closeTo[other.id] && gap >= 3.6 ** 2) {
          p.closeTo[other.id] = false;
          p.nextGraze[other.id] = this.time + 1.25;
          p.grazes++;
          this.reward(p, 'graze', 50, other);
        }
      }
      if (p === this.player) this.pressure = clamp((12 - Math.sqrt(nearest)) / 9, 0, 1);
    }

    die(s, { reason, reasonEn, killer }) {
      s.alive = false;
      s.crash = null;
      s.reason = reason;
      s.reasonEn = reasonEn;
      const player = s === this.player;
      s.respawnAt = this.time + (player ? RESPAWN_TIME : 3 + this.random() * 2);
      this.events.push({ type: 'death', id: s.id, x: s.x, z: s.z, color: s.color, reason });
      if (killer) {
        killer.kills++;
        this.reward(killer, 'kill', 100, s);
      }
      for (const other of this.snakes) {
        other.closeTo[s.id] = false;
        if (player && other.attacking) {
          other.nextThink = 0;
          other.attacking = false;
          other.cut = null;
        }
      }
      if (player) {
        s.chain = s.chainUntil = s.steer = s.speed = 0;
        s.boostHeld = s.boosting = s.dashing = false;
        this.pressure = 0;
      }
      // Return every player segment to the arena. Only rival drops are capped.
      const count = player ? s.body.length : Math.min(72, s.body.length);
      const spread = player ? 0.44 : 1.5;
      for (let i = 0; i < count; i++) {
        const p = s.body[player ? i : Math.round(i * (s.body.length - 1) / (count - 1))];
        const x = p.x + (this.random() - 0.5) * spread;
        const z = p.z + (this.random() - 0.5) * spread;
        const scale = Math.min(1, (this.radius - 1.3) / Math.sqrt(x * x + z * z));
        this.addFood(x * scale, z * scale, undefined, player, true);
      }
    }

    dash(s) {
      if (this.time < s.dashReady || this.time < s.dashUntil) return;
      s.dashUntil = this.time + DASH_TIME;
      s.dashReady = this.time + DASH_COOLDOWN;
      this.events.push({ type: 'dash', id: s.id, x: s.x, z: s.z, color: s.color });
    }

    controlPlayer(steer, boost) {
      const p = this.player;
      p.steer = clamp(steer, -1, 1);
      if (boost && !p.boostHeld) {
        this.events.push({ type: 'boost', id: p.id, x: p.x, z: p.z, color: p.color });
        this.dash(p);
      }
      p.boostHeld = !!boost;
      p.dashing = this.time < p.dashUntil;
      p.boosting = p.dashing || p.boostHeld;
      if (this.time > p.chainUntil) p.chain = 0;
    }

    // Called at a fixed 60 Hz. Resolve every collision against the same
    // snapshot so a simultaneous head-on crash is independent of array order.
    step(dt, steer = 0, boost = false) {
      this.events.length = 0;
      if (this.finished) return;
      this.time += dt;
      if (this.remaining < 1e-9) this.time = ROUND_TIME;
      const p = this.player;
      if (p.alive) this.controlPlayer(steer, boost);
      for (let i = 1; i < this.snakes.length; i++) {
        let s = this.snakes[i];
        if (!s.alive && this.time >= s.respawnAt) {
          const replacement = this.spawn(s.id);
          if (!replacement) { s.respawnAt = this.time + 0.5; continue; }
          replacement.score = s.score;
          replacement.kills = s.kills;
          replacement.role = s.role;
          replacement.grazes = s.grazes;
          replacement.bestChain = s.bestChain;
          this.snakes[i] = s = replacement;
        }
        if (!s.alive) continue;
        if (this.time > s.chainUntil) s.chain = 0;
        if (this.time >= s.nextThink) chooseSteering(this, s);
        s.dashing = this.time < s.dashUntil;
      }
      for (const s of this.snakes) if (s.alive) move(s, dt);
      for (const s of this.snakes) if (s.alive) s.crash = this.collision(s);
      for (const s of this.snakes) if (s.alive && !s.crash) this.eat(s);
      for (const s of this.snakes) if (s.alive && s.crash) this.die(s, s.crash);
      for (const s of this.snakes) if (s.alive) this.closePasses(s);
      this.replenish();
      if (!p.alive && !this.finished && this.time + 1e-9 >= p.respawnAt) this.respawnPlayer();
    }
  }

  globalThis.SpaceGame = { World, SPACING, SPEED, BOOST_SPEED, TURN_RATE,
    DASH_SPEED, DASH_TIME, DASH_COOLDOWN, CHAIN_TIME, START_LENGTH, RESPAWN_TIME, ROUND_TIME, DOUBLE_TIME };
})();
