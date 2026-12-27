import { CARS, carById, GUNS, REARS, SPECIALS, STOCK, type GunId, type Loadout, type RearId, type SpecialId } from '../sim/data'; import { clamp, mulberry } from '../sim/math'; import { RIVALS } from '../sim/rivals'; import { TRACKS, trackById } from '../sim/tracks'; import { Track } from '../sim/track'; import { buy, loadoutOf, newCareer, revive, rivalEntrant, TIERS, type Career, type Upg } from '../sim/career'; import type { Entrant, Mode, RaceConfig, World } from '../sim/world';
import { cleanCard as cleanDriver } from '../sim/crew'; import { PROTOCOL } from './codec'; import { cleanCard, cleanOutcome, cleanState } from './clean'; import { joinRoom, openRoom, type Door, type Trouble, type Wire } from './link';

export interface Opts { kind: 'single' | 'season'; track: string; rev: boolean; mode: Mode; car: string; kit: number; gun: GunId; special: SpecialId; rear: RearId; seats: number; difficulty: 0 | 1 | 2; races: number }
export const OPTS: Opts = { kind: 'season', track: 'neon-mile', rev: false, mode: 'race', car: 'widowmaker', kit: 2, gun: 'stitcher', special: 'hornet', rear: 'mines', seats: 6, difficulty: 1, races: 5 };
export interface Fixture { track: string; rev: boolean; mode: Mode; laps: number; wet: number; tier: number; purse: number[] }
export interface Seat { id: string; name: string; paint: number; ready: boolean; away: boolean; host: boolean; pts: number; car: string }
export type Phase = 'lobby' | 'garage' | 'race' | 'results' | 'final';
export interface Standing { id: string; name: string; pts: number; got: number; place: number; person: boolean }
export interface Outcome { order: { id: string; name: string; time: number; kills: number; out: boolean; person: boolean }[]; mode: Mode; standings: Standing[]; lines: { label: string; cash: number }[]; total: number; hp: number; best: number }
export interface RoomState { phase: Phase; opts: Opts; seats: Seat[]; round: number; next: Fixture | null; left: number }
/** A race, small enough to post to somebody. */
export interface Card { race: number; track: string; rev: boolean; laps: number; mode: Mode; seed: number; wet: number; difficulty: number; cashMul: number; entrants: Entrant[] }
export const POINTS = [10, 7, 5, 3, 2, 1]; const PURSE = [1500, 1150, 900, 720, 580, 480]; const GARAGE = 90;
export const cfgOf = (c: Card): RaceConfig => ({ track: new Track(trackById(c.track), c.rev), laps: c.laps, mode: c.mode, seed: c.seed, wet: c.wet, difficulty: c.difficulty, cashMul: c.cashMul, time: 100, entrants: c.entrants });
const wetFor = (id: string, r: () => number) => { const b = trackById(id).biome; return b === 'city' ? 1 : b === 'docks' ? (r() < .5 ? .7 : .2) : b === 'forest' ? (r() < .4 ? .5 : 0) : b === 'foundry' ? .2 : 0; };
export const cleanName = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 14) || 'Driver';
const oneOf = <T>(x: unknown, all: readonly T[], d: T) => all.includes(x as T) ? x as T : d;
export function cleanOpts(o: any): Opts { const d = OPTS; return { kind: oneOf(o?.kind, ['single', 'season'], d.kind), track: oneOf(o?.track, TRACKS.map(t => t.id), d.track), rev: !!o?.rev, mode: oneOf(o?.mode, ['race', 'elimination', 'hunt'], 'race'), car: oneOf(o?.car, CARS.map(c => c.id), d.car), kit: oneOf(o?.kit, [0, 2, 4], 2), gun: oneOf(o?.gun, Object.keys(GUNS) as GunId[], d.gun), special: oneOf(o?.special, Object.keys(SPECIALS) as SpecialId[], d.special), rear: oneOf(o?.rear, Object.keys(REARS) as RearId[], d.rear), seats: oneOf(o?.seats, [0, 4, 6], 6), difficulty: oneOf(o?.difficulty, [0, 1, 2], 1), races: oneOf(o?.races, [3, 5, 8], 5) }; }

