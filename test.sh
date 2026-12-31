#!/bin/sh
# Builds once, then runs every suite at the same time. Logs go to target/logs.
# tests on the real desktop (Show desktop) are separate: see examples/desktop_check.rs, and tests/dialog.mjs (the file dialog).
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.cargo/bin:$PATH"
L=target/logs; mkdir -p $L
CORKBOARD_VERSION=9.9.9 cargo build -j4 --bin corkboard --target-dir target/next >$L/next.log 2>&1 & n=$!
cargo build -j4 >$L/build.log 2>&1 || { grep -A12 '^error' $L/build.log; exit 1; }
wait $n || { grep -A12 '^error' $L/next.log; exit 1; }
cargo test -q --lib >$L/unit.log 2>&1 & a=$!
node tests/notes.mjs target/debug/corkboard.exe target/ui >$L/notes.log 2>&1 & b=$!
node tests/board.mjs target/debug/corkboard.exe target/ui >$L/board.log 2>&1 & c=$!
node tests/update.mjs target/debug/corkboard.exe target/ui >$L/update.log 2>&1 & d=$!
node tests/more.mjs target/debug/corkboard.exe target/ui >$L/more.log 2>&1 & e=$!
node tests/scroll.mjs target/debug/corkboard.exe target/ui >$L/scroll.log 2>&1 & g=$!
node tests/lights.mjs target/debug/corkboard.exe target/ui >$L/lights.log 2>&1 & h=$!
node tests/lists.mjs target/debug/corkboard.exe target/ui >$L/lists.log 2>&1 & k=$!
fail=0
for p in $a $b $c $d $e $g $h $k; do wait $p || fail=1; done
for f in unit notes board update more scroll lights lists; do echo "== $f"; grep -vE '^$|^running|^ok ' $L/$f.log | tail -40; done
exit $fail
