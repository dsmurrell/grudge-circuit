import { CARS, carById, GUNS, REARS, SPECIALS, STOCK, type GunId, type Loadout, type RearId, type SpecialId } from './data';
import { clamp, hashStr, mulberry, type Rng } from './math';
import { CREW, friendById, RIVALS, rivalById, roster, type Rival } from './rivals'; import { LIGHT, modeTwist, newLegacy, perk, PERKS, LEVELS, tally, TWISTS, twistById, wetTwist, HEAT, FEATS, type FeatHit, type Legacy, type TwistId } from './legacy';
import { TRACKS, trackById } from './tracks';
import { Track } from './track';
import type { Car, Entrant, Mode, RaceConfig, SimEvent, World } from './world';

export const SAVE_VERSION = 1;
export type Upg = 'engine' | 'tyres' | 'armour';
export interface OwnedCar { engine: number; tyres: number; armour: number; paint: number; hp: number }
export interface Contract { kind: 'hit' | 'clean' | 'pacifist' | 'drift' | 'scraps' | 'bully' | 'air' | 'untouched'; n: number; target?: string; pay: number; text: string }
export interface Offer { id: string; tier: number; track: string; rev: boolean; mode: Mode; laps: number; wet: number; field: string[]; purse: number[]; points: number[]; contract: Contract; title: string; final?: boolean }
export interface Ledger { spikes: boolean; overcharge: boolean; rig: string | null }
export interface Career {
  v: number; seed: number; night: number; money: number; points: number; difficulty: 0 | 1 | 2; name: string;
  car: string; cars: Record<string, OwnedCar>; guns: Partial<Record<GunId, number>>; specials: Partial<Record<SpecialId, number>>; rears: Partial<Record<RearId, number>>; gun: GunId; special: SpecialId; rear: RearId;
  rivals: Record<string, { pts: number; grudge: number; wrecks: number; lost: number }>; offers: Offer[]; market: Ledger; debt: number; debtDue: number;
  champion: boolean; defences: number; stats: { races: number; wins: number; podiums: number; wrecks: number; wrecked: number; earned: number; best: number; contracts: number }; seen: Record<string, true>; legacy: Legacy; /** the one rival the crowd is waiting for */ nemesis: { id: string; heat: number; at: number } | null; /** how you really drive, for your friends' games */ style: { n: number; place: number; kills: number; dirty: number };
}
export const TIERS = [
  { name: 'Back Lot', short: 'C', need: 99, mul: 1 }, { name: 'Side Street', short: 'B', need: 13, mul: 1.9 }, { name: 'Main Drag', short: 'A', need: 8, mul: 3.4 }, { name: 'Blood Money', short: 'S', need: 4, mul: 5.4 },
];
const PURSE = [1400, 950, 660, 440, 280, 170], PTS = [10, 7, 5, 3, 2, 1], PMUL = [1, 1.9, 3.2, 4.8];
export const MODE_NAME: Record<Mode, string> = { race: 'Circuit race', elimination: 'Last one rolling', hunt: 'Bounty hunt', duel: 'Title fight' };
export const MODE_RULE: Record<Mode, string> = { race: 'First across the line. Everything else is garnish.', elimination: 'Every 18 seconds, whoever is last gets blown up.', hunt: '100 seconds. Most wrecks wins. Position means nothing.', duel: 'One on one, first to the flag. Wrecking them costs them time.' };
/** What a rank is worth when the ladder starts, champion first. */
const START = [285, 240, 204, 173, 146, 122, 101, 83, 67, 53, 41, 31, 23, 16, 11, 6, 3];

export function newCareer(seed: number, difficulty: 0 | 1 | 2 = 1, name = 'You'): Career {
  const c: Career = { v: SAVE_VERSION, seed, night: 0, money: 600, points: 0, difficulty, name, car: 'gutterball', cars: { gutterball: { engine: 0, tyres: 0, armour: 0, paint: 0, hp: 1 } }, guns: { stitcher: 0 }, specials: {}, rears: {}, gun: 'stitcher', special: 'none', rear: 'none',
    rivals: Object.fromEntries(RIVALS.map((r, i) => [r.id, { pts: START[i], grudge: 0, wrecks: 0, lost: 0 }])), offers: [], market: { spikes: false, overcharge: false, rig: null }, debt: 0, debtDue: 0, champion: false, defences: 0,
    stats: { races: 0, wins: 0, podiums: 0, wrecks: 0, wrecked: 0, earned: 0, best: RIVALS.length + 1, contracts: 0 }, seen: {}, legacy: newLegacy(), nemesis: null, style: { n: 0, place: .5, kills: 0, dirty: .4 } };
  makeOffers(c); return c;
}
/** Friends arrive on the ladder about where they are on their own. */
export const standing = (c: Career, id: string) => c.rivals[id] ??= { pts: Math.max(3, Math.round((START[Math.min(START.length - 1, (friendById(id)?.rank ?? 18) - 1)] ?? 3) * pace(c))), grudge: 0, wrecks: 0, lost: 0 };
/** A friend who is doing better at home than here makes up ground, a few points a night. */
const climb = (c: Career, id: string) => { const f = friendById(id); if (!f) return 0; const want = ladder(c)[Math.min(f.rank, roster().length) - 1]?.pts ?? 0; return clamp((want - standing(c, id).pts) * .12, 0, 9); };
const pace = (c: Career) => c.legacy.season > 1 ? .62 : 1;
export interface Rung { id: string; name: string; pts: number; you: boolean }
export function ladder(c: Career): Rung[] { return [{ id: 'you', name: c.name, pts: c.points, you: true }, ...roster().map(r => ({ id: r.id, name: r.name, pts: standing(c, r.id).pts, you: false }))].sort((a, b) => b.pts - a.pts || (a.you ? 1 : -1)); }
export const rankOf = (c: Career) => ladder(c).findIndex(r => r.you) + 1;
export const loadoutOf = (c: Career): Loadout => { const o = c.cars[c.car]; return { car: c.car, engine: o.engine, tyres: o.tyres, armour: o.armour, paint: o.paint, gun: c.gun, gunLv: c.guns[c.gun] ?? 0, special: c.special, specialLv: c.specials[c.special] ?? 0, rear: c.rear, rearLv: c.rears[c.rear] ?? 0, spikes: c.market.spikes, overcharge: c.market.overcharge }; };

