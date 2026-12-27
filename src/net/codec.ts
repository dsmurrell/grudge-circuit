import { type Car, type Controls, type Hazard, noInput, type World } from '../sim/world';
/** Bumped whenever two versions of the game could not race each other. */
export const PROTOCOL = 1;

class Writer {
  private v = new DataView(new ArrayBuffer(16384)); o = 0;
  u8(x: number) { this.v.setUint8(this.o, x); this.o += 1; } i8(x: number) { this.v.setInt8(this.o, x); this.o += 1; }
  u16(x: number) { this.v.setUint16(this.o, x); this.o += 2; } u32(x: number) { this.v.setUint32(this.o, x); this.o += 4; } f(x: number) { this.v.setFloat32(this.o, x); this.o += 4; }
  /** Small numbers to a thousandth: timers, angles off centre, fractions. */
  m(x: number) { this.v.setInt16(this.o, Math.max(-32767, Math.min(32767, Math.round(x * 1000)))); this.o += 2; }
  done() { return this.v.buffer.slice(0, this.o) as ArrayBuffer; }
}
class Reader {
  private v: DataView; o = 0; constructor(b: ArrayBuffer) { this.v = new DataView(b); }
  u8() { return this.v.getUint8(this.o++); } i8() { return this.v.getInt8(this.o++); } u16() { this.o += 2; return this.v.getUint16(this.o - 2); } u32() { this.o += 4; return this.v.getUint32(this.o - 4); }
  f() { this.o += 4; const x = this.v.getFloat32(this.o - 4); if (!isFinite(x)) throw new Error('bad number'); return x; } m() { this.o += 2; return this.v.getInt16(this.o - 2) / 1000; } get left() { return this.v.byteLength - this.o; }
}

// --- inputs ---------------------------------------------------------------------------------------
export interface Stick extends Controls { reset: boolean }
export const noStick = (): Stick => ({ ...noInput(), reset: false });
const BITS = ['hand', 'nitro', 'fire', 'special', 'rear', 'reset'] as const;
function putStick(w: Writer, s: Stick) { w.i8(Math.round(s.steer * 127)); w.u8(Math.round(s.gas * 15) << 4 | Math.round(s.brake * 15)); let b = 0; BITS.forEach((k, i) => { if (s[k]) b |= 1 << i; }); w.u8(b); }
function getStick(r: Reader): Stick { const s = noStick(); s.steer = Math.max(-1, r.i8() / 127); const p = r.u8(); s.gas = (p >> 4) / 15; s.brake = (p & 15) / 15; const b = r.u8(); BITS.forEach((k, i) => { s[k] = !!(b >> i & 1); }); return s; }
/** What the wire does to an input. Both sides drive with this, so both get the same answer. */
export function roundStick(s: Stick): Stick { const w = new Writer(); putStick(w, s); return getStick(new Reader(w.done())); }
/** Several ticks at once, newest last: a lost packet is covered by the next one. */
export function packInputs(race: number, tick: number, list: Stick[]): ArrayBuffer { const w = new Writer(); w.u8(1); w.u8(race); w.u32(tick); w.u8(list.length); list.forEach(s => putStick(w, s)); return w.done(); }
export function readInputs(b: ArrayBuffer): { race: number; tick: number; list: Stick[] } | null { try { const r = new Reader(b); if (r.u8() !== 1) return null; const race = r.u8(), tick = r.u32(), n = r.u8(); if (n > 40 || r.left !== n * 3) return null; return { race, tick, list: Array.from({ length: n }, () => getStick(r)) }; } catch { return null; } }

// --- the state of the race ------------------------------------------------------------------------
const F = ['x', 'z', 'y', 'h', 'vx', 'vz', 'vy', 'progress', 'groundY', 'hp', 'finishTime', 'lapStart'] as const;
const M = ['yaw', 'spin', 'steer', 'groundVy', 'airT', 'driftT', 'driftOff', 'boostT', 'boostP', 'nitro', 'draft', 'gunT', 'gunHeat', 'deadT', 'ghost', 'emp', 'slick', 'burn', 'sT', 'rT', 'hookT', 'rpm', 'onWall', 'stuckT', 'wrongT', 'surface', 'ramming'] as const;
const U = ['ammo', 'sAmmo', 'rAmmo', 'place', 'gear', 'lap', 'kills', 'deaths', 'pickups', 'finished', 'outOrder'] as const;
const B = ['ground', 'alive', 'out', 'drifting', 'nitroOn', 'firing'] as const;
const KIND: Hazard['kind'][] = ['mine', 'slick', 'fire'];
const bits = (w: Writer, a: { alive: boolean }[]) => { for (let i = 0; i < a.length; i += 8) { let b = 0; for (let k = 0; k < 8 && i + k < a.length; k++) if (a[i + k].alive) b |= 1 << k; w.u8(b); } };

