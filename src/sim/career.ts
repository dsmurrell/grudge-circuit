import { CARS, carById, GUNS, REARS, SPECIALS, STOCK, type GunId, type Loadout, type RearId, type SpecialId } from './data';
import { clamp, hashStr, mulberry, type Rng } from './math';
import { RIVALS, rivalById, type Rival } from './rivals';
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
  champion: boolean; defences: number; stats: { races: number; wins: number; podiums: number; wrecks: number; wrecked: number; earned: number; best: number; contracts: number }; seen: Record<string, true>;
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
    stats: { races: 0, wins: 0, podiums: 0, wrecks: 0, wrecked: 0, earned: 0, best: RIVALS.length + 1, contracts: 0 }, seen: {} };
  makeOffers(c); return c;
}
export interface Rung { id: string; name: string; pts: number; you: boolean }
export function ladder(c: Career): Rung[] { return [{ id: 'you', name: c.name, pts: c.points, you: true }, ...RIVALS.map(r => ({ id: r.id, name: r.name, pts: c.rivals[r.id].pts, you: false }))].sort((a, b) => b.pts - a.pts || (a.you ? 1 : -1)); }
export const rankOf = (c: Career) => ladder(c).findIndex(r => r.you) + 1;
export const loadoutOf = (c: Career): Loadout => { const o = c.cars[c.car]; return { car: c.car, engine: o.engine, tyres: o.tyres, armour: o.armour, paint: o.paint, gun: c.gun, gunLv: c.guns[c.gun] ?? 0, special: c.special, specialLv: c.specials[c.special] ?? 0, rear: c.rear, rearLv: c.rears[c.rear] ?? 0, spikes: c.market.spikes, overcharge: c.market.overcharge }; };