// --- shop ---------------------------------------------------------------------------------------
const round50 = (x: number) => Math.round(x / 50) * 50;
export const upgCost = (car: string, lv: number) => { const t = carById(car).tier; return lv >= 4 ? Infinity : round50([420, 880, 1650, 2900][lv] * (1 + t * .62)); };
export const armLvCost = (price: number, lv: number) => lv >= 3 ? Infinity : round50(([500, 1100, 2100][lv]) * (1 + price / 9000));
export const repairCost = (c: Career, id = c.car) => { const o = c.cars[id]; return o.hp >= .995 ? 0 : Math.max(10, Math.round((1 - o.hp) * (230 + carById(id).price * .021) * (c.legacy.twist === 'scrap' ? 2 : 1) * (1 - .12 * perk(c.legacy, 'mates')) / 10) * 10); };
export const sellValue = (c: Career, id: string) => { const s = carById(id), o = c.cars[id]; let v = s.price * .6; for (const k of ['engine', 'tyres', 'armour'] as const) for (let i = 0; i < o[k]; i++) v += upgCost(id, i) * .5; return round50(v * (.5 + .5 * o.hp)); };
export const marketCost = (c: Career) => { const t = topTier(c); return { spikes: round50(260 * TIERS[t].mul), overcharge: round50(200 * TIERS[t].mul), rig: round50(420 * TIERS[t].mul), loan: round50(1500 * TIERS[t].mul) }; };
export const topTier = (c: Career) => { const r = rankOf(c); let t = 0; TIERS.forEach((q, i) => { if (r <= q.need) t = i; }); return t; };
export const allowed = (c: Career, id: string) => c.legacy.twist !== 'light' || CARS.findIndex(q => q.id === id) <= LIGHT;
const pay = (c: Career, n: number) => { if (!isFinite(n) || c.money < n) return false; c.money -= n; return true; };
export const buy = {
  car(c: Career, id: string) { if (c.cars[id] || !allowed(c, id) || !pay(c, carById(id).price)) return false; c.cars[id] = { engine: 0, tyres: 0, armour: 0, paint: c.cars[c.car].paint, hp: 1 }; c.car = id; return true; },
  sell(c: Career, id: string) { if (id === c.car || !c.cars[id] || id === 'gutterball') return false; c.money += sellValue(c, id); delete c.cars[id]; return true; },
  upgrade(c: Career, k: Upg) { const o = c.cars[c.car]; if (!pay(c, upgCost(c.car, o[k]))) return false; o[k]++; return true; },
  repair(c: Career) { const cost = repairCost(c), o = c.cars[c.car]; if (!cost) return false; if (c.money >= cost) { c.money -= cost; o.hp = 1; return true; } if (c.money <= 0) return false; o.hp = clamp(o.hp + (1 - o.hp) * c.money / cost, 0, 1); c.money = 0; return true; },
  gun(c: Career, id: GunId) { const lv = c.guns[id]; if (lv === undefined) { if (!pay(c, GUNS[id].price)) return false; c.guns[id] = 0; c.gun = id; } else { if (!pay(c, armLvCost(GUNS[id].price, lv))) return false; c.guns[id] = lv + 1; } return true; },
  special(c: Career, id: SpecialId) { const lv = c.specials[id]; if (lv === undefined) { if (!pay(c, SPECIALS[id].price)) return false; c.specials[id] = 0; c.special = id; } else { if (!pay(c, armLvCost(SPECIALS[id].price, lv))) return false; c.specials[id] = lv + 1; } return true; },
  rear(c: Career, id: RearId) { const lv = c.rears[id]; if (lv === undefined) { if (!pay(c, REARS[id].price)) return false; c.rears[id] = 0; c.rear = id; } else { if (!pay(c, armLvCost(REARS[id].price, lv))) return false; c.rears[id] = lv + 1; } return true; },
  spikes(c: Career) { if (c.market.spikes || !pay(c, marketCost(c).spikes)) return false; return c.market.spikes = true; },
  overcharge(c: Career) { if (c.market.overcharge || !pay(c, marketCost(c).overcharge)) return false; return c.market.overcharge = true; },
  rig(c: Career, id: string) { if (c.market.rig || !pay(c, marketCost(c).rig)) return false; c.market.rig = id; c.rivals[id].grudge = Math.min(100, c.rivals[id].grudge + 25); return true; },
  loan(c: Career) { if (c.debt > 0) return false; const n = marketCost(c).loan; c.money += n; c.debt = round50(n * 1.35); c.debtDue = 4; return true; },
  payDebt(c: Career) { if (c.debt <= 0 || !pay(c, c.debt)) return false; c.debt = c.debtDue = 0; return true; },
};

