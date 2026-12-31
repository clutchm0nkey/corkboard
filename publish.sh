#!/bin/sh
# Puts the package that package.sh made on GitHub. EVERY COPY OF CORKBOARD INSTALLS IT BY ITSELF.
# The package itself is tested first. Push the source separately.   ./publish.sh [--test-only]
cd "$(dirname "$0")" || exit 1
R=clutchm0nkey/corkboard; GH="/c/Program Files/GitHub CLI/gh.exe"
V=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1); Z=dist/Corkboard-$V.zip; L=target/logs; mkdir -p $L
grep -qx "version=$V" dist/latest.txt && [ -f "$Z" ] && dist/Corkboard/Corkboard.exe --is-version "$V" && cmp -s dist/corkboard.exe dist/Corkboard/Corkboard.exe || { echo "Run package.sh first: dist doesn't hold version $V."; exit 1; }
P=""; for s in notes board update more scroll lights lists; do node tests/$s.mjs dist/Corkboard/Corkboard.exe target/ui > $L/pkg-$s.log 2>&1 & P="$P $!"; done
bad=0; for p in $P; do wait $p || bad=1; done
for s in notes board update more scroll lights lists; do echo "$s: $(grep -c '^ok' $L/pkg-$s.log) ok"; grep -v '^ok' $L/pkg-$s.log; done
[ $bad = 0 ] || { echo "Not published: a test failed."; exit 1; }
[ "$1" = --test-only ] && exit 0
GH_TOKEN=$("$GH" auth token --user clutchm0nkey) || exit 1; export GH_TOKEN
"$GH" release create "v$V" dist/latest.txt dist/corkboard.exe "$Z" --repo $R --title "Corkboard $V" --notes-file docs/notes.md || exit 1
# What a copy of Corkboard will see.
D=https://github.com/$R/releases/latest/download
for i in 1 2 3 4 5 6; do curl -sL $D/latest.txt | cmp -s - dist/latest.txt && break; sleep 5; done
curl -sL $D/latest.txt | cmp - dist/latest.txt && curl -sL $D/corkboard.exe | cmp - dist/corkboard.exe && echo "Published $V, and it downloads correctly."
