# Grudge Circuit

Combat racing in the browser. Win money, buy violence, climb the ladder. Everyone you wreck remembers.

Eight tracks, seven cars, seventeen rivals with long memories, and a career that ends in a one-on-one title fight. Also quick races and a new race every day. It is single player, needs no server, and saves in the browser.

## Run it

    npm install
    npm run dev        # http://127.0.0.1:5199
    npm run build      # type-check, then write dist/
    npm run preview    # serve dist/ at http://127.0.0.1:5198

To publish, upload `dist/` to any static host. It works from a sub-folder. Use HTTPS: WebGPU and the live engine sound need it. Browsers without WebGPU use WebGL2.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Accelerate, brake | W S or arrows | RT, LT |
| Steer | A D or arrows | Left stick |
| Handbrake (drift) | Space | A |
| Nitro | Shift | X |
| Gun, special, rear drop | J K L or X C Z | RB, Y, B |
| Camera | V | R3 |
| Back on the road | R | View |
| Pause | Esc or P | Menu |

Everything can be changed in Settings. Touch controls appear on phones and tablets.

## Test it

    npm run check                      # types, simulation, career and save tests
    node tools/e2e.mjs all             # every screen and mode in real Chrome (dev server must be running)
    sh tools/careers.sh                # twelve whole careers, for balance
    node tools/drive.mjs               # a bot plays a full race through real key presses
    node tools/listen.mjs && python3 tools/mix.py shots/mix   # record and measure the live audio mix

## Where things are

- `src/sim`: the race and the career. Plain TypeScript, no graphics, same result every time for the same seed.
- `src/render`: three.js, cars, tracks and effects, all built in code.
- `src/audio`, `public/engine-worklet.js`: the mixer and the live engine model.
- `src/ui`: screens and in-race display.
- `tools`: builds the sounds and music, balance simulations, browser tests.
- `docs/DESIGN.md`: why it plays the way it does. `docs/SOUNDS.md`: every recording and its licence.

`.npmrc` blocks install scripts and pins exact versions.

## Racing friends

*Race friends* on the title screen opens a room with an invite link. Up to six people, one race or a season with a garage between races.

- The host's browser runs the race and is the referee. Nobody needs a server of ours: PeerJS's free service introduces the browsers, then they talk directly (`src/net/link.ts`).
- Guests run the same simulation slightly ahead of the host and replay from each update (`src/net/play.ts`, `codec.ts`). Bump `PROTOCOL` when the simulation or the messages change.
- Rooms, seasons, money and points live with the host (`src/net/room.ts`). Everything a guest receives is checked in `src/net/clean.ts`.
- The host can hide the tab; closing it ends the room. A season is saved in the host's browser.
- Tests: `tests/net.test.ts` (simulated bad connections), `node tools/e2e.mjs friends` (no internet needed) and `internet` (real connection).

## Friends in your career

Your friends' drivers join your ladder and race you while they are away: their car, their guns, and a driving style measured from how they really race. There is no server. Drivers are swapped automatically when you share a room, or with the link under Garage, Friends. A link holds a driver name, car, style, rank, this week's scores and who wrecked whom, and nothing else.

- Wrecks in one game are told to the other the next time you swap, and can be paid back.
- A bounty lasts a week and each other friend can collect it once.
- This week: three races, identical for everyone, new every Monday. Scores live in each player's browser, so they are friendly rather than cheat-proof.
- After a title, the ladder restarts with a rule and a difficulty you choose. Feats, perks and friends carry over.
