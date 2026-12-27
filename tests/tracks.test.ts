import { describe, it, expect } from 'vitest';
import { TRACKS } from '../src/sim/tracks';
import { Track } from '../src/sim/track';
describe.each(TRACKS)('$id', def => {
  for (const rev of [false, true]) it(`has valid geometry${rev ? ' reversed' : ''}`, () => {
    const t = new Track(def, rev);
    expect(t.length).toBeGreaterThan(850); expect(t.length).toBeLessThan(2200);
    let minR = Infinity, minGap = Infinity, at = 0;
    for (let i = 0; i < t.n; i++) { const r = 1 / Math.max(Math.abs(t.curv[i]), 1e-5) - t.wall[i]; if (r < minR) { minR = r; at = i / t.n; } }
    for (let i = 0; i < t.n; i += 3) for (let j = i + 40; j < t.n; j += 3) { if (t.n - j + i < 40) continue; minGap = Math.min(minGap, Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]) - t.wall[i] - t.wall[j]); }
    expect(minR, `tightest inside-wall radius at ${at.toFixed(2)}`).toBeGreaterThan(5);
    expect(minGap, 'gap between separate parts of the track').toBeGreaterThan(8);
    const p = { i: 0, f: 0, s: 0, lat: 0, y: 0 };
    for (let s = 5; s < t.length; s += 37) for (const lat of [-8, 0, 7]) { const w = t.point(s, lat); t.project(w.x, w.z, t.idx(s), p); expect(Math.abs(p.lat - lat)).toBeLessThan(0.25); expect(Math.abs(p.s - s)).toBeLessThan(0.6); }
  });
});
