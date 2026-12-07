<#
.SYNOPSIS
  Builds the native Windows installer (.exe NSIS + .msi) for Jewel City Live (Tauri 2).
.PARAMETER LocalWhisper
  Include native whisper-rs (whisper.cpp) bindings (requires LLVM/Clang + MSVC Build Tools).
#>
param(
  [switch]$LocalWhisper
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== Jewel City Live — Windows Release Build ===" -ForegroundColor Yellow

# 1. Check Node, Rust & Cargo
foreach ($tool in @("node", "npm", "rustc", "cargo")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    Write-Error "Missing required tool: '$tool'. Install Rust (winget install Rustlang.Rustup) and Visual Studio C++ Build Tools, then restart PowerShell."
  }
}

# 2. Verify offline Bible bundles exist
foreach ($pack in @("kjv.json", "asv.json", "bbe.json")) {
  $p = Join-Path $RepoRoot "public\bibles\$pack"
  if (-not (Test-Path $p)) {
    Write-Error "Missing bundled offline Bible pack: $p"
  }
}

# 3. Run unit tests
Write-Host "`n[1/3] Running Vitest suite..." -ForegroundColor Cyan
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. Run TypeScript check + Vite production build
Write-Host "`n[2/3] Building React/TypeScript frontend..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5. Build native Windows Tauri 2 installer (.exe / .msi)
Write-Host "`n[3/3] Packaging Windows Tauri 2 installer..." -ForegroundColor Cyan
if ($LocalWhisper) {
  Write-Host "Enabling native local-whisper (whisper-rs) feature..." -ForegroundColor Green
  npm run tauri build -- --features local-whisper
} else {
  npm run tauri build
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nBuild complete! Installers located in:" -ForegroundColor Green
Write-Host "  $RepoRoot\src-tauri\target\release\bundle\nsis\"
Write-Host "  $RepoRoot\src-tauri\target\release\bundle\msi\"
