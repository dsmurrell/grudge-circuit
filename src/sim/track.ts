import { clamp, lerp, mulberry, hashStr } from './math';

export type Biome = 'desert' | 'docks' | 'city' | 'snow' | 'canyon' | 'forest' | 'foundry' | 'arena';
export interface Island { from: number; to: number; lat: number; hw: number; kind?: string }
export interface Ramp { at: number; len: number; h: number }
export interface TrackDef {
  id: string; name: string; blurb: string; biome: Biome;
  /** control points: x, z, y (height), half-width */
  pts: [number, number, number?, number?][];
  /** distance from road edge to the wall */
  runoff: number;
  islands?: Island[]; ramps?: Ramp[];
  laps: number; tier: number;
}
export interface Prop { kind: 'barrel' | 'crate' | 'cone' | 'tyres'; x: number; z: number; y: number; s: number; lat: number; r: number; alive: boolean; respawn: number }
export type PickupKind = 'cash' | 'ammo' | 'nitro' | 'repair';
export interface Pickup { kind: PickupKind; x: number; z: number; y: number; s: number; lat: number; alive: boolean; t: number }

export interface Proj { i: number; f: number; s: number; lat: number; y: number }

const DS = 2;

/** A closed circuit sampled every ~2 m. All driving happens in the corridor between its walls. */
export class Track {
  n = 0; length = 0; ds = DS;
  x!: Float32Array; z!: Float32Array; y!: Float32Array;
  tx!: Float32Array; tz!: Float32Array; hw!: Float32Array; wall!: Float32Array;
  bank!: Float32Array; curv!: Float32Array; line!: Float32Array; vline!: Float32Array;
  islands: Island[]; props: Prop[] = []; pickups: Pickup[] = [];
  constructor(public def: TrackDef, public reversed = false) {
    this.islands = [];
    this.build(); this.racingLine(); this.populate();
  }
  private build() {
    let P = this.def.pts.map(p => [p[0], p[1], p[2] ?? 0, p[3] ?? 9] as number[]);
    if (this.reversed) { P = [P[0], ...P.slice(1).reverse()]; }
    // Dense centripetal Catmull-Rom, then uniform resample by arc length.
    const m = P.length, dense: number[][] = [];
    for (let i = 0; i < m; i++) {
      const p0 = P[(i + m - 1) % m], p1 = P[i], p2 = P[(i + 1) % m], p3 = P[(i + 2) % m];
      const d = (a: number[], b: number[]) => Math.pow(Math.hypot(a[0] - b[0], a[1] - b[1]) + 1e-4, 0.5);
      const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
      const steps = 48;
      for (let k = 0; k < steps; k++) {
        const t = lerp(t1, t2, k / steps); const o: number[] = [];
        for (let c = 0; c < 2; c++) {
          const A1 = (t1 - t) / (t1 - t0) * p0[c] + (t - t0) / (t1 - t0) * p1[c];
          const A2 = (t2 - t) / (t2 - t1) * p1[c] + (t - t1) / (t2 - t1) * p2[c];
          const A3 = (t3 - t) / (t3 - t2) * p2[c] + (t - t2) / (t3 - t2) * p3[c];
          const B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2;
          const B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
          o.push((t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2);
        }
        const u = k / steps, e = u * u * (3 - 2 * u);
        o.push(lerp(p1[2], p2[2], e), lerp(p1[3], p2[3], e)); dense.push(o);
      }
    }
    const M = dense.length, cum = [0];
    for (let i = 0; i < M; i++) { const a = dense[i], b = dense[(i + 1) % M]; cum.push(cum[i] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
    const L = cum[M], n = Math.round(L / DS); this.n = n; this.length = L; this.ds = L / n;
    const mk = () => new Float32Array(n);
    this.x = mk(); this.z = mk(); this.y = mk(); this.hw = mk(); this.wall = mk(); this.tx = mk(); this.tz = mk(); this.bank = mk(); this.curv = mk();
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds; while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = dense[j], b = dense[(j + 1) % M];
      this.x[i] = lerp(a[0], b[0], f); this.z[i] = lerp(a[1], b[1], f); this.y[i] = lerp(a[2], b[2], f); this.hw[i] = lerp(a[3], b[3], f);
    }
    const smoothArr = (arr: Float32Array, w: number, it: number) => { for (let q = 0; q < it; q++) { const c = arr.slice(); for (let i = 0; i < n; i++) { let a = 0; for (let k = -w; k <= w; k++) a += c[(i + k + n) % n]; arr[i] = a / (2 * w + 1); } } };
    smoothArr(this.y, 6, 3);
    for (const r of this.def.ramps ?? []) {
      let at = r.at; if (this.reversed) at = (1 - at + 1) % 1;
      const c = Math.round(at * n), w = Math.round(r.len / this.ds);
      for (let k = -w; k <= 2; k++) { const u = clamp((k + w) / w, 0, 1); this.y[(c + k + n) % n] += r.h * u * u * (k > 0 ? 1 - k / 3 : 1); }
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n; const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l; this.wall[i] = this.hw[i] + this.def.runoff;
    }
    for (let i = 0; i < n; i++) { // signed curvature: + = bends right
      const a = (i + n - 3) % n, b = (i + 3) % n; const cr = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b];
      this.curv[i] = Math.asin(clamp(cr, -1, 1)) / (6 * this.ds);
    }
    smoothArr(this.curv, 4, 2);
    for (let i = 0; i < n; i++) this.bank[i] = clamp(-this.curv[i] * 2.6, -0.11, 0.11); // inside of the bend is lower
    smoothArr(this.bank, 6, 2);
    for (const is of this.def.islands ?? []) this.islands.push(this.reversed ? { ...is, from: 1 - is.to, to: 1 - is.from, lat: -is.lat } : { ...is });
  }
  wrapS(s: number) { s %= this.length; return s < 0 ? s + this.length : s; }
  idx(s: number) { return Math.floor(this.wrapS(s) / this.ds) % this.n; }
  /** Island cross-section at s (or null): centre lateral + half width */
  island(s: number): { lat: number; hw: number } | null {
    const u = this.wrapS(s) / this.length;
    for (const is of this.islands) if (u > is.from && u < is.to) {
      const t = (u - is.from) / (is.to - is.from), e = Math.min(1, Math.min(t, 1 - t) * 5);
      return { lat: is.lat, hw: is.hw * Math.sqrt(e) };
    }
    return null;
  }
  private racingLine() {
    const n = this.n, off = new Float32Array(n), M = 2.6;
    const lim = (i: number): [number, number] => {
      let lo = -(this.hw[i] - M), hi = this.hw[i] - M; const is = this.island(i * this.ds);
      const near = is ?? this.island(i * this.ds + 24) ?? this.island(i * this.ds - 10);
      if (near) { const w = is ? is.hw : 0.5; if (near.lat <= 0) lo = Math.max(lo, near.lat + w + 2.2); else hi = Math.min(hi, near.lat - w - 2.2); }
      return [lo, hi];
    };
    const L: [number, number][] = []; for (let i = 0; i < n; i++) L.push(lim(i));
    for (const k of [16, 8, 4, 2, 1]) for (let it = 0; it < 140; it++) for (let i = 0; i < n; i++) {
      const a = (i + n - k) % n, b = (i + k) % n;
      const mx = (this.x[a] - this.tz[a] * off[a] + this.x[b] - this.tz[b] * off[b]) / 2, mz = (this.z[a] + this.tx[a] * off[a] + this.z[b] + this.tx[b] * off[b]) / 2;
      const o = (mx - this.x[i]) * -this.tz[i] + (mz - this.z[i]) * this.tx[i];
      off[i] = clamp(lerp(off[i], o, 0.7), L[i][0], L[i][1]);
    }
    this.line = off; const c = new Float32Array(n), v = new Float32Array(n);
    const px = (i: number) => this.x[i] - this.tz[i] * off[i], pz = (i: number) => this.z[i] + this.tx[i] * off[i];
    for (let i = 0; i < n; i++) {
      const a = (i + n - 4) % n, b = (i + 4) % n; const x1 = px(i) - px(a), z1 = pz(i) - pz(a), x2 = px(b) - px(i), z2 = pz(b) - pz(i);
      const l1 = Math.hypot(x1, z1), l2 = Math.hypot(x2, z2); c[i] = Math.abs(Math.asin(clamp((x1 * z2 - z1 * x2) / (l1 * l2 || 1), -1, 1))) / ((l1 + l2) / 2);
    }
    // Reference profile for a car with 1 m/s² of lateral grip; scale by sqrt(grip).
    for (let i = 0; i < n; i++) v[i] = 1 / Math.sqrt(Math.max(c[i], 1e-4));
    this.vline = v;
  }
  point(s: number, lat: number) {
    const u = this.wrapS(s) / this.ds, i = Math.floor(u) % this.n, f = u - Math.floor(u), j = (i + 1) % this.n;
    const tx = lerp(this.tx[i], this.tx[j], f), tz = lerp(this.tz[i], this.tz[j], f);
    return { x: lerp(this.x[i], this.x[j], f) - tz * lat, z: lerp(this.z[i], this.z[j], f) + tx * lat, y: this.height(i, f, lat), h: Math.atan2(tx, tz) };
  }
  height(i: number, f: number, lat: number) { const j = (i + 1) % this.n; return lerp(this.y[i], this.y[j], f) + lerp(this.bank[i], this.bank[j], f) * lat; }
  /** Project a world position to track space. `hint` is the last known sample. */
  project(x: number, z: number, hint: number, out: Proj, range = 12): Proj {
    const n = this.n; let best = Infinity, bi = 0;
    const R = hint < 0 ? n >> 1 : range, c = hint < 0 ? 0 : hint;
    for (let k = -R; k <= R; k++) { const i = (c + k + n * 2) % n; const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
    let al = (x - this.x[bi]) * this.tx[bi] + (z - this.z[bi]) * this.tz[bi];
    if (al < 0) { bi = (bi + n - 1) % n; al = (x - this.x[bi]) * this.tx[bi] + (z - this.z[bi]) * this.tz[bi]; }
    const j = (bi + 1) % n; let f = clamp(al / this.ds, 0, 1);
    // refine for curvature
    for (let q = 0; q < 2; q++) { const tx = lerp(this.tx[bi], this.tx[j], f), tz = lerp(this.tz[bi], this.tz[j], f); const cx = lerp(this.x[bi], this.x[j], f), cz = lerp(this.z[bi], this.z[j], f); f = clamp(f + ((x - cx) * tx + (z - cz) * tz) / this.ds, 0, 1); }
    const tx = lerp(this.tx[bi], this.tx[j], f), tz = lerp(this.tz[bi], this.tz[j], f), cx = lerp(this.x[bi], this.x[j], f), cz = lerp(this.z[bi], this.z[j], f);
    out.i = bi; out.f = f; out.s = (bi + f) * this.ds; out.lat = (x - cx) * -tz + (z - cz) * tx; out.y = this.height(bi, f, out.lat); return out;
  }
  private populate() {
    const rnd = mulberry(hashStr(this.def.id) + (this.reversed ? 7 : 0)), L = this.length;
    const clear = (s: number, lat: number, r: number) => { const is = this.island(s); return !is || Math.abs(lat - is.lat) > is.hw + r; };
    const nearRamp = (s: number) => (this.def.ramps ?? []).some(r => { const c = (this.reversed ? 1 - r.at : r.at) * L; const d = this.wrapS(s - c + L / 2) - L / 2; return d > -r.len - 6 && d < 50; });
    // Pickups come in rows that make you choose a lane.
    const rows = Math.round(L / 105);
    for (let k = 0; k < rows; k++) {
      const s = 70 + (k + rnd() * 0.45) * (L - 110) / rows; if (nearRamp(s)) continue;
      const i = this.idx(s), w = this.hw[i] - 2.5, r = rnd();
      const set: PickupKind[] = r < 0.34 ? ['cash', 'ammo', 'cash'] : r < 0.6 ? ['nitro', 'cash'] : r < 0.82 ? ['ammo', 'repair'] : ['cash', 'cash', 'nitro'];
      set.forEach((kind, q) => { const lat = set.length === 1 ? 0 : lerp(-w, w, q / (set.length - 1)) * 0.8; if (clear(s, lat, 2.4)) { const p = this.point(s, lat); this.pickups.push({ kind, x: p.x, z: p.z, y: p.y, s, lat, alive: true, t: 0 }); } });
    }
    // Reward for taking the tight side of an island.
    for (const is of this.islands) for (const q of [0.35, 0.5, 0.65]) { const s = lerp(is.from, is.to, q) * L, i = this.idx(s), side = is.lat <= 0 ? -1 : 1; const lat = (is.lat + side * is.hw + side * this.hw[i]) / 2; const p = this.point(s, lat); this.pickups.push({ kind: 'cash', x: p.x, z: p.z, y: p.y, s, lat, alive: true, t: 0 }); }
    const add = (kind: Prop['kind'], s: number, lat: number, r: number) => { if (!clear(s, lat, r + 1)) return; const p = this.point(s, lat); this.props.push({ kind, x: p.x, z: p.z, y: p.y, s: this.wrapS(s), lat, r, alive: true, respawn: 0 }); };
    for (let s = 60; s < L - 30; s += 26 + rnd() * 34) {
      const i = this.idx(s), side = rnd() < 0.5 ? -1 : 1, edge = this.hw[i] + 1.2 + rnd() * Math.max(0, this.def.runoff - 2.6), r = rnd();
      if (nearRamp(s)) continue;
      if (r < 0.3) for (let k = 0; k < 2 + rnd() * 2; k++) add('barrel', s + k * 1.7, side * (edge + rnd() * 0.5), 0.62);
      else if (r < 0.55) for (let k = 0; k < 2 + rnd() * 3; k++) add('crate', s + k * 1.9, side * (edge + rnd()), 0.8);
      else if (r < 0.8) for (let k = 0; k < 5; k++) add('cone', s + k * 3.2, side * (this.hw[i] + 0.4), 0.4);
      else for (let k = 0; k < 3; k++) add('tyres', s + k * 1.8, side * (this.wall[i] - 1.0), 0.85);
    }
  }
}
