// Fixed-frame harness used by tools/shot.mjs. Never part of the shipped game.
import { Engine } from './render/engine';
import { RaceView } from './render/view';
import { World, DT, type Entrant } from './sim/world';
import { Track } from './sim/track';
import { trackById } from './sim/tracks';
import { STOCK, CARS } from './sim/data';
const Q = new URLSearchParams(location.search), cv = document.querySelector("canvas") as HTMLCanvasElement;
export async function dev() {
  const eng = new Engine(cv); await eng.init(+(Q.get('q') ?? 2) as any, Q.has('gl')); eng.auto = false; if (Q.has('garage')) { const { GarageView } = await import('./render/garage'); const g = new GarageView(eng); const id = CARS[+(Q.get('garage') ?? 0)].id; g.shift = 0; const n = +(Q.get('up') ?? 0); g.show({ ...STOCK(id), paint: +(Q.get('p') ?? Q.get('garage') ?? 0), armour: n, engine: n, tyres: n, spikes: n > 0, special: (['none', 'hornet', 'blackout', 'gaff'] as const)[n % 4], rear: (['none', 'mines', 'slick', 'afterburn'] as const)[n % 4], gun: (['stitcher', 'boomstick', 'buzzsaw', 'needle'] as const)[n % 4], gunLv: 2 }, +(Q.get('d') ?? 0)); (window as any).G = { v: g, adv: (s: number) => { for (let i = 0; i < 60; i++) g.update(1 / 60); g.rot = s; g.update(1 / 60); g.render(); } }; (window as any).ready = true; return; }
  const def = trackById(Q.get('t') ?? 'rust-basin');
  const ents: Entrant[] = CARS.slice(0, 6).map((c, i) => ({ id: c.id, name: c.name, loadout: { ...STOCK(CARS[(i + +(Q.get('c') ?? 0)) % 7].id), paint: i, gun: (['stitcher', 'boomstick', 'buzzsaw', 'needle'] as const)[i % 4], special: (['hornet', 'gaff', 'gaff', 'none'] as const)[i % 4], rear: (['mines', 'slick', 'afterburn', 'none'] as const)[i % 4], armour: i % 5, engine: i % 5, spikes: i % 2 === 0 }, ai: { skill: .4 + i * .1, aggression: .6, caution: .5, dirty: .6 } }));
  const w = new World({ track: new Track(def), laps: 3, mode: 'race', entrants: ents, seed: 5, wet: { city: 1, docks: .25, foundry: .2 }[def.biome as string] ?? 0 }); const v = new RaceView(eng, w, +(Q.get('me') ?? 5)); v.mode = (Q.get('cam') ?? 'high') as any;
  (window as any).G = { w, v, eng, adv: (s: number) => { for (let i = 0; i < s * 60; i++) { w.step(); w.step(); for (const e of w.events) v.event(e); w.events.length = 0; v.update(1 / 60, 1); } v.render(); } };
  let last = performance.now(), acc = 0, fr = 0; const loop = () => { const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now; if (!Q.has('hold')) { acc += v.hitstop > 0 ? dt * .08 : dt; while (acc > DT) { w.step(); acc -= DT; } for (const e of w.events) v.event(e); w.events.length = 0; v.update(dt, acc / DT); v.render(); } (window as any).frames = ++fr; requestAnimationFrame(loop); }; loop(); (window as any).ready = true;
}
