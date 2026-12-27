import * as THREE from 'three/webgpu';
/** Small mesh builder. Every vertex carries a colour and a material code so one draw call can hold a whole object.
 *  mat = (paint mask, roughness, metalness, emissive channel) */
export type Mat = [number, number, number, number];
export class Mesher {
  p: number[] = []; n: number[] = []; c: number[] = []; m: number[] = []; idx: number[] = []; col = [1, 1, 1]; mat: Mat = [0, 0.7, 0, 0]; xf = new THREE.Matrix4(); private nm = new THREE.Matrix3(); private v = new THREE.Vector3();
  set(col: number, mat: Mat) { const c = new THREE.Color(col); this.col = [c.r, c.g, c.b]; this.mat = mat; return this; }
  at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) { this.xf.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)); return this; }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number) { const v = this.v.set(x, y, z).applyMatrix4(this.xf); this.p.push(v.x, v.y, v.z); this.nm.getNormalMatrix(this.xf); v.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(...this.col); this.m.push(...this.mat); return this.p.length / 3 - 1; }
  tri(a: number[], b: number[], c: number[]) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const i = [a, b, c].map(q => this.vert(q[0], q[1], q[2], n[0], n[1], n[2])); this.idx.push(i[0], i[1], i[2]); }
  quad(a: number[], b: number[], c: number[], d: number[]) { const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2]; const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const i = [a, b, c, d].map(q => this.vert(q[0], q[1], q[2], n[0], n[1], n[2])); this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); }
  /** Box centred on x,y,z with a small chamfer for highlights; tx/tz taper the top. */
  box(w: number, h: number, d: number, x = 0, y = 0, z = 0, b = 0.03, tx = 1, tz = 1, sh = 0) {
    const X = w / 2, Y = h / 2, Z = d / 2; b = Math.min(b, X * 0.45, Y * 0.45, Z * 0.45); const P = (sx: number, sy: number, sz: number, ax: number) => { const q = sy > 0 ? [tx, tz, sh] : [1, 1, 0]; const ix = ax === 0 ? 0 : b, iy = ax === 1 ? 0 : b, iz = ax === 2 ? 0 : b; return [x + sx * (X - ix) * q[0], y + sy * (Y - iy), z + sz * (Z - iz) * q[1] + q[2]]; };
    for (const s of [-1, 1]) { const o = (a: number[], b1: number[], c: number[], e: number[]) => s > 0 ? this.quad(a, b1, c, e) : this.quad(e, c, b1, a); o(P(s, -1, -1, 0), P(s, 1, -1, 0), P(s, 1, 1, 0), P(s, -1, 1, 0)); o(P(-1, s, -1, 1), P(-1, s, 1, 1), P(1, s, 1, 1), P(1, s, -1, 1)); o(P(-1, -1, s, 2), P(1, -1, s, 2), P(1, 1, s, 2), P(-1, 1, s, 2)); }
    if (b > 0.004) for (const s of [-1, 1]) for (const t of [-1, 1]) { const fl = s * t > 0; const o = (a: number[], b1: number[], c: number[], e: number[]) => fl ? this.quad(a, b1, c, e) : this.quad(e, c, b1, a); o(P(s, t, -1, 0), P(s, t, -1, 1), P(s, t, 1, 1), P(s, t, 1, 0)); o(P(-1, s, t, 1), P(-1, s, t, 2), P(1, s, t, 2), P(1, s, t, 1)); o(P(s, -1, t, 2), P(s, -1, t, 0), P(s, 1, t, 0), P(s, 1, t, 2)); }
    if (b > 0.004) for (const a of [-1, 1]) for (const c of [-1, 1]) for (const e of [-1, 1]) { const q = [P(a, c, e, 0), P(a, c, e, 1), P(a, c, e, 2)]; a * c * e > 0 ? this.tri(q[0], q[1], q[2]) : this.tri(q[2], q[1], q[0]); }
    return this;
  }
  /** Cylinder/cone from a to b */
  tube(a: number[], b: number[], r0: number, r1 = r0, seg = 10, cap = true) {
    const A = new THREE.Vector3(...a as [number, number, number]), B = new THREE.Vector3(...b as [number, number, number]), d = B.clone().sub(A).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u); const base = this.p.length / 3;
    for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nx = u.x * c + v.x * s, ny = u.y * c + v.y * s, nz = u.z * c + v.z * s; this.vert(A.x + nx * r0, A.y + ny * r0, A.z + nz * r0, nx, ny, nz); this.vert(B.x + nx * r1, B.y + ny * r1, B.z + nz * r1, nx, ny, nz); }
    for (let i = 0; i < seg; i++) { const k = base + i * 2; this.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    if (cap) for (const [P, r, s] of [[A, r0, -1], [B, r1, 1]] as [THREE.Vector3, number, number][]) { if (r < 0.002) continue; const k = this.vert(P.x, P.y, P.z, d.x * s, d.y * s, d.z * s); for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, c = Math.cos(t) * r, q = Math.sin(t) * r; this.vert(P.x + u.x * c + v.x * q, P.y + u.y * c + v.y * q, P.z + u.z * c + v.z * q, d.x * s, d.y * s, d.z * s); } for (let i = 0; i < seg; i++) s > 0 ? this.idx.push(k, k + 1 + i, k + 2 + i) : this.idx.push(k, k + 2 + i, k + 1 + i); }
    return this;
  }
  path(pts: number[][], r: number, seg = 8) { for (let i = 0; i < pts.length - 1; i++) this.tube(pts[i], pts[i + 1], r, r, seg); return this; }
  /** Skin a grid of rows; normals from geometry with creases where the angle is sharp. */
  grid(rows: number[][][], flip = false) { for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < rows[i].length - 1; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j]; flip ? this.quad(d, c, b, a) : this.quad(a, b, c, d); } return this; }
  /** Blob rock */
  rock(r: number, rnd: () => number, sy = 0.7, det = 2) { const g = new THREE.IcosahedronGeometry(r, det), P = g.attributes.position; const k = [rnd() * 9, rnd() * 9, rnd() * 9]; for (let i = 0; i < P.count; i += 3) { const v = [0, 1, 2].map(q => { const x = P.getX(i + q), y = P.getY(i + q), z = P.getZ(i + q); const f = 1 + 0.22 * Math.sin(x / r * 2.3 + k[0]) * Math.cos(y / r * 2.9 + k[1]) + 0.16 * Math.sin(z / r * 4.1 + k[2] + x / r * 3); return [x * f, y * f * sy, z * f]; }); this.tri(v[0], v[1], v[2]); } return this; }
  build(smoothAngle = 0) {
    const g = new THREE.BufferGeometry(); if (smoothAngle > 0) this.smooth(smoothAngle);
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('mat', new THREE.Float32BufferAttribute(this.m, 4)); g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
  private smooth(maxAngle: number) { const map = new Map<string, number[]>(), n = this.p.length / 3, cos = Math.cos(maxAngle); for (let i = 0; i < n; i++) { const k = `${Math.round(this.p[i * 3] * 500)},${Math.round(this.p[i * 3 + 1] * 500)},${Math.round(this.p[i * 3 + 2] * 500)}`; const l = map.get(k); l ? l.push(i) : map.set(k, [i]); } const o = this.n.slice(); for (const l of map.values()) for (const i of l) { let x = 0, y = 0, z = 0; for (const j of l) if (o[i * 3] * o[j * 3] + o[i * 3 + 1] * o[j * 3 + 1] + o[i * 3 + 2] * o[j * 3 + 2] > cos) { x += o[j * 3]; y += o[j * 3 + 1]; z += o[j * 3 + 2]; } const q = Math.hypot(x, y, z) || 1; this.n[i * 3] = x / q; this.n[i * 3 + 1] = y / q; this.n[i * 3 + 2] = z / q; } }
}
