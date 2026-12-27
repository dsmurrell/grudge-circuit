# GRUDGE CIRCUIT — design doc (working title)

One line: a filthy little combat-racing league where the money you make hurting people
buys better ways to hurt people, and everybody you hurt remembers.

## What the research said → what we do
| Players' complaint / praise | Decision |
|---|---|
| Death Rally remake: "built on ice", sloppy handling | Grip first. Car goes where you point it; sliding is something you *choose* (handbrake). Glancing walls scrub speed, never stop you. |
| Remake: slow unlocks, grind, weapons feel the same | Something affordable after nearly every race. Every weapon changes *how* you drive. ~35 races to champion. |
| Original: "every race is a choice between saving and spending" | Repairs, upgrades, next car, black market and loans all pull on one wallet. |
| Same tracks over and over | 8 tracks in 6 distinct settings, plus reversed runs, times of day and weather, and 4 event types. |
| Hidden rubber-banding is the #1 combat racer complaint | None on the AI. Catch-up is visible: slipstream, richer pickups at the back, bounty on the leader. Rivals drive the same physics as the player. |
| Can't tell pickups apart | Each has a unique silhouette + colour + sound. |
| No tutorial, no rebinding | First-race coaching, full rebinding, gamepad, touch. |
| art of rally: high camera, car low in frame, zoom with speed | That is the default camera; chase cam is a toggle. |
| Speed is sold by camera/audio, not numbers | FOV kick, look-ahead, trackside detail, audio load layers. |

## Pillars
1. **Feel** – 60 fps, input to motion in one tick, drift → nitro → slingshot loop.
2. **Grudges** – ram or shoot a rival and they come for you; crowd pays for revenge.
3. **The wallet** – greed vs survival, every single race.
4. **Spectacle** – every hit throws sparks, panels, glass, smoke; night, rain, fire.

## Loop
Garage (repair / upgrade / arm / black market) → pick 1 of 3 events (risk ↔ purse) → race
→ results (purse + wrecks + scrap + style + contract) → ladder moves → garage.
Reach #1 on the ladder → 1-v-1 against the reigning champion.

## Race verbs
Steer, gas, brake, handbrake (drift), nitro (earned by drifting, drafting, near misses),
front gun (hold), special (rocket/EMP/…), rear drop (mine/oil/…), ram.

## Engineering
- `src/sim` – pure TypeScript, deterministic, fixed 120 Hz, no DOM/Three. Races can be run
  headless thousands of times for balance and regression tests.
- `src/render` – Three.js WebGPU (WebGL2 fallback), TSL materials, interpolated.
- `src/audio` – recordings + AudioWorklet synthesis, driven by sim events.
- `src/ui` – DOM/CSS.

## Order of work and gates
1. Grey box: one track, one car, handling. *Gate: lap times, drift metrics, telemetry plots, it reads on screen.*
2. AI + combat + damage. *Gate: 6-car headless races finish cleanly; no pile-ups; wins spread by skill.*
3. Career/economy. *Gate: simulated careers hit #1 in 25–45 races, no dead ends.*
4. Art, effects, audio. *Gate: screenshot review of every track; frame budget on High.*
5. UI, onboarding, accessibility, touch, saves.
6. Hardening: soak tests, fallback renderer, low quality, resize, pause, tab switch.
