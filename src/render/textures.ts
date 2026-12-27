import * as THREE from 'three/webgpu';
import { mulberry, clamp, lerp, smooth } from '../sim/math';

/** Tileable value noise + fbm, baked to textures at load. */
function lattice(seed: number, n: number) { const r = mulberry(seed), a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); return a; }
export function tileNoise(seed: number, period: number) {
  const n = period, L = lattice(seed, n);
  return (u: number, v: number) => { const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const g = (a: number, b: number) => L[((b % n) + n) % n * n + ((a % n) + n) % n]; return lerp(lerp(g(xi, yi), g(xi + 1, yi), fx), lerp(g(xi, yi + 1), g(xi + 1, yi + 1), fx), fy); };
}
export function fbm(seed: number, period: number, oct: number, gain = 0.5) { const f = Array.from({ length: oct }, (_, i) => tileNoise(seed + i * 101, period << i)); let norm = 0, a = 1; for (let i = 0; i < oct; i++) { norm += a; a *= gain; } return (u: number, v: number) => { let s = 0, g = 1; for (const q of f) { s += q(u, v) * g; g *= gain; } return s / norm; }; }
/** Tileable cellular noise: returns [F1, F2] in cell units */
export function cells(seed: number, n: number) { const r = mulberry(seed), px = new Float32Array(n * n), py = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { px[i] = r(); py[i] = r(); } return (u: number, v: number): [number, number] => { const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let a = 9, b = 9; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = xi + i, cy = yi + j, k = ((cy % n) + n) % n * n + ((cx % n) + n) % n; const d = Math.hypot(cx + px[k] - x, cy + py[k] - y); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return [a, b]; }; }

