import { CARS, GUNS, REARS, SPECIALS } from './data'; import { TRACKS } from './tracks'; import type { Mode } from './world';
/** What outlives a season. Everything here is open: the player sees each rule before choosing it. */
export type TwistId = 'none' | 'rain' | 'reverse' | 'armed' | 'light' | 'war' | 'scrap' | 'temper' | 'sprint';
export interface Twist { id: TwistId; name: string; text: string }
export const TWISTS: Twist[] = [
  { id: 'none', name: 'By the book', text: 'No surprises.' }, { id: 'rain', name: 'Wet season', text: 'It rains on every track, every night.' }, { id: 'reverse', name: 'Wrong way round', text: 'Every track that can run backwards does.' }, { id: 'armed', name: 'Open carry', text: 'Every rival turns up with a special and something nasty in the boot.' },
  { id: 'light', name: 'Featherweight', text: 'Nothing heavier than a Widowmaker is allowed.' }, { id: 'war', name: 'Open warfare', text: 'Two races in three are bounty hunts or last one rolling.' }, { id: 'scrap', name: 'Parts shortage', text: 'Repairs cost double. Purses are a third bigger.' }, { id: 'temper', name: 'Short fuses', text: 'Grudges build twice as fast, and settling one pays double.' }, { id: 'sprint', name: 'Short season', text: 'Races are a lap shorter and points are worth half as much again.' },
];
export const twistById = (id: string) => TWISTS.find(t => t.id === id) ?? TWISTS[0];
/** The last car index allowed in a featherweight season. */
export const LIGHT = 3;
export interface Perk { id: string; name: string; text: string; max: number }
export const PERKS: Perk[] = [
  { id: 'nest', name: 'Nest egg', text: '$1,500 more at the start of each season', max: 3 }, { id: 'mates', name: 'Mates\' rates', text: 'Repairs cost 12% less', max: 3 }, { id: 'pockets', name: 'Deep pockets', text: '8% more ammunition in every gun', max: 3 }, { id: 'nerve', name: 'Cold start', text: 'Begin each race with 12% more nitro', max: 3 }, { id: 'crowd', name: 'Crowd favourite', text: 'Showing off pays 20% more', max: 3 }, { id: 'heir', name: 'Heirloom', text: 'Keep the gun you finish a season with', max: 1 },
];
export interface Title { season: number; twist: TwistId; heat: number; races: number; beat: string }
export interface Legacy { season: number; twist: TwistId; heat: number; marks: number; perks: Record<string, number>; titles: Title[]; feats: Record<string, number>; done: Record<string, number>; since: number; /** title fights lost this season */ knocks: number }
export const newLegacy = (): Legacy => ({ season: 1, twist: 'none', heat: 0, marks: 0, perks: {}, titles: [], feats: {}, done: {}, since: 0, knocks: 0 });
export const perk = (l: Legacy, id: string) => l.perks[id] ?? 0;
/** Turning the heat up is always the player's choice, and always pays. */
export const HEAT = [{ name: 'Simmer', text: 'Rivals as you know them.' }, { name: 'Warm', text: 'Rivals are a little sharper. Purses up 15%, and one more mark.' }, { name: 'Hot', text: 'Sharper again and better armed. Purses up 30%, two more marks.' }, { name: 'Scalding', text: 'Everyone drives like their life depends on it. Purses up 50%, three more marks.' }];