/** Everything a garage button can do to a season's car. The host runs it, so nobody can shop for free. */
export function shopDo(c: Career, what: string): boolean {
  const [k, a, b] = what.split(':'); const has = (o: object) => Object.hasOwn(o, a);
  switch (k) {
    case 'upg': return ['engine', 'tyres', 'armour'].includes(a) && buy.upgrade(c, a as Upg); case 'repair': return buy.repair(c); case 'spikes': return buy.spikes(c); case 'overcharge': return buy.overcharge(c);
    case 'gun': return has(GUNS) && buy.gun(c, a as GunId); case 'special': return a !== 'none' && has(SPECIALS) && buy.special(c, a as SpecialId); case 'rear': return a !== 'none' && has(REARS) && buy.rear(c, a as RearId);
    case 'car': return CARS.some(q => q.id === a) && buy.car(c, a); case 'sell': return Object.hasOwn(c.cars, a) && buy.sell(c, a); case 'drive': if (!Object.hasOwn(c.cars, a)) return false; c.car = a; return true;
    case 'paint': { const n = +a; if (!Number.isInteger(n) || n < 0 || n > 11) return false; c.cars[c.car].paint = n; return true; }
    case 'fit': { const own = a === 'gun' ? c.guns : a === 'special' ? c.specials : a === 'rear' ? c.rears : null; if (!own || !Object.hasOwn(own, b)) return false; (c as any)[a] = b; return true; }
  } return false;
}
export function fixture(o: Opts, round: number, seed: number): Fixture {
  const r = mulberry(seed + round * 977), tier = clamp(Math.floor(round / o.races * 4), 0, 3), early: string[] = []; for (let i = 0; i < round; i++) early.push(fixture(o, i, seed).track);
  let pool = TRACKS.filter(t => t.tier <= tier + 1 && !early.includes(t.id)); if (!pool.length) pool = TRACKS.filter(t => t.id !== early[early.length - 1]); const t = pool[Math.floor(r() * pool.length)], x = r(), mode: Mode = round < 1 || round === o.races - 1 ? 'race' : x < .6 ? 'race' : x < .8 ? 'elimination' : 'hunt';
  return { track: t.id, rev: r() < .3 && !t.ramps?.length, mode, laps: t.laps, wet: wetFor(t.id, r), tier, purse: PURSE.map(p => Math.round(p * TIERS[tier].mul * .9 / 10) * 10) };
}
interface Member { id: string; key: string; name: string; paint: number; ready: boolean; pts: number; wire: Wire | null; career: Career; bot: boolean; loaded: boolean; card?: unknown }
export interface SeasonSave { v: 1; opts: Opts; round: number; seed: number; members: { id: string; key: string; name: string; pts: number; career: Career; bot: boolean }[]; bots: Record<string, number> }

/** What the screens talk to, whether you are hosting or not. */
export interface Room { code: string; hosting: boolean; me: string; state: RoomState; career: Career | null; outcome: Outcome | null; ready(on: boolean): void; shop(what: string): void; leave(): void }
export interface Hooks { /** drivers to put on the ladder */ cards(c: unknown[]): void; change(): void; start(card: Card, me: number): void; career(ok: boolean, what: string): void; events(e: any[]): void; fast(b: ArrayBuffer, car: number): void; dropped(car: number, name: string): void; note(s: string): void; end(why: string): void; go(): void }

