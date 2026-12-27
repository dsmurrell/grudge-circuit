#!/bin/sh
# six careers batches side by side
for a in "2 .55 1 1" "2 .75 1 10" "2 .9 1 20" "2 .5 0 30" "2 .8 2 40" "2 .3 1 50"; do sh tools/ts.sh tools/careers.ts $a & done; wait
