import { TRACKS } from '../src/sim/tracks'; import { Track } from '../src/sim/track'; import { World, DT, type Entrant } from '../src/sim/world'; import { STOCK, CARS } from '../src/sim/data'; import { AIDriver } from '../src/sim/ai';
const f = (x: number, n = 1) => x.toFixed(n);
// --- handling on an open pad: fake a giant straight track by ignoring walls
const ONLY=process.argv[3]?.split(',');
if(!ONLY){
const pad = new Track({ id: 'pad', name: 'pad', blurb: '', biome: 'docks', runoff: 400, laps: 9, tier: 0, pts: [[0, 0, 0, 400], [0, 3000, 0, 400], [3000, 3000, 0, 400], [3000, 0, 0, 400]] });
console.log('car          0-90%   top   turnR@30 maxslip | drift: exit speed%, angle°, 90°turn time grip/drift');
for (const c of CARS) {
  const mk = () => { const w = new World({ track: pad, laps: 9, mode: 'race', entrants: [{ id: 'p', name: 'p', loadout: STOCK(c.id) }], seed: 1 }); w.track.pickups = []; w.track.props = []; w.started = true; return w; };
  let w = mk(), p = w.cars[0]; p.in.gas = 1; let t90 = 0; for (let i = 0; i < 120 * 14; i++) { w.step(); if (!t90 && p.vf > p.top * .9) t90 = i * DT; } const top = p.vf;
  const turn = (hand: boolean, v0: number) => { w = mk(); p = w.cars[0]; p.h = 0; p.vz = v0; p.vf = v0; p.in.gas = 1; p.in.steer = 1; let t = 0, max = 0, h0 = Math.atan2(p.vx, p.vz); while (t < 6) { p.in.hand = hand && t < .35; w.step(); t += DT; max = Math.max(max, Math.abs(p.slip)); if (Math.abs(Math.atan2(p.vx, p.vz) - h0) > Math.PI / 2) break; } return { t, v: p.speed / v0, max: max * 57.3, d: Math.hypot(p.x, p.z) }; };
  const g = turn(false, 30), d = turn(true, 30); console.log(c.name.padEnd(12), f(t90, 2).padStart(5), f(top).padStart(6), f(30 / (c.turn), 0), f(g.max).padStart(6), '|', f(d.v * 100, 0), f(d.max, 0), f(g.t, 2), f(d.t, 2));
}
}

const N = +(process.argv[2] ?? 0); const rows: any[] = []; const stk=new Map<string,number>();
for (const def of TRACKS.filter(t=>!ONLY||ONLY.includes(t.id))) for (const rev of [false, true]) {
  let fin = 0, tot = 0, wrecks = 0, lt = 0, ln = 0, wall = 0, stuck = 0, spread = 0, corr = 0, lead = 0, maxT = 0; const t0 = performance.now(); let steps = 0, resets = 0; const kinds: Record<string, number> = {};
  for (let k = 0; k < N; k++) {
    const tier = Math.min(5, def.tier + 1); const ents: Entrant[] = [0, 1, 2, 3, 4, 5].map(i => ({ id: 'a' + i, name: 'a' + i, loadout: { ...STOCK(CARS[tier].id), special: (['hornet', 'none', 'gaff', 'blackout', 'none', 'hornet'] as const)[i], rear: (['mines', 'slick', 'none', 'afterburn', 'mines', 'none'] as const)[i], gun: (['stitcher', 'boomstick', 'stitcher', 'buzzsaw', 'needle', 'stitcher'] as const)[(i + k) % 6] }, ai: { skill: .3 + i * .13, aggression: .3 + ((i * 3 + k) % 6) * .12, caution: .5, dirty: .5 } }));
    const w = new World({ track: new Track(def, rev), laps: 3, mode: 'race', entrants: ents, seed: k * 13 + 1 }); let pl = -1;
    while (!w.over && w.time < 300) { w.step(); steps++; for (const e of w.events) { if (e.t === 'wreck') wrecks++; if (e.t === 'hit') kinds[e.kind] = (kinds[e.kind] ?? 0) + e.dmg; if (e.t === 'respawn') resets++; } w.events.length = 0; for (const c of w.cars) { (c as any).q = c.alive && !c.finished && w.started && c.speed < 3 ? ((c as any).q ?? 0) + DT : 0; if (Math.abs((c as any).q - 4) < DT / 2) { const k = `${def.id}${rev ? 'R' : ''} s=${(c.proj.s / w.track.length).toFixed(2)} lat=${c.proj.lat.toFixed(0)} tgt=${c.ai!.targetLat.toFixed(0)} dh=${(Math.atan2(w.track.tx[c.proj.i],w.track.tz[c.proj.i])-c.h).toFixed(1)} vf=${c.vf.toFixed(1)} g=${c.in.gas.toFixed(1)} b=${c.in.brake.toFixed(1)} isl=${!!w.track.island(c.proj.s)}`; stk.set(k, 1); } } const l = w.order[0].i; if (l !== pl) { lead++; pl = l; } }
    for (const c of w.cars) { tot++; if (c.finished) fin++; if (isFinite(c.bestLap)) { lt += c.bestLap; ln++; } wall += c.wallHits; if (!c.finished) stuck++; maxT = Math.max(maxT, c.finishTime); corr += (7 - c.place - (c.i + 1)) ** 2; }
    spread += w.order[5].finishTime - w.order[0].finishTime;
  }
  rows.push({ track: def.id + (rev ? ' (R)' : ''), finished: fin + '/' + tot, bestLap: f(lt / ln), race: f(maxT), wrecks: f(wrecks / N), wallHits: f(wall / N), spread: f(spread / N), leadChg: f(lead / N), rankErr: f(corr / tot, 2), dmg: Object.entries(kinds).map(([k,v])=>k.slice(0,4)+f(v/N,0)).join(' '), resets: f((resets-wrecks)/N), us: f((performance.now() - t0) * 1000 / steps, 0) });
}
if(rows.length)for (const r of N ? rows : []) console.log(Object.values(r).map(String).map((v,i)=>v.padEnd(i==9?62:i?9:20)).join(''));
if (process.argv[4]) for (const k of [...stk.keys()].slice(0, 8)) console.log('  STUCK', k);
