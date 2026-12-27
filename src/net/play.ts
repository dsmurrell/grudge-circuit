import { wrapPi } from '../sim/math'; import { DT, type Car, type SimEvent, type World } from '../sim/world';
import { applyState, noStick, packInputs, packState, readHead, readInputs, roundStick, type Stick } from './codec';

const copy = (a: Stick): Stick => ({ ...a });
/** One tick of a player's controls. Host and guest both go through here. */
export function drive(w: World, c: Car, s: Stick, was: boolean) { if (c.ai) return; c.in = s; if (s.reset && !was && w.started && c.alive && c.ghost <= 0 && !c.finished && !c.out) w.reset(c); }

/** The host's side: collects everyone's inputs and runs the only race that counts. */
export class HostPlay {
  private q = new Map<number, Map<number, Stick>>(); private last = new Map<number, Stick>(); private wasReset = new Map<number, boolean>(); private margin = new Map<number, number>(); private heard = new Map<number, number>();
  constructor(public w: World, public race: number) {}
  join(car: number) { this.q.set(car, new Map()); this.last.set(car, noStick()); this.heard.set(car, this.w.tick); }
  leave(car: number) { this.q.delete(car); this.last.delete(car); this.margin.delete(car); }
  input(car: number, b: ArrayBuffer) { const q = this.q.get(car), m = readInputs(b); if (!q || !m || m.race !== this.race) return; const now = this.w.tick; if (m.tick > now + 240) return; this.margin.set(car, m.tick - now); this.heard.set(car, now); m.list.forEach((s, i) => { const t = m.tick - m.list.length + 1 + i; if (t > now) q.set(t, s); }); }
  step() {
    const t = this.w.tick + 1; for (const [car, q] of this.q) {
      let s = q.get(t); if (s) { this.last.set(car, s); q.delete(t); } else { s = copy(this.last.get(car)!); /* silent for half a second: lift off rather than plough on */ if (t - this.heard.get(car)! > 60) Object.assign(s, noStick()); }
      drive(this.w, this.w.cars[car], s, this.wasReset.get(car) ?? false); this.wasReset.set(car, s.reset); if (q.size > 300) q.clear();
    } this.w.step();
  }
  state() { return packState(this.w, this.race, this.margin); }
}

/** Things your own car does are shown at once. Everything else is shown when the host says it happened. */
const MINE = new Set<SimEvent['t']>(['shot', 'wall', 'land', 'jump', 'boost', 'dry', 'prop']);
export const ownEvent = (e: SimEvent, me: number) => MINE.has(e.t) && 'car' in e && e.car === me;

/** A guest's side: runs a little ahead of the host, and replays from each update it gets. */
export class GuestPlay {
  private hist = new Map<number, Stick>(); private acc = 0; private rate = 1; private seen = 0; private unsent = 0; private margins: number[] = []; ready = false; /** ticks the last update made us go over again */ replayed = 0; corrections = 0; lastHeard = 0; private good: ArrayBuffer | null = null;
  /** How early inputs should reach the host, in ticks. Grows on a jumpy connection. */ target = 5;
  constructor(public w: World, public me: number, public race: number) { w.remote = true; for (const c of w.cars) c.ai = undefined; }
  private one(s: Stick) { this.hist.set(this.w.tick + 1, s); /* over the line the host drives us home */ if (!this.w.cars[this.me].finished) drive(this.w, this.w.cars[this.me], s, this.hist.get(this.w.tick)?.reset ?? false); this.w.step(); }
  /** Moves on by `dt` seconds. Returns packets to send and events to show. */
  update(dt: number, stick: Stick, now: number, show: (e: SimEvent) => void): ArrayBuffer | null {
    const w = this.w; if (!this.ready) return null; const quiet = now - this.lastHeard > 1.5; const s = roundStick(stick); this.acc = quiet ? 0 : Math.min(this.acc + dt * this.rate, .1); while (this.acc >= DT) { this.acc -= DT; this.one(copy(s)); this.unsent++; for (const e of w.events) if (ownEvent(e, this.me) || (e.t === 'crash' && (e.car === this.me || e.other === this.me))) show(e); w.events.length = 0; }
    const k = Math.exp(-dt * 11); for (const c of w.cars) { c.ex *= k; c.ez *= k; c.ey *= k; c.eh *= k; }
    if (this.unsent < 2) return null; const n = Math.min(24, this.unsent + 14, this.hist.size), list: Stick[] = []; for (let t = w.tick - n + 1; t <= w.tick; t++) list.push(this.hist.get(t) ?? noStick()); this.unsent = 0; return packInputs(this.race, w.tick, list);
  }
  get alpha() { return this.acc / DT; }
  receive(b: ArrayBuffer, now: number) {
    const h = readHead(b); if (!h || h.race !== this.race || h.tick <= this.seen) return; const w = this.w, was = this.ready ? w.cars.map(c => [c.x + c.ex, c.z + c.ez, c.y + c.ey, c.h + c.eh]) : null; let to = w.tick; if (this.ready && h.tick > to + 1200) return;
    // a damaged update is dropped, and whatever it half changed is put back
    try { applyState(w, b); this.good = b; } catch { if (!this.good) return; applyState(w, this.good); while (w.tick < to) this.one(copy(this.hist.get(w.tick + 1) ?? noStick())); w.events.length = 0; return; }
    this.seen = h.tick; this.lastHeard = now; if (!this.ready) { this.ready = true; to = h.tick + 14; }
    else { // steer the clock so inputs land just before they are needed
      this.margins.push(h.margin); if (this.margins.length > 20) this.margins.shift(); const low = Math.min(...this.margins), off = low - 2; if (h.margin < 0 && this.margins.length > 4) this.target = Math.min(16, this.target + .5); this.rate = 1 + Math.max(-.06, Math.min(.12, (this.target - 3 - off) * .012));
      if (h.margin < -6 || to - h.tick > 90 || to < h.tick) { to = h.tick + Math.max(6, Math.min(60, to - h.tick - h.margin + this.target)); this.margins.length = 0; }
    }
    this.replayed = to - h.tick; let held: Stick = this.hist.get(h.tick) ?? noStick(); while (w.tick < to) { held = this.hist.get(w.tick + 1) ?? copy(held); this.one(held); } w.events.length = 0; for (const t of this.hist.keys()) if (t < h.tick - 2) this.hist.delete(t); else break;
    if (was) w.cars.forEach((c, i) => { const [x, z, y, hh] = was[i]; let ex = x - c.x, ez = z - c.z; const d = Math.hypot(ex, ez); if (i === this.me && d > .5) this.corrections++; if (d > 9) { c.ex = c.ez = c.ey = c.eh = 0; return; } c.ex = ex; c.ez = ez; c.ey = y - c.y; c.eh = wrapPi(hh - c.h); });
  }
}