export class HostRoom implements Room {
  hosting = true; me = 'h'; code = ''; outcome: Outcome | null = null; private door: Door | null = null; private m: Member[] = []; private opts: Opts; private phase: Phase = 'lobby'; private round = 0; private seed = Math.random() * 2 ** 31 | 0; private bots: Record<string, number> = {}; private race = 0; private card: Card | null = null; private due = 0; private nid = 1; private clock = 0; private began = false;
  constructor(private h: Hooks, name: string, key: string, paint: number, opts: Opts, private save: (s: SeasonSave | null) => void, from?: SeasonSave, private driver: unknown = null) {
    this.opts = cleanOpts(opts); if (from) { this.opts = { ...cleanOpts(from.opts), kind: 'season' }; this.round = from.round; this.seed = from.seed; this.bots = from.bots; this.m = from.members.map(q => ({ ...q, paint: 0, ready: false, wire: null, loaded: false, career: revive(q.career) ?? this.fresh(q.name, 0) })); this.nid = 1 + Math.max(0, ...this.m.map(q => +q.id.slice(1) || 0)); this.began = true; }
    const mine = this.m.find(q => q.id === 'h'); if (mine) mine.name = name; else this.m.unshift(this.member('h', key, name, paint, null)); this.clock = window.setInterval(() => this.second(), 1000);
  }
  async open(code: string) { this.door = await openRoom(code, w => this.knock(w), t => this.h.note(t === 'offline' ? 'Lost touch with the invite service. People already here are fine.' : 'Someone could not connect.')); this.code = code; }
  private fresh(name: string, paint: number) { const c = newCareer(this.seed, this.opts.difficulty, name); c.money = 1500; c.cars[c.car].paint = clamp(paint | 0, 0, 11); return c; }
  private member(id: string, key: string, name: string, paint: number, wire: Wire | null): Member { return { id, key, name, paint: clamp(paint | 0, 0, 11), ready: false, pts: 0, wire, career: this.fresh(name, paint), bot: false, loaded: false }; }
  private get here() { return this.m.filter(q => q.id === 'h' || q.wire); }
  get career() { return this.opts.kind === 'season' ? this.m.find(q => q.id === 'h')!.career : null; }
  get state(): RoomState { return { phase: this.phase, opts: this.opts, round: this.round, next: this.opts.kind === 'season' && this.round < this.opts.races ? fixture(this.opts, this.round, this.seed) : null, left: this.phase === 'garage' ? Math.max(0, this.due) : 0, seats: this.m.filter(q => q.id === 'h' || q.wire || this.began && this.opts.kind === 'season').map(q => ({ id: q.id, name: q.name, paint: q.paint, ready: q.ready, away: q.id !== 'h' && !q.wire, host: q.id === 'h', pts: q.pts, car: q.career.car })) }; }
  private tell(m: unknown) { for (const q of this.m) q.wire?.say(m); }
  private share() { this.tell({ t: 'room', s: this.state }); this.h.change(); }
  private give(q: Member, ok = true, what = '') { if (q.id === 'h') this.h.career(ok, what); else q.wire?.say({ t: 'career', c: q.career, ok, what }); }
  private knock(w: Wire) {
    let q: Member | null = null; const out = (why: string) => { w.say({ t: 'bye', why }); setTimeout(() => w.close(), 300); }; const patience = setTimeout(() => { if (!q) w.close(); }, 8000);
    w.onSay = m => { if (!m || typeof m !== 'object') return; if (!q) {
        if (m.t !== 'hello') return; clearTimeout(patience); if (m.v !== PROTOCOL) return out('version'); const key = typeof m.key === 'string' ? m.key.slice(0, 40) : '', old = key ? this.m.find(z => z.key === key && z.id !== 'h') : undefined;
        if (old) { const stale = old.wire; old.wire = null; stale?.close(); q = old; q.wire = w; q.ready = q.loaded = false; } else { if (this.here.length >= 6) return out('full'); if (this.m.length >= 6) { const i = this.m.findIndex(z => z.id !== 'h' && !z.wire); this.m.splice(i, 1); } let name = cleanName(m.name); for (let n = 2; this.m.some(z => z.name === name); n++) name = `${cleanName(m.name).slice(0, 11)} ${n}`; const used = new Set(this.m.map(z => z.paint)); let paint = clamp(+m.paint | 0, 0, 11); /* tell-apart colours: keep theirs if it is free */ for (let k = 0; k < 12 && used.has(paint); k++) paint = (paint + 1) % 12; q = this.member('g' + this.nid++, key, name, paint, w); if (this.began && this.opts.kind === 'season') { const c = q.career; c.money += Math.round([0, 1300, 3200, 6200, 10500, 15000, 20000, 26000][Math.min(7, this.round)]); } this.m.push(q); }
        w.say({ t: 'welcome', me: q.id, name: q.name }); q.card = cleanDriver(m.card) ?? undefined; const known = [this.driver, ...this.m.filter(z => z !== q && z.wire).map(z => z.card)].filter(Boolean); if (known.length) w.say({ t: 'cards', c: known }); if (q.card) { this.h.cards([q.card]); for (const z of this.m) if (z !== q) z.wire?.say({ t: 'cards', c: [q.card] }); } this.give(q); this.share(); this.h.note(`${q.name} is here.`); return;
      } if (q.wire === w) this.heard(q, m); };
    w.onFast = b => { if (q?.wire === w && this.card && q.loaded) this.h.fast(b, this.carOf(q.id)); };
    w.onGone = () => { if (!q || q.wire !== w) return; q.wire = null; q.ready = false; if (this.card) this.h.dropped(this.carOf(q.id), q.name); if (!(this.began && this.opts.kind === 'season') && !this.card) this.m = this.m.filter(z => z !== q); this.h.note(`${q.name} left.`); this.share(); this.check(); };
  }
  private heard(q: Member, m: any) { if (m.t === 'ready') { q.ready = !!m.on; this.share(); this.check(); } else if (m.t === 'shop' && typeof m.what === 'string' && m.what.length < 60) this.trade(q, m.what); else if (m.t === 'loaded' && m.race === this.race) { q.loaded = true; this.check(); } }
  private trade(q: Member, what: string) { if (this.phase !== 'garage') return; const ok = shopDo(q.career, what); if (ok) this.store(); this.give(q, ok, what); }
  carOf(id: string) { return this.card ? this.card.entrants.findIndex(e => e.id === id) : -1; }
  ready(on: boolean) { const q = this.m.find(z => z.id === 'h')!; q.ready = on; this.share(); this.check(); }
  shop(what: string) { this.trade(this.m.find(z => z.id === 'h')!, what); }
  options(o: Partial<Opts>) { if (this.phase !== 'lobby' || this.began && this.opts.kind === 'season') return; this.opts = cleanOpts({ ...this.opts, ...o }); this.share(); }
  /** The host starts things off; after that a season moves when everyone is ready or the clock runs out. */
  begin() { if (this.phase !== 'lobby') return; if (this.opts.kind === 'single') { this.launch(); return; } if (!this.began) { this.began = true; for (const q of this.m) { q.pts = 0; q.career = this.fresh(q.name, q.paint); } } this.toGarage(); }
  private toGarage() { this.phase = 'garage'; this.due = GARAGE; this.card = null; for (const q of this.m) { q.ready = false; this.give(q); } this.store(); this.share(); }
  private second() { if (this.phase === 'garage' && this.here.some(q => q.ready)) { if (--this.due <= 0) this.launch(); else if (this.due % 5 === 0 || this.due < 10) this.share(); } }
  private waiting = 0;
  private check() { if (this.phase === 'garage' && this.here.every(q => q.ready)) this.launch(); else if (this.phase === 'race' && this.waiting && this.here.filter(q => this.carOf(q.id) >= 0).every(q => q.loaded)) this.release(); }
  private launch() {
    const o = this.opts, season = o.kind === 'season', r = mulberry(this.seed + this.round * 31 + this.race * 7), f: Fixture = season ? fixture(o, this.round, this.seed) : { track: o.track, rev: o.rev, mode: o.mode, laps: trackById(o.track).laps, wet: wetFor(o.track, r), tier: 1, purse: PURSE }; const people = this.here;
    const kit: Loadout = { ...STOCK(o.car), engine: o.kit, tyres: o.kit, armour: o.kit, gun: o.gun, gunLv: o.kit >> 1, special: o.special, rear: o.rear }; const ents: Entrant[] = people.map(q => season ? { id: q.id, name: q.name, loadout: loadoutOf(q.career), human: true, hp: q.career.cars[q.career.car].hp } : { id: q.id, name: q.name, loadout: { ...kit, paint: q.paint }, human: true });
    const pick = [...RIVALS].map(x => ({ x, k: season && this.bots[x.id] !== undefined ? -1 : mulberry(this.seed + x.id.length * 91 + x.id.charCodeAt(0) * 7 + x.id.charCodeAt(1))() })).sort((a, b) => a.k - b.k).slice(0, Math.max(0, o.seats - people.length)); if (ents.length + pick.length < 2) pick.push({ x: RIVALS[4], k: 0 }); for (const { x } of pick) { const e = rivalEntrant(x, f.tier, o.difficulty); if (!season) e.loadout = { ...kit, paint: e.loadout.paint }; else this.bots[x.id] ??= 0; ents.push(e); }
    const pts = (e: Entrant) => this.m.find(q => q.id === e.id)?.pts ?? this.bots[e.id] ?? 0, order = ents.map(e => ({ e, k: r() })).sort((a, b) => (season ? pts(a.e) - pts(b.e) : 0) || a.k - b.k).map(z => z.e); // whoever is behind starts in front
    this.race = this.race % 250 + 1; this.card = { race: this.race, track: f.track, rev: f.rev, laps: f.laps, mode: f.mode, seed: r() * 2 ** 31 | 0, wet: f.wet, difficulty: 1, cashMul: TIERS[f.tier].mul ** .62, entrants: order }; this.phase = 'race'; for (const q of this.m) { q.loaded = false; q.ready = false; }
    for (const q of people) q.wire?.say({ t: 'start', card: this.card, me: this.carOf(q.id) }); this.share(); clearTimeout(this.waiting); this.waiting = window.setTimeout(() => this.release(), 25000); this.h.start(this.card, this.carOf('h'));
  }
  loaded() { this.m.find(q => q.id === 'h')!.loaded = true; this.check(); }
  private release() { if (!this.waiting) return; if (!this.m.find(q => q.id === 'h')!.loaded) { clearTimeout(this.waiting); this.waiting = window.setTimeout(() => this.release(), 1000); return; } clearTimeout(this.waiting); this.waiting = 0; for (const q of this.m) if (q.wire && !q.loaded && this.carOf(q.id) >= 0) this.h.note(`Starting without ${q.name}, who is still loading.`); this.h.go(); }
  cast(state: (me: number) => ArrayBuffer) { for (const q of this.m) if (q.wire && q.loaded) { const i = this.carOf(q.id); if (i >= 0) q.wire.fast(state(i)); } }
  events(e: unknown[]) { if (e.length) for (const q of this.m) if (q.wire && q.loaded) q.wire.say({ t: 'ev', race: this.race, e }); }
  /** The race is over: pay everyone, add up the points. */
  settle(w: World) {
    const f = this.opts.kind === 'season' ? fixture(this.opts, this.round, this.seed) : null, order = w.classify(), got = new Map<string, number>(); order.forEach((c, i) => got.set(c.ent.id, POINTS[i] ?? 0)); const person = (id: string) => this.m.some(q => q.id === id); const base = { mode: w.cfg.mode, order: order.map(c => ({ id: c.ent.id, name: c.ent.name, time: c.finishTime, kills: c.kills, out: c.out, person: person(c.ent.id) })) };
    for (const c of w.cars) { const q = this.m.find(z => z.id === c.ent.id); if (q) q.pts += got.get(q.id)!; else this.bots[c.ent.id] = (this.bots[c.ent.id] ?? 0) + got.get(c.ent.id)!; }
    const racing = new Set(w.cars.map(c => c.ent.id)); const standings: Standing[] = [...this.m.map(q => ({ id: q.id, name: q.name, pts: q.pts, got: got.get(q.id) ?? 0, place: 0, person: true })), ...Object.entries(this.bots).filter(([id]) => f || racing.has(id)).map(([id, pts]) => ({ id, name: RIVALS.find(x => x.id === id)?.name ?? id, pts, got: got.get(id) ?? 0, place: 0, person: false }))].sort((a, b) => b.pts - a.pts); standings.forEach((s, i) => { s.place = i + 1; });
    this.phase = 'results'; const last = !!f && this.round + 1 >= this.opts.races; if (f) this.round++;
    for (const q of this.m) { const c = w.cars.find(z => z.ent.id === q.id), lines: Outcome['lines'] = []; let total = 0; if (c && f) { const purse = f.purse[c.place - 1] ?? 0; lines.push({ label: 'Purse', cash: purse }); if (c.cash) lines.push({ label: 'Wrecks, scraps and showing off', cash: Math.round(c.cash) }); total = purse + Math.round(c.cash); q.career.money += total; const o = q.career.cars[q.career.car]; o.hp = clamp(c.deaths || c.out ? Math.min(.45, c.hp / c.maxHp) : c.hp / c.maxHp, .25, 1); } else if (f && !last) { total = f.purse[5]; q.career.money += total; lines.push({ label: 'Missed it, sympathy money', cash: total }); }
      q.career.market = { spikes: false, overcharge: false, rig: null }; q.ready = false; const out: Outcome = { ...base, standings, lines, total, hp: q.career.cars[q.career.car].hp, best: c && isFinite(c.bestLap) ? c.bestLap : 0 }; if (q.id === 'h') this.outcome = out; else q.wire?.say({ t: 'over', o: out }); }
    this.card = null; if (last) { this.phase = 'final'; this.save(null); } else this.store(); this.share();
  }
  /** On from the results: to the garage in a season, back to the lobby otherwise. */
  next() { if (this.phase === 'results' && this.opts.kind === 'season') this.toGarage(); else if (this.phase === 'results' || this.phase === 'final') { if (this.phase === 'final') { this.round = 0; this.began = false; this.bots = {}; this.seed = Math.random() * 2 ** 31 | 0; for (const q of this.m) { q.pts = 0; q.career = this.fresh(q.name, q.paint); } this.m = this.here; } this.phase = 'lobby'; for (const q of this.m) q.ready = false; this.share(); } }
  private store() { if (this.opts.kind === 'season' && this.began) this.save({ v: 1, opts: this.opts, round: this.round, seed: this.seed, bots: this.bots, members: this.m.map(({ id, key, name, pts, career, bot }) => ({ id, key, name, pts, career, bot })) }); }
  leave() { clearInterval(this.clock); clearTimeout(this.waiting); this.waiting = 0; this.tell({ t: 'bye', why: 'host' }); for (const q of this.m) { const w = q.wire; q.wire = null; w?.close(); } this.door?.close(); this.door = null; }
}