// --- feats: small promises the game keeps for hundreds of races -------------------------------------
export interface Feat { id: string; name: string; text: string; steps: number[]; key: string }
/** Five steps, the last three being the named ones. */
const nice = (x: number) => x < 12 ? Math.max(1, Math.round(x)) : Math.round(x / 5) * 5;
const steps = (a: number, b: number, c: number) => [a, Math.max(a + 1, nice(a + (b - a) * .4)), b, nice(b + (c - b) * .45), c];
export const LEVELS = ['Tin', 'Bronze', 'Silver', 'Gold', 'Chrome'];
export const FEATS: Feat[] = [
  ...CARS.map(c => ({ id: 'car-' + c.id, name: c.name, text: 'Win races in it', steps: steps(1, 5, 15), key: 'win:' + c.id })),
  ...TRACKS.map(t => ({ id: 'trk-' + t.id, name: t.name, text: 'Win races there', steps: steps(1, 4, 10), key: 'at:' + t.id })),
  ...Object.values(GUNS).map(g => ({ id: 'gun-' + g.id, name: g.name, text: 'Wreck cars with it fitted', steps: steps(5, 30, 100), key: 'gun:' + g.id })),
  ...Object.entries(SPECIALS).filter(([k]) => k !== 'none').map(([k, g]) => ({ id: 'sp-' + k, name: g.name, text: 'Finish on the podium with it fitted', steps: steps(3, 12, 40), key: 'sp:' + k })),
  ...Object.entries(REARS).filter(([k]) => k !== 'none').map(([k, g]) => ({ id: 'rear-' + k, name: g.name, text: 'Finish on the podium with it fitted', steps: steps(3, 12, 40), key: 'rear:' + k })),
  { id: 'hunter', name: 'Open season', text: 'Win bounty hunts', steps: steps(2, 10, 30), key: 'mode:hunt' }, { id: 'last', name: 'Last one rolling', text: 'Be the last car left', steps: steps(2, 10, 30), key: 'mode:elimination' }, { id: 'clean', name: 'Not a scratch', text: 'Win without being wrecked', steps: steps(3, 15, 50), key: 'clean' }, { id: 'jobs', name: 'Odd jobs', text: 'Finish contracts', steps: steps(5, 25, 80), key: 'jobs' }, { id: 'slide', name: 'Sideways', text: 'Seconds spent drifting', steps: steps(60, 400, 1500), key: 'drift' }, { id: 'air', name: 'No refunds', text: 'Seconds spent in the air', steps: steps(10, 60, 200), key: 'air' }, { id: 'nem', name: 'Settled out of court', text: 'Beat your nemesis', steps: steps(2, 10, 30), key: 'nemesis' }, { id: 'photo', name: 'By a nose', text: 'Finish within half a second of somebody', steps: steps(5, 25, 80), key: 'photo' }, { id: 'under', name: 'Punching up', text: 'Win against three or more better cars', steps: steps(1, 6, 20), key: 'under' },
];
export interface FeatHit { id: string; level: number; pay: number }
const PAY = [400, 900, 2200, 4500, 9000];
/** Adds to the counters and returns whichever feats that finished. */
export function tally(l: Legacy, add: Record<string, number>): FeatHit[] { const out: FeatHit[] = []; for (const k in add) if (add[k]) l.feats[k] = Math.round(((l.feats[k] ?? 0) + add[k]) * 100) / 100; for (const f of FEATS) { if (!add[f.key]) continue; let d = l.done[f.id] ?? 0; while (d < 5 && (l.feats[f.key] ?? 0) >= f.steps[d]) { out.push({ id: f.id, level: ++d, pay: PAY[d - 1] }); if (d === 5) l.marks++; } if (d) l.done[f.id] = d; } return out; }
export const featById = (id: string) => FEATS.find(f => f.id === id);
/** The feats closest to done, for showing what is worth doing tonight. */
export function nearly(l: Legacy, n = 3) { return FEATS.map(f => { const d = l.done[f.id] ?? 0, have = l.feats[f.key] ?? 0; return { f, d, have, k: d >= 5 ? -1 : have / f.steps[d] }; }).filter(x => x.k >= 0).sort((a, b) => b.k - a.k).slice(0, n); }
export const wetTwist = (l: Legacy, w: number) => l.twist === 'rain' ? Math.max(w, .85) : w; export const modeTwist = (l: Legacy, m: Mode, r: number, i: number): Mode => l.twist === 'war' && i > 0 ? (r < .5 ? 'hunt' : 'elimination') : m;
