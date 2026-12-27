import { clamp, damp, lerp, mulberry, wrapPi, type Rng } from './math';
import { Track, type Proj, type PickupKind } from './track';
import { carById, GUNS, SPECIALS, REARS, type Loadout, type CarSpec } from './data';
import { AIDriver, type Personality } from './ai';
export type { Personality };

export const DT = 1 / 120;
export const TUNE = { align: 2.8, dyaw: 1.1, lean: 0.5, hold: 0.86 };
const G = 26;
export type Mode = 'race' | 'elimination' | 'hunt' | 'duel';
export interface Entrant { id: string; name: string; loadout: Loadout; ai?: Personality; human?: boolean; hp?: number /* starting hull, 0..1 */; rigged?: boolean /* sabotaged */; ammoMul?: number; nitro?: number }
export interface RaceConfig { track: Track; laps: number; mode: Mode; entrants: Entrant[]; seed: number; wet?: number; grudges?: Record<string, number>; difficulty?: number; cashMul?: number; time?: number /* hunt: seconds */ }
export interface Controls { steer: number; gas: number; brake: number; hand: boolean; nitro: boolean; fire: boolean; special: boolean; rear: boolean }
export const noInput = (): Controls => ({ steer: 0, gas: 0, brake: 0, hand: false, nitro: false, fire: false, special: false, rear: false });

export type SimEvent =
  | { t: 'shot'; car: number; gun: string; x: number; y: number; z: number; ex: number; ey: number; ez: number; hit: number }
  | { t: 'hit'; car: number; by: number; dmg: number; kind: string; x: number; y: number; z: number; nx: number; nz: number }
  | { t: 'crash'; car: number; other: number; force: number; x: number; y: number; z: number; nx: number; nz: number }
  | { t: 'wall'; car: number; force: number; x: number; y: number; z: number; nx: number; nz: number }
  | { t: 'boom'; x: number; y: number; z: number; size: number; kind: string }
  | { t: 'wreck'; car: number; by: number; x: number; y: number; z: number }
  | { t: 'respawn'; car: number } | { t: 'land'; car: number; force: number } | { t: 'jump'; car: number }
  | { t: 'pickup'; car: number; kind: PickupKind; value: number; x: number; y: number; z: number }
  | { t: 'prop'; car: number; kind: string; x: number; y: number; z: number; vx: number; vz: number; i: number }
  | { t: 'lap'; car: number; lap: number; time: number; best: boolean } | { t: 'finish'; car: number; place: number }
  | { t: 'go' } | { t: 'count'; n: number } | { t: 'boost'; car: number; tier: number } | { t: 'style'; car: number; kind: string; cash: number }
  | { t: 'rocket'; car: number; id: number } | { t: 'emp'; car: number; r: number; x: number; y: number; z: number } | { t: 'gaff'; car: number; target: number; x: number; y: number; z: number }
  | { t: 'drop'; car: number; kind: string } | { t: 'eliminated'; car: number } | { t: 'dry'; car: number } | { t: 'grudge'; car: number; on: number } | { t: 'overtake'; car: number; place: number };

export class Car {
  x = 0; z = 0; y = 0; h = 0; vx = 0; vz = 0; vy = 0; yaw = 0; spin = 0;
  px = 0; pz = 0; py = 0; ph = 0; // previous step, for interpolation
  steer = 0; in: Controls = noInput();
  proj: Proj = { i: -1, f: 0, s: 0, lat: 0, y: 0 };
  progress = 0; lap = 0; lapStart = 0; bestLap = Infinity; lastLap = 0; finished = 0; finishTime = 0; out = false;
  hp = 100; maxHp = 100; alive = true; deadT = 0; ghost = 0; emp = 0; slick = 0; burn = 0; burnBy = -1;
  ground = true; airT = 0; groundVy = 0; drifting = false; driftT = 0; driftOff = 0; slip = 0; boostT = 0; boostP = 0;
  nitro = 0.35; nitroOn = false; draft = 0; revSpin = 0; gunT = 0; gunHeat = 0; firing = false;
  ammo = 0; maxAmmo = 0; sAmmo = 0; sMax = 0; rAmmo = 0; rMax = 0; sT = 0; rT = 0;
  hookT = 0; hookOn = -1; place = 1; gear = 1; rpm = 0.2; throttle = 0; braking = 0; surface = 1; offroad = false; onWall = 0; wrongT = 0;
  // scoring
  kills = 0; deaths = 0; cash = 0; dealt = 0; styleCash = 0; pickups = 0; driftTotal = 0; airTotal = 0; topV = 0; hitBy = new Map<number, number>(); lastHitBy = -1; lastHitT = -99; nearT = 0; wallHits = 0; ramming = 0;
  ai?: AIDriver; spec: CarSpec; top: number; accel: number; grip: number; mass: number;
  vf = 0; vl = 0; human = false; shots = 0;
  /** Online only: how far the drawn car still is from where it really is, fading to nothing. */
  ex = 0; ez = 0; ey = 0; eh = 0;
  constructor(public i: number, public ent: Entrant) {
    const s = this.spec = carById(ent.loadout.car), l = ent.loadout;
    this.top = s.top * (1 + l.engine * 0.03); this.accel = s.accel * (1 + l.engine * 0.08);
    this.grip = s.grip * (1 + l.tyres * 0.06); this.maxHp = s.hp * (1 + l.armour * 0.17); this.mass = s.mass * (1 + l.armour * 0.04);
    this.hp = this.maxHp; const g = GUNS[l.gun];
    this.ammo = this.maxAmmo = Math.round(g.ammo * (1 + l.gunLv * 0.25) * (ent.ammoMul ?? 1)); this.nitro = ent.nitro ?? this.nitro; this.sAmmo = this.sMax = l.special === 'none' ? 0 : SPECIALS[l.special].ammo + l.specialLv; this.rAmmo = this.rMax = l.rear === 'none' ? 0 : REARS[l.rear].ammo + l.rearLv;
    this.human = ent.human ?? !ent.ai; if (l.overcharge) { this.nitro = 1; this.accel *= 1.04; } if (ent.rigged) { this.grip *= .92; this.top *= .96; } this.hp = this.maxHp * clamp(ent.hp ?? 1, .4, 1) * (ent.rigged ? .55 : 1);
  }
  get fx() { return Math.sin(this.h); } get fz() { return Math.cos(this.h); }
  get speed() { return Math.hypot(this.vx, this.vz); }
}
export interface Rocket { id: number; x: number; y: number; z: number; h: number; v: number; life: number; by: number; target: number; hint: number; dmg: number }
export interface Hazard { id: number; kind: 'mine' | 'slick' | 'fire'; x: number; y: number; z: number; r: number; life: number; by: number; arm: number; lv: number; h: number }

