# The long game

Before: after the title (race 44 to 49) simulated players met nothing new for 70 races, and cash piled up to $900k.

Rules we hold to: no streaks to lose, no timers that punish time away, no pay, every rule shown before it is chosen.

| Part | Job |
|---|---|
| Friends as rivals (`sim/crew.ts`) | One race in each night's offers has a friend in it. In later seasons a friend in the top five is the title fight |
| Seasons and heat (`sim/legacy.ts`) | Restart the climb with a new rule, so money matters again |
| Feats, 170 steps | Small goals across cars, tracks and weapons |
| Nemesis | One at a time, ends after you beat them three times. Grudges now fade |
| Title attempts | Each loss leaves the champion's car 10% weaker, to half at most, and slightly slower, so nobody is stuck |

Measured with `sh tools/ts.sh tools/engage.ts <kind> <seed> <races>` (one player) and `tools/crew.ts <seed> <races> <swap every> <kinds>` (friends).

Limits: simulated players measure pace, variety and fairness. They cannot tell us whether it is fun.
