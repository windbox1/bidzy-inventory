param([ValidateSet("x64", "x86")][string]$Architecture = "x64")
$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$iscc = Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe"
if (-not (Test-Path -LiteralPath $iscc)) { throw "Inno Setup 6 was not found." }
if ($Architecture -eq "x64") {
    $exe = Join-Path $projectRoot "dist\BidzyInventory.exe"
    $script = Join-Path $projectRoot "installer\BidzyInventory-x64.iss"
} else {
    $exe = Join-Path $projectRoot "dist-desktop-x86\BidzyInventory.exe"
    $script = Join-Path $projectRoot "installer\BidzyInventory-x86.iss"
}
if (-not (Test-Path -LiteralPath $exe)) { throw "The $Architecture executable is missing: $exe" }
& $iscc $script
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed with exit code $LASTEXITCODE" }
