import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, color, cos, dot, exp, float, floor, fract, max, min, mix, mod, mx_noise_float, normalWorld, positionLocal, positionWorld, pow, sin, smoothstep, step, texture, time, uniform, vec2, vec3, vec4, normalize, abs, varying, normalView, cameraViewMatrix, Discard, screenCoordinate, If, Fn, reflector, instanceIndex, hash, length } from 'three/tsl';
import type { Track } from '../sim/track';
import { textures } from './textures';
import type { Look } from './biomes';
import { fbm } from './textures';
import { clamp, lerp, smooth, mulberry, hashStr } from '../sim/math';
import { Mesher } from './geo';

type N = any;
const T = () => textures();
export const uni = {
  playerPos: uniform(new THREE.Vector3()), fade: uniform(1), wet: uniform(0), gameTime: uniform(0), pulse: uniform(0), accent: uniform(new THREE.Color(0xff2a6a)),
};
/** world-space normal from a packed RG detail map on the xz plane */
const bump = (tex: N, k: number): N => { const n = tex.xy.mul(2).sub(1).mul(k); return normalize(normalWorld.add(vec3(n.x, 0, n.y))); };
const toView = (n: N): N => normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz);
/** See-through circle around the player when scenery gets between them and the camera. */
export const occlusionCut = Fn(() => {
  const a = cameraPosition, b = uni.playerPos.add(vec3(0, 1.2, 0)), ab = b.sub(a), t = dot(positionWorld.sub(a), ab).div(dot(ab, ab)).clamp(0, 0.93), d = length(positionWorld.sub(a.add(ab.mul(t))));
  const k = smoothstep(3.2, 7.5, d).add(step(uni.playerPos.y.add(0.4).sub(positionWorld.y), 0).oneMinus()).add(step(0.925, t)); const p = screenCoordinate.xy; const dither = fract(dot(p, vec2(0.7548776662, 0.5698402909)));
  If(k.lessThan(dither), () => { Discard(); }); return float(1);
});

export function makeSky(look: Look) {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const d = normalize(positionLocal), up = d.y, sun = normalize(vec3(...look.sun)), sd = max(dot(d, sun), 0);
  let c: N = mix(color(look.horizon), color(look.zenith), pow(max(up, 0), 0.52)); c = mix(c, color(look.groundCol).mul(look.night ? 0.12 : 0.8), smoothstep(0.02, -0.25, up));
  c = c.add(color(look.glow).mul(pow(sd, 6).mul(0.45).add(pow(sd, 60).mul(0.7))).mul(look.night ? 0.25 : 1));
  c = c.add(color(look.sunCol).mul(smoothstep(0.9993, 0.9997, sd)).mul(look.night ? 2.5 : 30));
  const uv = d.xz.div(max(up, 0.03).add(0.12)); const drift = time.mul(0.004);
  const n1 = texture(T().noise, uv.mul(0.09).add(drift)), n2 = texture(T().noise, uv.mul(0.31).sub(drift.mul(1.7))), n3 = texture(T().noise, uv.mul(0.9).add(drift));
  const cl = smoothstep(float(0.62).sub(look.clouds * 0.2), 0.86, n1.r.mul(0.6).add(n2.r.mul(0.34)).add(n3.b.mul(0.16))).mul(smoothstep(0.02, 0.2, up));
  const lit = mix(color(look.zenith).mul(look.night ? 1.4 : 0.55).add(color(look.horizon).mul(0.3)), color(look.sunCol).mul(look.night ? 0.12 : 1.15).add(color(look.glow).mul(pow(sd, 3))), smoothstep(0.9, 0.35, n2.r.add(n3.r.mul(0.3))));
  c = mix(c, lit, cl.mul(0.85)); if (look.stars) c = c.add(smoothstep(0.985, 1, texture(T().noise, uv.mul(3.1)).b.add(n3.g.mul(0.25))).mul(look.stars).mul(cl.oneMinus()).mul(smoothstep(0, 0.3, up)));
  mat.colorNode = c; const m = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), mat); m.frustumCulled = false; m.renderOrder = -10; return m;
}