// --- shop ---------------------------------------------------------------------------------------
const round50 = (x: number) => Math.round(x / 50) * 50;
export const upgCost = (car: string, lv: number) => { const t = carById(car).tier; return lv >= 4 ? Infinity : round50([420, 880, 1650, 2900][lv] * (1 + t * .62)); };
export const armLvCost = (price: number, lv: number) => lv >= 3 ? Infinity : round50(([500, 1100, 2100][lv]) * (1 + price / 9000));
export const repairCost = (c: Career, id = c.car) => { const o = c.cars[id]; return o.hp >= .995 ? 0 : Math.max(10, Math.round((1 - o.hp) * (230 + carById(id).price * .021) / 10) * 10); };
export const sellValue = (c: Career, id: string) => { const s = carById(id), o = c.cars[id]; let v = s.price * .6; for (const k of ['engine', 'tyres', 'armour'] as const) for (let i = 0; i < o[k]; i++) v += upgCost(id, i) * .5; return round50(v * (.5 + .5 * o.hp)); };
export const marketCost = (c: Career) => { const t = topTier(c); return { spikes: round50(260 * TIERS[t].mul), overcharge: round50(200 * TIERS[t].mul), rig: round50(420 * TIERS[t].mul), loan: round50(1500 * TIERS[t].mul) }; };
export const topTier = (c: Career) => { const r = rankOf(c); let t = 0; TIERS.forEach((q, i) => { if (r <= q.need) t = i; }); return t; };
const pay = (c: Career, n: number) => { if (!isFinite(n) || c.money < n) return false; c.money -= n; return true; };
export const buy = {
  car(c: Career, id: string) { if (c.cars[id] || !pay(c, carById(id).price)) return false; c.cars[id] = { engine: 0, tyres: 0, armour: 0, paint: c.cars[c.car].paint, hp: 1 }; c.car = id; return true; },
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
  if ((rank === 1 || c.stats.best === 1) && !c.champion) { out.push({ id: `${c.night}-T`, tier: 3, track: 'the-bowl', rev: false, mode: 'duel', laps: 4, wet: 0, field: ['mother'], purse: [25000, 1500], points: [80, 5], contract: { kind: 'hit', n: 1, target: 'mother', pay: 6000, text: 'Wreck Mother Superior yourself' }, title: 'The Title', final: true }); }
  const tiers = [top, Math.max(0, top - (r() < .5 ? 0 : 1)), Math.max(0, top - 1)];
  for (let i = out.length; i < 3; i++) {
    const tier = tiers[i], T = TIERS[tier]; let mode: Mode = 'race'; if (c.night >= 2 && i === 1) mode = r() < .5 ? 'elimination' : 'hunt'; else if (c.night >= 4 && r() < .2) mode = r() < .5 ? 'elimination' : 'hunt'; if (c.night < 2) mode = 'race';
    let pool = TRACKS.filter(t => t.tier <= tier && !used.has(t.id)); if (tier > 0) pool = [...pool, ...pool.filter(t => t.tier === tier)]; if (!pool.length) pool = TRACKS.filter(q => q.tier <= tier && !q.ramps?.length && !out.some(z => z.track === q.id && z.rev)); if (!pool.length) pool = TRACKS.filter(q => q.tier <= tier); const t = c.night === 0 && i === 0 ? TRACKS[0] : pick(r, pool); used.add(t.id);
    const again = out.some(q => q.track === t.id); const rev = (again || (c.night >= 3 && r() < .4)) && !t.ramps?.length; const wet = t.biome === 'city' ? 1 : t.biome === 'docks' ? (r() < .5 ? .7 : .2) : t.biome === 'forest' ? (r() < .4 ? .5 : 0) : t.biome === 'foundry' ? .2 : 0;
    // rivals near this tier's part of the ladder; anybody nursing a grudge asks to be put in your race
    const mid = [13.5, 9.5, 5.5, 2.5][tier]; const w = L.map((x, k) => ({ id: x.id, w: Math.exp(-((k + 1 - mid) ** 2) / 14) * (.4 + r()) + c.rivals[x.id].grudge / 160 * (Math.abs(k + 1 - mid) < 7 ? 1 : 0) })); if (!c.champion) for (const q of w) if (q.id === 'mother' && tier < 3) q.w = 0; w.sort((a, b) => b.w - a.w); const field = w.slice(0, 5).map(x => x.id);
    const mul = T.mul * (.94 + r() * .16); const purse = PURSE.map(x => Math.round(x * mul * (mode === 'hunt' ? .85 : mode === 'elimination' ? 1.08 : 1) / 10) * 10), points = PTS.map(x => Math.round(x * PMUL[tier]));
    out.push({ id: `${c.night}-${i}`, tier, track: t.id, rev, mode, laps: t.laps, wet, field, purse, points, contract: contract(r, field, mode, T.mul), title: pick(r, TITLES[mode].filter(q => !out.some(z => z.title === q))) });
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
export function raceConfig(c: Career, o: Offer): { cfg: RaceConfig; me: number } {
  const seed = hashStr(`${c.seed}:${o.id}:race`), rk = ladder(c), field = [...o.field].sort((a, b) => rk.findIndex(x => x.id === b) - rk.findIndex(x => x.id === a));
  const ents: Entrant[] = field.map(id => ({ ...rivalEntrant(rivalById(id), o.tier, c.difficulty, c.night), rigged: c.market.rig === id })); const you: Entrant = { id: 'you', name: c.name, loadout: loadoutOf(c), human: true, hp: c.cars[c.car].hp };
  if (o.final) { const m = ents[0]; m.ai = { ...m.ai!, skill: TITLE.skill[c.difficulty], aggression: TITLE.aggro[c.difficulty] }; }
  const at = o.mode === 'duel' ? 0 : Math.min(ents.length, 2); ents.splice(at, 0, you); // grid slot 0 is the front row
  return { cfg: { track: new Track(trackById(o.track), o.rev), laps: o.laps, mode: o.mode, entrants: ents, seed, wet: o.wet, difficulty: c.difficulty, cashMul: TIERS[o.tier].mul ** .62, time: 100, grudges: Object.fromEntries(field.map(id => [id, c.rivals[id].grudge])) }, me: at };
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
export interface Result { place: number; of: number; order: { id: string; name: string; time: number; kills: number; you: boolean; out: boolean }[]; lines: Line[]; total: number; points: number; from: number; to: number; contract: boolean; grudges: { id: string; d: number; now: number }[]; debt: number; title: boolean; bestLap: number; time: number; hpBefore: number; hpAfter: number; unlocked: number | null }
export function settle(c: Career, o: Offer, w: World, rep: Report): Result {
  const p = w.cars[rep.me], from = rankOf(c), tier0 = topTier(c), place = p.place, lines: Line[] = []; const st = c.stats;
  lines.push(rep.quit ? { label: 'Gave up, no purse', cash: 0 } : { label: `Purse, ${ordinal(place)}`, cash: o.purse[place - 1] ?? 0 }); const kills = Object.entries(rep.styles).filter(([k]) => k.includes('wreck')).reduce((a, [, s]) => a + s.cash, 0); if (kills) lines.push({ label: `Wrecks ×${p.kills}`, cash: kills }); if (p.styleCash) lines.push({ label: 'Showing off', cash: p.styleCash }); const scrap = p.cash - kills - p.styleCash; if (scrap > 0) lines.push({ label: 'Scraps picked up', cash: scrap });
  const met = rep.met(o.contract); if (met) { lines.push({ label: 'Contract', cash: o.contract.pay }); st.contracts++; }
  const revenge = [...rep.wrecked.keys()].filter(id => c.rivals[id].grudge >= 40).length; if (revenge) lines.push({ label: 'Grudge settled, crowd pays', cash: round50(revenge * 250 * TIERS[o.tier].mul) });
  let total = lines.reduce((a, l) => a + l.cash, 0); let debt = 0; if (c.debt > 0 && --c.debtDue <= 0) { debt = Math.min(c.debt, Math.max(c.money + total, 0)); if (debt < c.debt) debt = Math.min(c.debt, Math.round((c.money + total) * .7)); c.debt -= debt; if (c.debt > 0) c.debtDue = 1; lines.push({ label: 'The lender helps himself', cash: -debt }); total -= debt; }
  c.money = Math.max(0, c.money + total); st.earned += Math.max(0, total); const points = rep.quit ? 0 : o.points[place - 1] ?? 0; c.points += points;
  // the rest of the ladder: those in this race score by it, the others had their own night
  const r = mulberry(hashStr(`${c.seed}:${c.night}:others`)); for (const q of w.cars) if (q.i !== rep.me) c.rivals[q.ent.id].pts += Math.round((o.points[q.place - 1] ?? 0) * .2); for (const v of RIVALS) if (!o.field.includes(v.id)) c.rivals[v.id].pts += Math.round(r() * v.p.skill * 1.5);
  const grudges: Result['grudges'] = []; for (const v of RIVALS) { const g = c.rivals[v.id], before = g.grudge, n = rep.wrecked.get(v.id) ?? 0, h = rep.hurt.get(v.id) ?? 0, was = rep.by.get(v.id) ?? 0; g.grudge = clamp(g.grudge * .82 + n * 24 + h * .16 - was * 14, 0, 100); if (g.grudge < 3) g.grudge = 0; g.wrecks += n; g.lost += was; const d = Math.round(g.grudge - before); if (o.field.includes(v.id) && Math.abs(d) >= 4) grudges.push({ id: v.id, d, now: g.grudge }); }
  const hpBefore = c.cars[c.car].hp, hpAfter = clamp(p.deaths || p.out ? Math.min(.45, p.hp / p.maxHp) : p.hp / p.maxHp, .25, 1); c.cars[c.car].hp = hpAfter;
  st.races++; if (place === 1) st.wins++; if (place <= 3) st.podiums++; st.wrecks += p.kills; st.wrecked += p.deaths; c.market = { spikes: false, overcharge: false, rig: null }; let title = false; if (o.final && place === 1 && !c.champion) { c.champion = true; title = true; } else if (c.champion && o.tier === 3 && place === 1) c.defences++;
  const to = rankOf(c); st.best = Math.min(st.best, to); const t1 = topTier(c); c.night++; makeOffers(c);
  return { place, of: w.cars.length, order: w.classify().map(q => ({ id: q.ent.id, name: q.ent.name, time: q.finishTime, kills: q.kills, you: q.i === rep.me, out: q.out })), lines, total, points, from, to, contract: met, grudges, debt, title, bestLap: p.bestLap, time: p.finishTime || w.raceTime, hpBefore, hpAfter, unlocked: t1 > tier0 ? t1 : null };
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
  for (const r of RIVALS) { const q = s.rivals?.[r.id]; if (q) b.rivals[r.id] = { pts: num(q.pts, 0, 0, 1e6), grudge: num(q.grudge, 0, 0, 100), wrecks: num(q.wrecks, 0, 0), lost: num(q.lost, 0, 0) }; }
  b.market = { spikes: !!s.market?.spikes, overcharge: !!s.market?.overcharge, rig: b.rivals[s.market?.rig] ? s.market.rig : null }; for (const k of Object.keys(b.stats) as (keyof Career['stats'])[]) b.stats[k] = num(s.stats?.[k], b.stats[k], 0); if (s.seen && typeof s.seen === 'object') for (const k of Object.keys(s.seen).slice(0, 50)) b.seen[k] = true; makeOffers(b); return b;
}
export type { Car };