// --- tonight's offers ---------------------------------------------------------------------------
const pick = <T>(r: Rng, a: T[]) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
const TITLES: Record<Mode, string[]> = { race: ['The Gravel Rash Stakes', 'Teeth Optional 300', 'The Unpaid Invoice', 'Night of the Long Skid', 'The Loose Wheelnut', 'Insurance Write-Off Cup', 'The Wrong Turn Classic', 'Broken Indicator Trophy', 'The No Refunds'], elimination: ['Musical Chairs, With Fire', 'Do Not Be Bob', 'The Shrinking Violet', 'Last Orders', 'The Slow Learners'], hunt: ['Open Season', 'The Christmas List', 'Scrap Value', 'Everybody Hates Everybody', 'The Panel Beaters Ball'], duel: ['The Title'] };
function contract(r: Rng, field: string[], mode: Mode, mul: number): Contract {
  const k = pick(r, mode === 'hunt' ? ['hit', 'hit', 'scraps', 'bully'] as const : ['hit', 'hit', 'clean', 'pacifist', 'drift', 'scraps', 'bully', 'air', 'untouched'] as const), $ = (x: number) => round50(x * mul);
  switch (k) {
    case 'hit': { const t = pick(r, field); return { kind: k, n: 1, target: t, pay: $(400), text: `Wreck ${rivalById(t).name} yourself` }; }
    case 'clean': return { kind: k, n: .6, pay: $(300), text: 'Finish with more than 60% hull' };
    case 'pacifist': return { kind: k, n: 3, pay: $(450), text: 'Finish top three without firing your gun' };
    case 'drift': return { kind: k, n: 10, pay: $(300), text: 'Spend 10 seconds sideways' };
    case 'scraps': return { kind: k, n: 8, pay: $(280), text: 'Collect 8 pickups' };
    case 'bully': return { kind: k, n: 3, pay: $(520), text: 'Wreck three cars' };
    case 'air': return { kind: k, n: 2.5, pay: $(300), text: 'Spend 2.5 seconds airborne' };
    case 'untouched': return { kind: k, n: 0, pay: $(420), text: 'Finish without being wrecked, top four' };
  }
}
export function makeOffers(c: Career) {
  const r = mulberry(hashStr(`${c.seed}:${c.night}`)), rank = rankOf(c), top = topTier(c), L = ladder(c).filter(x => !x.you); const out: Offer[] = []; const used = new Set<string>();
  const Lg = c.legacy, top1 = Lg.season === 1 ? 'mother' : (L.slice(0, 5).find(x => friendById(x.id)) ?? L[0]).id, caller = CREW.length ? CREW[c.night % CREW.length].id : ''; if ((rank === 1 || c.stats.best === 1) && !c.champion) { out.push({ id: `${c.night}-T`, tier: 3, track: 'the-bowl', rev: false, mode: 'duel', laps: 4, wet: wetTwist(Lg, 0), field: [top1], purse: [25000, 1500], points: [80, 5], contract: { kind: 'hit', n: 1, target: top1, pay: 6000, text: `Wreck ${rivalById(top1).name} yourself` }, title: 'The Title', final: true }); }
  const tiers = [top, Math.max(0, top - (r() < .5 ? 0 : 1)), Math.max(0, top - 1)];
  for (let i = out.length; i < 3; i++) {
    const tier = tiers[i], T = TIERS[tier]; let mode: Mode = 'race'; if (c.night >= 2 && i === 1) mode = r() < .5 ? 'elimination' : 'hunt'; else if (c.night >= 4 && r() < .2) mode = r() < .5 ? 'elimination' : 'hunt'; if (c.night < 2 && Lg.season === 1) mode = 'race'; mode = modeTwist(Lg, mode, r(), i);
    let pool = TRACKS.filter(t => t.tier <= tier && !used.has(t.id)); if (tier > 0) pool = [...pool, ...pool.filter(t => t.tier === tier)]; if (!pool.length) pool = TRACKS.filter(q => q.tier <= tier && !q.ramps?.length && !out.some(z => z.track === q.id && z.rev)); if (!pool.length) pool = TRACKS.filter(q => q.tier <= tier); const t = c.night === 0 && i === 0 ? TRACKS[0] : pick(r, pool); used.add(t.id);
    const again = out.some(q => q.track === t.id); const rev = (again || (c.night >= 3 && r() < .4) || Lg.twist === 'reverse') && !t.ramps?.length; const wet = wetTwist(Lg,  t.biome === 'city' ? 1 : t.biome === 'docks' ? (r() < .5 ? .7 : .2) : t.biome === 'forest' ? (r() < .4 ? .5 : 0) : t.biome === 'foundry' ? .2 : 0);
    // rivals near this tier's part of the ladder; anybody nursing a grudge asks to be put in your race
    const mid = [13.5, 9.5, 5.5, 2.5][tier]; const w = L.map((x, k) => ({ id: x.id, w: Math.exp(-((k + 1 - mid) ** 2) / 14) * (.4 + r()) + standing(c, x.id).grudge / 160 * (Math.abs(k + 1 - mid) < 7 ? 1 : 0) + (friendById(x.id) ? .35 : 0) + (x.id === caller && i === 1 ? 9 : 0) +  (c.nemesis?.id === x.id && i === 0 ? 9 : 0) })); if (!c.champion && Lg.season === 1) for (const q of w) if (q.id === 'mother' && tier < 3) q.w = 0; w.sort((a, b) => b.w - a.w); const field = w.slice(0, 5).map(x => x.id);
    const mul = T.mul * (.94 + r() * .16) * [1, 1.15, 1.3, 1.5][Lg.heat] * (Lg.twist === 'scrap' ? 1.33 : 1); const purse = PURSE.map(x => Math.round(x * mul * (mode === 'hunt' ? .85 : mode === 'elimination' ? 1.08 : 1) / 10) * 10), points = PTS.map(x => Math.round(x * PMUL[tier] * (Lg.twist === 'sprint' ? 1.5 : 1)));
    out.push({ id: `${c.night}-${i}`, tier, track: t.id, rev, mode, laps: Math.max(2, t.laps - (Lg.twist === 'sprint' ? 1 : 0)), wet, field, purse, points, contract: contract(r, field, mode, T.mul), title: pick(r, TITLES[mode].filter(q => !out.some(z => z.title === q))) });
  }
  c.offers = out;
}

