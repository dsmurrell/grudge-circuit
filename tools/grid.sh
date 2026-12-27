#!/bin/bash
# grid.sh out.png WxH prefix a b c d : 2x2 sheet of shots
cd "$(dirname "$0")/../shots"; o=$1; w=$2; p=$3; shift 3
ffmpeg -v error -y $(for i in "$@"; do echo -i $p$i.png; done) -filter_complex "[0]scale=$w[a];[1]scale=$w[b];[2]scale=$w[c];[3]scale=$w[d];[a][b]hstack[x];[c][d]hstack[y];[x][y]vstack" $o
