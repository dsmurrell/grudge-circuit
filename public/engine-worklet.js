/* Engine sound model. Each cylinder fires an exhaust pulse at its real crank angle; pulses travel down
   per-bank headers and a shared tailpipe (delay lines with reflections), then through body resonances.
   Runs as an AudioWorklet in the game and as a plain class in tools/engine-render.mjs for analysis. */
const TAU = Math.PI * 2;
// off: firing angles as a fraction of the 720° cycle; bank: which header; idle/red in rpm; form: [Hz, Q, gain dB] resonances
export const ENGINES = {
  flat4:  { off: [0, .25, .5, .75], bank: [0, 1, 1, 0], idle: 950, red: 7000, head: [2.9, 3.9], tail: 7.1, refl: .52, jit: .16, noise: .34, dur: .20, drive: 1.7, form: [[150, 1.2, 5], [420, 1.4, 5], [980, 1.6, 2], [2400, 1.2, -1]], lp: 5200, mech: .05, intake: .16, whine: 0, pops: .35, uneven: .16 },
  rotary: { off: [0, .1667, .3333, .5, .6667, .8333], bank: [0, 1, 0, 1, 0, 1], idle: 1200, red: 9000, head: [1.6, 1.9], tail: 4.4, refl: .60, jit: .20, noise: .42, dur: .13, drive: 2.4, form: [[240, 1.3, 4], [620, 1.6, 6], [1500, 1.5, 4], [3100, 1.4, 1]], lp: 7200, mech: .02, intake: .14, whine: .05, whineR: 9.2, pops: .8, uneven: .10 },
  v6:     { off: [0, .1667, .3333, .5, .6667, .8333], bank: [0, 1, 0, 1, 0, 1], idle: 900, red: 7800, head: [2.2, 2.9], tail: 5.6, refl: .56, jit: .11, noise: .28, dur: .15, drive: 1.9, form: [[180, 1.2, 4], [520, 1.6, 6], [1250, 1.7, 3], [2800, 1.3, 0]], lp: 6400, mech: .035, intake: .2, whine: .055, whineR: 12.4, pops: .5, uneven: .13 },
  v8:     { off: [0, .125, .25, .375, .5, .625, .75, .875], bank: [0, 1, 0, 0, 1, 0, 1, 1], idle: 760, red: 6400, head: [3.4, 4.7], tail: 9.2, refl: .58, jit: .15, noise: .30, dur: .17, drive: 2.1, form: [[95, 1.1, 5], [260, 1.3, 5], [640, 1.5, 4], [1700, 1.3, 1]], lp: 5000, mech: .04, intake: .2, whine: .06, whineR: 7.6, pops: .7, uneven: .30 },
  diesel: { off: [0, .1667, .3333, .5, .6667, .8333], bank: [0, 0, 0, 1, 1, 1], idle: 640, red: 4200, head: [4.6, 5.6], tail: 11.5, refl: .50, jit: .18, noise: .46, dur: .16, drive: 2.0, form: [[85, 1.1, 6], [230, 1.2, 4], [900, 1.8, 4], [2100, 1.6, 2]], lp: 4600, mech: .20, intake: .12, whine: .08, whineR: 27, pops: .1, uneven: .24 },
  v12:    { off: Array.from({ length: 12 }, (_, i) => i / 12), bank: Array.from({ length: 12 }, (_, i) => i % 2), idle: 1050, red: 9200, head: [1.7, 2.1], tail: 4.9, refl: .55, jit: .08, noise: .22, dur: .11, drive: 1.9, form: [[210, 1.2, 4], [700, 1.6, 6], [1600, 1.7, 5], [3300, 1.4, 2]], lp: 8000, mech: .03, intake: .22, whine: .035, whineR: 14.6, pops: .6, uneven: .12 },
};
class Biquad { constructor() { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = this.z1 = this.z2 = 0; }
  peak(sr, f, q, db) { const A = 10 ** (db / 40), w = TAU * f / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w), n = 1 + a / A; this.b0 = (1 + a * A) / n; this.b1 = -2 * c / n; this.b2 = (1 - a * A) / n; this.a1 = this.b1; this.a2 = (1 - a / A) / n; return this; }
  band(sr, f, q) { const w = TAU * f / sr, a = Math.sin(w) / (2 * q), n = 1 + a; this.b0 = a / n; this.b1 = 0; this.b2 = -a / n; this.a1 = -2 * Math.cos(w) / n; this.a2 = (1 - a) / n; return this; }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; } }