// --- into the race ------------------------------------------------------------------------------
const RIVAL_GUN: GunId[] = ['stitcher', 'boomstick', 'buzzsaw', 'needle'], RIVAL_SP: SpecialId[] = ['none', 'hornet', 'gaff', 'blackout'], RIVAL_REAR: RearId[] = ['none', 'mines', 'slick', 'afterburn'];
const SKILL = [-.2, -.07, .06];
/** A rival's gear comes from who they are and the class of event, never from how well you are doing. */
export function rivalEntrant(r: Rival, tier: number, difficulty: number, night = 0): Entrant {
  const car = Math.min(r.car, [1, 3, 4, 6][tier]), kit = clamp(Math.round(r.kit * [.15, .5, .8, 1][tier] + (difficulty - 1) * .6 + Math.min(1, night / 40)), 0, 4), armed = tier > 0 || r.car > 2;
  return { id: r.id, name: r.name, loadout: { ...STOCK(CARS[car].id), engine: kit, tyres: kit, armour: Math.max(0, kit - (tier === 0 ? 1 : 0)), gun: tier === 0 && r.gun > 1 ? 'stitcher' : RIVAL_GUN[r.gun], gunLv: Math.max(0, tier - 1), special: armed ? RIVAL_SP[r.sp] : 'none', specialLv: Math.max(0, tier - 2), rear: armed || r.rear === 1 ? RIVAL_REAR[r.rear] : 'none', rearLv: Math.max(0, tier - 2), paint: r.paint, spikes: r.p.dirty > .72 && tier > 1 },
    ai: { ...r.p, skill: clamp(r.p.skill * .8 + .08 + SKILL[difficulty] + [-.2, -.13, -.04, .02][tier] - Math.max(0, .12 - night * .03), .08, 1), aggression: clamp(r.p.aggression * [.4, .75, .95, 1][tier] + (difficulty - 1) * .12, 0, 1) } };
}
/** The champion is tuned for a close fight: hard, but a good keyboard driver wins some of them. */
export const TITLE = { skill: [.1, .26, .4], aggro: [.5, .75, .95] };
/** Season rules and the heat the player chose, applied in the open. */
function tuned(c: Career, e: Entrant, tier: number): Entrant {
  const L = c.legacy, h = L.heat, f = friendById(e.id), l = e.loadout; if (f) { const cap = CARS[[1, 3, 4, 6][tier]].id, own = CARS.findIndex(q => q.id === f.loadout.car), max = CARS.findIndex(q => q.id === cap); Object.assign(l, f.loadout, { car: CARS[Math.min(own, max)].id, engine: Math.min(f.loadout.engine, tier + 1), tyres: Math.min(f.loadout.tyres, tier + 1), armour: Math.min(f.loadout.armour, tier + 1), gunLv: Math.min(f.loadout.gunLv, tier), overcharge: false, spikes: false }); }
  if (L.twist === 'light' && CARS.findIndex(q => q.id === l.car) > LIGHT) l.car = CARS[LIGHT].id; if (L.twist === 'armed') { const k = hashStr(e.id); if (l.special === 'none') l.special = (['hornet', 'gaff', 'blackout'] as const)[k % 3]; if (l.rear === 'none') l.rear = (['mines', 'slick', 'afterburn'] as const)[k % 3]; }
  if (h) { e.ai!.skill = clamp(e.ai!.skill + h * .045, 0, 1); l.engine = Math.min(4, l.engine + (h > 1 ? 1 : 0)); l.gunLv = Math.min(3, l.gunLv + (h > 1 ? 1 : 0)); l.tyres = Math.min(4, l.tyres + (h > 2 ? 1 : 0)); } if (c.nemesis?.id === e.id) e.ai!.skill = clamp(e.ai!.skill + .04, 0, 1); return e;
}
/** How much of their car the champion has left after your earlier attempts. */
export const titleHull = (c: Career) => Math.max(.5, 1 - c.legacy.knocks * .1);
export function raceConfig(c: Career, o: Offer): { cfg: RaceConfig; me: number } {
  const seed = hashStr(`${c.seed}:${o.id}:race`), rk = ladder(c), field = [...o.field].sort((a, b) => rk.findIndex(x => x.id === b) - rk.findIndex(x => x.id === a));
  const Lg = c.legacy, ents: Entrant[] = field.map(id => ({ ...tuned(c, rivalEntrant(rivalById(id), o.tier, c.difficulty, c.night + (Lg.season - 1) * 25), o.tier), rigged: c.market.rig === id })); const you: Entrant = { id: 'you', name: c.name, loadout: loadoutOf(c), human: true, hp: c.cars[c.car].hp, ammoMul: 1 + .08 * perk(Lg, 'pockets'), nitro: .35 + .12 * perk(Lg, 'nerve') };
  if (o.final) { const m = ents[0]; m.ai = { ...m.ai!, skill: clamp(TITLE.skill[c.difficulty] + Lg.heat * .05 - Lg.knocks * .035, 0, 1), aggression: TITLE.aggro[c.difficulty] }; }
  if (o.final && Lg.knocks) ents[0].hp = titleHull(c); // every fight you lose still leaves a mark on them
  const at = o.mode === 'duel' ? 0 : Math.min(ents.length, 2); ents.splice(at, 0, you); // grid slot 0 is the front row
  return { cfg: { track: new Track(trackById(o.track), o.rev), laps: o.laps, mode: o.mode, entrants: ents, seed, wet: o.wet, difficulty: c.difficulty, cashMul: TIERS[o.tier].mul ** .62, time: 100, grudges: Object.fromEntries(field.map(id => [id, standing(c, id).grudge])) }, me: at };
}

