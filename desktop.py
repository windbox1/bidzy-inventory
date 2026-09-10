import os
import socket
import sys
import threading
import time
import traceback
import urllib.request
import ctypes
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
os.environ.setdefault("JWT_SECRET",(app_data_dir()/"device-secret.txt").read_text().strip() if (app_data_dir()/"device-secret.txt").exists() else "")
if not os.environ["JWT_SECRET"]:
    import secrets
    secret=secrets.token_urlsafe(48);(app_data_dir()/"device-secret.txt").write_text(secret);os.environ["JWT_SECRET"]=secret
if not (app_data_dir()/"novastock.db").exists() and not os.getenv("ADMIN_PASSWORD"):
    import secrets
    temporary_password=secrets.token_urlsafe(10);os.environ["ADMIN_PASSWORD"]=temporary_password
    (app_data_dir()/"Initial Login.txt").write_text(f"Email: admin@bidzy.com.ng\nTemporary password: {temporary_password}\nChange this password immediately after signing in.\n")
    ctypes.windll.user32.MessageBoxW(0,f"Initial administrator login\n\nEmail: admin@bidzy.com.ng\nTemporary password: {temporary_password}\n\nThis is also saved in the BidzyInventory application-data folder.","Bidzy Inventory — First setup",0x40)

def free_port():
    with socket.socket() as sock:sock.bind(("127.0.0.1",0));return sock.getsockname()[1]

def main():
    import uvicorn
    import webview
    from api.index import app
    port=free_port();server=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=port,log_level="warning"))
    server_thread=threading.Thread(target=server.run,daemon=True);server_thread.start()
    url=f"http://127.0.0.1:{port}"
    ready=False
    for _ in range(120):
        try:
            with urllib.request.urlopen(url,timeout=1) as response:
                ready=response.status==200 and b'id="root"' in response.read(4096)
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
