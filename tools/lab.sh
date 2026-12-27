#!/bin/sh
# Bulk races, one process per pair of tracks. usage: tools/lab.sh <races> [verbose]
o=${TMPDIR:-/tmp}/gc-lab-$$; npx --no-install rolldown tools/lab.ts --platform node -o $o.mjs >/dev/null || exit 1
echo "track               fin      lap      race     wrecks   wallHit  spread   leadChg  rankErr  us/step"
for t in rust-basin,dockyard-9 black-pines,neon-mile whiteout-pass,devils-cut the-foundry,the-bowl; do node $o.mjs $1 $t $2 > $o.$t & done; wait; cat $o.*,*; rm -f $o*
