$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm run build
python -m pip install -r requirements.txt
python -m pip install pyinstaller
python -m PyInstaller --clean --noconfirm --distpath dist-desktop --workpath build/desktop desktop.spec
Write-Host "Desktop application created at dist-desktop\BidzyInventory.exe"
