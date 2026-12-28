#!/bin/sh
# Builds a copy to give to someone: dist/Corkboard-<version>.zip. Run test.sh first.
# It has its own target folder, because it's built without this PC's folder names in it.
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.cargo/bin:$PATH"
V=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
HERE=$(cygpath -m "$PWD"); H=$(cygpath -m "$HOME"); w() { echo "$1" | tr / '\\'; }
S=$(printf '\037')
export CARGO_ENCODED_RUSTFLAGS="-Cdlltool=$HERE/tools/dlltool.exe${S}-Clink-arg=-B$HERE/tools/${S}--remap-path-prefix=$(w "$H")=home${S}--remap-path-prefix=$H=home${S}--remap-path-prefix=$(w "$HERE")=corkboard${S}--remap-path-prefix=$HERE=corkboard"
cargo build --release -j6 --bin corkboard --target-dir target/package || exit 1
R=target/package/release
if grep -aqi "$(basename "$H")" $R/corkboard.exe; then echo "This PC's user name is still in the program."; exit 1; fi
D=dist/Corkboard; rm -rf dist/Corkboard "dist/Corkboard-$V.zip"; mkdir -p $D
cp $R/corkboard.exe $D/Corkboard.exe; cp $R/WebView2Loader.dll $D/
sed 's/$/\r/' "READ ME FIRST.txt" > "$D/READ ME FIRST.txt"
powershell -NoProfile -Command "Compress-Archive -Path dist/Corkboard -DestinationPath 'dist/Corkboard-$V.zip'" || exit 1
ls -l "dist/Corkboard-$V.zip"
