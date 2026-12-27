#!/bin/sh
f=$1; shift; o=${TMPDIR:-/tmp}/gc-$(basename "$f" .ts)-$$.mjs
npx --no-install rolldown "$f" --platform node -o "$o" >/dev/null && node "$o" "$@"; r=$?; rm -f "$o"; exit $r