const P: Proj = { i: 0, f: 0, s: 0, lat: 0, y: 0 };

export class World {
  cars: Car[] = []; rockets: Rocket[] = []; hazards: Hazard[] = []; events: SimEvent[] = [];
  /** A copy of a race run by someone else: it moves cars, but damage, wrecks, drops, laps and pickups wait for the host. */
  remote = false; tick = 0; private firstHome = 0;
  time = 0; count = 3.6; started = false; over = false; order: Car[] = []; elimT = 24; elimEvery = 18; private nid = 1; private lastCount = 9;
  rnd: Rng; track: Track; wet: number; private finishers = 0; raceTime = 0; leadBounty = 0;
  constructor(public cfg: RaceConfig) {
    this.track = cfg.track; this.rnd = mulberry(cfg.seed); this.wet = cfg.wet ?? 0;
    cfg.entrants.forEach((e, i) => {
      const c = new Car(i, e); const row = Math.floor(i / 2), side = i % 2 ? 1 : -1;
      this.place(c, this.track.length - 9 - row * 8.5 - (i % 2) * 3.4, side * 3.6); c.progress -= this.track.length;
      if (e.ai) c.ai = new AIDriver(c, e.ai, this, cfg.seed + i * 77); this.cars.push(c);
    });
    this.order = [...this.cars].reverse(); this.rank();
  }
  place(c: Car, s: number, lat: number) {
    const p = this.track.point(s, lat); c.x = c.px = p.x; c.z = c.pz = p.z; c.y = c.py = p.y; c.h = c.ph = p.h; c.vx = c.vz = c.vy = c.yaw = c.spin = 0; c.drifting = false;
    this.track.project(c.x, c.z, this.track.idx(s), c.proj); c.progress = c.progress ? c.progress : this.track.wrapS(s);
  }
  /** Bounty hunt: seconds on the clock. */
  get timeLeft() { return (this.cfg.time ?? 100) - this.raceTime; }
  emit(e: SimEvent) { this.events.push(e); }

  step() {
    const dt = DT; this.tick++; this.time += dt;
    if (!this.started) {
      this.count -= dt; const n = Math.ceil(this.count - 0.6);
      if (n !== this.lastCount && n > 0 && n <= 3) { this.lastCount = n; this.emit({ t: 'count', n }); }
      if (this.count <= 0.6) { this.started = true; this.emit({ t: 'go' }); for (const c of this.cars) c.lapStart = 0; }
    } else this.raceTime += dt;
    for (const c of this.cars) { c.px = c.x; c.pz = c.z; c.py = c.y; c.ph = c.h; }
    for (const c of this.cars) if (c.ai && c.alive && !c.out) c.ai.think(dt);
    for (const c of this.cars) this.drive(c, dt);
    this.collideCars(); this.weapons(dt); this.projectiles(dt); if (this.remote) return; this.pickups(dt); this.progress(dt); this.style(dt);
    if (this.started && this.cfg.mode === 'elimination') this.elimination(dt);
    if (this.started && this.cfg.mode === 'hunt' && this.timeLeft <= 0 && !this.over) { for (const c of [...this.order]) if (!c.finished) this.finish(c); this.over = true; }
  }

