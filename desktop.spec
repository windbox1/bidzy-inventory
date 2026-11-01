from PyInstaller.utils.hooks import collect_all
from pathlib import Path
# Never embed a previously built Windows executable inside another executable.
datas=[(str(item),f'dist/{item.name}' if item.is_dir() else 'dist') for item in Path('dist').iterdir() if item.suffix.lower()!='.exe']
hiddenimports=[]
for package in ('uvicorn','webview','fastapi','sqlalchemy'):
    package_datas,binaries,imports=collect_all(package);datas+=package_datas;hiddenimports+=imports
a=Analysis(['desktop.py'],pathex=[],binaries=[],datas=datas,hiddenimports=hiddenimports,hookspath=[],runtime_hooks=[],excludes=[],noarchive=False)
pyz=PYZ(a.pure)
exe=EXE(pyz,a.scripts,a.binaries,a.datas,[],name='BidzyInventory',debug=False,bootloader_ignore_signals=False,strip=False,upx=True,console=False,icon='public/bidzy-icon.ico')