/** `margin` is how many ticks early this player's inputs are arriving; their clock steers by it. */
export function packState(w: World, race: number, margins: Map<number, number>): (me: number) => ArrayBuffer {
  const o = new Writer(); o.u8(2); o.u8(race); o.i8(0); o.u32(w.tick); o.u8((w.started ? 1 : 0) | (w.over ? 2 : 0)); o.f(w.count); o.f(w.raceTime); o.f(w.elimT); o.u8(w.cars.length);
  for (const c of w.cars) { for (const k of F) o.f(c[k] ?? c.y); for (const k of M) o.m(c[k]); for (const k of U) o.u16(Math.min(65535, Math.max(0, c[k]))); o.f(isFinite(c.bestLap) ? c.bestLap : 0); o.f(c.cash); let b = 0; B.forEach((k, i) => { if (c[k]) b |= 1 << i; }); o.u8(b); o.i8(c.hookOn); o.u16(c.proj.i); putStick(o, c.in as Stick); }
  bits(o, w.track.pickups); bits(o, w.track.props);
  const R = w.rockets.slice(0, 40); o.u8(R.length); for (const r of R) { o.u16(r.id & 65535); o.f(r.x); o.f(r.y); o.f(r.z); o.f(r.h); o.f(r.v); o.m(r.life); o.i8(r.by); o.i8(r.target); o.u16(r.hint); }
  const H = w.hazards.slice(-200); o.u8(H.length); for (const h of H) { o.u16(h.id & 65535); o.u8(KIND.indexOf(h.kind)); o.f(h.x); o.f(h.y); o.f(h.z); o.m(h.r); o.m(Math.min(32, h.life)); o.i8(h.by); o.m(h.arm); o.m(h.h % (Math.PI * 2)); o.u8(h.lv); }
  const all = o.done(); return me => { const b = all.slice(0); new DataView(b).setInt8(2, Math.max(-127, Math.min(127, margins.get(me) ?? 0))); return b; };
}
export interface Head { race: number; margin: number; tick: number }
export function readHead(b: ArrayBuffer): Head | null { if (b.byteLength < 8) return null; const v = new DataView(b); return v.getUint8(0) !== 2 ? null : { race: v.getUint8(1), margin: v.getInt8(2), tick: v.getUint32(3) }; }
/** Puts the world exactly where the host said it was. Throws on anything malformed. */
export function applyState(w: World, b: ArrayBuffer) {
  const r = new Reader(b); r.o = 3; w.tick = r.u32(); w.time = w.tick / 120; const fl = r.u8(); w.started = !!(fl & 1); w.over = !!(fl & 2); w.count = r.f(); w.raceTime = r.f(); w.elimT = r.f(); const n = r.u8(); if (n !== w.cars.length) throw new Error('wrong cars');
  for (const c of w.cars) {
    for (const k of F) c[k] = r.f(); for (const k of M) c[k] = r.m(); for (const k of U) c[k] = r.u16(); c.bestLap = r.f() || Infinity; c.cash = r.f(); const q = r.u8(); B.forEach((k, i) => { c[k] = !!(q >> i & 1); }); const hook = r.i8(); c.hookOn = hook < n ? hook : -1; if (c.hookOn < 0) c.hookT = 0; const pi = r.u16(); if (pi >= w.track.n) throw new Error('off the map'); c.in = getStick(r);
    w.track.project(c.x, c.z, pi, c.proj); c.px = c.x; c.pz = c.z; c.py = c.y; c.ph = c.h; const fx = Math.sin(c.h), fz = Math.cos(c.h); c.vf = c.vx * fx + c.vz * fz; c.vl = -c.vx * fz + c.vz * fx;
  }
  for (const list of [w.track.pickups, w.track.props]) { let v = 0; list.forEach((p, i) => { if (i % 8 === 0) v = r.u8(); p.alive = !!(v >> (i % 8) & 1); }); } for (const p of w.track.props) p.respawn = Infinity;
  const car = (i: number) => i >= -1 && i < n ? i : -1;
  w.rockets = Array.from({ length: r.u8() }, () => ({ id: r.u16(), x: r.f(), y: r.f(), z: r.f(), h: r.f(), v: r.f(), life: r.m(), by: car(r.i8()), target: car(r.i8()), hint: Math.min(r.u16(), w.track.n - 1), dmg: 0 }));
  w.hazards = Array.from({ length: r.u8() }, () => ({ id: r.u16(), kind: KIND[r.u8() % 3], x: r.f(), y: r.f(), z: r.f(), r: r.m(), life: r.m(), by: car(r.i8()), arm: r.m(), h: r.m(), lv: r.u8() }));
  w.order = [...w.cars].sort((a, b) => a.place - b.place);
}
export type { Car };