function mk(data: Uint8Array, size: number, srgb = false) {
  const t = new THREE.DataTexture(data as any, size, size, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
/** Pack: RG = normal xy, B = height/albedo variation, A = roughness variation. One fetch per surface. */
export function surface(size: number, h: (u: number, v: number) => number, strength: number, alb: (u: number, v: number, h: number) => number, rough: (u: number, v: number, h: number) => number) {
  const H = new Float32Array(size * size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = h(x / size, y / size);
  const d = new Uint8Array(size * size * 4), m = size - 1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x, dx = (H[y * size + ((x + 1) & m)] - H[y * size + ((x - 1) & m)]) * strength, dy = (H[((y + 1) & m) * size + x] - H[((y - 1) & m) * size + x]) * strength, l = Math.hypot(dx, dy, 1), u = x / size, v = y / size; d[i * 4] = (-dx / l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i * 4 + 2] = clamp(alb(u, v, H[i]), 0, 1) * 255; d[i * 4 + 3] = clamp(rough(u, v, H[i]), 0, 1) * 255; }
  return mk(d, size);
}
export interface TexSet { asphalt: THREE.Texture; dirt: THREE.Texture; rock: THREE.Texture; metal: THREE.Texture; concrete: THREE.Texture; noise: THREE.Texture; smoke: THREE.Texture; fire: THREE.Texture; snow: THREE.Texture }
let cache: TexSet | null = null;
export function textures(): TexSet {
  if (cache) return cache; const S = 512;
  const fine = fbm(1, 64, 3, 0.6), broad = fbm(2, 4, 4), mid = fbm(3, 16, 4), stone = cells(4, 72), crackC = cells(9, 5), warp = fbm(12, 8, 3);
  const crack = (u: number, v: number) => { const w = (warp(u, v) - 0.5) * 0.09; const [a, b] = crackC(u + w, v - w); return 1 - smooth(0.0, 0.028, b - a); };
  const asphalt = surface(S, (u, v) => (1 - stone(u, v)[0]) * 0.55 + fine(u, v) * 0.45 - crack(u, v) * smooth(0.5, 0.62, broad(u, v)) * 0.8, 1.7, (u, v, h) => 0.42 + (h - 0.6) * 0.45 + (broad(u, v) - 0.5) * 0.5 - crack(u, v) * smooth(0.5, 0.62, broad(u, v)) * 0.3, (u, v, h) => 0.62 + (broad(u, v) - 0.5) * 0.5 + (h - 0.6) * 0.3);
  const peb = cells(21, 40), peb2 = cells(22, 14);
  const dirt = surface(S, (u, v) => mid(u, v) * 0.8 + smooth(0.42, 0.1, peb(u, v)[0]) * 0.3 + smooth(0.3, 0.05, peb2(u, v)[0]) * 0.35 + fine(u, v) * 0.25, 2.6, (u, v, h) => 0.18 + h * 0.5 + (broad(u, v) - 0.5) * 0.4, (u, v) => 0.8 + (mid(u, v) - 0.5) * 0.3);
  const rc = cells(31, 7), rf = fbm(32, 6, 6, 0.55);
  const rock = surface(S, (u, v) => { const [a, b] = rc(u + (mid(u, v) - 0.5) * 0.12, v + (warp(u, v) - 0.5) * 0.12); return rf(u, v) * 1.3 + smooth(0, 0.25, b - a) * 0.35; }, 5, (u, v, h) => h * 0.6 + (fine(u, v) - 0.5) * 0.2, () => 0.85);
  const scr = tileNoise(41, 256), scr2 = tileNoise(42, 128);
  const metal = surface(S, (u, v) => mid(u, v) * 0.3 + scr(u, 0.3 + v * 0.02) * 0.05 + (scr2(u * 0.05, v) > 0.93 ? 0.15 : 0), 1.2, (u, v) => clamp((broad(u, v) * 0.6 + mid(u, v) * 0.55 - 0.42) * 2.6, 0, 1), (u, v) => 0.35 + mid(u, v) * 0.5);
  const concrete = surface(S, (u, v) => fine(u, v) * 0.35 + mid(u, v) * 0.35 - crack(u, v) * 0.35, 1.6, (u, v) => 0.35 + broad(u, v) * 0.5 + (mid(u, v) - 0.5) * 0.3 - crack(u, v) * 0.18, (u, v) => 0.72 + (mid(u, v) - 0.5) * 0.3);
  const snow = surface(S, (u, v) => broad(u, v) * 1.4 + mid(u, v) * 0.5 + fine(u, v) * 0.12, 1.8, (u, v) => 0.5 + (broad(u, v) - 0.5) * 0.7, (u, v) => 0.55 + fine(u, v) * 0.4);
  const n1 = fbm(51, 8, 5), n2 = fbm(52, 4, 4), n3 = fbm(53, 32, 3), wc = cells(54, 12); const nd = new Uint8Array(256 * 256 * 4);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const u = x / 256, v = y / 256, i = (y * 256 + x) * 4; nd[i] = n1(u, v) * 255; nd[i + 1] = n2(u, v) * 255; nd[i + 2] = n3(u, v) * 255; nd[i + 3] = clamp(wc(u, v)[0], 0, 1) * 255; }
  cache = { asphalt, dirt, rock, metal, concrete, snow, noise: mk(nd, 256), smoke: puffs(false), fire: puffs(true) }; return cache;
}
/** 4×4 flipbook of evolving puffs. RG = fake normal, B = density, A = heat */
function puffs(fire: boolean) {
  const C = 128, N = 4, S = C * N, d = new Uint8Array(S * S * 4);
  for (let k = 0; k < 16; k++) {
    const r = mulberry(900 + (fire ? 0 : 50)), t = k / 15, f1 = fbm(fire ? 71 : 61, 5, 5, 0.55), f2 = fbm(72, 9, 4);
    const blobs = Array.from({ length: 9 }, () => { const a = r() * 6.28, q = Math.sqrt(r()) * 0.24; return [0.5 + Math.cos(a) * q * (0.7 + t * 0.6), 0.5 + Math.sin(a) * q * (0.7 + t * 0.6), 0.13 + r() * 0.12]; });
    const H = new Float32Array(C * C);
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) { const u = x / C, v = y / C, w = (f1(u * 0.7 + t * 0.12, v * 0.7 - t * 0.2) - 0.5) * 0.34, w2 = (f2(u * 0.7 - t * 0.15, v * 0.7) - 0.5) * 0.2; let h = 0; for (const b of blobs) { const q = Math.hypot(u + w - b[0], v + w2 - b[1]) / b[2]; h += Math.exp(-q * q * 1.6); } h = 1 - Math.exp(-h * 1.5); const edge = smooth(0.5, 0.33, Math.hypot(u - 0.5, v - 0.5)); h *= edge; h -= t * (0.18 + f1(u * 0.9, v * 0.9 + t * 0.2) * 0.75) * (fire ? 0.9 : 0.55); H[y * C + x] = clamp(h * 1.25, 0, 1); }
    const ox = (k % N) * C, oy = (N - 1 - (k >> 2)) * C;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) { const g = (a: number, b: number) => H[clamp(b, 0, C - 1) * C + clamp(a, 0, C - 1)], h = g(x, y), i = ((oy + y) * S + ox + x) * 4; d[i] = clamp(0.5 + (g(x - 2, y) - g(x + 2, y)) * 1.6, 0, 1) * 255; d[i + 1] = clamp(0.5 + (g(x, y - 2) - g(x, y + 2)) * 1.6, 0, 1) * 255; d[i + 2] = smooth(0.02, 0.5, h) * 255; d[i + 3] = clamp(h * h * 1.5 * (1 - t * 0.6), 0, 1) * 255; }
  }
  const tx = mk(d, S); tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping; return tx;
}