/** Watches a race and keeps the facts the career cares about. */
export class Report {
  /** Walked away: no purse, no points, no contract. */
  quit = false;
  wrecked = new Map<string, number>(); by = new Map<string, number>(); hurt = new Map<string, number>(); styles: Record<string, { n: number; cash: number }> = {};
  constructor(public w: World, public me: number) {}
  see(e: SimEvent) { const id = (i: number) => this.w.cars[i].ent.id; if (e.t === 'wreck') { if (e.by === this.me && e.car !== this.me) this.wrecked.set(id(e.car), (this.wrecked.get(id(e.car)) ?? 0) + 1); if (e.car === this.me && e.by >= 0 && e.by !== this.me) this.by.set(id(e.by), (this.by.get(id(e.by)) ?? 0) + 1); } else if (e.t === 'hit' && e.by === this.me && e.car !== this.me) this.hurt.set(id(e.car), (this.hurt.get(id(e.car)) ?? 0) + e.dmg); else if (e.t === 'style' && e.car === this.me) { const s = this.styles[e.kind] ??= { n: 0, cash: 0 }; s.n++; s.cash += e.cash; } }
  met(k: Contract): boolean { const p = this.w.cars[this.me]; if (this.quit) return false; switch (k.kind) { case 'hit': return (this.wrecked.get(k.target!) ?? 0) > 0; case 'clean': return !p.out && p.hp / p.maxHp > k.n; case 'pacifist': return p.place <= 3 && p.shots === 0; case 'drift': return p.driftTotal >= k.n; case 'scraps': return p.pickups >= k.n; case 'bully': return p.kills >= k.n; case 'air': return p.airTotal >= k.n; case 'untouched': return p.deaths === 0 && p.place <= 4; } }
  progress(k: Contract): string { const p = this.w.cars[this.me], f = (a: number, b: number, d = 0) => `${Math.min(a, b).toFixed(d)}/${b.toFixed(d)}`; switch (k.kind) { case 'hit': return this.met(k) ? 'done' : 'at large'; case 'clean': return Math.round(p.hp / p.maxHp * 100) + '%'; case 'pacifist': return p.shots ? 'blown' : 'holding'; case 'drift': return f(p.driftTotal, k.n, 1); case 'scraps': return f(p.pickups, k.n); case 'bully': return f(p.kills, k.n); case 'air': return f(p.airTotal, k.n, 1); case 'untouched': return p.deaths ? 'blown' : 'holding'; } }
}
export interface Line { label: string; cash: number }
export interface Result { place: number; of: number; order: { id: string; name: string; time: number; kills: number; you: boolean; out: boolean }[]; lines: Line[]; total: number; points: number; from: number; to: number; contract: boolean; grudges: { id: string; d: number; now: number }[]; debt: number; feats: FeatHit[]; /** friends whose bounty was collected */ claimed: string[]; nemesis: { id: string; what: 'new' | 'beat' | 'lost' | 'gone' } | null; title: boolean; bestLap: number; time: number; hpBefore: number; hpAfter: number; unlocked: number | null }
export function settle(c: Career, o: Offer, w: World, rep: Report): Result {
  const p = w.cars[rep.me], from = rankOf(c), tier0 = topTier(c), place = p.place, lines: Line[] = []; const st = c.stats;
  lines.push(rep.quit ? { label: 'Gave up, no purse', cash: 0 } : { label: `Purse, ${ordinal(place)}`, cash: o.purse[place - 1] ?? 0 }); const kills = Object.entries(rep.styles).filter(([k]) => k.includes('wreck')).reduce((a, [, s]) => a + s.cash, 0); if (kills) lines.push({ label: `Wrecks ×${p.kills}`, cash: kills }); if (p.styleCash) lines.push({ label: 'Showing off', cash: p.styleCash }); const claps = Math.round(p.styleCash * .2 * perk(c.legacy, 'crowd') / 10) * 10; if (claps) lines.push({ label: 'Crowd favourite', cash: claps }); const scrap = p.cash - kills - p.styleCash; if (scrap > 0) lines.push({ label: 'Scraps picked up', cash: scrap });
  const met = rep.met(o.contract); if (met) { lines.push({ label: 'Contract', cash: o.contract.pay }); st.contracts++; }
  const revenge = [...rep.wrecked.keys()].filter(id => standing(c, id).grudge >= 60).length * (c.legacy.twist === 'temper' ? 2 : 1); const Lg = c.legacy, nem = c.nemesis, inIt = nem && o.field.includes(nem.id) ? w.cars.find(q => q.ent.id === nem.id)! : null; let nemesis: Result['nemesis'] = null; if (inIt && !rep.quit) { if (p.place < inIt.place) { nem!.heat++; nemesis = { id: nem!.id, what: 'beat' }; lines.push({ label: `Beat ${inIt.ent.name}`, cash: round50(300 * TIERS[o.tier].mul) }); if (nem!.heat >= 3) { nemesis.what = 'gone'; lines.push({ label: `${inIt.ent.name} has had enough`, cash: round50(1200 * TIERS[o.tier].mul) }); } } else { nem!.heat = Math.max(0, nem!.heat - 1); nemesis = { id: nem!.id, what: 'lost' }; } }
  const claimed: string[] = []; for (const id of rep.wrecked.keys()) { const f = friendById(id); if (!f) continue; if (f.bounty) { lines.push({ label: `Bounty on ${f.name}`, cash: f.bounty }); claimed.push(id); f.bounty = 0; } if (f.owe > 0) { f.owe--; lines.push({ label: `Payback for ${f.name}`, cash: round50(400 * TIERS[o.tier].mul) }); } }
  const add: Record<string, number> = { drift: p.driftTotal, air: p.airTotal, jobs: met ? 1 : 0, ['gun:' + p.ent.loadout.gun]: p.kills }; if (!rep.quit) { if (place === 1) { add['win:' + p.ent.loadout.car] = 1; add['at:' + o.track] = 1; if (o.mode === 'hunt' || o.mode === 'elimination') add['mode:' + o.mode] = 1; if (!p.deaths) add.clean = 1; const mine = CARS.findIndex(q => q.id === p.ent.loadout.car); if (w.cars.filter(q => q !== p && CARS.findIndex(z => z.id === q.ent.loadout.car) > mine).length >= 3) add.under = 1; } if (place <= 3 && w.cars.length > 2) { if (p.ent.loadout.special !== 'none') add['sp:' + p.ent.loadout.special] = 1; if (p.ent.loadout.rear !== 'none') add['rear:' + p.ent.loadout.rear] = 1; } if (nemesis && nemesis.what !== 'lost') add.nemesis = 1; if (p.finishTime && w.cars.some(q => q !== p && q.finishTime && Math.abs(q.finishTime - p.finishTime) < .5)) add.photo = 1; } const feats = tally(Lg, add); for (const f of feats) lines.push({ label: `${FEATS.find(q => q.id === f.id)!.name} ${LEVELS[f.level - 1].toLowerCase()}`, cash: f.pay });
  const S = c.style, a = Math.max(.06, 1 / ++S.n); S.place += ((place - 1) / Math.max(1, w.cars.length - 1) - S.place) * a; S.kills += (p.kills - S.kills) * a; S.dirty += ((p.rMax && p.rAmmo < p.rMax ? 1 : 0) - S.dirty) * a; if (revenge) lines.push({ label: 'Grudge settled, crowd pays', cash: round50(revenge * 250 * TIERS[o.tier].mul) });
  let total = lines.reduce((a, l) => a + l.cash, 0); let debt = 0; if (c.debt > 0 && --c.debtDue <= 0) { debt = Math.min(c.debt, Math.max(c.money + total, 0)); if (debt < c.debt) debt = Math.min(c.debt, Math.round((c.money + total) * .7)); c.debt -= debt; if (c.debt > 0) c.debtDue = 1; lines.push({ label: 'The lender helps himself', cash: -debt }); total -= debt; }
  c.money = Math.max(0, c.money + total); st.earned += Math.max(0, total); const points = rep.quit ? 0 : o.points[place - 1] ?? 0; c.points += points;
  // the rest of the ladder: those in this race score by it, the others had their own night
  const r = mulberry(hashStr(`${c.seed}:${c.night}:others`)); for (const q of w.cars) if (q.i !== rep.me) standing(c, q.ent.id).pts += Math.round((o.points[q.place - 1] ?? 0) * .2); for (const v of roster()) if (!o.field.includes(v.id)) standing(c, v.id).pts += Math.round(r() * v.p.skill * 1.5 + climb(c, v.id));
  const grudges: Result['grudges'] = []; for (const v of roster()) { const g = standing(c, v.id), before = g.grudge, n = rep.wrecked.get(v.id) ?? 0, h = rep.hurt.get(v.id) ?? 0, was = rep.by.get(v.id) ?? 0; g.grudge = clamp(g.grudge * .72 + (n * 24 + h * .1) * (Lg.twist === 'temper' ? 2 : 1) - was * 20, 0, 100); if (g.grudge < 3) g.grudge = 0; g.wrecks += n; g.lost += was; const d = Math.round(g.grudge - before); if (o.field.includes(v.id) && Math.abs(d) >= 4) grudges.push({ id: v.id, d, now: g.grudge }); }
  const hpBefore = c.cars[c.car].hp, hpAfter = clamp(p.deaths || p.out ? Math.min(.45, p.hp / p.maxHp) : p.hp / p.maxHp, .25, 1); c.cars[c.car].hp = hpAfter;
  st.races++; if (place === 1) st.wins++; if (place <= 3) st.podiums++; st.wrecks += p.kills; st.wrecked += p.deaths; c.market = { spikes: false, overcharge: false, rig: null }; let title = false; if (o.final && place === 1 && !c.champion) { c.champion = true; title = true; } else if (c.champion && o.tier === 3 && place === 1) c.defences++;
  // one nemesis at a time: whoever is angriest, once it is personal; it ends when you have beaten them three times
  if (nemesis?.what === 'gone') { standing(c, nem!.id).grudge = 0; c.nemesis = null; Lg.since = c.night; } else if (nem && c.night - nem.at > 8) c.nemesis = null; if (!c.nemesis && !title && c.night - Lg.since >= 3) { const v = roster().map(q => ({ id: q.id, g: standing(c, q.id).grudge })).sort((x, y) => y.g - x.g)[0]; if (v.g >= 62 && o.field.includes(v.id)) { c.nemesis = { id: v.id, heat: 0, at: c.night }; nemesis = { id: v.id, what: 'new' }; } }
  if (o.final && !title && !rep.quit) Lg.knocks = Math.min(9, Lg.knocks + 1);
  if (title) { Lg.knocks = 0; Lg.marks += 2 + Lg.heat; Lg.titles.push({ season: Lg.season, twist: Lg.twist, heat: Lg.heat, races: c.night + 1, beat: o.field[0] }); c.nemesis = null; }
  const to = rankOf(c); st.best = Math.min(st.best, to); const t1 = topTier(c); c.night++; makeOffers(c);
  return { place, of: w.cars.length, order: w.classify().map(q => ({ id: q.ent.id, name: q.ent.name, time: q.finishTime, kills: q.kills, you: q.i === rep.me, out: q.out })), lines, total, points, from, to, contract: met, grudges, debt, feats, claimed, nemesis, title, bestLap: p.bestLap, time: p.finishTime || w.raceTime, hpBefore, hpAfter, unlocked: t1 > tier0 ? t1 : null };
}
// --- the next season ----------------------------------------------------------------------------
/** Two rules to choose between, different every season. */
export function nextTwists(c: Career): TwistId[] { const r = mulberry(hashStr(`${c.seed}:twist:${c.legacy.season}`)), used = c.legacy.titles.slice(-4).map(t => t.twist), pool = TWISTS.filter(t => t.id !== 'none' && !used.includes(t.id)).map(t => ({ t, k: r() })).sort((a, b) => a.k - b.k); return pool.slice(0, 3).map(x => x.t.id); }
export function buyPerk(c: Career, id: string): boolean { const p = PERKS.find(q => q.id === id), L = c.legacy; if (!p || L.marks < 1 || perk(L, id) >= p.max) return false; L.marks--; L.perks[id] = perk(L, id) + 1; return true; }
/** The ladder starts again. Friends, feats, marks and paint stay; the money goes. */
export function nextSeason(c: Career, twist: TwistId, heat: number): boolean {
  if (!c.champion || !nextTwists(c).includes(twist)) return false; const L = c.legacy, paint = c.cars[c.car].paint, gun = c.gun, lv = c.guns[gun] ?? 0; L.season++; L.twist = twistById(twist).id; L.heat = clamp(heat | 0, 0, HEAT.length - 1); L.since = L.knocks = 0; c.night = 0; c.champion = false; c.points = 0; c.money = 2500 + 1500 * perk(L, 'nest'); c.debt = c.debtDue = 0; c.nemesis = null; c.market = { spikes: false, overcharge: false, rig: null }; c.seed = hashStr(`${c.seed}:s${L.season}`);
  const start = CARS[1].id; c.cars = { gutterball: { engine: 0, tyres: 0, armour: 0, paint, hp: 1 }, [start]: { engine: 1, tyres: 1, armour: 1, paint, hp: 1 } }; c.car = start; c.guns = { stitcher: 0 }; c.gun = 'stitcher'; if (perk(L, 'heir')) { c.guns[gun] = Math.min(lv, 1); c.gun = gun; } c.specials = {}; c.rears = {}; c.special = 'none'; c.rear = 'none'; c.stats.best = roster().length + 1;
  // last season's order carries over a little, shuffled, so it is never the same climb twice
  const r = mulberry(c.seed), order = roster().map((v, i) => ({ v, k: (friendById(v.id) ? 1 + Math.min(friendById(v.id)!.rank, 14) * .6 : i) + (r() - .5) * 9 })).sort((a, b) => a.k - b.k); order.forEach(({ v }, i) => { c.rivals[v.id] = { pts: Math.round((START[Math.min(i, START.length - 1)]) * pace(c)), grudge: Math.round(standing(c, v.id).grudge * .4), wrecks: standing(c, v.id).wrecks, lost: standing(c, v.id).lost }; }); makeOffers(c); return true;
}
export const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

