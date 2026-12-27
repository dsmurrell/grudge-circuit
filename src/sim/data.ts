export interface CarSpec {
  id: string; name: string; blurb: string; price: number; tier: number;
  mass: number; top: number; accel: number; brake: number; grip: number; turn: number; hp: number; len: number; wid: number;
  engine: 'flat4' | 'v6' | 'v8' | 'diesel' | 'rotary' | 'v12';
}
/** top in m/s, accel/brake/grip in m/s². HUD multiplies speed ×4.4 for km/h drama. */
export const CARS: CarSpec[] = [
  { id: 'gutterball', name: 'Gutterball', blurb: 'Was a hatchback. Is now a decision.', price: 0, tier: 0, mass: 1.0, top: 39, accel: 15, brake: 34, grip: 27, turn: 2.35, hp: 100, len: 3.9, wid: 1.85, engine: 'flat4' },
  { id: 'jackknife', name: 'Jackknife', blurb: 'Light, twitchy, slides if you look at it funny.', price: 3200, tier: 1, mass: 0.95, top: 42.5, accel: 18, brake: 37, grip: 29, turn: 2.6, hp: 105, len: 4.2, wid: 1.85, engine: 'rotary' },
  { id: 'bricklayer', name: 'Bricklayer', blurb: 'Pickup truck. Picks up other cars, mostly on the bonnet.', price: 5800, tier: 1, mass: 1.6, top: 42, accel: 16.5, brake: 34, grip: 28, turn: 2.25, hp: 170, len: 4.9, wid: 2.1, engine: 'diesel' },
  { id: 'widowmaker', name: 'Widowmaker', blurb: 'All engine. The steering wheel is a courtesy.', price: 10500, tier: 2, mass: 1.25, top: 47.5, accel: 20.5, brake: 37, grip: 29.5, turn: 2.35, hp: 135, len: 4.8, wid: 2.0, engine: 'v8' },
  { id: 'switchblade', name: 'Switchblade', blurb: 'Wedge-shaped. So is the hole it leaves.', price: 18500, tier: 3, mass: 1.1, top: 50.5, accel: 23, brake: 42, grip: 33.5, turn: 2.6, hp: 130, len: 4.5, wid: 2.05, engine: 'v6' },
  { id: 'undertaker', name: 'Undertaker', blurb: 'A hearse with ambitions. Plenty of room in the back.', price: 29000, tier: 4, mass: 1.75, top: 50.5, accel: 22, brake: 39, grip: 32, turn: 2.4, hp: 215, len: 5.3, wid: 2.1, engine: 'v8' },
  { id: 'last-word', name: 'Last Word', blurb: 'Nobody has ever described it. They all say the same thing: "red lights, going away."', price: 46000, tier: 5, mass: 1.3, top: 55, accel: 26.5, brake: 46, grip: 37, turn: 2.7, hp: 175, len: 4.7, wid: 2.1, engine: 'v12' },
];
export const carById = (id: string) => CARS.find(c => c.id === id)!;

export type GunId = 'stitcher' | 'boomstick' | 'buzzsaw' | 'needle';
export type SpecialId = 'none' | 'hornet' | 'blackout' | 'gaff';
export type RearId = 'none' | 'mines' | 'slick' | 'afterburn';
export interface GunSpec { id: GunId; name: string; blurb: string; price: number; dmg: number; rate: number; range: number; cone: number; ammo: number; knock: number; spin?: number; pierce?: boolean }
export const GUNS: Record<GunId, GunSpec> = {
  stitcher: { id: 'stitcher', name: 'Stitcher', blurb: 'Hood-mounted machine gun. Honest work.', price: 0, dmg: 1.35, rate: 11, range: 62, cone: 0.075, ammo: 150, knock: 0.12 },
  boomstick: { id: 'boomstick', name: 'Boomstick', blurb: 'Twelve-bore at bumper height. Useless far away, rude up close. Shoves cars sideways.', price: 2600, dmg: 15, rate: 1.55, range: 21, cone: 0.24, ammo: 24, knock: 4.6 },
  buzzsaw: { id: 'buzzsaw', name: 'Buzzsaw', blurb: 'Six barrels. Needs a moment to spin up, then needs ammunition.', price: 9500, dmg: 1.55, rate: 24, range: 55, cone: 0.09, ammo: 320, knock: 0.13, spin: 0.55 },
  needle: { id: 'needle', name: 'Needle', blurb: 'Rail gun. One line, straight through everybody on it. Do not miss.', price: 17500, dmg: 34, rate: 0.75, range: 130, cone: 0.03, ammo: 14, knock: 3.2, pierce: true },
};
export interface SlotSpec { name: string; blurb: string; price: number; ammo: number }
export const SPECIALS: Record<SpecialId, SlotSpec> = {
  none: { name: 'Empty', blurb: '', price: 0, ammo: 0 },
  hornet: { name: 'Hornets', blurb: 'Rockets that lean towards whoever you were looking at.', price: 3800, ammo: 3 },
  blackout: { name: 'Blackout', blurb: 'EMP ring. Kills every engine near you for a second and a half. Best in a crowd.', price: 6400, ammo: 2 },
  gaff: { name: 'Gaff', blurb: 'Harpoon and winch. Hook the car ahead: you go forwards, they go backwards.', price: 8800, ammo: 3 },
};
export const REARS: Record<RearId, SlotSpec> = {
  none: { name: 'Empty', blurb: '', price: 0, ammo: 0 },
  mines: { name: 'Doorstops', blurb: 'Proximity mines. Leave them on the racing line, or in the cash.', price: 1800, ammo: 4 },
  slick: { name: 'Slick', blurb: 'Used gearbox oil. Free spins for everyone behind you.', price: 2400, ammo: 4 },
  afterburn: { name: 'Afterburn', blurb: 'Dumps burning fuel. Shoves you forwards and leaves a wall of fire.', price: 7200, ammo: 3 },
};
export interface Loadout {
  car: string; engine: number; tyres: number; armour: number; // 0..4
  gun: GunId; gunLv: number; special: SpecialId; specialLv: number; rear: RearId; rearLv: number;
  spikes: boolean; paint: number; overcharge?: boolean;
}
export const STOCK = (car = 'gutterball'): Loadout => ({ car, engine: 0, tyres: 0, armour: 0, gun: 'stitcher', gunLv: 0, special: 'none', specialLv: 0, rear: 'none', rearLv: 0, spikes: false, paint: 0 });
