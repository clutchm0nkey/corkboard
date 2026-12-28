#!/bin/sh
# Builds once, then runs every suite at the same time. Logs go to target/logs.
# tests on the real desktop (Show desktop) are separate: see examples/desktop_check.rs.
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.cargo/bin:$PATH"
L=target/logs; mkdir -p $L
cargo build -j6 >$L/build.log 2>&1 || { grep -A12 '^error' $L/build.log; exit 1; }
cargo test -q --lib >$L/unit.log 2>&1 & a=$!
node tests/notes.mjs target/debug/corkboard.exe target/ui >$L/notes.log 2>&1 & b=$!
node tests/board.mjs target/debug/corkboard.exe target/ui >$L/board.log 2>&1 & c=$!
fail=0
for p in $a $b $c; do wait $p || fail=1; done
for f in unit notes board; do echo "== $f"; grep -vE '^$|^running|^ok ' $L/$f.log | tail -40; done
exit $fail
