#!/bin/sh
# whole careers side by side. negative skill = keyboard human with that reaction time
for a in "2 -.2 1 1" "2 -.15 1 10" "2 .9 1 20" "2 -.25 0 30" "2 -.15 2 40" "2 .75 1 50"; do sh tools/ts.sh tools/careers.ts $a & done; wait
