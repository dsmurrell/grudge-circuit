import * as THREE from 'three/webgpu';
import { DynamicLighting } from 'three/addons/lighting/DynamicLighting.js';
export type Quality = 0 | 1 | 2 | 3; // low, medium, high, ultra
export class Engine {
  renderer!: THREE.WebGPURenderer; private _q: Quality = 2; scale = 1; backend = ''; private avg = 0; private hold = 0; auto = true;
  get quality() { return this._q; } set quality(q: Quality) { if (q === this._q) return; this._q = q; if (this.renderer) { this.renderer.shadowMap.enabled = q >= 1; this.resize(); } }
  constructor(public canvas: HTMLCanvasElement) {}
  async init(q: Quality, forceGL = false) {
    this._q = q; const mk = async (gl: boolean) => { const r = new THREE.WebGPURenderer({ canvas: this.canvas, antialias: q >= 1, forceWebGL: gl, powerPreference: 'high-performance' }); await r.init(); return r; };
    try { this.renderer = await mk(forceGL); } catch (e) { if (forceGL) throw e; console.warn('WebGPU start-up failed, using WebGL2', e); const c = this.canvas.cloneNode() as HTMLCanvasElement; this.canvas.replaceWith(c); this.canvas = c; this.renderer = await mk(true); }
    const r = this.renderer; this.backend = (r.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL2'; r.lighting = new DynamicLighting({ maxPointLights: 20, maxSpotLights: 6, maxDirectionalLights: 2, maxHemisphereLights: 2 }) as any;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = q >= 1; r.shadowMap.type = THREE.PCFShadowMap; this.resize(); addEventListener('resize', () => this.resize());
  }
  get maxPR() { return Math.min(devicePixelRatio, [1, 1.25, 1.6, 2][this.quality]); }
  resize() { this.renderer.setPixelRatio(this.maxPR * this.scale); this.renderer.setSize(innerWidth, innerHeight, false); }
  /** Trim resolution when frames run long, restore it when there is headroom. */
  adapt(dt: number, target = 60) { if (!this.auto || dt > .25) return; this.avg = this.avg ? this.avg * .97 + dt * .03 : dt; this.hold -= dt; if (this.hold > 0) return; if (this.avg > 1.2 / target && this.scale > .55) { this.scale = Math.max(.55, this.scale - .1); this.hold = 1.6; this.resize(); } else if (this.avg < 1.026 / target && this.scale < 1) { this.scale = Math.min(1, this.scale + .05); this.hold = 5; this.resize(); } }
}