class Pipe { constructor(sr, ms, r, damp) { this.n = Math.max(8, Math.round(sr * ms / 1000)); this.b = new Float32Array(this.n); this.i = 0; this.r = r; this.d = damp; this.l = 0; }
  run(x) { const o = this.b[this.i]; this.l += (o - this.l) * this.d; this.b[this.i] = x - this.l * this.r; if (++this.i >= this.n) this.i = 0; return o; } }
export class EngineCore {
  constructor(kind, sr, seed = 1) {
    const e = this.e = ENGINES[kind] || ENGINES.v8; this.sr = sr; this.s = (seed * 2654435761) >>> 0 || 1; this.ph = this.rnd(); this.rpm = .1; this.load = 0; this.n = e.off.length;
    this.amp = new Float32Array(this.n).fill(1); this.fix = e.off.map(() => 1 + (this.rnd() - .5) * 2 * e.uneven); this.last = new Float32Array(this.n); this.pop = new Float32Array(this.n); this.nz = new Float32Array(this.n);
    this.heads = e.head.map(m => new Pipe(sr, m, e.refl, .55)); this.tail = new Pipe(sr, e.tail, e.refl * .8, .32); this.form = e.form.map(f => new Biquad().peak(sr, ...f)); this.inB = new Biquad().band(sr, 620, .8); this.in2 = new Biquad().band(sr, 1500, 1.1); this.mB = new Biquad().band(sr, 3400, 1.2);
    this.dc = 0; this.dcx = 0; this.lp = 0; this.lp2 = 0; this.wp = 0; this.wob = 0; this.wt = 0; this.cut = 0; this.sub = 0;
  }
  rnd() { this.s ^= this.s << 13; this.s >>>= 0; this.s ^= this.s >>> 17; this.s ^= this.s << 5; this.s >>>= 0; return this.s / 4294967296; }
  /** rpm 0..1.1 (idle..red), load 0..1; dop multiplies pitch; writes exhaust+intake mix */
  run(L, R, n, rpmT, loadT, dop = 1) {
    const e = this.e, sr = this.sr, k1 = 1 - Math.exp(-1 / (sr * .012)), k2 = 1 - Math.exp(-1 / (sr * .02));
    for (let i = 0; i < n; i++) {
      this.rpm += (rpmT - this.rpm) * k1; this.load += (loadT - this.load) * k2; if (--this.wt < 0) { this.wt = sr * .03; this.wobT = (this.rnd() - .5) * .035 * Math.max(.15, 1 - this.rpm * 1.4); } this.wob += ((this.wobT || 0) - this.wob) * .0006;
      const rev = e.idle + (e.red - e.idle) * Math.max(0, this.rpm + this.wob), ld = this.load, hz = rev / 120 * dop; this.ph += hz / sr; if (this.ph >= 1) this.ph -= 1; const limiter = this.rpm > 1.02;
      let bank0 = 0, bank1 = 0, gate = 0, tick = 0; this.wn = (this.wn || 0) + ((this.rnd() * 2 - 1) * 2.6 - (this.wn || 0)) * .16; this.wn2 = (this.wn2 || 0) + (this.wn - (this.wn2 || 0)) * .3; const white = this.wn2 * 1.9;
      for (let c = 0; c < this.n; c++) {
        let p = this.ph - e.off[c]; if (p < 0) p += 1;
        if (p < this.last[c]) { // a new firing event: every one is slightly different
          this.amp[c] = this.fix[c] * (1 + (this.rnd() - .5) * 2 * e.jit * (2.1 - ld)); if (limiter && this.rnd() < .6) this.amp[c] = .05; this.pop[c] = ld < .12 && this.rpm > .42 && this.rnd() < e.pops * .11 * this.rpm ? 2.2 + this.rnd() * 2.6 : 0;
        } this.last[c] = p; const x = p / e.dur; if (x < 1) {
          const s = x < .16 ? x / .16 : 1, sh = s * s * (3 - 2 * s) * Math.exp(-x * (2.6 + 1.2 * ld)) * (1 - x) * 2.1, a = this.amp[c] * (.34 + .66 * ld) + this.pop[c] * Math.exp(-x * 7); const v = sh * a * (1 + white * e.noise * (.55 + .7 * ld + (this.pop[c] ? .9 : 0)));
          if (e.bank[c]) bank1 += v; else bank0 += v; gate += sh; if (x < .1) tick += 1 - x * 10;
        }
      }
      const h0 = this.heads[0].run(bank0) + bank0 * .35, h1 = this.heads[1].run(bank1) + bank1 * .35; let ex = this.tail.run((h0 + h1 * .92) * .7) + (h0 + h1) * .42;
      const dv = (ex - (this.px || 0)) * sr / 4400; this.px = ex; ex = ex * .42 + dv * .5; const hp = ex - this.dcx + .9965 * this.dc; this.dcx = ex; this.dc = hp; ex = hp; for (const f of this.form) ex = f.run(ex);
      const dr = e.drive * (.75 + .5 * ld), ef = ex * dr * .2, y0 = 1.75 * (Math.tanh(ef + .16 * ld) - Math.tanh(.16 * ld)); const fc = (e.lp * .95 * (.4 + .6 * ld) * (.6 + .4 * Math.min(1, this.rpm))) / sr, g = 1 - Math.exp(-TAU * fc); this.lp += (y0 - this.lp) * g; this.lp2 += (this.lp - this.lp2) * Math.min(1, g * 1.5);
      const w2 = this.rnd() * 2 - 1, inn = (this.inB.run(w2 * (.35 + gate)) * 1.6 + this.in2.run(w2 * gate) * .8) * e.intake * ld * (.35 + this.rpm * .9); const me = this.mB.run(w2 * tick) * e.mech * (.5 + .5 * this.rpm) * (1.1 - .45 * ld) * 1.5;
      this.wp += rev / 60 * (e.whineR || 1) * dop / sr; if (this.wp > 1) this.wp -= 1; const wh = e.whine ? (Math.sin(TAU * this.wp) + .35 * Math.sin(2 * TAU * this.wp)) * e.whine * (.15 + .85 * ld) * Math.min(1, this.rpm * 1.3) : 0;
      const body = this.lp2 * (.62 + .3 * ld), o = body + inn + me + wh; L[i] = o + (h0 - h1) * .02; R[i] = o - (h0 - h1) * .02;
    }
  }
}
if (typeof registerProcessor === 'function') registerProcessor('engine', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'rpm', defaultValue: .1, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, automationRate: 'k-rate' }, { name: 'dop', defaultValue: 1, automationRate: 'k-rate' }, { name: 'on', defaultValue: 1, automationRate: 'k-rate' }]; }
  constructor(o) { super(); this.c = new EngineCore(o.processorOptions.kind, sampleRate, o.processorOptions.seed); this.live = true; this.port.onmessage = m => { if (m.data === 'stop') this.live = false; else if (m.data.kind) this.c = new EngineCore(m.data.kind, sampleRate, m.data.seed); }; }
  process(_, out, p) { const o = out[0]; if (p.on[0] > .5) this.c.run(o[0], o[1] || o[0], o[0].length, p.rpm[0], p.load[0], p.dop[0]); return this.live; }
});