/** Terrain height + distance-to-corridor field on a regular grid. */
export class Field {
  nx: number; nz: number; x0: number; z0: number; cell = 4; d: Float32Array; h: Float32Array; side: Int8Array;
  constructor(public track: Track, public biome: string, margin = 190) {
    let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i < track.n; i++) { a = Math.min(a, track.x[i]); b = Math.max(b, track.x[i]); c = Math.min(c, track.z[i]); e = Math.max(e, track.z[i]); }
    this.x0 = a - margin; this.z0 = c - margin; this.nx = Math.ceil((b - a + 2 * margin) / this.cell) + 1; this.nz = Math.ceil((e - c + 2 * margin) / this.cell) + 1;
    const N = this.nx * this.nz; this.d = new Float32Array(N); this.h = new Float32Array(N); this.side = new Int8Array(N);
    const f1 = fbm(hashStr(track.def.id), 8, 5), f2 = fbm(hashStr(track.def.id) + 5, 16, 4); const n = track.n;
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell; let bd = 1e18, bi = 0; for (let k = 0; k < n; k += 4) { const q = (track.x[k] - x) ** 2 + (track.z[k] - z) ** 2; if (q < bd) { bd = q; bi = k; } }
      for (let k = -4; k <= 4; k++) { const m = (bi + k + n) % n, q = (track.x[m] - x) ** 2 + (track.z[m] - z) ** 2; if (q < bd) { bd = q; bi = m; } }
      const lat = (x - track.x[bi]) * -track.tz[bi] + (z - track.z[bi]) * track.tx[bi], dist = Math.sqrt(bd) - track.wall[bi]; let w = 0, hh = 0; for (let k = 0; k < n; k += 8) { const q = 1 / (((track.x[k] - x) ** 2 + (track.z[k] - z) ** 2) ** 2 + 1); w += q; hh += track.y[k] * q; }
      const near = track.y[bi] + track.bank[bi] * clamp(lat, -track.wall[bi], track.wall[bi]), k = j * this.nx + i; this.d[k] = dist; this.side[k] = lat > 0 ? 1 : -1;
      const base = lerp(near - 0.75, hh / w - 0.4, smooth(1, 26, dist)), a1 = f1((x + 2000) / 640 % 1, (z + 2000) / 640 % 1), a2 = f2((x + 2000) / 300 % 1, (z + 2000) / 300 % 1); this.h[k] = base + this.relief(dist, a1, a2, lat > 0 ? 1 : -1);
    }
  }
  private relief(d: number, a: number, b: number, side: number) {
    const o = Math.max(0, d); switch (this.biome) {
      case 'desert': return smooth(4, 60, o) * (a - 0.42) * 26 + smooth(3, 14, o) * b * 2.2 + smooth(95, 150, o) * smooth(0.45, 0.6, a) * 38;
      case 'forest': return smooth(3, 70, o) * (a - 0.38) * 34 + smooth(2, 10, o) * b * 1.6 + smooth(80, 190, o) * 26;
      case 'snow': return smooth(3, 40, o) * (a - 0.3) * 24 + smooth(2, 12, o) * b * 2 + smooth(30, 190, o) * (50 + a * 70);
      case 'canyon': { const q = o + (b - 0.5) * 16 + (a - 0.5) * 14; const k0 = smooth(1.5, 7, o); return k0 * (smooth(3, 9, q) * 6.5 + smooth(14, 20, q) * 7.5 + smooth(32, 42, q) * 13 + smooth(70, 90, q) * 20) + b * 2 * k0; }
      case 'arena': return 0; case 'docks': return -0.12; default: return -0.1;
    }
  }
  private at(a: Float32Array, x: number, z: number) { const u = clamp((x - this.x0) / this.cell, 0, this.nx - 1.001), v = clamp((z - this.z0) / this.cell, 0, this.nz - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * this.nx + i; return lerp(lerp(a[k], a[k + 1], f), lerp(a[k + this.nx], a[k + this.nx + 1], f), g); }
  height(x: number, z: number) { return this.at(this.h, x, z); } dist(x: number, z: number) { return this.at(this.d, x, z); }
}

