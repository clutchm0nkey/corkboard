#!/bin/sh
# Fetches real files of the rarer picture types into target/samples, from other projects' own test files.
#   sh tests/samples.sh && cargo test --lib -- --ignored real_files --nocapture
cd "$(dirname "$0")/.." || exit 1; mkdir -p target/samples; cd target/samples || exit 1
G=https://raw.githubusercontent.com
get() { [ -s "$1" ] || curl -sfL --max-time 40 -o "$1" "$G/$2" || { rm -f "$1"; echo "couldn't fetch $1"; }; }
get a.jxl libjxl/conformance/master/testcases/bicycles/input.jxl &
get a.jp2 uclouvain/openjpeg-data/master/input/conformance/file1.jp2 &
get a.psd psd-tools/psd-tools/main/tests/psd_files/layers/pixel-layer.psd &
get b.psd psd-tools/psd-tools/main/tests/psd_files/colormodes/4x4_8bit_cmyk.psd &
get a.nef letmaik/rawpy/main/test/iss030e122639.NEF &
get a.cr2 letmaik/rawpy/main/test/RAW_CANON_40D_SRAW_V103.CR2 &
wait
