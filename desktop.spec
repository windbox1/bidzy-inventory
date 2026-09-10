from PyInstaller.utils.hooks import collect_all
datas=[('dist','dist')]
hiddenimports=[]
for package in ('uvicorn','webview','fastapi','sqlalchemy'):
    package_datas,binaries,imports=collect_all(package);datas+=package_datas;hiddenimports+=imports
a=Analysis(['desktop.py'],pathex=[],binaries=[],datas=datas,hiddenimports=hiddenimports,hookspath=[],runtime_hooks=[],excludes=[],noarchive=False)
pyz=PYZ(a.pure)
exe=EXE(pyz,a.scripts,a.binaries,a.datas,[],name='BidzyInventory',debug=False,bootloader_ignore_signals=False,strip=False,upx=True,console=False,icon='public/bidzy-icon.ico')