export function makeTerrain(f: Field, look: Look) {
  const g = new THREE.BufferGeometry(), N = f.nx * f.nz, p = new Float32Array(N * 3); for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) { const k = j * f.nx + i; p[k * 3] = f.x0 + i * f.cell; p[k * 3 + 1] = f.h[k]; p[k * 3 + 2] = f.z0 + j * f.cell; }
  const idx: number[] = []; for (let j = 0; j < f.nz - 1; j++) for (let i = 0; i < f.nx - 1; i++) { const a = j * f.nx + i, b = a + 1, c = a + f.nx, d = c + 1; if (Math.max(f.d[a], f.d[b], f.d[c], f.d[d]) < -5) continue; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
  const m = new THREE.MeshStandardNodeMaterial(); const w = positionWorld, flat = T()[look.tex], n0 = texture(flat, w.xz.div(9)), n1 = texture(flat, w.xz.div(37)), mac = texture(T().noise, w.xz.div(170));
  const rx = texture(T().rock, w.zy.div(15)), rz = texture(T().rock, w.xy.div(15)), wx = abs(normalWorld.x), wz = abs(normalWorld.z), rk = mix(rz, rx, wx.div(wx.add(wz).add(0.001)));
  const steep = smoothstep(0.84, 0.66, normalWorld.y.add(rk.b.sub(0.5).mul(0.18)));
  const strata = sin(w.y.mul(1.7).add(mac.r.mul(9))).mul(0.5).add(0.5); let rock: N = mix(color(look.cliff[0]), color(look.cliff[1]), rk.b.mul(0.75).add(strata.mul(0.35)));
  let gr: N = mix(color(look.ground[0]), color(look.ground[1]), n0.b.mul(0.55).add(n1.b.mul(0.35)).add(mac.r.sub(0.5).mul(0.7))); if (f.biome === 'forest') gr = mix(gr, color(0x31451c).mul(n0.b.mul(1.1).add(0.55)), smoothstep(0.4, 0.62, mac.g.add(n1.b.mul(0.2))));
  if (f.biome === 'snow') rock = mix(rock, color(look.ground[1]), smoothstep(0.5, 0.75, normalWorld.y));
  m.colorNode = mix(gr, rock, steep); m.roughnessNode = mix(n0.a, float(0.9), steep).sub(uni.wet.mul(0.35)); m.normalNode = toView(mix(bump(n0.add(n1).mul(0.5), 0.9), normalize(normalWorld.add(vec3(rk.x.sub(0.5), rk.y.sub(0.5), rk.x.sub(0.5)).mul(1.3))), steep)); m.metalness = 0;
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = f.biome === 'canyon' || f.biome === 'snow'; return mesh;
}