// --- saves --------------------------------------------------------------------------------------
/** Accept only something that is recognisably a save; fill anything missing. */
export function revive(raw: unknown): Career | null {
  if (!raw || typeof raw !== 'object') return null; const s = raw as any; if (typeof s.v !== 'number' || s.v > SAVE_VERSION || typeof s.seed !== 'number' || !s.cars || typeof s.cars !== 'object') return null;
  const num = (x: unknown, d: number, lo = -Infinity, hi = Infinity) => typeof x === 'number' && isFinite(x) ? clamp(x, lo, hi) : d; const b = newCareer(s.seed, [0, 1, 2].includes(s.difficulty) ? s.difficulty : 1, typeof s.name === 'string' ? s.name.slice(0, 16) : 'You');
  b.night = num(s.night, 0, 0) | 0; b.money = Math.round(num(s.money, 0, 0, 1e9)); b.points = Math.round(num(s.points, 0, 0, 1e6)); b.debt = num(s.debt, 0, 0, 1e7); b.debtDue = num(s.debtDue, 0, 0, 9); b.champion = !!s.champion; b.defences = num(s.defences, 0, 0);
  const cars: Career['cars'] = {}; for (const k of CARS) { const o = s.cars[k.id]; if (o && typeof o === 'object') cars[k.id] = { engine: num(o.engine, 0, 0, 4) | 0, tyres: num(o.tyres, 0, 0, 4) | 0, armour: num(o.armour, 0, 0, 4) | 0, paint: num(o.paint, 0, 0, 11) | 0, hp: num(o.hp, 1, .25, 1) }; } if (Object.keys(cars).length) b.cars = cars; b.car = b.cars[s.car] ? s.car : Object.keys(b.cars)[0];
  const lv = (src: any, all: object) => Object.fromEntries(Object.keys(all).filter(k => k !== 'none' && typeof src?.[k] === 'number').map(k => [k, num(src[k], 0, 0, 3) | 0])); b.guns = { stitcher: 0, ...lv(s.guns, GUNS) }; b.specials = lv(s.specials, SPECIALS); b.rears = lv(s.rears, REARS); b.gun = b.guns[s.gun as GunId] !== undefined ? s.gun : 'stitcher'; b.special = b.specials[s.special as SpecialId] !== undefined ? s.special : 'none'; b.rear = b.rears[s.rear as RearId] !== undefined ? s.rear : 'none';
  { const l = s.legacy, L = b.legacy; if (l && typeof l === 'object') { L.season = num(l.season, 1, 1, 9999) | 0; L.twist = twistById(l.twist).id; L.heat = num(l.heat, 0, 0, 3) | 0; L.marks = num(l.marks, 0, 0, 999) | 0; L.since = num(l.since, 0, 0); L.knocks = num(l.knocks, 0, 0, 9) | 0; for (const p of PERKS) { const n = num(l.perks?.[p.id], 0, 0, p.max) | 0; if (n) L.perks[p.id] = n; } for (const f of FEATS) { const h = num(l.feats?.[f.key], 0, 0, 1e7), d = num(l.done?.[f.id], 0, 0, 5) | 0; if (h) L.feats[f.key] = h; if (d) L.done[f.id] = d; } if (Array.isArray(l.titles)) L.titles = l.titles.slice(-200).filter((t: any) => t && typeof t === 'object').map((t: any) => ({ season: num(t.season, 1, 1) | 0, twist: twistById(t.twist).id, heat: num(t.heat, 0, 0, 3) | 0, races: num(t.races, 0, 0) | 0, beat: String(t.beat ?? '').slice(0, 24) })); } else if (b.champion) { L.marks = 2; L.titles = [{ season: 1, twist: 'none', heat: 0, races: b.night, beat: 'mother' }]; } }
  { const t = s.style; if (t) b.style = { n: num(t.n, 0, 0) | 0, place: num(t.place, .5, 0, 1), kills: num(t.kills, 0, 0, 20), dirty: num(t.dirty, .4, 0, 1) }; const m = s.nemesis; if (m && rivalById(m.id)) b.nemesis = { id: m.id, heat: num(m.heat, 0, 0, 2) | 0, at: num(m.at, 0, 0) }; }
  for (const r of roster()) { const q = s.rivals?.[r.id]; if (q) b.rivals[r.id] = { pts: num(q.pts, 0, 0, 1e6), grudge: num(q.grudge, 0, 0, 100), wrecks: num(q.wrecks, 0, 0), lost: num(q.lost, 0, 0) }; }
  b.market = { spikes: !!s.market?.spikes, overcharge: !!s.market?.overcharge, rig: Object.hasOwn(b.rivals, s.market?.rig ?? '') ? s.market.rig : null }; for (const k of Object.keys(b.stats) as (keyof Career['stats'])[]) b.stats[k] = num(s.stats?.[k], b.stats[k], 0); if (s.seen && typeof s.seen === 'object') for (const k of Object.keys(s.seen).slice(0, 50)) b.seen[k] = true; makeOffers(b); return b;
}
export type { Car };