  private drive(c: Car, dt: number) {
    if (c.out) return;
    c.ghost = Math.max(0, c.ghost - dt); c.emp = Math.max(0, c.emp - dt); c.slick = Math.max(0, c.slick - dt); c.ramming = Math.max(0, c.ramming - dt);
    if (c.burn > 0) { c.burn -= dt; this.damage(c, 7 * dt, c.burnBy, 'fire', c.x, c.z, 0, 0); }
    if (!c.alive) {
      c.deadT -= dt; c.vx *= 1 - 1.8 * dt; c.vz *= 1 - 1.8 * dt; c.h += c.spin * dt; c.spin *= 1 - 1.5 * dt; c.x += c.vx * dt; c.z += c.vz * dt; this.vertical(c, dt); this.walls(c, dt);
      if (c.deadT <= 0 && !this.remote) this.respawn(c); return;
    }
    const I = c.in, go = this.started && !c.finished; const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = -fz, rz = fx;
    let gas = go ? clamp(I.gas, 0, 1) : (c.finished ? 0.25 : 0), brake = go ? clamp(I.brake, 0, 1) : 0; const hand = go && I.hand;
    if (c.emp > 0) gas = 0;
    let vf = c.vx * fx + c.vz * fz, vl = c.vx * rx + c.vz * rz; const sp = Math.abs(vf);
    // --- steering: quick to respond, quicker to centre, and calmer at speed
    const target = c.finished && c.human && !c.ai && !this.remote ? 0 : clamp(I.steer, -1, 1); const rate = Math.abs(target) < Math.abs(c.steer) || target * c.steer < 0 ? 15 : 8.5;
    c.steer += clamp(target - c.steer, -rate * dt, rate * dt);
    // --- surface
    const off = Math.abs(c.proj.lat) > this.track.hw[c.proj.i]; c.offroad = off;
    const loose = this.track.def.biome === 'snow' ? 0.86 : this.track.def.biome === 'desert' || this.track.def.biome === 'forest' ? 0.95 : 1;
    c.surface = lerp(c.surface, (off ? 0.78 : loose) * (1 - this.wet * 0.12), damp(10, dt)); let grip = c.grip * c.surface; if (c.slick > 0) grip *= 0.16;
    // --- throttle, with nitro / slingshot / draft
    c.nitroOn = go && I.nitro && c.nitro > 0 && c.emp <= 0 && vf > 2; if (c.nitroOn) { c.nitro = Math.max(0, c.nitro - dt / 2.7); gas = 1; }
    if (c.boostT > 0) c.boostT -= dt;
    let top = c.top * (off ? 0.8 : 1), acc = c.accel;
    if (c.nitroOn) { top *= 1.27; acc *= 1.9; } if (c.boostT > 0) { top *= 1 + 0.16 * c.boostP; acc *= 1 + 1.1 * c.boostP; }
    top *= 1 + c.draft * 0.09; acc *= 1 + c.draft * 0.25;
    if (c.hp < c.maxHp * 0.25) top *= 0.94;
    if (c.gunHeat > 0.5 && c.ent.loadout.gun === 'buzzsaw' && c.firing) top *= 0.97;
    let a = 0;
    if (c.ground) {
      if (brake > 0 && vf > 0.5) a -= brake * c.spec.brake * Math.min(1, 0.5 + c.surface * 0.5);
      else if (brake > 0) a -= brake * 11 * (vf > -13 ? 1 : 0);
      if (gas > 0) { const q = clamp(vf / top, 0, 1.2); a += gas * acc * (vf < 0 ? 1.6 : Math.max(0, 1 - q * q * q) * (0.62 + 0.38 * (1 - q)) * 1.35); }
      if (vf > top) a -= (vf - top) * 1.6; if (gas === 0 && brake === 0) a -= Math.sign(vf) * Math.min(sp / dt, 3.2 + sp * 0.12); if (off) a -= vf * 0.12;
      if (hand && sp > 1) a -= Math.sign(vf) * (c.drifting ? 5 : 11);
    } else a -= vf * 0.02;
    // --- drift state
    const beta = Math.atan2(vl, Math.max(sp, 3)); c.slip = beta;
    if (c.ground) {
      if (!c.drifting) { if (hand && vf > 13 && Math.abs(c.steer) > 0.18) { c.drifting = true; c.driftT = 0; c.driftOff = 0; c.spin -= Math.sign(c.steer) * 1.5; } }
      else {
        c.driftT += dt; const ang = Math.abs(beta);
        if (!hand && ang < 0.13) c.driftOff += dt; else c.driftOff = 0;
        if (ang > 0.16 && !off) { c.nitro = Math.min(1, c.nitro + dt * 0.17 * clamp(ang * 2.2, 0.4, 1) * clamp(vf / 26, 0.3, 1.2)); c.driftTotal += dt; }
        if (c.driftOff > 0.09 || vf < 9 || ang > 1.35) {
          const tier = c.driftT > 2.1 ? 3 : c.driftT > 1.25 ? 2 : c.driftT > 0.6 ? 1 : 0;
          if (tier && vf > 9 && ang < 1.35) { c.boostT = 0.45 + tier * 0.28; c.boostP = 0.55 + tier * 0.18; this.emit({ t: 'boost', car: c.i, tier }); }
          c.drifting = false;
        }
      }
    }
    // --- yaw
    const maxYaw = c.spec.turn * (1 - 0.15 * clamp(vf / 60, 0, 1)); const vv = Math.max(sp, 0.1);
    let want: number;
    if (c.drifting) {
      grip *= hand ? 0.9 : 1.02; // steer into the slide to hold it, away to catch it
      want = -c.steer * maxYaw * TUNE.dyaw - beta * TUNE.align; // self-aligning towards the direction of travel
    } else {
      const lim = Math.min(maxYaw, grip * 1.06 / vv, vv / 4.6); want = -c.steer * lim * (vf < -0.5 ? -1 : 1);
      if (brake > 0.3 && vf > 12) want *= 1.1; // trail braking tucks the nose in
    }
    if (!c.ground) want = c.yaw * 0.985 - c.steer * 0.25;
    c.yaw += (want - c.yaw) * damp(c.ground ? (c.drifting ? 7.5 : 13) : 1.5, dt);
    c.spin *= 1 - damp(c.slick > 0 ? 1.1 : 4.2, dt); if (c.slick > 0) c.spin += Math.sign(c.spin || 1) * dt * 5;
    c.h += (c.yaw + c.spin) * dt;
    // --- tyres: lateral force builds with slip then falls off gently
    const before = Math.hypot(vf, vl); vf += a * dt;
    if (c.ground) {
      const x = Math.abs(beta) / 0.105, curve = x < 1 ? Math.sin(x * Math.PI / 2) : lerp(1, 0.86, clamp((x - 1) / 4, 0, 1));
      const low = clamp(1 - sp / 7, 0, 1); let f = grip * Math.max(curve, low) * 1.02; const dv = Math.min(Math.abs(vl), f * dt); vl -= Math.sign(vl) * dv;
      if (c.drifting && gas > 0.2 && c.slick <= 0) { const now = Math.hypot(vf, vl), lost = before + Math.max(0, a) * dt - now; if (lost > 0) { const k = TUNE.hold * lost / Math.max(now, 1); vf += vf * k; vl += vl * k; } }
    }
    const nfx = Math.sin(c.h), nfz = Math.cos(c.h); // carry the velocity through using the old basis: that is what makes slip exist
    c.vx = fx * vf + rx * vl; c.vz = fz * vf + rz * vl;
    c.x += c.vx * dt; c.z += c.vz * dt; c.vf = c.vx * nfx + c.vz * nfz; c.vl = c.vx * -nfz + c.vz * nfx; c.topV = Math.max(c.topV, c.vf);
    this.vertical(c, dt); this.walls(c, dt); this.hitProps(c);
    // stranded against a wall or facing the crowd: first ease the nose round, then give up and reset
    const th = Math.atan2(this.track.tx[c.proj.i], this.track.tz[c.proj.i]), dh = wrapPi(th - c.h);
    if (go && c.emp <= 0 && c.speed < 7 && (c.onWall > 0 || Math.abs(dh) > 1.2) && (I.gas > 0 || I.brake > 0)) c.h += clamp(dh, -1, 1) * 1.6 * dt;
    c.stuckT = go && c.emp <= 0 && (c.speed < 4 && (I.gas > 0 || I.brake > 0)) ? c.stuckT + dt : Math.max(0, c.stuckT - dt * 3); if (c.stuckT > (c.ai ? 1.6 : 2.2)) this.reset(c);
    c.throttle = gas; c.braking = brake; this.gearbox(c, dt);
  }
  /** Steering that would follow the road's own bend at this speed. Blended in for on/off controls so a tap is a correction, not a lurch. */
  roadLean(c: Car): number { const t = this.track, v = Math.max(c.vf, 0); if (v < 8 || !c.ground || !c.alive) return 0; const i = c.proj.i, j = t.idx(c.proj.s + 3 + v * 0.16), a = Math.atan2(t.tx[i], t.tz[i]), b = Math.atan2(t.tx[j], t.tz[j]), off = wrapPi(c.h - a); if (Math.abs(off) > 0.9) return 0; const yaw = wrapPi(b - a) / (3 + v * 0.16) * v, lim = Math.min(c.spec.turn * 0.9, c.grip * 1.06 / v); return clamp(-yaw / lim, -1, 1) * clamp(1.3 - Math.abs(off) * 1.4, 0, 1); }
  private gearbox(c: Car, dt: number) {
    const gears = 5, q = clamp(Math.abs(c.vf) / (c.top * 1.02), 0, 1.3); let want = c.gear; const up = c.gear / gears, down = (c.gear - 1) / gears - 0.05;
    if (q > up && c.gear < gears) want++; else if (q < down && c.gear > 1) want--; c.gear = want;
    const lo = (c.gear - 1) / gears, r = clamp((q - lo * 0.62) / (c.gear / gears - lo * 0.62), 0, 1.15); let t = 0.18 + r * 0.8; if (!this.started && !c.ai) t = 0.18 + c.in.gas * 0.62;
    if (!c.ground) t = Math.min(1.08, t + c.throttle * 0.25); if (c.drifting) t = Math.max(t, 0.68 + 0.2 * c.throttle); c.rpm += (t - c.rpm) * damp(want !== c.gear ? 30 : 14, dt);
  }
  private vertical(c: Car, dt: number) {
    const pr = this.track.project(c.x, c.z, c.proj.i, c.proj); const g = pr.y, prev = c.groundY; c.groundY = g; const gv = prev === undefined ? 0 : clamp((g - prev) / dt, -30, 30);
    if (c.ground) { c.groundVy = lerp(c.groundVy, gv, 0.35); }
    c.vy -= G * dt; let ny = c.y + c.vy * dt;
    if (ny <= g + 0.002) {
      if (!c.ground) { const f = gv - c.vy; if (c.airT > 0.22) { this.emit({ t: 'land', car: c.i, force: f }); c.airTotal += c.airT; if (c.airT > 0.55) this.addStyle(c, 'air', Math.round(c.airT * 90 / 10) * 10); } c.groundVy = gv; }
      ny = g; c.vy = c.groundVy; c.ground = true; c.airT = 0;
    } else if (c.ground && ny - g < 0.12) { ny = g; c.vy = c.groundVy; } // stay glued over small bumps
    else { if (c.ground) { c.ground = false; if (c.vy > 1.5) this.emit({ t: 'jump', car: c.i }); } c.airT += dt; }
    c.y = ny;
  }
  private walls(c: Car, dt: number) {
    const t = this.track, i = c.proj.i, tx = t.tx[i], tz = t.tz[i], nx = -tz, nz = tx; const along = Math.abs(Math.sin(c.h) * tx + Math.cos(c.h) * tz), ext = c.spec.wid * 0.5 * along + c.spec.len * 0.5 * Math.sqrt(Math.max(0, 1 - along * along));
    c.onWall = Math.max(0, c.onWall - dt * 4); const lim = t.wall[i] - ext;
    if (Math.abs(c.proj.lat) > lim) this.bounce(c, Math.sign(c.proj.lat), Math.abs(c.proj.lat) - lim, nx, nz, tx, tz, dt, ext);
    const is = t.island(c.proj.s);
    if (is) { const d = c.proj.lat - is.lat, pen = is.hw + ext - Math.abs(d); if (pen > 0 && Math.abs(d) < is.hw + ext) this.bounce(c, d >= 0 ? -1 : 1, Math.min(pen, 0.6), nx, nz, tx, tz, dt, ext); }
  }
  /** side: which way (in track lateral) the obstacle lies */
  private bounce(c: Car, side: number, pen: number, nx: number, nz: number, tx: number, tz: number, dt: number, ext: number) {
    c.x -= nx * side * pen; c.z -= nz * side * pen; c.proj.lat -= side * pen;
    let vn = (c.vx * nx + c.vz * nz) * side, vt = c.vx * tx + c.vz * tz; if (vn <= 0) return;
    const hitF = vn; vn = -vn * 0.22; vt *= 1 - clamp(hitF * 0.007, 0, 0.3); vt -= Math.sign(vt) * Math.min(Math.abs(vt), 5 * dt);
    c.vx = tx * vt + nx * vn * side; c.vz = tz * vt + nz * vn * side;
    if (c.alive) { // nudge the nose along the wall so a scrape is a scrape and not a stop
      const wallH = Math.atan2(tx * Math.sign(vt || 1), tz * Math.sign(vt || 1)); const d = wrapPi(wallH - c.h); if (Math.abs(d) < 1.3) { c.h += d * damp(9, dt); if (hitF > 5) c.yaw += Math.sign(d) * 0.4; }
      if (hitF > 7) c.drifting = false;
    }
    const cx = c.x + nx * side * ext, cz = c.z + nz * side * ext;
    if (hitF > 2.2 || c.onWall <= 0) { this.emit({ t: 'wall', car: c.i, force: hitF, x: cx, y: c.y + 0.5, z: cz, nx: -nx * side, nz: -nz * side }); if (hitF > 6) { c.wallHits++; this.damage(c, (hitF - 5) * 0.5, c.ramming > 0 ? c.lastHitBy : -1, 'wall', cx, cz, nx * side, nz * side); } }
    c.onWall = 1;
  }
  private hitProps(c: Car) {
    for (let k = 0; k < this.track.props.length; k++) {
      const p = this.track.props[k]; if (!p.alive) { if (p.respawn < this.time) p.alive = true; continue; }
      const dx = p.x - c.x, dz = p.z - c.z; if (dx * dx + dz * dz > 16 || Math.abs(c.y - p.y) > 1.6) continue;
      const lf = clamp(dx * c.fx + dz * c.fz, -c.spec.len / 2, c.spec.len / 2), lr = clamp(-dx * c.fz + dz * c.fx, -c.spec.wid / 2, c.spec.wid / 2);
      if (Math.hypot(dx - (c.fx * lf - c.fz * lr), dz - (c.fz * lf + c.fx * lr)) < p.r) {
        p.alive = false; p.respawn = this.time + 25; const k1 = p.kind === 'tyres' ? 0.8 : p.kind === 'crate' ? 0.93 : 0.985; c.vx *= k1; c.vz *= k1;
        this.emit({ t: 'prop', car: c.i, kind: p.kind, x: p.x, y: p.y, z: p.z, vx: c.vx, vz: c.vz, i: k }); if (p.kind === 'barrel') this.explode(p.x, p.y + 0.5, p.z, 6.5, 16, c.i, 'barrel');
      }
    }
  }
  shootProps(x: number, z: number, h: number, range: number, by: number): number { // barrels are targets too
    for (let k = 0; k < this.track.props.length; k++) { const p = this.track.props[k]; if (!p.alive || p.kind !== 'barrel') continue; const dx = p.x - x, dz = p.z - z, f = dx * Math.sin(h) + dz * Math.cos(h); if (f < 2 || f > range) continue; if (Math.abs(-dx * Math.cos(h) + dz * Math.sin(h)) < p.r + 0.35) { p.alive = false; p.respawn = this.time + 25; this.emit({ t: 'prop', car: by, kind: 'barrel', x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, i: k }); this.explode(p.x, p.y + 0.5, p.z, 6.5, 16, by, 'barrel'); return f; } }
    return -1;
  }
  private collideCars() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j]; if (a.out || b.out || a.ghost > 0 || b.ghost > 0) continue; const dx = b.x - a.x, dz = b.z - a.z; if (dx * dx + dz * dz > 40 || Math.abs(a.y - b.y) > 1.5) continue;
      // Two discs per car; take the deepest overlap.
      let best = 0, bn = [0, 0], ap = [0, 0], bp = [0, 0]; const ra = a.spec.wid * 0.54, rb = b.spec.wid * 0.54, oa = a.spec.len / 2 - ra, ob = b.spec.len / 2 - rb;
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
        const ax = a.x + a.fx * oa * u, az = a.z + a.fz * oa * u, bx = b.x + b.fx * ob * v, bz = b.z + b.fz * ob * v, ex = bx - ax, ez = bz - az, d = Math.hypot(ex, ez), pen = ra + rb - d;
        if (pen > best) { best = pen; const l = d || 1; bn = [ex / l, ez / l]; ap = [ax + ex / l * ra - a.x, az + ez / l * ra - a.z]; bp = [bx - ex / l * rb - b.x, bz - ez / l * rb - b.z]; }
      }
      if (best <= 0) continue; const [nx, nz] = bn, ma = a.alive ? a.mass : a.mass * 0.6, mb = b.alive ? b.mass : b.mass * 0.6, tot = ma + mb;
      a.x -= nx * best * mb / tot; a.z -= nz * best * mb / tot; b.x += nx * best * ma / tot; b.z += nz * best * ma / tot;
      const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; if (rv <= 0) continue;
      const J = rv * 1.38 * (ma * mb / tot); a.vx -= nx * J / ma; a.vz -= nz * J / ma; b.vx += nx * J / mb; b.vz += nz * J / mb;
      // Off-centre hits turn cars: this is the PIT manoeuvre.
      const twist = (r: number[], jx: number, jz: number, m: number) => clamp((r[1] * jx - r[0] * jz) / m * 0.2, -3.2, 3.2);
      a.spin += twist(ap, -nx * J, -nz * J, ma); b.spin += twist(bp, nx * J, nz * J, mb);
      const va = a.vx * nx + a.vz * nz, x = a.x + ap[0], z = a.z + ap[1], y = (a.y + b.y) / 2 + 0.5;
      if (rv > 2) this.emit({ t: 'crash', car: a.i, other: b.i, force: rv, x, y, z, nx, nz });
      if (rv > 4 && a.alive && b.alive && this.started) {
        // whoever drove into it gives more than they get; spikes make that one-sided
        const ga = Math.max(0, va + J / ma), gb = Math.max(0, -(b.vx * nx + b.vz * nz) + J / mb), s = ga + gb || 1, base = (rv - 3) * 0.95;
        const sa = a.ent.loadout.spikes ? 2 : 1, sb = b.ent.loadout.spikes ? 2 : 1; const frontA = (nx * a.fx + nz * a.fz) > 0.6 ? 1.35 : 1, frontB = (-nx * b.fx - nz * b.fz) > 0.6 ? 1.35 : 1;
        a.ramming = b.ramming = 1.2;
        this.damage(b, base * (0.35 + ga / s) * sa * frontA * (ma / tot * 2), a.i, 'ram', x, z, nx, nz); this.damage(a, base * (0.35 + gb / s) * sb * frontB * (mb / tot * 2), b.i, 'ram', x, z, -nx, -nz);
      }
    }
  }
  damage(c: Car, d: number, by: number, kind: string, x: number, z: number, nx: number, nz: number) {
    if (this.remote || !c.alive || c.out || c.finished || c.ghost > 0 || d <= 0 || !this.started) return;
    d *= kind === 'bullet' ? 0.62 : 0.8; if (by >= 0 && by !== c.i && this.cars[by].human) d *= c.human ? 1.2 : 1.7; d *= (!c.human ? 1 : this.cfg.difficulty === 0 ? 0.6 : 0.9); c.hp -= d;
    if (by >= 0 && by !== c.i) {
      const a = this.cars[by]; a.dealt += d; c.lastHitBy = by; c.lastHitT = this.time; c.hitBy.set(by, (c.hitBy.get(by) ?? 0) + d); c.ai?.provoked(by, d);
    }
    if (kind !== 'fire' || (this.time * 8 | 0) !== ((this.time - DT) * 8 | 0)) this.emit({ t: 'hit', car: c.i, by, dmg: d, kind, x, y: c.y + 0.6, z, nx, nz });
    if (c.hp <= 0) this.wreck(c, by >= 0 && by !== c.i ? by : this.time - c.lastHitT < 4 ? c.lastHitBy : -1);
  }
  wreck(c: Car, by: number) {
    c.hp = 0; c.alive = false; c.deadT = 2.3; c.deaths++; c.burn = 0; c.drifting = false; c.nitroOn = false; c.firing = false; c.vy = Math.max(c.vy, 0) + 7.5; c.ground = false; c.airT = 0; c.spin = (this.rnd() - 0.5) * 9;
    this.emit({ t: 'wreck', car: c.i, by, x: c.x, y: c.y, z: c.z });
    if (by >= 0 && by !== c.i) { const k = this.cars[by]; k.kills++; const lead = c.place === 1 ? 2 : 1; const pay = Math.round(150 * lead * (this.cfg.cashMul ?? 1) / 10) * 10; k.cash += pay; k.nitro = Math.min(1, k.nitro + 0.35); this.emit({ t: 'style', car: by, kind: lead > 1 ? 'leader wrecked' : 'wreck', cash: pay }); }
    if (this.cfg.mode === 'duel') { c.deadT = 3; }
    this.explode(c.x, c.y + 0.6, c.z, 7, 14, by >= 0 ? by : c.i, 'car', c.i);
  }
  private respawn(c: Car) {
    const lat = clamp(this.track.line[c.proj.i], -5, 5), keep = c.progress; this.place(c, c.proj.s, lat); c.progress = keep; c.alive = true; c.hp = c.maxHp * (this.cfg.mode === 'hunt' ? 1 : 0.6); if (this.cfg.mode === 'hunt') { c.ammo = c.maxAmmo; c.sAmmo = Math.max(c.sAmmo, 1); } c.ghost = 2.2; const v = 17; c.vx = Math.sin(c.h) * v; c.vz = Math.cos(c.h) * v; c.ground = true; c.groundY = c.y; c.groundVy = 0; c.slick = c.emp = 0; this.emit({ t: 'respawn', car: c.i });
  }
  /** Put a stuck or lost car back on the road, facing the right way. */
  reset(c: Car) {
    const keep = c.progress, lat = clamp(this.track.line[c.proj.i], -5, 5); this.place(c, c.proj.s, lat); c.progress = keep; c.groundY = c.y; c.groundVy = 0; c.ground = true; c.ghost = Math.max(c.ghost, 1.2); c.wrongT = 0; c.stuckT = 0;
    c.vx = Math.sin(c.h) * 9; c.vz = Math.cos(c.h) * 9; this.emit({ t: 'respawn', car: c.i });
  }
  explode(x: number, y: number, z: number, r: number, dmg: number, by: number, kind: string, skip = -1) {
    if (this.remote) return;
    this.emit({ t: 'boom', x, y, z, size: r, kind });
    for (const c of this.cars) { if (c.i === skip || c.out || !c.alive) continue; const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz); if (d > r + 1 || Math.abs(c.y - y) > 4) continue; const k = clamp(1.15 - d / (r + 1), 0, 1), nx = dx / (d || 1), nz = dz / (d || 1); c.vx += nx * k * 8 / c.mass; c.vz += nz * k * 8 / c.mass; c.spin += (this.rnd() - 0.5) * 6 * k; if (k > 0.35) { c.vy = Math.max(c.vy, 0) + 4.5 * k / c.mass; c.ground = false; c.airT = 0; } c.ramming = 1; this.damage(c, dmg * k * (by === c.i ? 0.35 : 1), by, kind, x, z, -nx, -nz); }
    for (let k = 0; k < this.track.props.length; k++) { const p = this.track.props[k]; if (p.alive && Math.hypot(p.x - x, p.z - z) < r * 0.75) { p.alive = false; p.respawn = this.time + 25; const d = Math.hypot(p.x - x, p.z - z) || 1; this.emit({ t: 'prop', car: by, kind: p.kind, x: p.x, y: p.y, z: p.z, vx: (p.x - x) / d * 14, vz: (p.z - z) / d * 14, i: k }); if (p.kind === 'barrel') this.explode(p.x, p.y + 0.5, p.z, 6, 14, by, 'barrel'); } }
  }
  /** Best target in the cone ahead. */
  aim(c: Car, range: number, cone: number, wide = 1.1): Car | null {
    let best: Car | null = null, score = Infinity;
    for (const o of this.cars) { if (o === c || !o.alive || o.out || o.finished) continue; const dx = o.x - c.x, dz = o.z - c.z, f = dx * c.fx + dz * c.fz; if (f < 1.5 || f > range || Math.abs(o.y - c.y) > 4.5) continue; const l = Math.abs(-dx * c.fz + dz * c.fx); if (l > wide + f * Math.tan(cone)) continue; const q = f + l * 5; if (q < score) { score = q; best = o; } }
    return best;
  }
  private weapons(dt: number) {
    for (const c of this.cars) {
      if (!c.alive || c.out || c.finished || !this.started) { c.firing = false; continue; }
      const L = c.ent.loadout, g = GUNS[L.gun], ok = c.emp <= 0; c.gunT -= dt; c.sT -= dt; c.rT -= dt;
      const pull = c.in.fire && ok; c.firing = pull && c.ammo > 0; c.gunHeat = clamp(c.gunHeat + (pull ? dt / (g.spin ?? 0.15) : -dt * 1.6), 0, 1);
      if (pull && c.ammo <= 0 && c.gunT <= 0) { c.gunT = 0.35; this.emit({ t: 'dry', car: c.i }); }
      if (c.firing && c.gunT <= 0 && (!g.spin || c.gunHeat > 0.65)) {
        c.gunT = 1 / g.rate; c.ammo--; c.shots++; const dmg = g.dmg * (1 + L.gunLv * 0.2); const sx = c.x + c.fx * c.spec.len * 0.45, sz = c.z + c.fz * c.spec.len * 0.45, sy = c.y + 0.85;
        const hitCar = (o: Car, d: number) => { const dd = Math.hypot(o.x - c.x, o.z - c.z); const nx = (o.x - c.x) / dd, nz = (o.z - c.z) / dd; o.vx += nx * g.knock / o.mass; o.vz += nz * g.knock / o.mass; if (g.knock > 1) { const side = Math.sign(-(o.x - c.x) * c.fz + (o.z - c.z) * c.fx) || 1; o.spin += -side * g.knock * 0.42; o.ramming = 1; } this.damage(o, d, c.i, 'bullet', o.x - nx * 1.2 + (this.rnd() - 0.5) * 1.2, o.z - nz * 1.2 + (this.rnd() - 0.5) * 1.2, nx, nz); };
        if (g.pierce) {
          let any = -1; for (const o of this.cars) { if (o === c || !o.alive || o.out) continue; const dx = o.x - c.x, dz = o.z - c.z, f = dx * c.fx + dz * c.fz, l = Math.abs(-dx * c.fz + dz * c.fx); if (f > 1 && f < g.range && l < 1.5 + f * g.cone) { hitCar(o, dmg); any = o.i; } }
          this.shootProps(c.x, c.z, c.h, g.range, c.i); this.emit({ t: 'shot', car: c.i, gun: g.id, x: sx, y: sy, z: sz, ex: c.x + c.fx * g.range, ey: sy, ez: c.z + c.fz * g.range, hit: any });
        } else {
          const o = this.aim(c, g.range, g.cone); let ex: number, ez: number, ey = sy;
          if (o) { const d = Math.hypot(o.x - c.x, o.z - c.z), fall = g.id === 'boomstick' ? clamp(1.25 - d / g.range, 0.25, 1) : clamp(1.35 - d / g.range, 0.45, 1); ex = o.x + (this.rnd() - 0.5) * 1.6; ez = o.z + (this.rnd() - 0.5) * 1.6; ey = o.y + 0.7; hitCar(o, dmg * fall); }
          else { const a = c.h + (this.rnd() - 0.5) * 0.05, pr = this.shootProps(c.x, c.z, c.h, g.range, c.i), r = pr > 0 ? pr : this.wallDist(c.x, c.z, a, g.range, c.proj.i); ex = c.x + Math.sin(a) * r; ez = c.z + Math.cos(a) * r; }
          this.emit({ t: 'shot', car: c.i, gun: g.id, x: sx, y: sy, z: sz, ex, ey, ez, hit: o ? o.i : -1 });
        }
      }
      if (!this.remote && c.in.special && ok && c.sT <= 0 && c.sAmmo > 0) this.special(c);
      if (!this.remote && c.in.rear && ok && c.rT <= 0 && c.rAmmo > 0 && c.ground) this.rear(c);
      if (c.hookT > 0) { // winch
        c.hookT -= dt; const o = this.cars[c.hookOn]; const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz); if (!o.alive || o.out || d < 6 || d > 75) c.hookT = 0; else { const f = 30 + L.specialLv * 5; c.vx += dx / d * f * dt; c.vz += dz / d * f * dt; o.vx -= dx / d * f * 0.62 / o.mass * dt; o.vz -= dz / d * f * 0.62 / o.mass * dt; }
      }
    }
  }
  /** March along the track corridor until a wall. */
  wallDist(x: number, z: number, h: number, max: number, hint: number) { const sx = Math.sin(h), sz = Math.cos(h); let i = hint; for (let d = 4; d < max; d += 4) { this.track.project(x + sx * d, z + sz * d, i, P); i = P.i; if (Math.abs(P.lat) > this.track.wall[P.i]) return d; const is = this.track.island(P.s); if (is && Math.abs(P.lat - is.lat) < is.hw) return d; } return max; }
  private special(c: Car) {
    const L = c.ent.loadout;
    if (L.special === 'hornet') { c.sAmmo--; c.sT = 0.55; const t = this.aim(c, 95, 0.3, 3); const id = this.nid++; this.rockets.push({ id, x: c.x + c.fx * 2.4, y: c.y + 0.9, z: c.z + c.fz * 2.4, h: c.h, v: Math.max(40, c.vf + 20), life: 2.6, by: c.i, target: t ? t.i : -1, hint: c.proj.i, dmg: 34 + L.specialLv * 7 }); this.emit({ t: 'rocket', car: c.i, id }); }
    else if (L.special === 'blackout') { c.sAmmo--; c.sT = 1.5; const r = 24 + L.specialLv * 4; this.emit({ t: 'emp', car: c.i, r, x: c.x, y: c.y, z: c.z }); for (const o of this.cars) if (o !== c && o.alive && !o.out && Math.hypot(o.x - c.x, o.z - c.z) < r) { o.emp = 1.5 + L.specialLv * 0.25; o.nitroOn = false; this.damage(o, 6, c.i, 'emp', o.x, o.z, 0, 0); } }
    else if (L.special === 'gaff') { const o = this.aim(c, 58, 0.22, 2.5); if (!o) { if (c.human) { c.sT = 0.3; this.emit({ t: 'dry', car: c.i }); } return; } c.sAmmo--; c.sT = 2.2; c.hookT = 1.5; c.hookOn = o.i; this.damage(o, 8, c.i, 'gaff', o.x, o.z, c.fx, c.fz); this.emit({ t: 'gaff', car: c.i, target: o.i, x: o.x, y: o.y, z: o.z }); }
  }
  private rear(c: Car) {
    const L = c.ent.loadout, bx = c.x - c.fx * (c.spec.len / 2 + 1.1), bz = c.z - c.fz * (c.spec.len / 2 + 1.1); c.rAmmo--; c.rT = 0.6; this.emit({ t: 'drop', car: c.i, kind: L.rear });
    const add = (kind: Hazard['kind'], x: number, z: number, r: number, life: number, arm = 0) => { this.track.project(x, z, c.proj.i, P); this.hazards.push({ id: this.nid++, kind, x, y: P.y, z, r, life, by: c.i, arm, lv: L.rearLv, h: c.h }); };
    if (L.rear === 'mines') add('mine', bx, bz, 1.9, 40, 0.45); else if (L.rear === 'slick') for (let k = 0; k < 3; k++) add('slick', bx - c.fx * k * 2.6, bz - c.fz * k * 2.6, 2.4 + L.rearLv * 0.3, 16, 0.2);
    else { c.boostT = 0.7; c.boostP = 0.9; for (let k = 0; k < 7; k++) add('fire', bx - c.fx * k * 2.1, bz - c.fz * k * 2.1, 1.9, 5 + L.rearLv, 0.05); }
  }
  private projectiles(dt: number) {
    for (const r of this.rockets) {
      r.life -= dt; r.v = Math.min(78, r.v + 60 * dt);
      if (r.target >= 0) { const o = this.cars[r.target]; if (o.alive && !o.out) { const d = wrapPi(Math.atan2(o.x + o.vx * 0.12 - r.x, o.z + o.vz * 0.12 - r.z) - r.h); if (Math.abs(d) < 1.2) r.h += clamp(d, -2.1 * dt, 2.1 * dt); } }
      r.x += Math.sin(r.h) * r.v * dt; r.z += Math.cos(r.h) * r.v * dt; this.track.project(r.x, r.z, r.hint, P); r.hint = P.i; r.y = lerp(r.y, P.y + 0.9, damp(12, dt)); let bang = r.life <= 0 || Math.abs(P.lat) > this.track.wall[P.i]; const is = this.track.island(P.s); if (is && Math.abs(P.lat - is.lat) < is.hw) bang = true;
      for (const o of this.cars) if (o.i !== r.by && o.alive && !o.out && o.ghost <= 0 && Math.hypot(o.x - r.x, o.z - r.z) < 2.1 && Math.abs(o.y + 0.6 - r.y) < 2.5) bang = true;
      if (bang) { r.life = -1; this.explode(r.x, r.y, r.z, 5.5, r.dmg, r.by, 'rocket'); }
    }
    this.rockets = this.rockets.filter(r => r.life > 0);
    for (const h of this.hazards) {
      h.life -= dt; h.arm -= dt; if (h.arm > 0) continue;
      for (const c of this.cars) {
        if (!c.alive || c.out || c.ghost > 0 || Math.abs(c.y - h.y) > 1) continue; if (h.kind !== 'mine' && h.by === c.i && h.life > (h.kind === 'fire' ? 4 : 14)) continue; if (h.kind === 'mine' && h.by === c.i && h.arm > -1.2) continue;
        if (Math.hypot(c.x - h.x, c.z - h.z) > h.r + 0.8) continue;
        if (h.kind === 'mine') { h.life = -1; this.explode(h.x, h.y + 0.3, h.z, 5, 30 + h.lv * 6, h.by, 'mine'); break; }
        if (h.kind === 'slick') { if (c.slick <= 0) { c.spin += (Math.sign(c.yaw) || (this.rnd() < 0.5 ? -1 : 1)) * 3.2; if (h.by !== c.i) { c.lastHitBy = h.by; c.lastHitT = this.time; c.ai?.provoked(h.by, 6); } } c.slick = Math.max(c.slick, 0.75); }
        else { if (c.burn <= 0) this.damage(c, 5 + h.lv, h.by, 'fire', c.x, c.z, 0, 0); c.burn = Math.max(c.burn, 1.1); c.burnBy = h.by; }
      }
    }
    this.hazards = this.hazards.filter(h => h.life > 0);
  }
  private pickups(dt: number) {
    for (const p of this.track.pickups) {
      if (!p.alive) { p.t -= dt; if (p.t <= 0) p.alive = true; continue; }
      for (const c of this.cars) { if (!c.alive || c.out || c.finished || Math.abs(c.y - p.y) > 2.2) continue; const dx = c.x - p.x, dz = c.z - p.z; if (dx * dx + dz * dz > 5.8) continue;
        p.alive = false; p.t = this.cfg.mode === 'hunt' ? 5 : 9; c.pickups++; const back = this.cars.length > 1 ? (c.place - 1) / (this.cars.length - 1) : 0; let value = 0; // visible catch-up: scraps are richer at the back
        if (p.kind === 'cash') { value = Math.round((30 + 50 * back) * (this.cfg.cashMul ?? 1) / 5) * 5; c.cash += value; } else if (p.kind === 'ammo') { c.ammo = Math.min(c.maxAmmo, c.ammo + Math.ceil(c.maxAmmo * (0.35 + 0.3 * back))); if (c.sAmmo < c.sMax) c.sAmmo++; if (c.rAmmo < c.rMax) c.rAmmo++; }
        else if (p.kind === 'nitro') c.nitro = Math.min(1, c.nitro + 0.4 + 0.25 * back); else { value = Math.round(c.maxHp * (0.2 + 0.15 * back)); c.hp = Math.min(c.maxHp, c.hp + value); }
        this.emit({ t: 'pickup', car: c.i, kind: p.kind, value, x: p.x, y: p.y, z: p.z }); break; }
    }
  }
  addStyle(c: Car, kind: string, cash: number) { if (c.finished || !this.started) return; cash = Math.round(cash * (this.cfg.cashMul ?? 1) / 5) * 5; c.styleCash += cash; c.cash += cash; this.emit({ t: 'style', car: c.i, kind, cash }); }
  private style(dt: number) {
    for (const c of this.cars) {
      if (!c.alive || c.out) continue; // slipstream
      let dr = 0; for (const o of this.cars) { if (o === c || !o.alive || o.out) continue; const dx = o.x - c.x, dz = o.z - c.z, f = dx * c.fx + dz * c.fz, l = Math.abs(-dx * c.fz + dz * c.fx); if (f > 3 && f < 24 && l < 1.6 + f * 0.05 && o.vf > 18 && c.vf > 18) dr = Math.max(dr, 1 - f / 30);
        if (c.human && c.nearT <= 0 && Math.abs(f) < 2 && l > 2.1 && l < 3 && c.vf - (o.vx * c.fx + o.vz * c.fz) > 11) { c.nearT = 2; c.nitro = Math.min(1, c.nitro + 0.08); this.addStyle(c, 'near miss', 25); } }
      c.nearT -= dt; c.draft = lerp(c.draft, dr, damp(dr > c.draft ? 3 : 2, dt)); if (c.draft > 0.3) c.nitro = Math.min(1, c.nitro + dt * 0.035);
      if (c.human) { if (c.drifting && Math.abs(c.slip) > 0.16) c.driftRun += dt; else if (!c.drifting && c.driftRun > 0) { if (c.driftRun > 1.1) this.addStyle(c, 'drift', Math.round(c.driftRun * 3) * 10); c.driftRun = 0; } }
    }
  }
  private progress(dt: number) {
    const L = this.track.length;
    for (const c of this.cars) {
      if (c.out) continue; const cur = ((c.progress % L) + L) % L; let d = c.proj.s - cur; if (d > L / 2) d -= L; if (d < -L / 2) d += L; c.progress += d;
      const along = c.vx * this.track.tx[c.proj.i] + c.vz * this.track.tz[c.proj.i]; c.wrongT = along < -3 && c.alive ? c.wrongT + dt : 0;
      const lap = Math.floor(c.progress / L); if (lap > c.lap && !c.finished) {
        c.lap = lap; c.lastLap = this.raceTime - c.lapStart; c.lapStart = this.raceTime; const best = c.lastLap < c.bestLap; if (best) c.bestLap = c.lastLap; this.emit({ t: 'lap', car: c.i, lap, time: c.lastLap, best });
        if (lap >= this.cfg.laps && (this.cfg.mode === 'race' || this.cfg.mode === 'duel')) this.finish(c);
      }
    }
    this.rank();
    if (!this.over && this.started) { const people = this.cars.filter(c => c.human), home = people.filter(c => c.finished || c.out); if (home.length && !this.firstHome) this.firstHome = this.time; /* with friends, stragglers get a while to finish */ if (this.cars.every(c => c.out || c.finished) || (people.length && home.length === people.length) || (people.length > 1 && this.firstHome && this.time - this.firstHome > 45)) this.over = true; }
  }
  private finish(c: Car) { c.finished = ++this.finishers; c.finishTime = this.raceTime; c.place = c.finished; this.emit({ t: 'finish', car: c.i, place: c.finished }); }
  private rank() {
    const key = (c: Car) => c.finished ? 1e9 - c.finished : c.out ? -1e6 + c.outOrder : this.cfg.mode === 'hunt' ? c.kills * 1e5 + c.dealt * 10 - c.deaths : c.progress; this.order.sort((a, b) => key(b) - key(a));
    this.order.forEach((c, i) => { const p = i + 1; if (p !== c.place) { if (p < c.place && c.human && this.raceTime > 3) this.emit({ t: 'overtake', car: c.i, place: p }); c.place = p; } });
  }
  private elimination(dt: number) {
    this.elimT -= dt; if (this.elimT > 0) return; this.elimT = this.elimEvery; const live = this.order.filter(c => !c.out && !c.finished); if (live.length <= 1) return; const c = live[live.length - 1];
    c.out = true; c.outOrder = this.cars.filter(q => q.out).length; c.alive = false; this.emit({ t: 'eliminated', car: c.i }); this.emit({ t: 'wreck', car: c.i, by: -1, x: c.x, y: c.y, z: c.z }); this.emit({ t: 'boom', x: c.x, y: c.y + 0.5, z: c.z, size: 9, kind: 'car' });
    if (live.length === 2) this.finish(live[0]);
  }
  /** Remaining cars, ranked by who is ahead when the player is done. */
  classify(): Car[] { return [...this.order]; }
}
// extra per-car state kept off the hot constructor list
export interface Car { groundY?: number; outOrder: number; driftRun: number; stuckT: number }
(Car.prototype as any).outOrder = 0; (Car.prototype as any).driftRun = 0; (Car.prototype as any).stuckT = 0;