export function makeRoad(t: Track, look: Look, quality: number) {
  const ex = 1.4, cols = 15, n = t.n, pos: number[] = [], tl: number[] = [], ex2: number[] = [], idx: number[] = [], nor: number[] = [];
  for (let i = 0; i <= n; i++) { const k = i % n, W = t.wall[k] + ex; for (let c = 0; c < cols; c++) { const lat = lerp(-W, W, c / (cols - 1)); pos.push(t.x[k] - t.tz[k] * lat, t.y[k] + t.bank[k] * lat, t.z[k] + t.tx[k] * lat); tl.push(lat, i * t.ds, t.hw[k], t.wall[k]); ex2.push(t.curv[k], t.line[k]); const a = (k + 1) % n, b = (k + n - 1) % n, sl = (t.y[a] - t.y[b]) / (2 * t.ds); const v = new THREE.Vector3(-t.tx[k] * sl + t.tz[k] * t.bank[k], 1, -t.tz[k] * sl - t.tx[k] * t.bank[k]).normalize(); nor.push(v.x, v.y, v.z); } }
  for (let i = 0; i < n; i++) for (let c = 0; c < cols - 1; c++) { const a = i * cols + c, b = a + 1, d = a + cols, e = d + 1; idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('tl', new THREE.Float32BufferAttribute(tl, 4)); g.setAttribute('ex', new THREE.Float32BufferAttribute(ex2, 2)); g.setIndex(idx);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 }); const q: N = varying(attribute('tl', 'vec4')), e: N = varying(attribute('ex', 'vec2')), lat = q.x, s = q.y, hw = q.z, al = abs(lat), w = positionWorld;
  const a0 = texture(T().asphalt, w.xz.div(6.5)), a1 = texture(T().asphalt, w.xz.div(29)), d0 = texture(look.tex === 'snow' ? T().snow : look.tex === 'concrete' ? T().concrete : T().dirt, w.xz.div(7)), nz = texture(T().noise, w.xz.div(52)), nf = texture(T().noise, w.xz.div(11));
  const rag = look.tex === 'concrete' ? 0.12 : 2.0; const road = smoothstep(hw.add(rag * 0.35), hw.sub(rag * 0.55), al.add(nf.r.sub(0.5).mul(rag * 1.7)));
  let asph: N = mix(color(look.road[0]), color(look.road[1]), a0.b.mul(0.55).add(a1.b.mul(0.45))); const off = lat.sub(e.y); const groove = exp(off.mul(off).div(-7)); asph = asph.mul(groove.mul(nz.r.mul(0.5).add(0.25)).oneMinus());
  // patched repairs
  const patch = step(0.72, texture(T().noise, vec2(floor(lat.div(3.1)).mul(0.137), floor(s.div(9)).mul(0.071))).b).mul(step(al, hw.sub(1))); asph = mix(asph, asph.mul(0.72), patch.mul(0.7));
  if (look.tex === 'snow') asph = mix(asph, color(look.ground[1]).mul(0.92), smoothstep(0.42, 0.72, nz.r.add(nf.r.mul(0.3)).sub(groove.mul(0.4)).add(al.div(hw).mul(0.16))).mul(0.85)); else if (look.tex === 'dirt') asph = mix(asph, color(look.runoff[1]), smoothstep(0.55, 0.85, nz.g.add(nf.r.mul(0.3)).add(al.div(hw).mul(0.2)).sub(groove.mul(0.3))).mul(0.55));
  const wear = smoothstep(0.32, 0.5, nf.r.add(a0.b.mul(0.25))); let paint: N = smoothstep(0.02, -0.02, abs(al.sub(hw.sub(0.75))).sub(0.11)); if (look.tex === 'concrete') paint = max(paint, smoothstep(0.02, -0.02, abs(lat).sub(0.08)).mul(step(fract(s.div(9)), 0.45)));
  asph = mix(asph, color(look.line).mul(0.85), paint.mul(wear).mul(0.8));
  // kerbs on the inside and outside of real corners
  const kz = smoothstep(0.011, 0.014, abs(e.x)), kerb = smoothstep(0.02, -0.02, abs(al.sub(hw.sub(0.05))).sub(0.55)).mul(kz); const kc = mix(color(look.wallAcc), color(0xdedad0), step(0.5, fract(s.div(3.2)))).mul(nf.r.mul(0.5).add(0.6));
  const run = mix(color(look.runoff[0]), color(look.runoff[1]), d0.b.mul(0.8).add(nz.r.sub(0.4).mul(0.6))); let c: N = mix(run, asph, road); c = mix(c, kc, kerb.mul(0.95));
  const sm = s.mod(t.length), chk = mod(floor(lat.div(0.9)).add(floor(sm.div(0.9))), 2), line = step(sm, 3.6).mul(step(al, hw)); c = mix(c, mix(color(0x111111), color(0xd8d8d0), chk).mul(wear.mul(0.4).add(0.6)), line);
  m.colorNode = c;
  // water: broad puddles in the low spots, darkened wet asphalt elsewhere
  const pud = smoothstep(0.5, 0.62, nz.g.add(nf.g.mul(0.18)).sub(a0.b.mul(0.12))).mul(uni.wet).mul(road); const wetA = uni.wet.mul(0.75);
  m.colorNode = c.mul(mix(float(1), float(0.55), max(wetA.mul(0.8), pud)));
  m.roughnessNode = mix(mix(d0.a, a0.a.mul(0.5).add(0.42), road).sub(wetA.mul(0.42)), float(0.04), pud).clamp(0.03, 1);
  const bn = mix(d0, a0.mul(0.7).add(a1.mul(0.3)), road); const rip = mx_noise_float(vec3(w.xz.mul(5), time.mul(6))).mul(uni.wet).mul(0.02); m.normalNode = toView(normalize(normalWorld.add(vec3(bn.x.sub(0.5), 0, bn.y.sub(0.5)).mul(mix(mix(float(1.3), float(.62), road), float(0.04), pud))).add(vec3(rip, 0, rip.negate()))));
  let target: THREE.Object3D | null = null;
  if (look.wet > 0.8 && quality >= 2) { const r: N = reflector({ resolutionScale: quality >= 3 ? 0.5 : 0.35, generateMipmaps: true, bounces: false } as any); target = r.target; target!.rotateX(-Math.PI / 2); target!.position.y = 0.02;
    const br = bn.xy.sub(0.5).mul(mix(float(0.035), float(0.004), pud)).add(rip.mul(0.12)); r.uvNode = r.uvNode.add(br); const V = normalize(cameraPosition.sub(w)), fr = pow(float(1).sub(max(V.y, 0)), 3).mul(0.85).add(0.14); m.emissiveNode = r.level ? (r.level(mix(float(3.6), float(1.2), pud)) as N).rgb.mul(fr).mul(mix(float(0.42), float(0.95), pud)).mul(road.mul(0.7).add(0.3)) : r.rgb.mul(fr).mul(pud); }
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; return { mesh, target };
}

