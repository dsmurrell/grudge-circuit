#!/bin/sh
# contact sheet of every track: tools/sheet.sh out.png [secs] [extra query]
s=${2:-9}; x=$3; set -- "$1"; for t in rust-basin dockyard-9 black-pines neon-mile whiteout-pass devils-cut the-foundry the-bowl; do set -- "$@" "shots/_$t.png|t=$t$x|$s|1280x720"; done; out=$1; shift
node tools/shot.mjs "$1" "$2" "$3" "$4" & node tools/shot.mjs "$5" "$6" "$7" "$8" & wait
ffmpeg -v error -y $(for t in rust-basin dockyard-9 black-pines neon-mile whiteout-pass devils-cut the-foundry the-bowl; do echo "-i shots/_$t.png"; done) -filter_complex "[0][1]hstack[a];[2][3]hstack[b];[4][5]hstack[c];[6][7]hstack[d];[a][b][c][d]vstack=4" $out