export class GuestRoom implements Room {
  hosting = false; me = ''; outcome: Outcome | null = null; career: Career | null = null; state: RoomState = { phase: 'lobby', opts: OPTS, seats: [], round: 0, next: null, left: 0 }; private w: Wire | null = null; private race = 0;
  constructor(private h: Hooks, public code: string) {}
  async open(name: string, key: string, paint: number, card: unknown = null): Promise<void> {
    const w = this.w = await joinRoom(this.code); w.onGone = () => { if (this.w === w) { this.w = null; this.h.end('lost'); } }; w.onFast = b => this.h.fast(b, -1);
    await new Promise<void>((ok, no) => { const t = setTimeout(() => { this.leave(); no('blocked'); }, 10000); w.onSay = m => { if (!m || typeof m !== 'object') return; switch (m.t) {
      case 'welcome': clearTimeout(t); this.me = String(m.me).slice(0, 8); ok(); break; case 'cards': if (Array.isArray(m.c)) this.h.cards(m.c.slice(0, 6)); break; case 'room': this.state = cleanState(m.s); this.h.change(); break; case 'career': { const c = revive(m.c); if (c) this.career = c; this.h.career(!!m.ok, String(m.what ?? '')); break; }
      case 'start': { const c = cleanCard(m.card); if (!c || !(Number.isInteger(m.me) && c.entrants[m.me])) break; this.race = c.race; this.outcome = null; this.h.start(c, m.me); break; } case 'ev': if (m.race === this.race && Array.isArray(m.e)) this.h.events(m.e); break; case 'over': this.outcome = cleanOutcome(m.o); this.h.change(); break;
      case 'bye': clearTimeout(t); this.w = null; w.close(); no(m.why); this.h.end(String(m.why)); break; } }; w.say({ t: 'hello', v: PROTOCOL, name, key, paint, card }); });
  }
  loaded() { this.w?.say({ t: 'loaded', race: this.race }); } fast(b: ArrayBuffer) { this.w?.fast(b); }
  ready(on: boolean) { this.w?.say({ t: 'ready', on }); } shop(what: string) { this.w?.say({ t: 'shop', what }); }
  leave() { const w = this.w; this.w = null; w?.close(); }
}
export const troubleText = (t: Trouble | string) => ({ 'no-room': 'There is no room with that code. The host may have closed it.', blocked: 'Found the room, but could not connect to the host. One of the two networks is blocking direct connections. Try a phone hotspot.', offline: 'Could not reach the invite service. Check your connection, and that a firewall or blocker is not stopping this browser.', taken: 'That code is in use. Try again.', full: 'That room already has six drivers.', version: 'The host has a different version of the game. Both of you should reload the page.', host: 'The host closed the room.', lost: 'Lost the connection to the host.' } as Record<string, string>)[t] ?? 'Something went wrong with the connection. Try again.';
export { carById };