const PROF: Record<string, number[][]> = { // [outward offset, height] from the wall line
  concrete: [[0, 0], [0.1, 0.25], [0.28, 0.42], [0.36, 1.0], [0.6, 1.0], [0.68, 0.42], [0.95, 0]], tyre: [[0, 0], [0.1, 0.25], [0.28, 0.42], [0.36, 1.0], [0.6, 1.0], [0.68, 0.42], [0.95, 0]], led: [[0, 0], [0.02, 0.18], [0.12, 0.22], [0.12, 1.12], [0.05, 1.2], [0.45, 1.24], [0.5, 0]],
  armco: [[0.18, 0.28], [0.0, 0.36], [0.0, 0.46], [0.13, 0.56], [0.0, 0.66], [0.0, 0.76], [0.18, 0.84], [0.22, 0.84], [0.22, 0.28]], snow: [[-0.4, -0.05], [-0.05, 0.42], [0.35, 0.85], [0.95, 1.12], [1.6, 1.05], [2.4, 0.6], [3.4, -0.3]] };
export function makeWalls(t: Track, look: Look) {
  const prof = PROF[look.wall], pos: number[] = [], uvw: number[] = [], idx: number[] = []; const add = (P: (i: number) => { x: number; y: number; z: number; ox: number; oz: number }, count: number, closed: boolean, side: number) => { let len = 0; const cum = [0]; for (let j = 1; j < prof.length; j++) { len += Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]); cum.push(len); } for (let j = 0; j < prof.length - 1; j++) { const base = pos.length / 3; for (let i = 0; i <= count; i++) { const p = P(closed ? i % count : i); for (const q of [j, j + 1]) { const jig = look.wall === 'snow' ? Math.sin(i * 0.7 + q) * 0.12 + Math.sin(i * 0.23 + side) * 0.18 : 0; pos.push(p.x + p.ox * (prof[q][0] + jig), p.y + prof[q][1] * (1 + jig * 0.6), p.z + p.oz * (prof[q][0] + jig)); uvw.push(i * t.ds, prof[q][1], side); } } for (let i = 0; i < count; i++) { const a = base + i * 2; side > 0 ? idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } };
  for (const side of [-1, 1]) add(k => { const lat = side * t.wall[k]; return { x: t.x[k] - t.tz[k] * lat, y: t.y[k] + t.bank[k] * lat, z: t.z[k] + t.tx[k] * lat, ox: -t.tz[k] * side, oz: t.tx[k] * side }; }, t.n, true, side);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('wl', new THREE.Float32BufferAttribute(uvw, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardNodeMaterial({ side: look.wall === 'armco' ? THREE.DoubleSide : THREE.FrontSide }); const q: N = varying(attribute('wl', 'vec3')), s = q.x, h = q.y, w = positionWorld, uv = vec2(s, h.mul(2)); const tx = texture(look.wall === 'armco' ? T().metal : look.wall === 'snow' ? T().snow : T().concrete, uv.div(look.wall === 'snow' ? 9 : 5)), nz = texture(T().noise, vec2(s.div(23), h.div(6)));
  let c: N = color(look.wallCol).mul(tx.b.mul(0.8).add(0.45)); const joint = smoothstep(0.0, 0.03, abs(fract(s.div(4)).sub(0.5)).sub(0.485)).oneMinus(); m.roughness = 0.85;
  if (look.wall === 'concrete' || look.wall === 'tyre') { const band = step(0.55, h).mul(step(h, 0.9)); const alt = step(0.5, fract(s.div(8))); c = mix(c, mix(color(look.wallAcc), color(0xc8c4ba), alt).mul(tx.b.mul(0.6).add(0.5)), band.mul(smoothstep(0.3, 0.55, nz.r.add(tx.b.mul(0.2))))); c = c.mul(joint.oneMinus().mul(0.6).add(0.4)).mul(smoothstep(-0.1, 0.5, h).mul(0.6).add(0.4)); }
  if (look.wall === 'armco') { m.metalness = 0.75; m.roughnessNode = tx.a.mul(0.6).add(0.25); c = mix(c, color(0x5a2e18), smoothstep(0.55, 0.75, nz.r.add(tx.b.mul(0.25))).mul(0.8)); const rf = step(0.96, fract(s.div(8))).mul(step(0.5, h)); m.emissiveNode = color(look.wallAcc).mul(rf).mul(0.4); }
  if (look.wall === 'snow') { m.roughness = 0.65; c = mix(c, color(0x8a93a0), smoothstep(0.35, 0.0, h).mul(0.5)); }
  if (look.wall === 'led') { m.metalness = 0.4; const inP = step(0.27, h).mul(step(h, 1.07)), cell = s.div(22), id = floor(cell), f = fract(cell), rnd = hash(id.add(7)), scroll = fract(f.mul(3).sub(uni.gameTime.mul(rnd.mul(0.5).add(0.25)))); const chev = smoothstep(0.02, 0.0, abs(fract(s.div(2.4).sub(uni.gameTime.mul(1.4)).add(abs(h.sub(0.67)).mul(0.9))).sub(0.5)).sub(0.18)); const bars = step(0.35, fract(scroll.mul(6))).mul(step(0.4, hash(floor(scroll.mul(6)).add(id.mul(13))))).mul(step(0.42, h)).mul(step(h, 0.92)); const pix = step(0.25, fract(s.mul(12))).mul(step(0.25, fract(h.mul(24)))); const hue = mix(uni.accent, mix(color(0x20c8ff), color(0xffb020), step(0.5, rnd)), step(0.45, hash(id.add(3)))); m.emissiveNode = hue.mul(mix(bars, chev, step(0.6, hash(id.add(21))))).mul(inP).mul(pix.mul(0.6).add(0.4)).mul(uni.pulse.mul(1.2).add(1.5)); c = mix(c, color(0x08080a), inP); }
  m.colorNode = c.mul(uni.wet.mul(0.3).oneMinus()); m.normalNode = toView(normalize(normalWorld.add(vec3(tx.x.sub(0.5), tx.y.sub(0.5), tx.x.sub(0.5)).mul(0.5)))); const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; return mesh;
}
/** Material for everything built with Mesher: colour + (paint, rough, metal, emissive) per vertex. */
export function kitMaterial(o: { cut?: boolean; night?: number; windows?: boolean; sway?: number; bob?: boolean } = {}) {
  const m = new THREE.MeshStandardNodeMaterial(); const a: N = varying(attribute('mat', 'vec4')), col: N = attribute('color', 'vec3'), w = positionWorld, nw = normalWorld; const uv = mix(mix(w.xy, w.zy, step(0.6, abs(nw.x))), w.xz, step(0.6, abs(nw.y))).div(4), tx = texture(T().metal, uv), nz = texture(T().noise, uv.mul(0.31));
  let c: N = col.mul(tx.b.mul(-0.28).add(1.08)).mul(nz.r.mul(0.5).add(0.72)); const rust = smoothstep(0.62, 0.8, nz.r.add(tx.b.mul(0.22))).mul(a.x); c = mix(c, color(0x4a2210), rust.mul(0.85)); let em: N = col.mul(a.w).mul(3);
  if (o.windows) { const gx = mix(w.x, w.z, step(0.6, abs(nw.x))), cu = vec2(gx.div(1.7), w.y.div(2.9)), id = floor(cu), f = fract(cu), pane = step(0.16, f.x).mul(step(f.x, 0.84)).mul(step(0.24, f.y)).mul(step(f.y, 0.8)).mul(step(abs(nw.y), 0.3)).mul(step(0.5, a.x)); const r = hash(id.x.mul(37).add(id.y.mul(113)).add(floor(w.x.add(w.z).div(47)).mul(17)).add(900)); const lit = step(o.night ? 0.62 : 0.93, r); const wc = mix(color(0xffc878), color(0x9fc8ff), step(0.88, r)); em = em.add(wc.mul(pane).mul(lit).mul(o.night ? r.sub(0.6).mul(1.5).add(0.12) : 0.25)); c = mix(c, color(0x0c1016), pane); m.roughnessNode = mix(a.y, float(0.12), pane); m.metalnessNode = mix(a.z, float(0.3), pane); }
  else { m.roughnessNode = mix(a.y.add(tx.a.sub(0.5).mul(0.35)), float(0.92), rust).sub(uni.wet.mul(0.25)).clamp(0.08, 1); m.metalnessNode = a.z.mul(rust.oneMinus()); }
  m.colorNode = c; m.emissiveNode = em; if (o.cut !== false) m.opacityNode = occlusionCut();
  if (o.sway) { const p: N = positionLocal; m.positionNode = p.add(vec3(sin(time.mul(1.3).add(hash(instanceIndex).mul(9)).add(p.y.mul(0.3))), 0, cos(time.mul(1.1).add(hash(instanceIndex).mul(17)))).mul(p.y.mul(p.y).mul(0.0016 * o.sway))); }
  if (o.bob) { const p: N = positionLocal, r = hash(instanceIndex); m.positionNode = p.add(vec3(0, abs(sin(time.mul(r.mul(3).add(5)).add(r.mul(40)))).mul(uni.pulse.mul(0.5).add(0.08)), 0)); m.colorNode = mix(color(0x6a3a2a), mix(color(0x2a4a7a), color(0x9a8a70), step(0.6, r)), step(0.3, hash(instanceIndex.add(99)))).mul(col); }
  return m;
}
export function makeWater(level: number, look: Look, x: number, z: number, size: number) { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0.2, color: 0x0c2028 }); const w = positionWorld, a = texture(T().noise, w.xz.div(24).add(time.mul(0.018))), b = texture(T().noise, w.xz.div(9).sub(time.mul(0.03))); m.normalNode = toView(normalize(vec3(a.r.sub(0.5).add(b.g.sub(0.5)).mul(0.5), 1, a.g.sub(0.5).add(b.r.sub(0.5)).mul(0.5)))); const g = new THREE.PlaneGeometry(size, size); g.rotateX(-Math.PI / 2); const me = new THREE.Mesh(g, m); me.position.set(x, level, z); return me; }
