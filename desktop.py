import os
import socket
import sys
import threading
import time
import traceback
import urllib.request
import re
import ctypes
import hashlib
import json
import shutil
import sqlite3
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ERROR_ALREADY_EXISTS=183
_kernel32=ctypes.WinDLL("kernel32",use_last_error=True)
_instance_mutex=_kernel32.CreateMutexW(None,False,"Local\\BidzyInventory.SingleInstance")
if ctypes.get_last_error()==ERROR_ALREADY_EXISTS:
    ctypes.windll.user32.MessageBoxW(0,"Bidzy Inventory is already running. Check the taskbar for the existing window.","Bidzy Inventory",0x40)
    raise SystemExit(0)

def app_data_dir():
    base=Path(os.getenv("LOCALAPPDATA",Path.home()/"AppData"/"Local"))/"BidzyInventory"
    base.mkdir(parents=True,exist_ok=True)
    return base

os.environ.setdefault("BIDZY_DATA_DIR",str(app_data_dir()))
legacy_login_file=app_data_dir()/"Initial Login.txt"
if legacy_login_file.exists():legacy_login_file.unlink(missing_ok=True)
device_file=app_data_dir()/"device-id.txt"
if not device_file.exists():
    import uuid
    device_file.write_text(f"BIDZY-{uuid.uuid4().hex.upper()}",encoding="utf-8")
os.environ.setdefault("DEVICE_ID",device_file.read_text(encoding="utf-8").strip())
device_credential_file=app_data_dir()/"device-credential.txt"
if not device_credential_file.exists():
    import secrets
    device_credential_file.write_text(secrets.token_urlsafe(48),encoding="utf-8")
os.environ.setdefault("DEVICE_CREDENTIAL",device_credential_file.read_text(encoding="utf-8").strip())
activation_file=app_data_dir()/"activation-code.txt"
if not activation_file.exists():
    import secrets
    activation_file.write_text(f"{secrets.randbelow(1000000):06d}",encoding="utf-8")
os.environ.setdefault("DEVICE_ACTIVATION_CODE",activation_file.read_text(encoding="utf-8").strip())
os.environ.setdefault("CLOUD_SYNC_URL","https://bidzy-sync.jameswsarz.workers.dev")
os.environ.setdefault("JWT_SECRET",(app_data_dir()/"device-secret.txt").read_text().strip() if (app_data_dir()/"device-secret.txt").exists() else "")
if not os.environ["JWT_SECRET"]:
    import secrets
    secret=secrets.token_urlsafe(48);(app_data_dir()/"device-secret.txt").write_text(secret);os.environ["JWT_SECRET"]=secret
if not (app_data_dir()/"novastock.db").exists() and not os.getenv("ADMIN_PASSWORD"):
    import secrets
    temporary_password=secrets.token_urlsafe(10);os.environ["ADMIN_PASSWORD"]=temporary_password

def free_port():
    with socket.socket() as sock:sock.bind(("127.0.0.1",0));return sock.getsockname()[1]

def automatic_backup_loop():
    backup_dir=app_data_dir()/"automatic-backups";backup_dir.mkdir(parents=True,exist_ok=True)
    while True:
        try:
            existing=sorted(backup_dir.glob("Bidzy-Auto-*.bidzybackup"),key=lambda p:p.stat().st_mtime,reverse=True)
            due=not existing or time.time()-existing[0].stat().st_mtime>=24*60*60
            database=app_data_dir()/"novastock.db"
            if due and database.exists():
                work=app_data_dir()/"backup-work";work.mkdir(exist_ok=True);snapshot=work/"bidzy.db"
                source=sqlite3.connect(database);target=sqlite3.connect(snapshot)
                try:source.backup(target)
                finally:target.close();source.close()
                checksum=hashlib.sha256(snapshot.read_bytes()).hexdigest();archive=backup_dir/f"Bidzy-Auto-{datetime.now():%Y%m%d-%H%M%S}.bidzybackup"
                with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as bundle:
                    bundle.write(snapshot,"database/bidzy.db");bundle.writestr("manifest.json",json.dumps({"format":"bidzy-backup-v1","created_at":datetime.now(timezone.utc).isoformat(),"database_sha256":checksum,"automatic":True},indent=2))
                    uploads=app_data_dir()/"uploads"
                    if uploads.exists():
                        for item in uploads.rglob("*"):
                            if item.is_file():bundle.write(item,f"uploads/{item.relative_to(uploads).as_posix()}")
                shutil.rmtree(work,ignore_errors=True)
                for old in sorted(backup_dir.glob("Bidzy-Auto-*.bidzybackup"),key=lambda p:p.stat().st_mtime,reverse=True)[14:]:old.unlink(missing_ok=True)
        except Exception:
            (app_data_dir()/"backup-error.log").write_text(traceback.format_exc(),encoding="utf-8")
        time.sleep(6*60*60)

def main():
    import uvicorn
    import webview
    from api.index import app
    threading.Thread(target=automatic_backup_loop,daemon=True).start()
    port=free_port();server=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=port,log_level="warning"))
    server_thread=threading.Thread(target=server.run,daemon=True);server_thread.start()
    url=f"http://127.0.0.1:{port}"
    ready=False
    for _ in range(120):
        try:
            with urllib.request.urlopen(url,timeout=2) as response:
                page=response.read().decode("utf-8",errors="ignore")
                ready=response.status==200 and 'id="root"' in page
            if ready:
                for asset in re.findall(r'(?:src|href)="([^"]+)"',page):
                    if asset.startswith('/assets/') or asset.startswith('/bidzy-'):
                        with urllib.request.urlopen(f"{url}{asset}",timeout=4) as asset_response:
                            asset_response.read(1024)
            if ready:break
        except Exception:time.sleep(.1)
    if not ready:raise RuntimeError("The local application service did not start correctly.")
    webview.create_window("Bidzy Inventory",url,width=1440,height=900,min_size=(1100,700),confirm_close=True,background_color="#f4f6fb")
    try:webview.start(gui="edgechromium",debug=False,private_mode=False)
    except Exception as exc:raise RuntimeError("Microsoft Edge WebView2 is required. Install or update Microsoft Edge WebView2 Runtime, then reopen Bidzy Inventory.") from exc
    finally:server.should_exit=True;server_thread.join(timeout=5)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        log=app_data_dir()/"desktop-error.log";log.write_text(f"{exc}\n\n{traceback.format_exc()}",encoding="utf-8")
        ctypes.windll.user32.MessageBoxW(0,f"Bidzy Inventory could not open.\n\n{exc}\n\nTechnical details were saved to:\n{log}","Bidzy Inventory — Startup error",0x10)
