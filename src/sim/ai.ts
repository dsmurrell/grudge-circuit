import { clamp, lerp, mulberry, wrapPi, damp, type Rng } from './math';
import type { Car, World } from './world';
import { GUNS } from './data';
export interface Personality { skill: number; /* 0..1 */ aggression: number; caution: number; dirty: number }

/** Drives with exactly the controls the player has. No speed cheats. */
export class AIDriver {
  rnd: Rng; off = 0; offT = 0; grudge = new Map<number, number>(); stuck = 0; rev = 0; hold = 0; mistake = 0; mistakeT = 4; targetLat = 0; aimed: Car | null = null; react = 0; wantDrift = 0; burst = 0;
  constructor(public c: Car, public p: Personality, public w: World, seed: number) { this.rnd = mulberry(seed); this.off = (this.rnd() - 0.5) * 3; this.mistakeT = 3 + this.rnd() * 8; const g = w.cfg.grudges?.[c.ent.id]; if (g) { const h = w.cfg.entrants.findIndex(e => e.human ?? !e.ai); if (h >= 0) this.grudge.set(h, g); } }
  provoked(by: number, d: number) { const g = this.grudge.get(by) ?? 0, n = Math.min(100, g + d * 1.6); if (g < 40 && n >= 40) this.w.emit({ t: 'grudge', car: this.c.i, on: by }); this.grudge.set(by, n); }
  think(dt: number) {
    const c = this.c, w = this.w, t = w.track, I = c.in, p = this.p; for (const [k, v] of this.grudge) this.grudge.set(k, v - dt * 0.8);
    I.fire = I.special = I.rear = I.hand = I.nitro = false; if (!w.started || c.finished) { I.gas = c.finished ? 0.3 : 0; I.brake = 0; if (c.finished) this.steerTo(t.line[c.proj.i], 14); return; }
    const v = Math.max(0, c.vf), i = c.proj.i, n = t.n;
    this.offT -= dt; if (this.offT < 0) { this.offT = 2 + this.rnd() * 4; this.off = (this.rnd() - 0.5) * lerp(5, 1.6, p.skill); }
    this.mistakeT -= dt; if (this.mistakeT < 0) { this.mistakeT = lerp(5, 22, p.skill) * (0.6 + this.rnd()); this.mistake = 0.7; } this.mistake -= dt;
    const look = 5 + v * 0.36, li = (i + Math.round(look / t.ds)) % n;
    let lat = t.line[li] + this.off * (1 - Math.min(1, Math.abs(t.curv[li]) * 40) * 0.7), slow = 1;
    // --- traffic
    let hunt: Car | null = null, hs = 0;
    for (const o of w.cars) {
      if (o === c || o.out) continue; let ds = o.progress - c.progress; const L = t.length; ds = ((ds + L / 2) % L + L) % L - L / 2; const dl = o.proj.lat - c.proj.lat;
      const g = (this.grudge.get(o.i) ?? 0) / 100 * (0.5 + p.aggression) + p.aggression * 0.15; if (o.alive && ds > -4 && ds < 26 && g > hs && g > 0.28) { hs = g; hunt = o; }
      if (ds > -5 && ds < 5 + v * 0.55 && Math.abs(dl) < 3.4) { // go round
        const closing = v - o.vf; if (ds > 0 && (closing > 0 || ds < 7)) { const room = t.hw[li] - 1.4, side = o.proj.lat > lat ? -1 : 1; let tgt = o.proj.lat + side * 3.3; if (Math.abs(tgt) > room) tgt = o.proj.lat - side * 3.3; lat = lerp(lat, tgt, clamp(1.25 - ds / (6 + v * 0.5), 0, 1)); if (ds < 6 && Math.abs(dl) < 1.8 && closing > 5 && p.aggression < 0.8) slow = 0.92; }
        else if (Math.abs(ds) < 4.5 && Math.abs(dl) < 3) lat -= Math.sign(dl) * 1.1;
      }
    }
    if (hunt) { const dl = hunt.proj.lat - c.proj.lat, ds = ((hunt.progress - c.progress) % t.length); if (ds < 5 && ds > -3 && Math.abs(dl) < 6 && Math.abs(t.curv[li]) < 0.014) lat = hunt.proj.lat + Math.sign(-dl) * 0.2; else lat = lerp(lat, hunt.proj.lat, 0.55 * Math.min(1, hs * 1.6)); }
    // --- dodge things on the floor, collect useful ones
    for (const h of w.hazards) { if (h.life < 0.3) continue; const dx = h.x - c.x, dz = h.z - c.z, f = dx * c.fx + dz * c.fz; if (f < 2 || f > 8 + v * 0.7) continue; const hl = c.proj.lat + (-dx * c.fz + dz * c.fx); if (Math.abs(hl - lat) < h.r + 1.7 && this.seen(h.id)) lat = hl + (hl > 0 ? -1 : 1) * (h.r + 2.2); }
    if (!hunt) for (const q of t.pickups) { if (!q.alive) continue; let ds = q.s - c.proj.s; if (ds < -t.length / 2) ds += t.length; if (ds < 6 || ds > 40) continue; const need = q.kind === 'repair' ? c.hp < c.maxHp * 0.6 : q.kind === 'ammo' ? c.ammo < c.maxAmmo * 0.5 : q.kind === 'nitro' ? c.nitro < 0.5 : p.skill > 0.4; if (need && Math.abs(q.lat - lat) < 3.6 && Math.abs(q.lat - c.proj.lat) < 5) { lat = q.lat; break; } }
    const is = t.island(li * t.ds) ?? t.island(li * t.ds + 14); if (is) { const side = c.proj.lat >= is.lat ? 1 : -1; const near = t.island(c.proj.s + 8); const s2 = near ? side : (t.line[li] >= is.lat ? 1 : -1); if ((lat - is.lat) * s2 < is.hw + 1.9) lat = is.lat + s2 * (is.hw + 1.9); }
    const edge = t.hw[li] - 1.1; lat = clamp(lat, -edge, edge); this.targetLat = lat;
    // --- speed: brake for what is coming
    const grip = c.grip * c.surface * lerp(0.34, 1.02, p.skill) * (this.mistake > 0 ? 1.25 : 1), dec = c.spec.brake * 0.72; let vmax = 999;
    for (let k = 0; k < 34; k++) { const j = (i + k * 2) % n, d = Math.max(0, (k * 2 - 1) * t.ds), vc = t.vline[j] * Math.sqrt(grip); vmax = Math.min(vmax, Math.sqrt(vc * vc + 2 * dec * d)); }
    vmax *= slow; const err = this.steerTo(lat, look);
    I.gas = v < vmax ? clamp((vmax - v) * 0.8, 0.25, lerp(0.84, 1, Math.min(1, p.skill * 1.15))) : 0; I.brake = v > vmax + 1.2 ? clamp((v - vmax) * 0.22, 0.15, 1) : 0; if (Math.abs(err) > 0.5 && v > 16) { I.gas = 0; I.brake = Math.max(I.brake, 0.6); }
    // a flourish: skilled drivers slide the tight ones
    if (p.skill > 0.55 && v > 20 && Math.abs(t.curv[(i + 6) % n]) > 0.026 && v > vmax * 0.97 && Math.abs(err) > 0.12 && !c.offroad) this.wantDrift = 0.35; if (this.wantDrift > 0) { this.wantDrift -= dt; I.hand = !c.drifting || c.driftT < 0.25; }
    let straight = true; for (let k = 0; k < 22; k += 3) if (Math.abs(t.curv[(i + k) % n]) > 0.009) straight = false; this.hold -= dt;
    if (straight && c.nitro > lerp(0.75, 0.35, p.skill) && v > 12) this.hold = 0.8; I.nitro = this.hold > 0 && c.nitro > 0.02 && Math.abs(err) < 0.2;
    // --- violence
    this.react -= dt; if (this.react < 0) { this.react = lerp(0.4, 0.14, p.skill); const g = GUNS[c.ent.loadout.gun]; const o = w.aim(c, g.range * 0.85, g.cone * 0.8, 0.9); this.aimed = o && this.willShoot(o) ? o : null; }
    this.burst -= dt; const temper = clamp(p.aggression * 0.6 + (this.aimed ? this.grudge.get(this.aimed.i) ?? 0 : 0) / 130, 0, 1); if (this.burst < -lerp(4.2, 0.7, temper)) this.burst = lerp(0.35, 1.3, temper);
    if (this.aimed && this.aimed.alive && this.aimed.ghost <= 0) { I.fire = this.burst > 0; const d = Math.hypot(this.aimed.x - c.x, this.aimed.z - c.z); if (c.sAmmo > 0 && c.sT < -1.5 && this.rnd() < dt * (0.1 + p.aggression * 0.6) && (c.ent.loadout.special !== 'blackout' || d < 18)) I.special = true; }
    if (c.rAmmo > 0 && c.rT < -2) for (const o of w.cars) { if (o === c || !o.alive || o.out) continue; const dx = o.x - c.x, dz = o.z - c.z, f = dx * c.fx + dz * c.fz; if (f < -4 && f > -26 && Math.abs(-dx * c.fz + dz * c.fx) < 3 && this.rnd() < dt * (0.15 + p.dirty * 0.7) * (this.willShoot(o) ? 1 : 0.2)) { I.rear = true; break; } }
    // --- get unstuck
    if (v < 5 && Math.abs(err) > 1.6) { I.brake = 1; I.gas = 0; I.steer = -Math.sign(I.steer); }
  }
  private seen(id: number) { return ((id * 7919 + this.c.i * 31) % 100) / 100 < 0.35 + this.p.caution * 0.55; }
  private willShoot(o: Car) { const g = (this.grudge.get(o.i) ?? 0) / 100, crowd = this.w.cars.filter(q => q.ai?.aimed === o).length; return g + this.p.aggression - (crowd > 1 ? 0.5 : 0) > 0.42; }
  private steerTo(lat: number, look: number) { const c = this.c, p = this.w.track.point(c.proj.s + look, lat), e = wrapPi(Math.atan2(p.x - c.x, p.z - c.z) - c.h); const aim = c.drifting ? e * 1.4 - c.slip * 0.4 : e; c.in.steer = clamp(-aim * 4.2, -1, 1); return e; }
}
