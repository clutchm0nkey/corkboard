# Run once per PC, and again after updating Rust. Uses only official Rust components.
$ErrorActionPreference = 'Stop'
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
rustup component add llvm-tools
$bin = Join-Path (rustc --print sysroot) 'lib\rustlib\x86_64-pc-windows-gnu\bin'
New-Item -ItemType Directory -Force "$PSScriptRoot\tools" | Out-Null
Copy-Item "$bin\llvm-ar.exe" "$PSScriptRoot\tools\dlltool.exe" -Force
Copy-Item "$bin\rust-lld.exe" "$PSScriptRoot\tools\ld.exe" -Force
'Ready. Build with: cargo build --release'
